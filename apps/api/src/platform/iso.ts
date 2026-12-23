// apps/api — furniture drawn corner-on (docs/ROOM.md §2, §3).
//
// A piece of furniture is a handful of boxes on its floor tiles. `iso` looks at them from the room's
// one angle, a tile a diamond 32 cells wide and 16 high, and paints what shows: each box's top, its
// left face and its right face, the light from the top left, an ink line round the whole. The result
// is the same palette-indexed rows as every other drawing, with the footprint it stands on.
//
// Lengths are in sixteenths of a tile: x runs along the long wall, y toward the front, z up.
import type { art } from '@quad/core';

/** One box: where its back bottom corner is, how far it runs across, deep and up, and its colors. */
export type Box = readonly [x: number, y: number, z: number, across: number, deep: number, up: number, color: string];

/** The three faces of a color: top, left, right. A single color paints all three alike. */
export type Shades = Readonly<Record<string, readonly [string, string, string] | string>>;

const INK = '#0b0d1c';

export function iso(foot: readonly [number, number], shades: Shades, boxes: readonly Box[]): art.PixelArt {
  const [across, deep] = foot;
  const height = Math.max(...boxes.map((b) => b[2] + b[5]));
  const w = (across + deep) * 16;
  const h = (across + deep) * 8 + height;
  const left = deep * 16;
  const face = (color: string, side: 0 | 1 | 2): string => {
    const named = shades[color];
    if (named === undefined) throw new Error(`no color ${color}`);
    return typeof named === 'string' ? named : named[side];
  };
  const cells: (string | null)[][] = [];
  for (let py = 0; py < h; py++) {
    const row: (string | null)[] = [];
    for (let px = 0; px < w; px++) {
      const sx = px + 0.5 - left;
      const sy = py + 0.5 - height;
      let best = -Infinity;
      let hit: string | null = null;
      for (const [x0, y0, z0, bw, bd, bh, color] of boxes) {
        const x1 = x0 + bw;
        const y1 = y0 + bd;
        const z1 = z0 + bh;
        // The top, at z1.
        const s = sy + z1;
        const tx = s + sx / 2;
        const ty = s - sx / 2;
        if (tx >= x0 && tx < x1 && ty >= y0 && ty < y1 && tx + ty + z1 > best) {
          best = tx + ty + z1;
          hit = face(color, 0);
        }
        // The left face, at y1.
        const lx = sx + y1;
        const lz = (lx + y1) / 2 - sy;
        if (lx >= x0 && lx < x1 && lz > z0 && lz <= z1 && lx + y1 + lz > best) {
          best = lx + y1 + lz;
          hit = face(color, 1);
        }
        // The right face, at x1.
        const ry = x1 - sx;
        const rz = (x1 + ry) / 2 - sy;
        if (ry >= y0 && ry < y1 && rz > z0 && rz <= z1 && x1 + ry + rz > best) {
          best = x1 + ry + rz;
          hit = face(color, 2);
        }
      }
      row.push(hit);
    }
    cells.push(row);
  }
  // The ink line: every painted cell on the edge of the shape.
  const at = (x: number, y: number): string | null => cells[y]?.[x] ?? null;
  const lined = cells.map((row, y) => row.map((c, x) => (c !== null && (!at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1)) ? INK : c)));
  const palette = [...new Set(lined.flat().filter((c): c is string => c !== null))];
  if (palette.length > 16) throw new Error(`a piece has ${palette.length} colors; the most is 16`);
  return { type: 'pixels', palette, rows: lined.map((row) => row.map((c) => (c === null ? '.' : palette.indexOf(c).toString(36))).join('')), foot: [across, deep] };
}
