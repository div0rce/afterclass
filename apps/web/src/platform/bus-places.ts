// apps/web — the ground and the far side of the road at each stop in Last Bus (docs/LAST_BUS.md §2), on
// the shared kit (`toon.ts`). One plain floor each, in its own color with its own marks, so a player
// knows where they are without reading, and nothing on it is taken for a person.
import type { BufferGeometry } from 'three';
import { bus } from '@quad/core';
import { BALL, BEAD, BOX, CONE, INK, PAPER, ROOF, TUBE, blot, join, patch, shape } from './toon';

export const S = 0.01;
export const WIDE = bus.WIDE * S;
export const DEEP = bus.DEEP * S;
export const KERB = -0.15;
const X = WIDE / 2;
/** How far past the crowd the floor goes. */
const EDGE = X + 1;
const LONG = DEEP + 3;

const ROAD = '#3a3763';
const ROAD_LINE = '#d9c46a';
const GLASS = '#ffe9b0';

export interface Place {
  readonly floor: string;
  readonly beyond: string;
  readonly sky: string;
  /** Marks on the floor. */
  marks(campus: string): BufferGeometry[];
  /** What stands across the road, its front at z = 0. */
  far(campus: string): BufferGeometry[];
}

const row = (n: number, each: (i: number) => BufferGeometry[]): BufferGeometry[] => Array.from({ length: n }, (_, i) => each(i)).flat();
/** Lines across the stop, `gap` apart. */
const across = (color: string, gap: number, thick: number, from = gap): BufferGeometry[] => row(Math.floor((LONG - from) / gap), (i) => [patch(color, -EDGE, from + i * gap, EDGE, from + i * gap + thick, 0.004)]);
/** Lines from the road to the bottom of the screen. */
const along = (color: string, xs: readonly number[], thick: number): BufferGeometry[] => xs.map((x) => patch(color, x - thick / 2, KERB + 0.3, x + thick / 2, LONG, 0.005));
const paper = (spots: ReadonlyArray<readonly [number, number, number]>, color = PAPER): BufferGeometry[] => spots.map(([x, z, turn]) => shape(BOX, color, [x, 0.012, z], [0.34, 0.01, 0.46], [0, turn, 0], false));

function front(wall: string, wide: number, high: number, x = 0): BufferGeometry[] {
  const out = [shape(BOX, wall, [x, high / 2, 0], [wide, high, 2]), shape(BOX, PAPER, [x, high, 0.05], [wide + 0.2, 0.16, 2.1])];
  const n = Math.max(1, Math.round(wide / 1.7));
  for (let i = 0; i < n; i += 1) for (let y = 1.1; y < high - 0.6; y += 1.35) out.push(shape(BOX, (i * 3 + Math.round(y)) % 4 ? GLASS : '#3a3763', [x + (i - (n - 1) / 2) * 1.7, y, 1.02], [0.8, 0.85, 0.08]));
  return out;
}
const columns = (wide: number, high: number, n: number): BufferGeometry[] => row(n, (i) => [shape(TUBE, PAPER, [(i - (n - 1) / 2) * (wide / n), high / 2, 1.4], [0.22, high, 0.22])]);
const trees = (xs: readonly number[], leaf: string): BufferGeometry[] => xs.flatMap((x) => [shape(TUBE, '#4b382b', [x, 0.8, 1], [0.15, 1.6, 0.15]), shape(BALL, leaf, [x, 2.2, 1], [1.1, 1.05, 1])]);
const mastLight = (x: number): BufferGeometry[] => [shape(TUBE, INK, [x, 2.8, 0], [0.1, 5.6, 0.1]), shape(BOX, INK, [x, 5.6, 0.1], [1.7, 0.9, 0.2]), ...[-0.5, 0, 0.5].map((k) => shape(BALL, '#fff6d8', [x + k, 5.6, 0.25], [0.2, 0.28, 0.1]))];

/** In the order of `bus.LINE`. */
export const PLACES: readonly Place[] = [
  // Library: flagstones.
  { floor: '#9a92c4', beyond: '#3f6f63', sky: '#f3a98c', marks: () => across('#8f87bb', 2.2, 0.06), far: () => [...front('#a2604a', 15, 4.4), ...columns(8, 3.4, 5), shape(ROOF, PAPER, [0, 4.9, 0.6], [8.6, 1, 2.6])] },
  // Dining hall: warm tile.
  { floor: '#d08a63', beyond: '#3f6f63', sky: '#ffc37a', marks: () => [...across('#c57f59', 1.8, 0.06), ...along('#c57f59', [-2.7, -0.9, 0.9, 2.7], 0.06)], far: (campus) => [...front('#8d4438', 13, 3.2), shape(BOX, campus, [0, 2.1, 1.7], [9, 0.14, 1.4], [0.35, 0, 0]), ...trees([-9, 9], '#2f6d52')] },
  // Gym: a court.
  { floor: '#2f8f8a', beyond: '#245f63', sky: '#8fd0e8', marks: () => [...along(PAPER, [-X + 0.3, X - 0.3], 0.1), patch(PAPER, -X + 0.3, DEEP / 2, X - 0.3, DEEP / 2 + 0.1, 0.005), blot(PAPER, 0, DEEP / 2, 1.5, 1.5, 0.006), blot('#2f8f8a', 0, DEEP / 2, 1.38, 1.38, 0.008)], far: () => [...front('#4a6a8d', 18, 3.6), shape(TUBE, '#37507a', [0, 3.5, -0.2], [1, 18, 1], [0, 0, Math.PI / 2])] },
  // Parking lot: wet tar and bays.
  { floor: '#4d5273', beyond: '#2f4a50', sky: '#67718f', marks: () => row(5, (i) => [patch('#c9cde0', -EDGE, 2 + i * 2.5, -1.9, 2.1 + i * 2.5, 0.005), patch('#c9cde0', 1.9, 2 + i * 2.5, EDGE, 2.1 + i * 2.5, 0.005)]), far: () => row(5, (i) => [shape(BOX, ['#b3202a', '#e8e3d6', '#37507a', '#c98b3a', '#2f6d62'][i] as string, [(i - 2) * 3.4, 0.7, 0.4], [2.7, 0.7, 1.4]), shape(BOX, '#a9c9e8', [(i - 2) * 3.4 - 0.1, 1.25, 0.4], [1.5, 0.5, 1.2])]) },
  // Bike path: a green lane where the scooters are.
  { floor: '#a9b583', beyond: '#4b8a5b', sky: '#a8dcf0', marks: () => [patch('#3f9a72', -60, 2.2, 60, 8.3, 0.004), ...row(20, (i) => [patch(PAPER, -18 + i * 1.9, 5.2, -17 + i * 1.9, 5.3, 0.006)])], far: () => trees([-12, -8.4, -4.8, -1, 2.6, 6.4, 10, 13.5], '#3c8a5c') },
  // Lecture hall: sandstone.
  { floor: '#cbb38f', beyond: '#5c7a58', sky: '#f4d6a0', marks: () => across('#bfa683', 1.5, 0.07), far: () => [...front('#7a5a4a', 17, 5), shape(BOX, '#5a4a3a', [0, 1.1, 1.05], [2.4, 2.2, 0.1]), ...row(3, (i) => [shape(BOX, PAPER, [0, 0.12 + i * 0.16, 2 - i * 0.3], [5 - i * 0.6, 0.16, 0.5])])] },
  // Hill: grass, and a path up it.
  { floor: '#5fa267', beyond: '#3f7d52', sky: '#b7e3ea', marks: () => [patch('#d8c79a', -1.3, KERB + 0.3, 1.3, LONG, 0.004)], far: () => [shape(BALL, '#4b8a5b', [-6, -0.6, -3], [9, 4, 3]), shape(BALL, '#3f7d52', [6, -0.8, -3.5], [10, 4.6, 3]), ...trees([-10, -3, 5, 11], '#2f6d52')] },
  // Stadium: turf and yard lines.
  { floor: '#3f8f52', beyond: '#2c6a3e', sky: '#3a3f78', marks: (campus) => [...across('#e9f3ea', 2.2, 0.09), patch(campus, -EDGE, LONG - 2.2, EDGE, LONG, 0.006)], far: (campus) => [...row(5, (i) => [shape(BOX, i % 2 ? '#c9ccd8' : campus, [0, 0.5 + i * 0.75, -i * 0.5], [22, 0.75, 0.7])]), ...mastLight(-7.5), ...mastLight(7.5)] },
  // Station: a platform with its yellow strip.
  { floor: '#8d93a6', beyond: '#3d4560', sky: '#54608f', marks: () => [patch('#e8b93a', -60, 0.5, 60, 1.05, 0.005), ...across('#838a9e', 2.6, 0.06, 2.6)], far: () => [shape(BOX, '#37507a', [0, 3.3, 0.6], [24, 0.2, 3]), ...row(6, (i) => [shape(TUBE, INK, [(i - 2.5) * 4, 1.6, 1.2], [0.1, 3.2, 0.1])]), shape(BOX, '#6a4bbd', [0, 1.6, -0.4], [24, 2.2, 0.2])] },
  // Dorms: brick, at night, wet.
  { floor: '#8a4b52', beyond: '#28483f', sky: '#2a2850', marks: () => [...across('#7e434b', 1.3, 0.06), ...along('#7e434b', [-2.4, 0, 2.4], 0.06)], far: () => [-10, -3.4, 3.2, 9.8].flatMap((x, i) => front(i % 2 ? '#8d4438' : '#6f4a6b', 6, 5.4 + (i % 2) * 0.8, x)) },
  // Finals: everybody's notes are on the floor.
  { floor: '#35406f', beyond: '#222a4d', sky: '#1d2145', marks: () => paper([[-2.7, 1.8, 0.4], [2.2, 3.1, 1.2], [-0.6, 5.2, 2.1], [3, 7.2, 0.2], [-3, 8.1, 1.8], [1.2, 9.6, 0.9], [-1.6, 11.4, 2.6], [2.7, 12, 1.5]], '#a9b3dc'), far: () => [...front('#4a4470', 20, 4.6), shape(BOX, '#6b64a0', [0, 5.6, 0], [2, 2.4, 1.8]), shape(TUBE, GLASS, [0, 5.8, 0.95], [0.6, 0.1, 0.6], [Math.PI / 2, 0, 0]), shape(CONE, '#4a4470', [0, 7.4, 0], [1.5, 1.4, 1.5])] },
  // Last stop.
  { floor: '#4a2f63', beyond: '#241a3d', sky: '#17122e', marks: (campus) => [...across('#54386f', 2, 0.07), ...along('#ffcf40', [-X - 0.2, X + 0.2], 0.12), patch(campus, -1.2, 1, 1.2, LONG, 0.004)], far: (campus) => [...front('#3a2a4a', 22, 3.8), ...row(13, (i) => [shape(BEAD, i % 2 ? '#ffcf40' : campus, [(i - 6) * 1.5, 3.3 - (i % 3) * 0.14, 1.3], 0.2)])] },
];

/** Everything flat at a stop: the lawn or street round it, the road, the floor and its marks. */
export function groundOf(at: Place, campus: string): BufferGeometry {
  const parts = [
    patch(at.beyond, -60, -40, 60, 60, -0.06),
    patch(ROAD, -60, -6.2, 60, KERB, -0.04),
    patch('#c9c2de', -60, KERB, 60, KERB + 0.24, 0.002),
    patch(at.floor, -EDGE, KERB + 0.24, EDGE, LONG, 0),
    ...row(24, (i) => [patch(ROAD_LINE, -30 + i * 2.6, -5.5, -28.7 + i * 2.6, -5.3, -0.03)]),
    ...at.marks(campus),
  ];
  return join(parts);
}

/** Everything that stands: across the road, and one shelter at the side to say this is a stop. */
export function standingOf(at: Place, campus: string): BufferGeometry {
  const parts = at.far(campus);
  for (const p of parts) p.translate(0, 0, -9.6);
  const x = -EDGE - 0.7;
  for (const z of [3.9, 6.3]) parts.push(shape(BOX, INK, [x - 0.45, 1.1, z], [0.08, 2.2, 0.08]));
  parts.push(shape(BOX, '#a9c9e8', [x - 0.45, 1.2, 5.1], [0.04, 1.5, 2.3]), shape(BOX, campus, [x, 2.26, 5.1], [1.4, 0.14, 2.9]), shape(BOX, '#8a5630', [x - 0.1, 0.5, 5.1], [0.42, 0.08, 1.8]));
  return join(parts);
}
