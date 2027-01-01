// Afterclass — Valentine's date on the bus in a real browser (docs/VALENTINE.md §3a), walked by
// scripts/e2e-platform.mjs:
//
//   two players, one in each seat, ride day 10 from the room's own Play key, make the same choices, and the
//   server holds the same answers for both
//   the ride that could not be saved says so, and is saved by its key
//   a ride left halfway gives nothing, and a second ride changes nothing and is never sent
//   a double tap answers one moment, a thing in the picture can be touched for its key, a keyboard plays it all
//
// Like scripts/e2e-valentine.mjs it moves the season in the games file the stack reads, and puts it back.
import { readFileSync, writeFileSync } from 'node:fs';
import { howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';

const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const RIDE_DAY = 10;
const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 1440, height: 900 },
];
/** Calm, close the gap, share the song, let it throw you, be sweet, bring the friend in, ask, get off together. */
const PICKS = [0, 0, 1, 1, 0, 2, 0, 1];

export async function walkRide(t) {
  const { browser, WEB, TENANT, run, sql, go, shots, check, text, json, signInQuietly, errors } = t;
  const file = process.env.AFTERCLASS_GAMES_FILE;
  if (!file) {
    check('the date on the bus can be walked in this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to the games file the API and the web app read');
    return;
  }
  const was = readFileSync(file, 'utf8');
  const pin = (valentine) => writeFileSync(file, JSON.stringify({ ...JSON.parse(was), valentine }));
  const forget = () => sql('DELETE FROM valentine_answers WHERE tenant_id = $1', [TENANT]);
  const contexts = [];
  const person = async (handle) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
    await howTosSeen(context);
    contexts.push(context);
    const id = await signInQuietly(context, handle);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (err) => errors.push(`the bus: ${err}`));
    await context.request.patch(`${WEB}/api/v1/account`, { data: { adult: true } });
    const sent = [];
    page.on('request', (r) => r.url().endsWith('/api/v1/valentine/ride') && sent.push(r.postDataJSON()));
    return { id, handle, context, page, sent };
  };
  const key = (page, name) => page.locator('button:not([aria-disabled]):not([disabled])').filter({ hasText: new RegExp(`^${name}$`) });
  const acts = (page) => page.locator('.vr-act:not([aria-disabled])');
  const moment = (page) => text(page.locator('.vl-count'));
  /** How far the lowest key is under the tabs, with the ride at the top of the screen as it starts. */
  const under = (page) => page.evaluate(() => {
    const top = globalThis.document.querySelector('.vr').getBoundingClientRect().top;
    const tabs = globalThis.document.querySelector('.ac-tabs')?.getBoundingClientRect();
    const foot = tabs?.height ? tabs.top : globalThis.innerHeight;
    return Math.max(...[...globalThis.document.querySelectorAll('.vr-act, .vr .vl-key:not(.vl-key--small)')].map((el) => el.getBoundingClientRect().bottom)) - top - foot;
  });
  const look = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of SIZES) {
      await page.setViewportSize(viewport);
      // The bar over every page is the shell's, not this game's: at 320 its name is cut on all of them.
      const problems = (await auditLayout(page)).filter((p) => viewport.width > 320 || !p.includes('ac-bar-mark'));
      check(`the bus, ${name}, fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
      // The smallest phone may scroll. From there up every key of a moment is above the tabs.
      if (viewport.height > 600 && name !== 'who') {
        const low = await under(page);
        check(`the bus, ${name}: every key is above the tabs at ${viewport.width}x${viewport.height}`, low <= 0, `${Math.round(low)}px below`);
      }
    }
    await page.setViewportSize(size);
    await shots(page, `valentine-ride-${name.replaceAll(' ', '-')}`);
  };
  const getOn = async (page) => {
    await go(page, `${WEB}/valentine`);
    await page.locator('.vl-line', { hasText: 'Day 10.' }).waitFor();
    await key(page, 'Play').click();
  };
  const into = async (page, who) => {
    await key(page, who).click();
    await key(page, 'Get on').click();
  };
  /** Answer every moment left with `picks`. `at` runs on each moment before its choice, `then` after it. */
  const play = async (page, picks, at = async () => {}, then = async () => {}) => {
    for (const [i, pick] of picks.entries()) {
      await acts(page).first().waitFor();
      await at(i);
      await page.locator('.vr-act').nth(pick).click();
      await then(i);
      if (i < picks.length - 1) await key(page, 'Next').click();
    }
  };
  const stored = async (who) => Object.fromEntries((await sql('SELECT card_id, option FROM valentine_answers WHERE user_id = $1', [who.id])).map((r) => [r.card_id, r.option]));

  try {
    await forget();
    const ana = await person(`vra${run}`);
    const guess = addDays(new Date().toISOString().slice(0, 10), -4);
    pin({ enabled: true, firstDay: guess });
    const today = addDays(guess, (await json(ana.context, '/api/v1/valentine')).round - 1);
    pin({ enabled: true, firstDay: addDays(today, 1 - RIDE_DAY) });
    const seatOf = async (who) => (await json(who.context, '/api/v1/valentine')).ride.seat;

    // Players are signed in until there is one in each seat.
    const seats = { [await seatOf(ana)]: ana };
    for (let n = 0; n < 10 && Object.keys(seats).length < 2; n += 1) {
      const next = await person(`vrb${n}${run}`);
      seats[await seatOf(next)] ??= next;
    }
    check('the bus: both seats are given out', Boolean(seats.on && seats.sat));
    const { on, sat } = seats;

    // The first ride from the getting-on seat, looked at all the way, its saving refused once.
    await getOn(on.page);
    await on.page.getByText('it is not saved').waitFor();
    check('the bus: nobody gets on before saying who they are into', await on.page.getByRole('button', { name: 'Get on' }).isDisabled());
    await look(on.page, 'who');
    await into(on.page, 'Women');
    await acts(on.page).first().waitFor();
    const top = await on.page.evaluate(() => globalThis.document.querySelector('.vr').getBoundingClientRect().top);
    check('the bus: the ride starts at the top of the screen', top >= 0 && top < 60, `${Math.round(top)}px`);
    check("the bus: the campus's own route is on the sign", (await on.page.locator('.vr-picture [data-sign]').getAttribute('data-sign')) === 'LX' && (await text(on.page.locator('.vl-bar'))).includes('The date on the LX'));
    await on.page.route('**/api/v1/valentine/ride', (route) => route.abort(), { times: 1 });
    const faces = new Set();
    await play(on.page, PICKS, async (i) => {
      if ([0, 3, 5, 7].includes(i)) await look(on.page, `moment ${i + 1}`);
      check(`the bus: moment ${i + 1} is counted`, (await moment(on.page)) === `${i + 1}/8`);
    }, async () => {
      await on.page.locator('.vr .vl-key').first().waitFor();
      faces.add(await on.page.locator('.vr-picture').getAttribute('data-mood'));
    });
    check('the bus: their face changes along the way', faces.size >= 3, [...faces].join());
    await key(on.page, 'Try again').waitFor();
    check('the bus: a ride that was not saved says so and is not called counted', (await on.page.locator('.vl-note[role="alert"]').count()) === 1 && (await on.page.getByText('This ride counts').count()) === 0 && Object.keys(await stored(on)).length === 0);
    await key(on.page, 'Try again').click();
    await on.page.getByText('This ride counts.').waitFor();
    check('the bus: the same choices end it together', (await text(on.page.locator('.vl-line'))) === 'You got off together.');
    await look(on.page, 'the end');

    // The other seat: left halfway first, then the same choices.
    await getOn(sat.page);
    await into(sat.page, 'Men');
    await play(sat.page, [1, 1, 2]);
    await go(sat.page, `${WEB}/valentine`);
    check('the bus: a ride left halfway gives nothing', Object.keys(await stored(sat)).length === 0 && sat.sent.length === 0);
    await key(sat.page, 'Play').click();
    await into(sat.page, 'Nonbinary people');
    // Two quick taps in one place: the second lands where a key has only just appeared.
    await acts(sat.page).first().waitFor();
    await sat.page.locator('.vr-act').first().dblclick();
    await key(sat.page, 'Next').waitFor();
    check('the bus: a double tap answers one moment', (await moment(sat.page)) === '1/8');
    // From here the keyboard plays: the focus is on the first new key each time.
    await key(sat.page, 'Next').focus();
    for (const pick of PICKS.slice(1)) {
      await key(sat.page, 'Next').waitFor();
      await sat.page.keyboard.press('Enter');
      await acts(sat.page).first().waitFor();
      const low = await under(sat.page);
      check(`the bus, the other seat at ${await moment(sat.page)}: every key is above the tabs`, low <= 0, `${Math.round(low)}px below`);
      for (let n = 0; n < pick; n += 1) await sat.page.keyboard.press('Tab');
      await sat.page.keyboard.press('Enter');
    }
    await sat.page.getByText('This ride counts.').waitFor();
    const [one, other] = [await stored(on), await stored(sat)];
    check('the bus: the same choices from both seats are the same eight answers', Object.keys(one).length === 8 && JSON.stringify(Object.entries(one).sort()) === JSON.stringify(Object.entries(other).sort()), JSON.stringify([one, other]));

    // Another ride is for the ending: the other seat, another person, sent nowhere.
    const first = await on.page.locator('.vr-picture').innerHTML();
    await key(on.page, 'Ride again').click();
    await acts(on.page).first().waitFor();
    check('the bus: another ride is from the other seat, and says it does not count', (await text(on.page.locator('.vl-line'))).startsWith('The last one on sits across') && (await on.page.getByText('Only your first ride counts.').count()) === 1 && (await on.page.locator('.vr-picture').innerHTML()) !== first);
    // Their face is touched in place of its key.
    await on.page.locator('.vr-touch').click();
    await on.page.locator('.vl-line', { hasText: 'Neither of you blinks.' }).waitFor();
    await key(on.page, 'Next').click();
    await play(on.page, [1, 2, 0, 2, 1, 2, 2]);
    await key(on.page, 'Ride again').waitFor();
    check('the bus: another ride ends another way and changes nothing', (await text(on.page.locator('.vl-line'))) === 'A wave through the window.' && JSON.stringify(Object.entries(await stored(on)).sort()) === JSON.stringify(Object.entries(one).sort()) && on.sent.length === 2);
    await key(on.page, 'Done').click();
    await on.page.locator('.vl-heart [data-day="10"][data-done]').waitFor();
    check("the bus: the day's band is inked, and the room offers another ride", (await key(on.page, 'Ride again').count()) === 1);
  } finally {
    writeFileSync(file, was);
    await forget();
    for (const context of contexts) await context.close();
  }
}
