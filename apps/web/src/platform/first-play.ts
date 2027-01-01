// apps/web — a game's first play (docs/FRONTEND.md §9b-4): a practice round on the game's own rules that
// says one thing at a time, when it is worth doing, and waits for the player to do it. Nothing here knows a
// page, so a lesson is played start to finish in a unit test (first-play.test.ts).
import { runs } from '@quad/core';

/** One thing the practice round teaches. */
export interface Step<S> {
  readonly id: string;
  /** What the coach says. At most eight words. */
  readonly say: string;
  /** Where the pointer goes: a `data-teach="…"` element on the stage, or a point on it in CSS pixels (for something drawn on a canvas). */
  readonly point?: string | ((state: S) => { readonly x: number; readonly y: number } | null);
  /** The round waits on this step, clock stopped, until this is true. The player's moves still count while it waits. */
  readonly until?: (state: S) => boolean;
  /** For a move that is about timing: the line is up and the round runs on until this is true, and only then does it wait. */
  readonly when?: (state: S) => boolean;
  /** Without `until`: the step is up for this long while the round runs on. */
  readonly ms?: number;
  /** With `until`: the round never stops for this step, because only the rules running can finish it. */
  readonly live?: true;
}

export interface Lesson<S> {
  /** The game's id in the registry. The lesson's file is `<game>-lesson.ts`. */
  readonly game: string;
  /** Raised when the lesson teaches something new: every player is then offered it once more. */
  readonly version: number;
  /** Three to six steps. The first one has `until`. */
  readonly steps: readonly Step<S>[];
}

export class Coach<S> {
  private at = 0;
  private since: number | null = null;
  private waiting = false;
  private left = false;

  constructor(private readonly lesson: Lesson<S>, private readonly onChange: () => void = () => undefined) {}

  /** The step on the screen, or null once the lesson is done or skipped. */
  get step(): Step<S> | null {
    return this.left ? null : (this.lesson.steps[this.at] ?? null);
  }

  /** True while the round must not move its clock. */
  get holding(): boolean {
    return this.waiting;
  }

  get phase(): 'teaching' | 'done' | 'skipped' {
    return this.left ? 'skipped' : this.step ? 'teaching' : 'done';
  }

  /** Call once a frame, after the player's moves. Moves on when the step is met. */
  see(state: S, now: number): void {
    const { step } = this;
    if (!step) return;
    this.since ??= now;
    if (!step.until) {
      if (now - this.since >= (step.ms ?? 0)) this.next();
      return;
    }
    if (step.live) {
      if (step.until(state)) this.next();
      return;
    }
    if (!this.waiting && (!step.when || step.when(state))) this.waiting = true;
    if (this.waiting && step.until(state)) this.next();
  }

  skip(): void {
    if (!this.step) return;
    this.left = true;
    this.waiting = false;
    this.onChange();
  }

  private next(): void {
    this.at += 1;
    this.since = null;
    this.waiting = false;
    this.onChange();
  }
}

/** A frame that took longer than this was a page out of sight, and the round does not catch up on it. */
const AWAY_MS = 100;

/** A practice round of a solo run: a fixed seed and the real rules, stepped at the game's own tick. Nothing of it is sent. */
export class Practice<S> {
  readonly coach: Coach<S>;
  readonly state: S;
  private last: number | null = null;
  private owed = 0;
  private readonly tick: number;

  constructor(private readonly rules: runs.RunRules<S>, lesson: Lesson<S> & { readonly seed: number }, onChange?: () => void) {
    this.state = rules.start(lesson.seed);
    this.coach = new Coach<S>(lesson, onChange);
    this.tick = 1000 / runs.tpsOf(rules);
  }

  /** Bring the round up to now and return it. Called once a frame. */
  frame(now: number): S {
    const passed = this.last === null ? 0 : Math.max(0, Math.min(AWAY_MS, now - this.last));
    this.last = now;
    this.owed = this.coach.holding ? 0 : this.owed + passed;
    // Seen after every tick and not once a frame, so the round stops on the very tick a step waits for.
    while (this.owed >= this.tick * 0.75 && !this.coach.holding && !this.rules.over(this.state)) {
      this.owed -= this.tick;
      this.rules.step(this.state);
      this.coach.see(this.state, now);
    }
    this.coach.see(this.state, now);
    return this.state;
  }

  /** The player did this now. False when the moment does not allow it. */
  act(nums: readonly number[]): boolean {
    return this.rules.isTouch(nums) && this.rules.touch(this.state, nums);
  }
}
