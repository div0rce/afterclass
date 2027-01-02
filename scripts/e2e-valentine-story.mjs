// Afterclass — Valentine's story in a real browser (docs/VALENTINE.md §3), walked by scripts/e2e-platform.mjs:
//
//   two players, one on each side, play day 1 from the room's own Play key, make the same choices, and the
//   server holds the same answers for both
//   the day that could not be saved says so, and is saved by its key
//   a day left halfway gives nothing, and a second time through changes nothing and is never sent
//   a double tap answers one moment, a thing in the picture can be touched for its key, a keyboard plays it all
//
// Like scripts/e2e-valentine.mjs it moves the season in the games file the stack reads, and puts it back.
import { readFileSync, writeFileSync } from 'node:fs';
import { howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';

const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 1440, height: 900 },
];
/** Hold the look, take the seat, get them talking, let the turn throw you, hand it over, get off together. */
const PICKS = [0, 0, 1, 1, 0, 1];

export async function walkStory(t) {
  const { browser, WEB, TENANT, run, sql, go, shots, check, text, json, signInQuietly, errors } = t;
  const file = process.env.AFTERCLASS_GAMES_FILE;
  if (!file) {
    check("Valentine's story can be walked in this run", !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to the games file the API and the web app read');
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
    page.on('pageerror', (err) => errors.push(`the story: ${err}`));
    await context.request.patch(`${WEB}/api/v1/account`, { data: { adult: true } });
    const sent = [];
    page.on('request', (r) => r.url().endsWith('/api/v1/valentine/scene') && sent.push(r.postDataJSON()));
    return { id, handle, context, page, sent };
  };
  const key = (page, name) => page.locator('button:not([aria-disabled]):not([disabled])').filter({ hasText: new RegExp(`^${name}$`) });
  const acts = (page) => page.locator('.vr-act:not([aria-disabled])');
  const moment = (page) => text(page.locator('.vl-count'));
  const line = (page) => text(page.locator('.vl-line'));
  /** How far the lowest key is under the tabs, with the stage at the top of the screen as it starts. */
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
      check(`the story, ${name}, fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
      // The smallest phone may scroll. From there up every key of a moment is above the tabs.
      if (viewport.height > 600) {
        const low = await under(page);
        check(`the story, ${name}: every key is above the tabs at ${viewport.width}x${viewport.height}`, low <= 0, `${Math.round(low)}px below`);
      }
    }
    await page.setViewportSize(size);
    await shots(page, `valentine-story-${name.replaceAll(' ', '-')}`);
  };
  /** From the room to the first moment, past who it is with: the second of the three who fit. */
  const getOn = async (page, into) => {
    await go(page, `${WEB}/valentine`);
    await page.locator('.vl-line', { hasText: 'Day 1.' }).waitFor();
    await key(page, 'Play').click();
    if (!into) return;
    await key(page, into).click();
    await key(page, 'Get on').click();
    await page.locator('.vr-who').nth(1).click();
    await key(page, 'Look at .+').click();
  };
  /** Answer every moment left with `picks`. `at` runs on each moment before its choice, `then` after it. */
  const play = async (page, picks, at = async () => {}, then = async () => {}) => {
    for (const [i, pick] of picks.entries()) {
      await acts(page).first().waitFor();
      await at(i);
      const last = (await moment(page)) === '6/6';
      await page.locator('.vr-act').nth(pick).click();
      if (last) break;
      await key(page, 'Next').waitFor();
      await then(i);
      if (i < picks.length - 1) await key(page, 'Next').click();
    }
  };
  /** What the server holds of a player's day, without who it is with. */
  const stored = async (who) => Object.fromEntries((await sql("SELECT card_id, option FROM valentine_answers WHERE user_id = $1 AND card_id <> 'who' ORDER BY card_id", [who.id])).map((r) => [r.card_id, r.option]));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  try {
    await forget();
    const ana = await person(`vra${run}`);
    const guess = addDays(new Date().toISOString().slice(0, 10), -4);
    pin({ enabled: true, firstDay: guess });
    const today = addDays(guess, (await json(ana.context, '/api/v1/valentine')).round - 1);
    pin({ enabled: true, firstDay: today });
    const seatOf = async (who) => (await json(who.context, '/api/v1/valentine')).seat;

    // Players are signed in until there is one on each side.
    const seats = { [await seatOf(ana)]: ana };
    for (let n = 0; n < 10 && Object.keys(seats).length < 2; n += 1) {
      const next = await person(`vrb${n}${run}`);
      seats[await seatOf(next)] ??= next;
    }
    check('the story: both sides are given out', Boolean(seats.on && seats.sat));
    const { on, sat } = seats;

    // The first time through from one side, looked at all the way, its saving refused once.
    await getOn(on.page);
    await on.page.getByText('This is not saved.').waitFor();
    check('the story: nobody gets on before saying who they are into', await on.page.getByRole('button', { name: 'Get on' }).isDisabled());
    await key(on.page, 'Women').click();
    await key(on.page, 'Get on').click();
    await on.page.locator('.vr-who').first().waitFor();
    check('the story: three people fit one answer, and one has to be picked', (await on.page.locator('.vr-who').count()) === 3 && (await on.page.getByRole('button', { name: 'Pick one' }).isDisabled()));
    await on.page.locator('.vr-who').nth(1).click();
    await look(on.page, 'who');
    await key(on.page, 'Look at Mina').click();
    await acts(on.page).first().waitFor();
    check('the story: who was picked is kept, and is not an answer', same((await sql("SELECT option FROM valentine_answers WHERE user_id = $1 AND card_id = 'who'", [on.id])).map((r) => r.option), [1]) && same(await stored(on), {}));
    const top = await on.page.evaluate(() => globalThis.document.querySelector('.vr').getBoundingClientRect().top);
    check('the story: a day starts at the top of the screen', top >= 0 && top < 60, `${Math.round(top)}px`);
    check("the story: the campus's own route is on the sign", (await on.page.locator('.vr-picture [data-sign]').first().getAttribute('data-sign')) === 'LX' && (await text(on.page.locator('.vl-bar'))).includes('On the LX'));
    await on.page.route('**/api/v1/valentine/scene', (route) => route.abort(), { times: 1 });
    const faces = new Set();
    await play(on.page, PICKS, async (i) => {
      if ([0, 3, 5].includes(i)) await look(on.page, `moment ${i + 1}`);
      check(`the story: moment ${i + 1} is counted`, (await moment(on.page)) === `${i + 1}/6`);
    }, async (i) => {
      if (i === 1) await look(on.page, 'what came of it');
      faces.add(await on.page.locator('.vr-picture').getAttribute('data-mood'));
    });
    check('the story: their face changes along the way', faces.size >= 3, [...faces].join());
    await key(on.page, 'Try again').waitFor();
    check('the story: a day that was not saved says so, and gives no hearts for it', (await on.page.locator('.vl-note[role="alert"]').count()) === 1 && (await on.page.locator('.vr-hearts').count()) === 0 && same(await stored(on), {}));
    await key(on.page, 'Try again').click();
    await on.page.locator('.vr-hearts').waitFor();
    check('the story: the same choices end it together, and they text', (await line(on.page)) === 'You got off together.' && (await text(on.page.locator('.vr-text b'))) === 'Mina', await line(on.page));
    await look(on.page, 'the end');

    // The other side: left halfway first, then the same choices.
    await getOn(sat.page, 'Men');
    await play(sat.page, [1, 1, 0]);
    await go(sat.page, `${WEB}/valentine`);
    check('the story: a day left halfway gives nothing', same(await stored(sat), {}) && sat.sent.length === 0);
    await key(sat.page, 'Play').click();
    // Two quick taps in one place: the second lands where a key has only just appeared.
    await acts(sat.page).first().waitFor();
    check('the story: who it is with is asked once', (await sat.page.locator('.vr-who').count()) === 0);
    await sat.page.locator('.vr-act').first().dblclick();
    await key(sat.page, 'Next').waitFor();
    check('the story: a double tap answers one moment', (await moment(sat.page)) === '1/6');
    // From here the keyboard plays: the focus is on the first new key each time.
    await key(sat.page, 'Next').focus();
    for (const pick of PICKS.slice(1)) {
      await key(sat.page, 'Next').waitFor();
      await sat.page.keyboard.press('Enter');
      await acts(sat.page).first().waitFor();
      const low = await under(sat.page);
      check(`the story, the other side at ${await moment(sat.page)}: every key is above the tabs`, low <= 0, `${Math.round(low)}px below`);
      for (let n = 0; n < pick; n += 1) await sat.page.keyboard.press('Tab');
      await sat.page.keyboard.press('Enter');
    }
    await sat.page.locator('.vr-hearts').waitFor();
    const [one, other] = [await stored(on), await stored(sat)];
    check('the story: the same choices from both sides are the same six answers', Object.keys(one).length === 6 && same(one, other), JSON.stringify([one, other]));

    // Another time through is for the ending: from the other side, sent nowhere.
    const first = await on.page.locator('.vr-picture').innerHTML();
    const told = on.sent.length;
    await key(on.page, 'Other side').click();
    await acts(on.page).first().waitFor();
    check('the story: another time through is from the other side, and says it does not count', (await line(on.page)) === 'They sit down across from you. You look up. So do they.' && (await on.page.getByText('Only the first time counts.').count()) === 1 && (await on.page.locator('.vr-picture').innerHTML()) !== first, await line(on.page));
    // Their face is touched in place of its key.
    await on.page.locator('.vr-touch').click();
    await key(on.page, 'Next').waitFor();
    check('the story: touching them is the key that looks at them', (await moment(on.page)) === '1/6' && (await on.page.locator('.vr-act').count()) === 0);
    await key(on.page, 'Next').click();
    await play(on.page, [1, 2, 0, 1, 2]);
    await key(on.page, 'Other side').waitFor();
    check('the story: it ends another way and changes nothing', (await line(on.page)) !== 'You got off together.' && same(await stored(on), one) && on.sent.length === told, await line(on.page));
    await key(on.page, 'Done').click();
    await on.page.locator('.vr-day[data-done]').waitFor();
    check('the story: the room shows how close they are, and the day can be played again', (await on.page.locator('.vr-hearts').count()) === 1 && (await on.page.locator('.vr-day[data-done]').count()) === 1 && (await on.page.locator('.vr-day:not([disabled])').count()) === 1);
  } finally {
    writeFileSync(file, was);
    await forget();
    for (const context of contexts) await context.close();
  }
}
