// apps/api — furniture drawn corner-on (docs/ROOM.md §2, §3).
//
// A piece of furniture is a handful of solids on its floor tiles: boxes, cans and balls. `iso` looks at
// them from the room's one angle, a tile a diamond 32 room cells wide and 16 high, two cells of the
// drawing to one of the room, and paints what shows. Everything in the room is lit alike: the light
// comes from the upper left, so a top is bright, the face to the left is in the light and the face to
// the right is in shade; a curved side goes from one to the other in steps, and a part that stands
// between another and the light throws a hard shadow on it. An ink line goes round the whole.
//
// A piece is drawn four times, once for each way it can face (docs/ROOM.md §5): the eye and the light go
// round it a quarter at a time, so a turned piece shows its real other sides, back included, and the
// light still comes from the upper left.
//
// Lengths are in sixteenths of a tile: x runs along the long wall, y toward the front, z up.
import { art } from '@quad/core';

/** A lamp in a drawing: where in it, in its own cells, how far it reaches, and the color of its light. */
export type Light = art.Light;

/** Five shades of one color, from the brightest edge to the deepest crease. */
export type Ramp = readonly [string, string, string, string, string];
export type Shades = Readonly<Record<string, Ramp>>;

/** The side of a solid that shows, named as the piece is sold (turn 0): `front` faces the front left, `side` the front right. */
export type Face = 'top' | 'front' | 'side' | 'back' | 'far' | 'under';

/** Where a point of a face is: `u` from its left edge and `v` down from its top one, as seen from in front of that face, on a face `w` by `h`. */
export interface Spot {
  readonly face: Face;
  readonly u: number;
  readonly v: number;
  readonly w: number;
  readonly h: number;
}

/**
 * What a face is painted with, a point at a time: a number makes its own color that many shades darker
 * (or lighter, below zero), a name is another color in the same light, and `name:2` is one shade of a
 * color whatever the light (a lit screen). Undefined leaves it as it is.
 */
export type Paint = (at: Spot) => string | number | undefined;

export interface Solid {
  readonly form: 'box' | 'can' | 'ball';
  /** Its back bottom corner, and how far it runs across, deep and up. */
  readonly at: readonly [x: number, y: number, z: number];
  readonly size: readonly [across: number, deep: number, up: number];
  readonly ink: string;
  /** A box: how far its edges are rounded. */
  readonly round?: number;
  /** A can: how wide its top is, against its bottom. */
  readonly top?: number;
  /** A can: the way it lies; standing when left out. */
  readonly along?: 'x' | 'y';
  readonly paint?: Paint;
}

type Extra = Pick<Solid, 'round' | 'top' | 'along' | 'paint'>;
type Make = (x: number, y: number, z: number, across: number, deep: number, up: number, ink: string, extra?: Extra) => Solid;
const make = (form: Solid['form']): Make => (x, y, z, across, deep, up, ink, extra = {}) => ({ form, at: [x, y, z], size: [across, deep, up], ink, ...extra });
export const box = make('box');
export const can = make('can');
export const ball = make('ball');

export const INK = '#0b0d1c';
/** Cells of a drawing to one of the room. */
export const FINE = 2;

type Vec = readonly [number, number, number];
/** Toward the light: up, to the left of the screen and a little to the front. */
export const LIGHT: Vec = (() => {
  const v = [-0.34, 0.42, 0.9];
  const n = Math.hypot(...v);
  return [v[0]! / n, v[1]! / n, v[2]! / n];
})();

const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** One quarter turn, counter-clockwise seen from above, and the way back: a direction in the room, and in the piece. */
const spin = (v: Vec): Vec => [v[1], -v[0], v[2]];
const unspin = (v: Vec): Vec => [-v[1], v[0], v[2]];
const times = <T>(n: number, f: (v: T) => T, v: T): T => (n <= 0 ? v : times(n - 1, f, f(v)));

/** A flat side of a solid: everything on it or behind it has `dot(n, p) <= d`. */
interface Plane {
  readonly n: Vec;
  readonly d: number;
}
/** A curved one: a circle of a radius that may change along its axis, stretched to fit its box. */
interface Built {
  readonly solid: Solid;
  readonly planes: readonly Plane[];
  readonly lo: Vec;
  readonly hi: Vec;
  /** Its middle and half its size, and the way a can lies (-1 for a ball), for the curved part. */
  readonly mid: Vec;
  readonly half: Vec;
  readonly axis: number;
}

const axisOf = ({ form, along }: Solid): number => (form === 'ball' ? -1 : along === 'x' ? 0 : along === 'y' ? 1 : 2);

function planesOf(solid: Solid): Plane[] {
  const { form, at: [x, y, z], size: [w, d, h], round = 0 } = solid;
  const lo: Vec = [x, y, z];
  const hi: Vec = [x + w, y + d, z + h];
  if (form === 'ball') return [];
  if (form === 'can') {
    const axis = axisOf(solid);
    const n = [0, 1, 2].map((i) => (i === axis ? 1 : 0)) as unknown as Vec;
    return [
      { n, d: hi[axis]! },
      { n: [-n[0], -n[1], -n[2]], d: -lo[axis]! },
    ];
  }
  const planes: Plane[] = [];
  const sides = [0, 1, 2].flatMap((axis) => [1, -1].map((sign) => ({ axis, sign, edge: sign > 0 ? hi[axis]! : -lo[axis]! })));
  for (const s of sides) {
    const n: [number, number, number] = [0, 0, 0];
    n[s.axis] = s.sign;
    planes.push({ n, d: s.edge });
  }
  if (round > 0) {
    // Every edge is cut three times on its way round, which at this size reads as a curve.
    for (const a of sides) {
      for (const b of sides) {
        if (b.axis <= a.axis) continue;
        for (const deg of [22.5, 45, 67.5]) {
          const c = Math.cos((deg * Math.PI) / 180);
          const s = Math.sin((deg * Math.PI) / 180);
          const n: [number, number, number] = [0, 0, 0];
          n[a.axis] = a.sign * c;
          n[b.axis] = b.sign * s;
          planes.push({ n, d: c * (a.edge - round) + s * (b.edge - round) + round });
        }
      }
    }
  }
  return planes;
}

const build = (solid: Solid): Built => {
  const [x, y, z] = solid.at;
  const [w, d, h] = solid.size;
  return { solid, planes: planesOf(solid), lo: [x, y, z], hi: [x + w, y + d, z + h], mid: [x + w / 2, y + d / 2, z + h / 2], half: [w / 2, d / 2, h / 2], axis: axisOf(solid) };
};

interface Pass {
  readonly from: number;
  readonly to: number;
  /** The way out of the solid at `to`, or null where that is on its curved side. */
  readonly out: Vec | null;
}

/** Where a line through a solid goes in and comes out, or null when it misses. */
function through({ solid, planes, lo, hi, mid, half, axis }: Built, p: Vec, d: Vec): Pass | null {
  let from = -Infinity;
  let to = Infinity;
  let out: Vec | null = null;
  for (const plane of planes) {
    const toward = dot(plane.n, d);
    const left = plane.d - dot(plane.n, p);
    if (Math.abs(toward) < 1e-9) {
      if (left < 0) return null;
    } else if (toward > 0) {
      const t = left / toward;
      if (t < to) {
        to = t;
        out = plane.n;
      }
    } else from = Math.max(from, left / toward);
    if (from >= to) return null;
  }
  if (solid.form === 'box') return { from, to, out };
  // The round part: q(t) = |(p + t d - c) / r|^2 - (how wide it is there)^2 <= 0.
  let A = 0;
  let B = 0;
  let C = 0;
  for (let i = 0; i < 3; i++) {
    if (i === axis) continue;
    const at = (p[i]! - mid[i]!) / half[i]!;
    const by = d[i]! / half[i]!;
    A += by * by;
    B += 2 * at * by;
    C += at * at;
  }
  if (axis < 0) C -= 1;
  else {
    const grow = ((solid.top ?? 1) - 1) / (hi[axis]! - lo[axis]!);
    const wide = 1 + grow * (p[axis]! - lo[axis]!);
    const by = grow * d[axis]!;
    A -= by * by;
    B -= 2 * wide * by;
    C -= wide * wide;
  }
  if (Math.abs(A) < 1e-9) return C <= 0 ? { from, to, out } : null;
  const root = B * B - 4 * A * C;
  if (root <= 0) return null;
  const near = (-B - Math.sqrt(root)) / (2 * A);
  const far = (-B + Math.sqrt(root)) / (2 * A);
  from = Math.max(from, near);
  if (far < to) {
    to = far;
    out = null;
  }
  return from < to ? { from, to, out } : null;
}

/** Cells of a drawing, from the first to just past the last. */
interface Span {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** The way out of the curved side of a can or a ball, at a point on it. */
function curve({ solid, lo, hi, mid, half, axis }: Built, p: Vec): Vec {
  const n: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) if (i !== axis) n[i] = (p[i]! - mid[i]!) / (half[i]! * half[i]!);
  if (axis >= 0) {
    const grow = ((solid.top ?? 1) - 1) / (hi[axis]! - lo[axis]!);
    n[axis] = -(1 + grow * (p[axis]! - lo[axis]!)) * grow;
  }
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

function faceOf(n: Vec): Face {
  const [x, y, z] = n;
  if (Math.abs(z) >= Math.max(Math.abs(x), Math.abs(y)) - 1e-6) return z > 0 ? 'top' : 'under';
  if (Math.abs(y) >= Math.abs(x)) return y > 0 ? 'front' : 'back';
  return x > 0 ? 'side' : 'far';
}

function spotOf(face: Face, p: Vec, { lo, hi }: Built): Spot {
  const [w, d, h] = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const v = hi[2] - p[2];
  switch (face) {
    case 'front':
      return { face, u: p[0] - lo[0], v, w, h };
    case 'back':
      return { face, u: hi[0] - p[0], v, w, h };
    case 'side':
      return { face, u: hi[1] - p[1], v, w: d, h };
    case 'far':
      return { face, u: p[1] - lo[1], v, w: d, h };
    default:
      return { face, u: p[0] - lo[0], v: p[1] - lo[1], w, h: d };
  }
}

/** How a surface facing `n` is lit, in shades: 0 is only for an edge or a curve that faces the light. */
function shadeOf(n: Vec, light: Vec): number {
  const lit = dot(n, light);
  return lit > 0.965 ? 0 : lit > 0.6 ? 1 : lit > 0.12 ? 2 : 3;
}

const apart = (a: string, b: string): number => [1, 3, 5].reduce((sum, i) => sum + (parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) ** 2, 0);

/** The colors of a drawing, at most as many as one can name: past that, the rarest gives way in `cells` to the one most like it. */
export function fewer(cells: (string | null)[][]): string[] {
  const used = new Map<string, number>();
  for (const c of cells.flat()) if (c !== null) used.set(c, (used.get(c) ?? 0) + 1);
  while (used.size > art.FINE_PALETTE) {
    const [rare, n] = [...used].reduce((a, b) => (b[1] < a[1] ? b : a));
    used.delete(rare);
    const like = [...used.keys()].reduce((a, b) => (apart(rare, b) < apart(rare, a) ? b : a));
    used.set(like, used.get(like)! + n);
    for (const row of cells) row.forEach((c, x) => c === rare && (row[x] = like));
  }
  return [...used.keys()];
}

interface Cell {
  readonly of: number;
  readonly face: Face;
  /** How near the eye. */
  readonly near: number;
  readonly at: Vec;
  ink: string;
  shade: number;
  /** One shade of a color whatever the light. */
  readonly lit: boolean;
  /** On a curve, which has no edges to catch the light. */
  readonly curved: boolean;
}

/** What a piece is lit by, for the shadow it throws on the floor: higher than the light on its sides, so a tall piece does not darken half the room. */
const NOON: Vec = [-0.36, 0.44, 1.5];

/** A lamp in a piece: where, in sixteenths of a tile, how far it reaches in cells of the room, and its color. */
export interface Lamp {
  readonly at: Vec;
  readonly reach: number;
  readonly color: string;
}

/** A piece from all four sides: the drawing it is sold with, and its three turns. */
export function iso(foot: readonly [number, number], shades: Shades, solids: readonly Solid[], lamp?: Lamp): art.PixelArt {
  const built = solids.map(build);
  const height = Math.ceil(Math.max(...built.map((b) => b.hi[2])));
  const [first, ...turns] = [0, 1, 2, 3].map((turn) => draw(foot, height, shades, built, turn, lamp)) as [art.PixelView, art.PixelView, art.PixelView, art.PixelView];
  return { type: 'pixels', fine: FINE, ...first, turns };
}

function draw(sold: readonly [number, number], height: number, shades: Shades, built: readonly Built[], turn: number, lamp?: Lamp): art.PixelView {
  const foot: readonly [number, number] = turn % 2 === 1 ? [sold[1], sold[0]] : sold;
  const [across, deep] = foot;
  const w = (across + deep) * 16 * FINE;
  const h = ((across + deep) * 8 + height) * FINE;
  const eye = times<Vec>(turn, unspin, [1, 1, 1]);
  const light = times<Vec>(turn, unspin, LIGHT);
  // From a point of the room to one of the piece as it is sold: back round its footprint, a quarter at a time.
  const home = (p: Vec): Vec => {
    let q = p;
    for (let t = turn; t > 0; t--) q = [(t % 2 === 1 ? sold[0] : sold[1]) * 16 - q[1], q[0], q[2]];
    return q;
  };
  // A solid is only asked about the cells it can be in: the box round its eight corners on the page.
  const away = (p: Vec): Vec => {
    let q = p;
    for (let t = 1; t <= turn; t++) q = [q[1], (t % 2 === 1 ? sold[0] : sold[1]) * 16 - q[0], q[2]];
    return q;
  };
  const page = (p: Vec): readonly [number, number] => [(p[0] - p[1] + deep * 16) * FINE, ((p[0] + p[1]) / 2 - p[2] + height) * FINE];
  /** The cells a solid can show in, or, straight down the light, its shadow. */
  const span = (b: Built, down?: Vec): Span => {
    const corners = [b.lo[0], b.hi[0]].flatMap((x) => [b.lo[1], b.hi[1]].flatMap((y) => [b.lo[2], b.hi[2]].map((z): Vec => [x, y, z])));
    const at = corners.map((p) => page(away(down ? [p[0] - (down[0] / down[2]) * p[2], p[1] - (down[1] / down[2]) * p[2], 0] : p)));
    const [xs, ys] = [at.map((a) => a[0]), at.map((a) => a[1])];
    return { left: Math.floor(Math.min(...xs)), right: Math.ceil(Math.max(...xs)), top: Math.floor(Math.min(...ys)), bottom: Math.ceil(Math.max(...ys)) };
  };
  /** The point of the floor under the middle of a cell, as the piece is sold. */
  const under = (px: number, py: number): Vec => {
    const sx = (px + 0.5) / FINE - deep * 16;
    const sy = (py + 0.5) / FINE - height;
    return home([sy + sx / 2, sy - sx / 2, 0]);
  };
  const floor: readonly Vec[] = Array.from({ length: w * h }, (_, i) => under(i % w, Math.floor(i / w)));
  const hits: ({ readonly b: Built; readonly i: number; readonly pass: Pass } | null)[] = Array<null>(w * h).fill(null);
  built.forEach((b, i) => {
    const { left, right, top, bottom } = span(b);
    for (let py = Math.max(0, top); py < Math.min(h, bottom); py++) {
      for (let px = Math.max(0, left); px < Math.min(w, right); px++) {
        const pass = through(b, floor[py * w + px]!, eye);
        if (pass && pass.to > (hits[py * w + px]?.pass.to ?? -Infinity) + 1e-6) hits[py * w + px] = { b, i, pass };
      }
    }
  });
  const cells = Array.from({ length: h }, (_, py) => Array.from({ length: w }, (_, px) => { const hit = hits[py * w + px]; return hit ? cellOf(hit, floor[py * w + px]!) : null; }));

  function cellOf({ b, i, pass }: { readonly b: Built; readonly i: number; readonly pass: Pass }, p: Vec): Cell {
    const at: Vec = [p[0] + pass.to * eye[0], p[1] + pass.to * eye[1], p[2] + pass.to * eye[2]];
    const n = pass.out ?? curve(b, at);
    const face = faceOf(n);
    let shade = shadeOf(n, light);
    // A flat top is never the brightest shade: that is kept for its edge.
    if (shade < 3) {
      const off: Vec = [at[0] + n[0] * 0.05, at[1] + n[1] * 0.05, at[2] + n[2] * 0.05];
      if (built.some((other) => other !== b && (through(other, off, light)?.to ?? -1) > 0.3)) shade += 1;
    }
    const painted = b.solid.paint?.(spotOf(face, at, b));
    let ink = b.solid.ink;
    let lit = false;
    if (typeof painted === 'number') shade += painted;
    else if (painted) {
      const [name, fixed] = painted.split(':') as [string, string?];
      ink = name;
      if (fixed !== undefined) {
        shade = Number(fixed);
        lit = true;
      }
    }
    return { of: i, face, near: pass.to, at, ink, shade, lit, curved: pass.out === null };
  }

  const at = (x: number, y: number): Cell | null => cells[y]?.[x] ?? null;
  const facing = (c: Cell): Face => faceOf(times<Vec>(turn, spin, normalOf(c.face)));
  const shift: number[][] = cells.map((row, y) =>
    row.map((c, x) => {
      if (!c || c.lit) return 0;
      const below = at(x, y + 1);
      const right = at(x + 1, y);
      // The edge where a top meets a side catches the light.
      if (c.face === 'top' && !c.curved && below && below.of === c.of && below.face !== 'top') return -1;
      // Where something stands in front, or on top, the part behind it goes a shade down along the line.
      const nearer = [at(x - 1, y), right, at(x, y - 1), below].some((o) => o && o.of !== c.of && (o.near > c.near + 0.8 || (c.face === 'top' && o.at[2] > c.at[2] + 0.2)));
      if (nearer) return 1;
      if (!c.curved && facing(c) === 'front' && right && right.of === c.of && facing(right) === 'side') return -1;
      return 0;
    }),
  );
  const color = (c: Cell, by: number): string => {
    const ramp = shades[c.ink];
    if (!ramp) throw new Error(`no color ${c.ink}`);
    return ramp[Math.max(0, Math.min(4, c.shade + by))]!;
  };
  const painted = cells.map((row, y) =>
    row.map((c, x) => {
      if (!c) return null;
      if (!at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1)) return INK;
      return color(c, shift[y]![x]!);
    }),
  );
  const palette = fewer(painted);
  return { palette, rows: painted.map((row) => row.map((c) => (c === null ? '.' : palette.indexOf(c).toString(36))).join('')), foot: [across, deep], ...shadow(), ...(lamp ? { light: lit(lamp) } : {}) };

  function lit({ at: p, reach, color: tone }: Lamp): art.Light {
    const [x, y] = page(away(p));
    return { at: [Math.round(x), Math.round(y)], reach: reach * FINE, color: tone };
  }

  /** The shadow on the floor, where the piece does not hide it: cells of the same drawing, going past its right edge. */
  function shadow(): { shadow?: art.Shadow } {
    const sun = times<Vec>(turn, unspin, NOON);
    const seen = new Set<string>();
    const dark: [number, number][] = [];
    for (const b of built) {
      const { left, right, top, bottom } = span(b, sun);
      for (let py = top; py < bottom; py++) {
        for (let px = left; px < right; px++) {
          if (at(px, py) || seen.has(`${px},${py}`) || (through(b, under(px, py), sun)?.to ?? -1) <= 0) continue;
          seen.add(`${px},${py}`);
          dark.push([px, py]);
        }
      }
    }
    if (dark.length === 0) return {};
    const x0 = Math.min(...dark.map((d) => d[0]));
    const y0 = Math.min(...dark.map((d) => d[1]));
    const [wide, tall] = [Math.max(...dark.map((d) => d[0])) - x0 + 1, Math.max(...dark.map((d) => d[1])) - y0 + 1];
    const rows = Array.from({ length: tall }, () => Array<string>(wide).fill('.'));
    for (const [px, py] of dark) rows[py - y0]![px - x0] = '0';
    return { shadow: { at: [x0, y0], rows: rows.map((r) => r.join('')) } };
  }
}

const NORMAL: Readonly<Record<Face, Vec>> = { top: [0, 0, 1], under: [0, 0, -1], front: [0, 1, 0], back: [0, -1, 0], side: [1, 0, 0], far: [-1, 0, 0] };
const normalOf = (face: Face): Vec => NORMAL[face];
