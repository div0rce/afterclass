// Afterclass — Fat Sandwich in a real browser (docs/SANDWICH.md), walked by scripts/e2e-platform.mjs and, for
// its pictures, by the look check (scripts/look/flows.mjs).
//
// What swings when comes from the run's seed, so the walk plays the same run beside the page: it knows the
// seed, steps the game's own rules here with the page's clock (which it moves by hand), and does on the page
// what it does here. Whatever the page then says must be what the rules say.
import { nextGameOnly } from './e2e-next-game.mjs';
import { howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';
import { dealtEarlier } from './e2e-dealt-earlier.mjs';

const sw = await import(new URL('../packages/sandwich/dist/index.js', import.meta.url).href);
const { runs } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);
export { sw };
const TICK = 1000 / sw.TPS;
/** A frame while nothing has to be timed, and one while something does. */
const LONG = 100;
const SHORT = 17;

/** Stop the page's own clock, so that nothing happens in it but what the walk lets happen. Before its address is opened. */
export const holdClock = (page) => page.clock.install();
const pause = async (page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 30000);

/** Press Play (or Again) and know the run's seed and cook: the page's own dice for a visitor, the server's for a student. */
export async function deal(page, key, { counted = false, roll = 0.25, rung = 0 } = {}) {
  await pause(page);
  if (counted) {
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/runs/sandwich'));
    await key.click();
    const dealt = await (await answer).json();
    await page.locator('.fat-dock').waitFor();
    return beside(page, dealt.seed, dealt.rung, dealt.day);
  }
  await page.evaluate((n) => { Object.assign(globalThis, { realRandom: Math.random }); Math.random = () => n; }, roll);
  await key.click();
  await page.locator('.fat-dock').waitFor();
  await page.evaluate(() => { Math.random = globalThis.realRandom; });
  return beside(page, 1 + Math.floor(roll * (runs.SEED_MAX - 1)), rung, await page.evaluate(() => new Date().toLocaleDateString('en-CA')));
}

/** A run kept in step with the one on the page. */
function beside(page, seed, rung, day) {
  const s = sw.RULES.start(seed, { rung, day });
  let owed = 0;
  let first = true;
  async function frame(ms = LONG) {
    await page.clock.fastForward(ms);
    owed += first ? 0 : ms;
    first = false;
    while (owed >= TICK * 0.75 && !sw.over(s)) {
      owed -= TICK;
      sw.step(s);
    }
  }
  const PRIZE = { press: 1, giant: 2, rush: 3 };
  async function act(nums, keys) {
    if (!sw.touch(s, nums)) return;
    if (nums[0] === 0) await (keys ? page.keyboard.press(' ') : page.mouse.click(...middle(page)));
    else if (nums[0] === 1) await (keys ? page.keyboard.press('g') : page.locator('.fat-grease').click());
    else if (keys) await page.keyboard.press(String(PRIZE[sw.PRIZES[nums[1]]]));
    else await page.locator(`.fat-prizes [data-use=${sw.PRIZES[nums[1]]}]`).click();
  }
  return {
    state: s,
    frame,
    act,
    /** Play on until `until(state)` or the bell. `sloppy`: how far off the middle a drop may land. */
    async play(until, { keys = false, sloppy = 1.2, prize = (x) => sw.PRIZES.find((p) => sw.canUse(x, 0, p)), toss = true } = {}) {
      for (let n = 0; n < 6000; n += 1) {
        if (until?.(s)) return true;
        if (sw.over(s)) return !until;
        const me = s.sides[0];
        const off = Math.abs(me.cur.x - sw.topOf(me).x);
        const ready = sw.canDrop(s, 0) && me.pause <= 0 && me.cur.age > 0.25;
        const want = me.prizes > 0 ? prize(s) : undefined;
        if (want) await act(sw.useOf(want), keys);
        else if (toss && me.grease > 0 && s.sides[1].stack.length > 3) await act(sw.TOSS, keys);
        else if (ready && off <= sloppy) await act(sw.DROP, keys);
        await frame(ready && off < 8 ? SHORT : LONG / 2);
      }
      return false;
    },
  };
}
const middle = (page) => {
  const { width, height } = page.viewportSize();
  return [Math.round(width / 2), Math.round(height * 0.55)];
};

/**
 * What the first play says, in order, and what the player does when it is said. The round stops and waits at
 * each, so a player who takes two and a half seconds to read is never late. The words are the lesson's own
 * (apps/web/src/platform/sandwich-lesson.ts): change them there and here.
 */
const tap = (page) => page.mouse.click(...middle(page));
export const TAUGHT = [
  ['Tap now to drop it', tap],
  ['Dead center earns grease. Throw it.', (page) => page.locator('.fat-grease').click()],
  ['Dead center again. Tap.', tap],
  ['Three in a row wins a prize', tap],
  ['Pick your prize', (page) => page.locator('.fat-prizes [data-use=giant]').click()],
  ['Most layers at the bell wins', null],
];
/** Let the page's clock run, a frame at a time. */
const pass = async (page, ms) => {
  for (let t = 0; t < ms; t += 34) await page.clock.fastForward(34);
};
/** Be taught up to the line `upTo` (its place in TAUGHT), which is left on the screen, waiting. True when every line before it came. */
export async function beTaught(page, upTo) {
  for (const [n, [say, move]] of TAUGHT.entries()) {
    const line = page.getByText(say, { exact: true });
    for (let i = 0; i < 90 && !(await line.isVisible()); i += 1) await pass(page, 68);
    if (!(await line.isVisible())) return false;
    if (move) await pass(page, 2500);
    if (n === upTo) return true;
    if (move) await move(page);
  }
  return true;
}

/** What the page says of a run against what the rules say: both counts, the grease in hand and the clock. */
async function agrees(page, s) {
  const [mine, theirs, grease, left] = await page.evaluate(() => {
    const $ = (q) => globalThis.document.querySelector(q);
    return [$('.fat-plate[data-seat="0"] b').textContent, $('.fat-plate[data-seat="1"] b').textContent, !$('.fat-grease').disabled, $('.fat-clock').textContent];
  });
  const [says, is] = [[+mine, +theirs, grease, Number(/\d+$/.exec(left)?.[0])], [sw.count(s.sides[0]), sw.count(s.sides[1]), s.sides[0].grease > 0, Math.ceil(s.left)]];
  return { ok: JSON.stringify(says) === JSON.stringify(is), why: `the page says ${says}, the rules ${is}` };
}

export async function walkSandwich(t) {
  const { browser, WEB, TENANT, go, shots, check, text, sql, json, playerContext, sizes, errors } = t;
  const open = async (storageState, seen = true) => {
    const context = await browser.newContext({ viewport: sizes.phone, ...(storageState ? { storageState } : {}) });
    await howTosSeen(context, seen ? {} : { except: ['sandwich'] });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`fat sandwich: ${e.message}`));
    await holdClock(page);
    await go(page, `${WEB}/sandwich`);
    await page.locator('.fat-canvas[data-drawn]').waitFor();
    return { context, page };
  };
  const fits = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      // The site's own top bar is held to its sizes by scripts/e2e-layout.mjs.
      const problems = (await auditLayout(page)).filter((p) => !p.includes('ac-bar-'));
      check(`Fat Sandwich, ${name}, fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
    }
    await page.setViewportSize(size);
  };
  const PLAY = { name: 'Play', exact: true };

  await Promise.all([visitor(), student()]);

  // ---- Somebody who has never seen it: taught by playing, then a run, by thumb ----
  async function visitor() {
    const { context, page } = await open(null, false);
    const asked = [];
    page.on('request', (r) => r.url().includes('/api/v1/runs/') && asked.push(r.url()));
    await shots(page, 'sandwich-lobby');
    await pause(page);
    await page.getByRole('button', PLAY).click();
    await page.locator('.fat-dock').waitFor();
    check('the first Play opens on a practice round that says so', (await beTaught(page, 0)) && (await page.getByText('Practice', { exact: true }).isVisible()));
    await fits(page, 'the first thing it teaches');
    await shots(page, 'sandwich-first');
    const before = Number(await text(page.locator('.fat-plate[data-seat="0"] b')));
    await pass(page, 20000);
    check('and waits for as long as the player needs', Number(await text(page.locator('.fat-plate[data-seat="0"] b'))) === before && (await page.getByText(TAUGHT[0][0], { exact: true }).isVisible()));
    const all = await beTaught(page, TAUGHT.length);
    await pass(page, 3000);
    const key = page.getByRole('button', PLAY);
    check('doing each thing as it is asked for leads through all of them, to a key that plays', all && (await key.isVisible()));
    const run = await deal(page, key);
    await run.frame();
    check('which starts a real run, with nothing more to be taught', run.state.at < 30 && (await page.getByText('Practice', { exact: true }).count()) === 0);
    await run.play((s) => s.sides[0].prizes > 0, { prize: () => undefined });
    await run.frame();
    let same = await agrees(page, run.state);
    check('three in a row by thumb wins a prize, and the page is in step with the rules', same.ok && (await page.locator('.fat-prizes [data-use=press]').isEnabled()), same.why);
    await fits(page, 'a prize to pick');
    await shots(page, 'sandwich-prize');
    await run.play((s) => s.left < 20, { sloppy: 3 });
    await run.frame();
    same = await agrees(page, run.state);
    check('and still is half a run later', same.ok, same.why);
    await shots(page, 'sandwich-run');
    const done = await run.play(null, { sloppy: 3 });
    await pass(page, 3000);
    await page.locator('.fat-over').waitFor();
    check('the bell counts what the rules count', done && (await text(page.locator('.fat-score'))) === `${sw.count(run.state.sides[0])}to ${sw.count(run.state.sides[1])}`, `${await text(page.locator('.fat-score'))} for ${run.state.sides.map(sw.count)}`);
    check('practice asks the server for nothing', asked.length === 0 && (await text(page.locator('.fat-near'))).includes('Practice'), asked.join(' '));
    await fits(page, 'the result');
    await shots(page, 'sandwich-result');
    const next = sw.beaten(run.state) ? 'Next cook' : 'Again';
    await deal(page, page.getByRole('button', { name: next, exact: true }), { roll: 0.5 });
    check('the next run is one press away', (await page.locator('.fat-over').count()) === 0);
    // The one way out of a run asks first, says what it costs, and holds the clock while it asks (docs/FRONTEND.md §9h).
    const ask = page.locator('dialog[data-quit-ask]');
    const clock = () => text(page.locator('.fat-clock'));
    await pass(page, 1000);
    await page.locator('[data-quit]').click();
    await ask.waitFor();
    const stood = await clock();
    await pass(page, 3000);
    check('quitting asks first, says what it costs, and no time passes while it does', (await text(ask)).includes('This run is not scored.') && (await clock()) === stood, `${await text(ask)} ${stood} ${await clock()}`);
    await ask.locator('[data-quit-no]').click();
    await pass(page, 3000);
    check('"Keep playing" goes on with the same run', (await ask.count()) === 0 && Number(/\d+/.exec(await clock())?.[0]) < Number(/\d+/.exec(stood)?.[0]), `${stood} then ${await clock()}`);
    await page.locator('[data-quit]').click();
    await ask.locator('[data-quit-yes]').click();
    await page.getByRole('button', PLAY).waitFor();
    check('and "Quit" leaves it for the lobby', (await page.locator('.fat-clock').count()) === 0);
    await context.close();
  }

  // ---- A student who knows it, by keyboard, and the server's own word on the score and the cook ----
  async function student() {
    const { context, page } = await open(await playerContext.storageState());
    const run = await deal(page, page.getByRole('button', PLAY), { counted: true });
    check('the server deals the first cook of the month', run.state.rung === 0);
    await run.frame();
    check('and the special of the day, which the page says as the run begins', run.state.special !== null && (await text(page.locator('.fat-big'))) === sw.SPECIALS[run.state.special].name, await text(page.locator('.fat-big')));
    // The page's clock runs ahead of the server's, which would call this run too quick to be real. It was dealt long ago.
    await dealtEarlier(sql, TENANT, 'sandwich');
    await run.play(null, { keys: true });
    await pass(page, 3000);
    await page.locator('.fat-over').waitFor();
    await page.locator('.fat-place:not(:empty)').waitFor({ timeout: 15000 });
    const score = sw.count(run.state.sides[0]);
    const home = await json(playerContext, '/api/v1/runs/sandwich');
    check('the server counts the same layers from what the keyboard did', home.best === score && (await text(page.locator('.fat-score'))).startsWith(`${score}to`), `${home.best} for ${score}`);
    check('and says where it stands today', /^\d+(st|nd|rd|th) of \d+ today$/.test(await text(page.locator('.fat-place'))), await text(page.locator('.fat-place')));
    check('beating the cook is the server’s to say, and moves the ladder up one', home.rung === (sw.beaten(run.state) ? 1 : 0), `rung ${home.rung}, ${run.state.sides.map(sw.count)}`);
    const links = await nextGameOnly(page.locator('.fat-over'), 'sandwich');
    check('the result offers another game, and no key leads to a shop', links === '', links);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.locator('.fat-board').waitFor();
    check("the lobby has today's best, and the cooks beaten", (await text(page.locator('.fat-board li[data-you] strong'))) === String(score) && (await text(page.locator('.fat-month p'))).startsWith(`${home.rung} of ${sw.COOKS.length}`), await text(page.locator('.fat-month')));
    check('and the special of the day', (await text(page.locator('.fat-special'))).includes(sw.SPECIALS[run.state.special].line), await text(page.locator('.fat-special')));
    await fits(page, 'the lobby');
    await shots(page, 'sandwich-board');
    await context.close();
  }
}
