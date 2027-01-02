// apps/web — one round on one card of the feed (docs/FEED.md §7.17), without the page round it: when it has a
// stage, who plays (the computer, then the reader), and what came of it. `feed-round.tsx` draws what this says.
//
// Nothing holds the reader. Leaving the card in the middle of a round drops it: it was never finished, so nothing
// is kept of it and nothing is lost by it.
import { feed, runs, type rounds } from '@quad/core';
import { pool as shared, type Borrower, type Pool } from './round-pool';
import type { RoundStage, StageLook, Tells, Touch } from './round-stage';
import { Solo, type RunOptions } from './run-client';

export type RoundPhase = 'rest' | 'dealing' | 'live' | 'over';

/** What the card shows. A new object each time something in it changes. */
export interface RoundSnap {
  readonly phase: RoundPhase;
  /** The game is on the card. Until then its cover is. */
  readonly drawn: boolean;
  /** This device cannot draw it. */
  readonly blank: boolean;
  /** What came of the round. The number is there at once, the rest when the server has answered. */
  readonly said: feed.RoundSaid | null;
  /** The thumb has had time to stop: the card takes a tap again. */
  readonly calm: boolean;
  readonly problem: string;
  readonly unsent: boolean;
}

/** Where the numbers of a round being played are written, sixty times a second and without React. */
export interface RoundHud {
  readonly number: HTMLElement | null;
  readonly left: HTMLElement | null;
  readonly cue: HTMLElement | null;
}

/** How long after the end a tap is still one of the round's. */
export const CALM_MS = 700;
/** How long a card at rest goes on playing by itself before it holds still. */
const SHOW_MS = 30_000;
/** A card at rest is drawn every other frame: it is watched, not played. */
const REST_MS = 30;

export interface RoundInput {
  readonly game: rounds.RoundGame;
  readonly look: StageLook;
  /** Another player's round to beat: its moment's id. */
  readonly moment?: string | undefined;
  /** A visitor's round counts for nothing and is sent nowhere. */
  readonly practice: () => boolean;
  /** What a card at rest is dealt: the same card shows the same round. */
  readonly seed: number;
  readonly tells: Tells;
  /** Once a round, when all there is to say of it is known. */
  readonly onDone: (said: feed.RoundSaid) => void;
  readonly pool?: Pool;
  readonly send?: RunOptions['send'];
}

/** The round being played anywhere on the page. While there is one, no other card builds a stage: that would be felt. */
let playing: Round | null = null;
const near = new Set<Round>();

export class Round {
  snap: RoundSnap = { phase: 'rest', drawn: false, blank: false, said: null, calm: true, problem: '', unsent: false };
  hud: RoundHud = { number: null, left: null, cue: null };

  private readonly heard = new Set<() => void>();
  private readonly who: Borrower;
  private readonly stages: Pool;
  private stage: RoundStage | null = null;
  private solo: Solo<unknown> | null = null;
  private demo: unknown = null;
  private deals = 0;
  private owed = 0;
  private last = 0;
  private drawnAt = 0;
  private shownSince = 0;
  private restSince: number | null = null;
  private raf = 0;
  private seen = 0;
  /** Asked for before the stage was there. */
  private asked = false;
  /** The go at the other player's round was had. */
  private tried = false;
  private told = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly input: RoundInput, private readonly host: () => HTMLElement | null) {
    this.stages = input.pool ?? shared;
    this.who = {
      host: null as unknown as HTMLElement,
      active: () => this.seen >= 0.5,
      act: (nums) => this.solo?.act(nums) ?? false,
      tells: input.tells,
      onStage: (stage) => this.staged(stage),
      onBlank: () => this.set({ blank: true, phase: 'rest' }),
    };
  }

  subscribe = (tell: () => void): (() => void) => {
    this.heard.add(tell);
    return () => this.heard.delete(tell);
  };
  read = (): RoundSnap => this.snap;
  private set(part: Partial<RoundSnap>): void {
    this.snap = { ...this.snap, ...part };
    for (const tell of this.heard) tell();
  }

  /** The card came near the screen, or went away from it. */
  near(on: boolean): void {
    if (on === near.has(this)) return;
    if (on) {
      near.add(this);
      this.borrow();
      return;
    }
    near.delete(this);
    this.leave();
    this.stages.giveBack(this.input.game, this.who);
    this.staged(null);
  }

  /** How much of the card is on the screen, 0 to 1. */
  show(ratio: number): void {
    const was = this.seen;
    this.seen = ratio;
    if (ratio >= 0.5 && was < 0.5) {
      this.restSince = null;
      this.borrow();
    }
    // A card that is going has left its round behind.
    if (ratio < 0.5) this.leave();
    this.run();
  }

  private borrow(): void {
    const host = this.host();
    if (!host || !near.has(this) || (playing && playing !== this && this.seen < 0.5)) return;
    (this.who as { host: HTMLElement }).host = host;
    this.stages.borrow(this.input.game, this.input.look, this.who);
  }

  private staged(stage: RoundStage | null): void {
    if (stage === this.stage) return;
    this.stage = stage;
    this.drawnAt = 0;
    this.shownSince = 0;
    if (!stage) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      if (this.snap.drawn) this.set({ drawn: false });
      return;
    }
    this.draw(performance.now());
    this.set({ drawn: true });
    this.run();
    if (this.asked) void this.play();
  }

  /** The reader pressed the card. */
  async play(): Promise<void> {
    const { stage } = this;
    const { phase, calm } = this.snap;
    if (this.snap.blank || phase === 'dealing' || phase === 'live' || (phase === 'over' && !calm)) return;
    if (!stage) {
      this.asked = true;
      this.borrow();
      return;
    }
    this.asked = false;
    clearTimeout(this.timer);
    this.solo ??= new Solo(stage.rules, { counts: () => !this.input.practice(), onChange: () => this.changed(), ...(this.input.send ? { send: this.input.send } : {}) });
    const { solo } = this;
    if (solo.phase === 'sending') return;
    this.told = false;
    playing = this;
    this.set({ phase: 'dealing', said: null, problem: '', unsent: false });
    const against = this.tried ? undefined : this.input.moment;
    let on = await solo.play('round', {}, against);
    if (!on && solo.gone) {
      // Theirs was had, or a newer one took its place: the same game, dealt fresh.
      this.tried = true;
      if (this.snap.phase === 'dealing') on = await solo.play('round');
    }
    if (!on && this.snap.phase === 'dealing') {
      this.rest();
      this.set({ problem: solo.problem });
    }
  }

  /** Send the score again, after it did not get through. */
  again(): void {
    if (this.snap.unsent) void this.solo?.finish();
  }

  /** Drop the round that is on. */
  leave(): void {
    this.asked = false;
    const { phase } = this.snap;
    if (phase !== 'dealing' && phase !== 'live') return;
    this.stage?.fresh();
    this.solo?.leave();
    this.rest();
  }

  /** The page went out of sight, or came back. */
  hold(on: boolean): void {
    this.solo?.hold(on);
  }

  close(): void {
    this.near(false);
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    this.solo?.close();
    this.heard.clear();
  }

  private rest(): void {
    this.freed();
    this.restSince = null;
    this.set({ phase: 'rest' });
  }
  /** Nobody is playing: cards that waited may build their stages now. */
  private freed(): void {
    if (playing !== this) return;
    playing = null;
    for (const other of near) if (other !== this) other.borrow();
  }

  private changed(): void {
    const { solo, stage } = this;
    if (!solo || (this.snap.phase !== 'dealing' && this.snap.phase !== 'live' && this.snap.phase !== 'over')) return;
    if (solo.phase === 'playing' && this.snap.phase === 'dealing') {
      stage?.fresh();
      this.set({ phase: 'live' });
      this.run();
      return;
    }
    if (solo.phase !== 'sending' && solo.phase !== 'over') return;
    const said = feed.roundSaid(this.input.game, solo.score, solo.done);
    if (this.snap.phase === 'live') {
      stage?.fresh();
      this.freed();
      this.set({ phase: 'over', calm: false });
      this.timer = setTimeout(() => {
        this.set({ calm: true });
        this.tell();
      }, CALM_MS);
    }
    this.set({ said, problem: solo.problem, unsent: solo.unsent });
    this.tell();
  }

  /** Say it is over, once: when the thumb is still and the server has had its word. */
  private tell(): void {
    if (this.told || !this.snap.calm || this.snap.phase !== 'over' || this.solo?.phase !== 'over' || !this.snap.said || this.snap.unsent) return;
    this.told = true;
    this.tried = true;
    this.input.onDone(this.snap.said);
  }

  // ---- The frames ----

  private run(): void {
    if (!this.raf && this.stage && this.seen > 0.05) this.raf = requestAnimationFrame(this.frame);
  }
  private readonly frame = (): void => {
    this.raf = 0;
    if (!this.stage || this.seen <= 0.05) return;
    this.draw(performance.now());
    this.run();
  };

  private draw(now: number): void {
    const { stage, solo } = this;
    if (!stage) return;
    const { phase } = this.snap;
    if (phase === 'live' && solo?.state) {
      stage.held(solo.state, now);
      const state = solo.frame(now);
      if (!state) return;
      stage.frame(state, now, true);
      this.count(stage, state);
      return;
    }
    if (now - this.drawnAt < REST_MS) return;
    this.drawnAt = now;
    if (phase === 'over' && solo?.state) return stage.frame(solo.state, now, false);
    this.restSince ??= now;
    const still = this.input.look.reduced || now - this.restSince > SHOW_MS;
    if (!this.demo) this.deal(stage);
    if (!still) this.step(stage, now);
    this.last = now;
    // A held picture is drawn while it settles and then once a second: a phone can drop a canvas.
    this.shownSince = still ? this.shownSince + 1 : 0;
    if (this.shownSince <= 30 || this.shownSince % 30 === 0) stage.frame(this.demo, now, false);
  }

  /** The computer's round, a little way in. */
  private deal(stage: RoundStage): void {
    const { rules } = stage;
    this.demo = rules.start(1 + ((this.input.seed + (this.deals += 1) * 7919) % (runs.SEED_MAX - 1)));
    for (let i = 0; i < stage.lead && !rules.over(this.demo); i += 1) this.tick(stage);
    this.owed = 0;
  }
  private tick(stage: RoundStage): void {
    for (const nums of stage.bot(this.demo)) if (stage.rules.isTouch(nums)) stage.rules.touch(this.demo, nums);
    stage.rules.step(this.demo);
  }
  private step(stage: RoundStage, now: number): void {
    const each = 1000 / runs.tpsOf(stage.rules);
    this.owed += Math.min(100, Math.max(0, now - (this.last || now)));
    for (; this.owed >= each; this.owed -= each) {
      if (stage.rules.over(this.demo)) return this.deal(stage);
      this.tick(stage);
    }
  }

  private count(stage: RoundStage, state: unknown): void {
    const { number, left, cue } = this.hud;
    const n = stage.count(state).toLocaleString('en-US');
    if (number && number.textContent !== n) {
      number.textContent = n;
      number.animate?.([{ scale: 1.25 }, { scale: 1 }], { duration: 140, easing: 'ease-out' });
    }
    const part = stage.left(state);
    if (left) {
      left.style.scale = `${part} 1`;
      const late = part < 0.25 ? '' : undefined;
      if (late === undefined) delete left.dataset['late'];
      else left.dataset['late'] = late;
    }
    const say = stage.cue(state);
    if (cue && cue.textContent !== say) cue.textContent = say;
  }

  // ---- The hand ----

  press(what: 'down' | 'move' | 'up' | 'drop', at: Touch): void {
    const { stage, solo } = this;
    if (!stage || !solo?.state || this.snap.phase !== 'live') return;
    if (what === 'down') stage.down(solo.state, at);
    else if (what === 'move') stage.move(solo.state, at);
    else stage.up(solo.state, at, what === 'drop');
  }
  /** A key of the keyboard. True: the round took it. */
  key(code: string, down: boolean): boolean {
    const { stage, solo } = this;
    return Boolean(stage && solo?.state && this.snap.phase === 'live' && stage.key(solo.state, { code, down }));
  }
}
