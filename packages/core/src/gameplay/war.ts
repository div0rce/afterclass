// @quad/core — a real board's war, for the arcade's stage (ADR-0061): the last placements on a campus's Quad
// board, played again over the board as it stood before them. Only a board with enough on it is shown; until
// then the stage plays a made-up war (apps/web/src/components/campus-territories.ts). Cells and colors only:
// nobody's name and no times.

/** This much of the board has to be painted before it is worth showing… */
export const WAR_PAINTED = 0.6;
/** …and this many placements have to be there to play again. */
export const WAR_LEAST = 400;
/** The newest this many are played. */
export const WAR_MOST = 3000;
/** A cell nobody has painted. */
export const WAR_BLANK = '#F4F4F4';
/** One showing, however many placements it holds, and how long the finished board then stands. */
export const WAR_PLAY_MS = 30_000;
export const WAR_HOLD_MS = 4_000;

export interface WarReplay {
  readonly width: number;
  readonly height: number;
  /** The colors used, as hex. The first is an unpainted cell's. */
  readonly colors: readonly string[];
  /** The board before the placements, row by row, in indexes into `colors`. */
  readonly board: readonly number[];
  /** The placements, oldest first: a cell, then its new color, and so on in pairs. */
  readonly placements: readonly number[];
}

/** `GET /api/v1/quad/war`. `war` is null for a visitor with no campus and for a board with too little on it. */
export interface WarResponse {
  readonly war: WarReplay | null;
}

export interface WarInput {
  readonly width: number;
  readonly height: number;
  /** The board now. */
  readonly cells: ReadonlyArray<{ readonly x: number; readonly y: number; readonly color: number }>;
  /** Newest first. Every one of a cell's placements since the oldest here, and no cell a moderator has touched. */
  readonly placements: ReadonlyArray<{ readonly x: number; readonly y: number; readonly from: number | null; readonly to: number }>;
}

/** The replay of a board, or null when there is not enough on it. `hex` gives a stored color's hex. */
export function warReplay({ width, height, cells, placements }: WarInput, hex: (color: number) => string): WarReplay | null {
  const size = width * height;
  if (size === 0 || cells.length < size * WAR_PAINTED || placements.length < WAR_LEAST) return null;
  const colors = [WAR_BLANK];
  const index = new Map<number, number>();
  const at = (color: number): number => {
    const known = index.get(color);
    if (known !== undefined) return known;
    index.set(color, colors.length);
    return colors.push(hex(color)) - 1;
  };
  const board = new Array<number>(size).fill(0);
  for (const c of cells) board[c.y * width + c.x] = at(c.color);
  const played: number[] = [];
  // Taken off from the newest back, each cell ends at what it held before the first placement of the replay.
  for (const p of placements) {
    const cell = p.y * width + p.x;
    board[cell] = p.from === null ? 0 : at(p.from);
    played.push(at(p.to), cell);
  }
  return { width, height, colors, board, placements: played.reverse() };
}

/** How many of `count` placements are on the board `ms` into the stage's own time. It starts over after the hold. */
export function warShown(count: number, ms: number): number {
  return Math.min(count, Math.floor(((ms % (WAR_PLAY_MS + WAR_HOLD_MS)) / WAR_PLAY_MS) * count));
}
