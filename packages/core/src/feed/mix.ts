// @quad/core — the endless mix (docs/FEED.md §7): what the feed shows below "You're caught up".
//
// Every card below the line is something to do. Which kind takes the next slot is one pure function
// of stored counts and a seeded generator: the same player, campus day and slot give the same card.
// News above the line has a right order and is ranked by a fixed rule; things to do have none, so
// this is where the feed learns, from what the campus and the player actually do.
import { fnv1a } from '../platform/pulse.js';
import { seeded } from '../platform/offers.js';

/** The kinds of card the mix can show. A kind with nothing to show on a campus is simply never picked. */
export const MIX_KINDS = ['said', 'call', 'match', 'moment', 'pixel', 'room', 'board', 'earlier', 'crew', 'hint'] as const;
export type MixKind = (typeof MIX_KINDS)[number];
export const isMixKind = (value: unknown): value is MixKind => typeof value === 'string' && (MIX_KINDS as readonly string[]).includes(value);

export interface MixSpec {
  /** The share of showings that end in the card's own thing being done: a guess, until real counts replace it. */
  readonly rate: number;
  /** How much one done of this kind is worth against another. */
  readonly worth: number;
  /** The card is a game played in place (a vote, a match, a pixel). */
  readonly playable: boolean;
  /** One item is not shown again inside this many days. Zero: the kind carries its own rule. */
  readonly againDays: number;
}

/** The starting table (docs/FEED.md §7.1). The rates only decide the order until a campus has its own counts. */
export const MIX: Readonly<Record<MixKind, MixSpec>> = {
  said: { rate: 0.3, worth: 0.6, playable: true, againDays: 90 },
  call: { rate: 0.5, worth: 0.7, playable: true, againDays: 90 },
  match: { rate: 0.25, worth: 1, playable: true, againDays: 0 },
  // Another player's finished game, left to be played (docs/MOMENTS.md). Each moment is shown once.
  moment: { rate: 0.35, worth: 1, playable: true, againDays: 90 },
  pixel: { rate: 0.25, worth: 1, playable: true, againDays: 0 },
  room: { rate: 0.2, worth: 0.8, playable: false, againDays: 3 },
  board: { rate: 0.15, worth: 0.8, playable: false, againDays: 1 },
  earlier: { rate: 0.1, worth: 0.3, playable: false, againDays: 90 },
  crew: { rate: 0.1, worth: 0.6, playable: false, againDays: 3 },
  hint: { rate: 0.1, worth: 0.6, playable: false, againDays: 1 },
};

/** The starting rate counts as this many showings on a campus. */
export const CAMPUS_PRIOR = 50;
/** The campus rate counts as this many showings for one player. */
export const PLAYER_PRIOR = 20;
/** One slot in this many is picked at random among the kinds allowed there, and recorded as random. */
export const RANDOM_EVERY = 10;
/** A kind shown today and not done counts this much less, each time, until campus midnight. */
export const FATIGUE = 0.7;
/** "Show less" halves a kind for this many days, and counts as this many showings with nothing done. */
export const LESS_DAYS = 14;
export const LESS_FACTOR = 0.5;
export const LESS_SHOWINGS = 2;
/** Quick matches the pick may place in one campus day; past that a match only fills a slot nothing else can take. */
export const MATCH_A_DAY = 3;
/** A pixel card takes at most one slot in this many. */
export const PIXEL_EVERY = 10;
/** Rows of what a player was shown are deleted after this many days (docs/PRIVACY.md §5). */
export const SHOWN_KEEP_DAYS = 90;
/** A card counts as shown once half of it was on screen this long. */
export const SHOWN_MS = 1000;
/** Cards sent per request. Few, so what the reader does with one card can change the ones after it. */
export const MIX_PAGE = 4;
/** A card left before it counted as shown, but after this long on screen, was flicked past: it counts against its kind for the day. */
export const FLICK_MS = 200;
/** A kind takes at most this many slots in any six. A call may take every other one: it is the card that never runs out. */
export const IN_SIX: Readonly<Partial<Record<MixKind, number>>> & { readonly other: number } = { call: 3, other: 2 };
/** The longest time on screen stored for one card. */
export const DWELL_MAX_MS = 120_000;

/** Counts are kept apart by time of day and by how new the player is. */
export const SITUATIONS = ['day-new', 'day-old', 'night-new', 'night-old'] as const;
export type Situation = (typeof SITUATIONS)[number];
/** Night runs from this campus hour to the morning one. */
export const NIGHT_FROM = 20;
export const NIGHT_UNTIL = 6;
/** A player is new for this many days after joining. */
export const NEW_DAYS = 7;

export function situationOf(campusHour: number, daysSinceJoined: number): Situation {
  const night = campusHour >= NIGHT_FROM || campusHour < NIGHT_UNTIL;
  return `${night ? 'night' : 'day'}-${daysSinceJoined < NEW_DAYS ? 'new' : 'old'}`;
}

export interface Counts {
  readonly shown: number;
  readonly done: number;
}
export type KindCounts = Readonly<Partial<Record<MixKind, Counts>>>;
const NONE: Counts = { shown: 0, done: 0 };

/** Done ÷ shown for a kind on a campus, started from the table as if it had been shown CAMPUS_PRIOR times. */
export function campusRate(kind: MixKind, campus: Counts = NONE): number {
  const done = Math.min(campus.done, campus.shown);
  return (MIX[kind].rate * CAMPUS_PRIOR + done) / (CAMPUS_PRIOR + campus.shown);
}

/** The spread of what one player's rate could be: the campus rate as PLAYER_PRIOR showings, plus their own. */
export function playerSpread(kind: MixKind, campus: Counts = NONE, mine: Counts = NONE): { a: number; b: number } {
  const rate = campusRate(kind, campus);
  const done = Math.min(mine.done, mine.shown);
  return { a: rate * PLAYER_PRIOR + done, b: (1 - rate) * PLAYER_PRIOR + (mine.shown - done) };
}

/** A standard normal draw (Box-Muller) from a uniform generator. */
export function normal(random: () => number): number {
  const u = Math.max(random(), Number.MIN_VALUE);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

/** A Gamma(shape, 1) draw (Marsaglia and Tsang), for shape > 0. */
export function gamma(shape: number, random: () => number): number {
  if (shape < 1) return gamma(shape + 1, random) * Math.pow(Math.max(random(), Number.MIN_VALUE), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(random);
    const v = Math.pow(1 + c * x, 3);
    if (v <= 0) continue;
    const u = Math.max(random(), Number.MIN_VALUE);
    if (Math.log(u) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

/** A Beta(a, b) draw: a rate between 0 and 1, near a / (a + b) when a + b is large and wide when it is small. */
export function drawBeta(a: number, b: number, random: () => number): number {
  const x = gamma(a, random);
  const y = gamma(b, random);
  return x + y > 0 ? x / (x + y) : 0.5;
}

/**
 * How evenly counts are spread, from 0 (one answer took everything) to 1 (every answer the same):
 * the entropy of the shares over the most it could be. Picks which settled split is voted on first.
 */
export function evenness(counts: readonly number[]): number {
  const given = counts.filter((c) => c > 0);
  const total = given.reduce((sum, c) => sum + c, 0);
  if (given.length < 2 || total === 0) return 0;
  const bits = -given.reduce((sum, c) => sum + (c / total) * Math.log2(c / total), 0);
  return bits / Math.log2(given.length);
}

/** The generator for one slot: fixed by the player, the campus day and the slot. */
export const slotSeed = (userId: string, day: string, slot: number): number => fnv1a(`feed-mix:${userId}:${day}:${slot}`);

/** Half of players learn from the first day learning is on; the rest stay on the starting table, so the effect is measured. */
export const LEARN_ARMS = ['learned', 'start'] as const;
export type LearnArm = (typeof LEARN_ARMS)[number];
export function learnArm(userId: string, day: string, learnFrom: string | null): LearnArm {
  if (learnFrom === null || day < learnFrom) return 'start';
  return fnv1a(`feed-learn:${userId}`) % 2 === 0 ? 'learned' : 'start';
}

/** Something a slot could show: a kind and the one item of it that would be shown. */
export interface Candidate {
  readonly kind: MixKind;
  /** Names the item for "seen is seen": a board, a crew, a fold of news. */
  readonly item: string;
  /** The card is about a friend or someone in the reader's guild. */
  readonly known?: boolean;
}

export interface MixInput {
  readonly slot: number;
  readonly seed: number;
  /** At most one candidate per kind: the item of that kind that would be shown next. */
  readonly candidates: readonly Candidate[];
  /** The kinds already placed this campus day, in slot order, and whether each was about someone known. */
  readonly before: ReadonlyArray<{ readonly kind: MixKind; readonly known: boolean }>;
  readonly campus: KindCounts;
  readonly mine: KindCounts;
  /** Showings of each kind today that were not done. */
  readonly missedToday: Readonly<Partial<Record<MixKind, number>>>;
  /** Kinds the player asked to see less of. */
  readonly less: ReadonlySet<MixKind>;
  /** `start`: the starting table decides. `learned`: a draw from the counts. */
  readonly arm: LearnArm;
  /** False: "Don't tailor my feed". The player's own counts are left out. */
  readonly tailor: boolean;
  /** True: the player has never been sent a mix before today, so the first slots are the starter run. */
  readonly starter?: boolean;
}

/**
 * The starter run (docs/FEED.md §7.5): a new player's first cards below the line are one of each
 * kind, in this order, for the kinds that have something to show. Quad is the game a new player meets
 * first: its pixel comes before the quick match, and so does a moment, from Quad when there is one (`leadWith`). After it the normal pick takes over.
 */
export const STARTER: readonly MixKind[] = ['call', 'pixel', 'said', 'moment', 'match', 'room', 'crew'];

export interface MixPick {
  readonly candidate: Candidate;
  /** The slot was a random one: an unbiased read of the kind, kept apart when rates are compared. */
  readonly random: boolean;
}

const lastN = <T>(xs: readonly T[], n: number): T[] => (n <= 0 ? [] : xs.slice(-n));

/** The variety rules (docs/FEED.md §7.4) that say whether a kind may take the next slot at all. */
export function allowedKinds(candidates: readonly Candidate[], before: MixInput['before']): Candidate[] {
  const last = before[before.length - 1]?.kind;
  let pool = candidates.filter((c) => {
    if (c.kind === last) return false; // never two of a kind together
    if (lastN(before, 5).filter((b) => b.kind === c.kind).length >= (IN_SIX[c.kind] ?? IN_SIX.other)) return false; // at most two in any six, three for a call
    if (c.kind === 'pixel' && lastN(before, PIXEL_EVERY - 1).some((b) => b.kind === 'pixel')) return false;
    if (c.kind === 'match' && before.filter((b) => b.kind === 'match').length >= MATCH_A_DAY) return false; // three a day, then only as the filler
    return true;
  });
  // The fillers: when the rules leave nothing else, a call takes the slot, and a quick match when
  // there is no call, so the scroll carries on for as long as there is something real to play.
  if (pool.length === 0) {
    const call = candidates.filter((c) => c.kind === 'call');
    return call.length > 0 ? call : candidates.filter((c) => c.kind === 'match');
  }
  // At least one card in every three is a game played in place, when one may be shown.
  const dry = before.length >= 2 && lastN(before, 2).every((b) => !MIX[b.kind].playable);
  if (dry && pool.some((c) => MIX[c.kind].playable)) pool = pool.filter((c) => MIX[c.kind].playable);
  // One card in every five is about someone the reader knows, when there is one.
  const strangers = before.length >= 4 && lastN(before, 4).every((b) => !b.known);
  if (strangers && pool.some((c) => c.known)) pool = pool.filter((c) => c.known);
  return pool;
}

/** The score of one kind for a slot: its rate (drawn or from the table) × its worth × its fatigue. */
export function scoreOf(kind: MixKind, input: Pick<MixInput, 'campus' | 'mine' | 'missedToday' | 'less' | 'arm' | 'tailor'>, random: () => number): number {
  let rate: number;
  if (input.arm === 'start') rate = MIX[kind].rate;
  else {
    const { a, b } = playerSpread(kind, input.campus[kind], input.tailor ? input.mine[kind] : NONE);
    rate = drawBeta(a, b, random);
  }
  const fatigue = Math.pow(FATIGUE, input.missedToday[kind] ?? 0) * (input.less.has(kind) ? LESS_FACTOR : 1);
  return rate * MIX[kind].worth * fatigue;
}

/**
 * The card for one slot, or null when the rules leave nothing to show. Kinds are scored in a fixed
 * order, so the result never depends on the order the candidates came in.
 */
export function pickSlot(input: MixInput): MixPick | null {
  if (input.starter === true && input.slot < STARTER.length) {
    const placed = new Set(input.before.map((b) => b.kind));
    const kind = STARTER.find((k) => !placed.has(k) && input.candidates.some((c) => c.kind === k));
    const candidate = input.candidates.find((c) => c.kind === kind);
    if (candidate) return { candidate, random: false };
  }
  const pool = allowedKinds(input.candidates, input.before).sort((x, y) => MIX_KINDS.indexOf(x.kind) - MIX_KINDS.indexOf(y.kind));
  if (pool.length === 0) return null;
  const random = seeded(input.seed);
  if (input.slot % RANDOM_EVERY === RANDOM_EVERY - 1) {
    return { candidate: pool[Math.floor(random() * pool.length)] as Candidate, random: true };
  }
  let best = pool[0] as Candidate;
  let top = -1;
  for (const c of pool) {
    const s = scoreOf(c.kind, input, random);
    if (s > top) {
      top = s;
      best = c;
    }
  }
  return { candidate: best, random: false };
}

// ---- Call it (docs/FEED.md §7.12) -----------------------------------------------------------------

/** Settled days a call may be cut from, and how many of them one request reads. */
export const CALL_DAYS = 14;
export const CALL_LOOK = 6;
/** Of one prompt's answers, the most given this many are paired. */
export const CALL_ANSWERS = 8;

export interface CallAnswer {
  readonly id: string;
  readonly answer: string;
  /** Counted players who gave it. */
  readonly count: number;
}

export interface CallPair {
  /** Names the pair for "seen is seen": the day, the prompt and both answers, whichever is shown first. */
  readonly item: string;
  /** In the order the card shows them. */
  readonly sides: readonly [CallAnswer, CallAnswer];
}

/**
 * Every call one settled prompt gives: each two of its most given answers that different numbers of
 * players gave. Two answers level with each other are no call: there would be no right side. Which
 * answer stands first is fixed by the pair itself, so the larger is not always on one side.
 */
export function callPairs(day: string, promptId: string, answers: readonly CallAnswer[]): CallPair[] {
  const given = answers.filter((a) => a.count > 0).sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1)).slice(0, CALL_ANSWERS);
  const out: CallPair[] = [];
  for (let i = 0; i < given.length; i++) {
    for (let j = i + 1; j < given.length; j++) {
      const a = given[i] as CallAnswer;
      const b = given[j] as CallAnswer;
      if (a.count === b.count) continue;
      const [x, y] = a.id < b.id ? [a, b] : [b, a];
      const item = `${day}:${promptId}:${x.id}~${y.id}`;
      out.push({ item, sides: fnv1a(`feed-call:${item}`) % 2 === 0 ? [x, y] : [y, x] });
    }
  }
  return out;
}

/** The order one reader meets calls in: fixed for them, different for the next reader, and mixed across days and prompts. */
export function callOrder<T extends { readonly item: string }>(pairs: readonly T[], userId: string): T[] {
  return [...pairs].sort((a, b) => fnv1a(`feed-call:${userId}:${a.item}`) - fnv1a(`feed-call:${userId}:${b.item}`) || (a.item < b.item ? -1 : 1));
}
