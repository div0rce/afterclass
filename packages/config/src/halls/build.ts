// @quad/config — the parts halls are put together from (docs/ROOM.md §2b). A hall is written from what
// its building looks like from outside: how many storeys, the wall, the shape of a window, the roof and
// what it stands on. It is a cartoon of the building: sizes are the room's, not measured, and nothing
// on it is a sign, a logo or a word.
import type { hall } from '@quad/core';

export const wall = (kind: hall.Wall['kind'], color: string, light: string, dark: string, line: string): hall.Wall => ({ kind, color, light, dark, line });

export const WALLS = {
  red: wall('brick', '#b5503d', '#c5634c', '#9c4232', '#8a3a2b'),
  orange: wall('brick', '#c0603f', '#cf7350', '#aa5136', '#97452d'),
  deep: wall('brick', '#8f4336', '#a05144', '#7b372c', '#6b2e25'),
  dark: wall('brick', '#7a4238', '#8b5045', '#67362e', '#582d27'),
  brown: wall('brick', '#86594a', '#97695a', '#73493c', '#643f34'),
  umber: wall('brick', '#6d5149', '#7d6057', '#5c433c', '#4e3832'),
  tan: wall('brick', '#b08a68', '#c09b78', '#9b7757', '#876649'),
  suite: wall('block', '#ad5545', '#bd6554', '#97473a', '#c08a78'),
  cream: wall('panel', '#eee6d2', '#f6efde', '#e2d8c0', '#cdc2a8'),
  ivory: wall('panel', '#e9e4d8', '#f3efe5', '#dbd5c6', '#bfb8a8'),
  white: wall('panel', '#ece9e2', '#f6f4ee', '#dedad0', '#c6c2b8'),
  lime: wall('block', '#ebe1c6', '#f3ebd5', '#ddd2b3', '#d8cdb0'),
  stone: wall('block', '#d8cfbd', '#e4dccc', '#c8bfab', '#bdb39f'),
  sand: wall('block', '#cdb48c', '#d9c29d', '#bda47c', '#ae966f'),
  charcoal: wall('panel', '#464a57', '#525766', '#3b3f4b', '#2f323d'),
  slate: wall('panel', '#6b7280', '#78808f', '#5d6472', '#4d5360'),
  ochre: wall('panel', '#c08a4b', '#cf9a5b', '#ad7a3f', '#8f6432'),
  clapboard: wall('siding', '#8fb0ad', '#a0bfbc', '#7c9d9a', '#688886'),
  copper: wall('siding', '#bd6a42', '#cc7b52', '#a95c37', '#8f4b2c'),
  salmon: wall('smooth', '#c65f50', '#cd6a5b', '#c65f50', '#a94e41'),
  paint: wall('smooth', '#cf6243', '#d76e4f', '#cf6243', '#b05237'),
  clay: wall('smooth', '#c37a5a', '#cb8566', '#c37a5a', '#a76548'),
  rose: wall('smooth', '#b24f4c', '#bb5a57', '#b24f4c', '#983f3d'),
  mauve: wall('panel', '#c4a79c', '#d0b5aa', '#b6988d', '#a08478'),
  glass: wall('glass', '#56607a', '#56607a', '#56607a', '#3a3f4f'),
} as const;

const STONE = '#ddd3bd';
const WHITE = '#f1efe6';
const NIGHT = '#3a3f4f';

export const win = (gap: number, w: number, h: number, sill: number, panes: hall.Windows['panes'], frame: string = WHITE, more: Partial<hall.Windows> = {}): hall.Windows => ({ gap, w, h, sill, panes, frame, ...more });
export const skin = (w: hall.Wall, windows?: hall.Windows, more: Omit<hall.Skin, 'wall' | 'windows'> = {}): hall.Skin => ({ wall: w, ...(windows ? { windows } : {}), ...more });
export { STONE, WHITE, NIGHT };

export const FLAT = (color = '#9b948d', edge = '#ddd3bd', lip = 10): hall.HallLook['roof'] => ({ color, line: '#857f78', edge, lip });
export const SLATE = (more: Partial<hall.HallLook['roof']> = {}): hall.HallLook['roof'] => ({ color: '#5e6f82', line: '#4f5f71', edge: '#ebe1c6', pitch: 0.8, ...more });

type Strip = hall.Lot['strips'][number];
const walk = (run: 'x' | 'y', at: number, w = 22, from?: number, to?: number): Strip => ({ run, at, w, kind: 'path', ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) });
const road = (run: 'x' | 'y', at: number, w = 58): Strip[] => [{ run, at: at - 22, w: w + 44, kind: 'path' }, { run, at, w, kind: 'road' }];

/** Beds of shrubs along both walls by the near corner. */
export const hedge = (left: number, right: number, r = 11): NonNullable<hall.Lot['shrubs']> => [
  ...Array.from({ length: left }, (_, i): readonly [number, number, number] => [-14 - i * 25, 15, r]),
  ...Array.from({ length: right }, (_, i): readonly [number, number, number] => [15, -14 - i * 21, r]),
];

type LotMore = Partial<hall.Lot> & { readonly plus?: readonly Strip[] };
const lot = (base: hall.Lot, { plus, ...more }: LotMore): hall.Lot => ({ ...base, ...more, strips: [...base.strips, ...(plus ?? [])] });

/** On a lawn crossed by walks. */
export const lawn = (more: LotMore = {}): hall.Lot =>
  lot(
    {
      strips: [walk('y', 40, 26), walk('x', 118, 26)],
      trees: [[98, -96, 1.1], [-86, 82, 1, 1], [96, 56, 1.15, 1], [118, 190, 1.2], [-170, 200, 1.15, 1], [210, -190, 1.2, 1], [-40, 190, 1]],
      lamps: [[78, 104], [78, -60], [-120, 104]],
      benches: [[74, 20, 'y'], [-60, 150, 'x']],
      shrubs: hedge(5, 4),
      woods: 2,
      far: 'trees',
    },
    more,
  );

/** On a street along its right face, with a walk round the corner. */
export const street = (more: LotMore = {}): hall.Lot =>
  lot(
    {
      strips: [walk('x', 96, 24), ...road('y', 72)],
      trees: [[34, -60, 0.95, 1], [32, 44, 0.95], [-70, 60, 1, 1], [178, -120, 1.1], [180, 70, 1.15, 1], [-190, 70, 1.05], [-20, 190, 1.1, 1], [180, 230, 1.1]],
      lamps: [[44, 0], [44, -170], [44, 170], [158, -30]],
      benches: [[-40, 124, 'x']],
      shrubs: hedge(4, 0),
      woods: 4,
      far: 'trees',
    },
    more,
  );

/** On a corner in town: a street on each side, paving to the wall, a park over the road. */
export const corner = (more: LotMore = {}): hall.Lot =>
  lot(
    {
      strips: [{ run: 'x', at: -490, w: 550, kind: 'path', from: -490, to: 60 }, ...road('x', -560, 50), ...road('y', -560, 50), ...road('x', 60, 62), ...road('y', 60, 62), { run: 'x', at: 60, w: 62, kind: 'road', from: 60, to: 122 }],
      trees: [[34, -110, 0.7], [34, -230, 0.7], [-110, 34, 0.7], [-230, 34, 0.7], [150, 150, 0.95, 1], [230, 180, 1.05], [170, -70, 0.9, 1], [-60, 170, 0.9, 1]],
      lamps: [[44, 44], [44, -170], [-170, 44], [136, 136]],
      shrubs: [],
      woods: 2,
      far: 'town',
    },
    more,
  );

/** On a street in front with the river behind. */
export const riverside = (more: LotMore = {}): hall.Lot =>
  lot(
    {
      strips: [{ run: 'x', at: -520, w: 290, kind: 'river' }, walk('y', 26, 18), ...road('x', 78)],
      trees: [[74, -70, 1.1], [70, 26, 0.95, 1], [-70, 38, 0.95, 1], [-200, 38, 1], [40, 190, 1.1], [-120, 190, 1.05, 1], [180, 180, 1.2], [140, -200, 1.2]],
      lamps: [[50, 48], [-130, 50], [-20, 160]],
      shrubs: hedge(5, 0, 10),
      woods: 2,
      far: 'trees',
    },
    more,
  );

/** In the trees. */
export const woods = (more: LotMore = {}): hall.Lot =>
  lot(
    {
      strips: [walk('y', 44, 22), walk('x', 132, 20, -4000, 66)],
      trees: [[92, -60, 1.25], [90, 30, 1.15], [-60, 66, 1.05], [-150, 80, 1.2], [110, 110, 1.3], [-50, 190, 1.2], [180, -150, 1.3], [24, 178, 1.15, 1], [-230, 170, 1.25]],
      lamps: [[34, 100], [34, -90]],
      shrubs: hedge(3, 3, 10),
      woods: 1,
      far: 'trees',
    },
    more,
  );

/** Two wings: the one the room is in, along the right, and one further back along the left. */
export const ell = (left: number, right: number, deep = 170, back: hall.Wing | null = null): hall.Wing[] => [
  { x0: -deep, y0: -right, x1: 0, y1: 0 },
  ...(back ? [back] : [{ x0: -left, y0: -deep, x1: -deep + 6, y1: 0 }]),
];
export const bar = (left: number, right: number, more: Partial<hall.Wing> = {}): hall.Wing[] => [{ x0: -left, y0: -right, x1: 0, y1: 0, ...more }];
export const unit = (x: number, y: number, w = 44, d = 34, h = 18, color = '#b9c0c6'): hall.Block => ({ x, y, w, d, h, z: 'roof', color });
