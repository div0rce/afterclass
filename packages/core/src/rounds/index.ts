// @quad/core — rounds (docs/FEED.md §7.17): a game's own rules cut down to one short go that is played in
// the feed's card. One thing to do, ten to thirty seconds, one number at the end.
//
// A round is a solo run like any other (docs/RUNS.md): the server deals its seed, the phone sends back what
// the player did, and the server works the score out. It is on no board and earns nothing in the game's shop:
// what it leaves is the round itself, for the next player to beat (docs/MOMENTS.md §5).
import * as bus from '../bus/index.js';
import * as deadline from '../deadline/index.js';
import * as exam from '../exam/index.js';
import * as sq from '../squirrels/index.js';
import { TICK_MS, TPS, type RunRules } from '../runs/index.js';

/** The games with a round, in the order a player who has met none of them is shown them. */
export const ROUND_GAMES = ['bus', 'squirrels', 'sandwich', 'exam', 'deadline'] as const;
export type RoundGame = (typeof ROUND_GAMES)[number];
export const isRoundGame = (raw: unknown): raw is RoundGame => typeof raw === 'string' && (ROUND_GAMES as readonly string[]).includes(raw);

export interface RoundWords {
  /** The one thing there is to do, in two or three words. It is the whole of the teaching. */
  readonly cue: string;
  /** What the number counts. */
  readonly one: string;
  readonly many: string;
  /** What a round that came to nothing says. */
  readonly none: string;
  /** A score worth leaving for somebody else to beat. */
  readonly good: number;
}
export const ROUND_WORDS: Readonly<Record<RoundGame, RoundWords>> = {
  bus: { cue: 'Swipe to shove', one: 'point', many: 'points', none: 'Missed it', good: 100 },
  squirrels: { cue: 'Tap the squirrels', one: 'squirrel', many: 'squirrels', none: 'They ate well', good: 18 },
  sandwich: { cue: 'Tap to drop', one: 'layer', many: 'layers', none: 'All on the floor', good: 12 },
  exam: { cue: 'Hold to peek', one: 'point', many: 'points', none: 'Caught', good: 16 },
  deadline: { cue: 'Drag to click', one: 'point', many: 'points', none: 'Too late', good: 450 },
};

/** "12 squirrels", "1 layer". */
export const countOf = (game: RoundGame, n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? ROUND_WORDS[game].one : ROUND_WORDS[game].many}`;

// ---- Last Bus: one bus ----

/** The longest stop, the ride or the miss after it, and the bus standing still while somebody loses it. */
const BUS_LONGEST = bus.LINE.reduce((n, at) => Math.max(n, bus.shutsAt(at)), 0) + bus.RIDE + bus.MISSED + bus.RAGES * (bus.RAGE_FOR + bus.RAGE_AFTER + 2) + 1;
export const BUS: RunRules<bus.State> = {
  id: 'bus', version: 1,
  maxTicks: BUS_LONGEST,
  maxTouches: BUS_LONGEST,
  start: bus.startRound,
  isTouch: bus.isTouch, touch: bus.touch, step: bus.step,
  over: (s) => s.phase === 'over',
  score: (s) => s.banked,
};

// ---- Eyes Down: the end of a quiz ----

/** What is left on the clock when the round begins. The last seconds count double, as they do in the exam. */
export const EXAM_TICKS = 15 * TPS;
const EXAM_READY = Math.round(0.8 * TPS);
export const EXAM: RunRules<exam.State> = {
  id: 'exam', version: 1,
  maxTicks: EXAM_READY + EXAM_TICKS + 2,
  maxTouches: 400,
  start: (seed) => {
    // A freshman's quiz: peeking is the only way to cheat there is.
    const s = exam.start(seed, {});
    s.t = exam.paperOf(s).ticks - EXAM_TICKS;
    s.wait = EXAM_READY;
    return s;
  },
  isTouch: (nums) => (nums.length === 1 && nums[0] === exam.DO.up) || (nums.length === 2 && nums[0] === exam.DO.peek && exam.isTouch(nums)),
  touch: exam.touch, step: exam.step,
  // Somebody coming over is the end of it: there is no time to keep a straight face.
  over: (s) => s.phase !== 'ready' && s.phase !== 'write',
  score: (s) => (s.phase === 'graded' ? s.points : 0),
};

// ---- Squirrels: your tray, for twenty seconds ----

/** Where in a match the round begins, which decides how fast they come, and how long it lasts. */
const LAWN_FROM = 58_000;
export const LAWN_MS = 20_000;
/** What the computer sends. No guards: there is nothing of its own to look after. */
const LAWN_DECK: sq.Deck = ['sprinter', 'chonk', 'hoodie', 'gang', 'digger', 'coat'];
const LAWN_SKILL = 0.45;
export interface Lawn {
  readonly g: sq.State;
  ticks: number;
}
export const lawnAt = (ticks: number): number => LAWN_FROM + Math.round(ticks * TICK_MS);
export const SQUIRRELS: RunRules<Lawn> = {
  id: 'squirrels', version: 1,
  maxTicks: (LAWN_MS * TPS) / 1000 + 1,
  maxTouches: 400,
  start: (seed) => {
    const g = sq.start(sq.seedWith(seed, null), [sq.DEFAULT_DECK, LAWN_DECK]);
    Object.assign(g, { at: LAWN_FROM, nextWaveAt: LAWN_FROM + 400, nextIncomeAt: LAWN_FROM + sq.INCOME_MS });
    g.sides[1].acorns = 14;
    return { g, ticks: 0 };
  },
  isTouch: (nums) => nums.length === 1 && Number.isSafeInteger(nums[0]) && (nums[0] as number) >= 0,
  touch: (s, [id]) => s.g.outcome === null && sq.apply(s.g, { t: 'tap', seat: 0, id: id as number, at: s.g.at }),
  step: (s) => {
    s.ticks += 1;
    const to = lawnAt(s.ticks);
    for (const cmd of sq.bot(s.g, 1, LAWN_SKILL, s.g.at, to)) sq.apply(s.g, cmd);
    sq.advance(s.g, to);
  },
  over: (s) => s.g.outcome !== null || s.ticks >= (LAWN_MS * TPS) / 1000,
  score: (s) => s.g.sides[0].tapped,
};

// ---- Drunk Deadline: the last half minute (18 or older only, as the game is) ----

export const DESK_TICKS = 30 * TPS;
export const DEADLINE: RunRules<deadline.State> = {
  id: 'deadline', version: 1,
  maxTicks: DESK_TICKS + deadline.END + 2,
  maxTouches: Math.ceil((2 * DESK_TICKS) / deadline.MOVE_EVERY) + 400,
  start: (seed) => {
    const s = deadline.start(seed);
    s.lid = 100;
    s.typed = deadline.KEYS_NEEDED;
    // The lid takes two thumbs and the sentence takes a while, so both are done: find the page, drop the file in, submit.
    s.step = 'tabs';
    s.t = deadline.ROUND - DESK_TICKS;
    return s;
  },
  isTouch: deadline.isTouch, touch: deadline.touch, step: deadline.step,
  // Midnight is midnight here: no email, no extra time.
  over: (s) => s.phase === 'email' || s.phase === 'over',
  score: deadline.score,
};

/** The rounds whose rules are in this package. Fat Sandwich's need its physics, and are beside them (packages/sandwich). */
export const ROUNDS = { bus: BUS, exam: EXAM, squirrels: SQUIRRELS, deadline: DEADLINE } as const;

// ---- What the routes say (docs/API.md) ----

/** A round this reader may play in the feed, and what the game is called where they are (ADR-0062). */
export interface RoundOffer {
  readonly game: RoundGame;
  readonly name: string;
}

/** What came of a round, besides its score. */
export interface RoundLeft {
  /** The round was good enough to be left for somebody else to beat. */
  readonly left: boolean;
  /** Against another player's round: how it went, with their score. */
  readonly against?: { readonly handle: string; readonly outcome: 'beat' | 'level' | 'missed'; readonly score: number; readonly tried: number; readonly beat: number };
}
