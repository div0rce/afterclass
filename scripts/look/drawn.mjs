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

/**
 * How the camera's browser is started. By itself Chromium paints only the part of a page that changed, over its old
 * drawing, and the seam comes out a few shades off: the room with its window lit was two pictures, by what had been
 * pressed before it (51 pixels on one run in four, Jan 2). With this it paints every piece whole.
 */
export const CAMERA = ['--disable-partial-raster'];

/**
 * Paint the whole page again in one go. Chromium paints only the strips something has passed over, and a round
 * corner painted in strips comes out a few shades off one painted whole. So a page where something has been moving
 * (the phone's box over Eyes Down's answers) differs by a dozen pixels from run to run, by which frames were drawn.
 * It waits by the clock on the wall, as such a page may have had its frames stopped.
 */
export async function freshPaint(page, wait = () => new Promise((done) => setTimeout(done, 60))) {
  const visible = (how) => page.evaluate((v) => { document.documentElement.style.visibility = v; }, how);
  await visible('hidden');
  await page.screenshot(); // the empty page is really drawn, whatever the machine is busy with
  await visible('');
  await wait();
}

/**
 * The camera tried on a page made to come out in strips: a box walked over the same keys by three ways to the same
 * place has to give one photograph, as the browser was started (`CAMERA`) and after a `freshPaint`. Every look check
 * starts with this.
 */
export async function paintsWhole(browser) {
  const shots = new Set();
  for (const fresh of [false, true]) for (const walk of [[], [[184.3, 20.5], [186.7, 42.6], [190.2, 71.4]], [[182.5, 11.2], [189.1, 55.3]]]) {
    const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
    try {
      await page.setContent(`<style>i,b{position:absolute;box-sizing:border-box;border:2px solid #0b0d1a;border-radius:14px;width:233px;height:56px;background:#fff}
        b{width:78px;height:78px;border-width:6px;background:rgb(150 240 210/.7)}</style>
        <i style="left:20px;top:80px"></i><i style="left:261px;top:80px"></i><i style="left:20px;top:144px"></i><i style="left:261px;top:144px"></i><b></b>`);
      for (const [x, y] of [...walk, [400, 20]]) {
        await page.evaluate(([left, top]) => { document.querySelector('b').style.cssText = `left:${left}px;top:${top}px`; }, [x, y]);
        await page.screenshot();
      }
      if (fresh) await freshPaint(page);
      shots.add((await page.screenshot()).toString('base64'));
    } finally {
      await page.close();
    }
  }
  if (shots.size !== 1) throw new Error('the look check photographs the strips something passed over (scripts/look/drawn.mjs, CAMERA)');
}
