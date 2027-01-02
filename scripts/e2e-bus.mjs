// Afterclass — Last Bus in a real browser (docs/LAST_BUS.md §7), by keyboard: somebody new is taught by a practice round; a visitor practises and sends the
// server nothing; a student buys an upgrade that is still there after a reload, rides the line until a crowd is
// too much and screams, and is paid what the server worked out; and today's run, reached from a score in the
// feed, brings nothing and is ranked. Called by scripts/e2e-platform.mjs with a signed-in player's page.
import { nextGameOnly } from './e2e-next-game.mjs';
import { cornerKey, HOW_TOS, howTosSeen } from './how-tos.mjs';

/** The steps of the first play (apps/web/src/platform/bus-lesson.ts), in order, each with what a player does when it is said. */
const TAUGHT = [
  ['shove', (page) => page.keyboard.press('ArrowUp')],
  ['crowd'],
  ['full', (page) => page.keyboard.press('ArrowUp')],
  ['breathe', (page) => page.keyboard.down('Space')],
  ['scream', async (page) => {
    await page.locator('.lb-stage[data-cue="go"]').waitFor({ timeout: 10000 });
    await page.keyboard.up('Space');
  }],
  ['doors'],
];
export const LESSON_MARK = `ac.how.bus.${HOW_TOS.find((how) => how.id === 'bus').version}`;
/** Do as the first play says until it says `until`, or to its end. Answers the step it stuck at, or null. */
export async function beTaught(page, until = 'end') {
  for (const [step, move] of [...TAUGHT, ['end']]) {
    if (!(await page.locator(`.fp[data-step="${step}"]`).waitFor({ timeout: 10000 }).then(() => true, () => false))) return step;
    if (step === until) return null;
    // A move made before the coach is waiting for it can be lost, so it is made again until the next line is up.
    for (let i = 0; move && i < 40 && (await page.locator(`.fp[data-step="${step}"]`).count()); i += 1) {
      await move(page);
      await page.waitForTimeout(150);
    }
  }
  return null;
}

export async function walkBus({ browser, page, playerContext, WEB, sql, go, shots, check, text, until, sleep, json, errors, sizes }) {
  const busHome = await playerContext.request.get(`${WEB}/api/v1/runs/bus`);
  if (!busHome.ok() || !(await busHome.json()).open) {
    check('Last Bus is on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"bus":{"enabled":true}} on the API and the web app');
  } else {
    const nth = async (p) => Number((await text(p.locator('.lb-plate--end b'))).split('/')[0]);
    // Shove one way, and squeeze when the page says to, until `done`. One key a turn: of two inside one frame
    // the page keeps the newer, and a slow machine draws few frames.
    const push = async (p, key, done, ms) => {
      for (const end = Date.now() + ms; Date.now() < end; ) {
        if (await done()) return true;
        await p.keyboard.press((await p.locator('.lb-stage').getAttribute('data-cue')) === 'tap' ? 'Space' : key);
        await sleep(60);
      }
      return false;
    };
    // Somebody new: the first Play is a practice round that waits for them, and leads into the run they asked for.
    const newContext = await browser.newContext({ viewport: sizes.phone });
    const newcomer = await newContext.newPage();
    newcomer.on('pageerror', (e) => errors.push(`last bus newcomer: ${e.message}`));
    const heard = [];
    newcomer.on('request', (r) => { if (r.url().includes('/api/v1/runs')) heard.push(r.url()); });
    const coach = newcomer.locator('.fp');
    const marked = () => newcomer.evaluate((key) => globalThis.localStorage.getItem(key), LESSON_MARK);
    const playing = (p) => p.locator('.lb-quit').waitFor({ timeout: 10000 }).then(() => true, () => false);
    await go(newcomer, `${WEB}/bus`);
    await newcomer.getByRole('button', { name: 'Play', exact: true }).click();
    await coach.waitFor();
    await sleep(4000);
    check('the first Play opens a practice round that waits for the first shove', (await coach.getAttribute('data-step')) === 'shove' && (await text(coach)).includes('Practice') && (await newcomer.locator('.lb-quit').count()) === 0, await text(coach));
    await shots(newcomer, 'last-bus-taught');
    const stuck = await beTaught(newcomer);
    check('doing what each line says is enough to finish it', stuck === null && (await marked()) === null, `${stuck}`);
    await shots(newcomer, 'last-bus-taught-end');
    await coach.getByRole('button', { name: 'Play' }).click();
    check('its last key starts a real run, and the server heard nothing of it', (await playing(newcomer)) && (await coach.count()) === 0 && (await marked()) === '1' && heard.length === 0 && (await text(newcomer.locator('.lb-plate--end b'))) === '1/12', heard.join(' '));
    await go(newcomer, `${WEB}/bus`);
    await newcomer.getByRole('button', { name: 'Play', exact: true }).click();
    check('it teaches once', (await playing(newcomer)) && (await coach.count()) === 0);
    await newcomer.locator('.lb-quit').click();
    await newcomer.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    const key = await cornerKey(newcomer, 'How to play');
    check('the "?" hangs clear in the corner of the stop', key.ok, JSON.stringify(key));
    await newcomer.getByRole('button', { name: 'How to play' }).click();
    await coach.getByRole('button', { name: 'Skip' }).click();
    check('the "?" plays it again, and Skip is the lobby', await newcomer.getByRole('button', { name: 'Play', exact: true }).waitFor().then(() => true, () => false));
    await newContext.close();

    const visitorContext = await browser.newContext({ viewport: sizes.phone });
    await howTosSeen(visitorContext);
    const visitor = await visitorContext.newPage();
    visitor.on('pageerror', (e) => errors.push(`last bus visitor: ${e.message}`));
    const asked = [];
    visitor.on('request', (r) => { if (r.url().includes('/api/v1/runs')) asked.push(`${r.method()} ${r.url()}`); });
    await go(visitor, `${WEB}/bus`);
    await shots(visitor, 'last-bus-lobby');
    check('a visitor is told a run is practice', (await text(visitor.locator('.lb-foot'))).includes('practice'));
    await visitor.getByRole('button', { name: 'Play', exact: true }).click();
    const cue = () => visitor.locator('.lb-stage').getAttribute('data-cue');
    check('a run asks for the first shove', (await until(cue, (c) => c === 'shove')) === 'shove');
    check('and stops asking once there has been one', await push(visitor, 'ArrowUp', async () => (await cue()) !== 'shove', 5000));
    await shots(visitor, 'last-bus-run');
    await visitor.getByRole('button', { name: 'Quit' }).click();
    check('quitting asks first, and says a practice run counts nowhere', (await text(visitor.locator('dialog[data-quit-ask] p'))) === 'Practice. It counts nowhere.');
    const clock = () => text(visitor.locator('.lb-clock'));
    const stood = await clock();
    await sleep(1500);
    check('the run stands still under the question', (await clock()) === stood, `${stood} ${await clock()}`);
    await visitor.locator('dialog[data-quit-ask] [data-quit-no]').click();
    check('and goes on after Keep playing', (await until(clock, (t) => t !== stood, 5000)) !== stood);
    await visitor.getByRole('button', { name: 'Quit' }).click();
    await visitor.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    check('quitting is the lobby again, and a visitor sent the server nothing', (await visitor.getByRole('button', { name: 'Play', exact: true }).waitFor().then(() => true, () => false)) && asked.length === 0, asked.join(' '));
    await visitorContext.close();

    // Every run here is dealt a crowd that shoving straight at the doors gets through, and the server scores that one.
    const dealing = (url) => url.pathname === '/api/v1/runs/bus';
    await page.route(dealing, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const response = await route.fetch();
      const deal = await response.json();
      await sql('UPDATE solo_runs SET seed = 7 WHERE id = $1', [deal.id]);
      return route.fulfill({ response, json: { ...deal, seed: 7 } });
    });
    const coins = async (p) => Number((await text(p.locator('.lb-shelf h2 b'))).replace(/,/g, ''));
    const over = async () => (await page.locator('.lb-over').count()) > 0;
    // Somebody who has played for a while: every level of nerve, so the stress fills in the first crowd, and 60 coins over.
    const nerve = 1245;
    await sql(`INSERT INTO solo_progress(user_id, game, earned, kit, reach) SELECT user_id, 'bus', $1, '{"nerve":5}', 3 FROM (SELECT id AS user_id FROM "User" WHERE "publicHandle" = $2) u`, [nerve + 60, (await json(playerContext, '/api/v1/account')).card.handle]);
    await go(page, `${WEB}/bus`);
    check('the lobby says how far the player has been and what they have', (await until(() => text(page.locator('.lb-far')), (t) => t.includes('Gym'))).includes('Gym') && (await coins(page)) === 60, `${await coins(page)}`);
    await shots(page, 'last-bus-upgrades');
    await page.locator('.lb-shelf [data-item=arms]').click();
    check('an upgrade takes its price', (await until(() => coins(page), (n) => n === 35)) === 35);
    await go(page, `${WEB}/bus`);
    check('and is kept', (await until(() => page.locator('.lb-shelf [data-item=arms]').getAttribute('aria-label').catch(() => ''), (t) => t.includes('Level 1'))).includes('Level 1') && (await coins(page)) === 35);

    // Along the line: into the crowd until it is too much, a breath held and let go, then left behind on purpose.
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.locator('.lb-plate--end b').filter({ hasText: '1/12' }).waitFor();
    const rage = () => page.locator('.lb-stage').getAttribute('data-rage');
    const mad = await push(page, 'ArrowUp', async () => (await rage()) !== null || (await over()), 40000);
    check('a crowd gets to be too much, and the next shove is a scream', mad && (await rage()) === 'scream', `${await rage()}`);
    await page.keyboard.down('Space');
    const breath = await until(() => page.locator('.lb-stage').getAttribute('data-cue'), (c) => c === 'go' || c === null, 4000);
    await shots(page, 'last-bus-scream');
    await page.keyboard.up('Space');
    check('a held breath says when to let go', breath === 'go', `${breath}`);
    await page.getByRole('button', { name: 'Quit' }).click();
    check('the way out is there in the middle of a scream, and says what it costs', (await text(page.locator('dialog[data-quit-ask] p'))) === 'You lose the coins from this run.');
    await page.locator('dialog[data-quit-ask] [data-quit-no]').click();
    await until(rage, (r) => r === null, 8000);
    check('and then the crowd is back, from above', (await rage()) === null);
    check('walking away from the doors ends the run', await push(page, 'ArrowDown', over, 60000));
    await until(() => page.locator('.lb-over .lb-shelf').count(), (n) => n > 0, 10000);
    const line = await json(playerContext, '/api/v1/runs/bus');
    const brought = Number((await text(page.locator('.lb-score--coins'))).replace(/\D/g, ''));
    check('what the page says it brought in is what the server kept, and no score of it is on a board', brought > 0 && line.gear.coins === 35 + brought && (await coins(page)) === 35 + brought && line.best === null && line.top.length === 0, `${brought} ${JSON.stringify(line.gear)}`);
    const links = await nextGameOnly(page.locator('.lb-over'), 'bus');
    check('the result offers another run, another game and nothing that costs money', links === '' && (await page.locator('.lb-keys button').allTextContents()).join(' ') === 'Again Done', links);
    await shots(page, 'last-bus-line-result');

    // Today's run, from a score somebody left in the feed: nothing brought, and ranked.
    await go(page, `${WEB}/bus?run=today`);
    await page.locator('.lb-play').filter({ hasText: "Play today's run" }).click();
    await page.locator('.lb-plate--end b').filter({ hasText: '1/5' }).waitFor();
    // When the keys land is up to the machine, so a near miss is played again, as a player would.
    let tries = 1;
    for (; tries <= 3; tries += 1) {
      await push(page, 'ArrowUp', async () => (await over()) || (await nth(page)) > 1, 40000);
      if (!(await over())) break;
      await page.getByRole('button', { name: 'Again' }).click();
      await page.locator('.lb-plate--end b').filter({ hasText: '1/5' }).waitFor();
    }
    check('shoving toward the doors catches the first bus', tries <= 3 && (await nth(page)) === 2, `run ${tries}`);
    check('and walking away from the next one ends the run', await push(page, 'ArrowDown', over, 40000));
    const place = await until(() => text(page.locator('.lb-place')), (t) => t.includes('today'), 10000);
    const kept = await json(playerContext, '/api/v1/runs/bus');
    const scored = Number((await page.locator('.lb-score').evaluate((el) => el.firstChild.textContent)).replace(/,/g, ''));
    check("the score on the page is the one the server worked out, with today's place", scored > 0 && kept.best === scored && place === '1st of 1 today', `${scored} ${JSON.stringify(kept)} ${place}`);
    check("today's run brought nothing in", kept.gear.coins === line.gear.coins);
    await shots(page, 'last-bus-result');
    await page.getByRole('button', { name: 'Done' }).click();
    check("the run is on today's board", (await text(page.locator('.lb-board li[data-you] strong'))) === scored.toLocaleString('en-US'));
    const board = await json(playerContext, '/api/v1/scores?board=bus.best&scope=university&period=week');
    await page.unroute(dealing);
    check('and on the scores page', board.rows.length === 1 && board.rows[0].score === scored, JSON.stringify(board.rows));
  }
}
