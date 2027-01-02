#!/usr/bin/env node
// Afterclass — no round is left by accident, in a real browser (docs/FRONTEND.md §9h, ADR-0064).
//
// Every game in the registry (packages/config/src/platform.ts) has one small file, scripts/in-play/<id>.mjs.
// It brings a page into a round (`intoPlay`), or says in a sentence why the game has none (`NO_ROUND`). A
// game with neither fails the suite, so no game ships a round that nobody has tried to leave.
//
//   export async function intoPlay(t)   the page in play, with what its question says leaving costs:
//                                       { page, cost, way?, quit?, out? }
//   export const also = [{ name, intoPlay }]   more moments of the same game that hold a player (a queue)
//   export const NO_ROUND = '...'       a sentence: why nothing here is lost by leaving
//   export async function visit(t)      with NO_ROUND, a page of the game to show it holds nobody:
//                                       { page, leave? }
//   export async function rejoin(t)     a head-to-head game (cadence 'duel' in the registry) must have it: its
//                                       match goes on without its player, so coming back is walked too, in
//                                       time and too late (docs/DUELS.md §5). It makes its own checks.
//
// `way` is what the browser's Back does there: 'question' (the quit key's own, the default), 'menu' (a
// room's menu, which holds the keys that ask) or 'own' (a moment with no quit key, where Back is the way
// out: a queue's Cancel). `quit` leaves on purpose where that is not the quit key and its yes; `out` looks
// at what Back did at an 'own' moment.
//
// On the page in play every way out is then tried:
//
//   the document says a round is on, and the site's bars are put away with nothing moving
//   a tap where a tab or the way back was reaches neither
//   the iPhone app is told, and told again every two seconds (the page's side of the bridge)
//   the browser's Back stays on the page and asks the game's own question, which says what leaving costs
//   a key pressed in the question is not the game's, and a key let go there is still heard
//   "Keep playing" closes the question and the round goes on
//   a link is not followed, and closing the tab gets the browser's own question
//   quitting for real lets the page go: the mark is off, the app is told, the tab closes without a word
//
// A game with no round that names a page is opened there, and must hold nobody. A head-to-head game then has
// its connection cut under the page: back inside the ten seconds the player is in the match again, with the
// seconds left counted down meanwhile; back too late, the lobby says what became of the match.
//
// It exits non-zero on any failure. It needs the same LOCAL, non-production stack as scripts/e2e-platform.mjs
// (the recipe is at the top of that file), and makes its own four players.
//
//   E2E_URL=http://afterclass.localhost:8088 E2E_API_LOG=api.log AFTERCLASS_GAMES_FILE=/tmp/games.json DATABASE_URL=... node scripts/e2e-in-play.mjs
//   E2E_ONLY=squirrels,daily walks those games alone.
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { GAMES } from '../packages/config/dist/index.js';
import { finishFirstRun } from './e2e-first-run.mjs';
import { postSignIn } from './e2e-sign-in.mjs';
import { howTosSeen } from './how-tos.mjs';

const WEB = (process.env.E2E_URL ?? 'http://afterclass.localhost:8088').replace(/\/+$/, '');
const API_LOG = process.env.E2E_API_LOG;
const DATABASE_URL = process.env.DATABASE_URL;
const TENANT = process.env.E2E_TENANT_ID ?? 'ten_rutgers';
const GAMES_FILE = process.env.AFTERCLASS_GAMES_FILE;
const ONLY = (process.env.E2E_ONLY ?? '').split(',').filter(Boolean);
if (!API_LOG || !DATABASE_URL) {
  console.error('E2E_API_LOG and DATABASE_URL are required (see the top of scripts/e2e-platform.mjs).');
  process.exit(2);
}
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(DATABASE_URL)) {
  console.error('Refusing to run: DATABASE_URL is not a local database.');
  process.exit(2);
}

const FILES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'in-play');
const PHONE = { width: 390, height: 844 };
/** The page's own beat to the app (`PLAY_BEAT_MS` in apps/web/src/platform/native.ts), and a little over. */
const BEAT_MS = 2000;
const run = Date.now().toString(36);
const pg = createRequire(new URL('../packages/db/package.json', import.meta.url))('pg');
const db = new pg.Client({ connectionString: DATABASE_URL, options: '-c TimeZone=UTC' });
const sql = (text, values = []) => db.query(text, values).then((r) => r.rows);

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const text = async (locator) => ((await locator.first().textContent()) ?? '').trim();
async function until(read, want, ms = 8000) {
  const end = Date.now() + ms;
  let got = await read();
  while (!want(got) && Date.now() < end) {
    await sleep(100);
    got = await read();
  }
  return got;
}
const go = async (page, url) => {
  await page.goto(url);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); // a game may keep a socket open
  await page.locator('.ac-loading').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
};
const logLength = () => readFileSync(API_LOG, 'utf8').length;
async function fromLog(from, pattern) {
  for (let i = 0; i < 80; i += 1) {
    const hit = [...readFileSync(API_LOG, 'utf8').slice(from).matchAll(pattern)].at(-1)?.[1];
    if (hit) return hit;
    await sleep(100);
  }
  throw new Error(`nothing matching ${pattern} in the API log: is E2E_API_LOG the running API and is it outside production?`);
}

/**
 * The page's side of the bridge to the iPhone app, written down (apps/web/src/platform/native.ts). The site
 * still draws its own bars here: what puts them away in the app is the app's user agent, which this browser
 * does not send.
 */
const listen = (context) =>
  context.addInitScript(() => {
    globalThis.asked = [];
    globalThis.webkit = { messageHandlers: { afterclass: { postMessage: (message) => { globalThis.asked.push(message); return Promise.resolve(message.do !== 'back'); } } } };
  });

const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
await db.connect();
const errors = [];
const people = new Map();
const passing = [];
/** Second pages of signed-in players, closed when their game has been walked. */
const spare = [];
// The repository's own games file is never written to: a stopped run would leave it changed.
const OWN_GAMES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'e2e-games.json');
const gamesWere = GAMES_FILE && path.resolve(GAMES_FILE) !== OWN_GAMES && existsSync(GAMES_FILE) ? readFileSync(GAMES_FILE, 'utf8') : null;

async function fresh() {
  const context = await browser.newContext({ viewport: PHONE });
  await howTosSeen(context);
  await listen(context);
  return context;
}
const watched = (page, who) => {
  page.setDefaultTimeout(10000);
  page.on('pageerror', (err) => errors.push(`${who}: ${err.message}`));
  // A round a walk failed to leave must not hold the next game's page at the browser's own question.
  page.on('dialog', (dialog) => void dialog.accept().catch(() => {}));
  return page;
};

/** A signed-in student past first run who has said 18 or over, made once and kept for the whole walk. */
async function person(name) {
  if (people.has(name)) return people.get(name);
  const context = await fresh();
  const handle = `ip${name}${run}`;
  const from = logLength();
  await postSignIn(context, `${WEB}/api/v1/auth/verify/request`, { email: `${handle}@rutgers.edu` }, { what: 'sign-in request', expected: 202 });
  const token = await fromLog(from, /\(token ([^)\s]+)\)/g);
  await postSignIn(context, `${WEB}/api/v1/auth/verify/confirm`, { token }, { what: 'sign-in confirm', expected: 200 });
  const named = await context.request.patch(`${WEB}/api/v1/account`, { data: { handle } });
  if (named.status() !== 200) throw new Error(`username: ${named.status()} ${await named.text()}`);
  await finishFirstRun(context, { web: WEB, apiLog: API_LOG });
  await context.request.patch(`${WEB}/api/v1/account`, { data: { adult: true } });
  const [{ id }] = await sql('SELECT id FROM "User" WHERE email = $1', [`${handle}@rutgers.edu`]);
  const who = { context, page: watched(await context.newPage(), handle), id, handle };
  people.set(name, who);
  return who;
}

/** What a game's file is handed. */
const t = {
  WEB,
  TENANT,
  run,
  sql,
  go,
  text,
  until,
  sleep,
  check,
  /** What the whole walk shares: the party room its ten games are played in. */
  shared: {},
  /** The player every game is tried as. */
  player: () => person('ana'),
  /** Three more students, for a game that takes company: 0, 1 and 2. */
  friend: (n) => person(['ben', 'cat', 'dee'][n]),
  /** A page of somebody with no account. Closed when the game has been walked. */
  visitor: async () => {
    const context = await fresh();
    passing.push(context);
    return watched(await context.newPage(), 'a visitor');
  },
  /** One more page of a signed-in player's, watched like their first. Closed when the game has been walked. */
  another: async (who) => {
    const page = watched(await who.context.newPage(), who.handle);
    spare.push(page);
    return page;
  },
  /** How many pages are open on anything at all: each one draws, and slows the others. */
  drawing: () => browser.contexts().flatMap((context) => context.pages()).filter((page) => page.url() !== 'about:blank').length,
  /** Whether a page says a round is on. */
  marked: (page) => marked(page),
  /** Somebody on staff, for a game that staff start. */
  staff: async () => {
    const boss = await person('staff');
    await sql(`UPDATE "Membership" SET role = 'admin' WHERE "tenantId" = $1 AND "userId" = $2`, [TENANT, boss.id]);
    return boss;
  },
  /** Switch games on, or move a season, for this one game: the file the stack reads is put back after it. */
  games: (change) => {
    if (gamesWere === null) throw new Error('set AFTERCLASS_GAMES_FILE to a copy of scripts/e2e-games.json that the API and the web app read');
    const now = JSON.parse(readFileSync(GAMES_FILE, 'utf8'));
    for (const [id, entry] of Object.entries(change)) now[id] = { ...now[id], ...entry };
    writeFileSync(GAMES_FILE, JSON.stringify(now));
  },
};

/**
 * Put away every page that was left open. Each one still draws its own scene, and on a machine with no graphics card
 * they slow the page under test until it says nothing for seconds on end: a match then loses its seat, or comes back
 * with no time left on the count, for a reason no player has.
 */
async function putAway() {
  for (const context of browser.contexts()) for (const page of context.pages()) if (page.url() !== 'about:blank') await page.goto('about:blank').catch(() => {});
}

const marked = (page) => page.evaluate(() => globalThis.document.documentElement.hasAttribute('data-in-play'));
/** What the page has told the app about the round that is on now: everything since the last "it is over". */
const plays = async (page) => {
  const all = await page.evaluate(() => globalThis.asked.filter((m) => m.do === 'play').map((m) => m.on));
  return { all, round: all.slice(all.lastIndexOf(false) + 1) };
};
/** Whether the page would stop the tab closing. The question itself is the browser's own to show. */
const asksOnClose = (page) =>
  page.evaluate(() => {
    const event = new globalThis.Event('beforeunload', { cancelable: true });
    globalThis.dispatchEvent(event);
    return event.defaultPrevented;
  });

/** Every way out of the round `into` brought a page into. */
async function walk(name, into) {
  const { page, way = 'question', cost, quit, out } = into;
  const say = (what, ok, detail) => check(`${name}: ${what}`, ok, detail);
  const began = Date.now();
  if (!(await until(() => marked(page), Boolean, 15000))) {
    say('a round is in play', false, 'the page never marked the document: does it call useInPlay?');
    return;
  }
  say('a round is in play', true);
  const url = page.url();
  const here = async () => page.url() === url && (await marked(page));

  const bars = await page.evaluate(() =>
    [...globalThis.document.querySelectorAll('.ac-bar, .ac-tabs, .ac-foot')].filter((el) => globalThis.getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0).map((el) => el.className),
  );
  say("the site's bars are put away", bars.length === 0, bars.join(' '));
  const reached = await page.evaluate(() =>
    [...globalThis.document.querySelectorAll('.ac-bar a, .ac-bar button, .ac-tabs a, .ac-foot a')]
      .filter((key) => {
        const box = key.getBoundingClientRect();
        const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
        if (box.width === 0 || box.height === 0 || x < 0 || y < 0 || x > globalThis.innerWidth || y > globalThis.innerHeight) return false;
        const hit = globalThis.document.elementFromPoint(x, y);
        return hit !== null && key.contains(hit);
      })
      .map((key) => key.getAttribute('href') ?? key.textContent),
  );
  say('a tap where a tab or the way back was reaches neither', reached.length === 0, reached.join(' '));
  const told = (await plays(page)).round;
  say('the iPhone app is told a round is on', told.length > 0 && told.every(Boolean), told.join(' '));

  // ---- The browser's Back ---------------------------------------------------------------------------
  // At a moment with no quit key Back is itself the way out, and is tried last.
  if (way === 'menu') {
    await page.goBack().catch(() => {});
    const menu = page.locator('dialog.pty-ask[open]');
    const up = await menu.waitFor({ timeout: 5000 }).then(() => true, () => false);
    say("Back opens the room's own menu, and the page stays", up && (await here()), page.url());
    say('which asks nothing yet', (await page.locator('dialog[data-quit-ask]').count()) === 0);
    if (up) await menu.getByRole('button', { name: 'Keep playing' }).click();
    const shut = await menu.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false);
    say('Keep playing closes it and the game goes on', shut && (await here()));
  } else if (way === 'question') {
    await page.goBack().catch(() => {});
    const ask = page.locator('dialog[data-quit-ask][open]');
    const up = await ask.waitFor({ timeout: 5000 }).then(() => true, () => false);
    say('Back asks instead of leaving, and the page stays', up && (await here()), page.url());
    if (up) {
      const line = await text(ask.locator('p'));
      say('the question says what leaving costs', cost instanceof RegExp ? cost.test(line) : line === cost, line);
      say('as one sentence of at most eight words', /^[A-Z].*\.$/.test(line) && line.split(/\s+/).length <= 8, line);
      say('Keep playing comes first and has the focus', await ask.evaluate((box) => box.querySelector('button') === box.querySelector('[data-quit-no]') && globalThis.document.activeElement === box.querySelector('[data-quit-no]')));
      await page.evaluate(() => {
        globalThis.heard = [];
        for (const type of ['keydown', 'keyup']) globalThis.addEventListener(type, (event) => globalThis.heard.push(`${type} ${event.key}`));
      });
      await page.keyboard.down('F8');
      await page.keyboard.up('F8');
      const heard = await page.evaluate(() => globalThis.heard.join(', '));
      say("a key pressed in the question is not the game's, and a key let go is still heard", heard === 'keyup F8', heard);
      await page.goBack().catch(() => {});
      await sleep(300);
      say('Back a second time still stays, with the one question up', (await here()) && (await page.locator('dialog[data-quit-ask][open]').count()) === 1, page.url());
      await page.locator('dialog[data-quit-ask] [data-quit-no]').click();
      // The question is taken off the page on the game's next draw, which a game with nothing moving makes a moment later.
      const gone = await page.locator('dialog[data-quit-ask]').waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false);
      say('Keep playing closes the question and the round goes on', gone && (await here()));
    }
  }

  // ---- A link, and closing the tab --------------------------------------------------------------------
  const led = await page.evaluate(() => {
    const doc = globalThis.document;
    const own = doc.querySelector('.ac-tabs a[href], .ac-bar a[href], .ac-foot a[href]');
    const link = own ?? doc.body.appendChild(Object.assign(doc.createElement('a'), { href: '/arcade', textContent: 'out' }));
    link.click();
    if (!own) link.remove();
    return link.getAttribute('href');
  });
  await sleep(300);
  say('a link is not followed', await here(), `${led} led to ${page.url()}`);
  say('the page asks the browser to confirm closing or reloading the tab', await asksOnClose(page));

  // ---- Out, on purpose ---------------------------------------------------------------------------------
  if (way === 'own') {
    await page.goBack().catch(() => {});
    await sleep(300);
    say("Back is this moment's way out, and the page stays", page.url() === url, page.url());
    await out?.({ say });
  } else {
    await sleep(Math.max(0, BEAT_MS + 400 - (Date.now() - began)));
    const beats = (await plays(page)).round;
    say('the app is told again every two seconds while it lasts', beats.length >= 2 && beats.every(Boolean), beats.join(' '));
    if (quit) await quit({ say });
    else {
      await page.locator('button[data-quit]').click();
      await page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    }
  }
  say('leaving on purpose lets the page go', !(await until(() => marked(page), (on) => !on, 10000)));
  say('and the app is told the round is over', (await until(() => plays(page), (now) => now.all.at(-1) === false, 3000)).all.at(-1) === false);
  say('the tab then closes without a question', !(await asksOnClose(page)));
}

/** A game with no round: it says why, and where it names a page, that page holds nobody. */
async function none(id, mod) {
  check(`${id}: has no round, and says why`, true, mod.NO_ROUND.trim());
  if (typeof mod.visit !== 'function') return;
  const { page, leave } = await mod.visit(t);
  await sleep(1500);
  const told = (await plays(page)).round;
  check(`${id}: holds nobody`, !(await marked(page)) && told.length === 0 && !(await asksOnClose(page)), told.join(' '));
  await leave?.();
}

try {
  const known = new Set(GAMES.map((game) => game.id));
  for (const name of readdirSync(FILES)) {
    if (name.endsWith('.mjs') && !name.startsWith('_') && !known.has(name.slice(0, -4))) check(`scripts/in-play/${name} belongs to a game in the registry`, false);
  }
  for (const { id, cadence } of GAMES) {
    if (ONLY.length > 0 && !ONLY.includes(id)) continue;
    const file = path.join(FILES, `${id}.mjs`);
    if (!existsSync(file)) {
      check(`${id}: has a file in scripts/in-play`, false, 'say how its round is entered (intoPlay), or in a sentence why it has none (NO_ROUND)');
      continue;
    }
    const mod = await import(pathToFileURL(file).href);
    const round = typeof mod.intoPlay === 'function';
    const reasoned = typeof mod.NO_ROUND === 'string' && mod.NO_ROUND.trim().split(/\s+/).length >= 4;
    if (round === reasoned) {
      check(`${id}: says how its round is entered, or why it has none`, false, 'exactly one of intoPlay and NO_ROUND (a sentence)');
      continue;
    }
    try {
      // The party's games are all played in one room, on pages that stay open from one game to the next.
      if (cadence !== 'open') await putAway();
      if (round) {
        await walk(id, await mod.intoPlay(t));
        for (const more of mod.also ?? []) await walk(`${id}, ${more.name}`, await more.intoPlay(t));
      } else await none(id, mod);
      // A head-to-head match goes on without its player, so the way back into it is walked as well.
      if (cadence === 'duel') {
        await putAway();
        if (typeof mod.rejoin === 'function') await mod.rejoin(t);
        else check(`${id}: walks coming back to a match`, false, 'a head-to-head game exports rejoin(t): its connection cut and got back in time, and too late');
      }
    } catch (err) {
      check(`${id}: is walked to the end`, false, String(err?.message ?? err).split('\n')[0]);
    } finally {
      if (gamesWere !== null) writeFileSync(GAMES_FILE, gamesWere);
      for (const page of spare.splice(0)) await page.close().catch(() => {});
      for (const context of passing.splice(0)) await context.close();
    }
  }
  check('no page threw an error', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  if (gamesWere !== null) writeFileSync(GAMES_FILE, gamesWere);
  await db.end();
  await browser.close();
}

console.log(failed === 0 ? '\nEvery round can be left on purpose and none by accident.' : `\n${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
