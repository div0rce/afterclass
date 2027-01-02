// Afterclass — houses, clubs and what's on in a real browser (docs/HOUSE.md, docs/CLUBS.md), walked by
// scripts/e2e-platform.mjs:
//
//   switched off, both pages say so and the API answers 404
//   a visitor sees the street and one key; a player gets in or is caught by keyboard alone, and goes again in one press
//   a crew asks to be a house, staff mark it from the desk, its officer opens the door
//   two browsers: a player at that door, a member who takes it, and nothing the member is sent names the
//   visitor's pick before the member has chosen
//   an event posted from a phone, Going as a number and never a name, reported, and taken down by staff
//
// The switches are the operator's games file (AFTERCLASS_GAMES_FILE, the same for the API and the web app).
import { withGames } from './e2e-games-file.mjs';
import { nextGameOnly } from './e2e-next-game.mjs';
import { howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';

const LOOKED_AT = [
  { width: 320, height: 568 },
  { width: 1440, height: 900 },
];

/** `t` is what the platform suite already has: its browser, its checks and its signed-in staff page. */
export async function walkHouses(t) {
  const { browser, WEB, run, go, shots, check, text, until, json, signInQuietly, staff, errors } = t;
  const open = [];
  const person = async (handle, viewport = { width: 390, height: 844 }, more = {}) => {
    const context = await browser.newContext({ viewport, ...more });
    open.push(context);
    await howTosSeen(context);
    if (handle) await signInQuietly(context, handle);
    const page = await context.newPage();
    page.on('pageerror', (err) => errors.push(`house ${handle ?? 'visitor'}: ${err.message}`));
    return { context, page, handle };
  };
  const look = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of LOOKED_AT) {
      await page.setViewportSize(viewport);
      // The site's own top bar is the layout suite's to measure, at the sizes it promises.
      const problems = (await auditLayout(page)).filter((p) => !p.includes('ac-bar-'));
      check(`${name} fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
    }
    await page.setViewportSize(size);
  };
  const key = (page, name) => page.getByRole('button', { name, exact: true });
  const send = async (who, method, path, data) => {
    const res = await who.context.request[method](`${WEB}${path}`, data === undefined ? {} : { data });
    return { status: res.status(), body: await res.json().catch(() => ({})) };
  };

  try {
    const out = await person(null);
    // ---- Off ----------------------------------------------------------------------------------------
    await withGames({ list: { enabled: false }, clubs: { enabled: false }, halls: { enabled: false }, top: { enabled: false } }, async () => {
      for (const path of ['/list', '/whats-on']) {
        await go(out.page, `${WEB}${path}`);
        check(`${path} switched off says so`, (await out.page.getByText('Not open yet.').count()) === 1);
      }
      await go(out.page, `${WEB}/arcade`);
      check('switched off, the arcade has no row of most played games and no way to What’s on', (await out.page.locator('.ar-top, .ar-whats-on').count()) === 0);
    });

    const ana = await person(`hsa${run}`);
    const ben = await person(`hsb${run}`, { width: 1280, height: 800 }, { reducedMotion: 'reduce' });
    await withGames({ list: { enabled: false }, clubs: { enabled: false }, halls: { enabled: false } }, async () => {
      const answers = [await send(ana, 'get', '/api/v1/list'), await send(ana, 'post', '/api/v1/list/runs', { house: 'theta-nu-couch' }), await send(ana, 'get', '/api/v1/whats-on')].map((r) => r.status);
      check('switched off, the API has no house and nothing on', answers.every((s) => s === 404), answers.join());
    });

    // ---- A visitor, and a player with only a keyboard ------------------------------------------------
    await go(out.page, `${WEB}/list`);
    check('a visitor sees the street and one key, which signs them in', (await out.page.locator('.hs-house svg').count()) === 3 && (await out.page.locator('.hs a.hs-key').count()) === 1 && (await out.page.locator('.hs button').count()) === 0);
    await look(out.page, 'the street');

    await go(ben.page, `${WEB}/list`);
    await ben.page.getByRole('button', { name: 'Try Theta Nu Couch' }).focus();
    const pressed = Date.now();
    await ben.page.keyboard.press('Enter');
    const way = ben.page.locator('.hs-way:not([disabled])');
    await way.first().waitFor({ timeout: 5000 });
    check('a first move can be made inside five seconds of Play', Date.now() - pressed < 5000, `${Date.now() - pressed} ms`);
    check('the Computer at the door says it is one', (await text(ben.page.locator('.hs-who'))) === 'Computer on the door');
    await look(ben.page, 'a spot');
    const small = await ben.page.locator('.hs-way').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width < 44 || el.getBoundingClientRect().height < 44).length);
    check('every way is at least 44 points each way', small === 0);
    await shots(ben.page, 'house-spot');
    const again = key(ben.page, 'Again');
    for (let spot = 0; spot < 5; spot += 1) {
      const next = await Promise.race([way.first().waitFor({ timeout: 15000 }).then(() => 'way'), again.waitFor({ timeout: 15000 }).then(() => 'end')]);
      if (next === 'end') break;
      await way.first().focus();
      await ben.page.keyboard.press('Space');
      await until(() => ben.page.locator('.hs-way[data-end]').count(), (n) => n === 1);
    }
    await again.waitFor({ timeout: 15000 });
    const line = await text(ben.page.locator('.hs-big'));
    check('a try ends by saying how it went', /^(Got in|Caught|Sent home)/.test(line), line);
    check('and what the house was watching', (await text(ben.page.locator('.hs-end .hs-small'))).startsWith('They '), await text(ben.page.locator('.hs-end .hs-small')));
    const links = await nextGameOnly(ben.page.locator('.hs-end'), 'list');
    check('the end offers another game, and no key leads to a shop', links === '', links);
    await look(ben.page, 'the end of a try');
    await again.focus();
    await ben.page.keyboard.press('Enter');
    await way.first().waitFor({ timeout: 5000 });
    check('Again starts the next try with one press', true);

    // ---- A crew becomes a house ------------------------------------------------------------------------
    const crew = (await send(ana, 'post', '/api/v1/guilds', { name: `House ${run}`, tag: `H${run.slice(-3)}`.toUpperCase(), description: 'Checked by a browser.', visibility: 'public' })).body.slug;
    await go(ana.page, `${WEB}/guilds/${crew}`);
    await key(ana.page, 'We’re a house').click();
    await ana.page.getByText('Staff are checking you’re a real house.').waitFor();
    check('a crew nobody checked cannot open a door or post an event', (await send(ana, 'put', `/api/v1/clubs/${crew}/door`, { on: true })).status === 409 && (await send(ana, 'post', `/api/v1/clubs/${crew}/events`, { title: 'Too soon', place: 'Here', at: '2030-01-01T20:00', picture: 'food' })).status >= 400);
    await go(staff, `${WEB}/admin/clubs`);
    const ask = staff.locator('.ad-report', { hasText: `House ${run}` });
    await ask.getByRole('button', { name: 'It’s a real house' }).click();
    await staff.locator('dialog[open] textarea, dialog[open] input').first().fill('Called the office and asked.');
    await staff.locator('dialog[open]').getByRole('button', { name: 'Mark it' }).click();
    await until(() => staff.locator('.ad-report', { hasText: `House ${run}` }).count(), (n) => n === 0);
    await go(ana.page, `${WEB}/guilds/${crew}`);
    const door = ana.page.getByRole('switch', { name: 'Open the door' });
    await door.waitFor();
    check('a house staff marked keeps its door shut until an officer opens it', (await json(ben.context, '/api/v1/list')).houses.every((h) => h.name !== `House ${run}`));
    await door.click();
    await ana.page.getByRole('switch', { name: 'Shut the door' }).waitFor();

    // ---- Two browsers at one door ----------------------------------------------------------------------
    const told = [];
    ana.page.on('response', (res) => {
      if (res.url().includes('/api/v1/list/door')) void res.json().then((body) => told.push(body.run ?? body), () => {});
    });
    await go(ana.page, `${WEB}/list`);
    await ana.page.getByText('Nobody’s at the door.').waitFor();
    await ben.page.goto(`${WEB}/list`);
    // Left standing at the last one: that run is over in ten seconds by itself, or from its own screen.
    const mine = ben.page.getByRole('button', { name: `Try House ${run}` });
    if (!(await mine.waitFor({ timeout: 3000 }).then(() => true, () => false))) {
      await key(ben.page, 'Houses').waitFor({ timeout: 20000 });
      await key(ben.page, 'Houses').click();
    }
    await mine.click();
    await key(ana.page, 'Get the door').click();
    const post = ana.page.locator('.hs-way:not([disabled])');
    await post.first().waitFor({ timeout: 8000 });
    await look(ana.page, 'the door');
    await post.nth(1).click();
    await way.first().waitFor({ timeout: 8000 });
    check('the visitor is told a member has the door, and not which', (await text(ben.page.locator('.hs-who'))) === 'Member on the door' && !(await text(ben.page.locator('.hs'))).includes(ana.handle));
    await way.nth(0).click();
    const stay = key(ana.page, 'Stay');
    await stay.waitFor({ timeout: 8000 });
    const before = told.filter((r) => r?.trail?.length === 0);
    check('nothing the house is sent names the visitor’s pick before it has chosen', before.length > 0 && before.every((r) => !/"pick":/.test(JSON.stringify(r))), `${before.length} answers read`);
    await shots(ana.page, 'house-door');
    if (await stay.isVisible()) await stay.click().catch(() => {});
    const both = await Promise.all([ana, ben].map((p) => until(() => p.page.locator('.hs-doorman').count(), (n) => n > 0, 6000)));
    check('both sides see where the two of them were', both.every((n) => n > 0), both.join());

    // ---- What's on -------------------------------------------------------------------------------------
    await go(ana.page, `${WEB}/whats-on`);
    await key(ana.page, 'Post an event').click();
    const sheet = ana.page.locator('dialog[open]');
    await sheet.getByLabel('What').fill(`Dumplings ${run}`);
    await sheet.getByLabel('Where').fill('The courtyard');
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await sheet.getByLabel('Day').fill(soon);
    await sheet.getByLabel('Time').fill('19:30');
    await sheet.getByRole('button', { name: 'Food', exact: true }).click();
    await look(ana.page, 'posting an event');
    await sheet.getByRole('button', { name: 'Post', exact: true }).click();
    const card = (page) => page.locator('.wo-card', { hasText: `Dumplings ${run}` });
    await card(ana.page).waitFor();
    check('an event is posted at the hour typed', (await text(card(ana.page).locator('.wo-when'))) === '7:30 PM, The courtyard', await text(card(ana.page).locator('.wo-when')));

    await go(ben.page, `${WEB}/whats-on`);
    await card(ben.page).getByRole('button', { name: 'Going' }).click();
    await card(ben.page).getByText('1 going').waitFor();
    await go(ana.page, `${WEB}/whats-on`);
    check('its own club sees how many are going and never who', (await text(card(ana.page).locator('.wo-go .wo-small'))) === '1 going' && !JSON.stringify((await send(ana, 'get', '/api/v1/whats-on')).body).includes(ben.handle));
    await look(ana.page, 'what’s on');
    await shots(ben.page, 'whats-on');

    await card(ben.page).locator('.ac-more').click();
    await ben.page.getByRole('button', { name: 'Report event' }).click();
    await ben.page.locator('dialog[open]').getByRole('button', { name: /report/i }).click();
    await ben.page.getByText('Report sent').waitFor();
    await go(staff, `${WEB}/admin/reports`);
    const report = staff.locator('.ad-report', { hasText: `Dumplings ${run}` });
    await report.getByRole('button', { name: 'Take it down' }).click();
    await staff.locator('dialog[open] textarea, dialog[open] input').first().fill('Not a real event.');
    await staff.locator('dialog[open]').getByRole('button', { name: 'Take it down' }).click();
    await until(() => staff.locator('.ad-report', { hasText: `Dumplings ${run}` }).count(), (n) => n === 0);
    await go(ben.page, `${WEB}/whats-on`);
    check('an event staff took down is off the page', (await card(ben.page).count()) === 0);
  } finally {
    for (const context of open) await context.close();
  }
}
