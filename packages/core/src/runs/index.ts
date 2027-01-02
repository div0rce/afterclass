// @quad/core — solo runs (docs/RUNS.md): a game one player plays alone for a score that others can
// believe. The server deals a seed, the phone plays it, and the phone sends back what the player did,
// never what they scored. The server plays the same seed with the same touches and reads the score off
// its own copy.
//
// That only works if both copies step alike, so a game's rules are a fixed-step machine: `step` moves
// it one tick and nothing in it reads a clock or a random number of its own. Arithmetic is + - * / and
// Math.sqrt, which every engine rounds the same way, and never Math.sin, pow or hypot, which they do not.

import type { RoundLeft } from '../rounds/index.js';

/** Ticks in a second, for a solo game that names no other. */
export const TPS = 30;
export const TICK_MS = 1000 / TPS;

/** One thing the player did: the tick it landed on, then whatever numbers the game gives it. Whole numbers only. */
export type Touch = readonly number[];
export type Log = readonly Touch[];

/** What a player has of each upgrade: its level, 1 and up. An upgrade they have none of is left out. */
export type Kit = Readonly<Record<string, number>>;
/**
 * plain: nobody brings anything, and in a game with a shop everybody on a campus is dealt the same run
 * that day. Only these are ranked. kit: with what the player has earned. It earns more, and is ranked nowhere.
 * round: one short go by rules of its own, played in the feed (docs/FEED.md §7.17). It earns nothing and is ranked nowhere.
 */
export type RunKind = 'plain' | 'kit' | 'round';
/** What a run is played with beside its seed. Each game reads the ones it has. */
export interface Terms {
  /** What the player brought to a kit run, an empty one included. Left out, it is a plain run. */
  readonly kit?: Kit;
  /** In a game with a ladder: the rung, from 0. */
  readonly rung?: number;
  /** In a game with a rule of the day: the campus day. */
  readonly day?: string;
}

export interface Shop<S> {
  /** Each upgrade and what its levels cost, first to last, in what this game's own runs earn. */
  readonly items: ReadonlyArray<{ readonly id: string; readonly costs: readonly number[] }>;
  /** What a finished run brought in. Nothing at all is allowed. */
  earned(state: S): number;
  /** How far it got, in the game's own steps. The furthest is kept. */
  reach(state: S): number;
}

export interface RunRules<S> {
  readonly id: string;
  /** Goes up when a change would score an old log differently. A run dealt under another version is refused. */
  readonly version: number;
  /** How many kinds of night there are, for a game that is different each day: `start` reads which off `seed % nights`. */
  readonly nights?: number;
  /** Ticks in a second, for a game that needs finer ones than `TPS`. */
  readonly tps?: number;
  /** A game with a ladder (docs/RUNS.md §9): how many rungs it has. The server says which one a run is played on. */
  readonly rungs?: number;
  /** One rule changes each day (docs/RUNS.md §10): `start` is told the campus day. */
  readonly daily?: true;
  /** No run lasts longer than this. */
  readonly maxTicks: number;
  /** More touches than a person makes in the longest run. */
  readonly maxTouches: number;
  start(seed: number, terms?: Terms): S;
  /** What can be earned in this game and worn in it (ADR-0060). Left out, a run is only ever plain. */
  readonly shop?: Shop<S>;
  /** Whether these numbers (the tick left off) are a touch of this game at all. */
  isTouch(nums: readonly number[]): boolean;
  /** The player did this now. False when the moment does not allow it: nothing changed, and a page leaves it out of its log. */
  touch(state: S, nums: readonly number[]): boolean;
  /** One tick. */
  step(state: S): void;
  over(state: S): boolean;
  score(state: S): number;
  /** In a game with a ladder: whether this finished run beat its rung, which opens the next. */
  cleared?(state: S): boolean;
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

/** A kit as it was stored: whole levels this shop sells, and nothing else. */
export function readKit<S>(shop: Shop<S> | undefined, raw: unknown): Kit {
  const had = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, number> = {};
  for (const { id, costs } of shop?.items ?? []) {
    const n = Object.hasOwn(had, id) ? had[id] : 0;
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[id] = Math.min(n, costs.length);
  }
  return out;
}
/** What a kit cost. What a player has left is what they earned less this, so there is no second number to drift. */
export const kitCost = <S>(shop: Shop<S>, kit: Kit): number => shop.items.reduce((sum, { id, costs }) => sum + costs.slice(0, kit[id] ?? 0).reduce((a, b) => a + b, 0), 0);
/** What the next level of an upgrade costs, or null when there is none. */
export const nextCost = <S>(shop: Shop<S>, kit: Kit, id: string): number | null => shop.items.find((i) => i.id === id)?.costs[kit[id] ?? 0] ?? null;
/** The kit with one level more, or why not. */
export function upgrade<S>(shop: Shop<S>, earned: number, kit: Kit, id: string): Kit | 'unknown' | 'full' | 'short' {
  if (!shop.items.some((i) => i.id === id)) return 'unknown';
  const cost = nextCost(shop, kit, id);
  if (cost === null) return 'full';
  return earned - kitCost(shop, kit) < cost ? 'short' : { ...kit, [id]: (kit[id] ?? 0) + 1 };
}

/** Ticks played in one go before a server that is playing a run again sees to anything else. */
const SLICE = 150;

/** Play a log from its seed, a slice at a time. */
function* replaying<S>(rules: RunRules<S>, seed: number, log: Log, until: number, terms?: Terms): Generator<undefined, Replayed<S>> {
  const state = rules.start(seed, terms);
  let i = 0;
  let tick = 0;
  for (; tick < until && !rules.over(state); tick += 1) {
    for (; i < log.length && (log[i] as Touch)[0] === tick; i += 1) rules.touch(state, (log[i] as Touch).slice(1));
    rules.step(state);
    if (tick % SLICE === SLICE - 1) yield undefined;
  }
  return { state, score: rules.score(state), ticks: tick, finished: rules.over(state) };
}

function atOnce<R>(work: Generator<undefined, R>): R {
  for (;;) {
    const at = work.next();
    if (at.done) return at.value;
  }
}

/** Play a log from its seed. `until`: stop after this many ticks, for a run that was left. */
export function replay<S>(rules: RunRules<S>, seed: number, log: Log, until = rules.maxTicks, terms?: Terms): Replayed<S> {
  return atOnce(replaying(rules, seed, log, until, terms));
}

/** A phone's clock and the server's disagree a little, and a page can open a run a moment before the answer lands. */
export const EARLY_MS = 1_500;
/** A dealt run that nobody finished in this long is over. */
export const DEAL_MS = 30 * 60_000;

export type Refusal = 'early' | 'late' | 'log' | 'version' | 'unfinished';

interface Dealt extends Omit<Terms, 'rung'> { readonly seed: number; readonly version: number; readonly beganMs: number; readonly rung?: number | null }
export type Judged<S> = { readonly score: number; readonly ticks: number; readonly log: Log; readonly state: S } | { readonly refused: Refusal };

function* judging<S>(rules: RunRules<S>, run: Dealt, raw: unknown, nowMs: number): Generator<undefined, Judged<S>> {
  if (run.version !== rules.version) return { refused: 'version' };
  const took = nowMs - run.beganMs;
  if (took > DEAL_MS) return { refused: 'late' };
  const log = readLog(rules, raw);
  if (!log) return { refused: 'log' };
  const { kit, rung, day } = run;
  const out = yield* replaying(rules, run.seed, log, rules.maxTicks, { ...(kit ? { kit } : {}), rung: rung ?? 0, ...(day ? { day } : {}) });
  if (!out.finished) return { refused: 'unfinished' };
  // Nobody plays a run faster than it runs.
  if (took + EARLY_MS < (out.ticks * 1000) / tpsOf(rules)) return { refused: 'early' };
  return { score: out.score, ticks: out.ticks, log, state: out.state };
}

/** What a submitted run comes to: a score the server worked out itself, or why there is none. */
export const judge = <S>(rules: RunRules<S>, run: Dealt, raw: unknown, nowMs: number): Judged<S> => atOnce(judging(rules, run, raw, nowMs));

/** The same, letting go between slices: a game with real weight takes the server a tenth of a second to play again. */
export async function judgeGently<S>(rules: RunRules<S>, run: Dealt, raw: unknown, nowMs: number, breathe: () => Promise<unknown>): Promise<Judged<S>> {
  const work = judging(rules, run, raw, nowMs);
  for (;;) {
    const at = work.next();
    if (at.done) return at.value;
    await breathe();
  }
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
/** A player's progress in a game with a shop. */
export interface Gear {
  /** What they have left to spend. Earned in this game and spent in this game, and never sold. */
  readonly coins: number;
  readonly kit: Kit;
  /** The furthest any of their kit runs got. */
  readonly reach: number;
}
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
  /** In a game with a ladder: how many of its rungs the reader has beaten this month. Their next run is on the one after, or on the last. */
  readonly rung?: number;
  /** In a game with a rule of the day: the campus day it is, which names the rule. */
  readonly day?: string;
  /** The campus's color and its own words (bus letters), for the drawing. */
  readonly color: string | null;
  readonly words: CampusWords | null;
  /** What the reader has earned and wears, in a game with a shop. */
  readonly gear?: Gear;
}
export interface RunDeal {
  readonly id: string;
  readonly seed: number;
  readonly version: number;
  readonly kind: RunKind;
  readonly kit: Kit;
  /** In a game with a ladder: the rung this run is played on, from 0. */
  readonly rung?: number;
  /** In a game with a rule of the day: the campus day the run was dealt on. */
  readonly day?: string;
}
export interface GearResponse {
  readonly gear: Gear;
}
export interface RunDone {
  readonly score: number;
  /** The best before this run, or null for a first one. */
  readonly before: number | null;
  /** Where the player's best of today stands on the campus, from 1. Null when they are on no board. */
  readonly place: number | null;
  readonly of: number;
  /** What the run brought in, and what the player has now. Only for a kit run. */
  readonly earned?: number;
  readonly gear?: Gear;
  /** In a game with a ladder: whether the run beat its rung. */
  readonly cleared?: boolean;
  /** Only for a round in the feed: what came of it. `before` is then their best round, and it is on no board. */
  readonly round?: RoundLeft;
}
