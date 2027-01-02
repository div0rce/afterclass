// Afterclass — Drunk Deadline in a real browser (docs/DEADLINE.md §7), walked by scripts/e2e-platform.mjs:
//
//   switched off, its address says nothing is open and no arcade shows it
//   switched on, a visitor is asked to sign in, an account from before the 18 and over line is taken to it, one under 18
//   is turned away, and none of the three is sent a word of the game: not in a page, a script or an answer
//   the first Play is a practice round that teaches by being played, is sent nowhere and comes once
//   a player who is 18 or over opens it from the arcade, plays a round with a mouse, and is scored by the server
//   the lobby says what is wrong tonight, the round that is dealt has that trouble, and the night is marked once
//   a round is handed in; the iPhone app has no such game until its own switch is on, and then it is "Deadline"
//   Again is one press; a round played by keyboard; a round lost, and what the page says and offers then
//
// A round is played for real: the walk reads the seed the server dealt and presses what a person would
// see. Only the lost round is hurried along, with the page's clock, because it is two minutes of nothing.
import { readFileSync, writeFileSync } from 'node:fs';
import { cornerKey, howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';

const { deadline: dl, runs } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const GATE_WORDS = /drunk|11:57|submit it/i;

/** Where a point of the desk is on the page, as apps/web/src/platform/deadline-scene.ts fits it. */
async function desk(page) {
  const box = await page.locator('.dl-canvas').boundingBox();
  const k = Math.min(box.width / dl.WIDE, box.height / dl.DEEP);
  const left = box.x + (box.width - dl.WIDE * k) / 2;
  const top = box.y + (box.height - dl.DEEP * k) * 0.62;
  return (x, y) => [left + x * k, top + y * k];
}
const cueOf = async (page) => ((await page.locator('.dl-cue').textContent()) ?? '').trim();
const stepOf = (page) => page.locator('.dl-stage').getAttribute('data-step');
const middle = (g, i) => [g.x + (i % g.cols) * g.w + g.w / 2, g.y + Math.floor(i / g.cols) * g.h + g.h / 2];

/** Press Play (or Again) and come back with the seed of the round that was dealt. */
export async function dealt(page, name) {
  const answer = page.waitForResponse((r) => r.url().endsWith('/api/v1/runs/deadline') && r.request().method() === 'POST');
  await page.getByRole('button', { name, exact: true }).click();
  const { seed } = await (await answer).json();
  await page.locator('.dl-cue').waitFor();
  return seed;
}

/** From here on this page is dealt rounds of one trouble, whatever day it is: the server's own row is changed with it, so it is still the server that scores. */
async function only(page, sql, trouble) {
  await page.unroute('**/api/v1/runs/deadline');
  await page.route('**/api/v1/runs/deadline', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    if (response.status() !== 201) return route.fulfill({ response });
    const run = await response.json();
    const seed = runs.seedFor(dl.TROUBLES.length, run.seed, dl.TROUBLES.indexOf(trouble));
    await sql('UPDATE solo_runs SET seed = $1 WHERE id = $2', [seed, run.id]);
    return route.fulfill({ response, json: { ...run, seed } });
  });
}

/**
 * Play until `until` is the step, or the round is over, as a person with a mouse would. Each step it saw. `sleep` is
 * how time passes: the look check passes the page's own clock, so a round is the same round every time.
 */
export async function playWithMouse(page, seed, { until = null, seen = async () => undefined, sleep: wait = sleep } = {}) {
  const at = await desk(page);
  const { mouse } = page;
  // Tabs trade places on one night, so where the class page is now is read off the page.
  const first = dl.start(seed).tabs.indexOf(0);
  const classPage = async () => Number((await page.locator('.dl-stage').getAttribute('data-page')) ?? first);
  const steps = [];
  let fileX = 200;
  let key = 0;
  const end = Date.now() + 110_000;
  const go = async (x, y) => mouse.move(...at(x, y), { steps: 4 });
  const slap = async (x, y) => {
    await go(x, y);
    await mouse.down();
    await wait(650);
    await mouse.up();
    await wait(300);
  };
  while (Date.now() < end) {
    if ((await page.locator('.dl-over').count()) > 0) return steps;
    const step = await stepOf(page);
    if (step !== steps.at(-1)) {
      steps.push(step);
      await seen(step);
    }
    if (until !== null && step === until) return steps;
    if (/head|Once more/.test(await cueOf(page))) {
      await page.keyboard.press('Space');
      await wait(190);
      continue;
    }
    if (/phone/.test(await cueOf(page))) await slap(dl.PHONE.x, dl.PHONE.y);
    else if (step === 'lid') {
      // One pointer does it: a hand left on the corner stays there for a moment.
      await go(95, 1080);
      await mouse.down();
      await wait(700);
      await mouse.up();
      await go(470, 1060);
      await mouse.down();
      for (let y = 1000; y >= 150 && (await stepOf(page)) === 'lid'; y -= 30) {
        await go(470, y);
        if (/head/.test(await cueOf(page))) await page.keyboard.press('Space');
        await wait(90);
      }
      // The lid comes up at its own speed, so the hand stays there until it is open. The other slides off its corner after six seconds.
      for (let i = 0; i < 20 && (await stepOf(page)) === 'lid'; i += 1) {
        if (/head/.test(await cueOf(page))) await page.keyboard.press('Space');
        await wait(90);
      }
      await mouse.up();
    } else if (step === 'write') await slap(...middle(dl.KEYS, [1, 3, 0, 4, 2, 6, 8][(key += 1) % 7]));
    else if (step === 'tabs') await slap(...middle(dl.TILES, await classPage()));
    else if (step === 'file') {
      await go(fileX, 655);
      await mouse.down();
      await wait(600);
      if ((await cueOf(page)) === 'Let go over the box') {
        await go(400, dl.BOX.y);
        await wait(700);
        fileX = 400;
      } else fileX = fileX === 400 ? 200 : 400;
      await mouse.up();
      await wait(300);
    } else if (step === 'submit') await slap(dl.BUTTON.x, dl.BUTTON.y);
    else await wait(200);
  }
  return steps;
}

/** What the practice round says now, by its step: apps/web/src/platform/deadline-lesson.ts. 'end' once all of it is done. */
const taughtOf = async (page) => ((await page.locator('.fp').count()) > 0 ? page.locator('.fp').getAttribute('data-step') : null);
/** Be taught with a mouse, doing what each line says, up to the line `upTo`. Each line that came. `sleep` is how time passes, as above. */
export async function beTaught(page, { upTo = 'end', seen = async () => undefined, sleep: wait = sleep } = {}) {
  const at = await desk(page);
  const { mouse } = page;
  const go = async (x, y) => mouse.move(...at(x, y), { steps: 4 });
  const press = async (x, y, ms = 650) => {
    await go(x, y);
    await mouse.down();
    await wait(ms);
    await mouse.up();
    await wait(300);
  };
  const lines = [];
  for (let turn = 0, key = 0, fileX = 200; turn < 60; turn += 1) {
    const line = await taughtOf(page);
    if (line !== lines.at(-1)) {
      lines.push(line);
      await seen(line);
    }
    if (line === null || line === upTo || line === 'end') return lines;
    const step = await stepOf(page);
    if (line === 'corner') await press(95, 1080, 900);
    else if (line === 'lid') {
      await press(95, 1080, 700);
      await go(470, 1060);
      await mouse.down();
      for (let y = 1000; y >= 150; y -= 50) {
        await go(470, y);
        await wait(90);
      }
      for (let i = 0; i < 25 && (await taughtOf(page)) === 'lid'; i += 1) await wait(90);
      await mouse.up();
    } else if (line === 'head') {
      await wait(900);
      await press(400, 1030, 60);
    } else if (step === 'write') await press(...middle(dl.KEYS, [1, 3, 0, 4, 2][(key += 1) % 5]));
    else if (step === 'tabs') await press(...middle(dl.TILES, Number(await page.locator('.dl-stage').getAttribute('data-page'))));
    else if (step === 'file') {
      await go(fileX, 655);
      await mouse.down();
      await wait(700);
      await go(400, dl.BOX.y);
      await wait(700);
      await mouse.up();
      await wait(300);
      fileX = fileX === 400 ? 200 : 400;
    } else if (step === 'submit') await press(dl.BUTTON.x, dl.BUTTON.y);
    else await wait(200);
  }
  return lines;
}

/** `t` is what the platform suite already has: its browser, its checks and a way to sign somebody in. */
export async function walkDeadline(t) {
  const { browser, WEB, sql, go, shots, check, text, signInQuietly, errors, run } = t;
  const file = process.env.AFTERCLASS_GAMES_FILE;
  if (!file) {
    check('Drunk Deadline can be walked in this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to the games file the API and the web app read');
    return;
  }
  const was = readFileSync(file, 'utf8');
  const turn = (enabled, app = false) => writeFileSync(file, JSON.stringify({ ...JSON.parse(was), deadline: { enabled, app } }));
  const contexts = [];
  /** Somebody at a phone, and every word the site sends them. */
  const person = async (handle, age, options = {}) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, ...options });
    contexts.push(context);
    // Ben has never played it: his first Play is the practice round.
    await howTosSeen(context, { except: handle?.startsWith('dlb') ? ['deadline'] : [] });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (err) => errors.push(`deadline ${handle ?? 'visitor'}: ${err}`));
    const sent = [];
    page.on('response', (res) => {
      if (/\/(deadline|arcade)|\/api\/|\.js/.test(res.url())) sent.push(res.text().then((body) => [res.url(), body], () => [res.url(), '']));
    });
    const id = handle ? await signInQuietly(context, handle) : null;
    if (id) await sql(`UPDATE "User" SET "adultAttestedAt" = ${age === 'adult' ? 'now()' : 'NULL'}, "minorSaidAt" = ${age === 'minor' ? 'now()' : 'NULL'}, "ageLineAt" = ${age ? 'now()' : 'NULL'} WHERE id = $1`, [id]);
    // The registry of every game is in the site's own scripts, so what is looked for is the game itself.
    const told = async () => (await Promise.all(sent)).filter(([url, body]) => (url.includes('.js') ? /Slap any eight keys|deadline-scene/.test(body) : GATE_WORDS.test(body))).map(([url]) => url);
    return { page, context, id, handle, told };
  };
  const look = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await sleep(150);
      // The top bar is every page's, and the narrowest phone is measured with it in scripts/e2e-layout.mjs.
      const problems = (await auditLayout(page)).filter((p) => !p.includes('ac-bar-mark'));
      check(`deadline ${name} fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
    }
    await page.setViewportSize(size);
    await sleep(150);
    await shots(page, `deadline-${name.replaceAll(/\W+/g, '-')}`);
  };
  const cover = (page) => page.getByRole('link', { name: 'Play DRUNK DEADLINE' });

  try {
    const tag = run.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-6);
    const ana = await person(`dla${tag}`, 'adult');
    turn(false);
    await go(ana.page, `${WEB}/deadline`);
    check('switched off, Drunk Deadline says nothing is open', (await text(ana.page.locator('.dl'))).startsWith('Nothing is open here yet'));
    await go(ana.page, `${WEB}/arcade`);
    check('and the arcade does not show it', (await cover(ana.page).count()) === 0);

    turn(true);
    const visitor = await person(null);
    await go(visitor.page, `${WEB}/deadline`);
    check('a visitor is asked to sign in', (await text(visitor.page.locator('.dl h1'))) === '18 and over' && (await visitor.page.getByRole('link', { name: 'Sign in' }).count()) > 0);
    await look(visitor.page, 'visitor');
    await go(visitor.page, `${WEB}/arcade`);
    check('a visitor is never sent a word of the game', (await visitor.told()).length === 0, (await visitor.told()).join(' '));

    const mia = await person(`dlm${tag}`, 'minor');
    await go(mia.page, `${WEB}/deadline`);
    check('a player under 18 is turned away and sent to the rest', (await text(mia.page.locator('.dl'))).includes('The rest of the arcade is yours.'));
    await look(mia.page, 'minor');
    await go(mia.page, `${WEB}/arcade`);
    check('and is never sent a word of the game', (await cover(mia.page).count()) === 0 && (await mia.told()).length === 0, (await mia.told()).join(' '));

    const ben = await person(`dlb${tag}`, null);
    await go(ben.page, `${WEB}/arcade`);
    await go(ben.page, `${WEB}/deadline`);
    await ben.page.getByRole('heading', { name: 'Afterclass is 18 and over.' }).waitFor();
    check('a player from before the 18 and over line is taken to it first', new URL(ben.page.url()).pathname === '/start' && (await ben.told()).length === 0, `${ben.page.url()} ${(await ben.told()).join(' ')}`);
    await ben.page.getByRole('button', { name: 'I’m 18 or older' }).click();
    await ben.page.getByRole('button', { name: 'Play', exact: true }).waitFor();
    check('and is led back to the game, and let in', (await text(ben.page.locator('.dl h1'))) === 'Drunk Deadline');

    // ---- Somebody who has never played: taught by playing ----
    const asked = [];
    ben.page.on('request', (q) => q.method() === 'POST' && q.url().includes('/api/v1/runs/') && asked.push(q.url()));
    const corner = await cornerKey(ben.page, 'How to play');
    check('the lobby keeps a "?" in the corner of the desk, clear of its words', corner.ok, JSON.stringify(corner));
    await ben.page.getByRole('button', { name: 'Play', exact: true }).click();
    await ben.page.locator('.fp').waitFor();
    check('the first Play is a practice round that says so, and says one thing to do', /^Practice ?Hold the corner down/.test(await text(ben.page.locator('.fp-card'))) && (await ben.page.locator('.dl-cue').isHidden()) && (await ben.page.locator('button[data-quit]').isHidden()), await text(ben.page.locator('.fp-card')));
    await look(ben.page, 'first');
    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      await ben.page.setViewportSize(viewport);
      await sleep(300);
      const [card, tail] = await Promise.all(['.fp-card', '.fp-tail'].map((q) => ben.page.locator(q).boundingBox()));
      check(`the coach's card hangs on its tail @${viewport.width}`, tail.x >= card.x && tail.x + tail.width <= card.x + card.width && card.x >= 0 && card.x + card.width <= viewport.width, JSON.stringify([card, tail]));
    }
    await sleep(8000);
    check('it waits as long as the player needs', (await taughtOf(ben.page)) === 'corner');
    const lines = await beTaught(ben.page, { seen: async (line) => shots(ben.page, `deadline-first-${line}`) });
    check('doing what each line says leads through all six, to a key that plays', lines.join(' ') === 'corner lid key head page submit end', lines.join(' '));
    check('and the practice round was sent nowhere', asked.length === 0 && (await sql("SELECT 1 FROM solo_runs WHERE user_id = $1 AND game = 'deadline'", [ben.id])).length === 0, asked.join(' '));
    await look(ben.page, 'first-end');
    await dealt(ben.page, 'Play');
    check('which starts a real round', (await ben.page.locator('.fp').count()) === 0 && (await cueOf(ben.page)) === 'Hold the corner down' && asked.length === 1);
    await ben.page.locator('button[data-quit]').click();
    await ben.page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    await ben.page.getByRole('button', { name: 'How to play' }).click();
    await ben.page.locator('.fp').waitFor();
    await ben.page.goBack();
    await ben.page.getByRole('button', { name: 'Play', exact: true }).waitFor();
    check('the "?" plays it again, and Back leaves the practice round and not the game', new URL(ben.page.url()).pathname === '/deadline' && (await ben.page.locator('.fp').count()) === 0);
    await dealt(ben.page, 'Play');
    check('once it was offered, Play is a real round', (await ben.page.locator('.fp').count()) === 0);
    await ben.page.close({ runBeforeUnload: false });

    // ---- From the arcade to a score ----
    const { page } = ana;
    await go(page, `${WEB}/arcade`);
    await cover(page).waitFor();
    // With every game on, then with exactly eight covers before this one joins: the shelf beside the stage
    // then goes from four across to three, and the page's columns have to follow.
    const others = JSON.parse(was);
    for (const [games, off] of [['every game on', []], ['eight covers and this one', ['list', 'bus', 'exam']]]) {
      writeFileSync(file, JSON.stringify({ ...others, ...Object.fromEntries(off.map((id) => [id, { enabled: false }])), deadline: { enabled: true } }));
      await go(page, `${WEB}/arcade`);
      await cover(page).waitFor();
      for (const viewport of [{ width: 768, height: 1024 }, { width: 1440, height: 900 }, { width: 375, height: 812 }]) {
        await page.setViewportSize(viewport);
        await sleep(150);
        const rows = await page.locator('.ac-shelf').evaluateAll((shelves) => shelves.map((shelf) => {
          const tops = [...shelf.children].map((li) => Math.round(li.getBoundingClientRect().top));
          return [...new Set(tops)].map((top) => tops.filter((t) => t === top).length);
        }));
        check(`a player of 18 or over has its cover on the arcade, and the rows stay full: ${games} @${viewport.width}`, rows.flat().length > 0 && rows.every((of) => new Set(of).size === 1), JSON.stringify(rows));
      }
    }
    turn(true);
    await go(page, `${WEB}/arcade`);
    await cover(page).click();
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
    await look(page, 'lobby');
    const tonight = page.locator('.dl-nights li[data-tonight]');
    check('the lobby says what is wrong tonight, and no night is marked yet', /^Tonight: /.test(await text(page.locator('.dl-nights p'))) && (await tonight.count()) === 1 && (await page.locator('.dl-nights li[data-done]').count()) === 0, await text(page.locator('.dl-nights')));
    const which = await page.locator('.dl-nights li').evaluateAll((all) => all.findIndex((li) => li.hasAttribute('data-tonight')));
    const dealtTonight = await page.request.post(`${WEB}/api/v1/runs/deadline`, { data: {}, headers: { origin: WEB } });
    check('and that is the trouble the server deals', dealtTonight.status() === 201 && (await dealtTonight.json()).seed % dl.TROUBLES.length === which, `${dealtTonight.status()} / ${which}`);
    await only(page, sql, 'cat');
    const began = Date.now();
    const seed = await dealt(page, 'Play');
    check('a hand can be moved within five seconds of Play', Date.now() - began < 5000, `${Date.now() - began} ms`);
    const steps = await playWithMouse(page, seed, {
      seen: async (step) => {
        await shots(page, `deadline-${step}`);
      },
    });
    await page.locator('.dl-over').waitFor();
    const verdict = await text(page.locator('.dl-verdict'));
    check('a round played with a mouse goes in on time', verdict === 'Submitted', `${verdict} after ${steps.join(', ')}: ${await text(page.locator('.dl-line'))}`);
    await page.getByRole('button', { name: 'Again' }).and(page.locator(':enabled')).waitFor();
    const [kept] = await sql("SELECT score FROM solo_runs WHERE user_id = $1 AND game = 'deadline' AND score IS NOT NULL", [ana.id]);
    check('the score on the page is the one the server kept', kept !== undefined && (await text(page.locator('.dl-score b'))).replaceAll(',', '') === String(kept.score), `${await text(page.locator('.dl-score b'))} / ${kept?.score}`);
    check('and the page says where it stands today', /^\d+(st|nd|rd|th) of \d+ today(\. (\d[\d,]* behind|Level with) @\w+)?$/.test(await text(page.locator('.dl-place'))), await text(page.locator('.dl-place')));
    check('and what is wrong tomorrow', /^Tomorrow: ./.test(await text(page.locator('.dl-next'))), await text(page.locator('.dl-next')));
    await look(page, 'sent');
    // The longest line this can come to, on the smallest phone: it takes two rows, and had none to take (2027-01-02).
    const stands = await text(page.locator('.dl-place'));
    const say = (line) => page.locator('.dl-place').evaluate((el, words) => void (el.textContent = words), line);
    await say('112th of 1,204 today. 1,148 behind @averylonghandle12');
    await look(page, 'sent, far behind');
    await say(stands);

    // ---- Again, by keyboard ----
    await only(page, sql, 'dark');
    const second = await dealt(page, 'Again');
    check('Again starts the next round in one press', second !== seed && (await page.locator('.dl-over').count()) === 0);
    const hold = async (key, ms) => {
      await page.keyboard.down(key);
      await sleep(ms);
      await page.keyboard.up(key);
    };
    // The left hand to its corner, the right to the edge of the lid, and up.
    await hold('a', 150);
    await hold('s', 110);
    await hold('ArrowLeft', 180);
    for (let i = 0; i < 60 && (await stepOf(page)) === 'lid'; i += 1) {
      if (/head|Once more/.test(await cueOf(page))) await page.keyboard.press('Space');
      await hold('ArrowUp', 150);
    }
    check('the keyboard opens the laptop', (await stepOf(page)) === 'write', `${await stepOf(page)}: ${await cueOf(page)}`);
    await page.keyboard.press('Enter');
    await sleep(900);
    // To the near edge of the desk, where it stops, then up to the middle row of keys.
    await hold('ArrowDown', 2000);
    await hold('ArrowUp', Math.round(((dl.DEEP - middle(dl.KEYS, 7)[1]) / 760) * 1000));
    for (let i = 0, misses = 0; i < 60 && (await stepOf(page)) === 'write'; i += 1) {
      for (let n = 0; n < 8 && /head|Once more/.test(await cueOf(page)); n += 1) {
        await page.keyboard.press('Space');
        await sleep(190);
      }
      const before = await cueOf(page);
      await page.keyboard.press('Enter');
      await sleep(600);
      // A slap that typed nothing landed off the keys: shift the hand, one way and then the other.
      if (/key|more/i.test(before) && (await cueOf(page)) === before) {
        await hold(misses % 2 === 0 ? 'ArrowDown' : 'ArrowUp', 90);
        misses += 1;
      }
    }
    check('and types the sentence', (await stepOf(page)) === 'tabs', `${await stepOf(page)}: ${await cueOf(page)}`);
    // The one way out of a round asks first, and says what it costs (docs/FRONTEND.md §9h).
    await page.locator('button[data-quit]').click();
    check('quitting asks first, and says the round is not scored', (await text(page.locator('dialog[data-quit-ask] p'))) === 'This round is not scored.');
    await page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    await page.getByRole('button', { name: 'Play', exact: true }).waitFor();

    // ---- A round nobody plays ----
    await page.clock.install();
    await go(page, `${WEB}/deadline`);
    await dealt(page, 'Play');
    await sql("UPDATE solo_runs SET began_at = began_at - interval '3 minutes' WHERE user_id = $1 AND score IS NULL", [ana.id]);
    // From here time passes only when told to. The game waits where it was through the jump.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
    await page.clock.runFor(91_000);
    check('after midnight there is one email to send', (await stepOf(page)) === 'email' && (await cueOf(page)).startsWith('Email the professor'), `${await stepOf(page)}: ${await cueOf(page)}`);
    await shots(page, 'deadline-email');
    await page.clock.runFor(16_000);
    check('a blank one gets a no', (await stepOf(page)) === 'reply', await stepOf(page));
    await page.clock.runFor(5_000);
    await page.locator('.dl-over').waitFor();
    check('a loss says what got you', (await text(page.locator('.dl-verdict'))) === 'Late' && (await text(page.locator('.dl-line'))) === 'The laptop never opened.', await text(page.locator('.dl-line')));
    await page.locator('.dl-over .ng-next[data-game]').waitFor();
    const offers = await page.locator('.dl-over a, .dl-over button').evaluateAll((all) => all.map((el) => [el.textContent, el.getAttribute('href') ?? '']));
    check('and offers another go and another game, and nothing to buy', offers.length === 3 && offers[0][0] === 'Again' && offers[1][0] === 'Done' && offers[2][0].endsWith('Play') && /^\/\w+/.test(offers[2][1]) && offers[2][1] !== '/deadline' && !offers.some(([, href]) => /shop|store|plus/.test(href)), JSON.stringify(offers));
    await look(page, 'late');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.locator('.dl-nights').waitFor();
    const marked = await page.locator('.dl-nights li').evaluateAll((all) => all.flatMap((li, i) => (li.hasAttribute('data-done') ? [i] : [])));
    check('the lobby marks the nights that were handed in', marked.includes(dl.TROUBLES.indexOf('cat')), marked.join());

    // ---- The same account in the iPhone app (ADR-0062) ----
    const shell = await browser.newContext({ viewport: { width: 393, height: 852 }, userAgent: `${await page.evaluate(() => navigator.userAgent)} AfterclassApp/1.0`, storageState: await ana.context.storageState() });
    contexts.push(shell);
    await howTosSeen(shell);
    const phone = await shell.newPage();
    phone.setDefaultTimeout(10_000);
    phone.on('pageerror', (err) => errors.push(`deadline in the app: ${err}`));
    await go(phone, `${WEB}/deadline`);
    await phone.getByText('Nothing is open here yet.').waitFor();
    check('the iPhone app has no such game while its own switch is off', (await phone.locator('.dl-play').count()) === 0);
    turn(true, true);
    await go(phone, `${WEB}/deadline`);
    await phone.locator('.dl-play').waitFor();
    const words = `${await phone.title()} ${await text(phone.locator('body'))}`;
    check('switched on there, it is called Deadline and says nothing of drinking', (await text(phone.locator('.dl h1'))) === 'Deadline' && !/drunk/i.test(words), await text(phone.locator('.dl h1')));
    await dealt(phone, 'Play');
    check('and a round starts there', (await cueOf(phone)) === 'Hold the corner down', await cueOf(phone));
    turn(true);
  } finally {
    writeFileSync(file, was);
    for (const context of contexts) await context.close();
  }
}
