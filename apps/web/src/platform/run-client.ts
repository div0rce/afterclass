// apps/web — a page's side of a solo run (docs/RUNS.md). The server deals a seed, this plays it at a
// fixed number of ticks a second (the game's own, or thirty) and writes down what the player did, and when the run is over it sends
// that and gets the score back. Every solo game's page uses it: the page draws `state` every frame and
// calls `act` when the player does something.
//
// A visitor, or a player whose game is shut, plays the same run with a seed of the page's own and
// nothing is sent: that is practice.
import { runs } from '@quad/core';
import { api, type ApiResult } from './api';

/** dealing: waiting for a seed. playing. sending: over, and the score is on its way back. over: nothing left to wait for. */
export type RunPhase = 'idle' | 'dealing' | 'playing' | 'sending' | 'over';

/** A frame this late means the page was away (a call, a locked phone): the run waits instead of running on without its player. */
const AWAY_MS = 250;

export interface RunOptions {
  /** Whether the run counts. Read when a run is asked for. */
  readonly counts: () => boolean;
  /** Something the page shows has changed: the phase, the result or a problem. */
  readonly onChange: () => void;
  /** For tests. */
  readonly send?: <T>(path: string, body: unknown) => Promise<ApiResult<T>>;
  readonly seed?: () => number;
  /** In a game with a ladder: the rung a practice run is on. The server names it for a run that counts. */
  readonly rung?: () => number;
  /** In a game with a rule of the day: the day a practice run is played on. This phone's own when it is not given. */
  readonly day?: () => string;
  /** What to say when the server plays by newer rules than this copy of the game. */
  readonly old?: string;
}

/** The day it is where the player is, as the server writes one. */
export function dayHere(now = new Date()): string {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

export class Solo<S> {
  phase: RunPhase = 'idle';
  state: S | null = null;
  /** What kind of run is on, or was asked for last, and what the player brought to it. */
  kind: runs.RunKind = 'plain';
  kit: runs.Kit = {};
  /** The run on screen counts for nothing. */
  practice = false;
  /** The rung of the ladder this run is on, in a game that has one. */
  rung = 0;
  /** What the server said of the finished run. Null in practice, and until it answers. */
  done: runs.RunDone | null = null;
  /** Why there is no run, or no answer, in words for the player. */
  problem = '';
  /** The score did not get through, and can be sent again. */
  unsent = false;
  /** There is no run because what it was asked to be played against is gone, or was had already. */
  gone = false;

  private id = '';
  private log: number[][] = [];
  private ticks = 0;
  private owed = 0;
  private last: number | null = null;
  private held = false;
  /** Goes up with every run asked for, so an answer to an old one is dropped. */
  private turn = 0;

  private readonly tick: number;
  /** A game that ticks as often as a screen draws gets one tick a frame: a frame a hair early still counts as one. */
  private readonly early: number;

  constructor(private readonly rules: runs.RunRules<S>, private readonly opts: RunOptions) {
    this.tick = 1000 / runs.tpsOf(rules);
    this.early = rules.tps ? this.tick / 4 : 0;
  }

  private post<T>(path: string, body: unknown): Promise<ApiResult<T>> {
    return this.opts.send ? this.opts.send<T>(path, body) : api<T>('POST', path, body);
  }

  /**
   * Ask for a run. `kind` matters only in a game with a shop. `kit` is what a visitor's practice run brings:
   * the server says what a counted one does. `moment` is another player's round to have a go at, for a round in
   * the feed. It starts when the answer lands.
   */
  async play(kind: runs.RunKind = 'plain', kit: runs.Kit = {}, moment?: string): Promise<boolean> {
    if (this.phase === 'dealing' || this.phase === 'playing' || this.phase === 'sending') return false;
    const turn = (this.turn += 1);
    this.practice = !this.opts.counts();
    this.kind = kind;
    this.kit = kit;
    this.done = null;
    this.problem = '';
    this.unsent = false;
    this.gone = false;
    let rung = this.opts.rung?.() ?? 0;
    let day = this.opts.day?.() ?? dayHere();
    let seed = this.opts.seed?.() ?? 1 + Math.floor(Math.random() * (runs.SEED_MAX - 1));
    if (!this.practice) {
      this.phase = 'dealing';
      this.opts.onChange();
      const { data, message, details } = await this.post<runs.RunDeal>(`/api/v1/runs/${this.rules.id}`, { kind, ...(moment === undefined ? {} : { moment }) });
      if (turn !== this.turn) return false;
      if (!data || data.version !== this.rules.version) {
        this.phase = 'idle';
        this.gone = details?.['reason'] === 'gone';
        this.problem = data ? (this.opts.old ?? 'The game was updated. Reload the page to play.') : message;
        this.opts.onChange();
        return false;
      }
      this.id = data.id;
      seed = data.seed;
      this.kit = data.kit;
      rung = data.rung ?? 0;
      day = data.day ?? day;
    }
    this.rung = rung;
    this.state = this.rules.start(seed, { ...(kind === 'kit' ? { kit: this.kit } : {}), rung, ...(this.rules.daily ? { day } : {}) });
    this.log = [];
    this.ticks = 0;
    this.owed = 0;
    this.last = null;
    this.held = false;
    this.phase = 'playing';
    this.opts.onChange();
    return true;
  }

  /** Stop and start the clock: a count-in, a page that is out of sight. */
  hold(on: boolean): void {
    this.held = on;
    this.last = null;
  }

  /** Bring the run up to now and return it. Called once a frame. */
  frame(now: number): S | null {
    const { state } = this;
    if (!state || this.phase !== 'playing' || this.held) return state;
    const passed = this.last === null ? 0 : now - this.last;
    this.last = now;
    if (passed < 0 || passed > AWAY_MS) return state;
    this.owed += passed;
    while (this.owed >= this.tick - this.early && !this.rules.over(state)) {
      this.owed -= this.tick;
      this.rules.step(state);
      this.ticks += 1;
    }
    if (this.rules.over(state)) void this.finish();
    return state;
  }

  /** The player did this now. False when the moment does not allow it. */
  act(nums: readonly number[]): boolean {
    const { state } = this;
    if (!state || this.phase !== 'playing' || this.held || this.log.length >= this.rules.maxTouches || !this.rules.isTouch(nums)) return false;
    if (!this.rules.touch(state, nums)) return false;
    this.log.push([this.ticks, ...nums]);
    return true;
  }

  /** The score as this page worked it out. The server's is the one that counts, and is the same number. */
  get score(): number {
    return this.state ? this.rules.score(this.state) : 0;
  }

  /** Send the finished run, or send it again after it did not get through. */
  async finish(): Promise<void> {
    if (this.practice) {
      this.phase = 'over';
      this.opts.onChange();
      return;
    }
    const { turn } = this;
    this.phase = 'sending';
    this.unsent = false;
    this.problem = '';
    this.opts.onChange();
    const { data, status, message } = await this.post<runs.RunDone>(`/api/v1/runs/${this.rules.id}/${this.id}`, { log: this.log });
    if (turn !== this.turn) return;
    this.phase = 'over';
    this.done = data;
    // 409: an earlier send did get through and its answer was lost. The score is safe.
    if (!data && status !== 409) {
      this.problem = message;
      this.unsent = status === 0 || status === 429 || status >= 500;
    }
    this.opts.onChange();
  }

  /** Leave the run that is on. It was never finished, so nothing is kept of it. */
  leave(): void {
    this.turn += 1;
    this.phase = 'idle';
    this.state = null;
    this.problem = '';
    this.opts.onChange();
  }

  close(): void {
    this.turn += 1;
  }
}
