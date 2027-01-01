import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';

const { WAR_BLANK, WAR_HOLD_MS, WAR_LEAST, WAR_PLAY_MS, warReplay, warShown } = gameplay;

const W = 30, H = 20, N = W * H;
const hex = (c: number): string => `#00000${c}`;

/** A board painted over at random from empty, with the log that made it. */
function painted(turns: number): { input: gameplay.WarInput; now: (number | null)[]; was: (number | null)[][] } {
  const now: (number | null)[] = new Array<number | null>(N).fill(null);
  const was = [now.slice()];
  const log: { x: number; y: number; from: number | null; to: number }[] = [];
  for (let n = 0; n < turns; n++) {
    const cell = (n * 7919) % N, to = (n * 31) % 9;
    log.push({ x: cell % W, y: Math.floor(cell / W), from: now[cell]!, to });
    now[cell] = to;
    was.push(now.slice());
  }
  const cells = now.flatMap((color, i) => (color === null ? [] : [{ x: i % W, y: Math.floor(i / W), color }]));
  return { input: { width: W, height: H, cells, placements: log.reverse() }, now, was };
}

describe("a real board's war", () => {
  it('plays the placements as they were made, from the board before them to the board now', () => {
    const { input, was } = painted(900);
    const last = input.placements.slice(0, 500);
    const war = warReplay({ ...input, placements: last }, hex)!;
    const show = (board: readonly number[]) => board.map((c) => war.colors[c]);
    const real = (board: readonly (number | null)[]) => board.map((c) => (c === null ? WAR_BLANK : hex(c)));
    const board = [...war.board];
    expect(show(board)).toEqual(real(was[400]!));
    expect(war.placements).toHaveLength(1000);
    for (let n = 0; n < 500; n++) {
      board[war.placements[n * 2]!] = war.placements[n * 2 + 1]!;
      if (n % 100 === 0) expect(show(board), `${n}`).toEqual(real(was[401 + n]!));
    }
    expect(show(board)).toEqual(real(was[900]!));
  });

  it('is not shown for a board with little on it, or little to play', () => {
    const { input } = painted(900);
    expect(warReplay({ ...input, cells: input.cells.slice(0, N * 0.6 - 1) }, hex)).toBeNull();
    expect(warReplay({ ...input, placements: input.placements.slice(0, WAR_LEAST - 1) }, hex)).toBeNull();
    expect(warReplay({ width: 0, height: 0, cells: [], placements: [] }, hex)).toBeNull();
    expect(warReplay({ ...input, placements: input.placements.slice(0, WAR_LEAST) }, hex)).not.toBeNull();
  });

  it('holds the finished board, then starts over', () => {
    expect(warShown(900, 0)).toBe(0);
    expect(warShown(900, WAR_PLAY_MS / 2)).toBe(450);
    expect(warShown(900, WAR_PLAY_MS)).toBe(900);
    expect(warShown(900, WAR_PLAY_MS + WAR_HOLD_MS - 1)).toBe(900);
    expect(warShown(900, WAR_PLAY_MS + WAR_HOLD_MS)).toBe(0);
  });
});
