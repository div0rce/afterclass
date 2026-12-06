// apps/web — what the workshop's pixel editor does to a drawing. Pure functions over a grid, so
// every tool can be tested without a screen. A cell holds an index into the editor's palette, or
// CLEAR. Nothing here mutates: each tool returns a new grid (or the same one when nothing changed,
// which is how "was that a real edit" is decided).
import type { art } from '@quad/core';

export const CLEAR = -1;
export type Grid = readonly (readonly number[])[];

/** The sixteen colours a drawing may use: as many as the art format allows. */
export const PALETTE: readonly string[] = [
  '#0b0d1c', '#f7f4ea', '#a3a8c8', '#5b6199', '#ff4d4d', '#ff7a1a', '#ffd635', '#b6f03c',
  '#3ddc84', '#0fa697', '#51e9f4', '#2743ff', '#c77dff', '#ff4d8f', '#ff99aa', '#8b5a2b',
];

export function blank(width: number, height: number): Grid {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => CLEAR));
}

const inside = (grid: Grid, x: number, y: number): boolean => y >= 0 && y < grid.length && x >= 0 && x < (grid[0]?.length ?? 0);

/** The cells a tool touches: the one asked for and, with the mirror on, its twin across the middle. */
function targets(grid: Grid, x: number, y: number, mirror: boolean): Array<readonly [number, number]> {
  const twin = (grid[0]?.length ?? 0) - 1 - x;
  return mirror && twin !== x ? [[x, y], [twin, y]] : [[x, y]];
}

/** Pencil and eraser: set one cell (`value` is a palette index, or CLEAR to erase). */
export function paint(grid: Grid, x: number, y: number, value: number, mirror = false): Grid {
  let next = grid;
  for (const [cx, cy] of targets(grid, x, y, mirror)) {
    if (!inside(next, cx, cy) || next[cy]?.[cx] === value) continue;
    next = next.map((row, ry) => (ry === cy ? row.map((cell, rx) => (rx === cx ? value : cell)) : row));
  }
  return next;
}

/** A drag from one cell to the next one the pointer reported: every cell between is painted, so a fast finger leaves no gaps. */
export function stroke(grid: Grid, from: readonly [number, number], to: readonly [number, number], value: number, mirror = false): Grid {
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  let next = grid;
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    next = paint(next, Math.round(from[0] + (to[0] - from[0]) * t), Math.round(from[1] + (to[1] - from[1]) * t), value, mirror);
  }
  return next;
}

/** Bucket: recolour the cell and every cell of the same colour joined to it by an edge. */
export function fill(grid: Grid, x: number, y: number, value: number, mirror = false): Grid {
  let next = grid;
  for (const [sx, sy] of targets(grid, x, y, mirror)) {
    const from = next[sy]?.[sx];
    if (!inside(next, sx, sy) || from === undefined || from === value) continue;
    const out = next.map((row) => [...row]);
    const todo: Array<readonly [number, number]> = [[sx, sy]];
    while (todo.length > 0) {
      const [cx, cy] = todo.pop() as readonly [number, number];
      const row = out[cy];
      if (!row || row[cx] !== from) continue;
      row[cx] = value;
      todo.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    next = out;
  }
  return next;
}

export function isBlank(grid: Grid): boolean {
  return grid.every((row) => row.every((cell) => cell === CLEAR));
}

/**
 * The drawing in the platform's art format, or null for an empty one. Only the colours actually
 * used go into the palette, in the order the editor lists them, so the same picture always has the
 * same encoding.
 */
export function toArt(grid: Grid): art.PixelArt | null {
  const used = [...new Set(grid.flat().filter((cell) => cell !== CLEAR))].sort((a, b) => a - b);
  if (used.length === 0) return null;
  return {
    type: 'pixels',
    palette: used.map((index) => PALETTE[index] ?? '#000000'),
    rows: grid.map((row) => row.map((cell) => (cell === CLEAR ? '.' : used.indexOf(cell).toString(36))).join('')),
  };
}

/** A grid of exactly this size from anything stored: cells that are not a palette index come back clear. */
export function toGrid(stored: unknown, width: number, height: number): Grid {
  const rows = Array.isArray(stored) ? (stored as unknown[]) : [];
  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const row = rows[y];
      const cell: unknown = Array.isArray(row) ? (row as unknown[])[x] : undefined;
      return typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < PALETTE.length ? cell : CLEAR;
    }),
  );
}

// ---- Undo and redo ---------------------------------------------------------------------------------

export interface History {
  readonly past: readonly Grid[];
  readonly present: Grid;
  readonly future: readonly Grid[];
}

/** How many steps back a drawing remembers. */
export const MAX_UNDO = 60;

export const startHistory = (present: Grid): History => ({ past: [], present, future: [] });

/** Record an edit. A tool that changed nothing leaves no step; a new edit forgets what was undone. */
export function commit(history: History, next: Grid): History {
  if (next === history.present) return history;
  return { past: [...history.past, history.present].slice(-MAX_UNDO), present: next, future: [] };
}

export function undo(history: History): History {
  const previous = history.past.at(-1);
  return previous ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] } : history;
}

export function redo(history: History): History {
  const [next, ...rest] = history.future;
  return next ? { past: [...history.past, history.present], present: next, future: rest } : history;
}
