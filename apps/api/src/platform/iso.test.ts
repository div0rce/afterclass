// The one angle every piece of furniture is drawn from, and the one light (docs/ROOM.md §2, §3).
import { describe, expect, it } from 'vitest';
import { art } from '@quad/core';
import { ball, box, can, fewer, FINE, INK, iso, type Shades, type Solid } from './iso.js';

// Shades that say what they are: the second character is the color, the last the shade.
const S: Shades = {
  wood: ['#a00000', '#a00001', '#a00002', '#a00003', '#a00004'],
  red: ['#b00000', '#b00001', '#b00002', '#b00003', '#b00004'],
};
const colorAt = (side: art.PixelView | art.PixelArt, x: number, y: number): string | null => {
  const ch = side.rows[y]?.[x] ?? '.';
  return ch === '.' ? null : side.palette[parseInt(ch, 36)]!;
};
const picture = (side: art.PixelView | art.PixelArt, flip = false): string =>
  side.rows.map((row) => (flip ? [...row].reverse() : [...row]).map((c) => (c === '.' ? '.' : side.palette[parseInt(c, 36)])).join(' ')).join('\n');
const sidesOf = (piece: art.PixelArt): readonly (art.PixelArt | art.PixelView)[] => [piece, ...piece.turns!];

describe('a box drawn corner-on', () => {
  const cube = iso([1, 1], S, [box(0, 0, 0, 16, 16, 16, 'wood')]);

  it('is as wide as its tiles and as tall as the diamond plus its height, two cells to one of the room', () => {
    expect(FINE).toBe(2);
    expect(cube.fine).toBe(2);
    expect(cube.rows[0]!.length).toBe(32 * 2);
    expect(cube.rows).toHaveLength((16 + 16) * 2);
    expect(cube.foot).toEqual([1, 1]);
    expect(art.validateArt('furniture', cube)).toEqual(cube);
  });

  it('shows a bright top, a lit left face and a shaded right one, inside an ink line', () => {
    expect(colorAt(cube, 32, 14)).toBe('#a00001');
    expect(colorAt(cube, 16, 40)).toBe('#a00002');
    expect(colorAt(cube, 48, 40)).toBe('#a00003');
    expect(cube.rows[0]![0]).toBe('.');
    for (const row of cube.rows) {
      const painted = [...row].flatMap((ch, x) => (ch === '.' ? [] : [x]));
      if (painted.length === 0) continue;
      for (const x of [painted[0]!, painted.at(-1)!]) expect(cube.palette[parseInt(row[x]!, 36)]).toBe(INK);
    }
  });

  it('catches the light along the front edge of its top, and only there', () => {
    expect(colorAt(cube, 32, 31)).toBe('#a00000');
    expect(colorAt(cube, 32, 4)).not.toBe('#a00000');
  });

  it('refuses a color it was not given', () => {
    expect(() => iso([1, 1], S, [box(0, 0, 0, 16, 16, 16, 'teal')])).toThrow(/no color teal/);
  });
});

describe('round solids', () => {
  const across = (piece: art.PixelArt, y: number): string[] => [...new Set([...piece.rows[y]!].flatMap((ch) => (ch === '.' ? [] : [piece.palette[parseInt(ch, 36)]!])))].filter((c) => c !== INK);

  it('go from light to shade in steps, the light side on the left', () => {
    const tin = iso([1, 1], S, [can(2, 2, 0, 12, 12, 16, 'wood')]);
    const steps = across(tin, 44);
    expect(steps.length).toBeGreaterThan(1);
    expect(steps).toEqual([...steps].sort());
  });

  it('are brightest where a ball faces the light, at its upper left', () => {
    const orb = iso([1, 1], S, [ball(2, 2, 0, 12, 12, 12, 'wood')]);
    const lit = orb.rows.flatMap((row, y) => [...row].flatMap((ch, x) => (ch !== '.' && orb.palette[parseInt(ch, 36)] === '#a00000' ? [[x, y] as const] : [])));
    const all = orb.rows.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === '.' ? [] : [[x, y] as const])));
    const mean = (at: readonly (readonly [number, number])[], i: 0 | 1): number => at.reduce((n, p) => n + p[i], 0) / at.length;
    expect(lit.length).toBeGreaterThan(4);
    expect(mean(lit, 0)).toBeLessThan(mean(all, 0));
    expect(mean(lit, 1)).toBeLessThan(mean(all, 1));
  });

  it('narrow toward a small top', () => {
    const cone = iso([1, 1], S, [can(2, 2, 0, 12, 12, 16, 'wood', { top: 0.2 })]);
    const wide = (y: number): number => cone.rows[y]!.replaceAll('.', '').length;
    expect(wide(12)).toBeLessThan(wide(40) / 2);
  });
});

describe('several solids', () => {
  it('shows the nearer one over the farther one, whichever was named first', () => {
    const far = box(0, 0, 0, 32, 4, 16, 'wood');
    const near = box(12, 8, 0, 8, 8, 16, 'red');
    const one = iso([2, 1], S, [far, near]);
    expect(picture(iso([2, 1], S, [near, far]))).toBe(picture(one));
    expect(one.palette.some((c) => c.startsWith('#b'))).toBe(true);
  });

  it('throws the shadow of one part on another', () => {
    const slab = box(0, 0, 0, 16, 16, 2, 'wood');
    const alone = iso([1, 1], S, [slab]);
    const under = iso([1, 1], S, [slab, box(0, 12, 2, 4, 4, 12, 'red')]);
    const dark = (piece: art.PixelArt): number => piece.rows.reduce((n, row, y) => n + [...row].filter((_, x) => colorAt(piece, x, y) === '#a00002').length, 0);
    expect(dark(under)).toBeGreaterThan(dark(alone) + 10);
  });
});

describe('a painted face', () => {
  const at = (paint: NonNullable<Solid['paint']>): string | null => colorAt(iso([1, 1], S, [box(0, 0, 0, 16, 16, 16, 'wood', { paint })]), 16, 40);

  it('takes another color in the same light, a darker shade of its own, or one shade whatever the light', () => {
    expect(at(() => undefined)).toBe('#a00002');
    expect(at(() => 'red')).toBe('#b00002');
    expect(at(() => 1)).toBe('#a00003');
    expect(at(() => 'red:0')).toBe('#b00000');
  });

  it('is asked with the face and the place on it, from its own upper left', () => {
    const seen = new Set<string>();
    iso([1, 1], S, [box(0, 0, 0, 16, 16, 8, 'wood', { paint: (spot) => {
      seen.add(spot.face);
      expect(spot.u).toBeGreaterThanOrEqual(-1e-6);
      expect(spot.v).toBeGreaterThanOrEqual(-1e-6);
      expect(spot.u).toBeLessThanOrEqual(spot.w + 1e-6);
      expect(spot.v).toBeLessThanOrEqual(spot.h + 1e-6);
      return undefined;
    } })]);
    // All four sides are drawn, so every face but the one it stands on is seen.
    expect([...seen].sort()).toEqual(['back', 'far', 'front', 'side', 'top']);
  });
});

describe('a piece seen from each of its four sides', () => {
  // A bed along the long wall: a low base two tiles across, a headboard at its left end.
  const solids = [box(0, 0, 0, 32, 16, 6, 'wood'), box(0, 0, 6, 4, 16, 10, 'red')];
  const bed = iso([2, 1], S, solids);

  it('carries the three other sides, standing on the same tiles turned with it', () => {
    expect(bed.foot).toEqual([2, 1]);
    expect(bed.turns?.map((t) => t.foot)).toEqual([[1, 2], [2, 1], [1, 2]]);
    for (const side of sidesOf(bed)) {
      const [across, deep] = side.foot!;
      expect(side.rows[0]!.length).toBe((across + deep) * 16 * FINE);
      expect(side.rows).toHaveLength(((across + deep) * 8 + 16) * FINE);
    }
    expect(art.validateArt('furniture', bed)).toEqual(bed);
  });

  it('shows its real other sides, never the first one again or its mirror image', () => {
    const pictures = sidesOf(bed).map((side) => picture(side));
    expect(new Set(pictures).size).toBe(4);
    // The light stays at the upper left whichever way the piece faces, so no side is another one flipped.
    const flipped = sidesOf(bed).map((side) => picture(side, true));
    for (const shown of pictures) expect(flipped).not.toContain(shown);
  });

  it('is on each turn what the piece built a quarter round would be, shadow included, and is back after four', () => {
    // A quarter turn done by hand: x becomes y, and y counts back from the far end.
    const quarter = (across: number, list: readonly Solid[]): Solid[] =>
      list.map((s) => ({ ...s, at: [s.at[1], across * 16 - s.at[0] - s.size[0], s.at[2]], size: [s.size[1], s.size[0], s.size[2]] }));
    let foot: readonly [number, number] = [2, 1];
    let turned: readonly Solid[] = solids;
    for (const side of [...bed.turns!, bed]) {
      turned = quarter(foot[0], turned);
      foot = [foot[1], foot[0]];
      const built = iso(foot, S, turned);
      expect(built.foot).toEqual(side.foot);
      expect(picture(built)).toBe(picture(side));
      expect(built.shadow).toEqual(side.shadow);
    }
    expect(turned).toEqual(solids);
  });
});

describe('what a piece does to the room', () => {
  const post = box(6, 6, 0, 4, 4, 30, 'wood');

  it('throws a shadow on the floor to the right, never under what the piece itself covers', () => {
    const piece = iso([1, 1], S, [post]);
    for (const side of sidesOf(piece)) {
      const { at: [x0, y0], rows } = side.shadow!;
      const dark = rows.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === '0' ? [[x + x0, y + y0] as const] : [])));
      expect(dark.length).toBeGreaterThan(40);
      for (const [x, y] of dark) expect(colorAt(side, x, y)).toBeNull();
      // The middle of the post is the middle of the drawing.
      expect(dark.reduce((n, [x]) => n + x, 0) / dark.length).toBeGreaterThan(32);
      // Nothing of it is spare: the first and last rows and columns all have some dark in them.
      expect([rows[0]!, rows.at(-1)!, rows.map((r) => r[0]).join(''), rows.map((r) => r.at(-1)).join('')].every((edge) => edge.includes('0'))).toBe(true);
    }
  });

  it('holds its lamp in the same place of the piece on every turn', () => {
    const lit = iso([1, 1], S, [post], { at: [8, 8, 30], reach: 20, color: '#ffe163' });
    // Over the middle of its tile, whichever way it is turned; the drawing is 16 + 30 cells of the room high.
    for (const side of sidesOf(lit)) expect(side.light).toEqual({ at: [32, 16], reach: 40, color: '#ffe163' });
    const corner = iso([1, 1], S, [post], { at: [0, 0, 30], reach: 20, color: '#ffe163' });
    expect(new Set(sidesOf(corner).map((side) => String(side.light!.at))).size).toBe(4);
    expect(iso([1, 1], S, [post])).not.toHaveProperty('light');
  });
});

describe('the colors of a drawing', () => {
  it('are at most as many as one character can name, the rarest giving way to the one most like it', () => {
    const color = (n: number, off = 0): string => `#${(n * 5 + off).toString(16).padStart(2, '0')}0000`;
    const common = Array.from({ length: art.FINE_PALETTE }, (_, n) => color(n));
    const cells: (string | null)[][] = [[...common], [...common], [color(3, 1), null, color(20, -1)]];
    expect(fewer(cells)).toEqual(common);
    expect(cells).toEqual([common, common, [color(3), null, color(20)]]);
  });

  it('are left alone when there is room for all', () => {
    const cells = [['#000000', null, '#ffffff'], ['#ffffff', '#ff0000', '#000000']];
    expect(fewer(cells)).toEqual(['#000000', '#ffffff', '#ff0000']);
    expect(cells).toEqual([['#000000', null, '#ffffff'], ['#ffffff', '#ff0000', '#000000']]);
  });
});

describe('one side of a drawing', () => {
  const bed = iso([2, 1], S, [box(0, 0, 0, 32, 16, 6, 'wood')], { at: [4, 4, 6], reach: 12, color: '#ffffff' });

  it('is the side asked for, with its shadow and its lamp, and nothing of the others', () => {
    const { turns, ...sold } = bed;
    expect(art.oneSide(bed)).toEqual(sold);
    expect(art.oneSide(bed, 1)).toEqual({ type: 'pixels', fine: 2, ...turns![0] });
    expect(art.oneSide(bed, 3)).toEqual({ type: 'pixels', fine: 2, ...turns![2] });
    for (const turn of [0, 1, 2, 3]) {
      const side = art.oneSide(bed, turn) as art.PixelArt;
      expect(side).not.toHaveProperty('turns');
      expect(side.shadow).toBeDefined();
      expect(side.light).toBeDefined();
      expect(art.validateArt('furniture', side)).toEqual(side);
    }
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

  it('goes on a shelf as the drawing alone, without what it does to a room', () => {
    expect(art.onShelf(bed)).toEqual({ type: 'pixels', fine: 2, palette: bed.palette, rows: bed.rows, foot: [2, 1] });
    const old: art.ItemArt = { type: 'pixels', palette: ['#ffffff'], rows: ['0'] };
    expect(art.onShelf(old)).toEqual(old);
    const frame: art.ItemArt = { type: 'frame', style: 'solid', color: '#ffffff' };
    expect(art.onShelf(frame)).toBe(frame);
  });
});

describe('art that says it turns', () => {
  const bed = iso([2, 1], S, [box(0, 0, 0, 32, 16, 6, 'wood')]);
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

describe('art finer than the room', () => {
  const grid = (w: number, h: number): string[] => Array.from({ length: h }, () => '0'.repeat(w));
  const stool = { type: 'pixels', fine: 2, palette: ['#ffffff'], rows: grid(64, 40), foot: [1, 1] };
  const sign = { type: 'pixels', fine: 2, palette: ['#ffffff'], rows: grid(64, 32) };
  const colors = (n: number): string[] => Array.from({ length: n }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`);

  it('is for what stands or hangs in a room, at one fineness, over the same tiles', () => {
    expect(art.validateArt('furniture', stool)).toEqual(stool);
    expect(art.validateArt('wall', sign)).toEqual(sign);
    expect(art.validateArt('collectible', { type: 'pixels', fine: 2, palette: ['#ffffff'], rows: grid(16, 16) })).toBeNull();
    for (const fine of [1, 3, 4, '2']) expect(art.validateArt('wall', { ...sign, fine }), String(fine)).toBeNull();
    // As wide as its tiles at that fineness, not at the room's.
    expect(art.validateArt('furniture', { ...stool, rows: grid(32, 40) })).toBeNull();
    // Whole cells of the room only.
    expect(art.validateArt('wall', { ...sign, rows: grid(63, 32) })).toBeNull();
    expect(art.validateArt('wall', { ...sign, rows: grid(64, 31) })).toBeNull();
  });

  it('may use more colors than a coarse one, as many as one character can name', () => {
    expect(art.validateArt('wall', { ...sign, palette: colors(36) })).not.toBeNull();
    expect(art.validateArt('wall', { ...sign, palette: colors(37) })).toBeNull();
    expect(art.validateArt('wall', { type: 'pixels', palette: colors(17), rows: grid(16, 16) })).toBeNull();
  });

  it('may bring a shadow, when it is furniture and the shadow is one small shape', () => {
    const shadow = { at: [40, 20], rows: ['.00', '00.'] };
    expect(art.validateArt('furniture', { ...stool, shadow })).toEqual({ ...stool, shadow });
    expect(art.validateArt('wall', { ...sign, shadow })).toBeNull();
    const wrong: Record<string, unknown> = {
      ragged: { ...shadow, rows: ['.0', '0'] }, colored: { ...shadow, rows: ['01'] }, empty: { ...shadow, rows: [] }, far: { ...shadow, at: [9999, 0] },
      between: { ...shadow, at: [0.5, 0] }, huge: { ...shadow, rows: ['0'.repeat(999)] }, nothing: null,
    };
    for (const [name, bad] of Object.entries(wrong)) expect(art.validateArt('furniture', { ...stool, shadow: bad }), name).toBeNull();
  });

  it('may hold a lamp, when it is in the drawing and does not light the whole building', () => {
    const light = { at: [10, 10], reach: 40, color: '#ffe163' };
    expect(art.validateArt('furniture', { ...stool, light })).toEqual({ ...stool, light });
    expect(art.validateArt('wall', { ...sign, light })).toEqual({ ...sign, light });
    expect(art.validateArt('collectible', { type: 'pixels', palette: ['#ffffff'], rows: grid(16, 16), light })).toBeNull();
    const wrong: Record<string, unknown> = { outside: { ...light, at: [65, 0] }, endless: { ...light, reach: 5000 }, unlit: { ...light, reach: 0 }, colorless: { ...light, color: 'gold' }, nothing: null };
    for (const [name, bad] of Object.entries(wrong)) expect(art.validateArt('furniture', { ...stool, light: bad }), name).toBeNull();
  });
});
