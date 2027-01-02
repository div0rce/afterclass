// Afterclass — a player's own next step in each game, for the look check (docs/FEED.md §7.15): its card in the
// feed, what their character says of it on the arcade's stage (ADR-0066; a band where no game is on a stage), and
// the line under a finished round. Which game and which step are the
// server's choice, so the server's answers are given here, in the words core would have written for them.
// That the real server offers every game, and only open ones, is walked by platform-turns.integration.test.ts.
import { pathToFileURL } from 'node:url';
import { deal as dealExam, drawHall, holdClock } from '../e2e-exam.mjs';
import { deal as dealSandwich, sw } from '../e2e-sandwich.mjs';
import { STATES as CAMPS } from './ground.mjs';
import { freshPaint } from './drawn.mjs';

// The page of the commit this branch left is asked in its own words; before there were any it has none of these screens.
const side = (pkg) => (process.env.LOOK_APP ? new URL(`../../../../packages/${pkg}/dist/index.js`, pathToFileURL(`${process.env.LOOK_APP}/`)) : new URL(`../../packages/${pkg}/dist/index.js`, import.meta.url)).href;
const { turns } = await import(side('core'));
const { GAMES, titleOf } = await import(side('config'));
const ZONE = 'America/New_York';

/** One step in each game, the longest words it has; every kind of step is here at least once. */
const TURNS = [
  ['bus', { kind: 'buy', item: 'bag', level: 2 }],
  ['exam', { kind: 'save', item: 'lens', level: 2, more: 1180 }],
  ['sandwich', { kind: 'cook', rung: 6, special: 'Stacked double' }],
  ['deadline', { kind: 'night', night: 3, done: 2, of: 5 }],
  ['squirrels', { kind: 'twist', twist: 'rush', ends: '2027-02-01T05:00:00Z' }],
  ['ground', { kind: 'camp', day: 41, waited: true }],
  ['rps', { kind: 'new' }],
  ['daily', { kind: 'today' }],
  ['list', { kind: 'plain' }],
];
const offers = turns
  ? TURNS.map(([id, turn]) => {
    const game = { game: id, name: titleOf(id, false), tagline: GAMES.find((g) => g.id === id).tagline, path: `/${id}`, turn };
    return { ...game, words: turns.wordsOf(game, ZONE) };
  })
  : [];
const offer = (id) => {
  const { game, name, words } = offers.find((o) => o.game === id);
  return { game, name, ...words };
};

/** The line under a result is the server's pick and so is painted over everywhere else; here it is always `id`, and looked at. */
export async function offered(page, id) {
  if (turns) await page.route('**/api/v1/next/game?**', (route) => route.fulfill({ json: { next: offer(id) } }));
}
export async function lookedAt(page) {
  if (!turns) return;
  await page.locator('.ng-next[data-game]').waitFor({ timeout: 10000 });
  await page.locator('.ng-next').evaluate((el) => el.removeAttribute('data-look'));
}

/** A signed-in player's finished round. `go` plays one to its end; nothing here is kept by the server. */
const round = (id, next, name, go) => ({
  path: `/${id}`,
  as: 'active',
  async walk(tools) {
    const { page, settle, shoot } = tools;
    if (!turns) return;
    await offered(page, next);
    if ((await go(tools)) === false) throw new Error(`${id} never got to its result`);
    await lookedAt(page);
    await settle(page);
    await shoot(name);
  },
});
/** A solo run as the server deals and scores it, the same one every time. */
const scored = async (page, id, home, deal, done) => {
  await page.route(`**/api/v1/runs/${id}`, (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 201, json: { id: 'lookrun', ...deal } }) : route.fulfill({ json: { open: true, best: 840, today: 610, top: [], color: '#cc0033', words: null, ...home } })));
  await page.route(`**/api/v1/runs/${id}/lookrun`, (route) => route.fulfill({ json: { score: 847, before: 840, place: 2, of: 9, ...done } }));
};
const stop = (page) => page.evaluate(() => { globalThis.requestAnimationFrame = () => 0; });
const hide = (page, parts) => page.locator(parts).evaluateAll((els) => els.forEach((el) => { el.style.visibility = 'hidden'; }));

const RESULTS = [
  round('bus', 'exam', 'a run that ended, and another game', async ({ page }) => {
    const gear = { coins: 120, kit: {}, reach: 2 };
    const { bus } = await import(side('core'));
    await scored(page, 'bus', { gear }, { seed: 7, version: bus.RULES.version, kind: 'plain', kit: {} }, {});
    await page.reload();
    await page.clock.install();
    const key = page.getByRole('button', { name: /^(Beat your|Play today's)/ });
    await key.waitFor({ timeout: 10000 });
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
    await key.click();
    const over = page.locator('.lb-over');
    for (let i = 0; i < 300 && (await over.count()) === 0; i += 1) {
      await page.keyboard.press('ArrowDown');
      await page.clock.fastForward(150);
    }
    await over.waitFor({ timeout: 1000 });
    await page.clock.resume();
    await stop(page);
    await hide(page, '.lb-canvas, .lb-fx, .lb-top, .lb-big, .lb-stats dd, .lb-score small');
    return true;
  }),
  round('exam', 'squirrels', 'a run that ended, and another game', async ({ page }) => {
    const { exam } = await import(side('core'));
    await scored(page, 'exam', { gear: { coins: 120, kit: {} } }, { seed: 7, version: exam.RULES.version, kind: 'plain', kit: {} }, {});
    await holdClock(page);
    await page.reload();
    const key = page.getByRole('button', { name: /^Today/ });
    await key.waitFor({ timeout: 10000 });
    const run = await dealExam(page, key, { counted: true });
    await drawHall(page, false);
    if (!(await run.play(null, { bold: true }))) return false;
    await drawHall(page, true);
    await run.frame();
    await page.locator('.ex-gpa').waitFor({ timeout: 5000 });
    await stop(page);
    await hide(page, '.ex-canvas');
    await page.locator('.ex-canvas').evaluate((el) => el.removeAttribute('data-look'));
    await page.clock.runFor(1000);
    await page.clock.resume();
    await freshPaint(page);
    return true;
  }),
  round('sandwich', 'deadline', 'a run that ended, and another game', async ({ page }) => {
    const day = '2027-01-15';
    await scored(page, 'sandwich', { rung: 1, day }, { seed: 7, version: sw.RULES.version, kind: 'plain', kit: {}, rung: 1, day }, { cleared: false });
    await holdClock(page);
    await page.reload();
    await page.locator('.fat-canvas[data-drawn]').waitFor({ timeout: 10000 });
    const key = page.getByRole('button', { name: 'Play', exact: true });
    await key.waitFor({ timeout: 10000 });
    const beside = await dealSandwich(page, key, { counted: true });
    await beside.play(null, { sloppy: 3 });
    await beside.frame();
    for (let i = 0; i < 30; i += 1) await page.clock.fastForward(100);
    await page.locator('.fat-over').waitFor();
    await stop(page);
    await page.clock.runFor(1000);
    await page.clock.resume();
    await hide(page, '.fat-canvas');
    return true;
  }),
  round('squirrels', 'sandwich', 'a match that ended, and another game', async ({ page }) => {
    await page.getByRole('radio', { name: 'Computer' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.locator('.sq-clock').filter({ hasText: /^1:2/ }).waitFor({ timeout: 15000 }); // past the count-in
    await page.getByRole('button', { name: 'Give up' }).click();
    await page.locator('[data-quit-yes]').click();
    await page.locator('.sq-verdict').waitFor({ timeout: 10000 });
    await stop(page);
    // A rank moves with every match this player has lost, and the day's rule with the day.
    await hide(page, '.sq-canvas, .sq-top, .sq-dock, .sq-count, .sq-rating, .sq-goal');
    return true;
  }),
  ...['they took everything', 'the last night'].map((ending) => round('ground', 'bus', `${ending}, and another game`, async ({ page }) => {
    const view = CAMPS.find(([name]) => name === ending)[1];
    await page.route('**/api/v1/ground', (route) => route.fulfill({ json: { open: true, now: 1, best: 41, looking: null, me: null, camp: null, over: null, ...view } }));
    await page.reload();
    await page.locator('.gr-verdict').waitFor({ timeout: 10000 });
    return true;
  })),
];

export const NEXT_GAME = [
  {
    path: '/feed',
    as: 'active',
    async walk({ page, settle, shoot }) {
      if (!turns) return;
      await page.route('**/api/v1/feed/mix**', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { cards: offers.map((o, slot) => ({ id: `g-${o.game}`, slot, kind: 'game', ...o })), next: null, opensAt: null } }) : route.fulfill({ status: 204 })));
      // The campus's news first, as ever, and one card of it: the mix starts where the news ends.
      await page.route('**/api/v1/feed', async (route) => {
        const real = await (await route.fetch()).json();
        await route.fulfill({ json: { ...real, cards: real.cards.slice(0, 1) } });
      });
      await page.reload();
      await settle(page);
      for (const [i, { game }] of offers.entries()) {
        const card = page.locator('.fd-card[data-kind="game"]').nth(i);
        await card.waitFor({ timeout: 8000 });
        await card.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
        await settle(page);
        await shoot(`your next step in ${game}`);
        // A cover has the game's name across its top, and a short phone once cut it off there: EYES read as half a word.
        const size = page.viewportSize();
        if (size.width > 600) continue;
        await page.setViewportSize({ width: 375, height: 667 });
        const cut = await card.evaluate((el) => {
          const art = el.querySelector('.fd-cover > svg');
          const scene = el.querySelector('.fd-cover');
          if (!art) return 0;
          const [a, s] = [art.getBoundingClientRect(), scene.getBoundingClientRect()];
          // How far the top of the drawing stands over the top of the scene, by its box or inside it.
          return Math.round(Math.max(s.top - a.top, s.top - art.getScreenCTM().f));
        });
        if (cut > 1) throw new Error(`the card of ${game} cuts ${cut} px off the top of its cover on a short phone`);
        await page.setViewportSize(size);
      }
    },
  },
  {
    path: '/arcade',
    as: 'active',
    async walk({ page, settle, shoot }) {
      let card = null;
      await page.route('**/api/v1/next', (route) => route.fulfill({ json: { decisionId: 'look', card } }));
      for (const { game } of offers) {
        card = { kind: 'play_game', ...offer(game) };
        await page.reload();
        await page.locator('.os-say:visible, .ac-whatnext:visible').first().waitFor({ timeout: 10000 });
        await settle(page);
        await shoot(`what next: ${game}`);
      }
    },
  },
  ...RESULTS,
];
