// @quad/core — Common Ground (docs/GROUND.md, ADR-0053): two strangers, one wilderness, and a promise
// made before you know whether you can keep it. Pure: every rule and every number of the game is here or
// in `clearing.ts`. The API holds the camp and rolls the dice; a page is only ever sent `viewOf`.
//
// A day is a turn, never a date. Both players take theirs in their own time, and the night falls once
// both have: nothing in this file reads a clock to move a camp on.
import type { PlayerCard } from '../platform/index.js';
import { DARK_TICKS, TICK_MS, haulOf, isTrail, layOut, stroll, walk, type ClearingSpec, type Good, type Stores } from './clearing.js';

export * from './clearing.js';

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
/** From this day together "Take everything and go" can come up, and how often it does: once in this many. */
export const LEAVE_FROM = 5;
export const LEAVE_ONE_IN = 5;
/** The most anybody walks away with. */
export const CARRY = 12;
/** The most that can be asked for at once. */
export const MOST_ASKED = 12;
/** What each player has asked for when they meet. */
export const OPENING_ASKS: readonly [Ask, Ask] = [{ good: 'wood', n: 3 }, { good: 'food', n: 2 }];

/** How long a player looks for a partner before the computer sits down. */
export const COMPUTER_AFTER_MS = 8_000;
/** A player who is still looking has asked within this long. */
export const LOOKING_MS = 6_000;
/** A partner away this long can be left without it being a betrayal. */
export const AWAY_MS = 24 * 3_600_000;
/** The page has this long after dark to send what it did, before the evening has to be walked again. */
export const LATE_MS = 15_000;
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

export interface Ask {
  readonly good: Good;
  readonly n: number;
}
export const ANSWERS = ['okay', 'no', 'silent'] as const;
export type Answer = (typeof ANSWERS)[number];
export const isAnswer = (raw: unknown): raw is Answer => typeof raw === 'string' && (ANSWERS as readonly string[]).includes(raw);

/**
 * What a player can turn out to be able to do.
 * Giving something up: `send`. Leaning on them: `lean` (sleep at their fire, burning their wood), `rest`
 * (do nothing and heal), `chop` (tomorrow's evening is all wood). Common ground: `hut`, and `share` (one
 * fire for two, out of both woodpiles). And `leave`.
 */
export type Option =
  | { readonly do: 'send'; readonly good: Good; readonly n: number }
  | { readonly do: 'lean' | 'rest' | 'chop' | 'hut' | 'share' | 'leave' };
export type Deed = Option['do'];
export type Kind = 'trust' | 'dependence' | 'common' | 'betrayal';
const KINDS: Readonly<Record<Deed, Kind>> = { send: 'trust', lean: 'dependence', rest: 'dependence', chop: 'dependence', hut: 'common', share: 'common', leave: 'betrayal' };
export const kindOf = (option: Option): Kind => KINDS[option.do];

export interface Turn {
  readonly clearing: ClearingSpec;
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
}

export interface Seat extends Stores {
  /** The day of their own run they are living. It goes with them from camp to camp. */
  readonly day: number;
  readonly health: number;
  /** What they have asked the other for. */
  readonly ask: Ask;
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
  readonly sides: readonly [SideRecord, SideRecord];
}

export interface Camp {
  /** Days these two have been here together, from 1. */
  readonly day: number;
  readonly huts: number;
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
}
export const NEW_PACK: Pack = { ...START, day: 1, huts: 0 };

/** A dice roll: 0 to n - 1. The server's comes from its own randomness, never from a seed a page has seen. */
export type Roll = (n: number) => number;

// ---- Nights -----------------------------------------------------------------------------------------

export const isStorm = (day: number): boolean => day % STORM_EVERY === 0;
/** An ordinary night on this day of a run, before huts and storms. */
export const plainNight = (day: number): Stores => ({ wood: NIGHT.wood + Math.trunc((day - 1) / COLDER_EVERY), food: NIGHT.food });
/** What tonight takes from one player. */
export function nightCost(day: number, huts: number): Stores {
  const { wood, food } = plainNight(day);
  const times = isStorm(day) ? 2 : 1;
  return { wood: Math.max(0, wood - huts) * times, food: food * times };
}
/** Nights until the next storm: 0 when it is tonight. */
export const stormIn = (day: number): number => (STORM_EVERY - (day % STORM_EVERY)) % STORM_EVERY;
/** What one person can expect to bring back on this day. */
export function parOf(day: number): number {
  const { wood, food } = plainNight(day);
  return Math.round(((wood + food) * ALONE_PERCENT) / 100);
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

/** One side's woods are rich in wood on the day the other's are rich in food, so each has what the other lacks. */
function turnFor(day: number, lean: number, chop: boolean, roll: Roll): Turn {
  const { wood, food } = plainNight(day);
  const even = Math.round((100 * wood) / (wood + food));
  const par = parOf(day);
  return {
    clearing: { seed: roll(2 ** 31 - 1), par: chop ? Math.ceil(par * 1.5) : par, woodIn100: chop ? 95 : Math.max(10, Math.min(90, even + lean)) },
    gatherAt: null, haul: null, answer: null, options: null, had: false, pick: null, ask: null,
  };
}
const LEAN = 30;
function leans(roll: Roll): readonly [number, number] {
  return roll(2) === 0 ? [LEAN, -LEAN] : [-LEAN, LEAN];
}

/** Two players meet. Whoever still has huts stands in them: the camp is at theirs. */
export function meet(packs: readonly [Pack, Pack], roll: Roll, now: number): Camp {
  const lean = leans(roll);
  const seat = (i: SeatNo): Seat => {
    const { day, health, wood, food } = packs[i];
    return { day, health, wood, food, ask: OPENING_ASKS[i], turn: turnFor(day, lean[i], false, roll), seenAt: now };
  };
  return { day: 1, huts: Math.max(packs[0].huts, packs[1].huts), seats: [seat(0), seat(1)], dawnAt: now, last: null, tookOver: null };
}

/** Why something was refused. `turn`: it is not the time for that. `bad`: not a thing anyone could send. `early`: sent before it could have happened. `late`: the evening has to be walked again. */
export type Refusal = 'turn' | 'bad' | 'early' | 'late';
export type Result = { readonly ok: true; readonly camp: Camp } | { readonly ok: false; readonly why: Refusal };
const done = (camp: Camp): Result => ({ ok: true, camp });
const no = (why: Refusal): Result => ({ ok: false, why });

/** The evening begins. Asked again before it is finished, the same clearing starts over. */
export function setOut(camp: Camp, seat: SeatNo, now: number): Result {
  const { turn } = camp.seats[seat];
  if (stepOf(turn) !== 'gather') return no('turn');
  return done(seated(camp, seat, { turn: { ...turn, gatherAt: now } }, now));
}

/** Back from the clearing. What was brought is worked out here from the headings; the page only says where it walked. */
export function comeBack(camp: Camp, seat: SeatNo, trail: unknown, now: number): Result {
  const s = camp.seats[seat];
  if (stepOf(s.turn) !== 'gather' || s.turn.gatherAt === null) return no('turn');
  if (!isTrail(trail)) return no('bad');
  const took = now - s.turn.gatherAt;
  if (took < trail.end * TICK_MS) return no('early');
  if (took > DARK_TICKS * TICK_MS + LATE_MS) return no('late');
  const haul = haulOf(walk(layOut(s.turn.clearing), trail));
  return done(seated(camp, seat, { wood: s.wood + haul.wood, food: s.food + haul.food, turn: { ...s.turn, haul } }, now));
}

/** What a player could do now, kind by kind, with how often each comes up inside its kind. */
function pool(camp: Camp, seat: SeatNo): Readonly<Record<'trust' | 'dependence' | 'common', readonly (readonly [Option, number])[]>> {
  const s = camp.seats[seat];
  const asked = camp.seats[other(seat)].ask;
  const spare: Good = asked.good === 'wood' ? 'food' : 'wood';
  const half = Math.trunc(asked.n / 2);
  const trust: [Option, number][] = [];
  if (s[asked.good] >= asked.n) trust.push([{ do: 'send', good: asked.good, n: asked.n }, 3]);
  if (half >= 1 && s[asked.good] >= half) trust.push([{ do: 'send', good: asked.good, n: half }, 1]);
  if (s[spare] >= 2) trust.push([{ do: 'send', good: spare, n: 2 }, 1]);
  const common: [Option, number][] = [[{ do: 'share' }, 2]];
  if (camp.huts < MOST_HUTS && s.wood >= HUT_WOOD) common.push([{ do: 'hut' }, 3]);
  return { trust, common, dependence: [[{ do: 'lean' }, 1], [{ do: 'rest' }, 1], [{ do: 'chop' }, 1]] };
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
  const out = kinds.length > 2 ? roll(kinds.length) : -1;
  const [a, b] = kinds.filter((_, i) => i !== out) as ['trust' | 'dependence' | 'common', 'trust' | 'dependence' | 'common'];
  let pair: readonly [Option, Option] = [weighted(all[a], roll), weighted(all[b], roll)];
  if (camp.day >= LEAVE_FROM && roll(LEAVE_ONE_IN) === 0) pair = [pair[0], { do: 'leave' }];
  return roll(2) === 0 ? pair : [pair[1], pair[0]];
}

/** The promise. It locks here, and only then are the options drawn. */
export function say(camp: Camp, seat: SeatNo, answer: unknown, roll: Roll, now: number): Result {
  const s = camp.seats[seat];
  if (stepOf(s.turn) !== 'answer') return no('turn');
  if (!isAnswer(answer)) return no('bad');
  const asked = camp.seats[other(seat)].ask;
  return done(seated(camp, seat, { turn: { ...s.turn, answer, options: draw(camp, seat, roll), had: s[asked.good] >= asked.n } }, now));
}

/** What an option takes out of your hands the moment you pick it. */
export const priceOf = (option: Option): Stores => (option.do === 'send' ? { wood: 0, food: 0, [option.good]: option.n } : { wood: option.do === 'hut' ? HUT_WOOD : 0, food: 0 });

/** Do one of the two. It is paid for here, so nothing picked can be spent again. */
export function choose(camp: Camp, seat: SeatNo, pick: unknown, now: number): Result {
  const s = camp.seats[seat];
  if (stepOf(s.turn) !== 'choose' || !s.turn.options) return no('turn');
  if (pick !== 0 && pick !== 1) return no('bad');
  const price = priceOf(s.turn.options[pick]);
  return done(seated(camp, seat, { wood: s.wood - price.wood, food: s.food - price.food, turn: { ...s.turn, pick } }, now));
}

export const isAsk = (raw: unknown): raw is Ask => {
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
 * Night falls on both at once, in this order: what was sent arrives, a hut goes up, whoever is leaving
 * takes what they can carry, the fires burn and everyone eats. Goods only ever move from one pile to
 * another here, or are burned or eaten.
 */
export function nightfall(camp: Camp, roll: Roll, now: number): Night {
  const did = SEATS.map((i) => camp.seats[i].turn.options![camp.seats[i].turn.pick!]) as [Option, Option];
  const have = SEATS.map((i) => ({ wood: camp.seats[i].wood, food: camp.seats[i].food })) as [{ wood: number; food: number }, { wood: number; food: number }];
  const got = SEATS.map(() => ({ wood: 0, food: 0 })) as typeof have;
  const lost = SEATS.map(() => ({ wood: 0, food: 0 })) as typeof have;
  const gone = did.map((d) => d.do === 'leave') as [boolean, boolean];

  for (const i of SEATS) {
    const d = did[i];
    if (d.do !== 'send') continue;
    have[other(i)][d.good] += d.n;
    got[other(i)][d.good] += d.n;
  }
  const huts = Math.min(MOST_HUTS, camp.huts + did.filter((d) => d.do === 'hut').length);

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

  const cost = SEATS.map((i) => nightCost(camp.seats[i].day, gone[i] ? 0 : huts)) as [Stores, Stores];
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

  const kept = SEATS.map((i) => {
    const d = did[i];
    const asked = camp.seats[other(i)].ask;
    return camp.seats[i].turn.answer === 'okay' && d.do === 'send' && d.good === asked.good && d.n >= asked.n;
  }) as [boolean, boolean];
  const health = SEATS.map((i) => {
    const hurt = short[i].size * SHORT_HURTS;
    const heal = (hurt === 0 ? GOOD_NIGHT : 0) + (did[i].do === 'rest' ? REST_HEALS : 0) + (Number(kept[0]) + Number(kept[1])) * KEPT_HEALS;
    return Math.max(0, Math.min(FULL_HEALTH, camp.seats[i].health + heal - hurt));
  }) as [number, number];
  const fates = SEATS.map((i): Fate => (health[i] === 0 ? 'died' : gone[i] ? 'left' : 'stays')) as [Fate, Fate];

  const sides = SEATS.map((i): SideRecord => {
    const { turn } = camp.seats[i];
    return {
      day: camp.seats[i].day, asked: camp.seats[other(i)].ask, answer: turn.answer!, options: turn.options!, pick: turn.pick!, had: turn.had, kept: kept[i],
      got: got[i], lost: lost[i], burned: burned[i], short: [...short[i]], health: health[i], change: health[i] - camp.seats[i].health, died: fates[i] === 'died',
    };
  }) as [SideRecord, SideRecord];
  const record: DayRecord = { day: camp.day, storm: [isStorm(camp.seats[0].day), isStorm(camp.seats[1].day)], huts, sides };

  const lean = leans(roll);
  const seats = SEATS.map((i): Seat => {
    const day = camp.seats[i].day + (fates[i] === 'died' ? 0 : 1);
    return { ...have[i], day, health: health[i], ask: camp.seats[i].turn.ask!, turn: turnFor(day, lean[i], did[i].do === 'chop', roll), seenAt: camp.seats[i].seenAt };
  }) as [Seat, Seat];
  return { camp: { ...camp, day: camp.day + 1, huts, seats, dawnAt: now, last: record }, record, fates, goesOn: fates.every((f) => f === 'stays') };
}

/** Nights a player has lived through: the number a run is known by. */
export const lasted = (seat: Pick<Seat, 'day'>): number => seat.day - 1;
/** What a player takes to the next camp. Somebody who walked out leaves the huts behind; whoever was left keeps them. */
export const packOf = (camp: Camp, seat: SeatNo, fate: Exclude<Fate, 'died'>): Pack => {
  const { wood, food, day, health } = camp.seats[seat];
  return { wood, food, day, health, huts: fate === 'left' ? 0 : camp.huts };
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
  const pack: Pack = { wood: s.wood + price.wood, food: s.food + price.food, day: s.day, health: s.health, huts: camp.huts };
  const sits: Seat = { ...START, day: s.day, ask: s.ask, turn: turnFor(s.day, 0, false, roll), seenAt: now };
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
    const clearing = layOut(me().turn.clearing);
    take(setOut(at, seat, now));
    take(comeBack(at, seat, stroll(clearing, 20 + roll(40)), now + DARK_TICKS * TICK_MS));
  }
  const asked = at.seats[other(seat)].ask;
  if (stepOf(me().turn) === 'answer') {
    const r = roll(100);
    take(say(at, seat, me()[asked.good] >= asked.n ? (r < 80 ? 'okay' : r < 90 ? 'no' : 'silent') : r < 45 ? 'okay' : r < 80 ? 'no' : 'silent', roll, now));
  }
  if (stepOf(me().turn) === 'choose') {
    const s = me();
    const need = nightCost(s.day, at.huts);
    const wants = (o: Option): number => {
      if (o.do === 'send') return s.turn.answer === 'okay' && o.good === asked.good && o.n >= asked.n ? 60 : s[o.good] - o.n >= need[o.good] ? 25 : 5;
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
export function wishOf(camp: Pick<Camp, 'huts'> & { readonly seats: Camp['seats'] }, seat: SeatNo): Ask {
  const s = camp.seats[seat];
  const [tonight, tomorrow] = [nightCost(s.day, camp.huts), nightCost(s.day + 1, camp.huts)];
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
  readonly mine: Pick<SideRecord, 'got' | 'lost' | 'burned' | 'short' | 'change' | 'kept'>;
  readonly myDeed: Option;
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
  readonly wish: Ask;
  readonly theyAreDone: boolean;
  readonly mayMoveOn: boolean;
}

export interface Me extends Stores {
  readonly day: number;
  readonly health: number;
  readonly huts: number;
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

export function meOf(seat: Pick<Seat, 'day' | 'health' | 'wood' | 'food'>, huts: number): Me {
  const { day, health, wood, food } = seat;
  return { day, health, wood, food, huts, tonight: nightCost(day, huts), storm: isStorm(day), stormIn: stormIn(day) };
}

/** A camp as one of its players may see it. Everything the other one has not been told of is left out here. */
export function campView(camp: Camp, seat: SeatNo, id: string, partner: Partner, now: number): CampView {
  const s = camp.seats[seat];
  const them = camp.seats[other(seat)];
  const [mine, theirs] = camp.last ? [camp.last.sides[seat], camp.last.sides[other(seat)]] : [null, null];
  return {
    id, day: camp.day, partner, tookOver: camp.tookOver === camp.day, step: stepOf(s.turn),
    morning: mine && theirs
      ? {
          answer: theirs.answer, did: theirs.options[theirs.pick], kept: theirs.kept, asked: theirs.asked, myDeed: mine.options[mine.pick], storm: camp.last!.storm[seat],
          mine: { got: mine.got, lost: mine.lost, burned: mine.burned, short: mine.short, change: mine.change, kept: mine.kept },
        }
      : null,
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
