// Afterclass — roommates in real browsers (docs/HOUSEHOLD.md), walked by scripts/e2e-platform.mjs:
//
//   two players on two phones: one asks the other in by username, and the bell leads them to the door
//   the list made in one tap, a photo of a chore with the phone's notes taken off it, a roommate's thumb,
//   and a third player who cannot open it
//   a chore done by both pays each of them once, and a second tick pays nothing
//   a swap asked for and agreed to, groceries by keyboard, a cost split and settled, a jar given a budget
//   each puts their own things in the room they share, and nobody moves somebody else's
//   moving out: the photos are gone, and the page is the one a player without roommates has
//   switched off, the page says so and the API answers 404
//
// What every state looks like is photographed by the look check (scripts/look/flows.mjs).
import { CHORE_PHOTO } from './chore-photo.mjs';
import { withGames } from './e2e-games-file.mjs';
import { howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';
import { paintedPhoto } from './painted-photo.mjs';

const LOOKED_AT = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 1440, height: 900 },
];
const HOME = '/api/v1/household';

/** `t` is what the platform suite already has: its browser, its checks and somebody else's signed-in context. */
export async function walkHousehold(t) {
  const { browser, WEB, run, go, shots, check, text, until, json, signInQuietly, stranger, errors } = t;
  const names = [`hha${run}`, `hhb${run}`];
  const contexts = [];
  const pages = [];
  for (const handle of names) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
    await howTosSeen(context);
    await signInQuietly(context, handle);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`household ${handle}: ${e.message}`));
    contexts.push(context);
    pages.push(page);
  }
  const [one, two] = pages;
  const at = (page) => page.locator('.hh');
  const key = (page, name) => at(page).getByRole('button', { name, exact: true });
  const said = (page, words) => page.locator('.ac-toast', { hasText: words }).first().waitFor({ timeout: 10_000 });
  const homeOf = async (i) => (await json(contexts[i], HOME)).home;
  const balance = async (i) => (await json(contexts[i], '/api/v1/wallet')).balance;
  const settled = async (page) => {
    await page.locator('.hh-front').waitFor({ timeout: 10_000 });
    await page.locator('.hh-room .hs-ground[data-drawn]').waitFor({ state: 'attached', timeout: 10_000 });
  };
  /** One state: nothing off the screen, cut off or overlapping on the smallest phone, a phone and a desk. */
  const look = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of LOOKED_AT) {
      await page.setViewportSize(viewport);
      // At 320 the bar's own name gives way to the keys beside it, on every page and on purpose (rooms.css).
      const problems = (await auditLayout(page)).filter((p) => !(viewport.width === 320 && p.includes('ac-bar-mark')));
      check(`household ${name} fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
    }
    await page.setViewportSize(size);
    check(`household ${name} has one main heading`, (await page.locator('h1').count()) === 1);
    await shots(page, `household-${name}`);
  };

  try {
    // ---- Moving in ---------------------------------------------------------------------------------------
    await go(one, `${WEB}/home`);
    await settled(one);
    await look(one, 'nobody');
    await one.getByLabel("A roommate's username").fill(`@${names[1]}`);
    await one.keyboard.press('Enter');
    await said(one, `Asked @${names[1]}.`);
    const bell = (await json(contexts[1], '/api/v1/notifications')).items;
    check('the bell tells a player who asked them in', bell.some((b) => b.line.href === '/home' && b.line.text === `@${names[0]} wants to be your roommate here`), JSON.stringify(bell).slice(0, 200));
    await go(two, `${WEB}/home`);
    await key(two, 'Move in').click();
    await said(two, 'You moved in.');
    await key(two, 'Make our list').click();
    const list = await until(() => two.locator('.hh-turn').count(), (n) => n === 8);
    check('one tap makes a list of eight chores', list === 8, `${list}`);
    const shares = [0, 0];
    for (const turn of (await homeOf(0)).list.turns) shares[names.indexOf(turn.who)] += 1;
    check('the chores are shared out evenly', shares.join() === '4,4', shares.join());

    // A window squeezed shut for a moment (as a picture of the whole page does) leaves the room drawn, not gray and drawn again.
    await one.locator('.hh-room .hs-ground[data-drawn]').waitFor({ state: 'attached', timeout: 10_000 });
    await one.evaluate(() => globalThis.document.querySelector('.hh-room .hs-ground canvas').setAttribute('data-first', ''));
    const size = one.viewportSize();
    await one.setViewportSize({ width: 4, height: 4 });
    const shut = await until(() => one.evaluate(() => globalThis.document.querySelector('.hh-room .rm-view').clientWidth), (w) => w === 0);
    await one.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))));
    await one.setViewportSize(size);
    check('the room stays drawn through a window squeezed shut', shut === 0 && (await one.locator('.hh-room .hs-ground canvas[data-first]').count()) === 1, `width ${shut}`);

    // ---- A photo -----------------------------------------------------------------------------------------
    await one.reload();
    await settled(one);
    const dishes = one.locator('.hh-turn', { hasText: 'Dishes' });
    await dishes.locator('.hh-row').press('Enter');
    check('a chore opens by keyboard', (await dishes.locator('.hh-row').getAttribute('aria-expanded')) === 'true');
    await dishes.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'image/png', buffer: Buffer.from('not a photo') });
    await said(one, 'That photo did not work.');
    await dishes.locator('input[type=file]').setInputFiles({ name: 'painted.png', mimeType: 'image/png', buffer: paintedPhoto() });
    await said(one, 'Your roommates can see it for 7 days.');
    const drawn = (page) => until(() => page.locator('.hh-photo img').evaluate((img) => (img.complete ? img.naturalWidth : 0)).catch(() => 0), (w) => w > 0);
    check('the photo shows to the one who took it', (await drawn(one)) === 720);
    await dishes.getByRole('button', { name: 'Delete photo' }).click();
    await one.locator('.hh-photo').waitFor({ state: 'detached' });
    await dishes.locator('input[type=file]').setInputFiles({ name: 'dishes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(CHORE_PHOTO, 'base64') });
    await one.locator('.hh-photo img').waitFor();
    await two.reload();
    await settled(two);
    const theirs = two.locator('.hh-turn', { hasText: 'Dishes' });
    await theirs.locator('.hh-row').click();
    check('a roommate sees it', (await drawn(two)) === 480);
    await theirs.getByRole('button', { name: 'Nice' }).click();
    check('a thumb counts', (await until(() => theirs.getByRole('button', { name: /^Nice/ }).textContent(), (s) => s.includes('1'))).includes('1'));
    const { photo } = (await homeOf(0)).list.turns.find((x) => x.common === 'dishes');
    check('nobody else can open the photo', (await stranger.request.get(`${WEB}${HOME}/photos/${photo.id}`)).status() === 404);
    await look(two, 'photo');

    // ---- A chore pays once -------------------------------------------------------------------------------
    const before = [await balance(0), await balance(1)];
    await dishes.getByRole('button', { name: names[1] }).click(); // they did it together
    await dishes.getByRole('button', { name: /^Done/ }).click();
    await said(one, '+10 tickets');
    await theirs.getByRole('button', { name: /^Done/ }).click(); // the other page does not know yet
    await said(two, 'That is done already.');
    const paid = [(await balance(0)) - before[0], (await balance(1)) - before[1]];
    check('a chore done by two pays each of them, once', paid.join() === '10,10', paid.join());

    // ---- A swap ------------------------------------------------------------------------------------------
    await two.reload();
    await settled(two);
    const hers = (await homeOf(1)).list.turns.filter((x) => !x.done);
    const wanted = hers.find((x) => x.who === names[0]);
    const offered = hers.find((x) => x.who === names[1]);
    const row = two.locator('.hh-turn', { hasText: wanted.name });
    await row.locator('.hh-row').click();
    await row.getByRole('button', { name: 'Swap', exact: true }).click();
    await row.getByRole('button', { name: new RegExp(`^${offered.name},`) }).click();
    await said(two, `Asked @${names[0]}.`);
    await one.reload();
    await one.locator('.hh-ask').getByRole('button', { name: 'Swap', exact: true }).click();
    await said(one, 'Swapped.');
    const after = (await homeOf(0)).list.turns;
    check('a swap trades the two turns', after.find((x) => x.id === wanted.id).who === names[1] && after.find((x) => x.id === offered.id).who === names[0]);

    // ---- Groceries and money -----------------------------------------------------------------------------
    await one.getByLabel('Something to buy').fill('Oat milk');
    await one.keyboard.press('Enter');
    const milk = one.getByRole('checkbox', { name: 'Oat milk' });
    await milk.press('Space');
    check('a thing is ticked off by keyboard', (await until(() => milk.getAttribute('aria-checked'), (s) => s === 'true')) === 'true');
    await key(one, 'Add a cost').click();
    await one.getByLabel('What was it?').fill('Internet');
    await one.getByLabel('Dollars').fill('60');
    await one.getByRole('group', { name: 'Which jar?' }).getByRole('button', { name: 'Bills' }).click();
    await look(one, 'cost');
    await key(one, 'Add it').click();
    await one.locator('.hh-owe', { hasText: '$30' }).waitFor();
    check('the page says who pays whom', (await text(one.locator('.hh-owe .hh-sub'))) === `@${names[1]} to you`, await text(one.locator('.hh-owe .hh-sub')));
    await one.locator('.hh-jar', { hasText: 'Bills' }).click();
    await one.getByLabel('Bills, dollars a month').fill('100');
    await one.keyboard.press('Enter');
    check('a jar empties as it is spent', (await until(() => text(one.locator('.hh-jar', { hasText: 'Bills' }).locator('.hh-sub')), (s) => s === '$40 left')) === '$40 left');
    await two.reload();
    await two.locator('.hh-owe').getByRole('button', { name: 'Paid' }).click();
    await two.getByText('All settled up.').waitFor();

    // ---- The room ----------------------------------------------------------------------------------------
    await json(contexts[1], '/api/v1/room'); // their own room, with the pieces it came with
    await two.locator('.hh-decorate').click();
    await two.waitForURL('**/home/room');
    await two.locator('.rm-dock-key', { hasText: 'Pieces' }).click();
    await two.locator('.rm-slot').first().click();
    const piece = two.locator('.rm-view .rm-piece').first();
    await piece.waitFor();
    check('two roommates stand in the room', (await two.locator('.rm-view .rm-me').count()) === 2);
    await go(one, `${WEB}/home/room`);
    await one.locator('.rm-view .rm-piece').first().click();
    await one.locator('.rm-line', { hasText: `@${names[1]}'s` }).waitFor();
    check("nobody has a key to move a roommate's piece", (await one.getByRole('button', { name: /^(Put away|Turn|Lock)/ }).count()) === 0);
    const { standing } = await json(contexts[0], `${HOME}/room`);
    const taken = await contexts[0].request.delete(`${WEB}${HOME}/room/${standing[0].itemId.split(':').slice(1).join(':')}`);
    check('and the server has none either', taken.status() === 404 && (await json(contexts[0], `${HOME}/room`)).standing.length === standing.length, `${taken.status()}`);
    await shots(one, 'household-room');

    // ---- Switched off, and moving out --------------------------------------------------------------------
    const off = await withGames({ household: { enabled: false } }, async () => {
      await go(two, `${WEB}/home`);
      await two.getByText('Not open yet').waitFor({ timeout: 10_000 });
      check('switched off, the API says nothing of a household', (await contexts[1].request.get(`${WEB}${HOME}`)).status() === 404);
      await look(two, 'off');
    });
    if (!off) check('the household can be switched off in this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a copy of the games file the stack reads');
    await go(one, `${WEB}/home`);
    await key(one, 'Move out').click();
    await one.getByRole('alertdialog').getByRole('button', { name: 'Move out' }).click();
    await one.getByText('Who do you live with?').waitFor();
    check('their photos are deleted when they move out', (await contexts[1].request.get(`${WEB}${HOME}/photos/${photo.id}`)).status() === 404);
    const left = await homeOf(1);
    check('and the one who stays keeps the list, all of it theirs', left.people.length === 1 && left.list.turns.filter((x) => !x.done).every((x) => x.who === names[1]));
  } finally {
    for (const context of contexts) await context.close();
  }
}
