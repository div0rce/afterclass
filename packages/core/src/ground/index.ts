// @quad/core — Common Ground (docs/GROUND.md, ADR-0053): two strangers, one wilderness, and a promise
// made before you know whether you can keep it. Pure: every rule and every number of the game is here or
// in `clearing.ts`. The API holds the camp and rolls the dice; a page is only ever sent `viewOf`.
//
// A day is a turn, never a date. Both players take theirs in their own time, and the night falls once
// both have: nothing in this file reads a clock to move a camp on.
import type { PlayerCard } from '../platform/index.js';
import { PATH_TICKS, DARK_TICKS, PLACES, PLACE_PERCENT, TICK_MS, WIND, darkOf, haulOf, isTrail, layOut, stroll, walk, type ClearingSpec, type Good, type Place, type Sky, type Stores } from './clearing.js';
import {
  BUILDS, THINGS, FOG_PERCENT, FROST, PLACE_FROM, PLENTY_PERCENT, SMOKED, WATCH, WATCH_ALONE, WATCH_BOTH, WOLVES_TAKE, WOLVES_TAKE_DOG, dayOf, isGoodWord, isWolves, madeGood, marked,
  type Ask, type Build, type Goods, type Mark, type Roll, type Thing, type Visitor,
} from './days.js';

export * from './clearing.js';
export * from './days.js';

export const GROUND = 'ground';

// ---- The numbers ------------------------------------------------------------------------------------

export const START = { wood: 6, food: 6, health: 10 } as const;
export const FULL_HEALTH = 10;
/** What one night takes from each player. */
export const NIGHT = { wood: 3, food: 2 } as const;
/** One more wood a night after every ten days. */
export const COLDER_EVERY = 10;
/** Every seventh day is a storm, and that night costs double. */
export const STORM_EVERY = 7;
/** Health lost for each thing you run short of in a night: wood, food or both. */
export const SHORT_HURTS = 3;
/** Health back after a night with enough of both. */
export const GOOD_NIGHT = 1;
/** Health for both when a promise is kept. Silence makes no promise, so it earns none. */
export const KEPT_HEALS = 1;
export const REST_HEALS = 2;
/** Each hut takes one wood off both players' nights. */
export const MOST_HUTS = 3;
export const HUT_WOOD = 5;
/** What one fire for two burns, as a share of what two would. */
export const SHARED_PERCENT = 85;
/** What one person can bring back in an evening, as a share of what an ordinary night costs them. */
export const ALONE_PERCENT = 80;
/** The woods thin out: this much less of it after every ten days, down to `THIN_LEAST`. It is what makes two of you matter more the longer you last. */
export const THINS_BY = 4;
export const THIN_LEAST = 40;
/** From this day together "Take everything and go" can come up, and how often it does: once in this many. */
export const LEAVE_FROM = 5;
export const LEAVE_ONE_IN = 5;
/** On the wolves' night the watch is not among the two things you can do once in this many. */
export const WATCH_ONE_OUT_IN = 5;
/** The most anybody walks away with. */
export const CARRY = 12;
/** The most that can be asked for at once. */
export const MOST_ASKED = 12;
/** What each player has asked for when they meet. */
export const OPENING_ASKS: readonly [Goods, Goods] = [{ good: 'wood', n: 3 }, { good: 'food', n: 2 }];

/** How long a player looks for a partner before the computer sits down. */
export const COMPUTER_AFTER_MS = 8_000;
/** A player who is still looking has asked within this long. */
export const LOOKING_MS = 6_000;
/** A partner away this long can be left without it being a betrayal. */
export const AWAY_MS = 24 * 3_600_000;
/** The page has this long after dark to send what it did, before the evening has to be walked again. */
export const LATE_MS = 15_000;
/** A player who did their last thing this long ago is told when the night falls without them. */
export const TELL_AFTER_MS = 2 * 60_000;
/** A finished run is deleted after this many days. The best number stays. */
export const KEEP_DAYS = 30;
/** A run is told to the campus from this many days, and again every so many after. */
export const TELL_EVERY = 10;
/** A betrayal is news from the first day one can happen. */
export const TELL_BETRAYAL_FROM = LEAVE_FROM;
/** A try at somebody's run is open this long: a run is played when there is a minute, not in one go. */
export const TRY_DAYS = 14;

// ---- What a camp is ---------------------------------------------------------------------------------

export type SeatNo = 0 | 1;
export const other = (seat: SeatNo): SeatNo => (seat === 0 ? 1 : 0);
export const SEATS = [0, 1] as const;

export const ANSWERS = ['okay', 'no', 'silent'] as const;
export type Answer = (typeof ANSWERS)[number];
export const isAnswer = (raw: unknown): raw is Answer => typeof raw === 'string' && (ANSWERS as readonly string[]).includes(raw);

/**
 * What a player can turn out to be able to do.
 * Giving something up: `send`, `settle` (what they still owe) and `watch` (stay up for the wolves). Leaning on them: `lean` (sleep at their fire, burning their wood), `rest`
 * (do nothing and heal), `chop` (tomorrow's evening is all wood). Common ground: `hut`, `build`, and `share`
 * (one fire for two, out of both woodpiles). And `leave`.
 */
export type Option =
  | { readonly do: 'send' | 'settle'; readonly good: Good; readonly n: number }
  | { readonly do: 'build'; readonly what: Build }
  | { readonly do: 'watch' | 'lean' | 'rest' | 'chop' | 'hut' | 'share' | 'leave' };
export type Deed = Option['do'];
export type Kind = 'trust' | 'dependence' | 'common' | 'betrayal';
const KINDS: Readonly<Record<Deed, Kind>> = { send: 'trust', settle: 'trust', watch: 'trust', build: 'common', lean: 'dependence', rest: 'dependence', chop: 'dependence', hut: 'common', share: 'common', leave: 'betrayal' };
export const kindOf = (option: Option): Kind => KINDS[option.do];

export interface Turn {
  /** Where this evening can be spent: one place, or two to pick from. */
  readonly places: readonly ClearingSpec[];
  /** Which of them they set out for. There is no changing it once they have. */
  readonly went: number | null;
  /** When the evening's twenty seconds began, on the server's clock. */
  readonly gatherAt: number | null;
  readonly haul: (Stores & { readonly back: boolean }) | null;
  readonly answer: Answer | null;
  /** Drawn the moment the answer locks, and not before: until then there is nothing here to leak. */
  readonly options: readonly [Option, Option] | null;
  /** Whether what was asked for was there to give when the options came up. */
  readonly had: boolean;
  readonly pick: SeatNo | null;
  readonly ask: Ask | null;
  /** Whether they have dealt with whoever is at the fire today. */
  readonly dealt: boolean;
}

export interface Seat extends Stores {
  /** The day of their own run they are living. It goes with them from camp to camp. */
  readonly day: number;
  readonly health: number;
  /** What they have asked the other for. */
  readonly ask: Ask;
  /** What is left of a promise they did not keep. */
  readonly owes: Goods | null;
  /** What became of each okay they gave here, the newest last. Both can see it. */
  readonly word: readonly Mark[];
  readonly turn: Turn;
  /** When they last did anything, on the server's clock. */
  readonly seenAt: number;
}

/** One player's side of a finished day. The other player reads it only when the run is over. */
export interface SideRecord {
  readonly day: number;
  readonly asked: Ask;
  readonly answer: Answer;
  readonly options: readonly [Option, Option];
  readonly pick: SeatNo;
  readonly had: boolean;
  readonly kept: boolean;
  /** What reached them in the night. */
  readonly got: Stores;
  /** What was carried off when the other one left. */
  readonly lost: Stores;
  /** What the wolves had. */
  readonly took: Stores;
  readonly burned: Stores;
  readonly short: readonly Good[];
  readonly health: number;
  readonly change: number;
  readonly died: boolean;
}
export interface DayRecord {
  readonly day: number;
  readonly storm: readonly [boolean, boolean];
  readonly huts: number;
  /** The wolves came that night. */
  readonly wolves: boolean;
  readonly sides: readonly [SideRecord, SideRecord];
}

export interface Camp {
  /** Days these two have been here together, from 1. */
  readonly day: number;
  readonly huts: number;
  /** What else stands here, and the dog. */
  readonly things: readonly Thing[];
  readonly sky: Sky;
  readonly visitor: Visitor | null;
  readonly seats: readonly [Seat, Seat];
  readonly dawnAt: number;
  readonly last: DayRecord | null;
  /** The day the computer took over a seat whose player had gone. */
  readonly tookOver: number | null;
}

/** What a player brings to a camp. */
export interface Pack extends Stores {
  readonly day: number;
  readonly health: number;
  readonly huts: number;
  readonly things: readonly Thing[];
}
export const NEW_PACK: Pack = { ...START, day: 1, huts: 0, things: [] };

/** A camp kept since before days had a sky, places or a word, with the plain ones in their place. */
export function thaw(kept: Camp): Camp {
  const seat = (s: Seat): Seat => {
    const { clearing, ...turn } = s.turn as Turn & { readonly clearing?: ClearingSpec };
    return { ...s, owes: s.owes ?? null, word: s.word ?? [], turn: { ...turn, places: turn.places ?? (clearing ? [clearing] : []), went: turn.went ?? (turn.gatherAt === null ? null : 0), dealt: turn.dealt ?? false } };
  };
  return { ...kept, things: kept.things ?? [], sky: kept.sky ?? 'clear', visitor: kept.visitor ?? null, seats: [seat(kept.seats[0]), seat(kept.seats[1])] };
}
export const thawPack = (kept: Pack): Pack => ({ ...kept, things: kept.things ?? [] });

// ---- Nights -----------------------------------------------------------------------------------------

export const isStorm = (day: number): boolean => day % STORM_EVERY === 0;
/** An ordinary night on this day of a run, before huts and storms. */
export const plainNight = (day: number): Stores => ({ wood: NIGHT.wood + Math.trunc((day - 1) / COLDER_EVERY), food: NIGHT.food });
/** What stands at a camp, and what is over it, as far as a night goes. */
export interface Shelter {
  readonly huts: number;
  readonly things?: readonly Thing[];
  readonly sky?: Sky;
}
/** What tonight takes from one player. */
export function nightCost(day: number, { huts, things = [], sky = 'clear' }: Shelter): Stores {
  const { wood, food } = plainNight(day);
  const times = isStorm(day) ? 2 : 1;
  return { wood: (Math.max(0, wood - huts) + (sky === 'frost' ? FROST : 0)) * times, food: Math.max(0, food - (things.includes('smokehouse') ? SMOKED : 0)) * times };
}
/** Nights until the next storm: 0 when it is tonight. */
export const stormIn = (day: number): number => (STORM_EVERY - (day % STORM_EVERY)) % STORM_EVERY;
/** What one person can expect to bring back on this day. */
export function parOf(day: number): number {
  const { wood, food } = plainNight(day);
  const percent = Math.max(THIN_LEAST, ALONE_PERCENT - THINS_BY * Math.trunc((day - 1) / COLDER_EVERY));
  return Math.round(((wood + food) * percent) / 100);
}

// ---- A turn -----------------------------------------------------------------------------------------

export type Step = 'gather' | 'answer' | 'choose' | 'ask' | 'done';
export function stepOf(turn: Turn): Step {
  if (turn.haul === null) return 'gather';
  if (turn.answer === null) return 'answer';
  if (turn.pick === null) return 'choose';
  return turn.ask === null ? 'ask' : 'done';
}

const swap = <T>(pair: readonly [T, T], seat: SeatNo, value: T): readonly [T, T] => (seat === 0 ? [value, pair[1]] : [pair[0], value]);
const seated = (camp: Camp, seat: SeatNo, change: Partial<Seat>, now: number): Camp => ({ ...camp, seats: swap(camp.seats, seat, { ...camp.seats[seat], ...change, seenAt: now }) });

/** How a place leans, in points of every hundred that are wood. */
const PLACE_LEANS: Readonly<Record<Place, number>> = { woods: 0, river: -25, den: 0, deep: 10 };

/**
 * One side's woods are rich in wood on the day the other's are rich in food, so each has what the other
 * lacks. From day 3 there are two places to pick from: the newest one on the day it opens.
 */
function turnFor(day: number, lean: number, chop: boolean, { sky, things }: Pick<Camp, 'sky' | 'things'>, roll: Roll): Turn {
  const { wood, food } = plainNight(day);
  const even = Math.round((100 * wood) / (wood + food));
  const open = PLACES.filter((p) => PLACE_FROM[p] <= day);
  const fresh = open.filter((p) => day > 1 && PLACE_FROM[p] === day);
  const at: Place[] = [...fresh];
  while (at.length < Math.min(2, open.length)) {
    const left = open.filter((p) => !at.includes(p));
    at.push(left[roll(left.length)]!);
  }
  const skyPercent = sky === 'plenty' ? PLENTY_PERCENT : sky === 'fog' ? FOG_PERCENT : 100;
  const blows = sky === 'wind' ? (roll(2) === 0 ? WIND : -WIND) : 0;
  const places = at.map((place): ClearingSpec => ({
    seed: roll(2 ** 31 - 1),
    par: Math.max(1, Math.round((parOf(day) * (chop ? 1.5 : 1) * PLACE_PERCENT[place] * skyPercent) / 10_000)),
    woodIn100: chop ? 95 : Math.max(10, Math.min(90, even + lean + PLACE_LEANS[place])),
    ...(place === 'woods' ? {} : { place }), ...(things.includes('path') ? { dark: DARK_TICKS + PATH_TICKS } : {}), ...(blows ? { wind: blows } : {}), ...(things.includes('sled') ? { sled: true } : {}),
  }));
  return { places, went: null, gatherAt: null, haul: null, answer: null, options: null, had: false, pick: null, ask: null, dealt: false };
}
const LEAN = 30;
function leans(roll: Roll): readonly [number, number] {
  return roll(2) === 0 ? [LEAN, -LEAN] : [-LEAN, LEAN];
}

/** Two players meet. Whoever still has huts stands in them: the camp is at theirs. */
export function meet(packs: readonly [Pack, Pack], roll: Roll, now: number): Camp {
  const lean = leans(roll);
  const things = THINGS.filter((t) => packs.some((p) => p.things.includes(t)));
  const over = { sky: 'clear', things } as const;
  const seat = (i: SeatNo): Seat => {
    const { day, health, wood, food } = packs[i];
    return { day, health, wood, food, ask: OPENING_ASKS[i], owes: null, word: [], turn: turnFor(day, lean[i], false, over, roll), seenAt: now };
  };
  return { day: 1, huts: Math.max(packs[0].huts, packs[1].huts), ...over, visitor: null, seats: [seat(0), seat(1)], dawnAt: now, last: null, tookOver: null };
}

/** Why something was refused. `turn`: it is not the time for that. `bad`: not a thing anyone could send. `early`: sent before it could have happened. `late`: the evening has to be walked again. `short`: they have not got it. */
export type Refusal = 'turn' | 'bad' | 'early' | 'late' | 'short';
export type Result = { readonly ok: true; readonly camp: Camp } | { readonly ok: false; readonly why: Refusal };
const done = (camp: Camp): Result => ({ ok: true, camp });
const no = (why: Refusal): Result => ({ ok: false, why });

/** The evening begins, in one of the places there are. Asked again before it is finished, the same place starts over. */
export function setOut(camp: Camp, seat: SeatNo, place: unknown, now: number): Result {
  const { turn } = camp.seats[seat];
  if (stepOf(turn) !== 'gather') return no('turn');
  const went = turn.went ?? (place === undefined ? 0 : place);
  if (typeof went !== 'number' || !turn.places[went]) return no('bad');
  return done(seated(camp, seat, { turn: { ...turn, went, gatherAt: now } }, now));
}
/** Where a player is spending the evening, once they have set out. */
export const placeOf = (turn: Turn): ClearingSpec | null => (turn.went === null ? null : (turn.places[turn.went] ?? null));

/** Deal with whoever is at the fire: one swap each with a trader, or something to eat for the dog, which then stays. */
export function deal(camp: Camp, seat: SeatNo, now: number): Result {
  const s = camp.seats[seat];
  const v = camp.visitor;
  if (!v || s.turn.dealt || stepOf(s.turn) === 'done' || (v.who === 'dog' && camp.things.includes('dog'))) return no('turn');
  if (s[v.wants.good] < v.wants.n) return no('short');
  const after = { wood: s.wood, food: s.food };
  after[v.wants.good] -= v.wants.n;
  if (v.who === 'trader') after[v.gives.good] += v.gives.n;
  // What the evening offers was drawn from what is in hand, and is paid for when it is picked: a swap leaves enough for either.
  if (stepOf(s.turn) === 'choose' && s.turn.options?.some((o) => priceOf(o).wood > after.wood || priceOf(o).food > after.food)) return no('short');
  const next = seated(camp, seat, { ...after, turn: { ...s.turn, dealt: true } }, now);
  return done(v.who === 'dog' ? { ...next, things: [...next.things, 'dog'] } : next);
}

/** Back from the clearing. What was brought is worked out here from the headings; the page only says where it walked. */
export function comeBack(camp: Camp, seat: SeatNo, trail: unknown, now: number): Result {
  const s = camp.seats[seat];
  const spec = placeOf(s.turn);
  if (stepOf(s.turn) !== 'gather' || s.turn.gatherAt === null || !spec) return no('turn');
  const dark = darkOf(spec);
  if (!isTrail(trail, dark)) return no('bad');
  const took = now - s.turn.gatherAt;
  if (took < trail.end * TICK_MS) return no('early');
  if (took > dark * TICK_MS + LATE_MS) return no('late');
  const haul = haulOf(walk(layOut(spec), trail));
  return done(seated(camp, seat, { wood: s.wood + haul.wood, food: s.food + haul.food, turn: { ...s.turn, haul } }, now));
}

/** What a player could do now, kind by kind, with how often each comes up inside its kind. */
function pool(camp: Camp, seat: SeatNo): Readonly<Record<'trust' | 'dependence' | 'common', readonly (readonly [Option, number])[]>> {
  const s = camp.seats[seat];
  const asked = camp.seats[other(seat)].ask;
  const common: [Option, number][] = [[{ do: 'share' }, 2]];
  if (camp.huts < MOST_HUTS && s.wood >= HUT_WOOD) common.push([{ do: 'hut' }, 3]);
  for (const what of Object.keys(BUILDS) as Build[]) if (s.day >= BUILDS[what].from && s.wood >= BUILDS[what].wood && !camp.things.includes(what)) common.push([{ do: 'build', what }, 2]);
  const dependence: [Option, number][] = [[{ do: 'lean' }, 1], [{ do: 'rest' }, 1], [{ do: 'chop' }, 1]];
  if (asked.good === 'watch') return { trust: [[{ do: 'watch' }, 1]], common, dependence };
  const spare: Good = asked.good === 'wood' ? 'food' : 'wood';
  const half = Math.trunc(asked.n / 2);
  const trust: [Option, number][] = [];
  if (s[asked.good] >= asked.n) trust.push([{ do: 'send', good: asked.good, n: asked.n }, 3]);
  if (half >= 1 && s[asked.good] >= half) trust.push([{ do: 'send', good: asked.good, n: half }, 1]);
  if (s[spare] >= 2) trust.push([{ do: 'send', good: spare, n: 2 }, 1]);
  const pay = duePay(s);
  if (pay) trust.push([{ do: 'settle', ...pay }, 3]);
  return { trust, common, dependence };
}
/** What somebody who owes could pay back now: all of it, or what they have when that is half or more. */
function duePay(s: Seat): Goods | null {
  if (!s.owes) return null;
  const n = Math.min(s.owes.n, s[s.owes.good]);
  return n > 0 && n * 2 >= s.owes.n ? { good: s.owes.good, n } : null;
}
function weighted(from: readonly (readonly [Option, number])[], roll: Roll): Option {
  let at = roll(from.reduce((sum, [, w]) => sum + w, 0));
  for (const [option, w] of from) {
    if (at < w) return option;
    at -= w;
  }
  return from[0]![0];
}

/** The two things a player finds they can do: two different kinds of the three, and never one they cannot pay for. */
export function draw(camp: Camp, seat: SeatNo, roll: Roll): readonly [Option, Option] {
  const all = pool(camp, seat);
  const kinds = (['trust', 'dependence', 'common'] as const).filter((k) => all[k].length > 0);
  const watch = camp.seats[other(seat)].ask.good === 'watch';
  // On the wolves' night there is the watch to keep four times in five. Somebody who owes, and can pay, is not kept from giving.
  const out = kinds.length < 3 ? -1 : watch ? (roll(WATCH_ONE_OUT_IN) === 0 ? 0 : 1 + roll(2)) : duePay(camp.seats[seat]) ? 1 + roll(2) : roll(3);
  const [a, b] = kinds.filter((_, i) => i !== out) as ['trust' | 'dependence' | 'common', 'trust' | 'dependence' | 'common'];
  let pair: readonly [Option, Option] = [weighted(all[a], roll), weighted(all[b], roll)];
  if (!watch && camp.day >= LEAVE_FROM && roll(LEAVE_ONE_IN) === 0) pair = [pair[0], { do: 'leave' }];
  return roll(2) === 0 ? pair : [pair[1], pair[0]];
}

/** The promise. It locks here, and only then are the options drawn. */
export function say(camp: Camp, seat: SeatNo, answer: unknown, roll: Roll, now: number): Result {
  const s = camp.seats[seat];
  if (stepOf(s.turn) !== 'answer') return no('turn');
  if (!isAnswer(answer)) return no('bad');
  const asked = camp.seats[other(seat)].ask;
  return done(seated(camp, seat, { turn: { ...s.turn, answer, options: draw(camp, seat, roll), had: asked.good === 'watch' || s[asked.good] >= asked.n } }, now));
}

/** What an option takes out of your hands the moment you pick it. */
export const priceOf = (option: Option): Stores =>
  option.do === 'send' || option.do === 'settle' ? { wood: 0, food: 0, [option.good]: option.n } : { wood: option.do === 'hut' ? HUT_WOOD : option.do === 'build' ? BUILDS[option.what].wood : 0, food: 0 };

/** Do one of the two. It is paid for here, so nothing picked can be spent again. With wolves about tomorrow there is only one thing to ask for, and it is asked. */
export function choose(camp: Camp, seat: SeatNo, pick: unknown, now: number): Result {
  const s = camp.seats[seat];
  if (stepOf(s.turn) !== 'choose' || !s.turn.options) return no('turn');
  if (pick !== 0 && pick !== 1) return no('bad');
  const price = priceOf(s.turn.options[pick]);
  return done(seated(camp, seat, { wood: s.wood - price.wood, food: s.food - price.food, turn: { ...s.turn, pick, ask: isWolves(camp.day + 1) ? WATCH : null } }, now));
}

export const isAsk = (raw: unknown): raw is Goods => {
  if (typeof raw !== 'object' || raw === null) return false;
  const { good, n } = raw as { good?: unknown; n?: unknown };
  return (good === 'wood' || good === 'food') && typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MOST_ASKED;
};

/** Ask for tomorrow. It is the last thing in a turn. */
export function askFor(camp: Camp, seat: SeatNo, ask: unknown, now: number): Result {
  const s = camp.seats[seat];
  if (stepOf(s.turn) !== 'ask') return no('turn');
  if (!isAsk(ask)) return no('bad');
  return done(seated(camp, seat, { turn: { ...s.turn, ask: { good: ask.good, n: ask.n } } }, now));
}

// ---- The night --------------------------------------------------------------------------------------

export const nightReady = (camp: Camp): boolean => SEATS.every((i) => stepOf(camp.seats[i].turn) === 'done');

/** How a seat comes out of the night. */
export type Fate = 'stays' | 'left' | 'died';
export interface Night {
  /** The next morning. Its seats are what each player has, whatever became of them. */
  readonly camp: Camp;
  readonly record: DayRecord;
  readonly fates: readonly [Fate, Fate];
  /** Whether these two wake up together. */
  readonly goesOn: boolean;
}

/**
 * Night falls on both at once, in this order: what was sent arrives, what was built goes up, the wolves
 * come, whoever is leaving
 * takes what they can carry, the fires burn and everyone eats. Goods only ever move from one pile to
 * another here, or are burned, or eaten, by somebody or by the wolves.
 */
export function nightfall(camp: Camp, roll: Roll, now: number): Night {
  const did = SEATS.map((i) => camp.seats[i].turn.options![camp.seats[i].turn.pick!]) as [Option, Option];
  const have = SEATS.map((i) => ({ wood: camp.seats[i].wood, food: camp.seats[i].food })) as [{ wood: number; food: number }, { wood: number; food: number }];
  const got = SEATS.map(() => ({ wood: 0, food: 0 })) as typeof have;
  const lost = SEATS.map(() => ({ wood: 0, food: 0 })) as typeof have;
  const gone = did.map((d) => d.do === 'leave') as [boolean, boolean];

  for (const i of SEATS) {
    const d = did[i];
    if (d.do !== 'send' && d.do !== 'settle') continue;
    have[other(i)][d.good] += d.n;
    got[other(i)][d.good] += d.n;
  }
  const huts = Math.min(MOST_HUTS, camp.huts + did.filter((d) => d.do === 'hut').length);

  const things = [...camp.things];
  for (const i of SEATS) {
    const d = did[i];
    if (d.do !== 'build') continue;
    // Two who build the same thing on one night: the second one's wood was not needed.
    if (things.includes(d.what)) have[i].wood += BUILDS[d.what].wood;
    else things.push(d.what);
  }

  const wolves = isWolves(camp.day);
  const took = SEATS.map(() => ({ wood: 0, food: 0 })) as typeof have;
  const watched = did.map((d) => d.do === 'watch') as [boolean, boolean];
  if (wolves && !watched[0] && !watched[1]) {
    for (const i of SEATS) {
      for (let n = camp.things.includes('dog') ? WOLVES_TAKE_DOG : WOLVES_TAKE; n > 0 && have[i].wood + have[i].food > 0; n--) {
        const good: Good = have[i].food > 0 && have[i].food >= have[i].wood ? 'food' : 'wood';
        have[i][good] -= 1;
        took[i][good] += 1;
      }
    }
  }

  // Somebody who leaves walks off with up to CARRY, out of their own pile first and then the other's. What
  // they cannot carry stays behind. When both go, each finds the other's camp already empty.
  for (const i of SEATS) {
    if (!gone[i]) continue;
    const [mine, theirs] = [have[i], have[other(i)]];
    const both = gone[other(i)];
    while (mine.wood + mine.food > CARRY) {
      const good: Good = mine.wood >= mine.food ? 'wood' : 'food';
      mine[good] -= 1;
      if (!both) theirs[good] += 1;
    }
    if (both) continue;
    while (mine.wood + mine.food < CARRY && theirs.wood + theirs.food > 0) {
      const good: Good = theirs.wood >= theirs.food ? 'wood' : 'food';
      theirs[good] -= 1;
      mine[good] += 1;
      lost[other(i)][good] += 1;
    }
  }

  const cost = SEATS.map((i) => nightCost(camp.seats[i].day, gone[i] ? { huts: 0, sky: camp.sky } : { huts, things, sky: camp.sky })) as [Stores, Stores];
  const burned = SEATS.map(() => ({ wood: 0, food: 0 })) as typeof have;
  const short = [new Set<Good>(), new Set<Good>()] as const;
  const burn = (i: SeatNo, good: Good, n: number): number => {
    const from = Math.min(n, have[i][good]);
    have[i][good] -= from;
    burned[i][good] += from;
    return n - from;
  };
  const apart = gone[0] || gone[1];
  const leaning = SEATS.filter((i) => did[i].do === 'lean');
  if (!apart && did.some((d) => d.do === 'share')) {
    // One fire for two: less than two fires, half from each, and either covers the other.
    const need = Math.ceil(((cost[0].wood + cost[1].wood) * SHARED_PERCENT) / 100);
    const first = have[0].wood >= have[1].wood ? 0 : 1;
    let left = burn(first, 'wood', Math.ceil(need / 2));
    left += burn(other(first), 'wood', Math.trunc(need / 2));
    left = burn(first, 'wood', left);
    left = burn(other(first), 'wood', left);
    if (left > 0) SEATS.forEach((i) => short[i].add('wood'));
  } else if (!apart && leaning.length === 1) {
    const guest = leaning[0]!;
    // The host's own night, and half of the guest's on top.
    if (burn(other(guest), 'wood', cost[other(guest)].wood + Math.ceil(cost[guest].wood / 2)) > 0) SEATS.forEach((i) => short[i].add('wood'));
  } else {
    // Everyone by their own fire. Two who each went to sleep at the other's find nobody lit one, and so does
    // a guest whose host has gone.
    for (const i of SEATS) if (did[i].do === 'lean' ? cost[i].wood > 0 : burn(i, 'wood', cost[i].wood) > 0) short[i].add('wood');
  }
  for (const i of SEATS) if (burn(i, 'food', cost[i].food) > 0) short[i].add('food');

  const marks = SEATS.map((i): Mark | null => {
    if (camp.seats[i].turn.answer !== 'okay') return null;
    const [d, asked] = [did[i], camp.seats[other(i)].ask];
    if (asked.good === 'watch') return d.do === 'watch' ? 'kept' : 'broken';
    return d.do !== 'send' || d.good !== asked.good ? 'broken' : d.n >= asked.n ? 'kept' : 'part';
  }) as [Mark | null, Mark | null];
  const kept = marks.map((m) => m === 'kept') as [boolean, boolean];
  // A debt paid off is a promise kept late, and heals like one.
  const paid = SEATS.map((i) => {
    const d = did[i];
    return d.do === 'settle' && d.n >= (camp.seats[i].owes?.n ?? 0);
  }) as [boolean, boolean];
  const words = SEATS.map((i) => marked(paid[i] ? madeGood(camp.seats[i].word) : camp.seats[i].word, marks[i])) as [readonly Mark[], readonly Mark[]];
  const healed = SEATS.reduce<number>((n, i) => n + (kept[i] ? KEPT_HEALS + (isGoodWord(words[i]) ? 1 : 0) : 0) + (paid[i] ? KEPT_HEALS : 0), 0);
  const watch = (i: SeatNo): number => (!wolves || !watched[i] ? 0 : watched[other(i)] ? WATCH_BOTH : things.includes('tower') ? 0 : -WATCH_ALONE);
  const health = SEATS.map((i) => {
    const hurt = short[i].size * SHORT_HURTS;
    const heal = (hurt === 0 ? GOOD_NIGHT : 0) + (did[i].do === 'rest' ? REST_HEALS : 0) + healed + watch(i);
    return Math.max(0, Math.min(FULL_HEALTH, camp.seats[i].health + heal - hurt));
  }) as [number, number];
  const fates = SEATS.map((i): Fate => (health[i] === 0 ? 'died' : gone[i] ? 'left' : 'stays')) as [Fate, Fate];

  const sides = SEATS.map((i): SideRecord => {
    const { turn } = camp.seats[i];
    return {
      day: camp.seats[i].day, asked: camp.seats[other(i)].ask, answer: turn.answer!, options: turn.options!, pick: turn.pick!, had: turn.had, kept: kept[i],
      got: got[i], lost: lost[i], took: took[i], burned: burned[i], short: [...short[i]], health: health[i], change: health[i] - camp.seats[i].health, died: fates[i] === 'died',
    };
  }) as [SideRecord, SideRecord];
  const record: DayRecord = { day: camp.day, storm: [isStorm(camp.seats[0].day), isStorm(camp.seats[1].day)], huts, wolves, sides };

  const lean = leans(roll);
  const days = SEATS.map((i) => camp.seats[i].day + (fates[i] === 'died' ? 0 : 1)) as [number, number];
  const today = dayOf(camp.day + 1, isWolves(camp.day + 1) || days.some(isStorm), camp.sky, things, roll);
  const seats = SEATS.map((i): Seat => ({
    ...have[i], day: days[i], health: health[i], ask: camp.seats[i].turn.ask!, owes: owing(camp, i, did[i], marks[i]), word: words[i],
    turn: turnFor(days[i], lean[i], did[i].do === 'chop', { sky: today.sky, things }, roll), seenAt: camp.seats[i].seenAt,
  })) as [Seat, Seat];
  return { camp: { ...camp, day: camp.day + 1, huts, things, ...today, seats, dawnAt: now, last: record }, record, fates, goesOn: fates.every((f) => f === 'stays') };
}

/** What somebody owes in the morning: what they still owed, or what they said okay to last night and did not send, whichever is more. */
function owing(camp: Camp, seat: SeatNo, d: Option, mark: Mark | null): Goods | null {
  const was = camp.seats[seat].owes;
  const left = was && d.do === 'settle' ? (was.n > d.n ? { good: was.good, n: was.n - d.n } : null) : was;
  const asked = camp.seats[other(seat)].ask;
  if (asked.good === 'watch' || (mark !== 'broken' && mark !== 'part')) return left;
  const now: Goods = { good: asked.good, n: asked.n - (mark === 'part' && d.do === 'send' ? d.n : 0) };
  return left && left.n >= now.n ? left : now;
}

/** Nights a player has lived through: the number a run is known by. */
export const lasted = (seat: Pick<Seat, 'day'>): number => seat.day - 1;
/** What a player takes to the next camp. Somebody who walked out leaves the huts behind; whoever was left keeps them. */
export const packOf = (camp: Camp, seat: SeatNo, fate: Exclude<Fate, 'died'>): Pack => {
  const { wood, food, day, health } = camp.seats[seat];
  return { wood, food, day, health, huts: fate === 'left' ? 0 : camp.huts, things: fate === 'left' ? [] : camp.things };
};

// ---- A partner who stops playing --------------------------------------------------------------------

/** Since when the other player has been the one everybody is waiting for, or null while they have nothing to do. */
export function awaySince(camp: Camp, seat: SeatNo): number | null {
  const them = camp.seats[other(seat)];
  return stepOf(them.turn) === 'done' ? null : Math.max(camp.dawnAt, them.seenAt);
}
export const mayMoveOn = (camp: Camp, seat: SeatNo, now: number): boolean => {
  const since = awaySince(camp, seat);
  return since !== null && now - since >= AWAY_MS;
};

/**
 * A player goes without it being a betrayal. They take back whatever they had paid today, and keep the huts
 * as whoever stays does. The computer sits down in their seat with a stranger's pack, and the day goes on.
 */
export function moveOn(camp: Camp, seat: SeatNo, roll: Roll, now: number): { readonly pack: Pack; readonly camp: Camp } {
  const s = camp.seats[seat];
  const price = s.turn.options && s.turn.pick !== null ? priceOf(s.turn.options[s.turn.pick]) : { wood: 0, food: 0 };
  const pack: Pack = { wood: s.wood + price.wood, food: s.food + price.food, day: s.day, health: s.health, huts: camp.huts, things: camp.things };
  const sits: Seat = { ...START, day: s.day, ask: s.ask, owes: null, word: [], turn: turnFor(s.day, 0, false, camp, roll), seenAt: now };
  return { pack, camp: { ...camp, seats: swap(camp.seats, seat, sits), tookOver: camp.day } };
}

// ---- The computer -----------------------------------------------------------------------------------

/**
 * The computer's whole turn, by the player's rules: it walks the clearing, answers before it sees what it
 * can do, pays for what it picks and asks for what it lacks. Mostly it keeps its word. Not always.
 */
export function computerTurn(camp: Camp, seat: SeatNo, roll: Roll, now: number): Camp {
  let at = camp;
  const take = (r: Result): void => {
    if (r.ok) at = r.camp;
  };
  const me = (): Seat => at.seats[seat];
  if (stepOf(me().turn) === 'gather') {
    const went = me().turn.went ?? roll(me().turn.places.length);
    const clearing = layOut(me().turn.places[went]!);
    take(setOut(at, seat, went, now));
    take(comeBack(at, seat, stroll(clearing, 20 + roll(40)), now + darkOf(clearing) * TICK_MS));
  }
  const v = at.visitor;
  if (v && stepOf(me().turn) !== 'done' && me()[v.wants.good] - v.wants.n >= nightCost(me().day, at)[v.wants.good]) take(deal(at, seat, now));
  const asked = at.seats[other(seat)].ask;
  if (stepOf(me().turn) === 'answer') {
    const r = roll(100);
    take(say(at, seat, asked.good === 'watch' || me()[asked.good] >= asked.n ? (r < 80 ? 'okay' : r < 90 ? 'no' : 'silent') : r < 45 ? 'okay' : r < 80 ? 'no' : 'silent', roll, now));
  }
  if (stepOf(me().turn) === 'choose') {
    const s = me();
    const need = nightCost(s.day, at);
    const wants = (o: Option): number => {
      if (o.do === 'send') return s.turn.answer === 'okay' && o.good === asked.good && o.n >= asked.n ? 60 : s[o.good] - o.n >= need[o.good] ? 25 : 5;
      if (o.do === 'settle') return s[o.good] - o.n >= need[o.good] ? 50 : 15;
      if (o.do === 'watch') return s.turn.answer === 'okay' ? 75 : 20;
      if (o.do === 'build') return s.wood - BUILDS[o.what].wood >= need.wood ? 50 : 5;
      if (o.do === 'hut') return s.wood - HUT_WOOD >= need.wood ? 60 : 8;
      if (o.do === 'share') return 30;
      if (o.do === 'lean') return s.wood < need.wood ? 40 : 10;
      if (o.do === 'rest') return s.health <= 6 ? 40 : 10;
      return o.do === 'chop' ? 15 : 3;
    };
    const [a, b] = s.turn.options!.map(wants) as [number, number];
    take(choose(at, seat, roll(a + b) < a ? 0 : 1, now));
  }
  if (stepOf(me().turn) === 'ask') take(askFor(at, seat, wishOf(at, seat), now));
  return at;
}

/** What a player is likeliest to want for tomorrow: whatever they will be furthest short of. The page starts its picker here. */
export function wishOf(camp: Shelter & { readonly seats: Camp['seats'] }, seat: SeatNo): Goods {
  const s = camp.seats[seat];
  const [tonight, tomorrow] = [nightCost(s.day, camp), nightCost(s.day + 1, { huts: camp.huts, things: camp.things ?? [] })];
  const lack = (good: Good): number => tonight[good] + tomorrow[good] - s[good];
  const good: Good = lack('wood') >= lack('food') ? 'wood' : 'food';
  return { good, n: Math.max(1, Math.min(MOST_ASKED, tomorrow[good], Math.max(1, lack(good)))) };
}

// ---- What a page is sent ----------------------------------------------------------------------------

export interface Partner {
  /** Null for the computer, which is always called the computer. */
  readonly card: PlayerCard | null;
  readonly computer: boolean;
}

/** This morning: what the other one really did yesterday, and what the night did to you. Nothing else of theirs. */
export interface Morning {
  readonly answer: Answer;
  readonly did: Option;
  readonly kept: boolean;
  /** What you had asked them for. */
  readonly asked: Ask;
  readonly mine: Pick<SideRecord, 'got' | 'lost' | 'took' | 'burned' | 'short' | 'change' | 'kept'>;
  readonly myDeed: Option;
  /** The wolves came in the night. */
  readonly wolves: boolean;
  readonly storm: boolean;
}

export interface CampView {
  readonly id: string;
  readonly day: number;
  readonly partner: Partner;
  /** The computer took over from a player who had gone, today. */
  readonly tookOver: boolean;
  readonly step: Step;
  readonly morning: Morning | null;
  /** Where you can gather this evening, and what there is most of in each. Never what it is laid out from. */
  readonly places: readonly PlaceView[];
  /** Which of them you set out for, when you have. */
  readonly went: number | null;
  readonly sky: Sky;
  /** Wolves tonight, and wolves tomorrow. */
  readonly wolves: boolean;
  readonly wolvesNext: boolean;
  /** Who is at the fire, and whether there is still something to settle with them. */
  readonly visitor: Visitor | null;
  readonly dealt: boolean;
  /** What became of each okay, yours and theirs, and what is still owed. */
  readonly word: { readonly mine: readonly Mark[]; readonly theirs: readonly Mark[] };
  readonly owed: { readonly byMe: Goods | null; readonly byThem: Goods | null };
  readonly haul: Turn['haul'];
  /** What they want from you today. */
  readonly theirAsk: Ask;
  readonly answer: Answer | null;
  /** Null until your answer is locked. */
  readonly options: readonly [Option, Option] | null;
  readonly pick: SeatNo | null;
  /** What you asked them for, and what they said, once they have said it. */
  readonly myAsk: Ask;
  readonly theirAnswer: Answer | null;
  readonly wish: Goods;
  readonly theyAreDone: boolean;
  readonly mayMoveOn: boolean;
}

export interface PlaceView {
  readonly place: Place;
  readonly most: Good | 'both';
}

export interface Me extends Stores {
  readonly day: number;
  readonly health: number;
  readonly huts: number;
  readonly things: readonly Thing[];
  readonly tonight: Stores;
  readonly storm: boolean;
  readonly stormIn: number;
}

/** How a run with one partner ended, for the player looking at it. */
export type Ending = 'died' | 'left' | 'robbed' | 'widowed' | 'moved';
export interface StoryDay {
  readonly day: number;
  /** What they said and did, and what they could have done. */
  readonly them: Pick<SideRecord, 'asked' | 'answer' | 'options' | 'pick' | 'had' | 'kept'>;
  readonly you: Pick<SideRecord, 'asked' | 'answer' | 'options' | 'pick' | 'had' | 'kept'>;
}
export interface Over {
  readonly ending: Ending;
  readonly partner: Partner;
  /** Days you two had together. */
  readonly together: number;
  /** Days of your whole run. */
  readonly lasted: number;
  readonly newBest: boolean;
  readonly story: readonly StoryDay[];
}

export interface View {
  readonly open: boolean;
  readonly now: number;
  readonly best: number;
  readonly at: 'start' | 'looking' | 'camp' | 'over';
  /** While looking: when it began, and when the computer sits down. */
  readonly looking: { readonly since: number; readonly computerAt: number } | null;
  readonly me: Me | null;
  readonly camp: CampView | null;
  readonly over: Over | null;
}

/** POST /api/v1/ground/gather: the clearing, and the clock it began on. */
export interface SetOutResponse {
  readonly clearing: ClearingSpec;
  readonly day: number;
}

export function meOf(seat: Pick<Seat, 'day' | 'health' | 'wood' | 'food'>, at: Shelter): Me {
  const { day, health, wood, food } = seat;
  return { day, health, wood, food, huts: at.huts, things: at.things ?? [], tonight: nightCost(day, at), storm: isStorm(day), stormIn: stormIn(day) };
}

const placeView = ({ place = 'woods', woodIn100 }: ClearingSpec): PlaceView => ({ place, most: woodIn100 >= 60 ? 'wood' : woodIn100 <= 40 ? 'food' : 'both' });

/** A camp as one of its players may see it. Everything the other one has not been told of is left out here. */
export function campView(camp: Camp, seat: SeatNo, id: string, partner: Partner, now: number): CampView {
  const s = camp.seats[seat];
  const them = camp.seats[other(seat)];
  const [mine, theirs] = camp.last ? [camp.last.sides[seat], camp.last.sides[other(seat)]] : [null, null];
  return {
    id, day: camp.day, partner, tookOver: camp.tookOver === camp.day, step: stepOf(s.turn),
    morning: mine && theirs
      ? {
          answer: theirs.answer, did: theirs.options[theirs.pick], kept: theirs.kept, asked: theirs.asked, myDeed: mine.options[mine.pick], storm: camp.last!.storm[seat], wolves: camp.last!.wolves ?? false,
          mine: { got: mine.got, lost: mine.lost, took: mine.took ?? { wood: 0, food: 0 }, burned: mine.burned, short: mine.short, change: mine.change, kept: mine.kept },
        }
      : null,
    places: s.turn.places.map(placeView), went: s.turn.went, sky: camp.sky, wolves: isWolves(camp.day), wolvesNext: isWolves(camp.day + 1), visitor: camp.visitor,
    dealt: s.turn.dealt || (camp.visitor?.who === 'dog' && camp.things.includes('dog')), word: { mine: s.word, theirs: them.word }, owed: { byMe: s.owes, byThem: them.owes },
    haul: s.turn.haul, theirAsk: them.ask, answer: s.turn.answer,
    options: s.turn.answer === null ? null : s.turn.options,
    pick: s.turn.pick, myAsk: s.ask, theirAnswer: them.turn.answer, wish: wishOf(camp, seat),
    theyAreDone: stepOf(them.turn) === 'done', mayMoveOn: mayMoveOn(camp, seat, now),
  };
}

const told = (side: SideRecord): StoryDay['you'] => ({ asked: side.asked, answer: side.answer, options: side.options, pick: side.pick, had: side.had, kept: side.kept });
/** Every day of a run that is over, with what each of the two was really offered. */
export const storyOf = (days: readonly DayRecord[], seat: SeatNo): StoryDay[] => days.map((d) => ({ day: d.day, them: told(d.sides[other(seat)]), you: told(d.sides[seat]) }));

/** How it ended for one seat, from what became of both. */
export function endingOf(fates: readonly [Fate, Fate], seat: SeatNo): Ending | null {
  const [mine, theirs] = [fates[seat], fates[other(seat)]];
  if (mine === 'died') return 'died';
  if (mine === 'left') return 'left';
  return theirs === 'left' ? 'robbed' : theirs === 'died' ? 'widowed' : null;
}

/** The days between two strangers worth telling the campus about. */
export const isMilestone = (together: number): boolean => together >= TELL_EVERY && together % TELL_EVERY === 0;
