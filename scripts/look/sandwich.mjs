// Fat Sandwich for the look check, one moment at a time (docs/SANDWICH.md). Each is the same run to the tick,
// played beside the page by the game's own rules (scripts/e2e-sandwich.mjs), and the page is then held there.
import { TAUGHT, beTaught, deal, holdClock, sw } from '../e2e-sandwich.mjs';
import { HOW_TOS } from '../how-tos.mjs';

const { version } = HOW_TOS.find((h) => h.id === 'sandwich');
/** Stop the page's loop where it stands. The counter holds still from here, so it is compared like anything else. */
const freeze = (page) => page.evaluate(() => {
  globalThis.requestAnimationFrame = () => 0;
  globalThis.document.querySelector('.fat-view')?.removeAttribute('data-look');
});

const at = (name, seen, go) => ({
  path: '/sandwich',
  as: 'out',
  async walk({ page, settle, shoot }) {
    const play = page.getByRole('button', { name: 'Play', exact: true });
    if (!(await play.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before there was a game
    // The camera marks every how-to as seen each time a page loads (capture.mjs), so this is said after it, each time too.
    await page.addInitScript(([key, on]) => {
      if (on) globalThis.localStorage.setItem(key, '1');
      else globalThis.localStorage.removeItem(key);
    }, [`ac.how.sandwich.${version}`, seen]);
    await holdClock(page);
    await page.reload();
    await page.locator('.fat-canvas[data-drawn]').waitFor({ timeout: 10000 });
    await play.waitFor({ timeout: 10000 });
    if (!(await go(page, play))) throw new Error(`Fat Sandwich never got to ${name}`);
    await freeze(page);
    await page.clock.runFor(1000); // a word on its way up is gone
    await page.clock.resume();
    await settle(page);
    await shoot(name);
  },
});
const taught = (n) => async (page, play) => {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 30000);
  await play.click();
  return beTaught(page, n);
};
const run = (until, how = {}, rung = 0) => async (page, play) => {
  const beside = await deal(page, play, { rung });
  const there = await beside.play(until, { sloppy: 3, ...how });
  await beside.frame();
  if (until) return there;
  for (let i = 0; i < 30; i += 1) await page.clock.fastForward(100);
  return page.locator('.fat-over').isVisible();
};
const none = () => undefined;

export const SANDWICH = [
  at('the first thing it teaches', false, taught(0)),
  at('throwing grease, taught', false, taught(1)),
  at('picking a prize, taught', false, taught(TAUGHT.length - 2)),
  at('a run', true, run((s) => s.left < 30 && s.sides[1].stack.length > 4)),
  at('a prize to pick', true, run((s) => s.sides[0].prizes > 0 && s.sides[0].stack.length > 5, { prize: none })),
  at('greased', true, run((s) => sw.topOf(s.sides[0]).greased && s.sides[0].stack.length > 3)),
  at('pressed', true, run((s) => s.fx.some((f) => f.t === 'press' && f.seat === 0), { prize: () => 'press' })),
  at('the bell', true, run(null)),
];
