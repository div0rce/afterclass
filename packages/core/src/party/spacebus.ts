// @quad/core — Space Bus (docs/SPACEBUS.md): the campus buses have gone to space, and every phone in the
// room is one window of the same sky. A bus that flies off one phone flies onto the next, and so does
// whoever is chasing it.
//
// Pure. The sky moves in fixed steps and in whole numbers, so the server and every page work out the same
// flight from the same start. Nothing here is a secret, so a page is sent the whole sky and runs `advance`
// itself between two pictures; the server's picture is the truth and replaces the page's guess. Every number
// a player can feel is in the first block.
import type { PartyGame, Result } from './index.js';

export const MIN_PILOTS = 2;
export const MAX_PILOTS = 8;
export const READY_MS = 4_000;
export const FLY_MS = 90_000;
/** One step of the sky. */
export const STEP_MS = 50;
/** One phone's window of the sky. */
export const WIDE = 1_000;
export const TALL = 1_500;
/** Headings: 0 flies right, 8 down, 16 left, 24 up. */
export const HEADINGS = 32;
/** How far a bus turns, and how far it and a shot fly, in one step. */
export const TURN = 2;
export const BUS_STEP = 30;
export const SHOT_STEP = 70;
export const SHOT_MS = 800;
export const RELOAD_MS = 450;
/** A Computer's bus shoots this much slower, so a person beats it. */
export const COMPUTER_RELOAD_MS = 1_000;
/** How near a shot has to come, and a bus to a box. */
export const BUS_SIZE = 80;
export const BOX_SIZE = 130;
/** A shot bends to an enemy this few headings off the nose, and this near. */
export const AIM = 5;
export const AIM_FAR = 1_150;
export const HITS = 3;
export const WAIT_MS = 5_000;
/** Just back: nobody can hit you, or tow you. */
export const SAFE_MS = 1_500;
export const BOX_FIRST_MS = 6_000;
export const BOX_EVERY_MS = 8_000;
export const BOXES = 2;
export const BOX_STEP = 9;
/** What is in the boxes: hits a shield takes, how long three shots at a time last, how long a tow can pull. */
export const SHIELD = 2;
export const TRIPLE_MS = 6_000;
export const TRIPLE_SPREAD = 2;
export const TOW_MS = 2_500;
export const TOW_STEP = 90;
/** The server takes a picture of the sky at least this often, steering or not. */
export const PICTURE_MS = 1_000;

export type Prize = 'shield' | 'triple' | 'tow';
export const PRIZES: readonly Prize[] = ['shield', 'triple', 'tow'];
export type Team = 0 | 1;

interface At {
  x: number;
  y: number;
}
export interface Bus extends At {
  readonly team: Team;
  /** Where it starts and comes back: the middle of its pilot's own phone. */
  readonly home: Readonly<At>;
  /** Nobody steers it: the odd seat of a smaller team, or a player who left. Pages say Computer. */
  cpu: boolean;
  /** Which way it points, and which way its pilot wants it to. */
  h: number;
  want: number;
  go: boolean;
  hits: number;
  /** Out until then; 0 when it is flying. */
  out: number;
  safe: number;
  shield: number;
  triple: number;
  reload: number;
  tow: { readonly x: number; readonly y: number; readonly until: number } | null;
  knockouts: number;
}
export interface Shot extends At {
  readonly id: number;
  readonly h: number;
  /** The bus that fired it. */
  readonly by: number;
  readonly until: number;
}
export interface Box extends At {
  readonly id: number;
  readonly kind: Prize;
  readonly dx: number;
}
export interface Sky {
  phase: 'ready' | 'fly' | 'over';
  /** How far the sky has been worked out. */
  at: number;
  ends: number;
  /** Phones in the sky. They keep their places for the whole game, like the phones on the table do. */
  readonly windows: number;
  buses: Bus[];
  shots: Shot[];
  boxes: Box[];
  nextId: number;
  nextBoxAt: number;
  points: [number, number];
  /** The newest knockout, for the page to show once. */
  last: { readonly n: number; readonly by: number; readonly of: number } | null;
}
export interface SpacebusState {
  readonly seed: string;
  readonly rolls: number;
  readonly sky: Sky;
  /** Who flies each bus; null for a Computer. */
  readonly pilots: readonly (string | null)[];
}

// ---- The sky's shape -----------------------------------------------------------------------------------

/** One heading as whole numbers, out of 1024. */
const AIMS: readonly At[] = Array.from({ length: HEADINGS }, (_, h) => ({ x: Math.round(Math.cos((h * 2 * Math.PI) / HEADINGS) * 1024), y: Math.round(Math.sin((h * 2 * Math.PI) / HEADINGS) * 1024) }));
const ahead = (h: number, far: number): At => ({ x: Math.round(((AIMS[h] as At).x * far) / 1024), y: Math.round(((AIMS[h] as At).y * far) / 1024) });
const turned = (h: number, by: number): number => (((h + by) % HEADINGS) + HEADINGS) % HEADINGS;
/** How far, and which way round, from one heading to another: -16 to 15. */
const between = (from: number, to: number): number => turned(to - from, HEADINGS / 2) - HEADINGS / 2;
/** The heading that points most nearly along (x, y). */
export function headingOf(x: number, y: number): number {
  let best = 0;
  let most = -Infinity;
  AIMS.forEach((a, h) => {
    const along = a.x * x + a.y * y;
    if (along > most) {
      most = along;
      best = h;
    }
  });
  return best;
}
const near = (a: At, b: At, far: number): boolean => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= far * far;
const gap = (a: At, b: At): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Windows in the front row. The back row has as many, or one fewer. */
export const columns = (windows: number): number => Math.ceil(windows / 2);
/** The top left corner of a window. Windows go by seat: the front row, then the back. */
export function corner(windows: number, seat: number): Readonly<At> {
  const wide = columns(windows);
  return { x: (seat % wide) * WIDE, y: seat < wide ? 0 : TALL };
}
/** The window a place is in, or null off the edge of the sky. */
export function windowAt(windows: number, p: Readonly<At>): number | null {
  const col = Math.floor(p.x / WIDE);
  const row = Math.floor(p.y / TALL);
  const wide = columns(windows);
  if (col < 0 || col >= wide || row < 0 || row > 1) return null;
  const seat = row * wide + col;
  return seat < windows ? seat : null;
}

// ---- One step ------------------------------------------------------------------------------------------

const enemies = (s: Sky, b: Bus): Bus[] => s.buses.filter((e) => e.team !== b.team && !e.out);
const closest = (from: At, among: readonly Bus[]): Bus | null => among.reduce<Bus | null>((best, e) => (best && gap(from, best) <= gap(from, e) ? best : e), null);

/** A Computer flies at whoever is nearest, and around them once it is close. */
function think(s: Sky, b: Bus): void {
  const e = closest(b, enemies(s, b));
  b.go = e !== null;
  if (e) b.want = turned(headingOf(e.x - b.x, e.y - b.y), near(b, e, 420) ? AIM : 0);
}

function move(s: Sky, b: Bus): void {
  if (b.tow) {
    const { x, y, until } = b.tow;
    if (s.at >= until || near(b, { x, y }, TOW_STEP * 2)) b.tow = null;
    else {
      const d = ahead(headingOf(x - b.x, y - b.y), TOW_STEP);
      b.x += d.x;
      b.y += d.y;
      return;
    }
  }
  const off = between(b.h, b.want);
  b.h = turned(b.h, Math.max(-TURN, Math.min(TURN, off)));
  if (!b.go) return;
  const d = ahead(b.h, BUS_STEP);
  // Along the edge of the sky a bus slides; it never leaves it.
  const inside = (x: number, y: number): boolean => windowAt(s.windows, { x, y }) !== null;
  if (inside(b.x + d.x, b.y)) b.x += d.x;
  if (inside(b.x, b.y + d.y)) b.y += d.y;
}

function shoot(s: Sky, b: Bus, i: number): void {
  if (s.at < b.reload || b.tow) return;
  b.reload = s.at + (b.cpu ? COMPUTER_RELOAD_MS : RELOAD_MS);
  const aimed = enemies(s, b)
    .filter((e) => near(b, e, AIM_FAR))
    .map((e) => headingOf(e.x - b.x, e.y - b.y))
    .filter((h) => Math.abs(between(b.h, h)) <= AIM)
    .sort((x, y) => Math.abs(between(b.h, x)) - Math.abs(between(b.h, y)))[0];
  const h = aimed ?? b.h;
  for (const off of s.at < b.triple ? [-TRIPLE_SPREAD, 0, TRIPLE_SPREAD] : [0]) {
    const to = turned(h, off);
    const d = ahead(to, BUS_SIZE);
    s.shots.push({ id: s.nextId++, x: b.x + d.x, y: b.y + d.y, h: to, by: i, until: s.at + SHOT_MS });
  }
}

function open(s: Sky, b: Bus, kind: Prize): void {
  if (kind === 'shield') b.shield = SHIELD;
  else if (kind === 'triple') b.triple = s.at + TRIPLE_MS;
  else {
    // The cable takes the nearest enemy who is not on this phone already.
    const mine = windowAt(s.windows, b.home);
    const loose = enemies(s, b).filter((e) => s.at >= e.safe);
    const e = closest(b, loose.filter((x) => windowAt(s.windows, x) !== mine)) ?? closest(b, loose);
    if (e) e.tow = { ...b.home, until: s.at + TOW_MS };
  }
}

function hit(s: Sky, i: number, by: number): void {
  const b = s.buses[i] as Bus;
  if (b.shield > 0) {
    b.shield -= 1;
    return;
  }
  b.hits += 1;
  if (b.hits < HITS) return;
  const winner = s.buses[by] as Bus;
  winner.knockouts += 1;
  s.points[winner.team] += 1;
  s.last = { n: (s.last?.n ?? 0) + 1, by, of: i };
  Object.assign(b, { out: s.at + WAIT_MS, hits: 0, shield: 0, triple: 0, tow: null, go: false });
}

/** `dice` gives numbers in [0, 1). Without it, as on a page, no new box comes: the server's next picture brings it. */
function step(s: Sky, dice: (() => number) | null): void {
  s.at += STEP_MS;
  if (s.phase === 'ready') {
    if (s.at < s.ends) return;
    s.phase = 'fly';
    s.ends += FLY_MS;
    s.nextBoxAt = s.at + BOX_FIRST_MS;
    return;
  }
  if (s.at >= s.ends) {
    s.phase = 'over';
    return;
  }
  s.boxes = s.boxes.map((b) => ({ ...b, x: b.x + b.dx })).filter((b) => windowAt(s.windows, b) !== null);
  if (dice && s.at >= s.nextBoxAt) {
    s.nextBoxAt += BOX_EVERY_MS;
    if (s.boxes.length < BOXES) {
      const back = s.windows > 1 && dice() < 0.5;
      const right = dice() < 0.5;
      const row = back ? s.windows - columns(s.windows) : columns(s.windows);
      s.boxes.push({ id: s.nextId++, kind: PRIZES[Math.floor(dice() * PRIZES.length)] as Prize, x: right ? row * WIDE - 1 : 0, y: (back ? TALL : 0) + 300 + Math.floor(dice() * (TALL - 600)), dx: right ? -BOX_STEP : BOX_STEP });
    }
  }
  s.buses.forEach((b, i) => {
    if (b.out) {
      if (s.at >= b.out) Object.assign(b, { ...b.home, out: 0, safe: s.at + SAFE_MS, h: b.team ? 24 : 8, want: b.team ? 24 : 8, reload: s.at + RELOAD_MS });
      return;
    }
    if (b.cpu) think(s, b);
    move(s, b);
    const box = s.boxes.find((x) => near(b, x, BOX_SIZE));
    if (box) {
      s.boxes = s.boxes.filter((x) => x !== box);
      open(s, b, box.kind);
    }
    shoot(s, b, i);
  });
  s.shots = s.shots.filter((shot) => {
    const d = ahead(shot.h, SHOT_STEP);
    shot.x += d.x;
    shot.y += d.y;
    if (s.at >= shot.until || windowAt(s.windows, shot) === null) return false;
    const team = (s.buses[shot.by] as Bus).team;
    const i = s.buses.findIndex((b) => b.team !== team && !b.out && s.at >= b.safe && near(b, shot, BUS_SIZE));
    if (i < 0) return true;
    hit(s, i, shot.by);
    return false;
  });
}

/** The sky worked out up to `at`. The same sky when no whole step has passed. */
export function advance(sky: Sky, at: number, dice: (() => number) | null = null): Sky {
  if (sky.phase === 'over' || at < sky.at + STEP_MS) return sky;
  const s: Sky = { ...sky, buses: sky.buses.map((b) => ({ ...b })), shots: sky.shots.map((x) => ({ ...x })), points: [...sky.points] };
  while (s.phase !== 'over' && at >= s.at + STEP_MS) step(s, dice);
  return s;
}

// ---- The game -------------------------------------------------------------------------------------------

/** Point your bus and go, or let go of it. */
export type SpacebusMove = { readonly t: 'steer'; readonly h: number } | { readonly t: 'stop' };

/** What a page does to its own bus at once, and the server when the move reaches it. Null when it is not a move. */
export function steer(sky: Sky, i: number, raw: unknown): Sky | null {
  const b = sky.buses[i];
  if (!b || b.cpu || sky.phase !== 'fly' || typeof raw !== 'object' || raw === null) return null;
  const m = raw as { readonly t?: unknown; readonly h?: unknown };
  const to = m.t === 'stop' ? { go: false, want: b.h } : m.t === 'steer' && typeof m.h === 'number' && Number.isInteger(m.h) && m.h >= 0 && m.h < HEADINGS ? { go: true, want: m.h } : null;
  return to && { ...sky, buses: sky.buses.map((x) => (x === b ? { ...x, ...to } : x)) };
}

export interface SpacebusView {
  readonly sky: Sky;
  /** Who flies each bus; null is a Computer. */
  readonly pilots: readonly (string | null)[];
  /** The viewer's bus, which is also their window. Null for someone watching. */
  readonly you: number | null;
}
export interface SpacebusEnding {
  readonly points: readonly [number, number];
  readonly pilots: ReadonlyArray<{ readonly handle: string | null; readonly team: Team; readonly knockouts: number }>;
}

function dice(state: SpacebusState, used: { rolls: number }): () => number {
  return () => {
    let h = 2166136261;
    for (const c of `${state.seed}:${(used.rolls += 1)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    h = Math.imul(h ^ (h >>> 15), h | 1);
    h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
    return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
  };
}

export const spacebus: PartyGame<SpacebusState> = {
  id: 'spacebus',
  minPlayers: MIN_PILOTS,
  maxPlayers: MAX_PILOTS,

  start({ players, seed, at }) {
    const windows = players.length;
    const wide = columns(windows);
    const middle = (seat: number): At => ({ x: corner(windows, seat).x + WIDE / 2, y: corner(windows, seat).y + TALL / 2 });
    const bus = (team: Team, home: At, cpu: boolean): Bus => ({ ...home, team, home, cpu, h: team ? 24 : 8, want: team ? 24 : 8, go: false, hits: 0, out: 0, safe: 0, shield: 0, triple: 0, reload: 0, tow: null, knockouts: 0 });
    const buses = players.map((_, seat) => bus(seat < wide ? 0 : 1, middle(seat), false));
    const pilots: (string | null)[] = [...players];
    // An odd player out: the back row gets a Computer, on the last phone it has.
    if (windows % 2) {
      const last = middle(windows - 1);
      buses.push(bus(1, { x: last.x + WIDE / 4, y: last.y + TALL / 4 }, true));
      pilots.push(null);
    }
    return { seed, rolls: 0, pilots, sky: { phase: 'ready', at, ends: at + READY_MS, windows, buses, shots: [], boxes: [], nextId: 1, nextBoxAt: 0, points: [0, 0], last: null } };
  },

  move(state, userId, move) {
    const i = state.pilots.indexOf(userId);
    const sky = steer(state.sky, i, move);
    return sky && { ...state, sky };
  },

  tick(state, at) {
    const used = { rolls: state.rolls };
    const sky = advance(state.sky, at, dice(state, used));
    return sky === state.sky ? state : { ...state, sky, rolls: used.rolls };
  },

  /** Their phone stays on the table and in the sky, and a Computer takes their bus. */
  drop(state, userId, at) {
    const now = spacebus.tick(state, at);
    const i = now.pilots.indexOf(userId);
    if (i < 0) return now;
    return { ...now, pilots: now.pilots.map((p, k) => (k === i ? null : p)), sky: { ...now.sky, buses: now.sky.buses.map((b, k) => (k === i ? { ...b, cpu: true } : b)) } };
  },

  /** Nobody holds the wheel of a bus whose phone is locked: it stops where it is. */
  dark(state, userIds, at) {
    const now = spacebus.tick(state, at);
    return { ...now, sky: { ...now.sky, buses: now.sky.buses.map((b, i) => (b.go && userIds.includes(now.pilots[i] ?? '') ? { ...b, go: false, want: b.h } : b)) } };
  },

  deadline: ({ sky }) => (sky.phase === 'over' ? null : sky.phase === 'ready' ? sky.ends : Math.min(sky.ends, sky.at + PICTURE_MS)),

  view: (state, viewer, name): SpacebusView => {
    const i = viewer === null ? -1 : state.pilots.indexOf(viewer);
    return { sky: state.sky, pilots: state.pilots.map((p) => (p === null ? null : name(p))), you: i < 0 ? null : i };
  },

  results({ sky, pilots }): readonly Result[] | null {
    if (sky.phase !== 'over') return null;
    const best = Math.max(...sky.points);
    return pilots
      .flatMap((userId, i) => {
        const score = sky.points[(sky.buses[i] as Bus).team];
        return userId === null ? [] : [{ userId, score, place: score === best ? 1 : 2 }];
      })
      .sort((a, b) => a.place - b.place);
  },

  ending: ({ sky, pilots }, name): SpacebusEnding => ({
    points: sky.points,
    pilots: pilots.map((p, i) => ({ handle: p === null ? null : name(p), team: (sky.buses[i] as Bus).team, knockouts: (sky.buses[i] as Bus).knockouts })),
  }),
};
