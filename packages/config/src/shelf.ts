// @quad/config/shelf — how many covers stand where on the arcade's shelf (docs/FRONTEND.md, the arcade
// row). Numbers only, so the browser can count again when a cover joins after the page has come.

/** The covers that fit beside the game on top, in two rows, in one view. */
export const SHELF_FULL = 8;

/** How many covers under the first two rows fill rows of six or eight across the whole page. */
const FILLS = [6, 8, 12, 16];

/**
 * How many of the games for later the shelf shows beside `season` covers of its own. Up to eight: enough
 * to fill it, and one fewer when that would leave an odd count. Past eight: just enough that every row
 * is full, here and under it (`shelfRows`), which is any even count from twelve.
 */
export function laterCount(season: number, available: number): number {
  if (season > SHELF_FULL) return Math.min(available, Math.max(12, season + (season % 2)) - season);
  const room = Math.min(available, Math.max(0, SHELF_FULL - season));
  return room > 0 && (season + room) % 2 === 1 ? room - 1 : room;
}

export interface ShelfRows {
  /** The covers beside the game on top: two rows of half as many. */
  readonly first: number;
  /** The covers under them, and how many of those stand in a row across the page. */
  readonly more: number;
  readonly across: number;
}

/** Where `total` covers stand, so that no row is left short. */
export function shelfRows(total: number): ShelfRows {
  if (total <= SHELF_FULL) return { first: total, more: 0, across: 0 };
  const first = FILLS.includes(total - SHELF_FULL) ? SHELF_FULL : 6;
  const more = total - first;
  return { first, more, across: more <= 8 ? more : more % 8 === 0 ? 8 : 6 };
}
