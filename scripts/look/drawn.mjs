// Afterclass — what the look check knows about the pictures a page draws by itself (docs/TESTING.md §5.3).
// A canvas is empty until its script has painted it, and an empty one holds as still as a painted one: a
// photograph taken too early looks finished. Each of these gets `data-drawn` when it is painted, and the
// camera waits for all of them.
/* global document */

/** Every element the site marks `data-drawn` once it is painted. */
export const DRAWN = ['.hs-ground', '.hl-art', '.bo-hall canvas'];

/** Whichever of them is on the page and still empty. */
export const UNDRAWN = DRAWN.map((each) => `${each}:not([data-drawn])`).join(', ');

/**
 * The sun and the moon stand where they are over campus right now, a step further every couple of minutes. They
 * are painted over (data-look="live"), but the patch would move with them, so they are hung in one place first.
 * It runs inside the page, so it can use nothing from this file.
 */
export function hangTheSky() {
  for (const body of document.querySelectorAll('.hs-body')) {
    body.style.left = '-9px';
    body.style.top = '-165px';
  }
}
