// apps/web — the building of a player who has not said where they live, or would rather not
// (docs/ROOM.md §2b): a made-up brick hall on a made-up lawn, in the same hand as the real ones.
import type { hall } from '@quad/core';

const BRICK: hall.Wall = { kind: 'brick', color: '#9a4f5c', light: '#ab5f6b', dark: '#84414e', line: '#733744' };
const STONE: hall.Wall = { kind: 'block', color: '#e6dcc8', light: '#f0e8d8', dark: '#d8ccb4', line: '#cabda3' };
const SASH = { gap: 40, w: 20, h: 26, sill: 11, panes: 'four', frame: '#f1efe6' } as const;

export const PLAIN_HALL: hall.HallLook = {
  floors: 5,
  skins: {
    ground: { wall: STONE, windows: { ...SASH, h: 30, sill: 8 }, bands: [{ at: 44, h: 4, color: '#cabda3' }] },
    main: { wall: BRICK, windows: { ...SASH, head: '#e6dcc8', foot: '#e6dcc8' } },
  },
  ground: 'ground',
  main: 'main',
  wings: [
    { x0: -170, y0: -300, x1: 0, y1: 0 },
    { x0: -400, y0: -170, x1: -160, y1: -20 },
  ],
  roof: { color: '#8b8794', line: '#77737f', edge: '#e6dcc8', lip: 10 },
  features: [{ wing: 0, face: 1, at: 130, w: 30, h: 40, z: 0, kind: 'arch', color: '#f1efe6' }],
  blocks: [{ x: -110, y: -220, w: 44, d: 34, h: 18, z: 'roof', color: '#b9c0c6' }],
  lot: {
    strips: [
      { run: 'y', at: 40, w: 26, kind: 'path' },
      { run: 'x', at: 118, w: 26, kind: 'path' },
    ],
    trees: [[98, -96, 1.1], [-86, 82, 1, 1], [96, 56, 1.15, 1], [118, 190, 1.2], [-170, 200, 1.15, 1], [210, -190, 1.2, 1], [-40, 190, 1]],
    woods: 2,
    lamps: [[78, 104], [78, -60], [-120, 104]],
    benches: [[74, 20, 'y']],
    shrubs: [[-14, 15, 11], [-39, 15, 11], [-64, 15, 11], [-89, 15, 11], [-114, 15, 11], [15, -14, 11], [15, -35, 11], [15, -56, 11]],
    far: 'trees',
  },
};
