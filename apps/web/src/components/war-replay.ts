// apps/web — a real board's war on the arcade's stage (ADR-0061): the campus's own last placements, as the
// API sent them (`gameplay.WarReplay`), played over the board they were made on.
import { gameplay } from '@quad/core';

export interface RealWar {
  readonly width: number;
  readonly height: number;
  /** Placements in one showing. */
  readonly count: number;
  /** One number a cell, as a canvas wants it. */
  readonly pixels: Uint32Array;
  /** Puts up the board as it is `ms` into the stage's own time. */
  show(ms: number): void;
  /** Puts up the board as it stands today. */
  finish(): void;
}

const abgr = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
};

export function realWar({ width, height, colors, board, placements }: gameplay.WarReplay): RealWar {
  const inks = colors.map(abgr);
  const count = placements.length / 2;
  const pixels = new Uint32Array(width * height);
  let up = 0;
  const to = (n: number): void => {
    if (n < up || up === 0) {
      board.forEach((c, i) => { pixels[i] = inks[c]!; });
      up = 0;
    }
    for (; up < n; up++) pixels[placements[up * 2]!] = inks[placements[up * 2 + 1]!]!;
  };
  to(0);
  return { width, height, count, pixels, show: (ms) => to(gameplay.warShown(count, ms)), finish: () => to(count) };
}
