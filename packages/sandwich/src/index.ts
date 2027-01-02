// @quad/sandwich — Fat Sandwich (docs/SANDWICH.md): you and the computer each stack a sandwich for 45 seconds.
// Food swings on a rope and a tap drops it. A clean drop earns grease to throw at the other sandwich, and
// three in a row earn a prize to pick: the press, a giant burger or a rush. Every layer has real weight.
//
// A solo run (docs/RUNS.md): fixed ticks, a seed and no clock, so the server can play it again. The weight
// is planck's, which this repository patches to round sine, cosine and arctangent the same way everywhere
// (patches/, docs/SANDWICH.md §5). Nothing here may call Math.sin, pow or hypot.
//
// It is a package of its own because of that engine: @quad/core stands alone, and a page without a sandwich
// never loads the physics. Who you play is in core (`cooks`), where the feed names them.
import { Box, Rot, Vec2, World, type Body } from 'planck';
import { cooks, runs } from '@quad/core';

const { COOKS, RUNGS, cookName } = cooks;
const { roll } = runs;

/** Ticks a second. Twice what other solo games run at: late in a run a clean drop is a window of a few hundredths. */
export const TPS = 60;
const DT = 1 / TPS;

export const T = {
  round: 45, width: 44, swing: 22, speed: 2.4, speedEnd: 3.7, clean: 2.4, cleanLeast: 1.1, streakSpeed: 0.075, streakSpeedMost: 1.75,
  tip: 0.42, miss: 0.55, maxGrease: 3, cookError: 7, missWait: 0.9, fallWait: 0.8,
  // Three clean ones in a row earn a prize to save and pick, then four more, then five. One is kept at a time.
  prizeEvery: 3, keep: 1, rush: 5, rushClean: 1.3, giant: 3, burgerWide: 1.37, squash: 0.68,
} as const;

export type Food = 'bottom' | 'top' | 'steak' | 'cheese' | 'fries' | 'sticks' | 'egg' | 'chicken' | 'lettuce' | 'tomato' | 'burger';
export const H: Readonly<Record<Food, number>> = { bottom: 11, top: 21, steak: 9, cheese: 4, fries: 9, sticks: 10, egg: 7, chicken: 11, lettuce: 5, tomato: 5, burger: 24 };
const MIX: readonly Food[] = ['steak', 'cheese', 'fries', 'sticks', 'egg', 'chicken', 'lettuce', 'tomato'];

export const PRIZES = ['press', 'giant', 'rush'] as const;
export type Prize = (typeof PRIZES)[number];

export { COOKS, RUNGS, cookName };
/** How far one cook's hand is better than the last one's, and how much sooner it lets go. */
const STEADIER = 1;
const QUICKER = 0.1;
/** What the cook on a rung is off by, and how long it waits: a tenth and a unit better each, then by less and less, and never perfect. */
function hand(rung: number): { readonly late: number; readonly off: number } {
  const last = COOKS.length - 1;
  if (rung <= last) return { late: 1 - rung * QUICKER, off: T.cookError - rung * STEADIER };
  const more = (rung - last) / (rung - last + 6);
  return { late: (1 - last * QUICKER) * (1 - more / 2), off: (T.cookError - last * STEADIER) * (1 - more) };
}

// ---- The special of the day ------------------------------------------------------------------------

/**
 * One rule is different each day, for everybody and for the cook too (ADR-0063 §2). It is the whole game's rule that
 * day, so today's board compares like with like. None asks for a new control, and none moves what a run comes to by
 * much, so a best from one day still means something on the next (sandwich-rules.test.ts holds them to that).
 */
export const SPECIALS = {
  grease: { name: 'Double grease', line: 'Every clean drop earns two' },
  prizes: { name: 'Prize day', line: 'Two clean in a row wins one' },
  giants: { name: 'Giant hour', line: 'Every tenth one is a giant burger' },
  thin: { name: 'Thin stuff', line: 'Nothing but the flat fillings' },
  tall: { name: 'Big fillings', line: 'Nothing but the tall ones. Watch the lean.' },
  lunch: { name: 'Lunch rush', line: 'The rope starts out fast' },
  steady: { name: 'Steady hands', line: 'A long run never gets harder to hit' },
  slick: { name: 'Slippery', line: 'Everything slides more than usual' },
} as const;
export type Special = keyof typeof SPECIALS;
const DECK = Object.keys(SPECIALS) as Special[];
/** What each one puts in place of the usual numbers. */
const FILLS: Readonly<Partial<Record<Special, readonly Food[]>>> = { thin: ['cheese', 'lettuce', 'tomato', 'egg'], tall: ['steak', 'chicken', 'sticks', 'fries'] };
const GIANT_EVERY = 10;
const SLICK = 0.4;
const LUNCH = { speed: 3, speedEnd: 3.8 };

/** Days since March 1 of the year 0, counted without a clock. Null for anything that is not a day. */
function daysOf(day: string): number | null {
  const [, y, m, d] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(day) ?? []).map(Number);
  if (!y || !m || !d || m > 12 || d > 31) return null;
  const year = m > 2 ? y : y - 1;
  return year * 365 + Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400) + Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d;
}
/** The deck of one round of days: shuffled, each special once. */
function dealt(round: number): Special[] {
  const dice = { dice: (round * 0x9e3779b1) >>> 0 };
  const deck = [...DECK];
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = roll(dice, i + 1);
    [deck[i], deck[j]] = [deck[j] as Special, deck[i] as Special];
  }
  return deck;
}
/** The special of a campus day (`2027-01-31`). All of them come round before one comes back, and never the same two days running. */
export function specialOf(day: string): Special | null {
  const days = daysOf(day);
  if (days === null) return null;
  const [round, at] = [Math.floor(days / DECK.length), days % DECK.length];
  const deck = dealt(round);
  // A deck that opens with yesterday's special opens with its second instead. Its last is never touched, so yesterday's is as it was dealt.
  if (deck[0] === dealt(round - 1).at(-1)) [deck[0], deck[1]] = [deck[1] as Special, deck[0] as Special];
  return deck[at] as Special;
}

/** How far over the sandwich the next layer waits. */
const HANG = 50;
/** Physics meters to a unit. */
const M = 0.1;

export type Seat = 0 | 1;
export interface Layer {
  readonly k: Food;
  /** How many it counts for. */
  readonly n: number;
  x: number;
  /** Its bottom. */
  y: number;
  /** How far it is tilted, in radians. */
  a: number;
  /** What is left of its height once it was pressed. */
  flat: number;
  /** Under grease: the next layer landed off center slides off it, and takes it along. */
  greased: boolean;
  /** Pressed together with every layer of the same number: nothing moves those. */
  held: number;
  /** The tick it landed on. */
  readonly at: number;
  body: Body | null;
}
/** Food on its way down past the counter. */
export interface Falling { readonly k: Food; readonly flat: number; readonly greased: boolean; x: number; y: number; a: number; vx: number; vy: number; readonly w: number }
/** The food on the rope. */
export interface Hanging { readonly k: Food; readonly n: number; ph: number; x: number; y: number; v: number; drop: boolean; age: number; readonly wait: number; readonly err: number }
export interface Side {
  readonly cook: boolean;
  /** The rule of the day, the same on both sides. */
  readonly special: Special | null;
  /** How many foods have come on the rope. */
  served: number;
  readonly world: World;
  stack: Layer[];
  fall: Falling[];
  cur: Hanging;
  grease: number;
  prizes: number;
  streak: number;
  best: number;
  rush: number;
  giant: number;
  pause: number;
  /** Where the rope hangs: it drifts after the top of the sandwich. */
  pan: number;
  press: { t: number; readonly from: ReadonlyArray<{ readonly l: Layer; readonly x: number; readonly a: number; readonly flat: number }> } | null;
  throwIn: number;
  think: number;
}
/** What just happened, for the page to draw and sound. `n`: the run of clean drops it makes. */
export interface Fx { readonly at: number; readonly seat: Seat; readonly t: 'clean' | 'land' | 'miss' | 'slip' | 'fell' | 'splat' | 'blocked' | 'soaked' | 'throw' | 'earned' | 'squash' | Prize; readonly x: number; readonly y: number; readonly n: number }
export interface State extends runs.Dice {
  /** Ticks so far. */
  at: number;
  /** Seconds left. */
  left: number;
  readonly rung: number;
  readonly special: Special | null;
  readonly sides: readonly [Side, Side];
  blobs: { readonly from: Seat; t: number }[];
  fx: Fx[];
  holds: number;
}

const abs = Math.abs;
const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);
const some = (s: runs.Dice): number => roll(s, 0x1000000) / 0x1000000;
const between = (s: runs.Dice, a: number, b: number): number => a + some(s) * (b - a);
const sine = (a: number): number => Rot.neo(a).s;

/** How tall one is: a pressed one is squashed flat for good. */
export const tall = (l: { readonly k: Food; readonly flat: number }): number => H[l.k] * l.flat;
/** How wide one is: only the giant burger is wider than the bread. */
export const wide = (l: { readonly k: Food }): number => T.width * (l.k === 'burger' ? T.burgerWide : 1);
export const topOf = (s: Side): Layer => s.stack[s.stack.length - 1] as Layer;
export const height = (s: Side): number => s.stack.reduce((y, l) => Math.max(y, l.y + tall(l)), 0);
/** Layers, the bottom slice left out. */
export const count = (s: Side): number => s.stack.reduce((n, l) => n + l.n, 0);
/** How many of the clean ones it takes to the next prize a run has so far. */
export function toPrize({ streak, special }: Pick<Side, 'streak' | 'special'>): { readonly has: number; readonly need: number } {
  let [has, need]: [number, number] = [streak, special === 'prizes' ? T.prizeEvery - 1 : T.prizeEvery];
  while (has > need) {
    has -= need;
    need += 1;
  }
  return { has, need };
}
/** How near the middle counts as clean. A longer run asks for more. */
export function cleanFor(s: Side): number {
  let c: number = T.clean;
  for (let i = 0; s.special !== 'steady' && i < s.streak && c > T.cleanLeast; i += 1) c *= 0.88;
  return Math.max(T.cleanLeast, c) * (s.rush > 0 ? T.rushClean : 1) * (topOf(s).k === 'burger' ? 2 : 1);
}
/** How fast the rope swings: quicker as the clock runs down, and for a longer run. */
export function speedFor(g: State, s: Side): number {
  const k = 1 - Math.max(0, g.left) / T.round;
  const { speed, speedEnd } = s.special === 'lunch' ? LUNCH : T;
  return (speed + (speedEnd - speed) * k * k) * Math.min(T.streakSpeedMost, 1 + T.streakSpeed * s.streak);
}

/** How near tipping a sandwich is at its worst joint, and which way: 1 is about to go. */
export function lean(s: Side): number {
  let worst = 0;
  let sum = 0;
  for (let i = s.stack.length - 1; i >= 1; i -= 1) {
    const l = s.stack[i] as Layer;
    const under = s.stack[i - 1] as Layer;
    sum += l.x;
    if (l.held && under.held === l.held) continue;
    const d = (sum / (s.stack.length - i) - under.x) / (wide(under) * T.tip);
    if (abs(d) >= abs(worst)) worst = d;
  }
  return worst;
}

function say(g: State, seat: Seat, t: Fx['t'], n = 0, x = topOf(g.sides[seat]).x, y = height(g.sides[seat])): void {
  g.fx.push({ at: g.at, seat, t, x, y, n });
  if (g.fx.length > 40) g.fx.shift();
}

const firm = (s: Side): number => (s.special === 'slick' ? SLICK : 0.85);

function shape(s: Side, b: Body, l: Layer): void {
  const old = b.getFixtureList();
  if (old) b.destroyFixture(old);
  b.createFixture({ shape: new Box((wide(l) / 2 - 0.5) * M, (tall(l) / 2) * M), density: l.k === 'burger' ? 1.4 : 1, friction: firm(s), restitution: 0 });
}

/** A layer joins the sandwich, its bottom at `y`, still moving down at `v`. */
function add(g: State, s: Side, k: Food, x: number, y: number, v: number, n: number): Layer {
  const l: Layer = { k, n, x, y, a: 0, flat: 1, greased: false, held: 0, at: g.at, body: null };
  s.stack.push(l);
  const body = s.world.createBody({ type: k === 'bottom' ? 'static' : 'dynamic', position: new Vec2(x * M, (y + tall(l) / 2) * M), angularDamping: 1.2, linearDamping: 0.05 });
  shape(s, body, l);
  l.body = body;
  if (v) body.setLinearVelocity(new Vec2(0, -v * M));
  return l;
}

/** The next food. `was` is one still on the rope that this one takes the place of, mid-swing. */
function next(g: State, s: Side, was?: Hanging): void {
  const mix = (s.special && FILLS[s.special]) ?? MIX;
  if (!was) s.served += 1;
  const giant = s.giant || (s.special === 'giants' && !was && s.served % GIANT_EVERY === 0 ? T.giant : 0);
  let k: Food;
  if (giant) k = 'burger';
  else
    do k = mix[Math.floor(some(g) * mix.length)] as Food;
    while (s.stack.length > 0 && topOf(s).k === k);
  const ph = some(g) < 0.5 ? -1.57 : 1.57;
  const { late, off } = hand(g.rung);
  const wait = between(g, 0.45, 1) * late;
  const err = ((some(g) + some(g) + some(g) - 1.5) / 0.87) * off;
  s.cur = { k, n: giant || 1, ph: was?.ph ?? ph, x: was?.x ?? 0, y: was?.y ?? 0, v: 0, drop: false, age: was?.age ?? 0, wait, err };
  s.giant = 0;
}

function makeSide(g: State, cook: boolean): Side {
  const s: Side = {
    cook, special: g.special, served: 0, world: new World({ gravity: new Vec2(0, -52) }), stack: [], fall: [], cur: undefined as unknown as Hanging,
    grease: 0, prizes: 0, streak: 0, best: 0, rush: 0, giant: 0, pause: 0, pan: 0, press: null, throwIn: 2, think: 0,
  };
  add(g, s, 'bottom', 0, 0, 0, 0);
  next(g, s);
  return s;
}

/** `both`: the computer stacks the two of them, for the counter behind the lobby. */
export function start(seed: number, rung = 0, both = false, special: Special | null = null): State {
  const g: State = { dice: seed >>> 0, at: 0, left: T.round, rung: Math.max(0, Math.min(RUNGS - 1, rung)), special, sides: [] as unknown as [Side, Side], blobs: [], fx: [], holds: 0 };
  const sides = g.sides as unknown as Side[];
  sides.push(makeSide(g, both));
  sides.push(makeSide(g, true));
  return g;
}

export const over = (g: State): boolean => g.left <= 0;

// ---- What a player can do --------------------------------------------------------------------------

export const canDrop = (g: State, seat: Seat): boolean => {
  const c = g.sides[seat].cur;
  return !over(g) && !c.drop && c.age >= 0.1;
};
function drop(g: State, seat: Seat): boolean {
  if (!canDrop(g, seat)) return false;
  Object.assign(g.sides[seat].cur, { drop: true, v: 190 });
  return true;
}
function toss(g: State, seat: Seat): boolean {
  const s = g.sides[seat];
  if (over(g) || s.grease === 0) return false;
  s.grease -= 1;
  g.blobs.push({ from: seat, t: 0 });
  say(g, seat, 'throw');
  return true;
}
export function canUse(g: State, seat: Seat, what: Prize): boolean {
  const s = g.sides[seat];
  if (over(g) || s.prizes === 0) return false;
  if (what === 'press') return !s.press && s.stack.length >= 2;
  return what === 'giant' ? !s.giant : s.rush <= 0;
}
function use(g: State, seat: Seat, what: Prize): boolean {
  if (!canUse(g, seat, what)) return false;
  const s = g.sides[seat];
  s.prizes -= 1;
  if (what === 'press') {
    g.holds += 1;
    s.press = { t: 0, from: s.stack.map((l) => ({ l, x: l.x, a: l.a, flat: l.flat })) };
    for (const l of s.stack) {
      l.held = g.holds;
      l.greased = false;
      if (l.body && l.k !== 'bottom') {
        l.body.setType('kinematic');
        l.body.setLinearVelocity(new Vec2(0, 0));
        l.body.setAngularVelocity(0);
      }
    }
  } else if (what === 'giant') {
    s.giant = T.giant;
    if (!s.cur.drop) next(g, s, s.cur);
  } else s.rush = T.rush;
  say(g, seat, what);
  return true;
}

/** A touch: [0] drops the food, [1] throws grease, [2, n] uses the nth prize. */
export const DROP: readonly number[] = [0];
export const TOSS: readonly number[] = [1];
export const useOf = (what: Prize): readonly number[] => [2, PRIZES.indexOf(what)];
export function isTouch(nums: readonly number[]): boolean {
  const [what, n] = nums;
  if (what === 0 || what === 1) return nums.length === 1;
  return what === 2 && nums.length === 2 && n !== undefined && PRIZES[n] !== undefined;
}
export function touch(g: State, nums: readonly number[]): boolean {
  if (!isTouch(nums)) return false;
  if (nums[0] === 0) return drop(g, 0);
  return nums[0] === 1 ? toss(g, 0) : use(g, 0, PRIZES[nums[1] as number] as Prize);
}

// ---- One tick --------------------------------------------------------------------------------------

function grip(l: Layer, friction: number): void {
  for (let f = l.body?.getFixtureList(); f; f = f.getNext()) f.setFriction(friction);
  for (let e = l.body?.getContactList(); e; e = e.next) e.contact.resetFriction();
}

function lost(g: State, seat: Seat): void {
  const s = g.sides[seat];
  s.streak = 0;
  s.pause = Math.max(s.pause, T.fallWait);
  say(g, seat, 'fell');
}

/** The iron leans on the whole sandwich: it comes straight over its bottom slice, goes flat, and stays that way. */
function pressing(g: State, seat: Seat): void {
  const s = g.sides[seat];
  const p = s.press;
  if (!p) return;
  const was = p.t;
  p.t += DT;
  let k = Math.max(0, Math.min(1, (p.t - 0.16) / 0.26));
  k = k * k * (3 - 2 * k);
  let y = 0;
  for (const { l, x, a, flat } of p.from) {
    l.flat = l.k === 'bottom' ? 1 : flat + (T.squash - flat) * k;
    l.x = x * (1 - k);
    l.a = a * (1 - k);
    l.y = y;
    if (l.body) {
      shape(s, l.body, l);
      l.body.setTransform(new Vec2(l.x * M, (y + tall(l) / 2) * M), l.a);
    }
    y += tall(l);
  }
  if (p.t > 0.42 && was <= 0.42) say(g, seat, 'squash');
  if (p.t > 0.75) s.press = null;
}

function land(g: State, seat: Seat): void {
  const s = g.sides[seat];
  const c = s.cur;
  const top = topOf(s);
  const off = c.x - top.x;
  const y = height(s);
  const clean = abs(off) <= cleanFor(s);
  const way = off < 0 ? -1 : 1;
  if (abs(off) > wide(top) * T.miss) {
    s.fall.push({ k: c.k, flat: 1, greased: false, x: c.x, y, a: 0, vx: way * between(g, 24, 46), vy: between(g, 0, 40), w: -way * between(g, 1.5, 4) });
    s.streak = 0;
    s.pause = T.missWait;
    say(g, seat, 'miss');
    next(g, s);
    return;
  }
  const l = add(g, s, c.k, clean ? top.x : c.x, y, clean ? 0 : 60, c.n > 1 ? c.n : clean && s.rush > 0 ? 2 : 1);
  if (clean) {
    l.body?.setAngle(top.a);
    l.a = top.a;
  }
  if (top.greased) {
    // Landing dead center soaks the grease up. Anything else slides off it, and takes the greasy layer along.
    top.greased = false;
    if (clean) {
      say(g, seat, 'soaked');
      grip(top, firm(s));
    } else {
      grip(l, 0.004);
      l.body?.setLinearVelocity(new Vec2(way * 3.2, -2));
      top.body?.setLinearVelocity(new Vec2(way * 1.2, 0));
      say(g, seat, 'slip');
    }
  }
  if (clean) {
    s.streak += 1;
    s.best = Math.max(s.best, s.streak);
    s.grease = Math.min(T.maxGrease, s.grease + (s.special === 'grease' ? 2 : 1));
    say(g, seat, 'clean', s.streak, l.x, l.y);
    const run = toPrize(s);
    if (run.has === run.need && s.prizes < T.keep) {
      s.prizes += 1;
      say(g, seat, 'earned');
    }
  } else {
    s.streak = 0;
    say(g, seat, 'land');
  }
  next(g, s);
  s.pause = Math.max(s.pause, 0.28);
}

function splat(g: State, on: Seat): void {
  const s = g.sides[on];
  const l = topOf(s);
  if (s.stack.length < 2 || l.held) {
    say(g, on, 'blocked');
    return;
  }
  l.greased = true;
  if (l.body) {
    grip(l, 0.02);
    l.body.applyAngularImpulse((some(g) < 0.5 ? -1 : 1) * l.body.getMass() * 0.25, true);
  }
  say(g, on, 'splat');
}

/** Weight does what it does, and what has left the sandwich is taken off it. */
function weigh(g: State, seat: Seat): void {
  const s = g.sides[seat];
  s.world.step(DT, 10, 6);
  for (const l of s.stack) {
    const body = l.body as Body;
    const p = body.getPosition();
    l.x = p.x / M;
    l.y = p.y / M - tall(l) / 2;
    l.a = body.getAngle();
  }
  // Off the sandwich is off: well past the layer it stood on, or lower than its place could be.
  let floor = 0;
  let gone = false;
  for (let i = 1; i < s.stack.length; i += 1) {
    const l = s.stack[i] as Layer;
    const under = s.stack[i - 1] as Layer;
    if (abs(l.a) > 0.9 || l.y < floor * 0.55 - 2 || abs(l.x - under.x) > wide(under) * 0.8) {
      const body = l.body as Body;
      const v = body.getLinearVelocity();
      s.fall.push({ k: l.k, flat: l.flat, greased: l.greased, x: l.x, y: l.y, a: l.a, vx: v.x / M, vy: v.y / M, w: body.getAngularVelocity() });
      s.world.destroyBody(body);
      s.stack.splice(i, 1);
      i -= 1;
      gone = true;
      continue;
    }
    floor += tall(l);
  }
  if (gone && s.pause < 0.3) lost(g, seat);
}

/** What the computer does with its hands. It keeps a prize for a moment, and saves the press for a sandwich about to tip. */
function cook(g: State, seat: Seat): void {
  const s = g.sides[seat];
  if (s.prizes) {
    s.think += DT;
    if (s.think > 0.7) {
      use(g, seat, abs(lean(s)) > 0.5 ? 'press' : some(g) < 0.5 ? 'giant' : 'rush');
      s.think = 0;
    }
  }
}

function falling(s: Side): void {
  for (const f of s.fall) {
    f.vy -= 520 * DT;
    f.y += f.vy * DT;
    f.x += f.vx * DT;
    f.a += f.w * DT;
  }
  s.fall = s.fall.filter((f) => f.y > -140);
}

export function step(g: State): void {
  g.at += 1;
  g.left -= DT;
  const on = g.left > 0;
  for (const seat of [0, 1] as const) {
    const s = g.sides[seat];
    const fast = speedFor(g, s);
    if (s.rush > 0) s.rush -= DT;
    if (on) {
      if (s.cook) cook(g, seat);
      const c = s.cur;
      const base = height(s);
      if (s.pause > 0) {
        s.pause -= DT;
        c.y = base + HANG;
        c.x = s.pan + sine(c.ph) * T.swing * 2.4;
        c.age = 0;
      } else {
        c.age += DT;
        if (c.drop) {
          c.v += 660 * DT;
          c.y -= c.v * DT;
          if (c.y <= base) land(g, seat);
        } else {
          c.ph += fast * DT;
          c.x = s.pan + sine(c.ph) * T.swing * (1 + Math.max(0, 1.4 - c.age * 7));
          c.y = base + HANG;
          if (s.cook && c.age > c.wait) {
            const aim = Math.max(s.pan - 21, Math.min(s.pan + 21, topOf(s).x + c.err));
            if (abs(c.x - aim) < 1.1 + fast * T.swing * DT * 0.5) drop(g, seat);
          }
        }
      }
      if (s.cook && s.grease) {
        const theirs = g.sides[other(seat)];
        const top = topOf(theirs);
        s.throwIn -= DT;
        if (s.throwIn < 0 && !top.greased && !top.held && theirs.stack.length > 2) {
          toss(g, seat);
          s.throwIn = between(g, 2, 4.5);
        }
      }
    }
    pressing(g, seat);
    if (on) weigh(g, seat);
    falling(s);
    s.pan += (topOf(s).x - s.pan) * Math.min(1, DT * 3);
  }
  for (const b of g.blobs) {
    b.t += DT / 0.45;
    if (on && b.t >= 1) splat(g, other(b.from));
  }
  g.blobs = on ? g.blobs.filter((b) => b.t < 1) : [];
}

/** A tick after the bell, for the picture alone: what was falling keeps falling. */
export function settle(g: State): void {
  for (const s of g.sides) falling(s);
}

export const beaten = (g: State): boolean => count(g.sides[0]) > count(g.sides[1]);

export const RULES: runs.RunRules<State> = {
  id: 'sandwich',
  version: 1,
  tps: TPS,
  rungs: RUNGS,
  daily: true,
  maxTicks: (T.round + 1) * TPS,
  // A drop takes a third of a second from rope to bread, and each one earns at most one throw and a third of a prize.
  maxTouches: T.round * 3 * 3,
  start: (seed, { rung, day } = {}) => start(seed, rung, false, day === undefined ? null : specialOf(day)),
  isTouch, touch, step, over,
  score: (g) => count(g.sides[0]),
  cleared: beaten,
};

/** Seconds in the round the feed deals. */
export const ROUND_SECONDS = 20;
/** The cooks a round is played beside: the first ones, who play at a pace anybody can watch. */
const ROUND_COOKS = 3;
/** The feed's round (docs/FEED.md §7.17): a third of a run, one cook, and a tap drops. Grease and prizes go off by themselves as they are earned. */
export const ROUND: runs.RunRules<State> = {
  id: 'sandwich',
  version: 1,
  tps: TPS,
  maxTicks: (ROUND_SECONDS + 1) * TPS,
  maxTouches: ROUND_SECONDS * 5,
  start: (seed) => Object.assign(start(seed, seed % ROUND_COOKS), { left: ROUND_SECONDS }),
  isTouch: (nums) => nums.length === 1 && nums[0] === 0,
  touch, over,
  step: (g) => {
    toss(g, 0);
    const what = (['giant', 'rush', 'press'] as const).find((w) => canUse(g, 0, w));
    if (what) use(g, 0, what);
    step(g);
  },
  score: (g) => count(g.sides[0]),
};

// ---- A player for the tests -------------------------------------------------------------------------

/** What a player whose hand is off by up to `sloppy` units would do now. */
export function bot(g: State, sloppy = 4): readonly number[] | null {
  const s = g.sides[0];
  if (s.prizes > 0 && s.stack.length > 3) for (const what of [abs(lean(s)) > 0.5 ? 'press' : 'giant', 'rush', 'press'] as const) if (canUse(g, 0, what)) return useOf(what);
  if (s.grease > 1) return TOSS;
  return aimed(g, sloppy);
}
/** The drop alone, which is all a round asks for. */
export function aimed(g: State, sloppy = 4): readonly number[] | null {
  const s = g.sides[0];
  const c = s.cur;
  if (!canDrop(g, 0) || c.age < 0.3) return null;
  // As often early as late, and the same every time: read off the food's own numbers, not the dice.
  const aim = topOf(s).x + (((c.wait * 9973) % 2) - 1) * sloppy;
  return abs(c.x - aim) < 0.6 + speedFor(g, s) * T.swing * DT * 0.5 ? DROP : null;
}
/** A whole run by that player, as the log it would send. */
export function botRun(seed: number, rung = 0, sloppy = 4, special: Special | null = null): { readonly log: runs.Log; readonly state: State } {
  const g = start(seed, rung, false, special);
  const log: runs.Touch[] = [];
  for (let tick = 0; !over(g); tick += 1) {
    const did = bot(g, sloppy);
    if (did && touch(g, did)) log.push([tick, ...did]);
    step(g);
  }
  return { log, state: g };
}
