// @quad/core — the judge (ADR-0046, docs/EXPERIMENTS.md "Read by the judge"): which experiments the
// server reads by itself, the plan each is held to, and the arithmetic that says met or not met. Pure:
// the caller brings the numbers and the seed.
//
// Ported from FIRST's first-statistics and first-experiments crates (github.com/div0rce/first): the
// percentile bootstrap, the Brier score with its reliability bins, a plan that is complete before
// anything runs and never edited after, and a missing measure that stays missing instead of becoming 0.
import { fnv1a } from './pulse.js';
import { seeded } from './offers.js';
import { BRAIN_LEARN_DAYS } from './brain.js';
import { SITTING_KEEP_DAYS } from './sittings.js';

const DAY_MS = 86_400_000;

/** A share or an average with its 95% range. `n` is what it was measured over. */
export interface Measure {
  readonly n: number;
  readonly value: number;
  readonly low: number;
  readonly high: number;
}

/** One player's part of a ratio: `x` of `n` (days back of days, cents of 1 player). */
export interface PlayerPart {
  readonly x: number;
  readonly n: number;
}

export const JUDGE_WORLDS = 1000;
/** Under this many players a half, a weekly check says nothing. */
export const STOP_MIN_PLAYERS = 100;

const ratio = (parts: readonly PlayerPart[]): number | null => {
  let x = 0;
  let n = 0;
  for (const p of parts) {
    x += p.x;
    n += p.n;
  }
  return n > 0 ? x / n : null;
};

/** The ratio of one resample: as many players as there were, drawn with replacement. Null if it drew only empty ones. */
function resampled(parts: readonly PlayerPart[], random: () => number): number | null {
  let x = 0;
  let n = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[Math.floor(random() * parts.length)] as PlayerPart;
    x += p.x;
    n += p.n;
  }
  return n > 0 ? x / n : null;
}

/** The middle `confidence` of the sorted worlds, nearest rank. Null when there are none: never an invented range. */
export function percentileRange(worlds: readonly number[], confidence: number): readonly [number, number] | null {
  if (worlds.length === 0 || !(confidence > 0 && confidence < 1)) return null;
  const sorted = [...worlds].sort((a, b) => a - b);
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.round(q * (sorted.length - 1)))] as number;
  return [at((1 - confidence) / 2), at((1 + confidence) / 2)];
}

/** Players are resampled, never their days or cards: one player's twenty days are not twenty opinions. */
export function measure(parts: readonly PlayerPart[], seed: string, confidence = 0.95): Measure | null {
  const value = ratio(parts);
  if (value === null) return null;
  const random = seeded(fnv1a(seed));
  const worlds: number[] = [];
  for (let i = 0; i < JUDGE_WORLDS; i++) {
    const v = resampled(parts, random);
    if (v !== null) worlds.push(v);
  }
  const range = percentileRange(worlds, confidence);
  return range && { n: parts.reduce((sum, p) => sum + p.n, 0), value, low: range[0], high: range[1] };
}

/** Test minus control, with its range: the two halves are resampled apart, in the same world. */
export function gap(test: readonly PlayerPart[], control: readonly PlayerPart[], seed: string, confidence = 0.95): Measure | null {
  const [a, b] = [ratio(test), ratio(control)];
  if (a === null || b === null) return null;
  const random = seeded(fnv1a(seed));
  const worlds: number[] = [];
  for (let i = 0; i < JUDGE_WORLDS; i++) {
    const [x, y] = [resampled(test, random), resampled(control, random)];
    if (x !== null && y !== null) worlds.push(x - y);
  }
  const range = percentileRange(worlds, confidence);
  return range && { n: test.length + control.length, value: a - b, low: range[0], high: range[1] };
}

/** The plan an experiment is held to, complete before it starts. Stored with its hash when it does; a changed plan is never read. */
export interface ExperimentPlan {
  readonly id: string;
  readonly hypothesis: string;
  readonly metric: string;
  readonly test: string;
  readonly control: string;
  /**
   * `apart`: the test arm is at least `points` above, and the two 95% ranges do not touch.
   * `gap`: the 95% range of the difference is above zero.
   */
  readonly beats: { readonly kind: 'apart'; readonly points: number } | { readonly kind: 'gap' };
  /** What must not fall. `any`: not below the control's share. `range`: not below the control's 95% range. */
  readonly guards: ReadonlyArray<{ readonly name: string; readonly drop: 'any' | 'range' }>;
  readonly min: { readonly players: number; readonly units: number; readonly guard: number };
  /** Days from its start to its read, and to the one more it gets if too few players came. */
  readonly readAfterDays: number;
  readonly againAfterDays: number;
  /** Weekly, before the read: stop if this guard's difference is below zero with 99% of worlds. Never a way to win early. */
  readonly stopFor: string | null;
}

export const JUDGED = ['P-01', 'O-01', 'M-01', 'C-01', 'W-01'] as const;
export type JudgedId = (typeof JUDGED)[number];
export const isJudged = (id: string): id is JudgedId => (JUDGED as readonly string[]).includes(id);

/** docs/EXPERIMENTS.md in numbers. The register is the wording; a test holds the two together. */
export const PLANS: Readonly<Record<JudgedId, ExperimentPlan>> = {
  'P-01': {
    id: 'P-01', hypothesis: 'Showing where a player’s cells changed brings them back sooner than the plain count.',
    metric: 'back within 24 hours, players with no charge', test: 'pulse', control: 'holdout',
    beats: { kind: 'apart', points: 0.05 }, guards: [], min: { players: 30, units: 30, guard: 0 }, readAfterDays: 42, againAfterDays: 84, stopFor: null,
  },
  'O-01': {
    id: 'O-01', hypothesis: 'Offers picked by the bandit are followed more often than offers in rotation.',
    metric: 'player-days with an offer followed', test: 'bandit', control: 'rotation',
    beats: { kind: 'apart', points: 0.02 }, guards: [{ name: 'back on day 7', drop: 'any' }], min: { players: 30, units: 300, guard: 30 }, readAfterDays: 56, againAfterDays: 84, stopFor: null,
  },
  'M-01': {
    id: 'M-01', hypothesis: 'A feed that learns which cards each player does gets more of them done.',
    metric: 'cards done of cards shown', test: 'learned', control: 'start',
    beats: { kind: 'apart', points: 0.02 }, guards: [{ name: 'back the next day', drop: 'range' }, { name: 'daily game finished', drop: 'range' }],
    min: { players: 30, units: 300, guard: 30 }, readAfterDays: 14, againAfterDays: 56, stopFor: null,
  },
  'C-01': {
    id: 'C-01', hypothesis: 'The brain earns more per player than the fixed rules.',
    metric: 'net cents paid per player', test: 'brain', control: 'rules',
    beats: { kind: 'gap' }, guards: [{ name: 'visit days', drop: 'range' }], min: { players: 300, units: 300, guard: 300 }, readAfterDays: 56, againAfterDays: 84, stopFor: 'visit days',
  },
  'W-01': {
    id: 'W-01', hypothesis: 'One message to a player whose membership is ending, or who left a checkout, earns more than saying nothing.',
    metric: 'net cents paid within 14 days per player', test: 'sent', control: 'held',
    beats: { kind: 'gap' }, guards: [{ name: 'back within 14 days', drop: 'range' }], min: { players: 100, units: 100, guard: 100 }, readAfterDays: 56, againAfterDays: 84, stopFor: null,
  },
};

/** One arm as it was measured. A measure nobody could take is null, never 0. */
export interface ArmReading {
  readonly players: number;
  /** What the minimum counts: player-days, or players. */
  readonly units: number;
  readonly metric: Measure | null;
  readonly guards: Readonly<Record<string, Measure | null>>;
}
export interface Reading {
  readonly test: ArmReading;
  readonly control: ArmReading;
  /** The difference in the metric, for a plan that is judged on it. */
  readonly gap: Measure | null;
}

/** `short`: too few players to say. `stopped`: ended early because players were leaving. */
export type Verdict = 'met' | 'not_met' | 'short' | 'stopped';

export function judge(plan: ExperimentPlan, r: Reading): { readonly verdict: Exclude<Verdict, 'stopped'>; readonly because: string } {
  for (const [name, arm] of [[plan.test, r.test], [plan.control, r.control]] as const) {
    if (arm.players < plan.min.players || arm.units < plan.min.units || arm.metric === null) return { verdict: 'short', because: `too few players in ${name}` };
    for (const g of plan.guards) if ((arm.guards[g.name]?.n ?? 0) < plan.min.guard) return { verdict: 'short', because: `too few players in ${name} to read "${g.name}"` };
  }
  if (plan.beats.kind === 'gap' && r.gap === null) return { verdict: 'short', because: 'no difference could be measured' };
  // A guard fails the test whatever the metric says, so it is what gets named.
  for (const g of plan.guards) {
    const [test, control] = [r.test.guards[g.name] as Measure, r.control.guards[g.name] as Measure];
    if (test.value < (g.drop === 'any' ? control.value : control.low)) return { verdict: 'not_met', because: `${g.name} fell` };
  }
  const [test, control] = [r.test.metric as Measure, r.control.metric as Measure];
  if (plan.beats.kind === 'gap') return (r.gap as Measure).low > 0 ? { verdict: 'met', because: 'the whole range of the difference is above zero' } : { verdict: 'not_met', because: 'the range of the difference reaches zero' };
  // Shares come from divisions: a hair's breadth is not a missed threshold.
  if (test.value - control.value < plan.beats.points - 1e-9) return { verdict: 'not_met', because: 'the difference is under the threshold' };
  return test.low > control.high ? { verdict: 'met', because: 'above the threshold, with the ranges apart' } : { verdict: 'not_met', because: 'the ranges overlap' };
}

/** A stored read. Reads are never rewritten; a final one ends the experiment and names the arm everyone gets. */
export interface StoredRead {
  readonly due: Date;
  readonly verdict: Verdict | 'fine';
  readonly winner: string | null;
}

export type Due = { readonly kind: 'read' | 'check'; readonly at: Date; readonly last: boolean };

/**
 * What is due now, if anything: one read on its date, one more if that was short, and weekly checks in
 * between where the plan has a stop. A date that has been read is never read again.
 */
export function due(plan: ExperimentPlan, startedAt: Date, reads: readonly StoredRead[], now: Date): Due | null {
  if (reads.some((r) => r.winner !== null)) return null;
  const day = (n: number): Date => new Date(startedAt.getTime() + n * DAY_MS);
  const has = (at: Date): boolean => reads.some((r) => r.due.getTime() === at.getTime());
  const first = day(plan.readAfterDays);
  if (now >= first && !has(first)) return { kind: 'read', at: first, last: false };
  const again = day(plan.againAfterDays);
  if (now >= again && !has(again)) return { kind: 'read', at: again, last: true };
  if (plan.stopFor === null) return null;
  // Only the latest week: a server that was off does not look five times at one set of numbers.
  const week = Math.floor((now.getTime() - startedAt.getTime()) / (7 * DAY_MS)) * 7;
  if (week < 7 || week === plan.readAfterDays || week >= plan.againAfterDays) return null;
  return has(day(week)) ? null : { kind: 'check', at: day(week), last: false };
}

/**
 * From when visits are counted for the read of `at`, taken at `now`: the 28 whole days before it, never
 * before the start. Sittings are deleted after 30 days, so a late read counts only the whole days still
 * stored: both arms lose the same days. Null: none of them are left, and the guard was not measured.
 */
export function visitsSince(startedAt: Date, at: Date, now: Date): Date | null {
  const day = (t: Date): number => Math.floor(t.getTime() / DAY_MS);
  const since = new Date(Math.max(startedAt.getTime(), Math.max(day(at) - BRAIN_LEARN_DAYS, day(now) - SITTING_KEEP_DAYS + 1) * DAY_MS));
  return since < at ? since : null;
}

/** The next date something is read, for the staff page. Null once it is over. */
export function nextRead(plan: ExperimentPlan, startedAt: Date, reads: readonly StoredRead[]): Date | null {
  if (reads.some((r) => r.winner !== null)) return null;
  const first = new Date(startedAt.getTime() + plan.readAfterDays * DAY_MS);
  return reads.some((r) => r.due.getTime() === first.getTime()) ? new Date(startedAt.getTime() + plan.againAfterDays * DAY_MS) : first;
}

/** The arm everyone gets after a read: the test's only if it was met. Too few at the last read counts as not met. */
export function winnerOf(plan: ExperimentPlan, verdict: Verdict, last: boolean): string | null {
  if (verdict === 'met') return plan.test;
  if (verdict === 'short' && !last) return null;
  return plan.control;
}

/** A forecast and what happened, grouped: `hits` of `days` on which the brain had said `p`. */
export interface Forecast {
  readonly p: number;
  readonly days: number;
  readonly hits: number;
}
export interface Calibration {
  readonly days: number;
  /** Mean squared miss: 0 is perfect. Null with nothing to score. */
  readonly brier: number | null;
  /** The same for always saying the average: a forecaster must be under this to be worth anything. */
  readonly plain: number | null;
  readonly bins: ReadonlyArray<{ readonly from: number; readonly to: number; readonly days: number; readonly said: number; readonly happened: number }>;
}

/** When it says 30%, does it happen 30% of the time? Bins with nothing in them are left out, never shown as 0. */
export function calibration(forecasts: readonly Forecast[], bins = 10): Calibration {
  const days = forecasts.reduce((n, f) => n + f.days, 0);
  if (days === 0) return { days: 0, brier: null, plain: null, bins: [] };
  const hits = forecasts.reduce((n, f) => n + f.hits, 0);
  const average = hits / days;
  const missed = (said: (f: Forecast) => number): number => forecasts.reduce((sum, f) => sum + f.hits * (1 - said(f)) ** 2 + (f.days - f.hits) * said(f) ** 2, 0) / days;
  const sums = Array.from({ length: bins }, () => ({ days: 0, said: 0, hits: 0 }));
  for (const f of forecasts) {
    const bin = sums[Math.min(bins - 1, Math.max(0, Math.floor(f.p * bins + 1e-9)))] as { days: number; said: number; hits: number };
    bin.days += f.days;
    bin.said += f.p * f.days;
    bin.hits += f.hits;
  }
  return {
    days, brier: missed((f) => f.p), plain: missed(() => average),
    bins: sums.flatMap((b, i) => (b.days > 0 ? [{ from: i / bins, to: (i + 1) / bins, days: b.days, said: b.said / b.days, happened: b.hits / b.days }] : [])),
  };
}

/** GET /api/v1/staff/experiments. Totals over every campus; no player is named. */
export interface StaffExperiment {
  readonly id: JudgedId;
  readonly plan: ExperimentPlan;
  /** `changed`: the plan in the code is not the one it started under, so it is not read. */
  readonly state: 'waiting' | 'running' | 'changed' | 'over';
  readonly startedAt: string | null;
  readonly nextRead: string | null;
  /** The arm that won, once it is over. Everyone gets it when `acts`. */
  readonly winner: string | null;
  readonly reads: ReadonlyArray<{ readonly at: string; readonly due: string; readonly kind: 'read' | 'check'; readonly verdict: Verdict | 'fine'; readonly because: string; readonly numbers: Reading }>;
}
export interface StaffExperimentsResponse {
  /** False: verdicts are written down and nothing changes for players. */
  readonly acts: boolean;
  readonly experiments: readonly StaffExperiment[];
  /** How right the brain's own forecasts were over the last 28 closed days. */
  readonly forecasts: { readonly back: Calibration; readonly paid: Calibration };
}
