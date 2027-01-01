// STAND-IN for the shell thread's file; replaced by the merge.
export interface Step<S> {
  readonly id: string;
  readonly say: string;
  readonly point?: string | ((state: S) => { readonly x: number; readonly y: number } | null);
  readonly until?: (state: S) => boolean;
  readonly when?: (state: S) => boolean;
  readonly ms?: number;
  /** With `until`: the line is up and the round runs on until it is true. */
  readonly live?: true;
}
export interface Lesson<S> {
  readonly game: string;
  readonly version: number;
  readonly steps: readonly Step<S>[];
}
export class Coach<S> {
  private i = 0;
  private since: number | null = null;
  private held = false;
  phase: 'teaching' | 'done' | 'skipped' = 'teaching';
  constructor(private readonly lesson: Lesson<S>, private readonly onChange: () => void = () => undefined) {}
  get step(): Step<S> | null {
    return this.phase === 'teaching' ? (this.lesson.steps[this.i] ?? null) : null;
  }
  get holding(): boolean {
    return this.held;
  }
  see(state: S, now: number): void {
    const step = this.step;
    if (!step) return;
    this.since ??= now;
    if (step.until ? step.until(state) : now - this.since >= (step.ms ?? 0)) {
      this.i += 1;
      this.since = null;
      this.held = false;
      if (this.i >= this.lesson.steps.length) this.phase = 'done';
      this.onChange();
      return;
    }
    this.held = Boolean(step.until) && !step.live && (!step.when || step.when(state));
  }
  skip(): void {
    this.phase = 'skipped';
    this.held = false;
    this.onChange();
  }
}
