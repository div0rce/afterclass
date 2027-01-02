// apps/web — what moves on the block round a hall (docs/ROOM.md §2c): the bus, the shelter it stops at
// and the people on the walks, each a small drawing made once. Seen from the room's own angle, like the
// ground it goes over: a point (x, y, z) lands at (x - y, (x + y) / 2 - z). The people are nobody: a few
// students drawn by hand, never a player, and how many there are says nothing about who is here.
import type { hall, room } from '@quad/core';
import { HORIZON, LIGHTS } from './draw';

/** One color of a drawing: its cells as runs of [x, y, length]. What glows keeps its color after dark. */
export interface Layer {
  readonly color: string;
  readonly glow?: boolean;
  /** A bus window: lit from inside after dark. */
  readonly pane?: boolean;
  readonly runs: ReadonlyArray<readonly [number, number, number]>;
}
export interface Sprite {
  readonly w: number;
  readonly h: number;
  /** Where the drawing's own spot on the ground is in it. */
  readonly ox: number;
  readonly oy: number;
  readonly layers: readonly Layer[];
}

const INK = '#0b0d1c';
const C = { red: '#cc2036', red2: '#a81a2d', cream: '#f4ece0', cream2: '#d9cfbf', glass: '#7fb6d9', glass2: '#a9d4ec', dark: '#23263a', tyre: '#1b1d2c', hub: '#9aa3b4', lamp: '#fff1b8', amber: '#ffb52e', pole: '#2d2a45', wood: '#a8703f', stop: '#ffcf3f' } as const;
/** Colors that are lit from inside after dark. */
const GLOWS = new Set<string>([C.lamp, C.amber]);
const PANES = new Set<string>([C.glass, '#6b99b6']);

type Cells = Map<string, string>;
function spriteOf(cells: Cells, ox = 0, oy = 0): Sprite {
  const at = [...cells].map(([k, color]) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]), color }));
  const x0 = Math.min(...at.map((c) => c.x));
  const y0 = Math.min(...at.map((c) => c.y));
  const layers = new Map<string, Array<[number, number, number]>>();
  for (const c of at.sort((a, b) => a.y - b.y || a.x - b.x)) {
    const runs = layers.get(c.color) ?? [];
    layers.set(c.color, runs);
    const last = runs.at(-1);
    if (last && last[1] === c.y - y0 && last[0] + last[2] === c.x - x0) last[2]++;
    else runs.push([c.x - x0, c.y - y0, 1]);
  }
  return {
    w: Math.max(...at.map((c) => c.x)) - x0 + 1,
    h: Math.max(...at.map((c) => c.y)) - y0 + 1,
    ox: ox - x0,
    oy: oy - y0,
    layers: [...layers].map(([color, runs]) => ({ color, ...(GLOWS.has(color) ? { glow: true } : {}), ...(PANES.has(color) ? { pane: true } : {}), runs })),
  };
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** The color at a cell of a face: 0 the left one (along x), 1 the right one (along y), 2 the top. `a` runs along the face, `z` up from its foot. Null is a hole. */
  readonly paint: (face: 0 | 1 | 2, a: number, z: number) => string | null;
}

/** Boxes seen from the room's angle, with the ink line round each thing and where its faces meet. */
function boxes(list: readonly Box[]): Cells {
  const seen = new Map<string, { depth: number; color: string; id: number }>();
  list.forEach((b, i) => {
    for (let px = Math.floor(b.x - b.y - b.d); px <= b.x + b.w - b.y; px++) {
      for (let py = Math.floor((b.x + b.y) / 2 - b.z - b.h); py <= (b.x + b.w + b.y + b.d) / 2 - b.z; py++) {
        const cx = py + 0.5 + (px + 0.5) / 2;
        const cy = py + 0.5 - (px + 0.5) / 2;
        const zx = b.x + b.w - cx;
        const zy = b.y + b.d - cy;
        const z = Math.min(zx, zy, b.z + b.h);
        if (z <= b.z || cx + z < b.x || cy + z < b.y) continue;
        const face = z === b.z + b.h ? 2 : z === zy ? 0 : 1;
        const color = b.paint(face, Math.floor(face === 0 ? cx + z - b.x : cy + z - b.y), Math.floor(face === 2 ? cx + z - b.x : z - b.z));
        const depth = cx + cy + 3 * z;
        const key = `${px},${py}`;
        const was = seen.get(key);
        if (color === null || (was && was.depth >= depth)) continue;
        seen.set(key, { depth, color, id: i });
      }
    }
  });
  const out: Cells = new Map();
  for (const [key, c] of seen) {
    const [x = 0, y = 0] = key.split(',').map(Number);
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const n = seen.get(`${x + dx!},${y + dy!}`);
      return !n || (n.id !== c.id && n.depth < c.depth - 6);
    });
    out.set(key, edge ? INK : c.color);
  }
  return out;
}

const shade = (hex: string, k: number): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;

const LONG = 116;
const WIDE = 25;
const HIGH = 42;
/** The campus bus, going the way the lane does: its front is what comes toward you. */
function busCells(run: 'x' | 'y'): Cells {
  const front = (a: number, z: number): string => {
    if (z < 4) return C.dark;
    if (z < 17) return (a > 2 && a < 7) || (a > WIDE - 8 && a < WIDE - 3) ? (z > 8 && z < 13 ? C.lamp : C.red) : z < 8 ? C.dark : C.red;
    if (z < 34) return a < 2 || a > WIDE - 3 ? C.cream : a === WIDE >> 1 ? C.dark : (a + z) % 13 < 3 ? C.glass2 : C.glass;
    if (z < 39) return a > 4 && a < WIDE - 5 && z > 34 && z < 38 ? C.amber : C.dark;
    return C.cream;
  };
  // `a` runs from the back to the front. Only the side by the curb has doors.
  const side = (a: number, z: number): string => {
    for (const mid of [24, 90]) {
      const r = Math.hypot(a - mid + 0.5, z - 5.5);
      if (r < 3) return C.hub;
      if (r < 7) return C.tyre;
      if (r < 8.5 && z > 3) return C.dark;
    }
    if (run === 'x') for (const door of [54, 101]) if (a >= door && a < door + 12 && z > 3 && z < 36) return a === door || a === door + 11 || a === door + 6 || z > 33 ? C.dark : (a + z) % 11 < 3 ? C.glass2 : C.glass;
    if (z < 3) return C.dark;
    if (z < 18) return z === 17 ? C.red2 : z === 8 ? C.cream : C.red;
    if (z < 33) return a % 15 < 2 || z === 18 || z === 32 ? C.dark : (a + z) % 17 < 4 ? C.glass2 : C.glass;
    return z < 35 ? C.cream2 : C.cream;
  };
  const along = run === 'x' ? 0 : 1;
  const dark = (c: string, face: number): string => (GLOWS.has(c) ? c : face === 1 ? shade(c, 0.84) : c);
  const body: Box = {
    x: run === 'x' ? -LONG / 2 : -WIDE / 2,
    y: run === 'x' ? -WIDE / 2 : -LONG / 2,
    z: 0,
    w: run === 'x' ? LONG : WIDE,
    d: run === 'x' ? WIDE : LONG,
    h: HIGH,
    paint: (face, a, z) => (face === 2 ? ((run === 'x' ? z : a) % 29 === 0 ? C.cream2 : C.cream) : dark(face === along ? side(a, z) : front(a, z), face)),
  };
  const unit: Box = { x: run === 'x' ? -30 : -7, y: run === 'x' ? -7 : -30, z: HIGH, w: run === 'x' ? 34 : 14, d: run === 'x' ? 14 : 34, h: 5, paint: (face) => (face === 2 ? C.cream : C.cream2) };
  return boxes([body, unit]);
}

/** The stop: a roof on posts, a pane, a bench, and a plain round plate on a pole. */
function shelterCells(run: 'x' | 'y'): Cells {
  const b = (a: number, c: number, w: number, d: number, h: number, z: number, color: string): Box => {
    const at = run === 'x' ? { x: a, y: c, w, d } : { x: c, y: a, w: d, d: w };
    return { ...at, z, h, paint: (face) => (face === 1 ? shade(color, 0.84) : color) };
  };
  // The pane is on the side away from the road: behind the bench on one kind of road, in front of it on the other, where it is seen through.
  const back = run === 'x' ? 5 : -7;
  const pane: Box = run === 'x' ? { ...b(-26, back, 52, 1, 24, 8, C.glass2), paint: (face, a, z) => (face !== 0 || z < 2 || z > 21 || (a + z) % 13 < 2 ? C.glass2 : null) } : b(-26, back, 52, 1, 24, 8, C.glass2);
  return boxes([
    b(-29, back, 3, 2, 38, 0, C.pole), b(26, back, 3, 2, 38, 0, C.pole), pane,
    b(-20, -3, 38, 6, 2, 9, C.wood), b(-18, -2, 2, 2, 9, 0, C.pole), b(14, -2, 2, 2, 9, 0, C.pole),
    b(-32, -9, 64, 18, 3, 38, C.red), b(40, -2, 2, 2, 42, 0, C.pole), b(36, -2, 10, 2, 10, 42, C.stop),
  ]);
}

/** The campus board: what is on, pinned under a small roof. Nothing on it is a word or a real poster. */
function boardCells(run: 'x' | 'y'): Cells {
  const papers = [[3, 4, 7, 10, C.cream], [12, 3, 6, 6, C.stop], [12, 11, 8, 6, '#51e9f4'], [21, 5, 7, 9, '#ff4d8f'], [30, 4, 6, 12, '#b6f03c'], [3, 16, 6, 3, '#ff7a1a']] as const;
  const b = (a: number, c: number, w: number, d: number, h: number, z: number, paint: Box['paint']): Box => (run === 'x' ? { x: a, y: c, w, d, h, z, paint } : { x: c, y: a, w: d, d: w, h, z, paint });
  const flat = (color: string) => (face: 0 | 1 | 2): string => (face === 1 ? shade(color, 0.84) : color);
  const front = run === 'x' ? 0 : 1;
  const face = (on: 0 | 1 | 2, a: number, z: number): string => {
    if (on !== front || a < 2 || a > 37 || z < 2 || z > 21) return on === 1 ? shade(C.wood, 0.84) : C.wood;
    const paper = papers.find(([x, y, w, h]) => a >= x && a < x + w && z >= y && z < y + h);
    return paper ? (z === paper[1] + paper[3] - 1 && a === paper[0] + (paper[2] >> 1) ? '#d00f36' : paper[4]) : '#d2a06a';
  };
  return boxes([b(-18, 0, 2, 2, 12, 0, flat(C.pole)), b(16, 0, 2, 2, 12, 0, flat(C.pole)), b(-20, -1, 40, 4, 24, 12, face), b(-23, -4, 46, 10, 3, 36, flat('#0fa697'))]);
}

/** A walker, a step at a time: `o` ink, `h` hair, `s` skin, `t` top, `b` bag, `l` legs, `w` shoes, `e` eyes. */
const HEAD = ['..ooooo..', '.ohhhhho.', 'ohhhhhhho', 'ohsssssho', 'osessseso', 'ossssssso', '.ossssso.', '..ooooo..'];
const NAPE = ['..ooooo..', '.ohhhhho.', 'ohhhhhhho', 'ohhhhhhho', 'ohhhhhhho', 'ohhhhhhho', '.ohhhhho.', '..ooooo..'];
const CHEST = ['.ottttto.', 'ottttttto', 'ostttttso', 'ostttttso', 'ostttttso', 'ostttttso', '.ottttto.'];
const PACK = ['.otbbbto.', 'otbbbbbto', 'osbbbbbso', 'osbbbbbso', 'osbbbbbso', 'otbbbbbto', '.otbbbto.'];
const STEP = [['.olllllo.', '.olllllo.', '.ollollo.', '.ollollo.', '.ollollo.', '.ollowwo.', '.owwo.o..', '..oo.....'], ['.olllllo.', '.olllllo.', '.ollollo.', '.ollollo.', '.ollollo.', '.owwollo.', '..o.owwo.', '.....oo..']];
const PEOPLE = [
  { h: '#2b1d16', s: '#8d5a3b', t: '#e8c565', b: '#5d6472', l: '#33416b' },
  { h: '#6b3f24', s: '#e6b48c', t: '#6f93b8', b: '#b5532f', l: '#3a3f4f' },
  { h: '#15131f', s: '#c98f63', t: '#cc2036', b: '#2f6b57', l: '#6b5048' },
  { h: '#d1a04a', s: '#f2cba6', t: '#7f9c74', b: '#33416b', l: '#33416b' },
  { h: '#3a2a44', s: '#5f3b28', t: '#f4ece0', b: '#cc2036', l: '#4f5560' },
] as const;
export const FACES = PEOPLE.length;

function walkerCells(who: number, away: boolean, step: 0 | 1): Cells {
  const p: Record<string, string> = { ...PEOPLE[who % FACES]!, o: INK, e: INK, w: '#f4ece0' };
  const rows = [...(away ? NAPE : HEAD), ...(away ? PACK : CHEST), ...STEP[step]!];
  const out: Cells = new Map();
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== '.') out.set(`${x - 4},${y - rows.length + 1}`, p[c]!);
  }));
  return out;
}

const made = new Map<string, Sprite>();
const once = (key: string, cells: () => Cells): Sprite => {
  let s = made.get(key);
  if (!s) {
    s = spriteOf(cells());
    made.set(key, s);
  }
  return s;
};
export const busSprite = (run: 'x' | 'y'): Sprite => once(`bus-${run}`, () => busCells(run));
export const shelterSprite = (run: 'x' | 'y'): Sprite => once(`stop-${run}`, () => shelterCells(run));
export const boardSprite = (run: 'x' | 'y'): Sprite => once(`board-${run}`, () => boardCells(run));
export const walkerSprite = (who: number, away: boolean, step: 0 | 1): Sprite => once(`walker-${who % FACES}-${away}-${step}`, () => walkerCells(who, away, step));

/** A drawing's color in the light of the hour. */
export function litInk(layer: Omit<Layer, 'runs'>, light: room.Light, weather: room.Weather): string {
  if (layer.glow) return layer.color;
  if (layer.pane && (light === 'night' || light === 'dusk')) return '#ffd77a';
  const { tint } = LIGHTS[light];
  const dull = weather !== 'clear' && light !== 'night' ? [0.84, 0.88, 0.94] : [1, 1, 1];
  return `#${[0, 1, 2].map((i) => Math.round(parseInt(layer.color.slice(1 + i * 2, 3 + i * 2), 16) * tint[i]! * dull[i]!).toString(16).padStart(2, '0')).join('')}`;
}

/** Where a spot on the ground is, in cells from the room's back corner. */
export const groundSpot = (x: number, y: number, depth: number, under: number): { readonly x: number; readonly y: number } => ({ x: 128 - depth + x - y, y: (128 + depth) / 2 + under * 48 + (x + y) / 2 });
/** Where the bus stop and the campus board beside it stand, or null where no bus runs. */
export function streetSpots(lot: hall.Lot, depth: number, under: number): { readonly stop: { readonly x: number; readonly y: number }; readonly post: { readonly x: number; readonly y: number } } | null {
  if (!lot.bus) return null;
  const { run, at, stop } = lot.bus;
  const spot = (on: number): { readonly x: number; readonly y: number } => (run === 'x' ? groundSpot(on, at + 31, depth, under) : groundSpot(at - 29, on, depth, under));
  return { stop: spot(stop), post: spot(stop - 72) };
}
const along = (lane: hall.Lane, at: number): readonly [number, number] => (lane.run === 'x' ? [at, lane.at] : [lane.at, at]);

export interface Trip {
  readonly x: number;
  readonly y: number;
  /** How far it goes, in cells on screen. */
  readonly dx: number;
  readonly dy: number;
}
/** A lane as a trip on screen. It starts where the ground does: nothing walks on the sky. */
export function tripOf(lane: hall.Lane, depth: number, under: number): Trip {
  const top = -2 * (HORIZON + (128 + depth) / 2 + under * 48) + 60 - lane.at;
  const from = Math.max(lane.from, top);
  const a = groundSpot(...along(lane, from), depth, under);
  const b = groundSpot(...along(lane, Math.max(from, lane.to)), depth, under);
  return { x: a.x, y: a.y, dx: b.x - a.x, dy: b.y - a.y };
}

/** The bus: where it stops, and how far off it comes from and goes to. */
export function busTrip(bus: NonNullable<hall.Lot['bus']>, depth: number, under: number): { readonly stop: { readonly x: number; readonly y: number }; readonly in: Trip; readonly out: Trip } {
  return { stop: groundSpot(...along(bus, bus.stop), depth, under), in: tripOf({ ...bus, to: bus.stop }, depth, under), out: tripOf({ ...bus, from: bus.stop }, depth, under) };
}

export interface Walker {
  readonly who: number;
  /** Going up the lane, back to us. */
  readonly away: boolean;
  /** Seconds the way takes, and how far along it they are to begin with, 0 to 1. */
  readonly takes: number;
  readonly begun: number;
  readonly trip: Trip;
}
/** Who is out: most by day, one on each walk at night, nobody in the rain but at the stop. */
export function walkersIn(lot: hall.Lot, sky: { readonly light: room.Light; readonly weather?: room.Weather }, depth: number, under: number): Walker[] {
  const wet = sky.weather === 'rain' || sky.weather === 'snow';
  const many = wet ? 1 : sky.light === 'night' ? 1 : sky.light === 'day' ? 3 : 2;
  return (lot.folk ?? []).flatMap((lane, l) =>
    Array.from({ length: many }, (_, i): Walker => {
      const away = (i + l) % 2 === 1;
      // The two ways keep apart on the walk.
      const trip = tripOf({ ...lane, at: lane.at + (away ? -5 : 5) }, depth, under);
      const n = l * 3 + i;
      return { who: n, away, takes: Math.max(20, Math.round(Math.hypot(trip.dx, trip.dy) / (11 + (n % 3) * 2))), begun: ((n * 37 + 18) % 100) / 100, trip };
    }),
  );
}
