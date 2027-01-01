// apps/web — draws a hall and the ground round it (docs/ROOM.md §2b) into plain pixels: no DOM, no
// React, so it runs in slices on a phone and in a test. It is seen from the room's own angle: a point
// (x, y, z) lands at (x - y, (x + y) / 2 - z). The building is a height for every cell of its plan;
// trees, lamps and blocks are laid over it by how near they are. One art cell is one pixel.
import { hall as halls, type room } from '@quad/core';


export interface Scene {
  readonly look: halls.HallLook;
  /** How deep the room is, in cells: the cut in the near corner. */
  readonly depth: number;
  /** Storeys of the building under the room in view. */
  readonly under: number;
  /** The storeys a friend lives on, counted down from the room. The one window they look out of has its light on, whatever the hour (`homeWindow`). */
  readonly homes?: ReadonlySet<number>;
  /** No room is cut into the corner: a picture of the building alone. */
  readonly whole?: boolean;
  readonly season: room.Season;
  readonly light: room.Light;
  readonly weather: room.Weather;
  /** Snow is lying. */
  readonly white?: boolean;
  /** Which windows are lit after dark, by the window's own number. Absent: the hall's usual scatter. Blackout's pictures are drawn with it. */
  readonly litWindow?: (window: number) => boolean;
}

/** The part of the picture that is drawn: its size, and where the room's back corner sits in it. */
export interface Frame {
  readonly w: number;
  readonly h: number;
  readonly ox: number;
  readonly oy: number;
  /** The row the ground ends at; over it the picture is left clear for the sky. */
  readonly horizon: number;
}

export interface Picture {
  readonly w: number;
  readonly h: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

const STOREY = halls.STOREY;
/** The ground meets the sky this many art cells over the room's back corner. */
export const HORIZON = 96;
const LONG = 128;

type Rgb = readonly [number, number, number];
const known = new Map<string, Rgb>();
function ink(hex: string): Rgb {
  let c = known.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    known.set(hex, c);
  }
  return c;
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The same three numbers give the same large one every time: every scatter in the picture comes from it. */
export function scatter(a: number, b = 0, c = 0): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;

const INK = ink('#0b0d1c');
const WHITE = ink('#ffffff');
const SNOW = ink('#f4f8ff');
const SNOW2 = ink('#dbe6f7');

/** The light of an hour: its tint, which way the light comes from, and how dark a shadow is. It comes from the upper left, like the light in the room. */
export const LIGHTS: Readonly<Record<room.Light, { readonly tint: Rgb; readonly from: Rgb | null; readonly shade: number; readonly sky: readonly string[]; readonly dull: readonly string[] }>> = {
  dawn: { tint: [1, 0.9, 0.88], from: [-0.4, 0.85, 0.5], shade: 0.78, sky: ['#5d6fb8', '#a48bc4', '#f2a39a', '#fbd7a2'], dull: ['#6b7590', '#8088a0', '#9a9fb0', '#b5b5c0'] },
  day: { tint: [1, 1, 1], from: [-0.45, 0.42, 0.78], shade: 0.72, sky: ['#4fb0ee', '#74c4f2', '#9fd8f5', '#c9ebf8'], dull: ['#8b97a8', '#9ba7b6', '#adb8c4', '#c0cad3'] },
  dusk: { tint: [1, 0.8, 0.74], from: [-0.4, 0.85, 0.42], shade: 0.76, sky: ['#3b3a80', '#8a4f93', '#ea6d5e', '#fbb768'], dull: ['#565a78', '#6c6a86', '#8a7c8c', '#a4908e'] },
  night: { tint: [0.46, 0.52, 0.82], from: null, shade: 1, sky: ['#090d2b', '#101845', '#1a2660', '#2a3a7c'], dull: ['#0b0e22', '#12172f', '#1a2140', '#232b4e'] },
};

interface Greens {
  readonly grass: readonly [Rgb, Rgb, Rgb];
  readonly leaf: readonly [Rgb, Rgb, Rgb];
  readonly bloom: readonly [Rgb, Rgb, Rgb];
  readonly bed: Rgb;
  readonly shrub: Rgb;
}
const LEAF = [ink('#3f9d55'), ink('#55b565'), ink('#2f8447')] as const;
const GREENS: Readonly<Record<room.Season, Greens>> = {
  spring: { grass: [ink('#69c05a'), ink('#5bb24f'), ink('#7ccd66')], leaf: LEAF, bloom: [ink('#f6a6c1'), ink('#fbc7d8'), ink('#e581a6')], bed: ink('#3c8a4a'), shrub: ink('#3d9950') },
  summer: { grass: [ink('#5fb552'), ink('#52a748'), ink('#72c45e')], leaf: LEAF, bloom: LEAF, bed: ink('#3c8a4a'), shrub: ink('#3d9950') },
  fall: { grass: [ink('#9bb650'), ink('#8aa646'), ink('#b3c45c')], leaf: [ink('#e08a2e'), ink('#f0b03c'), ink('#c9602a')], bloom: [ink('#d9482f'), ink('#ec6a3c'), ink('#b93a28')], bed: ink('#7c8a3a'), shrub: ink('#5f8f45') },
  winter: { grass: [ink('#9db38a'), ink('#8fa67d'), ink('#aebf98')], leaf: LEAF, bloom: LEAF, bed: ink('#6f8a5c'), shrub: ink('#4f8756') },
};
const FLOWERS = [ink('#f25c7a'), ink('#ffd447'), ink('#f4f1ff')];
const G = {
  path: ink('#d9d2c1'), path2: ink('#c5bdab'), road: ink('#4a4d5c'), road2: ink('#434655'), yellow: ink('#f2c230'), white: ink('#f1efe6'), curb: ink('#b8b3a6'),
  brick: ink('#b35643'), brick2: ink('#c2634c'), brick3: ink('#9c4a3a'), water: ink('#4f8fc0'), water2: ink('#6aa8d4'), bus: ink('#c4503f'), bus2: ink('#b8463c'), track: ink('#8d8478'), track2: ink('#5e5850'), wet: ink('#2a2d44'),
  trunk: ink('#7a4d33'), pole: ink('#2d2a45'), lamp: ink('#fff1b8'), bench: ink('#a8703f'),
  glass: ink('#7fb6d9'), glass2: ink('#a9d4ec'), blind: ink('#efe7d2'), pane: ink('#1c2447'), lit: ink('#ffd77a'), lit2: ink('#ffb85c'), grey: ink('#9aa6b4'),
};

// ---- the ground --------------------------------------------------------------------------------------

type Strip = halls.Lot['strips'][number];

function groundKind(lot: halls.Lot, x: number, y: number): { kind: halls.GroundKind; strip: Strip | null; off: number } {
  const rounds = lot.rounds ?? [];
  for (let i = rounds.length - 1; i >= 0; i--) {
    const r = rounds[i]!;
    const d = (x - r.x) * (x - r.x) + (y - r.y) * (y - r.y);
    if (d < r.r * r.r && (!r.hole || d >= r.hole * r.hole)) return { kind: r.kind, strip: null, off: 0 };
  }
  for (let i = lot.strips.length - 1; i >= 0; i--) {
    const s = lot.strips[i]!;
    const off = (s.run === 'x' ? y : x) - s.at;
    const along = s.run === 'x' ? x : y;
    if (off >= 0 && off < s.w && along >= (s.from ?? -Infinity) && along < (s.to ?? Infinity)) return { kind: s.kind, strip: s, off };
  }
  return { kind: 'lawn', strip: null, off: 0 };
}

function groundInk(scene: Scene, greens: Greens, x: number, y: number): Rgb {
  const at = groundKind(scene.look.lot, x, y);
  const wet = scene.weather === 'rain';
  const white = scene.white === true;
  const patch = scatter(x >> 2, y >> 2);
  let c: Rgb;
  switch (at.kind) {
    case 'lawn': {
      if (white) return patch % 4 === 0 ? SNOW2 : SNOW;
      const k = scatter(x >> 1, y >> 1) % 11;
      return k === 0 ? greens.grass[2] : k < 3 ? greens.grass[1] : greens.grass[0];
    }
    case 'bed': {
      if (white) return patch % 4 === 0 ? SNOW2 : SNOW;
      const k = scatter(x >> 1, y >> 1) % 16;
      return k < 3 && (scene.season === 'spring' || scene.season === 'summer') ? FLOWERS[k]! : greens.bed;
    }
    case 'path':
      c = mod(x, 16) === 0 || mod(y, 16) === 0 ? G.path2 : G.path;
      if (white && patch % 3) c = mix(c, SNOW, 0.7);
      return wet ? mix(c, G.wet, 0.12) : c;
    case 'brick':
      c = mod(x, 6) === 0 || mod(y + (Math.floor(x / 6) % 2) * 3, 6) === 0 ? G.brick3 : patch % 5 === 0 ? G.brick2 : G.brick;
      return white && patch % 3 ? mix(c, SNOW, 0.7) : c;
    case 'river': {
      const k = scatter((x + y) >> 3, (x - y) >> 1) % 9;
      return k === 0 ? G.water2 : k === 1 ? mix(G.water, WHITE, 0.45) : G.water;
    }
    case 'bus':
      c = patch % 6 === 0 ? G.bus2 : G.bus;
      break;
    case 'track': {
      const along = at.strip?.run === 'x' ? x : y;
      c = at.off % 18 === 5 || at.off % 18 === 12 ? G.glass2 : mod(along, 7) < 3 && at.off % 18 > 2 && at.off % 18 < 15 ? G.track2 : G.track;
      break;
    }
    default: {
      const s = at.strip!;
      if (at.off < 3 || at.off >= s.w - 3) c = G.curb;
      else {
        const mid = s.w >> 1;
        c = patch % 6 === 0 ? G.road2 : G.road;
        if (at.off === mid - 2 || at.off === mid + 1) c = G.yellow;
      }
    }
  }
  if (wet) c = mix(c, G.wet, 0.3);
  if (white && patch % 5 === 0) c = mix(c, SNOW, 0.75);
  return c;
}

// ---- the plan ----------------------------------------------------------------------------------------

/** What is worked out once for a scene, however many pieces of its picture are drawn. */
export interface Kit {
  readonly scene: Scene;
  readonly plan: Plan;
  readonly sides: ReadonlyArray<readonly [Side, Side]>;
}

/** The light bloom of a lamp reaches this far, so a piece of the picture is drawn this much larger than it is kept. */
export const MARGIN = 20;

export function prepare(asked: Scene): Kit {
  const scene: Scene = { ...asked, look: standing(asked) };
  const plan = planOf(scene);
  return { scene, plan, sides: plan.wings.map((_, i) => [sideOf(scene, plan, i, 0), sideOf(scene, plan, i, 1)] as const) };
}

/** The hall with the buildings round it. One whose foot would be past the horizon has no ground to stand on, so it is left out, with what is on its roof. */
function standing({ look, depth, under, whole }: Scene): halls.HallLook {
  const { around } = look;
  if (!around || whole) return halls.alone(look);
  const far = -2 * (HORIZON + (LONG + depth) / 2 + under * STOREY) + 8;
  const near = (w: halls.Wing): boolean => w.x0 + w.y1 > far && w.x1 + w.y0 > far;
  // The ones left out keep their place in the list, which the features count by.
  const wings = around.wings.map((w) => (near(w) ? w : { ...w, x1: w.x0, y1: w.y0 }));
  const gone = around.wings.filter((w) => !near(w));
  const on = (b: halls.Block): boolean => !gone.some((w) => b.x + b.w > w.x0 - 40 && b.x < w.x1 + 40 && b.y + b.d > w.y0 - 40 && b.y < w.y1 + 40);
  return halls.withAround({ ...look, around: { ...around, wings, ...(around.blocks ? { blocks: around.blocks.filter(on) } : {}) } });
}

interface Plan {
  readonly x0: number;
  readonly y0: number;
  readonly nx: number;
  readonly ny: number;
  /** How high the building stands on each cell. */
  readonly high: Int16Array;
  /** The wing each cell belongs to, from 1; 0 is open ground. 200 up is the cut the room sits in, 100 up a dormer. */
  readonly part: Uint8Array;
  /** Below this height a cell is in the building's shadow. */
  readonly dark: Int16Array | null;
  readonly wings: ReadonlyArray<{ readonly wing: halls.Wing; readonly floors: number; readonly wall: number; readonly cap: halls.Roof }>;
}

/** Storeys of the building from the ground to the top of the room's own. */
const storeysOf = (scene: Scene): number => scene.under + 1;
const CUT = 200;
const DORMER = 100;

function planOf(scene: Scene): Plan {
  const { look, depth } = scene;
  const n = storeysOf(scene);
  const wings = look.wings.map((wing) => {
    const cap = wing.cap ?? look.roof;
    const floors = Math.max(1, wing.floors ?? n + (wing.rise ?? 0));
    return { wing, cap, floors, wall: floors * STOREY + ((wing.roof ?? 'flat') === 'flat' ? (cap.lip ?? 10) : 2) };
  });
  const from = LIGHTS[scene.light].from;
  const sun = from !== null && (scene.weather === 'clear') ? from : null;
  const reach = sun ? Math.min(420, Math.ceil((Math.max(n, ...wings.map((w) => (w.wing.cap ? w.floors : 0))) * STOREY + 60) * (Math.max(Math.abs(sun[0]), Math.abs(sun[1])) / sun[2]))) : 0;
  const there = look.wings.filter((w) => w.x1 > w.x0);
  const x0 = Math.min(...there.map((w) => w.x0)) - 4;
  const y0 = Math.min(...there.map((w) => w.y0)) - 4 - reach;
  const x1 = Math.max(...there.map((w) => w.x1)) + 4 + reach;
  const y1 = Math.max(...there.map((w) => w.y1)) + 4;
  const nx = x1 - x0;
  const ny = y1 - y0;
  const high = new Int16Array(nx * ny);
  const part = new Uint8Array(nx * ny);
  wings.forEach(({ wing, wall, cap }, i) => {
    const pitch = cap.pitch ?? 0.8;
    const lip = cap.lip ?? 10;
    const roof = wing.roof ?? 'flat';
    for (let y = wing.y0; y < wing.y1; y++) {
      for (let x = wing.x0; x < wing.x1; x++) {
        const ex = Math.min(x - wing.x0, wing.x1 - 1 - x);
        const ey = Math.min(y - wing.y0, wing.y1 - 1 - y);
        let h = wall;
        if (roof === 'flat') h = Math.min(ex, ey) < 4 ? wall : wall - Math.min(8, lip);
        else h = wall + Math.floor((roof === 'gable-x' ? ey : roof === 'gable-y' ? ex : Math.min(ex, ey)) * pitch);
        const c = (y - y0) * nx + (x - x0);
        if (h > high[c]!) {
          high[c] = h;
          part[c] = i + 1;
        }
      }
    }
    // Dormers: small boxes with a flat top, standing out of a pitched roof over every other window or so.
    const every = cap.dormers;
    if (every && roof !== 'flat') {
      const put = (x: number, y: number, w: number, d: number): void => {
        for (let Y = y; Y < y + d; Y++) for (let X = x; X < x + w; X++) {
          if (X < wing.x0 || Y < wing.y0 || X >= wing.x1 || Y >= wing.y1) continue;
          const c = (Y - y0) * nx + (X - x0);
          if (part[c] !== i + 1 || high[c]! >= wall + 24) continue;
          high[c] = wall + 24;
          part[c] = DORMER + i + 1;
        }
      };
      if (roof !== 'gable-y') for (let a = (every - 26) >> 1; a + 26 < wing.x1 - wing.x0; a += every) put(wing.x1 - a - 26, wing.y1 - 34, 26, 30);
      if (roof !== 'gable-x') for (let a = (every - 26) >> 1; a + 26 < wing.y1 - wing.y0; a += every) put(wing.x1 - 34, wing.y1 - a - 26, 30, 26);
    }
  });
  if (!scene.whole) {
    const floor = scene.under * STOREY;
    for (let y = -depth; y < 0; y++) for (let x = -LONG; x < 0; x++) {
      const c = (y - y0) * nx + (x - x0);
      high[c] = floor;
      part[c] = CUT;
    }
  }
  let dark: Int16Array | null = null;
  if (sun) {
    // A cell is dark up to the line that grazes whatever stands toward the light, one cell nearer it.
    dark = new Int16Array(nx * ny);
    const alongY = Math.abs(sun[1]) >= Math.abs(sun[0]);
    const lead = alongY ? sun[1] : sun[0];
    const drop = sun[2] / Math.abs(lead);
    const slip = (alongY ? sun[0] : sun[1]) / Math.abs(lead);
    const line = new Float32Array(nx * ny).fill(-1e4);
    const major = alongY ? ny : nx;
    const minor = alongY ? nx : ny;
    const at = (a: number, b: number): number => (alongY ? a * nx + b : b * nx + a);
    for (let k = 0; k < major; k++) {
      const a = lead > 0 ? major - 1 - k : k;
      const p = lead > 0 ? a + 1 : a - 1;
      for (let b = 0; b < minor; b++) {
        const c = at(a, b);
        if (p >= 0 && p < major) {
          const q = b + slip;
          const lo = Math.floor(q);
          const f = q - lo;
          const one = lo >= 0 && lo < minor ? Math.max(line[at(p, lo)]!, high[at(p, lo)]!) : 0;
          const two = lo + 1 >= 0 && lo + 1 < minor ? Math.max(line[at(p, lo + 1)]!, high[at(p, lo + 1)]!) : 0;
          line[c] = one + (two - one) * f - drop;
        }
        dark[c] = Math.max(-1, Math.floor(line[c]!));
      }
    }
  }
  return { x0, y0, nx, ny, high, part, dark, wings };
}

// ---- walls -------------------------------------------------------------------------------------------

/** What a wall shows at one cell: its color, and whether it gives light or lies flat behind glass. */
interface Spot {
  c: Rgb;
  glow: boolean;
  flat: boolean;
}

function wallInk(wall: halls.Wall, a: number, z: number, face: number): Rgb {
  const base = ink(wall.color);
  switch (wall.kind) {
    case 'brick': {
      if (mod(z, 4) === 0) return mix(base, ink(wall.line), 0.45);
      const row = Math.floor(z / 4);
      const k = scatter(Math.floor((a + (row % 2) * 4) / 8), row, face) % 9;
      return k === 0 ? ink(wall.light) : k === 1 ? ink(wall.dark) : base;
    }
    case 'block':
      return mod(z, 10) === 0 || mod(a + Math.floor(z / 10) * 9, 18) === 0 ? ink(wall.line) : scatter(Math.floor((a + Math.floor(z / 10) * 9) / 18), Math.floor(z / 10), face) % 8 === 0 ? ink(wall.light) : base;
    case 'panel': {
      if (mod(a, 32) === 0 || mod(z, 24) === 0) return ink(wall.line);
      const k = scatter(Math.floor(a / 32), Math.floor(z / 24), face) % 7;
      return k === 0 ? ink(wall.light) : k === 1 ? ink(wall.dark) : base;
    }
    case 'siding':
      return mod(z, 6) === 0 ? ink(wall.line) : scatter(a >> 4, Math.floor(z / 6), face) % 9 === 0 ? ink(wall.light) : base;
    default:
      return scatter(a >> 3, z >> 3, face) % 13 === 0 ? ink(wall.light) : base;
  }
}

/** Glass, by day the sky in it, after dark a lit room or an empty one. */
function glassInk(scene: Scene, spot: Spot, seed: number, u: number, v: number, h: number, home = false): void {
  const { light, weather } = scene;
  spot.flat = true;
  const dark = light === 'night' || light === 'dusk';
  if (home) {
    spot.c = G.lit;
    spot.glow = dark;
    return;
  }
  if (dark) {
    if (scene.litWindow ? scene.litWindow(seed) : seed % (light === 'night' ? 5 : 4) < 2) {
      spot.c = seed % 3 === 0 ? G.lit2 : G.lit;
      if (seed % 4 === 1 && v > h * 0.55) spot.c = mix(spot.c, G.blind, 0.35);
      spot.glow = true;
    } else spot.c = light === 'night' ? G.pane : mix(G.pane, G.glass, 0.35);
    return;
  }
  spot.c = v >= h - 2 ? mix(G.glass, INK, 0.35) : mod(u + v, 9) < 2 ? G.glass2 : G.glass;
  if (v < h - 2 && seed % 3 === 0 && v > h * 0.5) spot.c = G.blind;
  if (weather !== 'clear') spot.c = mix(spot.c, G.grey, 0.4);
}

function isBar(panes: halls.Windows['panes'], u: number, v: number, w: number, h: number): boolean {
  if (u === 0 || u === w - 1 || v === 0 || v === h - 1) return true;
  if (panes === 'two') return u === (w >> 1) - 1 || u === w >> 1;
  if (panes === 'three') return u === Math.floor(w / 3) || u === Math.floor((2 * w) / 3);
  if (panes === 'four') return u === w >> 1 || v === h >> 1;
  if (panes === 'sash') return v === h >> 1 || v === (h >> 1) - 1 || (u === w >> 1 && v > h >> 1);
  return false;
}

interface Side {
  /** Where whole windows start, by storey, in cells from the wing's near end. */
  readonly starts: ReadonlyArray<readonly number[]>;
  /** Per storey and cell: 1 + the index of the window it is in, or 0. */
  readonly map: readonly Uint8Array[];
  /** Where a friend's window starts, by storey. */
  readonly homes: ReadonlyMap<number, number>;
}

/** The wing the room is cut into: the one whose near corner is the building's. */
/** The box round the whole building, every storey of it, on screen: in art cells from the room's back corner. */
export function boundsOf(look: halls.HallLook, depth: number, under: number): { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } {
  const ox = LONG - depth;
  const oy = (LONG + depth) / 2 + under * STOREY;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const wing of look.wings) {
    const top = (wing.floors ?? under + 1 + (wing.rise ?? 0)) * STOREY;
    box.x0 = Math.min(box.x0, ox + wing.x0 - wing.y1);
    box.x1 = Math.max(box.x1, ox + wing.x1 - wing.y0);
    box.y0 = Math.min(box.y0, oy + (wing.x0 + wing.y0) / 2 - top);
    box.y1 = Math.max(box.y1, oy + (wing.x1 + wing.y1) / 2);
  }
  return box;
}

export const nearWing = (look: halls.HallLook): number => Math.max(0, look.wings.findIndex((w) => w.x1 === 0 && w.y1 === 0));

/** Whether a door, a stair or a pier would cut a window at `a` in half. */
function isCut(look: halls.HallLook, wing: number, face: 0 | 1, storey: number, w: Pick<halls.Windows, 'w' | 'h' | 'sill'>, a: number): boolean {
  const z = storey * STOREY + w.sill;
  return (look.features ?? []).some((f) => f.wing === wing && f.face === face && a < f.at + f.w + 1 && a + w.w > f.at - 1 && f.z < z + w.h && (f.h === 0 || f.z + f.h > z));
}

/** A window of a hall that has none anywhere. */
const PLAIN: halls.Windows = { gap: 40, w: 22, h: 28, sill: 10, panes: 'two', frame: '#f1efe6' };

/**
 * The window a friend looks out of, `down` storeys under a room with `under` storeys below it: one of the
 * hall's own on the long wall, the one nearest its middle that no door cuts. `at` counts from the near
 * corner, `top` from the storey's ceiling. Where the street floor is all shop glass, it is where the floor
 * over it has one.
 */
export function homeWindow(look: halls.HallLook, under: number, down: number): { readonly at: number; readonly w: number; readonly h: number; readonly top: number } {
  const i = nearWing(look);
  const wing = look.wings[i]!;
  const floors = wing.floors ?? under + 1 + (wing.rise ?? 0);
  const storey = under - down;
  const w = halls.skinOf(look, wing, storey, floors)?.windows ?? halls.skinOf(look, wing, storey + 1, floors)?.windows ?? PLAIN;
  const all = halls.windowsAlong(w, storey, LONG);
  const whole = all.filter((a) => !isCut(look, i, 0, storey, w, a));
  const some = whole.length > 0 ? whole : all;
  return { at: some[(some.length - 1) >> 1] ?? 0, w: w.w, h: w.h, top: STOREY - w.sill - w.h };
}

/** The windows of one wall of a wing: a window another part of the building stands in front of is left out whole. */
function sideOf(scene: Scene, plan: Plan, i: number, face: 0 | 1): Side {
  const { wing, floors } = plan.wings[i]!;
  const width = face === 0 ? wing.x1 - wing.x0 : wing.y1 - wing.y0;
  const n = storeysOf(scene);
  const corner = face === 0 ? wing.y1 === 0 && wing.x1 === 0 : wing.x1 === 0 && wing.y1 === 0;
  const across = face === 0 ? LONG : scene.depth;
  const starts: number[][] = [];
  const map: Uint8Array[] = [];
  const homes = new Map<number, number>();
  const open = (a: number, z: number): boolean => {
    const x = face === 0 ? wing.x1 - 1 - a : wing.x1;
    const y = face === 0 ? wing.y1 : wing.y1 - 1 - a;
    const cx = x - plan.x0;
    const cy = y - plan.y0;
    return cx < 0 || cy < 0 || cx >= plan.nx || cy >= plan.ny || plan.high[cy * plan.nx + cx]! <= z;
  };
  for (let s = 0; s < floors; s++) {
    const cells = new Uint8Array(width);
    const w = halls.skinOf(scene.look, wing, s, floors)?.windows;
    let list: number[] = [];
    if (w) {
      // Round the near corner every wall is as wide as the room, so the corner under it has whole windows.
      const near = corner && s < n ? halls.windowsAlong(w, s, across) : [];
      list = corner && s < n ? [...near, ...halls.windowsAlong(w, s, width - across).map((a) => a + across)] : halls.windowsAlong(w, s, width);
      list = list.filter((a) => !isCut(scene.look, i, face, s, w, a) && open(a - 1 < 0 ? 0 : a - 1, s * STOREY + w.sill) && open(Math.min(width - 1, a + w.w), s * STOREY + w.sill));
      list.forEach((a, k) => cells.fill(k + 1, a, a + w.w));
    }
    starts.push(list);
    map.push(cells);
    if (corner && face === 0 && scene.homes?.has(n - 1 - s)) homes.set(s, homeWindow(scene.look, scene.under, n - 1 - s).at);
  }
  return { starts, map, homes };
}

const SPOT: Spot = { c: INK, glow: false, flat: false };

function wallSpot(scene: Scene, plan: Plan, sides: ReadonlyArray<readonly [Side, Side]>, i: number, face: 0 | 1, x: number, y: number, z: number): Spot {
  const { look } = scene;
  const { wing, floors, wall, cap } = plan.wings[i]!;
  const a = face === 0 ? wing.x1 - 1 - x : wing.y1 - 1 - y;
  const spot = SPOT;
  spot.glow = false;
  spot.flat = false;
  const s = Math.floor(z / STOREY);
  const pitched = (wing.roof ?? 'flat') !== 'flat';
  if (z >= wall - 3 && !pitched) {
    spot.c = ink(cap.edge);
    return spot;
  }
  const skin = halls.skinOf(look, wing, Math.min(s, floors - 1), floors);
  if (!skin) {
    spot.c = INK;
    return spot;
  }
  if (s >= floors) {
    // Over the last ceiling: the parapet, or the end of a pitched roof with a small window in it.
    const width = face === 0 ? wing.x1 - wing.x0 : wing.y1 - wing.y0;
    const u = a - (width >> 1) + 9;
    const v = z - floors * STOREY - 14;
    if (pitched && ((width >> 1) - 9) * (cap.pitch ?? 0.8) > 42 && u >= 0 && u < 18 && v >= 0 && v < 24) {
      if (isBar('sash', u, v, 18, 24)) spot.c = ink(cap.edge);
      else glassInk(scene, spot, scatter(i, face, 71), u, v, 24);
      return spot;
    }
    spot.c = pitched && z < floors * STOREY + 5 ? ink(cap.edge) : wallInk(skin.wall, a, z, face);
    return spot;
  }
  const v = z - s * STOREY;
  for (const f of look.features ?? []) {
    if (f.wing !== i || f.face !== face || a < f.at || a >= f.at + f.w) continue;
    const base = f.z;
    const top = f.h === 0 ? wall - 6 : base + f.h;
    if (z < base || z >= top) continue;
    const u = a - f.at;
    if (f.kind === 'plain') {
      spot.c = ink(f.color);
      return spot;
    }
    if (f.kind === 'glass') {
      if (u % 14 < 2 || u >= f.w - 2 || mod(z, 24) < 2) spot.c = ink(f.color);
      else if (mod(z, STOREY) > 42) spot.c = mix(ink(f.color), G.glass, 0.35);
      else glassInk(scene, spot, scatter(Math.floor(u / 28), s, 40 + i), u % 14, v, 48);
      return spot;
    }
    if (f.kind === 'clock') {
      const r = Math.hypot(u - f.w / 2 + 0.5, z - base - f.h / 2 + 0.5);
      if (r < f.w / 2) {
        spot.c = r > f.w / 2 - 2 ? ink(f.color) : (Math.abs(u - f.w / 2) < 1 && z - base > f.h / 2) || (Math.abs(z - base - f.h / 2) < 1 && u > f.w / 2) ? INK : G.white;
        return spot;
      }
      continue;
    }
    if (f.kind === 'arch') {
      const r = f.w / 2;
      const rise = top - r;
      if (z >= rise && Math.hypot(u - r + 0.5, z - rise) >= r) continue;
    }
    const doorway = f.kind === 'arch' ? 5 : 2;
    if (u < doorway || u >= f.w - doorway || z >= top - doorway) spot.c = ink(f.color);
    else if (u === f.w >> 1 || z < base + 4) spot.c = mix(ink(f.color), INK, 0.45);
    else {
      glassInk(scene, spot, scene.light === 'night' || scene.light === 'dusk' ? 0 : 1, u, z - base, f.h);
    }
    return spot;
  }
  const w = skin.windows;
  if (w) {
    const side = sides[i]![face];
    const hit = side.map[s]![a] ?? 0;
    if (hit > 0) {
      const start = side.starts[s]![hit - 1]!;
      const u = a - start;
      const up = v - w.sill;
      if (up >= 0 && up < w.h) {
        if (isBar(w.panes, u, up, w.w, w.h)) spot.c = ink(w.frame);
        else glassInk(scene, spot, scatter(hit + i * 31, s, face), u, up, w.h, side.homes.get(s) === start);
        return spot;
      }
      if (w.under && v < w.sill && v >= (w.underTo ?? 6)) {
        spot.c = v === (w.underTo ?? 6) ? mix(ink(w.under), INK, 0.18) : v === w.sill - 1 ? mix(ink(w.under), WHITE, 0.3) : ink(w.under);
        return spot;
      }
      if (w.foot && up < 0 && up >= -3) {
        spot.c = ink(w.foot);
        return spot;
      }
      if (w.head && up >= w.h && up < w.h + 4) {
        spot.c = ink(w.head);
        return spot;
      }
    } else if (w.shutters && v >= w.sill && v < w.sill + w.h) {
      const near = side.map[s]![a + 7] || side.map[s]![a - 7];
      if (near) {
        spot.c = mod(v, 3) === 0 ? mix(ink(w.shutters), INK, 0.2) : ink(w.shutters);
        return spot;
      }
    }
  }
  for (const b of skin.bands ?? []) {
    if (v >= b.at && v < b.at + b.h) {
      spot.c = ink(b.color);
      return spot;
    }
  }
  const p = skin.piers;
  if (p && mod(a - p.from, p.gap) < p.w) {
    spot.c = wallInk({ ...skin.wall, color: p.color, light: p.color, dark: p.color }, a, z, face);
    return spot;
  }
  if (skin.wall.kind === 'glass') {
    if (a % 16 < 2 || v < 2 || v === 24) spot.c = ink(skin.wall.line);
    else if (v > 41) spot.c = ink(skin.wall.color);
    else glassInk(scene, spot, scatter(a >> 5, s, 40 + i), a % 16, v, 48);
    return spot;
  }
  spot.c = wallInk(skin.wall, a, z, face);
  return spot;
}

// ---- the picture -------------------------------------------------------------------------------------

/** Rows, or things, drawn between two chances to stop. */
const SLICE = 24;

/** What the hour and the weather do to every color. */
function tintOf({ light, weather }: Pick<Scene, 'light' | 'weather'>): Rgb {
  const { tint } = LIGHTS[light];
  return weather !== 'clear' && light !== 'night' ? [tint[0] * 0.84, tint[1] * 0.88, tint[2] * 0.94] : tint;
}

/** The plain ground a square of the picture is drawn over: what shows for the moment before it is there. */
export function groundColor(scene: Pick<Scene, 'season' | 'light' | 'weather' | 'white'>): string {
  const base = scene.white ? SNOW : GREENS[scene.season].grass[0];
  const tint = tintOf(scene);
  return `rgb(${base.map((c, i) => Math.round(c * tint[i as 0 | 1 | 2])).join(' ')})`;
}

/**
 * Draw a scene, a slice at a time: each `next()` does a little and gives the page its turn back. The
 * last one returns the picture. Over the horizon, where only sky shows, the picture is clear.
 */
export function* drawing({ scene, plan, sides }: Kit, frame: Frame): Generator<void, Picture, void> {
  const { w: W, h: H } = frame;
  const { look } = scene;
  const greens = GREENS[scene.season];
  const light = LIGHTS[scene.light];
  const night = scene.light === 'night';
  const dull = scene.weather !== 'clear';
  const white = scene.white === true;
  const out = new Uint8ClampedArray(W * H * 4);
  /** How near what a pixel shows is (x + y + z), and which thing it belongs to: 1 the ground, 2 the room's cut, 3 the building, 4 its sloping roofs, then every other thing. */
  const near = new Int32Array(W * H).fill(-1e9);
  const owner = new Uint16Array(W * H);
  const lamps: number[] = [];

  const dim = tintOf(scene);
  /** Lay one lit color down. `face` 0 looks left, 1 looks right, 2 looks up. */
  const put = (p: number, c: Rgb, face: 0 | 1 | 2, shadow: boolean, glow: boolean, flat: boolean): void => {
    const o = p * 4;
    let k = flat || face === 2 ? 1 : face === 0 ? 0.95 : 0.82;
    let b = k;
    let g = k;
    if (!glow) {
      if (shadow) {
        k *= light.shade * 0.96;
        g *= light.shade * 0.98;
        b *= light.shade * 1.06;
      }
      k *= dim[0];
      g *= dim[1];
      b *= dim[2];
    }
    const lift = flat || face === 2 || glow ? 0 : (1 - (face === 0 ? 0.95 : 0.82)) * 0.5;
    out[o] = c[0] * k + INK[0] * lift;
    out[o + 1] = c[1] * g + INK[1] * lift;
    out[o + 2] = c[2] * b + INK[2] * lift;
    out[o + 3] = 255;
  };

  // From the room's back corner, as the page has it, to the building's own near corner on the ground.
  const ox = frame.ox + LONG - scene.depth;
  const oy = frame.oy + (LONG + scene.depth) / 2 + scene.under * STOREY;
  const { x0, y0, nx, ny, high, part, dark } = plan;
  const roofs = plan.wings.map(({ cap }) => ({ base: ink(cap.color), line: ink(cap.line), edge: ink(cap.edge), dormers: cap.dormers ?? 0 }));

  const cellShadow = (cx: number, cy: number, z: number): boolean => dark !== null && cx >= 0 && cy >= 0 && cx < nx && cy < ny && dark[cy * nx + cx]! > z;
  const ground = (p: number, x: number, y: number): void => {
    put(p, groundInk(scene, greens, x, y), 2, cellShadow(x - x0, y - y0, 0), false, false);
    near[p] = x + y;
    owner[p] = 1;
  };

  for (let px = 0; px < W; px++) {
    if (px % SLICE === 0) yield;
    const u = px + 0.5 - ox;
    // v = (x + y) / 2 along the ground under this column; x = v + u / 2, y = v - u / 2.
    const front = Math.min(x0 + nx - u / 2, y0 + ny + u / 2);
    const back = Math.max(x0 - u / 2, y0 + u / 2);
    let py = H - 1;
    const stop = Math.max(0, frame.horizon);
    const flatTo = (v: number): void => {
      while (py >= stop && py + 0.5 - oy >= v) {
        const at = py + 0.5 - oy;
        ground(py * W + px, Math.floor(at + u / 2), Math.floor(at - u / 2));
        py--;
      }
    };
    if (front > back) {
      flatTo(front);
      let v1 = front;
      let cx = Math.ceil(v1 + u / 2) - 1 - x0;
      let cy = Math.ceil(v1 - u / 2) - 1 - y0;
      let face: 0 | 1 = 0;
      while (v1 > back && py >= 0 && cx >= 0 && cy >= 0) {
        const bx = cx + x0 - u / 2;
        const by = cy + y0 + u / 2;
        const v0 = Math.max(bx, by);
        const c = cy * nx + cx;
        const h = high[c]!;
        if (h > 0) {
          const kind = part[c]!;
          // The wall between this cell and the one in front of it.
          while (py >= 0 && v1 - (py + 0.5 - oy) <= h) {
            const z = Math.floor(v1 - (py + 0.5 - oy));
            if (z < 0) break;
            const p = py * W + px;
            const x = cx + x0;
            const y = cy + y0;
            const gx = face === 1 ? cx + 1 : cx;
            const gy = face === 0 ? cy + 1 : cy;
            let sloped = false;
            if (kind >= CUT) {
              const w = nearWing(look);
              const spot = wallSpot(scene, plan, sides, w, face, x, y, z);
              put(p, spot.c, face, cellShadow(gx, gy, z), spot.glow, spot.flat);
            } else if (kind > DORMER) {
              const i = kind - DORMER - 1;
              const { wing, wall } = plan.wings[i]!;
              const roof = roofs[i]!;
              const a = mod((face === 0 ? wing.x1 - 1 - x : wing.y1 - 1 - y) - ((roof.dormers - 26) >> 1), roof.dormers);
              const v = z - wall;
              SPOT.glow = false;
              SPOT.flat = false;
              if (a >= 5 && a < 21 && v >= 4 && v < 20 && (face === 0) === (y > wing.y1 - 40 && wing.roof !== 'gable-y')) {
                if (isBar('sash', a - 5, v - 4, 16, 16)) SPOT.c = G.white;
                else glassInk(scene, SPOT, scatter(x >> 5, y >> 5, 9), a - 5, v - 4, 16);
              } else SPOT.c = v >= 21 ? roof.edge : mix(roof.base, WHITE, 0.12);
              put(p, SPOT.c, face, cellShadow(gx, gy, z), SPOT.glow, SPOT.flat);
            } else {
              const { wing, wall } = plan.wings[kind - 1]!;
              const roof = roofs[kind - 1]!;
              const pitched = (wing.roof ?? 'flat') !== 'flat';
              const edge = face === 0 ? y === wing.y1 - 1 : x === wing.x1 - 1;
              if (pitched && z >= wall && part[gy * nx + gx]! >= CUT) {
                // Where the roof is cut open over the room.
                put(p, mix(roof.base, INK, 0.7), face, false, false, true);
              } else if (pitched && z >= wall && !edge) {
                sloped = true;
                put(p, white ? (scatter(x >> 2, y >> 2) % 4 === 0 ? SNOW2 : SNOW) : z % 4 === 0 ? roof.line : scatter(Math.floor((x + y + (Math.floor(z / 4) % 2) * 3) / 6), Math.floor(z / 4)) % 6 === 0 ? mix(roof.base, WHITE, 0.14) : roof.base, face, cellShadow(gx, gy, z), false, false);
              } else {
                const spot = wallSpot(scene, plan, sides, kind - 1, face, x, y, z);
                put(p, spot.c, face, cellShadow(gx, gy, z), spot.glow, spot.flat);
              }
            }
            near[p] = x + y + z;
            // Under the room the building goes on as one wall: only the room's own storey is a cut.
            owner[p] = kind >= CUT && z >= scene.under * STOREY ? 2 : sloped ? 4 : 3;
            py--;
          }
        }
        // The top of this cell.
        while (py >= (h > 0 ? 0 : stop) && py + 0.5 - oy + h >= v0) {
          const p = py * W + px;
          const x = cx + x0;
          const y = cy + y0;
          if (h === 0) {
            put(p, groundInk(scene, greens, x, y), 2, dark !== null && dark[c]! > 0, false, false);
            near[p] = x + y;
            owner[p] = 1;
          } else {
            const kind = part[c]!;
            const flat = kind < DORMER && (plan.wings[kind - 1]!.wing.roof ?? 'flat') === 'flat';
            const lipTop = flat && h === plan.wings[kind - 1]!.wall;
            const roof = roofs[(kind > DORMER ? kind - DORMER : kind) - 1]!;
            const base = kind >= CUT ? INK : lipTop ? roof.edge : flat ? (scatter(x >> 1, y >> 1) % 5 === 0 ? roof.line : roof.base) : h % 4 === 0 ? roof.line : roof.base;
            put(p, white && kind < CUT ? (scatter(x >> 2, y >> 2) % 4 === 0 ? SNOW2 : SNOW) : base, 2, dark !== null && dark[c]! > h, false, false);
            near[p] = x + y + h;
            owner[p] = kind >= CUT ? 2 : flat || kind > DORMER ? 3 : 4;
          }
          py--;
        }
        v1 = v0;
        if (bx >= by) {
          cx--;
          face = 1;
        } else {
          cy--;
          face = 0;
        }
      }
    }
    flatTo(-Infinity);
  }
  yield;

  // ---- things: every one is an ellipsoid, a box or a line, laid over what is behind it.
  let next = 10;
  const project = (x: number, y: number, z: number): readonly [number, number] => [ox + x - y, oy + (x + y) / 2 - z];
  const ball = (id: number, X: number, Y: number, Z: number, r: number, squash: number, color: (x: number, y: number, z: number, up: number) => Rgb): void => {
    const [mx, my] = project(X, Y, Z);
    const rz = r * squash;
    const wide = Math.ceil(r * 1.5);
    const tall = Math.ceil(r * 0.75 + rz + 2);
    for (let py = Math.max(0, Math.floor(my - tall)); py <= Math.min(H - 1, my + tall); py++) {
      for (let px = Math.max(0, Math.floor(mx - wide)); px <= Math.min(W - 1, mx + wide); px++) {
        // The sight line is (x, y, z) = (cx + z, cy + z, z).
        const u = px + 0.5 - ox;
        const v = py + 0.5 - oy;
        const dx = v + u / 2 - X;
        const dy = v - u / 2 - Y;
        const A = 2 / (r * r) + 1 / (rz * rz);
        const B = (dx + dy) / (r * r) - Z / (rz * rz);
        const C = (dx * dx + dy * dy) / (r * r) + (Z * Z) / (rz * rz) - 1;
        const D = B * B - A * C;
        if (D < 0) continue;
        const z = (-B + Math.sqrt(D)) / A;
        const x = v + u / 2 + z;
        const y = v - u / 2 + z;
        const depth = x + y + z;
        const p = py * W + px;
        if (depth <= near[p]! || z < 0) continue;
        const up = (z - Z) / rz;
        const lit = (-(x - X) * 0.45 + (y - Y) * 0.42) / r + up * 0.8;
        near[p] = depth;
        owner[p] = id;
        put(p, color(Math.floor(x), Math.floor(y), Math.floor(z), up), 2, light.from !== null && !dull && lit < 0.05, false, false);
        if (night || dull) {
          const o = p * 4;
          const k = 0.86 + Math.max(0, lit) * 0.16;
          out[o]! *= k;
          out[o + 1]! *= k;
          out[o + 2]! *= k;
        }
      }
    }
  };
  const box = (id: number, X: number, Y: number, Z: number, w: number, d: number, h: number, color: Rgb, glow = false, snow = false): void => {
    const [ax] = project(X, Y + d, 0);
    const [bx] = project(X + w, Y, 0);
    const [, ty] = project(X, Y, Z + h);
    const [, by] = project(X + w, Y + d, Z);
    for (let px = Math.max(0, Math.floor(ax)); px <= Math.min(W - 1, Math.ceil(bx)); px++) {
      for (let py = Math.max(0, Math.floor(ty)); py <= Math.min(H - 1, Math.ceil(by)); py++) {
        const u = px + 0.5 - ox;
        const v = py + 0.5 - oy;
        const cx = v + u / 2;
        const cy = v - u / 2;
        const zx = X + w - cx;
        const zy = Y + d - cy;
        const zz = Z + h;
        const z = Math.min(zx, zy, zz);
        if (z <= Z || cx + z < X || cy + z < Y) continue;
        const depth = cx + cy + 3 * z;
        const p = py * W + px;
        if (depth <= near[p]!) continue;
        const face = z === zz ? 2 : z === zy ? 0 : 1;
        near[p] = depth;
        owner[p] = id;
        put(p, snow && white && face === 2 ? SNOW : color, face, cellShadow(Math.floor(cx + z) - x0, Math.floor(cy + z) - y0, Math.floor(z)), glow, glow);
        if (glow) lamps.push(p);
      }
    }
  };
  /** Everything on the ground throws one soft-less shade away from the light. */
  const shade = (X: number, Y: number, Z: number, r: number): void => {
    if (!light.from || dull) return;
    const [lx, ly, lz] = light.from;
    const cx = X - (lx * Z) / lz;
    const cy = Y - (ly * Z) / lz;
    const [mx, my] = project(cx, cy, 0);
    for (let py = Math.max(0, Math.floor(my - r)); py <= Math.min(H - 1, my + r); py++) {
      for (let px = Math.max(0, Math.floor(mx - r * 1.5)); px <= Math.min(W - 1, mx + r * 1.5); px++) {
        const p = py * W + px;
        if (owner[p] !== 1 || shaded[p]) continue;
        const u = px + 0.5 - ox;
        const v = py + 0.5 - oy;
        const x = v + u / 2;
        const y = v - u / 2;
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r || cellShadow(Math.floor(x) - x0, Math.floor(y) - y0, 0)) continue;
        shaded[p] = 1;
        const o = p * 4;
        out[o]! *= light.shade * 0.96;
        out[o + 1]! *= light.shade * 0.98;
        out[o + 2]! *= light.shade * 1.06;
      }
    }
  };
  const shaded = new Uint8Array(W * H);

  const things = treesOf(scene, frame, ox, oy);
  // Shadows first: they lie on the ground, under everything that stands on it.
  let done = 0;
  for (const [X, Y, s] of things) {
    if (++done % SLICE === 0) yield;
    if (scene.season === 'winter') continue;
    const r = 20 * s;
    shade(X, Y, 18 * s, r * 1.05);
    shade(X + r * 0.5, Y, 14 * s, r * 0.7);
  }
  for (const [X, Y] of look.lot.lamps ?? []) shade(X + 1, Y + 1, 48, 4);
  yield;

  for (const [X, Y, s, bloom] of things) {
    if (++done % 6 === 0) yield;
    const id = next++;
    const h = 26 * s;
    const r = 20 * s;
    const bark = G.trunk;
    box(id, X - 2, Y - 2, 0, 5, 5, h + (scene.season === 'winter' ? r * 0.4 : 4), bark);
    if (scene.season === 'winter') {
      for (const [dx, dy, len] of [[1, 0, 1], [-1, 0, 0.9], [0, 1, 0.8], [0, -1, 1], [0.7, 0.7, 0.7], [-0.7, -0.7, 0.8]] as const) {
        for (let i = 0; i < r * len; i++) {
          box(id, X + dx * i, Y + dy * i, h - 6 + i, 2, 2, 3, bark, false, true);
          if (i > 6 && i % 7 === 0) for (let j = 0; j < 7; j++) box(id, X + dx * i - dy * j, Y + dy * i + dx * j, h - 4 + i + j, 1, 1, 2, bark);
        }
      }
      continue;
    }
    const set = bloom ? greens.bloom : greens.leaf;
    const leaf = (x: number, y: number, z: number): Rgb => {
      const k = scatter(x >> 1, y >> 1, z >> 1) % 7;
      return k === 0 ? set[1] : k === 1 ? set[2] : set[0];
    };
    ball(id, X, Y, h + r, r, 0.8, leaf);
    ball(id, X + r * 0.6, Y - r * 0.2, h + r * 0.6, r * 0.7, 0.8, leaf);
    ball(id, X - r * 0.5, Y + r * 0.4, h + r * 0.7, r * 0.72, 0.8, leaf);
    ball(id, X + r * 0.1, Y + r * 0.5, h + r * 1.5, r * 0.6, 0.8, leaf);
  }
  for (const [X, Y, r] of look.lot.shrubs ?? []) {
    const id = next++;
    ball(id, X, Y, 0, r, 1, (x, y, z, up) => {
      if (white && up > 0.45 && scatter(x >> 1, y >> 1) % 3) return SNOW;
      const k = scatter(x >> 1, y >> 1, z >> 1) % 7;
      return k === 0 ? LEAF[1] : k === 1 ? LEAF[2] : greens.shrub;
    });
  }
  yield;
  const roofAt = (x: number, y: number): number => {
    const cx = Math.floor(x) - x0;
    const cy = Math.floor(y) - y0;
    return cx < 0 || cy < 0 || cx >= nx || cy >= ny ? 0 : high[cy * nx + cx]!;
  };
  for (const b of look.blocks ?? []) {
    // A chimney over the room would stand in the middle of it.
    if (b.z === 'roof' && !scene.whole && b.x < 0 && b.y < 0 && b.x + b.w > -LONG && b.y + b.d > -scene.depth) continue;
    const id = next++;
    const c = ink(b.color);
    if (b.each !== undefined) {
      for (let s = b.each; s < (b.to ?? storeysOf(scene)); s++) box(next++, b.x, b.y, s * STOREY + Number(b.z ?? 0), b.w, b.d, b.h, c, false, true);
      continue;
    }
    box(id, b.x, b.y, b.z === 'roof' ? roofAt(b.x + b.w / 2, b.y + b.d / 2) : (b.z ?? 0), b.w, b.d, b.h, c, false, true);
  }
  for (const [X, Y, run] of look.lot.benches ?? []) {
    const id = next++;
    const [w, d] = run === 'x' ? [18, 6] : [6, 18];
    box(id, X, Y, 4, w, d, 2, G.bench, false, true);
    box(id, X, Y, 6, run === 'x' ? w : 2, run === 'x' ? 2 : d, 6, G.bench, false, true);
    box(id, X + 1, Y + 1, 0, 3, 3, 4, G.pole);
    box(id, X + w - 4, Y + d - 4, 0, 3, 3, 4, G.pole);
  }
  const lit = scene.light !== 'day';
  for (const [X, Y] of look.lot.lamps ?? []) {
    const id = next++;
    box(id, X, Y, 0, 2, 2, 44, G.pole);
    box(id, X - 2, Y - 2, 44, 6, 6, 6, G.lamp, lit);
    box(id, X - 3, Y - 3, 50, 8, 8, 2, G.pole, false, true);
  }
  yield;

  // ---- the ink line round every thing
  const line = night ? ([14, 12, 34] as const) : INK;
  const edge = new Uint8Array(W * H);
  for (let py = 0; py < H; py++) {
    if (py % (SLICE * 4) === 0) yield;
    for (let px = 0; px < W; px++) {
      const p = py * W + px;
      const o = owner[p]!;
      if (o < 2) continue;
      const n = near[p]!;
      for (let k = 0; k < 4; k++) {
        const q = k === 0 ? (px > 0 ? p - 1 : -1) : k === 1 ? (px < W - 1 ? p + 1 : -1) : k === 2 ? p - W : p + W;
        if (q < 0 || q >= W * H) continue;
        const drop = n - near[q]!;
        const same = owner[q] === o;
        const wing = (o === 3 || o === 4) && (owner[q] === 3 || owner[q] === 4);
        // Within the building only a jump is an edge. The far side of a sloping roof falls away fast all the way, so there it takes a longer one.
        if (wing ? drop > (same && o === 4 ? 60 : 14) : !same && drop > 0) {
          edge[p] = 1;
          break;
        }
      }
    }
  }
  for (let p = 0; p < W * H; p++) {
    if (!edge[p]) continue;
    out[p * 4] = line[0];
    out[p * 4 + 1] = line[1];
    out[p * 4 + 2] = line[2];
  }
  if (lamps.length > 0) {
    const acc = new Float32Array(W * H);
    for (const p of lamps) {
      const gx = p % W;
      const gy = (p / W) | 0;
      if ((gx + gy) % 3) continue;
      for (let dy = -18; dy <= 18; dy++) for (let dx = -18; dx <= 18; dx++) {
        const X = gx + dx;
        const Y = gy + dy;
        const d = dx * dx + dy * dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H || d >= 324) continue;
        const q = Y * W + X;
        acc[q] = Math.max(acc[q]!, d < 49 ? 0.34 : d < 144 ? 0.2 : 0.1);
      }
    }
    const k = night ? 1 : 0.5;
    for (let p = 0; p < W * H; p++) {
      if (!acc[p] || !out[p * 4 + 3]) continue;
      out[p * 4]! += 255 * acc[p]! * k;
      out[p * 4 + 1]! += 220 * acc[p]! * k;
      out[p * 4 + 2]! += 78 * acc[p]! * k;
    }
  }
  farLine(scene, frame, out);
  return { w: W, h: H, data: out };
}

/** The trees of the lot, and the woods further out: one to a plot of open grass, the same ones every time. */
function treesOf(scene: Scene, frame: Frame, ox: number, oy: number): ReadonlyArray<readonly [number, number, number, (0 | 1)?]> {
  const { lot, wings } = scene.look;
  if (!lot.woods) return lot.trees;
  const out = [...lot.trees];
  const PLOT = 120;
  /** A tree this far under the picture still shows its top in it. */
  const BELOW = 130;
  // The corners of the picture, on the ground.
  const us = [-ox, frame.w - ox];
  const vs = [Math.max(0, frame.horizon) - oy, frame.h - oy + BELOW];
  const xs = us.flatMap((u) => vs.map((v) => v + u / 2));
  const ys = us.flatMap((u) => vs.map((v) => v - u / 2));
  const clear = (x: number, y: number, by: number): boolean => wings.every((w) => x < w.x0 - by || x > w.x1 + by || y < w.y0 - by || y > w.y1 + by);
  for (let gy = Math.floor(Math.min(...ys) / PLOT); gy <= Math.max(...ys) / PLOT; gy++) {
    for (let gx = Math.floor(Math.min(...xs) / PLOT); gx <= Math.max(...xs) / PLOT; gx++) {
      const h = scatter(gx, gy, 17);
      if (h % lot.woods) continue;
      const x = gx * PLOT + 20 + ((h >> 5) % 80);
      const y = gy * PLOT + 20 + ((h >> 12) % 80);
      const v = (x + y) / 2;
      // Not off the picture, not on a path, not in front of the open room, and not by a tree the lot has already.
      if (v < frame.horizon - oy + 14 || v > frame.h - oy + BELOW || Math.abs(x - y - (frame.w / 2 - ox)) > frame.w / 2 + 90) continue;
      if (!clear(x, y, 46)) continue;
      if (x - y > -190 && x - y < 230 && v > -20 && v < 200) continue;
      if ([[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]].some(([dx, dy]) => groundKind(lot, x + dx!, y + dy!).kind !== 'lawn')) continue;
      // Nor where its leaves would be behind a bus that goes by behind it, or over someone on a walk.
      if (lot.bus && (lot.bus.run === 'x' ? y : x) > lot.bus.at && (lot.bus.run === 'x' ? y : x) < lot.bus.at + 110) continue;
      if (lot.folk?.some((f) => (f.run === 'x' ? y : x) > f.at && (f.run === 'x' ? y : x) < f.at + 60)) continue;
      if (lot.trees.some((t) => Math.abs(t[0] - x) + Math.abs(t[1] - y) < 60)) continue;
      out.push([x, y, 0.9 + ((h >> 3) % 5) * 0.09, h % 5 === 0 ? 1 : 0]);
    }
  }
  return out.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
}

/** What stands along the horizon: far trees, or the town's roofs. */
function farLine(scene: Scene, frame: Frame, out: Uint8ClampedArray): void {
  const { w: W, ox } = frame;
  if (frame.horizon <= 0) return;
  const light = LIGHTS[scene.light];
  const sky = ink((scene.weather === 'clear' ? light.sky : light.dull)[3]!);
  const town = scene.look.lot.far === 'town';
  const c = mix(sky, ink(town ? '#4a5270' : '#3c6a50'), scene.light === 'night' ? 0.35 : 0.55);
  const tint = light.tint;
  for (let px = 0; px < W; px++) {
    let t = 0;
    const wx = px - ox;
    const cell = Math.floor(wx / 22);
    let window = false;
    if (town) {
      const lot = Math.floor(wx / 26);
      const h = scatter(lot, 5);
      t = 12 + (h % 34) + (h % 7 === 0 ? 34 : 0);
      if (mod(wx, 26) > 22) t = 8;
      window = mod(wx, 26) < 21 && mod(wx, 5) < 2;
    } else {
      for (let i = cell - 2; i <= cell + 2; i++) {
        const r = 15 + (scatter(i, 5) % 15);
        const d = r * r - (wx - i * 22 - (scatter(i, 6) % 14)) ** 2;
        if (d > 0) t = Math.max(t, Math.sqrt(d) + (scatter(i, 8) % 8));
      }
    }
    const top = Math.floor(frame.horizon - t);
    for (let py = Math.max(0, top); py < Math.min(frame.horizon, frame.h); py++) {
      const o = (py * W + px) * 4;
      if (out[o + 3]) continue;
      const on = window && (py - top) % 7 > 2 && (py - top) % 7 < 5 && py < frame.horizon - 4 && scatter(Math.floor(wx / 5), Math.floor((py - frame.horizon) / 7), 3) % 3 === 0 && (scene.light === 'night' || scene.light === 'dusk');
      const rim = py === top && !town;
      const f = on ? G.lit : rim ? INK : c;
      const k = on || rim ? 1 : scene.light === 'night' ? 0.75 : 1;
      out[o] = f[0] * (on || rim ? 1 : (0.4 + tint[0] * 0.6) * k);
      out[o + 1] = f[1] * (on || rim ? 1 : (0.4 + tint[1] * 0.6) * k);
      out[o + 2] = f[2] * (on || rim ? 1 : (0.4 + tint[2] * 0.6) * k);
      out[o + 3] = 255;
    }
  }
}

/** Draw a scene in one go. */
export function draw(scene: Scene, frame: Frame): Picture {
  const steps = drawing(prepare(scene), frame);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
