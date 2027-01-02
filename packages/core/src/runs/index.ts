// @quad/core — solo runs (docs/RUNS.md): a game one player plays alone for a score that others can
// believe. The server deals a seed, the phone plays it, and the phone sends back what the player did,
// never what they scored. The server plays the same seed with the same touches and reads the score off
// its own copy.
//
// That only works if both copies step alike, so a game's rules are a fixed-step machine: `step` moves
// it one tick and nothing in it reads a clock or a random number of its own. Arithmetic is + - * / and
// Math.sqrt, which every engine rounds the same way, and never Math.sin, pow or hypot, which they do not.

/** Ticks in a second, for a solo game that names no other. */
export const TPS = 30;
export const TICK_MS = 1000 / TPS;

/** One thing the player did: the tick it landed on, then whatever numbers the game gives it. Whole numbers only. */
export type Touch = readonly number[];
export type Log = readonly Touch[];

export interface RunRules<S> {
  readonly id: string;
  /** Goes up when a change would score an old log differently. A run dealt under another version is refused. */
  readonly version: number;
  /** How many kinds of night there are, for a game that is different each day: `start` reads which off `seed % nights`. */
  readonly nights?: number;
  /** Ticks in a second, for a game that needs finer ones than `TPS`. */
  readonly tps?: number;
  /** No run lasts longer than this. */
  readonly maxTicks: number;
  /** More touches than a person makes in the longest run. */
  readonly maxTouches: number;
  start(seed: number): S;
  /** Whether these numbers (the tick left off) are a touch of this game at all. */
  isTouch(nums: readonly number[]): boolean;
  /** The player did this now. False when the moment does not allow it: nothing changed, and a page leaves it out of its log. */
  touch(state: S, nums: readonly number[]): boolean;
  /** One tick. */
  step(state: S): void;
  over(state: S): boolean;
  score(state: S): number;
}

export const tpsOf = (rules: Pick<RunRules<unknown>, 'tps'>): number => rules.tps ?? TPS;

/** Seeds are 32-bit, never zero. */
export const SEED_MAX = 0xffffffff;
export const isSeed = (raw: unknown): raw is number => typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= SEED_MAX;

/** Which of a game's nights a day is: the next day is the next one, round and round. `day`: YYYY-MM-DD on the campus. */
export const nightOf = (nights: number, day: string): number => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) % nights;
/** The seed nearest to this one that is dealt on that night. */
export function seedFor(nights: number, seed: number, night: number): number {
  const near = seed - (seed % nights) + night;
  return near <= 0 ? near + nights : near > SEED_MAX ? near - nights : near;
}

/** A random stream kept as one number inside a game's state, so a state can be copied and carried on. */
export interface Dice {
  dice: number;
}
/** The next number of the stream, 0 up to but not including `n`. */
export function roll(s: Dice, n: number): number {
  s.dice = (s.dice + 0x6d2b79f5) >>> 0;
  let t = s.dice;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) % n;
}

/** A log as it arrived: whole numbers, in order, within the run. Null when it is not one. */
export function readLog<S>(rules: RunRules<S>, raw: unknown): Log | null {
  if (!Array.isArray(raw) || raw.length > rules.maxTouches) return null;
  let last = 0;
  for (const t of raw as unknown[]) {
    if (!Array.isArray(t) || t.length === 0 || t.length > 8 || !t.every((n) => Number.isSafeInteger(n))) return null;
    const [tick, ...nums] = t as number[];
    if (tick === undefined || tick < last || tick >= rules.maxTicks || !rules.isTouch(nums)) return null;
    last = tick;
  }
  return raw as Log;
}

export interface Replayed<S> {
  readonly state: S;
  readonly score: number;
  /** Ticks the run lasted. */
  readonly ticks: number;
  /** False when the log stops before the game did: the player walked away, and there is no score to keep. */
  readonly finished: boolean;
}

/** Play a log from its seed. `until`: stop after this many ticks, for a run that was left. */
export function replay<S>(rules: RunRules<S>, seed: number, log: Log, until = rules.maxTicks): Replayed<S> {
  const state = rules.start(seed);
  let i = 0;
  let tick = 0;
  for (; tick < until && !rules.over(state); tick += 1) {
    for (; i < log.length && (log[i] as Touch)[0] === tick; i += 1) rules.touch(state, (log[i] as Touch).slice(1));
    rules.step(state);
  }
  return { state, score: rules.score(state), ticks: tick, finished: rules.over(state) };
}

/** A phone's clock and the server's disagree a little, and a page can open a run a moment before the answer lands. */
export const EARLY_MS = 1_500;
/** A dealt run that nobody finished in this long is over. */
export const DEAL_MS = 30 * 60_000;

export type Refusal = 'early' | 'late' | 'log' | 'version' | 'unfinished';

/** What a submitted run comes to: a score the server worked out itself, or why there is none. */
export function judge<S>(rules: RunRules<S>, run: { readonly seed: number; readonly version: number; readonly beganMs: number }, raw: unknown, nowMs: number): { readonly score: number; readonly ticks: number; readonly log: Log; readonly state: S } | { readonly refused: Refusal } {
  if (run.version !== rules.version) return { refused: 'version' };
  const took = nowMs - run.beganMs;
  if (took > DEAL_MS) return { refused: 'late' };
  const log = readLog(rules, raw);
  if (!log) return { refused: 'log' };
  const out = replay(rules, run.seed, log);
  if (!out.finished) return { refused: 'unfinished' };
  // Nobody plays a run faster than it runs.
  if (took + EARLY_MS < (out.ticks * 1000) / TPS) return { refused: 'early' };
  return { score: out.score, ticks: out.ticks, log, state: out.state };
}

// ---- What the routes say (docs/API.md) ----

import type { PlayerCard } from '../platform/index.js';
import type { CampusWords } from '../tenant/index.js';

/** One line of a game's board. */
export interface RunRow {
  readonly place: number;
  readonly player: PlayerCard;
  readonly score: number;
  readonly you: boolean;
}
/** Whether a player may play a game for adults (ADR-0050). `age`: they have not said. */
export type Standing = 'player' | 'minor' | 'age';
export interface RunHome {
  readonly open: boolean;
  /** Only in a game for adults that is on, and only when the reader may not play it: nothing else is sent then. */
  readonly standing?: Exclude<Standing, 'player'>;
  /** What the game is called where the reader is (ADR-0062). Left out while it is not open to them. */
  readonly name?: string;
  /** Only in a game that is different each night: which one tonight is, and the ones the reader has beaten this month. */
  readonly nights?: { readonly tonight: number; readonly beaten: readonly number[] };
  /** The reader's best, ever and today. Null until they finish one. */
  readonly best: number | null;
  readonly today: number | null;
  /** The campus's best of today, each player once. */
  readonly top: readonly RunRow[];
  /** The campus's color and its own words (bus letters), for the drawing. */
  readonly color: string | null;
  readonly words: CampusWords | null;
}
export interface RunDeal {
  readonly id: string;
  readonly seed: number;
  readonly version: number;
}
export interface RunDone {
  readonly score: number;
  /** The best before this run, or null for a first one. */
  readonly before: number | null;
  /** Where the player's best of today stands on the campus, from 1. Null when they are on no board. */
  readonly place: number | null;
  readonly of: number;
}
