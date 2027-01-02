// Afterclass — Valentine in a real browser (docs/VALENTINE.md), walked by scripts/e2e-platform.mjs:
//
//   switched off, the page only announces it and the API answers 404
//   switched on, the arcade's cover opens the room; a visitor is asked to sign in, an account its age
//   the minute at the bus stop, a day of the story, joining a question at a time, the short version, and in the pool
//   the season over: waiting, the pairing, the match on both sides, and a player told there is none
//   a block takes the contact away at once, and the staff desk counts without a name
//
// The season is the calendar's, so the walk moves it: it rewrites the games file the stack reads
// (AFTERCLASS_GAMES_FILE, the same file for the API and the web app), and puts it back whatever happens.
import { readFileSync, writeFileSync } from 'node:fs';
import { cornerKey, howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';
const { valentine } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);

const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const seasonOf = (firstDay) => Number(firstDay.replaceAll('-', ''));
/** The first moment of each day: what the short version is made of. */
const KEY_MOMENTS = valentine.ANCHORS.map((card) => card.id);
const LOOKED_AT = [
  { width: 375, height: 667 },
  { width: 1440, height: 900 },
];

/** `t` is what the platform suite already has: its browser, its checks and its signed-in staff page. */
export async function walkValentine(t) {
  const { browser, WEB, TENANT, run, sql, go, shots, check, text, until, json, signInQuietly, staff, errors } = t;
  const file = process.env.AFTERCLASS_GAMES_FILE;
  if (!file) {
    check('Valentine can be walked in this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to the games file the API and the web app read');
    return;
  }
  const was = readFileSync(file, 'utf8');
  const pin = (valentine) => writeFileSync(file, JSON.stringify({ ...JSON.parse(was), valentine }));
  const forget = async () => {
    for (const table of ['valentine_results', 'valentine_runs', 'valentine_answers', 'valentine_entries']) await sql(`DELETE FROM ${table} WHERE tenant_id = $1`, [TENANT]);
  };
  /** One state: nothing off the screen, cut off or overlapping on a phone and at a desk, and one heading. */
  const look = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of LOOKED_AT) {
      await page.setViewportSize(viewport);
      const problems = await auditLayout(page);
      check(`valentine ${name} fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
    }
    await page.setViewportSize(size);
    check(`valentine ${name} has one main heading`, (await page.locator('h1').count()) === 1);
    await shots(page, `valentine-${name}`);
  };
  const line = (page) => text(page.locator('.vl-line'));
  const says = (page, want) => page.locator('.vl-line', { hasText: want }).first().waitFor({ timeout: 10_000 });
  const key = (page, name) => page.getByRole('button', { name, exact: true });
  const acts = (page) => page.locator('.vr-act:not([aria-disabled])');
  const on = (page, name) => page.locator('button:not([aria-disabled]):not([disabled])').filter({ hasText: new RegExp(`^(${name})$`) });
  /** Do the first thing in every moment left of what is on screen, a day or the short version. How many that was. */
  const playOn = async (page) => {
    for (let n = 1; n <= 20; n += 1) {
      await acts(page).first().click();
      await on(page, 'Next|Next day|Done').waitFor();
      if (await on(page, 'Next day|Done').count()) return n;
      await on(page, 'Next').click();
    }
    return 0;
  };

  const contexts = [];
  const person = async (handle, { first = false } = {}) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    if (!first) await howTosSeen(context);
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (err) => errors.push(`valentine: ${err}`));
    const id = handle ? await signInQuietly(context, handle) : null;
    return { id, handle, context, page };
  };
  const post = async (who, path, data) => {
    const res = await who.context.request.post(`${WEB}/api/v1/valentine/${path}`, { data });
    if (!res.ok()) throw new Error(`${who.handle} ${path}: ${res.status()} ${await res.text()}`);
    return res;
  };
  /** Someone who plays only the short version and joins, through the API as the page would. */
  const shortOnly = async (who, entry) => {
    await who.context.request.patch(`${WEB}/api/v1/account`, { data: { adult: true } });
    for (const card of KEY_MOMENTS) await post(who, 'answer', { card, option: 0 });
    await post(who, 'join', { ...entry, shown: true });
  };

  try {
    await forget();
    const visitor = await person();
    // Whatever a run was started with, off is where this begins.
    pin({ enabled: false });
    await go(visitor.page, `${WEB}/valentine`);
    check('valentine off: the page is one line with nothing to press, and the API answers 404', /^(Coming soon|Closed for now)\.$/.test(await line(visitor.page)) && (await visitor.page.locator('.vl button, .vl a').count()) === 0 && (await visitor.context.request.get(`${WEB}/api/v1/valentine`)).status() === 404);

    // The third day of a season: the campus's own today is read back from the server, not guessed.
    const guess = addDays(new Date().toISOString().slice(0, 10), -4);
    pin({ enabled: true, firstDay: guess });
    const today = addDays(guess, (await json(visitor.context, '/api/v1/valentine')).round - 1);
    const first = addDays(today, -2);
    pin({ enabled: true, firstDay: first });

    await go(visitor.page, `${WEB}/arcade`);
    const cover = visitor.page.locator('a.ac-cover[href="/valentine"]');
    check("the arcade's cover opens the room once it is on", (await cover.count()) === 1 && (await text(visitor.page.locator('.ac-game', { has: cover }).locator('.ac-when'))) === 'Out now');
    await cover.click();
    await says(visitor.page, 'Sign in to play.');
    await look(visitor.page, 'visitor');

    const ana = await person(`vda${run}`, { first: true });
    // An account from before the 18 and over line is taken to it, and led back here (ADR-0059).
    await sql('UPDATE "User" SET "adultAttestedAt" = NULL, "ageLineAt" = NULL WHERE id = $1', [ana.id]);
    const ben = await person(`vdb${run}`);
    const cal = await person(`vdc${run}`);
    await go(ana.page, `${WEB}/valentine`);
    await ana.page.getByRole('heading', { name: 'Afterclass is 18 and over.' }).waitFor();
    await ana.page.getByRole('button', { name: 'I’m 18 or older' }).click();
    await ana.page.waitForURL((url) => url.pathname === '/valentine');
    await says(ana.page, 'Day 1.');
    const hung = await cornerKey(ana.page, 'How to play');
    check('valentine: its "?" is on the game, clear of the bar and of its words', hung.ok, JSON.stringify(hung));
    check('valentine: a player starts on the bus beside an empty seat, with a day to play, and joining apart from it', (await ana.page.locator('.vr-picture[data-place="bus"]').count()) === 1 && (await ana.page.locator('.vr-hearts').count()) === 0 && (await key(ana.page, 'Get matched').count()) === 1);
    await look(ana.page, 'home');

    // The first Play is the minute at the stop: nothing of it is sent (docs/VALENTINE.md §3d).
    const wrote = [];
    ana.page.on('request', (r) => r.method() === 'POST' && r.url().includes('/valentine/') && wrote.push(r.url()));
    await key(ana.page, 'Play').click();
    await ana.page.locator('.vr-picture[data-place="stop"]').waitFor();
    await ana.page.getByText('Do what you would really do.').waitFor();
    await look(ana.page, 'practice');
    await acts(ana.page).first().click();
    await on(ana.page, 'Next').click();
    await acts(ana.page).first().click();
    await on(ana.page, 'Get on the bus').click();
    await ana.page.getByText('I am into').waitFor();
    check('valentine: the minute at the stop is sent nowhere', wrote.length === 0, wrote.join());
    await look(ana.page, 'into');
    await key(ana.page, 'Men').click();
    await on(ana.page, 'Get on').click();
    await ana.page.getByRole('button', { name: 'Dre' }).click();
    await look(ana.page, 'who');
    await on(ana.page, 'Look at Dre').click();
    await acts(ana.page).first().waitFor();
    await key(ana.page, 'Back').click();
    await says(ana.page, 'Day 1.');
    await key(ana.page, 'Play').click();
    await acts(ana.page).first().waitFor();
    check('valentine: the minute at the stop opens by itself once', (await ana.page.locator('.vr-picture[data-place="stop"]').count()) === 0);
    await playOn(ana.page);
    const own = await json(ana.context, '/api/v1/valentine');
    check('valentine: a finished day is kept whole and signs nobody up', Object.keys(own.answers).length === 7 && own.entry === null, JSON.stringify(own.answers));
    await look(ana.page, 'day-end');
    await on(ana.page, 'Next day').click();
    await ana.page.locator('.vl-bar', { hasText: 'Day 2.' }).waitFor();
    await look(ana.page, 'day-2');
    await key(ana.page, 'Back').click();
    await says(ana.page, 'Day 2.');
    check('valentine: a player who only played can already take it back', (await key(ana.page, 'Leave').count()) === 1);

    await key(ana.page, 'Get matched').click();
    for (const pick of ['Woman', 'Men', 'Open to either', 'Instagram']) {
      if (pick === 'Woman') await look(ana.page, 'join');
      await key(ana.page, pick).click();
      await key(ana.page, 'Next').click();
    }
    await ana.page.locator('#vl-contact').fill('not a handle');
    await key(ana.page, 'Join').click();
    await ana.page.locator('.vl-note[role="alert"]').waitFor();
    check('valentine: a contact that cannot be one is refused in words, and nothing is stored', (await text(ana.page.locator('.vl-note'))).length > 10 && (await json(ana.context, '/api/v1/valentine')).entry === null);
    check('valentine: the screen that joins says who sees the contact', (await line(ana.page)) === 'Only your match sees it.');
    await look(ana.page, 'contact');
    // Someone else signs in from another tab of the same browser: what Ana typed is not theirs to see or send.
    const hers = await ana.context.cookies();
    await signInQuietly(ana.context, `vde${run}`);
    await ana.page.evaluate(() => globalThis.dispatchEvent(new Event('focus')));
    await until(() => ana.page.locator('.vr-hearts').count(), (n) => n === 0);
    await says(ana.page, 'Day 1.');
    await key(ana.page, 'Get matched').click();
    check('valentine: a form one player left half done is not up for the next to sign in', (await ana.page.locator('.vl-stage [aria-pressed="true"], .vl-stage [aria-checked="true"], .vl-stage input:checked').count()) === 0 && (await key(ana.page, 'Next').isDisabled()) && (await ana.page.locator('.vr-picture').count()) === 0);
    await ana.context.clearCookies();
    await ana.context.addCookies(hers);
    await go(ana.page, `${WEB}/valentine`);
    await key(ana.page, 'Get matched').click();
    for (const pick of ['Woman', 'Men', 'Open to either', 'Instagram']) {
      await key(ana.page, pick).click();
      await key(ana.page, 'Next').click();
    }
    await ana.page.locator('#vl-contact').fill(`@ana.${run}`);
    await key(ana.page, 'Join').click();
    await acts(ana.page).first().waitFor();
    check('valentine: joining goes straight to the key moments still open', (await text(ana.page.locator('.vl-count'))) === '2/14');
    await look(ana.page, 'short');
    // The page reads the room again while she plays (she came back to the tab), and
    // that read is slow: the server answered it before her first answer was stored, and it lands after. Every
    // later read is held until the check is done, so none of them can put the page right.
    const gate = () => { let open; const opened = new Promise((resolve) => (open = resolve)); return { open, opened }; };
    const [read, land, rest] = [gate(), gate(), gate()];
    let caught = false;
    const slow = async (route) => {
      const mine = !caught && route.request().url().endsWith('/valentine');
      if (mine) caught = true;
      const response = await route.fetch();
      if (mine) read.open();
      await (mine ? land : rest).opened;
      await route.fulfill({ response }).catch(() => undefined);
    };
    await ana.page.route('**/api/v1/valentine', slow);
    await ana.page.evaluate(() => globalThis.dispatchEvent(new Event('focus')));
    await read.opened;
    await ana.page.route('**/api/v1/account', slow);
    const asked = await line(ana.page);
    await acts(ana.page).first().click();
    await on(ana.page, 'Next').waitFor();
    const late = ana.page.waitForResponse((r) => r.url().endsWith('/api/v1/valentine')).then((r) => r.finished());
    land.open();
    await late;
    await ana.page.waitForTimeout(200);
    await on(ana.page, 'Next').click();
    await acts(ana.page).first().waitFor();
    check('valentine: a slow read that a press overtook does not take the answer back', (await line(ana.page)) !== asked, asked);
    rest.open();
    await ana.page.unrouteAll({ behavior: 'wait' });
    check('valentine: the short version is one moment of each day left', (await playOn(ana.page)) === 12);
    await on(ana.page, 'Done').click();
    await ana.page.getByText('You are in. Matches come out').waitFor();
    await look(ana.page, 'in');

    await shortOnly(ben, { gender: 'man', into: ['woman'], goal: 'serious', contact: { kind: 'phone', value: '(732) 555-0100' } });
    await shortOnly(cal, { gender: 'man', into: ['man'], goal: 'open', contact: { kind: 'snapchat', value: 'cal-snaps' } });

    // Two weeks pass: the same answers, in a season whose last day was yesterday and whose matches are seconds away.
    const over = addDays(today, -14);
    for (const table of ['valentine_answers', 'valentine_entries']) await sql(`UPDATE ${table} SET season = $1 WHERE season = $2 AND tenant_id = $3`, [seasonOf(over), seasonOf(first), TENANT]);
    pin({ enabled: true, firstDay: over, revealAt: new Date(Date.now() + 15_000).toISOString() });
    await go(ana.page, `${WEB}/valentine`);
    check('valentine: between the last day and the matches the room says when they come out', /^Matches come out /.test(await line(ana.page)), await line(ana.page));
    await look(ana.page, 'waiting');
    // The page moves on by itself: nobody reloads it. The pairing pass runs once a minute.
    await ana.page.locator('.vl-line', { hasText: `@${ben.handle}` }).waitFor({ timeout: 120_000 });
    const match = (await json(ana.context, '/api/v1/valentine')).match;
    check('valentine: the match is the player who played alike, and exactly what they chose to share', JSON.stringify(Object.keys(match).sort()) === '["agreed","both","contact","handle","look","shared","state"]' && match.handle === ben.handle && match.contact.value === '+17325550100' && match.agreed === 14 && match.both.length === 3, JSON.stringify(match));
    check('valentine: the contact opens in the app it is for', (await ana.page.locator('a.vl-key').getAttribute('href')) === 'sms:+17325550100');
    check('valentine: the two of them sit together on the bus', (await ana.page.locator('.vr-picture[data-place="lastbus"]').count()) === 1 && match.look === (await json(ben.context, '/api/v1/account')).card.look);
    await look(ana.page, 'match');
    await go(ben.page, `${WEB}/valentine`);
    await says(ben.page, `@${ana.handle}`);
    check('valentine: the other side sees the same match', (await ben.page.locator('a.vl-key').getAttribute('href')) === `https://www.instagram.com/ana.${run}/`);
    await go(cal.page, `${WEB}/valentine`);
    await says(cal.page, 'No match this year.');
    check('valentine: a player nobody fit is told so, and shown no one', (await cal.page.getByText('Nobody in the pool fit who you are into, both ways.').count()) === 1 && (await cal.page.locator('.vl a').count()) === 0);
    await look(cal.page, 'none');

    await go(staff, `${WEB}/admin/valentine`);
    await staff.locator('.ad-counts').nth(1).waitFor();
    const desk = await staff.locator('.ac-room').innerText();
    check('valentine: the staff desk counts the pool and the pair, and names nobody', /In the pool\s*3/i.test(desk) && /Pairs made\s*1/i.test(desk) && /Nobody fit\s*1/i.test(desk) && ![ana, ben, cal].some((p) => desk.includes(p.handle)), desk.replace(/\s+/g, ' ').slice(0, 300));
    await shots(staff, 'desk-valentine');

    await key(ana.page, 'Block').click();
    await ana.page.locator('dialog[open]').getByRole('button', { name: 'Block' }).click();
    await says(ana.page, 'Your match is no longer here.');
    await look(ana.page, 'gone');
    const after = await json(ben.context, '/api/v1/valentine');
    check('valentine: a block takes the contact away from the other side at once', JSON.stringify(after.match) === '{"state":"gone"}', JSON.stringify(after.match));

    await key(ana.page, 'Leave').click();
    await ana.page.locator('dialog[open]').getByRole('button', { name: 'Leave' }).click();
    await says(ana.page, 'You were not in the pool.');
    const kept = async () => {
      let rows = 0;
      for (const table of ['valentine_answers', 'valentine_entries', 'valentine_results']) rows += (await sql(`SELECT 1 FROM ${table} WHERE user_id = $1`, [ana.id])).length;
      return rows;
    };
    const left = await until(kept, (n) => n === 0);
    check('valentine: leaving deletes everything the player gave', left === 0, `${left} row(s) left`);
  } finally {
    writeFileSync(file, was);
    await forget();
    for (const context of contexts) await context.close();
  }
}
