import { describe, expect, it } from 'vitest';
import { art } from '@quad/core';
import { CLEAR, MAX_UNDO, PALETTE, blank, commit, fill, isBlank, paint, redo, startHistory, stroke, toArt, toGrid, undo, type Grid } from './editor';

/** A grid from a picture: '.' is clear, a digit is that palette index. */
const grid = (...rows: string[]): Grid => rows.map((row) => [...row].map((ch) => (ch === '.' ? CLEAR : Number(ch))));
const show = (g: Grid): string[] => g.map((row) => row.map((cell) => (cell === CLEAR ? '.' : String(cell))).join(''));

describe('pencil and eraser', () => {
  it('set one cell and leave the grid they were given alone', () => {
    const empty = blank(3, 2);
    const drawn = paint(empty, 1, 0, 4);
    expect(show(drawn)).toEqual(['.4.', '...']);
    expect(show(empty)).toEqual(['...', '...']);
    expect(show(paint(drawn, 1, 0, CLEAR))).toEqual(['...', '...']);
  });

  it('return the same grid when nothing changes or the cell is off the edge', () => {
    const g = grid('1.', '..');
    expect(paint(g, 0, 0, 1)).toBe(g);
    expect(paint(g, 1, 1, CLEAR)).toBe(g);
    for (const [x, y] of [[-1, 0], [2, 0], [0, -1], [0, 2]] as const) expect(paint(g, x, y, 3)).toBe(g);
  });

  it('paint both sides with the mirror on, and the middle column once', () => {
    expect(show(paint(blank(5, 1), 0, 0, 2, true))).toEqual(['2...2']);
    expect(show(paint(blank(5, 1), 2, 0, 2, true))).toEqual(['..2..']);
    expect(show(paint(blank(4, 1), 1, 0, 2, true))).toEqual(['.22.']);
    expect(show(paint(grid('2..2'), 3, 0, CLEAR, true))).toEqual(['....']);
  });

  it('leave no gap when the pointer jumps several cells', () => {
    expect(show(stroke(blank(5, 1), [0, 0], [4, 0], 1))).toEqual(['11111']);
    expect(show(stroke(blank(4, 4), [0, 0], [3, 3], 1))).toEqual(['1...', '.1..', '..1.', '...1']);
    expect(show(stroke(blank(3, 1), [1, 0], [1, 0], 1))).toEqual(['.1.']);
    // A drag that leaves the grid paints only what is inside it.
    expect(show(stroke(blank(3, 1), [1, 0], [6, 0], 1))).toEqual(['.11']);
    const g = grid('11');
    expect(stroke(g, [0, 0], [1, 0], 1)).toBe(g);
  });
});

describe('fill', () => {
  it('recolours the joined area and stops at other colours', () => {
    const g = grid(
      '..1..',
      '..1..',
      '11111',
      '..1..',
    );
    expect(show(fill(g, 0, 0, 5))).toEqual(['551..', '551..', '11111', '..1..']);
    expect(show(fill(g, 2, 0, 7))).toEqual(['..7..', '..7..', '77777', '..7..']);
  });

  it('does not leak across a diagonal', () => {
    const g = grid('.1', '1.');
    expect(show(fill(g, 0, 0, 3))).toEqual(['31', '1.']);
  });

  it('fills a whole empty grid, and erases with CLEAR', () => {
    const full = fill(blank(16, 16), 7, 7, 0);
    expect(full.flat().every((cell) => cell === 0)).toBe(true);
    expect(isBlank(fill(full, 0, 0, CLEAR))).toBe(true);
  });

  it('returns the same grid when the area already has that colour or the cell is off the edge', () => {
    const g = grid('11', '1.');
    expect(fill(g, 0, 0, 1)).toBe(g);
    expect(fill(g, 5, 5, 2)).toBe(g);
  });

  it('fills the twin area too with the mirror on', () => {
    const g = grid('.1.1.', '.1.1.');
    expect(show(fill(g, 0, 0, 4, true))).toEqual(['41.14', '41.14']);
    // Both starting points are in the same area: filled once.
    expect(show(fill(blank(4, 1), 0, 0, 4, true))).toEqual(['4444']);
  });
});

describe('undo and redo', () => {
  it('step back and forward through edits', () => {
    const a = blank(2, 1);
    const b = paint(a, 0, 0, 1);
    const c = paint(b, 1, 0, 2);
    let h = commit(commit(startHistory(a), b), c);
    expect(show(h.present)).toEqual(['12']);
    h = undo(h);
    expect(show(h.present)).toEqual(['1.']);
    h = undo(h);
    expect(show(h.present)).toEqual(['..']);
    expect(undo(h)).toBe(h);
    h = redo(redo(h));
    expect(show(h.present)).toEqual(['12']);
    expect(redo(h)).toBe(h);
  });

  it('forget what was undone once a new edit is made', () => {
    const a = blank(2, 1);
    let h = commit(startHistory(a), paint(a, 0, 0, 1));
    h = undo(h);
    h = commit(h, paint(h.present, 1, 0, 3));
    expect(show(h.present)).toEqual(['.3']);
    expect(h.future).toEqual([]);
    expect(show(undo(h).present)).toEqual(['..']);
  });

  it('leave no step for a tool that changed nothing', () => {
    const a = grid('1.');
    const h = startHistory(a);
    expect(commit(h, paint(a, 0, 0, 1))).toBe(h);
  });

  it('remember a bounded number of steps', () => {
    let h = startHistory(blank(1, 1));
    for (let i = 0; i < MAX_UNDO + 25; i++) h = commit(h, [[i % 2]]);
    expect(h.past).toHaveLength(MAX_UNDO);
  });

  it('treat a clear as one step that undo brings back', () => {
    const drawn = grid('12', '34');
    const h = commit(startHistory(drawn), blank(2, 2));
    expect(isBlank(h.present)).toBe(true);
    expect(show(undo(h).present)).toEqual(['12', '34']);
  });
});

describe('the art a drawing becomes', () => {
  it('is null for an empty drawing', () => {
    expect(toArt(blank(4, 4))).toBeNull();
  });

  it('lists only the colours used, in palette order, and passes the shared validator at every size', () => {
    const made = toArt(grid('9.2', '.9.'));
    expect(made).toEqual({ type: 'pixels', palette: [PALETTE[2], PALETTE[9]], rows: ['1.0', '.1.'] });
    // Every kind the Workshop draws. Room pieces are not drawn there (docs/ROOM.md §9): furniture is
    // drawn from the room's one angle and names its footprint, which room-rules.test.ts checks.
    const drawn = (Object.keys(art.PIXEL_LIMITS) as art.ItemKind[]).filter((kind) => !art.ROOM_KINDS.includes(kind));
    expect(drawn.sort()).toEqual(['avatar', 'banner', 'collectible', 'emblem']);
    for (const kind of drawn) {
      const limit = art.PIXEL_LIMITS[kind];
      if (!limit) throw new Error(kind);
      // Every colour of the palette, on the largest grid of the kind.
      const busy = blank(limit.w, limit.h).map((row, y) => row.map((_, x) => (x + y) % PALETTE.length));
      const full = toArt(busy);
      expect(full?.palette).toHaveLength(16);
      expect(art.validateArt(kind, full), kind).toEqual(full);
      expect(JSON.stringify(full).length).toBeLessThanOrEqual(1024);
    }
  });

  it('has a palette the art format accepts', () => {
    expect(PALETTE).toHaveLength(art.MAX_PALETTE);
    expect(new Set(PALETTE).size).toBe(PALETTE.length);
    expect(PALETTE.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
  });
});

describe('a stored draft', () => {
  it('comes back at the size asked for, with anything strange cleared', () => {
    expect(show(toGrid([[1, 2, 3], [4]], 2, 2))).toEqual(['12', '4.']);
    expect(show(toGrid([[99, -5, 1.5, '3', null]], 5, 1))).toEqual(['.....']);
    for (const junk of [null, undefined, 'x', 7, {}, [null, 'row']]) expect(isBlank(toGrid(junk, 3, 2))).toBe(true);
  });
});
