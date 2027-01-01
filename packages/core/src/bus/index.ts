// @quad/core — Last Bus (docs/LAST_BUS.md): shove your way through the crowd and onto the bus before
// the doors shut. Pure rules, one tick at a time, played the same by the phone and the server
// (docs/RUNS.md). Every number that decides a round is in this file.
//
// The stop is 800 wide and 1250 deep. The bus stands along y = 0 with its doors open toward the
// crowd; the player starts at the bottom. Nobody here is a real player, and everybody gets up again.
import { roll, TPS, type Dice, type Log, type RunRules, type Touch } from '../runs/index.js';

export const WIDE = 800;
export const DEEP = 1250;
/** How much room one person takes, from the middle out. */
export const BODY = 50;
const START_Y = DEEP - BODY - 30;

/** A run is at most this many buses. */
export const BUSES = 5;
/** People waiting for the first bus, and how many more for each one after. */
export const CROWD = 34;
export const CROWD_MORE = 6;
/** When the doors start to close and when they are shut, in ticks from the bus pulling in, and how much sooner for each later bus. */
export const CLOSE_AT = 20 * TPS;
export const SHUT_AT = 25 * TPS;
export const SOONER = 3 * TPS;
/** Between one bus and the next. */
export const RIDE = 1.5 * TPS;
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

const WALK = 4.5;
const SHUFFLE = 2.6;
/** Ticks between two shoves. */
export const SHOVE_EVERY = 12;
const REACH = 150;
const FRICTION = 0.9;
/** Slower than this a flying body goes down, and faster than this it takes others with it. */
const LAND = 7;
const KNOCK = 11;
/** Time on the floor, rubbing their heads. */
const DOWN = 2 * TPS;
const FREEZE = 1 * TPS;
const FREEZE_NEAR = 260;
const SLIP = 20;

/** What each thing is worth. */
export const PTS = { down: 10, more: 10, link: 5, prof: 50, coffee: 15, athlete: 30, crutches: -100, second: 5 } as const;

export type Kind = 'student' | 'prof' | 'coffee' | 'crutches' | 'athlete';
/** up: on their feet. fly: shoved. down: on the floor. on: got on the bus. */
export type Pose = 'up' | 'fly' | 'down' | 'on';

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
  /** How many people stand between this fall and the player's hands: 1 was shoved. */
  link: number;
  /** Already counted once: nobody is worth points twice on one bus. */
  counted: boolean;
  /** An athlete who has been shoved once. */
  cross: boolean;
}

export interface Puddle {
  readonly x: number;
  readonly y: number;
}

/** Something to show and hear. The last few are kept so a page can draw them; they decide nothing. */
export interface Fx {
  readonly at: number;
  readonly t: 'shove' | 'fall' | 'bonk' | 'back' | 'slip' | 'gasp' | 'squeeze' | 'on' | 'missed' | 'bus';
  readonly x: number;
  readonly y: number;
  readonly points: number;
  readonly link: number;
}

export type Phase = 'board' | 'ride' | 'missed' | 'over';

export interface State extends Dice {
  /** Ticks since the run began. */
  at: number;
  /** Ticks since this bus pulled in. */
  t: number;
  /** 1 to BUSES. */
  bus: number;
  phase: Phase;
  /** Ticks until a ride or a missed bus is over. */
  wait: number;
  doorX: number;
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

export const closesAt = (bus: number): number => CLOSE_AT - (bus - 1) * SOONER;
export const shutsAt = (bus: number): number => SHUT_AT - (bus - 1) * SOONER;
/** How open the doors are, 1 to 0. */
export function doorOpen(s: Pick<State, 't' | 'bus'>): number {
  return clamp((shutsAt(s.bus) - s.t) / (shutsAt(s.bus) - closesAt(s.bus)), 0, 1);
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

function kindOf(s: State, i: number): Kind {
  // One professor and one pair of crutches a bus, two or three coffees, and athletes from the second bus on.
  if (i === 0) return 'prof';
  if (i === 1) return 'crutches';
  if (i <= 4) return 'coffee';
  return i < 4 + s.bus ? 'athlete' : 'student';
}

function pullIn(s: State): void {
  s.t = 0;
  s.phase = 'board';
  s.points = 0;
  s.squeeze = 0;
  s.lastOn = 0;
  s.puddles = [];
  s.doorX = 210 + roll(s, 381);
  s.me = { x: WIDE / 2, y: START_Y, vx: 0, vy: 0, stun: 0, shoveAt: -SHOVE_EVERY, faceX: 0, faceY: -1 };
  const n = CROWD + (s.bus - 1) * CROWD_MORE;
  // Places on a loose grid between the bus and the player, dealt out so nobody starts inside anybody.
  const spots: number[] = [];
  const cols = 6;
  const rows = Math.ceil((n + 6) / cols);
  for (let i = 0; i < cols * rows; i += 1) spots.push(i);
  s.people = [];
  for (let i = 0; i < n; i += 1) {
    const spot = spots.splice(roll(s, spots.length), 1)[0] as number;
    const col = spot % cols;
    const row = (spot - col) / cols;
    s.people.push({
      id: i, kind: kindOf(s, i), look: roll(s, 1 << 20),
      x: 90 + col * 124 + roll(s, 31) - 15, y: 110 + Math.trunc((row * 940) / rows) + roll(s, 31) - 15,
      vx: 0, vy: 0, pose: 'up', hold: 0, link: 0, counted: false, cross: false,
    });
  }
  say(s, 'bus', s.doorX, 0);
}

export function start(seed: number): State {
  const s: State = {
    dice: seed, at: 0, t: 0, bus: 1, phase: 'board', wait: 0, doorX: 0, people: [], puddles: [],
    me: { x: 0, y: 0, vx: 0, vy: 0, stun: 0, shoveAt: 0, faceX: 0, faceY: -1 },
    squeeze: 0, lastOn: 0, points: 0, banked: 0, floored: 0, chain: 0, caught: 0, fx: [],
  };
  pullIn(s);
  return s;
}

/** Somebody leaves their feet. `link` 1 is a shove, 2 is whoever they hit, and so on. */
function knock(s: State, p: Person, vx: number, vy: number, link: number): void {
  p.pose = 'fly';
  p.vx = vx;
  p.vy = vy;
  p.link = link;
  p.hold = 0;
  let points = 0;
  if (!p.counted) {
    p.counted = true;
    s.floored += 1;
    if (link > s.chain) s.chain = link;
    points = p.kind === 'crutches' ? PTS.crutches : p.kind === 'prof' ? PTS.prof : p.kind === 'coffee' ? PTS.coffee : p.kind === 'athlete' ? PTS.athlete : PTS.down;
    if (link > 1 && points > 0) points += PTS.more + PTS.link * (link - 1);
    s.points += points;
  }
  say(s, 'fall', p.x, p.y, points, link);
  if (p.kind === 'prof' && link === 1) {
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
  const speed = 12 + 0.32 * Math.min(len, 100);
  const me = s.me;
  me.shoveAt = s.at;
  me.faceX = ux;
  me.faceY = uy;
  me.vx += ux * 7;
  me.vy += uy * 7;
  say(s, 'shove', me.x, me.y);
  const hit = s.people.filter((p) => {
    if (p.pose !== 'up') return false;
    const px = p.x - me.x;
    const py = p.y - me.y;
    const d = root(px * px + py * py);
    return d <= REACH && px * ux + py * uy >= 0.55 * d;
  });
  // One pair of hands: three people at once go less far than one.
  const shared = speed / root(Math.max(1, hit.length / 1.5));
  for (const p of hit) {
    const px = p.x - me.x;
    const py = p.y - me.y;
    const d = root(px * px + py * py) || 1;
    if (p.kind === 'athlete' && !p.cross) {
      // They turn round, and it is you who goes.
      p.cross = true;
      p.hold = 0;
      me.vx = (-px / d) * 26;
      me.vy = (-py / d) * 26;
      me.stun = 12;
      say(s, 'back', p.x, p.y);
      continue;
    }
    // Mostly where the hands went, and a little the way they were standing.
    const near = 1.15 - 0.4 * (d / REACH);
    knock(s, p, (ux * 0.8 + (px / d) * 0.2) * shared * near, (uy * 0.8 + (py / d) * 0.2) * shared * near, 1);
  }
}

export function touch(s: State, nums: readonly number[]): boolean {
  if (s.phase !== 'board' || s.me.stun > 0) return false;
  const [dx, dy] = nums;
  if (dx === undefined || dy === undefined) {
    if (!atDoor(s) || tapsLeft(s) === 0) return false;
    s.squeeze += 1;
    say(s, 'squeeze', s.me.x, s.me.y);
    return true;
  }
  if (s.at - s.me.shoveAt < SHOVE_EVERY) return false;
  shove(s, dx, dy);
  return true;
}

/** How long a swipe has to be to count as one, in hundredths of the longest. */
export const SWIPE_MIN = 15;
export function isTouch(nums: readonly number[]): boolean {
  if (nums.length === 0) return true;
  const [dx, dy] = nums as [number, number];
  return nums.length === 2 && Math.abs(dx) <= 100 && Math.abs(dy) <= 100 && dx * dx + dy * dy >= SWIPE_MIN * SWIPE_MIN;
}

function crowd(s: State): void {
  const open = doorOpen(s);
  const half = DOOR * open;
  for (const p of s.people) {
    if (p.pose === 'on') continue;
    if (p.pose === 'down') {
      p.hold -= 1;
      if (p.hold <= 0) p.pose = 'up';
      continue;
    }
    if (p.pose === 'fly') {
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= FRICTION;
      p.vy *= FRICTION;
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
        p.hold = DOWN;
        if (p.kind === 'coffee' && s.puddles.length < 6) s.puddles.push({ x: p.x, y: p.y });
      }
      continue;
    }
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
    if (a.pose === 'on' || a.pose === 'down') continue;
    for (let j = i + 1; j < all.length; j += 1) {
      const b = all[j] as Person;
      if (b.pose === 'on' || b.pose === 'down') continue;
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
      const [f, u, sx, sy] = a.pose === 'fly' ? [a, b, nx, ny] : [b, a, -nx, -ny];
      const speed = root(f.vx * f.vx + f.vy * f.vy);
      if (speed < KNOCK) continue;
      knock(s, u, (sx * 0.55 + (f.vx / speed) * 0.45) * speed * 0.86, (sy * 0.55 + (f.vy / speed) * 0.45) * speed * 0.86, f.link + 1);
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
      if (dx * dx + dy * dy < BODY * BODY && p.hold === 0 && !p.counted) knock(s, p, dx >= 0 ? 9 : -9, 3, 2);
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
    let pace = WALK;
    for (const p of s.people) {
      if (p.pose !== 'down') continue;
      const px = p.x - me.x;
      const py = p.y - me.y;
      if (px * px + py * py < BODY * BODY) pace = WALK * 0.5;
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
        me.stun = SLIP;
        say(s, 'slip', me.x, me.y);
        break;
      }
    }
  }
  // Nobody makes way. The player goes round, or through.
  for (const p of s.people) {
    if (p.pose !== 'up') continue;
    const dx = me.x - p.x;
    const dy = me.y - p.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= 4 * BODY * BODY) continue;
    const d = root(d2) || 1;
    me.x += (dx / d) * (2 * BODY - d);
    me.y += (dy / d) * (2 * BODY - d);
  }
  me.x = clamp(me.x, BODY, WIDE - BODY);
  me.y = clamp(me.y, BODY, DEEP - BODY);
}

export function step(s: State): void {
  s.at += 1;
  if (s.phase === 'over') return;
  s.t += 1;
  if (s.phase !== 'board') {
    s.wait -= 1;
    if (s.wait > 0) return;
    if (s.phase === 'missed' || s.bus >= BUSES) {
      s.phase = 'over';
      return;
    }
    s.bus += 1;
    pullIn(s);
    return;
  }
  crowd(s);
  collide(s);
  walk(s);
  if (atDoor(s) && doorOpen(s) > 0 && s.me.stun === 0 && tapsLeft(s) === 0) {
    const early = Math.floor((shutsAt(s.bus) - s.t) / TPS);
    // A bus somebody on crutches was shoved off can cost points, but never ones already earned.
    s.points = Math.max(0, s.points + early * PTS.second);
    s.banked += s.points;
    s.caught += 1;
    s.phase = 'ride';
    s.wait = RIDE;
    say(s, 'on', s.me.x, s.me.y, s.points);
  } else if (s.t >= shutsAt(s.bus)) {
    s.phase = 'missed';
    s.wait = MISSED;
    say(s, 'missed', s.me.x, s.me.y);
  }
}

const LONGEST = ((): number => {
  let n = 0;
  for (let b = 1; b <= BUSES; b += 1) n += shutsAt(b) + RIDE + MISSED;
  return n + 1;
})();

export const RULES: RunRules<State> = {
  id: 'bus',
  version: 1,
  maxTicks: LONGEST,
  // A shove every SHOVE_EVERY ticks for the whole run, and twenty taps a second at every door.
  maxTouches: Math.ceil(LONGEST / SHOVE_EVERY) + BUSES * 100,
  start, isTouch, touch, step,
  over: (s) => s.phase === 'over',
  score: (s) => s.banked,
};

/**
 * What a passable player would do now, for the lobby's picture and for the tests: shove toward the
 * doors when somebody is in the way, and tap when squeezed. `every`: ticks between two thoughts.
 */
export function bot(s: State, every = 14): readonly number[] | null {
  if (s.phase !== 'board' || s.at % every !== 0) return null;
  if (atDoor(s)) return tapsLeft(s) > 0 ? [] : null;
  const dx = s.doorX - s.me.x;
  const dy = BODY - s.me.y;
  const d = root(dx * dx + dy * dy) || 1;
  const blocked = s.people.some((p) => p.pose === 'up' && (p.x - s.me.x) * (p.x - s.me.x) + (p.y - s.me.y) * (p.y - s.me.y) < REACH * REACH && (p.x - s.me.x) * dx + (p.y - s.me.y) * dy > 0);
  return blocked ? [Math.round((dx / d) * 90), Math.round((dy / d) * 90)] : null;
}

/** A whole run by that player, as the log it would send. */
export function botRun(seed: number, every = 14): { readonly log: Log; readonly state: State } {
  const s = start(seed);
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
