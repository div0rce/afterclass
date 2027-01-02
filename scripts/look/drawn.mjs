// Afterclass — what the look check knows about the pictures a page draws by itself (docs/TESTING.md §5.3).
// A canvas is empty until its script has painted it, and an empty one holds as still as a painted one: a
// photograph taken too early looks finished. Each of these gets `data-drawn` when it is painted, and the
// camera waits for all of them.
/* global document */

/** Every element the site marks `data-drawn` once it is painted. */
export const DRAWN = ['.hs-ground', '.hl-art', '.bo-hall canvas', '.gr-canvas', '.fat-canvas', '.fat-built'];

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

/**
 * A photograph taken three times over with nothing changed between them. Two is not enough: a picture of a whole
 * page resizes the window for a moment, and a strip that is put back in place by its page (Blackout's halls) was
 * caught on its neighbor twice running, on a busy machine. Each is set beside the first of its run, so a slow change
 * does not pass for none.
 */
export async function steadyShot(take, wait, { same = 3, most = 10, alike = (a, b) => a.equals(b) } = {}) {
  let last = await take();
  let first = last;
  let run = 1;
  for (let i = 1; i < most && run < same; i += 1) {
    await wait();
    last = await take();
    if (await alike(first, last)) run += 1;
    else [first, run] = [last, 1];
  }
  return { shot: last, steady: run >= same };
}
