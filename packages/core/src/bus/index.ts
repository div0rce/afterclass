// @quad/core — Last Bus (docs/LAST_BUS.md): shove your way through the crowd and onto the bus before
// the doors shut. Pure rules, one tick at a time, played the same by the phone and the server
// (docs/RUNS.md). Every number that decides a round is in this file and in `line.ts`.
//
// The stop is 700 wide and 1100 deep. The bus stands along y = 0 with its doors open toward the
// crowd; the player starts at the bottom. Nobody here is a real player, and everybody gets up again.
import { roll, TPS, type Dice, type Kit, type Log, type RunRules, type Touch } from '../runs/index.js';
import { closesAt, LINE, PLAIN, SHOP, shutsAt, type Kind, type Quirk, type Stop } from './line.js';

export * from './line.js';

export const WIDE = 700;
export const DEEP = 1100;
/** How much room one person takes, from the middle out. */
export const BODY = 50;
const START_Y = DEEP - BODY - 30;

/** Between one bus and the next. */
export const RIDE = 39;
/** How long the bus that left without you is watched. */
export const MISSED = 1.5 * TPS;

/** Half the doorway when it is wide open. */
export const DOOR = 100;
/** A doorway narrower than this share of itself has to be squeezed through. */
const NARROW = 0.6;
/** Taps the last sliver of a doorway takes. */
export const SQUEEZE = 10;
/** One person of the crowd gets on this often. */
const BOARD_EVERY = 1.35 * TPS;

const WALK = 3.4;
const SHUFFLE = 2.2;
/** Ticks between two shoves, with nothing earned. */
export const SHOVE_EVERY = 17;
const REACH = 128;
const FRICTION = 0.9;
const WET = 0.94;
/** Slower than this a flying body goes down, and faster than this it takes others with it. */
const LAND = 7;
const KNOCK = 11;
/** Time on the floor, rubbing their heads. */
const DOWN = 2 * TPS;
const FREEZE = 1 * TPS;
const FREEZE_NEAR = 260;
const SLIP = 20;
/** A bus that won't stay put pulls up again when this share of its time is gone, and takes this long to. */
const ROLLS_AT = 0.4;
const ROLLS_FOR = 36;
/** A scooter crosses this often, this fast, and is seen coming for this long. */
const RIDER_EVERY = 78;
const RIDER_SPEED = 15;
const RIDER_SEEN = 27;

// ---- Letting it out: the stress of the stop fills up, and then the player does ---------------------------

/** Full at this. Each thing that fills it. */
export const FULL = 100;
const STRESS = { floored: 4, stuck: 0.3, back: 22, slip: 18, hit: 22 } as const;
/** Once or twice a stop, never more. */
export const RAGES = 2;
/** scream: hold, then let go. swing: swipe side to side. charge: tap. They come round in this order. */
export type Move = 'scream' | 'swing' | 'charge';
export const MOVES: readonly Move[] = ['scream', 'swing', 'charge'];
/** How long each can take, and how long its end is watched. The bus waits for all of it. */
export const RAGE_FOR = 3 * TPS;
export const RAGE_AFTER = 33;
/** A breath is full after this many ticks, and held longer than this it is wasted. */
export const BREATH = 26;
export const BREATH_OUT = 38;
const SWING_EVERY = 11;
export const SWINGS = 3;

/** What each thing is worth. */
export const PTS = { down: 10, more: 10, link: 5, prof: 50, coffee: 15, athlete: 30, mascot: 100, rider: 60, crutches: -100, second: 5 } as const;

/** up: on their feet. fly: shoved. down: on the floor. on: gone, onto the bus or off the stop. ride: on a scooter. */
export type Pose = 'up' | 'fly' | 'down' | 'on' | 'ride';

export interface Person {
  readonly id: number;
  readonly kind: Kind;
  /** A number the drawing reads for hair, shirt and height. */
  readonly look: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pose: Pose;
  /** Ticks left on the floor or frozen. */
  hold: number;
  /** How many people stand between this fall and the player's hands: 1 was shoved. 0: not the player's doing. */
  link: number;
  /** Already counted once: nobody is worth points twice on one bus. */
  counted: boolean;
  /** An athlete who has been shoved once. */
  cross: boolean;
  /** Shoves it takes to put a mascot down. */
  left: number;
}

export interface Puddle {
  readonly x: number;
  readonly y: number;
}

/** Something to show and hear. The last few are kept so a page can draw them; they decide nothing. */
export interface Fx {
  readonly at: number;
  readonly t: 'shove' | 'fall' | 'bonk' | 'back' | 'slip' | 'gasp' | 'squeeze' | 'on' | 'missed' | 'bus' | 'full' | 'rage' | 'blast' | 'swing' | 'step' | 'hit' | 'honk' | 'bump';
  readonly x: number;
  readonly y: number;
  readonly points: number;
  readonly link: number;
}

export type Phase = 'board' | 'rage' | 'ride' | 'missed' | 'over';

/** The player letting it out. The bus's clock stands still. */
export interface Rage {
  readonly move: Move;
  /** Ticks left to do it in, then ticks left of watching it land. */
  wait: number;
  done: boolean;
  /** Which way they face: at the doors. */
  readonly ux: number;
  readonly uy: number;
  /** scream: ticks a breath has been held, or -1 before it. swing: swings made. charge: speed. */
  n: number;
  /** When the last swing was. */
  at: number;
  /** How good it was, 0 to 100. */
  power: number;
  /** People it has put down. */
  hit: number;
}

export interface State extends Dice {
  /** Ticks since the run began. */
  at: number;
  /** Ticks since this bus pulled in. */
  t: number;
  /** What the player brought, or null in a plain run. */
  readonly kit: Kit | null;
  /** The stops of this run, as places on the line. */
  readonly route: readonly number[];
  /** Which of them this is, from 1. */
  bus: number;
  phase: Phase;
  /** Ticks until a ride or a missed bus is over. */
  wait: number;
  doorX: number;
  /** Where the bus pulls up again, on a stop where it does. */
  doorTo: number;
  doorFrom: number;
  /** 0 to FULL. */
  stress: number;
  rage: Rage | null;
  /** How often they have let it out: at this stop, and in the run. */
  ragedHere: number;
  raged: number;
  /** The most people one of those put down. */
  worst: number;
  /** Quick on their feet until this tick. */
  rush: number;
  nextId: number;
  people: Person[];
  puddles: Puddle[];
  me: { x: number; y: number; vx: number; vy: number; stun: number; shoveAt: number; faceX: number; faceY: number };
  /** How far through a closing door the player has pushed. */
  squeeze: number;
  lastOn: number;
  /** Points on this bus: they count when the player is on it. */
  points: number;
  /** Points that count. */
  banked: number;
  /** People put on the floor, the whole run. */
  floored: number;
  /** The longest chain of the run. */
  chain: number;
  /** Buses caught. */
  caught: number;
  fx: Fx[];
}

const root = Math.sqrt;
const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);

/** The stop the run is at. */
export const stopOf = (s: Pick<State, 'route' | 'bus'>): Stop => LINE[s.route[s.bus - 1] as number] as Stop;
const has = (s: State, quirk: Quirk): boolean => stopOf(s).quirks.includes(quirk);
const level = (s: State, id: string): number => s.kit?.[id] ?? 0;

// What each level does.
const speedOf = (s: State): number => 1 + 0.09 * level(s, 'arms');
const reachOf = (s: State): number => REACH + 12 * level(s, 'bag');
const aimOf = (s: State): number => 0.62 - 0.06 * level(s, 'bag');
const walkOf = (s: State): number => WALK + 0.26 * level(s, 'shoes');
const everyOf = (s: State): number => SHOVE_EVERY - level(s, 'arms');
/** A shove carries the player after it, and one with a heavy bag on carries them further. */
const lungeOf = (s: State): number => 7 + 0.6 * level(s, 'arms') + 0.9 * level(s, 'bag');
/** How long people stay down. */
const downOf = (s: State): number => DOWN + 7 * level(s, 'arms');
/** Having let it out, the player is quick on their feet for this long. */
const rushOf = (s: State): number => TPS + 12 * level(s, 'nerve');
const nerveOf = (s: State): number => 1 + 0.18 * level(s, 'nerve');

/** How open the doors are, 1 to 0. */
export function doorOpen(s: Pick<State, 't' | 'bus' | 'route'>): number {
  const at = stopOf(s);
  return clamp((shutsAt(at) - s.t) / (shutsAt(at) - closesAt(at)), 0, 1);
}
/** Taps still needed to squeeze through now. Zero while the doors are wide enough to walk in. */
export function tapsLeft(s: State): number {
  const open = doorOpen(s);
  return open >= NARROW ? 0 : Math.max(0, Math.ceil(((NARROW - open) / NARROW) * SQUEEZE) - s.squeeze);
}
/** Standing in the doorway: here is where tapping gets you on. */
export const atDoor = (s: State): boolean => s.me.y <= BODY + 24 && Math.abs(s.me.x - s.doorX) <= DOOR;

function say(s: State, t: Fx['t'], x: number, y: number, points = 0, link = 0): void {
  s.fx.push({ at: s.at, t, x, y, points, link });
  if (s.fx.length > 40) s.fx.shift();
}

/** The stress goes up, and the moment it is full is said once. */
function stress(s: State, by: number): void {
  if (s.stress >= FULL || s.ragedHere >= RAGES) return;
  s.stress = Math.min(FULL, s.stress + by * nerveOf(s));
  if (s.stress >= FULL) say(s, 'full', s.me.x, s.me.y);
}

const LEFT: Partial<Readonly<Record<Kind, number>>> = { mascot: 3 };
function somebody(s: State, kind: Kind, x: number, y: number): Person {
  s.nextId += 1;
  return { id: s.nextId, kind, look: roll(s, 1 << 20), x, y, vx: 0, vy: 0, pose: 'up', hold: 0, link: 0, counted: false, cross: false, left: LEFT[kind] ?? 1 };
}

function pullIn(s: State): void {
  const here = stopOf(s);
  s.t = 0;
  s.phase = 'board';
  s.points = 0;
  s.squeeze = 0;
  s.lastOn = 0;
  s.puddles = [];
  s.ragedHere = 0;
  s.rage = null;
  const far = has(s, 'far');
  const side = roll(s, 2);
  s.doorX = far ? (side ? WIDE - 130 : 130) : 180 + roll(s, WIDE - 359);
  s.doorFrom = s.doorX;
  // Pulling up again is always a walk: to the other half of the stop.
  s.doorTo = has(s, 'rolls') ? (s.doorX > WIDE / 2 ? 130 + roll(s, 101) : WIDE - 130 - roll(s, 101)) : s.doorX;
  s.me = { x: far ? (side ? BODY : WIDE - BODY) : WIDE / 2, y: START_Y, vx: 0, vy: 0, stun: 0, shoveAt: -SHOVE_EVERY, faceX: 0, faceY: -1 };
  const kinds: Kind[] = [];
  for (const kind of ['prof', 'crutches', 'coffee', 'athlete', 'mascot'] as const) for (let i = 0; i < (here.some[kind] ?? 0); i += 1) kinds.push(kind);
  while (kinds.length < here.crowd) kinds.push('student');
  // Places on a loose grid between the bus and the player, dealt out so nobody starts inside anybody.
  const cols = 5;
  const rows = Math.ceil((here.crowd + 4) / cols);
  const spots = Array.from({ length: cols * rows }, (_, i) => i);
  s.people = kinds.map((kind) => {
    const spot = spots.splice(roll(s, spots.length), 1)[0] as number;
    const col = spot % cols;
    const row = (spot - col) / cols;
    return somebody(s, kind, 88 + col * 131 + roll(s, 31) - 15, 120 + Math.trunc((row * 760) / rows) + roll(s, 31) - 15);
  });
  if (has(s, 'rain')) for (let i = 0; i < 3; i += 1) s.puddles.push({ x: 90 + roll(s, WIDE - 179), y: 260 + i * 210 + roll(s, 91) });
  say(s, 'bus', s.doorX, 0);
}

/** `kit`: what the player brought, for a run along the line. Without one it is a plain run. */
export function start(seed: number, kit?: Kit): State {
  const dice: Dice = { dice: seed };
  const route: number[] = [];
  // A plain run never stops at the same place twice, and never goes back.
  if (!kit) {
    for (const part of PLAIN) {
      const on = part.filter((n) => n > (route[route.length - 1] ?? -1));
      route.push(on[roll(dice, on.length)] as number);
    }
  } else for (let i = 0; i < LINE.length; i += 1) route.push(i);
  return along(dice, route, kit ?? null);
}

/** One bus at one stop, and that is the whole of it: the round the feed deals (docs/FEED.md §7.17). One of the stops up to the hill, chosen by the seed: past it a stop is for somebody with upgrades. */
export const ROUND_STOPS = 7;
export function startRound(seed: number): State {
  const dice: Dice = { dice: seed };
  return along(dice, [roll(dice, ROUND_STOPS)], null);
}

function along(dice: Dice, route: number[], kit: Kit | null): State {
  const s: State = {
    dice: dice.dice, kit, route, at: 0, t: 0, bus: 1, phase: 'board', wait: 0, doorX: 0, doorTo: 0, doorFrom: 0, stress: 0, rage: null, ragedHere: 0, raged: 0, worst: 0, rush: 0, nextId: 0, people: [], puddles: [],
    me: { x: 0, y: 0, vx: 0, vy: 0, stun: 0, shoveAt: 0, faceX: 0, faceY: -1 },
    squeeze: 0, lastOn: 0, points: 0, banked: 0, floored: 0, chain: 0, caught: 0, fx: [],
  };
  pullIn(s);
  return s;
}

/** Somebody leaves their feet. `link` 1 is a shove, 2 is whoever they hit, and so on. 0: a scooter did it, and so for whoever they hit. */
function knock(s: State, p: Person, vx: number, vy: number, link: number): void {
  p.pose = 'fly';
  p.vx = vx;
  p.vy = vy;
  p.link = link;
  p.hold = 0;
  let points = 0;
  if (!p.counted && link > 0) {
    p.counted = true;
    s.floored += 1;
    if (s.rage) s.rage.hit += 1;
    else stress(s, STRESS.floored);
    if (link > s.chain) s.chain = link;
    points = PTS[p.kind === 'student' ? 'down' : p.kind];
    if (link > 1 && points > 0) points += PTS.more + PTS.link * (link - 1);
    s.points += points;
  }
  say(s, 'fall', p.x, p.y, points, link);
  if (p.kind === 'prof' && link === 1 && !s.rage) {
    say(s, 'gasp', p.x, p.y);
    for (const q of s.people) {
      if (q.pose !== 'up' || q === p) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      if (dx * dx + dy * dy < FREEZE_NEAR * FREEZE_NEAR) q.hold = FREEZE;
    }
  }
}

function shove(s: State, dx: number, dy: number): void {
  const len = root(dx * dx + dy * dy);
  const ux = dx / len;
  const uy = dy / len;
  const speed = (10 + 0.25 * Math.min(len, 100)) * speedOf(s);
  const reach = reachOf(s);
  const aim = aimOf(s);
  const me = s.me;
  me.shoveAt = s.at;
  me.faceX = ux;
  me.faceY = uy;
  me.vx += ux * lungeOf(s);
  me.vy += uy * lungeOf(s);
  say(s, 'shove', me.x, me.y);
  const hit = s.people.filter((p) => {
    if (p.pose !== 'up' && p.pose !== 'ride') return false;
    const px = p.x - me.x;
    const py = p.y - me.y;
    const d = root(px * px + py * py);
    return d <= reach && px * ux + py * uy >= aim * d;
  });
  // One pair of hands: three people at once go less far than one.
  const shared = speed / root(Math.max(1, hit.length / (1.5 + 0.5 * level(s, 'arms') + 0.9 * level(s, 'bag'))));
  for (const p of hit) {
    const px = p.x - me.x;
    const py = p.y - me.y;
    const d = root(px * px + py * py) || 1;
    if (p.kind === 'athlete' && !p.cross) {
      // They turn round, and it is you who goes.
      p.cross = true;
      p.hold = 0;
      // A bag behind them takes some of it.
      const back = 26 - 4.5 * level(s, 'bag');
      me.vx = (-px / d) * back;
      me.vy = (-py / d) * back;
      me.stun = 12 - 2 * level(s, 'bag');
      say(s, 'back', p.x, p.y);
      stress(s, STRESS.back);
      continue;
    }
    if (p.left > 1) {
      // A lot of costume. It rocks, and it takes another one.
      p.left -= 1;
      p.x = clamp(p.x + ux * 24, BODY, WIDE - BODY);
      p.y = clamp(p.y + uy * 24, BODY, DEEP - BODY);
      say(s, 'bump', p.x, p.y);
      continue;
    }
    // Mostly where the hands went, and a little the way they were standing.
    const near = 1.15 - 0.4 * (d / reach);
    knock(s, p, (ux * 0.8 + (px / d) * 0.2) * shared * near, (uy * 0.8 + (py / d) * 0.2) * shared * near, 1);
  }
}

// ---- Letting it out ----

/** How many have to be in front of the player for it to be worth it, and how near. */
const AUDIENCE = 3;
const EARSHOT = 430;
/** Full, with somebody there to take it out on. Until there is, a shove is a shove and the stress stays. */
export function canLetOut(s: State): boolean {
  if (s.phase !== 'board' || s.stress < FULL) return false;
  const me = s.me;
  const ux = s.doorX - me.x;
  const uy = BODY - 120 - me.y;
  const u = root(ux * ux + uy * uy) || 1;
  let n = 0;
  for (const p of s.people) {
    if (p.pose !== 'up') continue;
    const px = p.x - me.x;
    const py = p.y - me.y;
    const d = root(px * px + py * py) || 1;
    if (d <= EARSHOT && (px * ux + py * uy) / u >= 0.5 * d) n += 1;
  }
  return n >= AUDIENCE;
}

function begin(s: State): void {
  const me = s.me;
  const dx = s.doorX - me.x;
  const dy = BODY - 120 - me.y;
  const d = root(dx * dx + dy * dy) || 1;
  const move = MOVES[s.raged % MOVES.length] as Move;
  s.phase = 'rage';
  s.stress = 0;
  s.raged += 1;
  s.ragedHere += 1;
  me.vx = 0;
  me.vy = 0;
  s.rage = { move, wait: RAGE_FOR, done: false, ux: dx / d, uy: dy / d, n: move === 'scream' ? -1 : 0, at: -SWING_EVERY, power: 0, hit: 0 };
  say(s, 'rage', me.x, me.y);
}

/** Everybody the player can see, out to `far`, goes. `side` leans them all one way. */
function blow(s: State, r: Rage, far: number, hard: number, side: number): void {
  const me = s.me;
  for (const p of s.people) {
    if (p.pose !== 'up' && p.pose !== 'ride') continue;
    const px = p.x - me.x;
    const py = p.y - me.y;
    const d = root(px * px + py * py) || 1;
    if (d > far || px * r.ux + py * r.uy < 0.25 * d) continue;
    const k = hard * (1.2 - 0.6 * (d / far));
    // (-uy, ux) is the player's right hand.
    knock(s, p, (px / d) * k - r.uy * side * k, (py / d) * k + r.ux * side * k, 1);
  }
}

function finish(r: Rage): void {
  r.done = true;
  r.wait = RAGE_AFTER;
}

/** How full a breath held this long is, 0 to 100. Held too long, most of it is gone. */
export const breath = (held: number): number => (held <= 0 ? 0 : held > BREATH_OUT ? 35 : Math.min(100, Math.round((held / BREATH) * 100)));

function scream(s: State, r: Rage): void {
  r.power = Math.max(20, breath(r.n));
  say(s, 'blast', s.me.x, s.me.y, 0, r.power);
  blow(s, r, 200 + 2.2 * r.power + 45 * level(s, 'nerve'), 16 + 0.24 * r.power, 0);
  finish(r);
}

function letOut(s: State, r: Rage, nums: readonly number[]): boolean {
  if (r.done) return false;
  if (r.move === 'scream') {
    if (nums.length !== 1) return false;
    if (nums[0] === 1 && r.n < 0) {
      r.n = 0;
      return true;
    }
    if (nums[0] !== 2 || r.n < 0) return false;
    scream(s, r);
    return true;
  }
  if (r.move === 'swing') {
    const dx = nums[0];
    if (nums.length !== 2 || dx === undefined || Math.abs(dx) < SWIPE_MIN || s.at - r.at < SWING_EVERY) return false;
    r.at = s.at;
    r.n += 1;
    r.power = Math.min(100, Math.abs(dx));
    say(s, 'swing', s.me.x, s.me.y, 0, dx > 0 ? 1 : -1);
    blow(s, r, 130 + 70 * r.n + 22 * level(s, 'nerve'), 15 + 0.14 * r.power, dx > 0 ? 0.9 : -0.9);
    if (r.n >= SWINGS) finish(r);
    return true;
  }
  if (nums.length !== 0) return false;
  r.n = Math.min(17, r.n + 4.2);
  r.power = Math.min(100, r.power + 9);
  say(s, 'step', s.me.x, s.me.y);
  return true;
}

/** One tick of it. Whoever is on their feet has stopped to stare; whoever is flying flies. */
function raging(s: State, r: Rage): void {
  const me = s.me;
  if (!r.done && r.move === 'scream' && r.n >= 0) r.n += 1;
  if (!r.done && r.move === 'charge' && r.n > 0) {
    me.x = clamp(me.x + r.ux * r.n, BODY, WIDE - BODY);
    me.y = clamp(me.y + r.uy * r.n, BODY, DEEP - BODY);
    for (const p of s.people) {
      if (p.pose !== 'up' && p.pose !== 'ride') continue;
      const px = p.x - me.x;
      const py = p.y - me.y;
      const d = root(px * px + py * py) || 1;
      if (d < 2 * BODY + 24) knock(s, p, (px / d) * 15 + r.ux * (8 + r.n), (py / d) * 15 + r.uy * (8 + r.n), 1);
    }
    r.n *= 0.93;
    if (me.y <= BODY + 30) finish(r);
  }
  r.wait -= 1;
  if (r.wait > 0) return;
  if (!r.done) {
    // Out of time: what there was of it comes out.
    if (r.move === 'scream') scream(s, r);
    else finish(r);
    return;
  }
  if (r.hit > s.worst) s.worst = r.hit;
  s.rage = null;
  s.phase = 'board';
  me.shoveAt = s.at;
  s.rush = s.at + rushOf(s);
}

/**
 * What the player did: [dx, dy] is a swipe, [] a tap, [1] a thumb put down and [2] one lifted. A swipe
 * with the stress full lets it out, in place of a shove.
 */
export function touch(s: State, nums: readonly number[]): boolean {
  if (s.rage) return letOut(s, s.rage, nums);
  if (s.phase !== 'board' || s.me.stun > 0 || nums.length === 1) return false;
  const [dx, dy] = nums;
  if (dx === undefined || dy === undefined) {
    if (!atDoor(s) || tapsLeft(s) === 0) return false;
    s.squeeze += 1;
    say(s, 'squeeze', s.me.x, s.me.y);
    return true;
  }
  if (s.at - s.me.shoveAt < everyOf(s)) return false;
  if (canLetOut(s)) begin(s);
  else shove(s, dx, dy);
  return true;
}

/** How long a swipe has to be to count as one, in hundredths of the longest. */
export const SWIPE_MIN = 15;
export function isTouch(nums: readonly number[]): boolean {
  if (nums.length === 0) return true;
  const [dx, dy] = nums as [number, number];
  if (nums.length === 1) return dx === 1 || dx === 2;
  return nums.length === 2 && Math.abs(dx) <= 100 && Math.abs(dy) <= 100 && dx * dx + dy * dy >= SWIPE_MIN * SWIPE_MIN;
}

// ---- Everybody else ----

function crowd(s: State): void {
  const open = doorOpen(s);
  const half = DOOR * open;
  const friction = has(s, 'rain') ? WET : FRICTION;
  for (const p of s.people) {
    if (p.pose === 'on') continue;
    if (p.pose === 'ride') {
      if (s.rage) continue;
      if (p.hold > 0) {
        p.hold -= 1;
        continue;
      }
      p.x += p.vx;
      if (p.x < -2 * BODY || p.x > WIDE + 2 * BODY) p.pose = 'on';
      continue;
    }
    if (p.pose === 'down') {
      p.hold -= 1;
      if (p.hold <= 0) p.pose = 'up';
      continue;
    }
    if (p.pose === 'fly') {
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= friction;
      p.vy *= friction;
      let hit = false;
      if (p.x < BODY || p.x > WIDE - BODY) {
        p.x = clamp(p.x, BODY, WIDE - BODY);
        p.vx *= -0.6;
        hit = true;
      }
      if (p.y < BODY || p.y > DEEP - BODY) {
        p.y = clamp(p.y, BODY, DEEP - BODY);
        p.vy *= -0.6;
        hit = true;
      }
      if (hit) say(s, 'bonk', p.x, p.y);
      if (p.vx * p.vx + p.vy * p.vy < LAND * LAND) {
        p.pose = 'down';
        p.hold = downOf(s);
        if (p.kind === 'coffee' && s.puddles.length < 6) s.puddles.push({ x: p.x, y: p.y });
      }
      continue;
    }
    if (s.rage) continue;
    if (p.hold > 0) {
      p.hold -= 1;
      continue;
    }
    // On their feet: a slow shuffle toward the doors.
    const dx = s.doorX - p.x;
    const dy = -p.y;
    const d = root(dx * dx + dy * dy) || 1;
    p.x += (dx / d) * SHUFFLE;
    p.y += (dy / d) * SHUFFLE;
    if (p.y < BODY + 12 && Math.abs(dx) < half && s.t - s.lastOn >= BOARD_EVERY && open > NARROW) {
      p.pose = 'on';
      s.lastOn = s.t;
    }
  }
}

function collide(s: State): void {
  const all = s.people;
  for (let i = 0; i < all.length; i += 1) {
    const a = all[i] as Person;
    if (a.pose === 'on' || a.pose === 'down' || (a.pose === 'ride' && a.hold > 0)) continue;
    for (let j = i + 1; j < all.length; j += 1) {
      const b = all[j] as Person;
      if (b.pose === 'on' || b.pose === 'down' || (b.pose === 'ride' && b.hold > 0)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 4 * BODY * BODY) continue;
      const d = root(d2) || 1;
      const nx = dx / d;
      const ny = dy / d;
      const over = 2 * BODY - d;
      if (a.pose === 'up' && b.pose === 'up') {
        a.x -= nx * over * 0.5;
        a.y -= ny * over * 0.5;
        b.x += nx * over * 0.5;
        b.y += ny * over * 0.5;
        continue;
      }
      if (a.pose === 'fly' && b.pose === 'fly') continue;
      if (a.pose === 'ride' || b.pose === 'ride') {
        // A scooter stops for nobody, and nobody thanks the player for it. Somebody thrown at one does stop it.
        const [r, o, side] = a.pose === 'ride' ? [a, b, dy] : [b, a, -dy];
        if (o.pose === 'up') knock(s, o, r.vx * 0.7, side >= 0 ? 9 : -9, 0);
        else if (o.pose === 'fly') knock(s, r, o.vx, o.vy, o.link && o.link + 1);
        continue;
      }
      const [f, u, sx, sy] = a.pose === 'fly' ? [a, b, nx, ny] : [b, a, -nx, -ny];
      const speed = root(f.vx * f.vx + f.vy * f.vy);
      if (speed < KNOCK) continue;
      if (u.left > 1) continue;
      knock(s, u, (sx * 0.55 + (f.vx / speed) * 0.45) * speed * 0.86, (sy * 0.55 + (f.vy / speed) * 0.45) * speed * 0.86, f.link && f.link + 1);
      f.vx *= 0.6;
      f.vy *= 0.6;
    }
  }
  for (const p of all) {
    if (p.pose !== 'up') continue;
    p.x = clamp(p.x, BODY, WIDE - BODY);
    p.y = clamp(p.y, BODY, DEEP - BODY);
    for (const w of s.puddles) {
      const dx = p.x - w.x;
      const dy = p.y - w.y;
      if (dx * dx + dy * dy < BODY * BODY && p.hold === 0 && !p.counted && p.left === 1 && !has(s, 'rain')) knock(s, p, dx >= 0 ? 9 : -9, 3, 2);
    }
  }
}

function walk(s: State): void {
  const me = s.me;
  me.x += me.vx;
  me.y += me.vy;
  me.vx *= 0.8;
  me.vy *= 0.8;
  if (me.stun > 0) me.stun -= 1;
  else {
    const dx = s.doorX - me.x;
    const dy = BODY - me.y;
    const d = root(dx * dx + dy * dy);
    const quick = walkOf(s) * (s.at < s.rush ? 1.5 : 1);
    let pace = quick;
    for (const p of s.people) {
      if (p.pose !== 'down') continue;
      const px = p.x - me.x;
      const py = p.y - me.y;
      if (px * px + py * py < BODY * BODY) pace = quick * 0.5;
    }
    if (d > 1) {
      const go = Math.min(pace, d);
      me.x += (dx / d) * go;
      me.y += (dy / d) * go;
    }
    for (let i = 0; i < s.puddles.length; i += 1) {
      const w = s.puddles[i] as Puddle;
      if ((w.x - me.x) * (w.x - me.x) + (w.y - me.y) * (w.y - me.y) < BODY * BODY * 0.6) {
        // Once: you take the coffee with you.
        s.puddles.splice(i, 1);
        me.stun = SLIP - 2 * level(s, 'shoes');
        say(s, 'slip', me.x, me.y);
        stress(s, STRESS.slip);
        break;
      }
    }
  }
  // Nobody makes way. The player goes round, or through, and it gets to them.
  let stuck = false;
  for (const p of s.people) {
    if (p.pose !== 'up' && (p.pose !== 'ride' || p.hold > 0)) continue;
    const dx = me.x - p.x;
    const dy = me.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= 4 * BODY * BODY) continue;
    const d = root(d2) || 1;
    if (p.pose === 'ride') {
      if (me.stun > 0) continue;
      me.vx = p.vx * 0.9;
      me.vy = dy >= 0 ? 10 : -10;
      me.stun = SLIP;
      say(s, 'hit', me.x, me.y);
      stress(s, STRESS.hit);
      continue;
    }
    stuck = true;
    const over = 2 * BODY - d;
    // With a big enough bag, some of them do give way.
    const give = 0.09 * level(s, 'bag');
    me.x += (dx / d) * over * (1 - give);
    me.y += (dy / d) * over * (1 - give);
    p.x = clamp(p.x - (dx / d) * over * give, BODY, WIDE - BODY);
    p.y = clamp(p.y - (dy / d) * over * give, BODY, DEEP - BODY);
  }
  me.x = clamp(me.x, BODY, WIDE - BODY);
  me.y = clamp(me.y, BODY, DEEP - BODY);
  if (stuck && me.stun === 0) stress(s, STRESS.stuck);
}

/** What the stop itself does: the bus that pulls up again, and the scooters. */
function quirks(s: State): void {
  const from = Math.round(closesAt(stopOf(s)) * ROLLS_AT);
  if (s.doorTo !== s.doorFrom && s.t >= from && s.t <= from + ROLLS_FOR) {
    if (s.t === from) say(s, 'honk', s.doorFrom, 0);
    s.doorX = s.doorFrom + (s.doorTo - s.doorFrom) * clamp((s.t - from) / ROLLS_FOR, 0, 1);
  }
  if (has(s, 'riders') && s.t % RIDER_EVERY === TPS) {
    const left = roll(s, 2) === 0;
    const p = somebody(s, 'rider', left ? -BODY : WIDE + BODY, 240 + roll(s, 561));
    p.pose = 'ride';
    p.vx = left ? RIDER_SPEED : -RIDER_SPEED;
    p.hold = RIDER_SEEN;
    s.people.push(p);
  }
}

export function step(s: State): void {
  s.at += 1;
  if (s.phase === 'over') return;
  if (s.rage) {
    // The bus waits: this is the player's moment.
    raging(s, s.rage);
    if (s.rage) {
      crowd(s);
      collide(s);
    }
    return;
  }
  s.t += 1;
  if (s.phase !== 'board') {
    s.wait -= 1;
    if (s.wait > 0) return;
    if (s.phase === 'missed' || s.bus >= s.route.length) {
      s.phase = 'over';
      return;
    }
    s.bus += 1;
    pullIn(s);
    return;
  }
  quirks(s);
  crowd(s);
  collide(s);
  walk(s);
  if (atDoor(s) && doorOpen(s) > 0 && s.me.stun === 0 && tapsLeft(s) === 0) {
    const early = Math.floor((shutsAt(stopOf(s)) - s.t) / TPS);
    // A bus somebody on crutches was shoved off can cost points, but never ones already earned.
    s.points = Math.max(0, s.points + early * PTS.second);
    s.banked += s.points;
    s.caught += 1;
    s.phase = 'ride';
    s.wait = RIDE;
    say(s, 'on', s.me.x, s.me.y, s.points);
  } else if (s.t >= shutsAt(stopOf(s))) {
    s.phase = 'missed';
    s.wait = MISSED;
    say(s, 'missed', s.me.x, s.me.y);
  }
}

const LONGEST = LINE.reduce((n, at) => n + shutsAt(at) + RIDE + MISSED + RAGES * (RAGE_FOR + RAGE_AFTER + 2), 1);

/** What a run brought in: everybody who went down counts, on the bus that left without the player too. */
export const earned = (s: State): number => (s.floored === 0 && s.caught === 0 ? 0 : Math.max(0, Math.floor((s.banked + Math.max(0, s.caught < s.route.length ? s.points : 0)) / 20)) + 8 * s.caught + 5);

export const RULES: RunRules<State> = {
  id: 'bus',
  version: 2,
  maxTicks: LONGEST,
  // A shove every time one is allowed for the whole run, and twenty taps a second at every door and in every charge.
  maxTouches: Math.ceil(LONGEST / (SHOVE_EVERY - 5)) + LINE.length * 260,
  start: (seed, terms) => start(seed, terms?.kit), isTouch, touch, step,
  over: (s) => s.phase === 'over',
  score: (s) => s.banked,
  shop: { items: SHOP, earned, reach: (s) => s.caught },
};

/**
 * What a passable player would do now, for the lobby's picture and for the tests: shove toward the
 * doors when somebody is in the way, and tap when squeezed. `every`: ticks between two thoughts.
 */
export function bot(s: State, every = 14): readonly number[] | null {
  const r = s.rage;
  if (r) {
    if (r.done || every > RAGE_FOR) return null;
    if (r.move === 'scream') return r.n < 0 ? (r.wait <= RAGE_FOR - 8 ? [1] : null) : r.n >= BREATH ? [2] : null;
    if (r.move === 'swing') return s.at - r.at >= Math.max(SWING_EVERY, every) ? [r.n % 2 ? -90 : 90, 0] : null;
    return s.at % 4 === 0 ? [] : null;
  }
  if (s.phase !== 'board' || s.at % every !== 0) return null;
  if (atDoor(s)) return tapsLeft(s) > 0 ? [] : null;
  const dx = s.doorX - s.me.x;
  const dy = BODY - s.me.y;
  const d = root(dx * dx + dy * dy) || 1;
  const blocked = s.people.some((p) => (p.pose === 'up' || p.pose === 'ride') && (p.x - s.me.x) * (p.x - s.me.x) + (p.y - s.me.y) * (p.y - s.me.y) < REACH * REACH && (p.x - s.me.x) * dx + (p.y - s.me.y) * dy > 0);
  return blocked ? [Math.round((dx / d) * 90), Math.round((dy / d) * 90)] : null;
}

/** A whole run by that player, as the log it would send. */
export function botRun(seed: number, every = 14, kit?: Kit): { readonly log: Log; readonly state: State } {
  const s = start(seed, kit);
  const log: Touch[] = [];
  for (let tick = 0; s.phase !== 'over' && tick < LONGEST; tick += 1) {
    const did = bot(s, every);
    if (did) {
      log.push([tick, ...did]);
      touch(s, did);
    }
    step(s);
  }
  return { log, state: s };
}
