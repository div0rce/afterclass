// @quad/core — Order Up (docs/KITCHEN.md): one dining hall kitchen at closing time, played in a party
// room. Every phone is a station, food crosses from phone to phone, and an order lands on a phone that
// cannot make it, so the only way through is to shout.
//
// Pure, like every room game: no clock, no I/O, anything random comes from the seed. Everything that
// happens by itself (an order arriving, a walkout, a fire) happens at its own time however late `tick`
// runs, so a slow pass changes nothing. Every number a player can feel is in this block.
import type { PartyGame, Result } from './index.js';
import { past, toss, WAYS, type Table, type Thing, type Way } from './table.js';

export const ROUNDS = 5;
export const ROUND_MS = 120_000;
/** Before each round: your station, your neighbors. */
export const READY_MS = 4_000;
/** After each round: what was made, and what goes wrong next. */
export const REST_MS = 7_000;
export const PLATE_POINTS = 100;
export const QUICK_POINTS = 150;
export const WALKOUTS = 3;
/** How many things a counter holds. A full one catches nothing. */
export const COUNTER = 5;
/** An order served inside this share of its patience is a quick one. */
export const QUICK_SHARE = 0.5;
/** How long a table waits for its food, by round. */
export const PATIENCE_MS: readonly number[] = [60_000, 56_000, 52_000, 48_000, 45_000];
/** Time between orders with four cooks, by round. `gapFor` stretches or shortens it for other numbers. */
export const GAP_MS: readonly number[] = [17_000, 15_500, 14_000, 13_000, 12_000];
/** No new order comes in the last stretch of a round: nobody could make it. */
export const LAST_ORDER_MS = 15_000;
export const LIGHTS_MS = 12_000;
/** A whole team: this many orders at once. */
export const TEAM = 3;

export type Station = 'grill' | 'fryer' | 'board' | 'cold' | 'drinks' | 'window';
export const STATIONS: readonly Station[] = ['grill', 'fryer', 'board', 'cold', 'drinks', 'window'];

/** What goes wrong, in the order it is added: round 1 has none, and each later round has one more. */
export type Problem = 'fire' | 'lights' | 'swap' | 'team';
export const PROBLEMS: readonly Problem[] = ['fire', 'lights', 'swap', 'team'];
/** When in a round each one strikes. */
export const PROBLEM_AT: Readonly<Record<Problem, number>> = { fire: 30_000, lights: 52_000, swap: 74_000, team: 92_000 };
/** Taps to put a fire out, and the soonest anyone could. */
export const DOUSE_TAPS = 10;
export const DOUSE_MIN_MS = 1_000;

export type Part = 'patty' | 'toast' | 'fries' | 'tenders' | 'lettuce' | 'tomato' | 'scoop' | 'soda';
/** Where each part is made ready. */
export const MADE_AT: Readonly<Record<Part, Station>> = { patty: 'grill', toast: 'grill', fries: 'fryer', tenders: 'fryer', lettuce: 'board', tomato: 'board', scoop: 'cold', soda: 'drinks' };
export const PARTS = Object.keys(MADE_AT) as readonly Part[];

/** What a station's owner does by hand. `taps`: that many, and no faster than `min`. `timed`: stop between `from` and `to`. */
export type Work = { readonly kind: 'taps'; readonly taps: number; readonly min: number } | { readonly kind: 'timed'; readonly from: number; readonly to: number };
export const WORK: Readonly<Record<Exclude<Station, 'window'>, Work>> = {
  grill: { kind: 'timed', from: 3_000, to: 6_000 },
  fryer: { kind: 'timed', from: 3_500, to: 6_500 },
  drinks: { kind: 'timed', from: 1_200, to: 2_600 },
  board: { kind: 'taps', taps: 5, min: 400 },
  cold: { kind: 'taps', taps: 3, min: 400 },
};
/** How many things a station works on at once. The window's is its plate. */
export const SLOTS: Readonly<Record<Station, number>> = { grill: 2, fryer: 2, board: 1, cold: 1, drinks: 1, window: 3 };

/** The menu. No two dishes are the same parts, so a plate is never in doubt. */
export const MENU = {
  burger: ['patty', 'lettuce'],
  melt: ['patty', 'toast'],
  club: ['toast', 'tomato'],
  salad: ['lettuce', 'tomato'],
  deluxe: ['patty', 'lettuce', 'tomato'],
  basket: ['tenders', 'fries'],
  smash: ['patty', 'fries'],
  wrap: ['tenders', 'lettuce'],
  float: ['scoop', 'soda'],
  dip: ['fries', 'scoop'],
  combo: ['patty', 'fries', 'soda'],
  treat: ['tenders', 'scoop'],
  lunch: ['toast', 'soda'],
} as const satisfies Readonly<Record<string, readonly Part[]>>;
export type Dish = keyof typeof MENU;
export const DISHES = Object.keys(MENU) as readonly Dish[];

/**
 * Who stands where, by number of cooks. With six or fewer, every phone is one station; two cooks are
 * the one exception, where the window also chops. Seven gets a second board and eight a second grill. There is only ever one window, so a plate's parts always have one place to go.
 */
const LINES: readonly (readonly (readonly Station[])[])[] = (() => {
  const line: (readonly Station[])[] = [['grill'], ['window'], ['board'], ['fryer'], ['drinks'], ['cold'], ['board'], ['grill']];
  return [[['grill'], ['board', 'window']], ...[3, 4, 5, 6, 7, 8].map((n) => line.slice(0, n))];
})();
export const MIN_COOKS = 2;
export const MAX_COOKS = 8;
export function line(cooks: number): readonly (readonly Station[])[] {
  return LINES[Math.min(MAX_COOKS, Math.max(MIN_COOKS, cooks)) - MIN_COOKS] as readonly (readonly Station[])[];
}

/** Time between orders: more cooks, more orders, but food also has further to go. */
export function gapFor(round: number, cooks: number): number {
  return Math.round(((GAP_MS[round - 1] ?? 12_000) * 10) / (6 + cooks));
}

export interface Food extends Thing {
  readonly part: Part;
  readonly state: 'raw' | 'ready' | 'burnt';
  /** On the counter, being worked on at its station, or on the plate at the window. */
  readonly place: 'counter' | 'tool' | 'plate';
  /** When work on it began. */
  readonly since?: number;
}

export interface Order {
  readonly id: number;
  readonly dish: Dish;
  /** The player whose phone it landed on: the only one who can see it. */
  readonly on: string;
  readonly at: number;
  readonly until: number;
}

export type Said =
  | { readonly n: number; readonly kind: 'served'; readonly dish: Dish; readonly points: number }
  | { readonly n: number; readonly kind: 'walkout'; readonly dish: Dish }
  | { readonly n: number; readonly kind: Problem };

export interface KitchenState {
  readonly seed: string;
  rolls: number;
  nextId: number;
  table: Table;
  stations: Record<string, readonly Station[]>;
  /** The phone each raw part comes from: never one that can make it ready. */
  crates: Partial<Record<Part, string>>;
  dark: readonly string[];
  round: number;
  phase: 'ready' | 'cook' | 'rest' | 'over';
  phaseAt: number;
  phaseEnds: number;
  food: Food[];
  orders: Order[];
  nextOrderAt: number;
  /** How many of this round's problems have struck. */
  struck: number;
  fire: { readonly station: Station; readonly on: string; readonly at: number } | null;
  lightsUntil: number;
  score: number;
  served: number;
  walked: Dish[];
  said: Said | null;
}

// ---- Small things ----------------------------------------------------------------------------------

/** A number in [0, 1) from the seed, and the next one each time. */
function roll(s: KitchenState): number {
  let h = 2166136261;
  for (const c of `${s.seed}:${(s.rolls += 1)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(s: KitchenState, from: readonly T[]): T => from[Math.floor(roll(s) * from.length)] as T;
const has = (s: KitchenState, userId: string, station: Station): boolean => s.stations[userId]?.includes(station) ?? false;
const counterOf = (s: KitchenState, userId: string): number => s.food.filter((f) => f.on === userId && f.place === 'counter').length;
const onTool = (s: KitchenState, userId: string, station: Station): number => s.food.filter((f) => f.on === userId && f.place === 'tool' && MADE_AT[f.part] === station).length;
/** A thing without its last trip and its time on a station: only what it is and where. */
const plain = ({ id, on, part, state, place }: Food): Food => ({ id, on, part, state, place });
/** A state this file may change: the lists it adds to are its own, and everything else is replaced, never changed. */
const copy = (s: KitchenState): KitchenState => ({ ...s, food: [...s.food], orders: [...s.orders], walked: [...s.walked] });
type Event = Said extends infer E ? (E extends Said ? Omit<E, 'n'> : never) : never;
const say = (s: KitchenState, event: Event): void => {
  s.said = { ...event, n: (s.said?.n ?? 0) + 1 } as Said;
};

/** The problems a round has: round 1 none, and one more each round. */
export const problemsOf = (round: number): readonly Problem[] => PROBLEMS.slice(0, Math.max(0, round - 1));

const open = (s: KitchenState): ReadonlySet<Station> => new Set(Object.values(s.stations).flat());
/** What this kitchen can cook: every part has its station on some phone. */
export function menuFor(stations: ReadonlySet<Station>, round: number): readonly Dish[] {
  return DISHES.filter((d) => MENU[d].every((p) => stations.has(MADE_AT[p])) && (round > 1 || MENU[d].length < 3));
}

/** Put each raw part on a phone that cannot make it ready, spread evenly. Parts already well placed stay. */
function stock(s: KitchenState): void {
  const stations = open(s);
  const crates: KitchenState['crates'] = {};
  const parts = PARTS.filter((p) => stations.has(MADE_AT[p]));
  const fits = (p: Part, userId: string): boolean => s.table.seats.includes(userId) && !has(s, userId, MADE_AT[p]);
  for (const p of parts) if (fits(p, s.crates[p] ?? '')) crates[p] = s.crates[p] as string;
  for (const p of parts) {
    if (crates[p]) continue;
    const count = (u: string): number => Object.values(crates).filter((c) => c === u).length;
    const can = s.table.seats.filter((u) => fits(p, u));
    const least = Math.min(...can.map(count));
    crates[p] = pick(s, can.filter((u) => count(u) === least));
  }
  s.crates = crates;
}

/**
 * The phone an order lands on: never the window, which would plate it in silence, and of the others one
 * that makes as little of it as possible. A dark phone gets none while another can take it.
 */
function landOrder(s: KitchenState, dish: Dish): string {
  const able = s.table.seats.filter((u) => !has(s, u, 'window'));
  const lit = able.filter((u) => !s.dark.includes(u));
  const from = lit.length ? lit : able;
  const makes = (u: string): number => MENU[dish].filter((p) => has(s, u, MADE_AT[p])).length;
  const least = Math.min(...from.map(makes));
  return pick(s, from.filter((u) => makes(u) === least));
}

function order(s: KitchenState, at: number): void {
  const dish = pick(s, menuFor(open(s), s.round));
  s.orders.push({ id: s.nextId++, dish, on: landOrder(s, dish), at, until: at + (PATIENCE_MS[s.round - 1] as number) });
}

// ---- What happens by itself --------------------------------------------------------------------------

function nextProblem(s: KitchenState): { readonly problem: Problem; readonly at: number } | null {
  const problem = problemsOf(s.round)[s.struck];
  return problem ? { problem, at: s.phaseAt + PROBLEM_AT[problem] } : null;
}

function due(s: KitchenState): number | null {
  if (s.phase === 'over') return null;
  if (s.phase !== 'cook') return s.phaseEnds;
  return Math.min(s.phaseEnds, s.nextOrderAt, nextProblem(s)?.at ?? Infinity, ...s.orders.map((o) => o.until));
}

function begin(s: KitchenState, phase: 'ready' | 'cook' | 'rest', at: number): void {
  s.phase = phase;
  s.phaseAt = at;
  s.phaseEnds = at + { ready: READY_MS, cook: ROUND_MS, rest: REST_MS }[phase];
  if (phase !== 'cook') {
    // The kitchen is wiped down between rounds: nothing is carried over, good or bad.
    s.food = [];
    s.orders = [];
    s.fire = null;
    s.lightsUntil = 0;
  } else {
    s.struck = 0;
    s.nextOrderAt = at;
  }
}

/** Two phones trade places: their stations, and whatever is being cooked there. Counters stay put. */
function trade(s: KitchenState): void {
  const pairs = s.table.seats.flatMap((a, i) => s.table.seats.slice(i + 1).flatMap((b) => (String(s.stations[a]) === String(s.stations[b]) ? [] : [[a, b] as const])));
  if (!pairs.length) return;
  const [a, b] = pick(s, pairs);
  const swapped = (u: string): string => (u === a ? b : u === b ? a : u);
  s.stations = { ...s.stations, [a]: s.stations[b] as readonly Station[], [b]: s.stations[a] as readonly Station[] };
  s.food = s.food.map((f) => {
    if (f.place === 'counter' || swapped(f.on) === f.on) return f;
    return { ...plain(f), on: swapped(f.on), ...(f.since === undefined ? {} : { since: f.since }) };
  });
  if (s.fire) s.fire = { ...s.fire, on: swapped(s.fire.on) };
  settleOrders(s);
  stock(s);
}

/** Orders on a phone that is gone, or that now has the window, move to one that may hold them. */
function settleOrders(s: KitchenState): void {
  const menu = new Set(menuFor(open(s), ROUNDS));
  s.orders = s.orders.filter((o) => menu.has(o.dish)).map((o) => (s.table.seats.includes(o.on) && !has(s, o.on, 'window') ? o : { ...o, on: landOrder(s, o.dish) }));
}

function strike(s: KitchenState, problem: Problem, at: number): void {
  s.struck += 1;
  if (problem === 'fire') {
    const station: Station = open(s).has('fryer') ? 'fryer' : 'grill';
    const on = s.table.seats.find((u) => has(s, u, station)) as string;
    s.fire = { station, on, at };
    s.food = s.food.map((f) => (f.on === on && f.place === 'tool' && MADE_AT[f.part] === station ? { ...f, state: 'burnt' as const } : f));
  } else if (problem === 'lights') s.lightsUntil = at + LIGHTS_MS;
  else if (problem === 'swap') trade(s);
  else for (let i = 0; i < TEAM; i += 1) order(s, at);
  say(s, { kind: problem });
}

/** The one next thing that is due, at the moment it was due. */
function happen(s: KitchenState, at: number): void {
  if (s.phase === 'ready') return begin(s, 'cook', at);
  if (s.phase === 'rest') {
    s.round += 1;
    return begin(s, 'ready', at);
  }
  const gone = s.orders.find((o) => o.until <= at);
  if (gone) {
    s.orders = s.orders.filter((o) => o !== gone);
    s.walked.push(gone.dish);
    say(s, { kind: 'walkout', dish: gone.dish });
    if (s.walked.length >= WALKOUTS) s.phase = 'over';
    return undefined;
  }
  if (s.phaseEnds <= at) {
    if (s.round >= ROUNDS) s.phase = 'over';
    else begin(s, 'rest', at);
    return undefined;
  }
  const next = nextProblem(s);
  if (next && next.at <= at) return strike(s, next.problem, at);
  order(s, at);
  const then = at + gapFor(s.round, s.table.seats.length);
  s.nextOrderAt = then > s.phaseEnds - LAST_ORDER_MS ? s.phaseEnds : then;
  return undefined;
}

// ---- Moves -------------------------------------------------------------------------------------------

export type KitchenMove =
  /** Take one raw part out of a crate on your phone. */
  | { readonly t: 'grab'; readonly part: Part }
  /** Start work on a raw part at your station. */
  | { readonly t: 'put'; readonly id: number }
  /** Finish it: the last tap, the flip, letting go of the cup. */
  | { readonly t: 'take'; readonly id: number }
  | { readonly t: 'throw'; readonly id: number; readonly way: Way }
  /** At the window: onto the plate, off it, and up. */
  | { readonly t: 'plate'; readonly id: number }
  | { readonly t: 'unplate'; readonly id: number }
  | { readonly t: 'ring' }
  | { readonly t: 'bin'; readonly id: number }
  | { readonly t: 'douse' };

const sorted = (parts: readonly Part[]): string => [...parts].sort().join();

/** One move on a state this function may change. False when it is refused. */
function play(s: KitchenState, me: string, raw: unknown, at: number): boolean {
  if (s.phase !== 'cook' || !s.table.seats.includes(me) || typeof raw !== 'object' || raw === null) return false;
  const m = raw as { readonly t?: unknown; readonly id?: unknown; readonly part?: unknown; readonly way?: unknown };
  const room = counterOf(s, me) < COUNTER;
  if (m.t === 'grab') {
    const part = PARTS.find((p) => p === m.part);
    if (!part || s.crates[part] !== me || !room) return false;
    s.food.push({ id: s.nextId++, on: me, part, state: 'raw', place: 'counter' });
    return true;
  }
  if (m.t === 'douse') {
    if (s.fire?.on !== me || at - s.fire.at < DOUSE_MIN_MS) return false;
    s.fire = null;
    return true;
  }
  if (m.t === 'ring') {
    const plate = s.food.filter((f) => f.on === me && f.place === 'plate');
    const want = s.orders.filter((o) => sorted(MENU[o.dish]) === sorted(plate.map((f) => f.part))).sort((a, b) => a.until - b.until)[0];
    if (!want || !plate.length) return false;
    const points = at - want.at <= (want.until - want.at) * QUICK_SHARE ? QUICK_POINTS : PLATE_POINTS;
    s.orders = s.orders.filter((o) => o !== want);
    s.food = s.food.filter((f) => !plate.includes(f));
    s.score += points;
    s.served += 1;
    say(s, { kind: 'served', dish: want.dish, points });
    return true;
  }
  const food = s.food.find((f) => f.id === m.id && f.on === me);
  if (!food) return false;
  const become = (next: Food): true => {
    s.food = s.food.map((f) => (f === food ? next : f));
    return true;
  };
  const still = plain(food);
  const station = MADE_AT[food.part] as Exclude<Station, 'window'>;
  switch (m.t) {
    case 'put':
      if (food.place !== 'counter' || food.state !== 'raw' || !has(s, me, station) || (s.fire?.station === station && s.fire.on === me) || onTool(s, me, station) >= SLOTS[station]) return false;
      return become({ ...still, place: 'tool', since: at });
    case 'take': {
      if (food.place !== 'tool' || !room || (s.fire?.station === station && s.fire.on === me)) return false;
      const work = WORK[station];
      const spent = at - (food.since ?? at);
      if (food.state === 'raw' && spent < (work.kind === 'taps' ? work.min : work.from)) return false;
      const spoiled = food.state === 'burnt' || (work.kind === 'timed' && spent > work.to);
      return become({ ...still, place: 'counter', state: spoiled ? 'burnt' : 'ready' });
    }
    case 'throw': {
      const way = WAYS.find((w) => w === m.way);
      if (!way || food.place !== 'counter') return false;
      const next = toss(s.table, food, me, way, at, { dark: (u) => s.dark.includes(u), room: (u) => counterOf(s, u) < COUNTER });
      return next ? become(next) : false;
    }
    case 'plate':
      if (food.place !== 'counter' || food.state !== 'ready' || !has(s, me, 'window') || s.food.filter((f) => f.on === me && f.place === 'plate').length >= SLOTS.window) return false;
      return become({ ...still, place: 'plate' });
    case 'unplate':
      return food.place === 'plate' && room ? become({ ...still, place: 'counter' }) : false;
    case 'bin':
      if (food.place === 'tool') return false;
      s.food = s.food.filter((f) => f !== food);
      return true;
    default:
      return false;
  }
}

/** A cook is gone for good: the line closes up, so every station the smaller kitchen needs is on a phone. */
function without(s: KitchenState, gone: string): void {
  const at = s.table.seats.indexOf(gone);
  if (at < 0) return;
  const seats = s.table.seats.filter((u) => u !== gone);
  s.table = { ...s.table, seats };
  s.dark = s.dark.filter((u) => u !== gone);
  // Keep whoever already stands where the smaller line wants somebody, and send the rest to what is missing.
  const want = [...line(seats.length)];
  const next: Record<string, readonly Station[]> = {};
  for (const u of seats) {
    const i = want.findIndex((w) => String(w) === String(s.stations[u]));
    if (i >= 0) next[u] = want.splice(i, 1)[0] as readonly Station[];
  }
  for (const u of seats) next[u] ??= want.shift() as readonly Station[];
  s.stations = next;
  // What lay on that phone, or on a station that is no longer there, goes to a counter with room: its own
  // phone's, else the nearest. What nobody can hold is binned.
  const nearest = [...seats.slice(at), ...seats.slice(0, at)];
  const loose = s.food.filter((f) => f.on === gone || (f.place !== 'counter' && !has(s, f.on, f.place === 'plate' ? 'window' : MADE_AT[f.part])));
  s.food = s.food.filter((f) => !loose.includes(f));
  for (const f of loose.map(plain)) {
    const to = [f.on, ...nearest].find((u) => u !== gone && counterOf(s, u) < COUNTER);
    if (to) s.food.push({ ...f, on: to, place: 'counter' });
  }
  if (s.fire && (s.fire.on === gone || !has(s, s.fire.on, s.fire.station))) {
    const on = seats.find((u) => has(s, u, (s.fire as { station: Station }).station));
    s.fire = on ? { ...s.fire, on } : null;
  }
  settleOrders(s);
  stock(s);
}

// ---- What a page is sent -----------------------------------------------------------------------------

export interface FoodView {
  readonly id: number;
  readonly part: Part;
  readonly state: Food['state'];
  readonly since?: number;
  readonly flew?: { readonly by: Way; readonly at: number; readonly back?: 'dark' | 'full' };
}

export interface KitchenView {
  readonly phase: KitchenState['phase'];
  readonly round: number;
  /** When this phase ends, by the server's clock. */
  readonly endsAt: number;
  /** What this round adds to the one before it. */
  readonly problem: Problem | null;
  readonly score: number;
  readonly served: number;
  readonly walkouts: number;
  /** The lights are out until then. 0 when they are on. */
  readonly lightsUntil: number;
  readonly said: Said | null;
  /** The viewer's own phone. Null for someone watching. An order on another phone is never in here. */
  readonly you: {
    readonly stations: readonly Station[];
    readonly edges: ReadonlyArray<{ readonly way: Way; readonly handle: string; readonly stations: readonly Station[]; readonly dark: boolean }>;
    readonly crates: readonly Part[];
    readonly counter: readonly FoodView[];
    readonly tool: readonly FoodView[];
    readonly plate: readonly FoodView[];
    readonly orders: ReadonlyArray<Pick<Order, 'id' | 'dish' | 'at' | 'until'>>;
    readonly fire: Station | null;
  } | null;
}

/** How a night ended, kept for the lobby: a loss says what got you. */
export interface KitchenEnding {
  readonly round: number;
  readonly served: number;
  /** The orders that walked out, in order. Three close the kitchen. */
  readonly walked: readonly Dish[];
  readonly closed: boolean;
}

const seen = (f: Food): FoodView => ({
  id: f.id, part: f.part, state: f.state,
  ...(f.since === undefined ? {} : { since: f.since }),
  ...(f.flew ? { flew: { by: f.flew.by, at: f.flew.at, ...(f.flew.back ? { back: f.flew.back } : {}) } } : {}),
});

export const kitchen: PartyGame<KitchenState> = {
  id: 'kitchen',
  minPlayers: MIN_COOKS,
  maxPlayers: MAX_COOKS,
  together: true,

  start({ players, seed, at }) {
    const s: KitchenState = {
      seed, rolls: 0, nextId: 1, table: { shape: 'ring', seats: [...players] }, stations: {}, crates: {}, dark: [],
      round: 1, phase: 'ready', phaseAt: at, phaseEnds: at, food: [], orders: [], nextOrderAt: at, struck: 0, fire: null, lightsUntil: 0,
      score: 0, served: 0, walked: [], said: null,
    };
    const spots = [...line(players.length)];
    for (const u of players) s.stations[u] = spots.splice(Math.floor(roll(s) * spots.length), 1)[0] as readonly Station[];
    stock(s);
    begin(s, 'ready', at);
    return s;
  },

  move(state, userId, move, at) {
    const s = copy(state);
    return play(s, userId, move, at) ? s : null;
  },

  tick(state, at) {
    let next = due(state);
    if (next === null || next > at) return state;
    const s = copy(state);
    for (; next !== null && next <= at; next = due(s)) happen(s, next);
    return s;
  },

  drop(state, userId, at) {
    const s = copy(kitchen.tick(state, at));
    if (s.phase !== 'over') without(s, userId);
    return s;
  },

  dark: (state, userIds) => ({ ...state, dark: [...userIds] }),
  deadline: due,

  view(state, viewer, name): KitchenView {
    const s = state;
    const mine = (place: Food['place']): FoodView[] => s.food.filter((f) => f.on === viewer && f.place === place).map(seen);
    return {
      phase: s.phase, round: s.round, endsAt: s.phaseEnds, problem: PROBLEMS[s.round - 2] ?? null,
      score: s.score, served: s.served, walkouts: s.walked.length, lightsUntil: s.lightsUntil, said: s.said,
      you: viewer === null || !s.table.seats.includes(viewer) ? null : {
        stations: s.stations[viewer] as readonly Station[],
        edges: WAYS.flatMap((way) => {
          const to = past(s.table, viewer, way);
          return to ? [{ way, handle: name(to), stations: s.stations[to] as readonly Station[], dark: s.dark.includes(to) }] : [];
        }),
        crates: PARTS.filter((p) => s.crates[p] === viewer),
        counter: mine('counter'), tool: mine('tool'), plate: mine('plate'),
        orders: s.orders.filter((o) => o.on === viewer).map(({ id, dish, at, until }) => ({ id, dish, at, until })),
        fire: s.fire?.on === viewer ? s.fire.station : null,
      },
    };
  },

  results: (s): readonly Result[] | null => (s.phase === 'over' ? s.table.seats.map((userId) => ({ userId, score: s.score, place: 1 })) : null),
  ending: (s): KitchenEnding => ({ round: s.round, served: s.served, walked: s.walked, closed: s.walked.length >= WALKOUTS }),
};
