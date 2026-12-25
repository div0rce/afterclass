// The one angle every piece of furniture is drawn from (docs/ROOM.md §3).
import { describe, expect, it } from 'vitest';
import { art } from '@quad/core';
import { iso, quarter, type Box } from './iso.js';

const S = { wood: ['#c98a4b', '#a86a32', '#8a5324'], red: '#ff5a5a' } as const;

describe('a box drawn corner-on', () => {
  const cube = iso([1, 1], S, [[0, 0, 0, 16, 16, 16, 'wood']]);

  it('is as wide as its tiles and as tall as the diamond plus its height', () => {
    expect(cube.rows[0]!.length).toBe(32);
    expect(cube.rows).toHaveLength(16 + 16);
    expect(cube.foot).toEqual([1, 1]);
    expect(art.validateArt('furniture', cube)).not.toBeNull();
  });

  it('shows the top, the left face and the right face in their own shades, inside an ink line', () => {
    const at = (x: number, y: number): string => cube.palette[parseInt(cube.rows[y]![x]!, 36)]!;
    expect(at(16, 6)).toBe('#c98a4b');
    expect(at(8, 20)).toBe('#a86a32');
    expect(at(24, 20)).toBe('#8a5324');
    expect(at(16, 0)).toBe('#0b0d1c');
    expect(at(0, 16)).toBe('#0b0d1c');
    expect(cube.rows[0]![0]).toBe('.');
  });

  it('is the same picture mirrored when the box is square', () => {
    const flat = iso([1, 1], { c: '#ffffff' }, [[0, 0, 0, 16, 16, 8, 'c']]);
    for (const row of flat.rows) expect([...row].reverse().join('')).toBe(row);
  });
});

describe('several boxes', () => {
  it('paints the nearer box over the farther one', () => {
    const two = iso([2, 1], S, [
      [0, 0, 0, 32, 16, 8, 'wood'],
      [16, 0, 8, 16, 16, 8, 'red'],
    ]);
    expect(two.rows[0]!.length).toBe(48);
    expect(two.rows).toHaveLength(24 + 16);
    expect(two.palette).toContain('#ff5a5a');
  });

  it('refuses a color it was not given', () => {
    expect(() => iso([1, 1], S, [[0, 0, 0, 16, 16, 16, 'teal']])).toThrow(/no color teal/);
  });
});

describe('a piece seen from each of its four sides', () => {
  // A bed along the long wall: a low base two tiles across, a headboard at its left end.
  const boxes: Box[] = [
    [0, 0, 0, 32, 16, 6, 'wood'],
    [0, 0, 6, 4, 16, 10, 'red'],
  ];
  const bed = iso([2, 1], S, boxes);

  it('carries the three other sides, standing on the same tiles turned with it', () => {
    expect(bed.foot).toEqual([2, 1]);
    expect(bed.turns?.map((t) => t.foot)).toEqual([[1, 2], [2, 1], [1, 2]]);
    for (const side of [bed, ...bed.turns!]) {
      const [across, deep] = side.foot!;
      expect(side.rows[0]!.length).toBe((across + deep) * 16);
      expect(side.rows).toHaveLength((across + deep) * 8 + 16);
    }
    expect(art.validateArt('furniture', bed)).toEqual(bed);
  });

  it('shows its real other sides, never the first one again or its mirror image', () => {
    // In colors, not palette numbers: each side has a palette of its own.
    const colors = (side: art.PixelView, flip = false): string =>
      side.rows.map((row) => (flip ? [...row].reverse() : [...row]).map((c) => (c === '.' ? '.' : side.palette[parseInt(c, 36)])).join(' ')).join('\n');
    const pictures = [bed, ...bed.turns!].map((side) => colors(side));
    expect(new Set(pictures).size).toBe(4);
    // The light stays at the top left whichever way the piece faces, so no side is another one flipped.
    const flipped = [bed, ...bed.turns!].map((side) => colors(side, true));
    for (const picture of pictures) expect(flipped).not.toContain(picture);
  });

  it('is back where it began after four quarter turns', () => {
    let side: { foot: readonly [number, number]; boxes: readonly Box[] } = { foot: [2, 1], boxes };
    const feet: (readonly [number, number])[] = [];
    for (let i = 0; i < 4; i++) {
      side = quarter(side.foot, side.boxes);
      feet.push(side.foot);
    }
    expect(feet).toEqual([[1, 2], [2, 1], [1, 2], [2, 1]]);
    expect(side.boxes).toEqual(boxes);
  });

  it('keeps every box inside the footprint on every turn', () => {
    let side: { foot: readonly [number, number]; boxes: readonly Box[] } = { foot: [2, 1], boxes };
    for (let i = 0; i < 4; i++) {
      side = quarter(side.foot, side.boxes);
      for (const [x, y, , w, d] of side.boxes) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(side.foot[0] * 16);
        expect(y + d).toBeLessThanOrEqual(side.foot[1] * 16);
      }
    }
  });
});

describe('one side of a drawing', () => {
  const bed = iso([2, 1], S, [[0, 0, 0, 32, 16, 6, 'wood']]);

  it('is the side asked for and nothing of the others', () => {
    expect(art.oneSide(bed)).toEqual({ type: 'pixels', palette: bed.palette, rows: bed.rows, foot: [2, 1] });
    expect(art.oneSide(bed, 1)).toEqual({ type: 'pixels', ...bed.turns![0] });
    expect(art.oneSide(bed, 3)).toEqual({ type: 'pixels', ...bed.turns![2] });
    for (const turn of [0, 1, 2, 3]) expect(art.oneSide(bed, turn)).not.toHaveProperty('turns');
  });

  it('is the first side for a turn that is not one', () => {
    expect(art.oneSide(bed, 7)).toEqual(art.oneSide(bed));
    expect(art.oneSide(bed, -1)).toEqual(art.oneSide(bed));
  });

  it('leaves a drawing with one side, and one that is not pixels, as it is', () => {
    const flat = art.oneSide(bed);
    expect(art.oneSide(flat, 2)).toBe(flat);
    const frame: art.ItemArt = { type: 'frame', style: 'solid', color: '#ffffff' };
    expect(art.oneSide(frame, 1)).toBe(frame);
  });
});

describe('art that says it turns', () => {
  const bed = iso([2, 1], S, [[0, 0, 0, 32, 16, 6, 'wood']]);
  const [a, b, c] = bed.turns!;

  it('is refused with the wrong number of sides', () => {
    expect(art.validateArt('furniture', { ...bed, turns: [a, b] })).toBeNull();
    expect(art.validateArt('furniture', { ...bed, turns: [a, b, c, a] })).toBeNull();
    expect(art.validateArt('furniture', { ...bed, turns: 'all' })).toBeNull();
  });

  it('is refused when a side stands on other tiles than the piece turned that way', () => {
    expect(art.validateArt('furniture', { ...bed, turns: [b, b, c] })).toBeNull();
    expect(art.validateArt('furniture', { ...bed, turns: [a, a, c] })).toBeNull();
    expect(art.validateArt('furniture', { ...bed, turns: [a, { ...b, foot: undefined }, c] })).toBeNull();
  });

  it('is only for furniture: a wall piece keeps its one drawing', () => {
    const hung = art.validateArt('wall', { type: 'pixels', palette: ['#ffffff'], rows: Array.from({ length: 16 }, () => '0'.repeat(16)), turns: [a, b, c] });
    expect(hung).not.toBeNull();
    expect(hung).not.toHaveProperty('turns');
  });
});
