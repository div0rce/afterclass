// @quad/core — the endless mix (docs/FEED.md §7): what the feed shows below "You're caught up".
//
// Every card below the line is something to do. Which kind takes the next slot is one pure function
// of stored counts and a seeded generator: the same player, campus day and slot give the same card.
// News above the line has a right order and is ranked by a fixed rule; things to do have none, so
// this is where the feed learns, from what the campus and the player actually do.
import { fnv1a } from '../platform/pulse.js';
import { seeded } from '../platform/offers.js';

/** The kinds of card the mix can show. A kind with nothing to show on a campus is simply never picked. */
export const MIX_KINDS = ['round', 'said', 'call', 'match', 'moment', 'game', 'pixel', 'room', 'board', 'earlier', 'crew', 'hint'] as const;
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
  // A game's own rules cut down to one short go, played in the card (§7.17). It takes every other slot and never runs out.
  round: { rate: 0.6, worth: 1, playable: true, againDays: 0 },
  said: { rate: 0.3, worth: 0.6, playable: true, againDays: 90 },
  call: { rate: 0.5, worth: 0.7, playable: true, againDays: 90 },
  match: { rate: 0.25, worth: 1, playable: true, againDays: 0 },
  // Another player's finished game, left to be played (docs/MOMENTS.md). Each moment is shown once.
  moment: { rate: 0.35, worth: 1, playable: true, againDays: 90 },
  // The reader's own next step in a game (docs/FEED.md §7.15). One card a game a day.
  game: { rate: 0.3, worth: 1, playable: true, againDays: 1 },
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
/** One game takes at most this many slots in any six, whatever kinds of card it is on: no game can take over the reel. */
export const GAME_IN_SIX = 2;
/**
 * A game whose own card the campus has seen fewer times than this is still new to the feed: it takes every
 * other game card, the one shown least first, so that a new game is judged on a fair number of showings.
 */
export const GAME_FLOOR = 40;
/** Kinds that are read and not played. While there are rounds, one of them takes at most one in this many of the cards between rounds. */
export const READING: ReadonlySet<MixKind> = new Set<MixKind>(['board', 'earlier', 'crew', 'hint']);
export const READING_EVERY = 4;
/** A moment of somebody the reader knows counts this much more against another game's. */
export const KNOWN_BOOST = 1.5;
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

/** A rate with a start: as if it had been counted over CAMPUS_PRIOR showings already. */
const settle = (rate: number, { shown, done }: Counts): number => (rate * CAMPUS_PRIOR + Math.min(done, shown)) / (CAMPUS_PRIOR + shown);

/** Done ÷ shown for a kind on a campus, started from the table as if it had been shown CAMPUS_PRIOR times. */
export const campusRate = (kind: MixKind, campus: Counts = NONE): number => settle(MIX[kind].rate, campus);

/** The spread of what one player's rate could be: the campus rate as PLAYER_PRIOR showings, plus their own. */
export const playerSpread = (kind: MixKind, campus: Counts = NONE, mine: Counts = NONE): { a: number; b: number } => spreadOf(campusRate(kind, campus), mine);

function spreadOf(rate: number, mine: Counts): { a: number; b: number } {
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
/** The hash is mixed before it is halved: its lowest bit alone is the same draw in every test that splits on it (`brainArm`). */
export function learnArm(userId: string, day: string, learnFrom: string | null): LearnArm {
  if (learnFrom === null || day < learnFrom) return 'start';
  return seeded(fnv1a(`feed-learn:${userId}`))() < 0.5 ? 'learned' : 'start';
}

/** Something a slot could show: a kind and the one item of it that would be shown. */
export interface Candidate {
  readonly kind: MixKind;
  /** Names the item for "seen is seen": a board, a crew, a fold of news. */
  readonly item: string;
  /** The card is about a friend or someone in the reader's guild. */
  readonly known?: boolean;
  /** The game it is about, by its id in the registry. */
  readonly game?: string;
}

/** One game's counts on one kind of card, by `gameKey`. */
export type GameCounts = Readonly<Record<string, Counts>>;
export const gameKey = (kind: string, game: string): string => `${kind}:${game}`;

/** A card already placed today. */
export interface Placed {
  readonly kind: MixKind;
  readonly known: boolean;
  readonly game?: string | null;
}

export interface MixInput {
  readonly slot: number;
  readonly seed: number;
  /** What each kind would show next. A kind that is about games has one for each game, in the order they would be met. */
  readonly candidates: readonly Candidate[];
  /** What was already placed this campus day, in slot order. */
  readonly before: readonly Placed[];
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
  /** How each game's cards did on the campus, and for this player. Left out: nothing is known. */
  readonly games?: { readonly campus: GameCounts; readonly mine: GameCounts };
  /** Games the player asked to see less of. */
  readonly lessGames?: ReadonlySet<string>;
  /** True: the player has never been sent a mix before today, so the first slots are the starter run. */
  readonly starter?: boolean;
}

/**
 * The starter run (docs/FEED.md §7.5): a new player's first cards below the line, in this order, for what
 * there is to show. Nearly every other one is a game's own first play, so the first minute is a tour of what there is
 * to do. Quad comes first: its pixel is its first play. After it the normal pick takes over.
 */
export const STARTER: readonly MixKind[] = ['pixel', 'game', 'call', 'game', 'moment', 'game', 'match', 'said', 'room', 'crew'];

/** What of the starter run comes next, or null when it has nothing left to show. An entry counts as placed once its kind has been placed as often. */
export function starterKind(candidates: readonly Candidate[], before: MixInput['before']): MixKind | null {
  const last = before[before.length - 1]?.kind;
  const due = new Map<MixKind, number>();
  for (const kind of STARTER) {
    const nth = (due.get(kind) ?? 0) + 1;
    due.set(kind, nth);
    if (kind !== last && before.filter((b) => b.kind === kind).length < nth && candidates.some((c) => c.kind === kind)) return kind;
  }
  return null;
}

export interface MixPick {
  readonly candidate: Candidate;
  /** The slot was a random one: an unbiased read of the kind, kept apart when rates are compared. */
  readonly random: boolean;
}

const lastN = <T>(xs: readonly T[], n: number): T[] => (n <= 0 ? [] : xs.slice(-n));

/** Whether a card keeps its game apart from the ones before it: never twice in a row, nor more than twice in any six. */
const spaced = (before: MixInput['before']) => (c: Candidate): boolean => c.game === undefined
  || (c.game !== before[before.length - 1]?.game && lastN(before, 5).filter((b) => b.game === c.game).length < GAME_IN_SIX);

/** The variety rules (docs/FEED.md §7.4) that say whether a kind may take the next slot at all. */
export function allowedKinds(candidates: readonly Candidate[], before: MixInput['before'], fillers = true): Candidate[] {
  const last = before[before.length - 1]?.kind;
  let pool = candidates.filter((c) => {
    if (c.kind === last) return false; // never two of a kind together
    if (lastN(before, 5).filter((b) => b.kind === c.kind).length >= (IN_SIX[c.kind] ?? IN_SIX.other)) return false; // at most two in any six, three for a call
    if (c.kind === 'pixel' && lastN(before, PIXEL_EVERY - 1).some((b) => b.kind === 'pixel')) return false;
    if (c.kind === 'match' && before.filter((b) => b.kind === 'match').length >= MATCH_A_DAY) return false; // three a day, then only as the filler
    return true;
  });
  // No game twice in a row, and none more than twice in any six, while there is anything else to show.
  const own = spaced(before);
  if (pool.some(own)) pool = pool.filter(own);
  // The fillers: when the rules leave nothing else, a call takes the slot, then the next step in another
  // game, and then a quick match, so the scroll carries on for as long as there is something real to play.
  // Each game has one such card a day, so this ends.
  if (pool.length === 0) {
    const fill = (kind: MixKind): Candidate[] => candidates.filter((c) => c.kind === kind);
    // Between rounds no match is brought back: a round fills that slot.
    return [fill('call'), fill('game').filter(own), fill('game'), fillers ? fill('match') : []].find((some) => some.length > 0) ?? [];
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
 * Which game a kind shows, of the ones it could. A game still new to the feed takes every other game
 * card. Otherwise the starting arm takes the order they came in, and the learned arm draws each game's
 * rate the way a kind's is drawn. One the player asked to see less of stands behind
 * the rest.
 */
function pickGame(pool: readonly Candidate[], input: MixInput, random: () => number): Candidate {
  const first = pool[0] as Candidate;
  if (pool.length === 1) return first;
  const { kind } = first;
  const seen = (c: Candidate): Counts => (c.game === undefined ? NONE : input.games?.campus[gameKey(kind, c.game)] ?? NONE);
  if (kind === 'game' && input.before.filter((b) => b.kind === 'game').length % 2 === 0) {
    const fresh = pool.filter((c) => seen(c).shown < GAME_FLOOR);
    if (fresh.length > 0) return fresh.reduce((least, c) => (seen(c).shown < seen(least).shown ? c : least));
  }
  const less = (c: Candidate): boolean => c.game !== undefined && input.lessGames?.has(c.game) === true;
  const score = (c: Candidate): number => {
    if (input.arm === 'start') return less(c) ? 0 : 1;
    const mine = input.tailor && c.game !== undefined ? input.games?.mine[gameKey(kind, c.game)] ?? NONE : NONE;
    const { a, b } = spreadOf(settle(campusRate(kind, input.campus[kind]), seen(c)), mine);
    return drawBeta(a, b, random) * (c.known ? KNOWN_BOOST : 1) * (less(c) ? LESS_FACTOR : 1);
  };
  return pool.map((c) => ({ c, s: score(c) })).reduce((top, x) => (x.s > top.s ? x : top)).c;
}

const isRound = (c: { readonly kind: MixKind }): boolean => c.kind === 'round';

/**
 * Which game's round comes next: never the game of the card before it, nor one asked to see less of, while
 * there is another. Then the one met longest ago, or for a reader the feed learns from, a draw among the
 * ones not met lately.
 */
function pickRound(rounds: readonly Candidate[], input: MixInput, random: () => number): Candidate {
  const narrow = (pool: readonly Candidate[], keep: (c: Candidate) => boolean): readonly Candidate[] => (pool.some(keep) ? pool.filter(keep) : pool);
  const last = input.before[input.before.length - 1]?.game;
  const pool = narrow(narrow(rounds, (c) => input.lessGames?.has(c.game ?? '') !== true), (c) => c.game !== last);
  const met = input.before.filter(isRound).map((b) => b.game);
  const since = (c: Candidate): number => met.lastIndexOf(c.game);
  if (input.arm === 'learned') {
    const lately = new Set(lastN(met, Math.floor(rounds.length / 2)));
    return pickGame(narrow(pool, (c) => !lately.has(c.game)), input, random);
  }
  return pool.reduce((best, c) => (since(c) < since(best) ? c : best));
}

/**
 * The card for one slot. While a game has a round to play, every other card is one (§7.17), what comes
 * between them is picked as it always was, and a round also takes any slot nothing else can: the feed has
 * no end to reach. With no rounds it is `pickBetween` alone, and null when the rules leave nothing to show.
 */
export function pickSlot(input: MixInput): MixPick | null {
  const rounds = input.candidates.filter(isRound);
  if (rounds.length === 0) return pickBetween(input);
  const last = input.before[input.before.length - 1];
  const round = (): MixPick => ({ candidate: pickRound(rounds, input, seeded(input.seed)), random: false });
  if (last === undefined || !isRound(last)) return round();
  const before = input.before.filter((b) => !isRound(b));
  // What is only read keeps its distance. Two cards about one game are kept apart, unless it is the only game there is.
  const alone = rounds.every((c) => c.game === last.game || input.lessGames?.has(c.game ?? '') === true);
  const read = lastN(before, READING_EVERY - 1).some((b) => READING.has(b.kind));
  const candidates = input.candidates.filter((c) => !isRound(c) && !(read && READING.has(c.kind)) && (alone || c.game === undefined || c.game !== last.game));
  return pickBetween({ ...input, candidates, before, slot: input.slot - (input.before.length - before.length) }, false) ?? round();
}

/**
 * The card for one slot, or null when the rules leave nothing to show. Kinds are scored in a fixed
 * order, so the result never depends on the order the kinds came in. Within a kind, which game.
 */
function pickBetween(input: MixInput, fillers = true): MixPick | null {
  const random = seeded(input.seed);
  if (input.starter === true && input.slot < STARTER.length) {
    // Games are kept apart here as well: a kind with only the last card's game to show waits its turn, while
    // another kind has something else. A pixel does not count as Quad's: its moment is what the campus did with it.
    const apart = input.candidates.filter(spaced(input.before.filter((b) => b.kind !== 'pixel')));
    const from = starterKind(apart, input.before) === null ? input.candidates : apart;
    const kind = starterKind(from, input.before);
    if (kind !== null) {
      const own = from.filter((c) => c.kind === kind);
      // A game not met yet today, a pixel again left out.
      const other = own.filter((c) => c.game === undefined || !input.before.some((b) => b.game === c.game && b.kind !== 'pixel'));
      return { candidate: pickGame(other.length > 0 ? other : own, input, random), random: false };
    }
  }
  const pool = allowedKinds(input.candidates, input.before, fillers);
  const kinds = MIX_KINDS.filter((kind) => pool.some((c) => c.kind === kind));
  const of = (kind: MixKind): Candidate[] => pool.filter((c) => c.kind === kind);
  if (kinds.length === 0) return null;
  if (input.slot % RANDOM_EVERY === RANDOM_EVERY - 1) {
    // Any kind, then any game of it: an unbiased read of both.
    const any = of(kinds[Math.floor(random() * kinds.length)] as MixKind);
    return { candidate: (any.length === 1 ? any[0] : any[Math.floor(random() * any.length)]) as Candidate, random: true };
  }
  let best = kinds[0] as MixKind;
  let top = -1;
  for (const kind of kinds) {
    const s = scoreOf(kind, input, random);
    if (s > top) {
      top = s;
      best = kind;
    }
  }
  return { candidate: pickGame(of(best), input, random), random: false };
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
