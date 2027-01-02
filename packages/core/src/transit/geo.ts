// @quad/core — transit: distances and where along its road a bus is. A campus is small enough to be flat.
import type { LatLon, Line, Network, Place, Stop } from './types.js';

const RAD = Math.PI / 180;
const EARTH = 6_371_000;

/** Meters east and north of `from`. */
const flat = (from: LatLon, to: LatLon): readonly [number, number] => [(to[1] - from[1]) * RAD * EARTH * Math.cos(from[0] * RAD), (to[0] - from[0]) * RAD * EARTH];

export function meters(a: LatLon, b: LatLon): number {
  const [x, y] = flat(a, b);
  return Math.hypot(x, y);
}

/** Seconds to walk between two points: 1.3 m a second, and a path is about a quarter longer than the straight line. */
export const WALK_MPS = 1.3;
const BENDS = 1.25;
export const walkSecs = (a: LatLon, b: LatLon): number => Math.round((meters(a, b) * BENDS) / WALK_MPS);

/** A line laid out in meters: where each point of its road and each stop falls along it. */
export interface Track {
  readonly line: Line;
  readonly points: readonly LatLon[];
  readonly marks: readonly number[];
  /** Meters from the start to each stop. */
  readonly stops: readonly number[];
  readonly length: number;
}

interface Hit {
  readonly along: number;
  readonly off: number;
}

function hits(points: readonly LatLon[], marks: readonly number[], at: LatLon): Hit[] {
  const out: Hit[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const [bx, by] = flat(a, points[i + 1]!);
    const [px, py] = flat(a, at);
    const len2 = bx * bx + by * by;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
    out.push({ along: marks[i]! + t * Math.sqrt(len2), off: Math.hypot(px - t * bx, py - t * by) });
  }
  return out;
}

export function lay(line: Line, stops: ReadonlyMap<string, Stop>): Track {
  const at = line.stops.map((id) => stops.get(id)!.at);
  const given = line.path && line.path.length > 1 ? line.path : at;
  const points = line.loop && meters(given[0]!, given[given.length - 1]!) > 1 ? [...given, given[0]!] : given;
  const marks = [0];
  for (let i = 1; i < points.length; i++) marks.push(marks[i - 1]! + meters(points[i - 1]!, points[i]!));
  const length = marks[marks.length - 1]!;
  // Each stop is looked for after the one before it, since a road can be driven twice in one loop.
  const along: number[] = [];
  for (let i = 0; i < at.length; i++) {
    const after = i === 0 ? 0 : along[i - 1]! + 1;
    const near = hits(points, marks, at[i]!).filter((h) => h.along >= after || i === 0);
    const best = near.length ? Math.min(...near.map((h) => h.off)) : 0;
    along.push(i === 0 ? 0 : (near.find((h) => h.off <= best + 25)?.along ?? after));
  }
  return { line, points, marks, stops: along, length };
}

/** Degrees clockwise from north, from one point to another. */
export function bearing(a: LatLon, b: LatLon): number {
  const [x, y] = flat(a, b);
  return Math.round(((Math.atan2(x, y) / RAD) + 360) % 360);
}

/** Two headings within this of each other are the same way down a road. */
const SAME_WAY = 75;
const apart = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

/**
 * Where on the track a point is. A road driven both ways in one loop passes it twice: the way the bus is
 * `going` tells which, and else the spot soonest after `last`. `sure` is false when neither could tell.
 */
export function locate(track: Track, at: LatLon, last?: number, going?: number): (Hit & { readonly sure: boolean }) | null {
  const all = hits(track.points, track.marks, at);
  if (all.length === 0) return null;
  const best = Math.min(...all.map((h) => h.off));
  // At a bend two pieces of one pass are both near: only the nearer counts.
  const between = (a: number, b: number): number => (track.line.loop ? Math.min(Math.abs(a - b), track.length - Math.abs(a - b)) : Math.abs(a - b));
  const passes = all.filter((h, i) => h.off <= best + 20 && !all.some((o, k) => (o.off < h.off || (o.off === h.off && k < i)) && between(o.along, h.along) < 150));
  const same = going === undefined ? passes : passes.filter((h) => apart(headingAt(track, h.along - 8), going) <= SAME_WAY || apart(headingAt(track, h.along + 8), going) <= SAME_WAY);
  const close = same.length > 0 ? same : passes;
  const sure = close.length === 1;
  if (last === undefined) return { ...close.reduce((a, b) => (b.off < a.off ? b : a)), sure };
  const ahead = (h: Hit): number => {
    const d = h.along - last;
    if (!track.line.loop) return Math.abs(d);
    const wrapped = ((d % track.length) + track.length) % track.length;
    // A little backwards is a shaky fix, not almost a whole lap forward.
    return Math.min(wrapped, track.length - wrapped + 200);
  };
  return { ...close.reduce((a, b) => (ahead(b) < ahead(a) ? b : a)), sure };
}

/** The point `along` meters down the track. */
export function pointAt(track: Track, along: number): LatLon {
  const m = track.line.loop ? ((along % track.length) + track.length) % track.length : Math.max(0, Math.min(track.length, along));
  let i = 0;
  while (i + 2 < track.marks.length && track.marks[i + 1]! < m) i++;
  const a = track.points[i]!;
  const b = track.points[i + 1] ?? a;
  const gap = (track.marks[i + 1] ?? track.marks[i]!) - track.marks[i]!;
  const t = gap === 0 ? 0 : (m - track.marks[i]!) / gap;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Degrees clockwise from north, for a bus drawn nose first. */
export function headingAt(track: Track, along: number): number {
  return bearing(pointAt(track, along), pointAt(track, along + 15));
}

/** How near a friend has to be to a spot to be shown at it, and how far a campus reaches past its stops. */
export const SPOT_M = 140;
const ZONE_M = 900;

/**
 * What may be said about where somebody is: a public spot, or only the part of campus. Nearest to a
 * home, it is only the part of campus, so nobody is ever shown at where anyone lives. Null off campus.
 * It runs on the phone: the server is sent the answer and never the point (docs/BUSES.md §8).
 */
export function spotNear(net: Pick<Network, 'places' | 'stops'>, at: LatLon): { readonly spot: string | null; readonly zone: string } | null {
  let near: Place | null = null;
  let gap = Infinity;
  for (const p of net.places) {
    const d = meters(at, p.at);
    if (d < gap) [near, gap] = [p, d];
  }
  if (near && near.kind !== 'home' && gap <= SPOT_M) return { spot: near.id, zone: near.zone };
  if (near && gap <= ZONE_M) return { spot: null, zone: near.zone };
  return null;
}
