// Afterclass — the platform site in a real browser (docs/PLATFORM.md, docs/TESTING.md). Two signed-in
// people, a player on a phone and a staff admin, against a running API and web app:
//
//   a first open from the app: one flow, left to right, from the couch to the first game with nothing between
//   (the scene moving, the code typed, a new face with every letter of the name, the phone step only where
//   the server can text a code, and the last key working with nothing shared)
//   sign-in by emailed link on the platform root, and arriving signed in on the Quad host
//   an account that quits first run halfway, and a profile with no email or phone
//   the shop and the locker (tickets only, no money path), friends, a guild and its Progress section,
//   getting to the room and back (the tab lit on the tap, the bus ride, the way back, a second visit drawn at once),
//   the room (a piece placed, a friend's stamp, a friend's room on its floor, a hall picked and stepped back from, a loft on loan and looked under, a shut door),
//   another player's winning run met and ended in the feed, on a phone and on a laptop, and its owner told
//   scores, achievements and the flash when one unlocks, the inbox, an event entered and withdrawn, a workshop drawing approved by staff
//   the way back: a round key on every screen that is not a tab or You, which steps back to where the
//   player came from or up to the screen this one hangs from, and Quad's own key back to the arcade
//   the arcade's covers and stage moving by themselves on a phone, and staying still for less motion
//   the same pages inside the iPhone app: its tab bar instead of the site's, clear of the clock and the bar
//   Quad on the arcade's stage before launch, and the "what next" note over it: asked for by the server,
//   standing when a player comes back to the page, and counted as followed when its key is pressed
//   the staff desk and its rooms, and Add your school (its counts are the server's)
//   and that at 375x812, 768x1024 and 1440x900 no page scrolls sideways
//   today's game played over the feed card its key is on, left and gone back to,
//   a whole daily game played by a visitor with no account who arrived by a shared result's link (when
//   the daily game is on for the run), counted as a game begun from a share
//   the web app manifest, its icons and the service worker; push offered after a first result, on in one
//   tap and off in one tap in Settings (when PUSH_DEV_LOG=1 puts push on for the run)
//   the campus bracket: staff write a field and put it on, a player votes and sees the split (when it is on)
//   Valentine from the arcade's cover to a match, on dates it sets itself (scripts/e2e-valentine.mjs)
//   roommates: two players on two phones, from the ask to moving out (scripts/e2e-household.mjs)
//   Valentine's date on the bus, whole rides from both seats (scripts/e2e-valentine-ride.mjs)
//   Not on the List by keyboard and with two players at one door, a crew marked a house by staff, an event
//   posted, answered, reported and taken down (scripts/e2e-house.mjs)
//   Blackout: a player picks the campus they light, once, and the page shows the server's counts (when it is on)
//   Squirrels, by keyboard (when it is on): a visitor's practice match, a student's match against the
//   computer, and two students meeting, each with its result and what the server kept of it
//   Last Bus, by keyboard (when it is on): a visitor's practice run, and a student's run the server scores
//   Eyes Down (when it is on): four exams by thumb and by key, beside the rules themselves (scripts/e2e-exam.mjs)
//   a party room: one phone opens it, a second types its code and sits down, and each sees the other arrive
//   and leave without a reload (when rooms are on)
//   Common Ground (when it is on): two students on a phone and a laptop, a day together, a loss and a new run
//   (scripts/e2e-ground.mjs)
//   Drunk Deadline, for players who said 18 or over: who is let in, a round by mouse, one by keyboard, one lost (scripts/e2e-deadline.mjs)
//   and that a shared link to the homepage, an invite, a school, the daily game or Quad unfurls into a PNG card
//
// It exits non-zero on any failure. It needs the same LOCAL, non-production stack as
// scripts/e2e-quad-gameplay.mjs, reachable on the platform root and the Quad subdomain of it
// (QUAD_TENANT_HOSTS=rutgers=quad.afterclass.localhost AFTERCLASS_PLATFORM_HOST=afterclass.localhost on
// both apps; scripts/dev-edge.mjs puts them on one port). AFTERCLASS_GAMES_FILE is the file both were started
// with, a copy of scripts/e2e-games.json: the suite changes it for a moment to see the arcade with another game
// on top (scripts/e2e-games-file.mjs).
//
//   E2E_URL=http://afterclass.localhost:3163 E2E_API_LOG=api.log AFTERCLASS_GAMES_FILE=/tmp/games.json DATABASE_URL=... node scripts/e2e-platform.mjs
//   E2E_CHANNEL=chrome uses an installed Chrome; E2E_SHOTS=<folder> saves screenshots of every state.
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { finishFirstRun } from './e2e-first-run.mjs';
import { paintedPhoto } from './painted-photo.mjs';
import { withGames } from './e2e-games-file.mjs';
import { postSignIn } from './e2e-sign-in.mjs';
import { keyboardIs, softKeyboard } from './soft-keyboard.mjs';
import { walkExam } from './e2e-exam.mjs';
import { walkParty } from './e2e-party.mjs';
import { walkPhones } from './e2e-phones.mjs';
import { walkPregame } from './e2e-pregame.mjs';
import { walkHousehold } from './e2e-household.mjs';
import { walkGround } from './e2e-ground.mjs';
import { walkHouses } from './e2e-house.mjs';
import { walkValentine } from './e2e-valentine.mjs';
import { walkRide } from './e2e-valentine-ride.mjs';
import { walkDeadline } from './e2e-deadline.mjs';
import { cornerKey, HOW_TOS, howTosSeen } from './how-tos.mjs';

const WEB = (process.env.E2E_URL ?? 'http://afterclass.localhost:3163').replace(/\/+$/, '');
const GAME = WEB.replace('://', '://quad.');
const API_LOG = process.env.E2E_API_LOG;
const DATABASE_URL = process.env.DATABASE_URL;
const SHOTS = process.env.E2E_SHOTS;
const TENANT = process.env.E2E_TENANT_ID ?? 'ten_rutgers';
if (!API_LOG || !DATABASE_URL) {
  console.error('E2E_API_LOG and DATABASE_URL are required (see the top of this file).');
  process.exit(2);
}
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(DATABASE_URL)) {
  console.error('Refusing to run: DATABASE_URL is not a local database.');
  process.exit(2);
}

const SIZES = { phone: { width: 375, height: 812 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1440, height: 900 } };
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
/** What the page says to the hand (platform/native.ts), written down: a phone with a buzzer and no shell gets each feel in milliseconds. */
const listen = (page) =>
  page.evaluate(() => {
    window.felt = [];
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (ms) => window.felt.push([ms].flat().join('-')) > 0 });
  });
const felt = (page) => page.evaluate(() => window.felt.splice(0).join(' '));
const text = async (locator) => ((await locator.first().textContent()) ?? '').trim();
async function until(read, want, ms = 8000) {
  const end = Date.now() + ms;
  let got = await read();
  while (!want(got) && Date.now() < end) {
    await sleep(150);
    got = await read();
  }
  return got;
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** The maker's two rows (docs/CHARACTER.md §4): opens a group, and a part of it. */
async function makerPart(page, group, part) {
  await page.locator(`.ch-tabs [data-tab=${group}]`).click();
  if (part) await page.locator(`.ch-parts [data-tab=${part}]`).click();
}
/** The group and the part that are open. */
const makerAt = async (page) => (await page.locator('.ch-maker [role=tab][aria-selected=true]').evaluateAll((all) => all.map((t) => t.dataset.tab))).join(', ');
/** One state at every size: nothing scrolls sideways. The page is left at the size it came in with. */
async function shots(page, name) {
  // A flash or a ride is over in under two seconds and belongs in no picture of a screen.
  await page.locator('.yay, .mo-ride').first().waitFor({ state: 'detached', timeout: 6000 }).catch(() => {});
  const was = page.viewportSize();
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    await sleep(300);
    const wide = await page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth);
    check(`${name} @${viewport.width}x${viewport.height}: no sideways scroll`, wide <= 1, `${wide}px over`);
    // First run's frame never scrolls, so nobody could put it back if a browser did.
    const off = await page.evaluate(() => [...document.querySelectorAll('.st')].map((el) => `${el.scrollLeft},${el.scrollTop} at ${Math.round(el.querySelector('.st-panel').getBoundingClientRect().left)}`).filter((at) => !at.startsWith('0,0 ')));
    if (off.length) check(`${name} @${viewport.width}x${viewport.height}: the frame of first run stands where it belongs`, false, off.join());
    // A whole page, or just the screen while a dialog is up (the page behind it would only stretch it).
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${size}.png`, fullPage: (await page.locator('dialog[open]').count()) === 0 });
  }
  if (was) await page.setViewportSize(was);
}

/** The newest match for `pattern` the API printed after `from` (its log length before the ask). */
async function fromLog(from, pattern) {
  for (let i = 0; i < 80; i += 1) {
    const hit = [...readFileSync(API_LOG, 'utf8').slice(from).matchAll(pattern)].at(-1)?.[1];
    if (hit) return hit;
    await sleep(100);
  }
  throw new Error(`nothing matching ${pattern} in the API log: is E2E_API_LOG the running API and is it outside production?`);
}
const logLength = () => readFileSync(API_LOG, 'utf8').length;

/** The second account: signed in through the API, as scripts/e2e-quad-gameplay.mjs does. */
async function signInQuietly(context, handle) {
  const from = logLength();
  await postSignIn(context, `${WEB}/api/v1/auth/verify/request`, { email: `${handle}@rutgers.edu` }, { what: 'sign-in request', expected: 202 });
  const token = await fromLog(from, /\(token ([^)\s]+)\)/g);
  await postSignIn(context, `${WEB}/api/v1/auth/verify/confirm`, { token }, { what: 'sign-in confirm', expected: 200 });
  const named = await context.request.patch(`${WEB}/api/v1/account`, { data: { handle } });
  if (named.status() !== 200) throw new Error(`username: ${named.status()} ${await named.text()}`);
  // Past first run, or every page would send them back to it.
  await finishFirstRun(context, { web: WEB, apiLog: API_LOG });
  const [user] = await sql('SELECT id FROM "User" WHERE email = $1', [`${handle}@rutgers.edu`]);
  return user.id;
}
const json = async (context, path) => (await context.request.get(`${WEB}${path}`)).json();
const go = async (page, url) => {
  await page.goto(url);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); // the game keeps a socket open
  await page.locator('.ac-loading').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
};

/** A shared link unfurls: its HTML, as a link-preview crawler reads it, names an absolute og:image that answers a PNG. */
async function unfurls(context, url) {
  const html = await (await context.request.get(url)).text();
  const meta = (key) => new RegExp(`<meta (?:property|name)="${key}" content="([^"]+)"`).exec(html)?.[1]?.replaceAll('&amp;', '&');
  const image = meta('og:image');
  const res = image?.startsWith('http') ? await context.request.get(image) : null;
  const ok = Boolean(meta('og:title')) && meta('twitter:card') === 'summary_large_image' && res?.status() === 200 && res.headers()['content-type'] === 'image/png';
  check(`${url} unfurls into a card`, ok, `${image} ${res?.status()} ${res?.headers()['content-type']}`);
}

const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
await db.connect();
try {
  const playerContext = await browser.newContext({ viewport: SIZES.phone });
  const staffContext = await browser.newContext({ viewport: SIZES.phone });
  // The player meets the streak's and the crew's how-to when each is due; the rest wait behind their keys.
  await howTosSeen(playerContext, { except: ['streak', 'crew'] });
  await howTosSeen(staffContext);
  const page = await playerContext.newPage();
  const staff = await staffContext.newPage();
  const errors = [];
  for (const p of [page, staff]) p.on('pageerror', (err) => errors.push(String(err)));
  page.setDefaultTimeout(10000);
  staff.setDefaultTimeout(10000);
  const me = `pl${run}`;
  const email = `${me}@rutgers.edu`;

  // ---- A first open from the app: one flow, left to right (docs/FRONTEND.md §9b) --------------------------
  const APP = `${WEB}/?utm_source=app&utm_medium=ios`;
  const title = (on) => text(on.locator('.st-slide:not([inert]) .st-title, .ch-title h1'));
  /** The screen is the one whose heading this is, and it has finished sliding in. */
  const showing = async (on, heading) => {
    const got = await until(() => title(on).catch(() => ''), (t) => t === heading);
    await on.locator('.st-slide--gone').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
    await on.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    return got === heading;
  };
  /** Which side the screen came in from, and whether anything on it has to be scrolled up or down to. */
  const cameFrom = (on) => on.locator('.st-slide:not([inert])').getAttribute('data-from');
  const tall = (on) => on.evaluate(() => Math.max(document.scrollingElement.scrollHeight - window.innerHeight, ...[...document.querySelectorAll('.st-panel')].map((el) => el.scrollHeight - el.clientHeight)));
  /** Two looks at the scene, a moment apart: people who sit still are a picture. */
  const moves = async (on) => {
    const look = () => on.locator('.lg').evaluate((el) => el.innerHTML);
    const before = await look();
    return (await until(look, (now) => now !== before, 4000)) !== before;
  };
  // Against a stand-in for the iPhone app's shell: first run is the whole screen, island and home bar included.
  {
    const phone = await browser.newContext({ viewport: SIZES.phone });
    await phone.addInitScript(() => {
      window.asked = [];
      // Whether sign-in was opened over one of the app's own screens, to go back to.
      window.over = true;
      window.webkit = { messageHandlers: { afterclass: { postMessage: (message) => { window.asked.push(message); return Promise.resolve(message.do === 'back' ? window.over : true); } } } };
    });
    const app = await phone.newPage();
    const screen = () => app.evaluate(() => window.asked.filter((m) => m.do === 'bleed').map((m) => m.on).join(' '));
    await go(app, `${WEB}/signin`);
    await showing(app, 'Your seat is open.');
    check('in the app first run asks for the whole screen', (await until(screen, (s) => s === 'true')) === 'true', await screen());
    const backs = () => app.evaluate(() => window.asked.filter((m) => m.do === 'back').length);
    await app.getByRole('button', { name: 'Back' }).click();
    check("back from sign-in opened over the app's own screen is the app's to do, once", (await until(backs, (n) => n > 0)) === 1);
    await sleep(500);
    check('and the page stays where it is meanwhile: it never loads the homepage', new URL(app.url()).pathname === '/signin' && (await title(app)) === 'Your seat is open.', app.url());
    // With no such screen under it, the page before it in the same tab is the one to go back to.
    await go(app, `${WEB}/friends`);
    await app.getByRole('link', { name: 'Sign in' }).first().click();
    await app.waitForURL((url) => url.pathname === '/signin');
    await app.evaluate(() => (window.over = false));
    await showing(app, 'Your seat is open.');
    await app.getByRole('link', { name: 'Terms' }).click();
    await app.waitForURL((url) => url.pathname === '/terms');
    check('it gives the whole screen back when it is left, to read the Terms', (await until(screen, (s) => s === 'true false')) === 'true false', await screen());
    await app.locator('a.ac-back:visible').first().click();
    check('and has it again after', (await until(screen, (s) => s === 'true false true')) === 'true false true', await screen());
    await showing(app, 'Your seat is open.');
    await app.getByRole('button', { name: 'Back' }).click();
    check('sign-in opened from a page goes back to that page', await app.waitForURL((url) => url.pathname === '/friends').then(() => true, () => false), app.url());
    await phone.close();
  }
  await go(page, APP);
  check('a visitor who opens the app starts on first run', new URL(page.url()).pathname === '/start', page.url());
  const OPENING = 'Take your seat';
  /** The opening: its heading changes with what the screen on the wall shows, so it is known by its key. */
  const opening = (on) => on.locator('.st-slide:not([inert])').getByRole('button', { name: OPENING }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  /** Every way back there is to see on the screen, and every link out of it. */
  const ways = (on) => on.evaluate(() => {
    const seen = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[inert]');
    return { back: [...document.querySelectorAll('[aria-label="Back"], .st-back, .ac-back, .quad-back')].filter(seen).length, out: [...document.querySelectorAll('a[href]')].filter(seen).map((a) => a.getAttribute('href')) };
  });
  check('its first screen is about Afterclass, with one key and nothing to choose', (await opening(page)) && (await page.locator('.st-panel button, .st-panel a').count()) === 1 && (await text(page.locator('.lg'))).includes('Afterclass'), await text(page.locator('.st-panel')));
  for (const { width, height, top, bottom } of [{ width: 402, height: 874, top: 62, bottom: 34 }, { width: 375, height: 667, top: 20, bottom: 0 }]) {
    // It says so in lights too, on the phones there are: the name whole, and clear of the line of steps over it.
    const held = await browser.newContext({ viewport: { width, height } });
    const phone = await held.newPage();
    await (await held.newCDPSession(phone)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, topMax: top, bottom, bottomMax: bottom, left: 0, leftMax: 0, right: 0, rightMax: 0 } });
    await go(phone, `${WEB}/start`);
    await opening(phone);
    const sign = () => phone.evaluate(() => {
      const [name, along] = ['.lg-sign:not(.lg-sign--back)', '.st-along'].map((what) => document.querySelector(what));
      // Where the ink starts, outline and all: the box round a line of text also holds the air its font keeps over it.
      const { opacity, fontWeight, fontSize, fontFamily } = getComputedStyle(name);
      const pen = document.createElement('canvas').getContext('2d');
      pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
      const { d: cell, f: down } = name.getScreenCTM();
      const outline = parseFloat(getComputedStyle(document.querySelector('.lg-sign--back')).strokeWidth) / 2;
      const ink = down + cell * (name.getStartPositionOfChar(0).y - pen.measureText(name.textContent).actualBoundingBoxAscent - outline);
      return `${opacity} ${ink - along.getBoundingClientRect().bottom >= 6}`;
    });
    check(`its name hangs over them on a ${width}px phone`, (await until(sign, (s) => s === '1 true')) === '1 true', await sign());
    const sizes = await phone.evaluate(async () => {
      const size = (el) => getComputedStyle(el).fontSize;
      const before = size(document.querySelector('.st-title'));
      document.querySelector('.st-slide:not([inert]) .st-key').click();
      for (let i = 0; i < 120; i++) {
        await new Promise(requestAnimationFrame);
        const gone = document.querySelector('.st-slide--gone .st-title');
        if (gone) return [before, size(gone)];
      }
      return [before, 'it never left'];
    });
    check('and its words keep their size while they slide away', sizes[0] === sizes[1], sizes.join(' then '));
    await held.close();
  }
  check('with no bar, no tabs and no way to wander off', (await page.locator('.ac-bar, .ac-tabs').count()) === 0 && (await page.getByText(/look around/i).count()) === 0);
  check('the people in the scene move', await moves(page));
  check('nothing on it is up or down', (await tall(page)) <= 0, `${await tall(page)}px`);
  {
    // The screen on the wall is flipped through what is in the app, and the line below says each.
    const line = () => text(page.locator('.st-line[data-on]'));
    const first = await line();
    const second = await until(line, (l) => l !== first, 12000);
    check('it says what Afterclass is a line at a time, along with the screen on the wall', second !== first && second !== '', `${first} then ${second}`);
  }
  await shots(page, 'start-opening');
  check('nothing is behind it: no back key and no link', JSON.stringify(await ways(page)) === '{"back":0,"out":[]}', JSON.stringify(await ways(page)));
  await page.getByRole('button', { name: OPENING }).click();
  check('one key, and the way in comes next', await showing(page, 'Your seat is open.'), await title(page));
  check('on is from the right', (await cameFrom(page)) === 'right', String(await cameFrom(page)));
  const wayIn = await ways(page);
  check('one back key, and only the Terms and the Privacy Policy to read', wayIn.back === 1 && wayIn.out.join() === '/terms,/privacy', JSON.stringify(wayIn));
  await page.getByRole('button', { name: 'Back' }).click();
  check('back is one step, from the left', (await opening(page)) && (await cameFrom(page)) === 'left' && new URL(page.url()).pathname === '/start', page.url());
  await page.getByRole('button', { name: OPENING }).click();
  await showing(page, 'Your seat is open.');
  await page.goBack();
  check("the browser's own back is the same step, and not out of it", (await opening(page)) && new URL(page.url()).pathname === '/start', page.url());
  await page.goForward().catch(() => {});
  check('and its forward goes nowhere', (await opening(page)) && new URL(page.url()).pathname === '/start', page.url());
  // The seat itself is a way on, for whoever goes for it.
  await page.locator('.st-scene').click({ position: { x: 200, y: 200 } });
  await showing(page, 'Your seat is open.');
  await page.getByLabel('University email').fill(email);
  await page.getByRole('link', { name: 'Terms' }).click();
  await page.waitForURL((url) => url.pathname === '/terms');
  await page.locator('a.ac-back:visible').first().click();
  check('the Terms lead back to the step they were read from', (await page.waitForURL((url) => url.pathname === '/start').then(() => true, () => false)) && (await showing(page, 'Your seat is open.')), page.url());
  check('with the email still in it', (await page.getByLabel('University email').inputValue()) === email);
  await shots(page, 'start-email');

  // The email, then the code from it, typed here as the iPhone app does it. No page is loaded on the way.
  await page.evaluate(() => (window.__sameSitting = true));
  await page.getByLabel('University email').fill(email);
  const from = logLength();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await showing(page, 'Check your email.');
  check('asking for a code says where it went', (await text(page.locator('.st-sent'))) === email);
  const fonts = await page.evaluate(() => ['.st-boxes > span', '.st-slide:not([inert]) .st-title'].map((el) => getComputedStyle(document.querySelector(el)).fontFamily));
  check('the code is set in the letters of the heading', fonts[0] === fonts[1], fonts.join(' and '));
  await shots(page, 'start-code');
  const mailed = await fromLog(from, /\) code (\d{6})/g);
  const field = page.getByLabel('Six-digit code from the email');
  // A wrong one says so and signs nobody in.
  await field.fill(mailed === '000000' ? '000001' : '000000');
  check('a wrong code says so, and the boxes are empty again', (await until(() => text(page.locator('.st-step .ac-notice')).catch(() => ''), (t) => t.includes("didn't work"))).includes("That code didn't work.") && (await field.inputValue()) === '');
  await shots(page, 'start-code-wrong');
  {
    // A second browser that learned the code cannot use it: it never asked.
    const thief = await browser.newContext({ viewport: SIZES.phone });
    const stolen = await thief.request.post(`${WEB}/api/v1/auth/verify/code`, { data: { code: mailed } });
    check('the code is no use to a browser that did not ask', stolen.status() === 409, String(stolen.status()));
    await thief.close();
  }
  await field.pressSequentially(mailed);
  check('the sixth digit signs in, with nothing to press, and the name comes next', await showing(page, 'Pick your name'), await title(page));
  check('in the same sitting: no page was loaded', await page.evaluate(() => window.__sameSitting === true && window.location.pathname === '/start'), page.url());

  // ---- First run: the steps are what the server offers ------------------------------------------------
  const prefs = await json(playerContext, '/api/v1/notifications/preferences');
  const offer = await json(playerContext, '/api/v1/account/onboarding');
  const phoneStep = prefs.available === true && !prefs.phone.verified;
  // The seat: a grey nobody until there is a letter, and then somebody else with every letter.
  const who = () => page.locator('.lg-land').getAttribute('data-who');
  check('nobody has a name yet: a grey nobody in the seat and no sticker by it', (await who()) === 'nobody' && (await page.locator('.st-tag').count()) === 0, await who());
  await shots(page, 'start-name-empty');
  const faces = [];
  for (const letter of 'tester') {
    await page.locator('#st-handle').press(letter);
    faces.push(await who());
  }
  check('every letter typed is somebody else in the seat', faces.every((face, i) => face !== (faces[i - 1] ?? 'nobody')), faces.join(' '));
  await page.locator('#st-handle').fill('');
  check('and with it all rubbed out, nobody again', (await until(who, (w) => w === 'nobody')) === 'nobody');
  const clipped = await page.locator('.st-at').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el.querySelector('span'));
    const at = range.getBoundingClientRect();
    return { left: Math.round(at.left - box.left), top: Math.round(at.top - box.top), bottom: Math.round(box.bottom - at.bottom), width: Math.round(at.width) };
  });
  check('the @ is whole, with room around it', clipped.width >= 12 && clipped.left >= 12 && clipped.top >= 4 && clipped.bottom >= 4, JSON.stringify(clipped));
  await page.locator('#st-handle').fill(me);
  check('the name is checked as it is typed', (await until(() => text(page.locator('#st-name-hint')), (t) => t === "It's yours.")) === "It's yours.");
  const typedWho = await who();
  await shots(page, 'start-name');
  await page.getByRole('button', { name: 'Continue' }).click();
  const seen = ['Pick your name'];
  let last = '';
  for (let i = 0; i < 7; i += 1) {
    const heading = await until(() => title(page).catch(() => ''), (t) => t !== '' && !seen.includes(t));
    if (heading.startsWith("You're in")) {
      last = heading;
      break;
    }
    await showing(page, heading);
    seen.push(heading);
    if (heading !== 'Make it you') {
      check(`${heading}: comes in from the right, with nothing to scroll to`, (await cameFrom(page)) === 'right' && (await tall(page)) <= 0, `${await cameFrom(page)}, ${await tall(page)}px`);
      const leads = await ways(page);
      check(`${heading}: one back key, and nothing on it leads out`, leads.back === 1 && leads.out.length === 0, JSON.stringify(leads));
    }
    if (heading === 'Verify your phone') {
      await shots(page, 'start-phone');
      await page.getByLabel('Mobile number').fill(`(201) 555-${String(Date.now() % 10000).padStart(4, '0')}`);
      const sent = logLength();
      await page.getByRole('button', { name: 'Text me a code' }).click();
      const code = await fromLog(sent, /\[texts\][^\n]*?\b(\d{6})\b/g);
      await page.locator('input[autocomplete="one-time-code"]').fill(code);
      await page.getByRole('button', { name: 'Verify number' }).click();
      check('the texted code verifies the number', (await until(async () => (await json(playerContext, '/api/v1/account')).phoneVerified, (v) => v === true)) === true);
      await page.locator('.st-step').getByRole('button', { name: 'Continue' }).click();
    } else if (heading === 'Pick your class') {
      check('the person in the seat is the one everybody sees', (await json(playerContext, '/api/v1/account')).card.look === typedWho, typedWho);
      await shots(page, 'start-class');
      // The tallest panel there is, on phones with little to see: the TV is still under the line of steps.
      for (const size of [{ width: 390, height: 664 }, { width: 375, height: 667 }]) {
        await page.setViewportSize(size);
        const over = () => page.evaluate(() => {
          const cell = document.querySelector('.lg-camera').getScreenCTM().a;
          return Math.round(document.querySelector('.lg-camera > svg').getBoundingClientRect().top - 9 * cell - document.querySelector('.st-along li').getBoundingClientRect().bottom);
        });
        check(`the TV is clear of the line of steps at ${size.width} by ${size.height}`, (await until(over, (px) => px >= 4)) >= 4, `${await over()}px`);
      }
      await page.setViewportSize(SIZES.phone);
      // One step back is the name, by the key and by the browser alike; from the name there is no way back.
      for (const [how, back] of [['the key', () => page.getByRole('button', { name: 'Back' }).click()], ["the browser's own", () => page.goBack()]]) {
        await back();
        check(`back by ${how} is one step, to the name`, (await showing(page, 'Pick your name')) && (await ways(page)).back === 0 && (await page.locator('#st-handle').inputValue()) === me, await title(page));
        await page.getByRole('button', { name: 'Continue' }).click();
        await showing(page, 'Pick your class');
      }
      const onward = page.locator('.st-step').getByRole('button', { name: 'Continue' });
      await onward.click();
      check('the class step asks for both answers before it moves on', (await until(() => text(page.locator('.st-step .ac-notice')).catch(() => ''), (t) => t !== '')).includes('Pick the year'));
      await page.locator('.st-year').first().click();
      await page.locator('.st-age-key').first().click();
      await onward.click();
      const details = await until(async () => (await json(playerContext, '/api/v1/account')).details, (d) => d?.graduationYear !== null);
      check('the class year and the age answer are saved', offer.years.includes(details.graduationYear) && details.age === 'adult', JSON.stringify(details));
    } else if (heading === 'Make it you') {
      await shots(page, 'start-look');
      // Someone to start from, then one thing of their own, then Save.
      const was = (await json(playerContext, '/api/v1/account')).card.look;
      await page.locator('.ch-option', { hasText: 'Person 7' }).click();
      await makerPart(page, 'hair', 'hair');
      await page.locator('.ch-option', { hasText: /^Two buns$/ }).click();
      await shots(page, 'start-look-hair');
      await page.getByRole('button', { name: 'Save' }).click();
      // The answer reads "made" and the look apart, so one asked for mid-save can say made and still show the old look.
      const saved = await until(() => json(playerContext, '/api/v1/account'), (a) => a.characterMade === true && a.card.look !== was);
      check('the character made in first run is saved', saved.characterMade === true && saved.card.look !== was, JSON.stringify(saved.card.look));
    } else if (heading === 'This room is yours.') {
      await shots(page, 'start-room');
      for (const piece of ['Desk', 'Fern', 'Whiteboard']) await page.getByRole('button', { name: piece }).click();
    } else {
      check('first run has no step this suite does not know', false, heading);
      break;
    }
  }
  check('the steps are the ones asked for, in order', seen.join(' > ') === ['Pick your name', 'Pick your class', 'Make it you', ...(phoneStep ? ['Verify your phone'] : []), 'This room is yours.'].join(' > '), seen.join(' > '));
  check('first run ends by naming the player', last === `You're in, @${me}.`, last);
  check('and shows what finishing paid, from the server', offer.reward > 0 ? (await text(page.locator('.st-paid'))).includes(offer.reward.toLocaleString('en-US')) : (await page.locator('.st-paid').count()) === 0, String(offer.reward));
  await shots(page, 'start-in');
  // Nothing has been shared, and nothing has to be: the way on works on the first tap.
  await page.getByRole('button', { name: 'Start playing' }).click();
  await page.waitForURL((url) => url.pathname !== '/start', { timeout: 15000 });
  check('Start playing works at once, with no link shared, and opens the feed', new URL(page.url()).origin === new URL(WEB).origin && new URL(page.url()).pathname === '/feed', page.url());
  const account = await json(playerContext, '/api/v1/account');
  check('finishing first run marks the account set up', account.onboarded === true, JSON.stringify(account).slice(0, 120));
  await go(page, `${WEB}/start`);
  await page.waitForURL((url) => url.pathname !== '/start', { timeout: 15000 });
  check('first run is seen once: opened again, it leads on to the feed', new URL(page.url()).pathname === '/feed', page.url());

  // ---- The website's front door, and the emailed link --------------------------------------------------
  {
    const web = await browser.newContext({ viewport: SIZES.phone });
    const visitor = await web.newPage();
    visitor.setDefaultTimeout(10000);
    await go(visitor, `${WEB}/`);
    check("the arcade is still the website's front door", new URL(visitor.url()).pathname === '/' && (await visitor.locator('.st').count()) === 0, visitor.url());
    await go(visitor, `${WEB}/signin`);
    check('sign-in is the same flow, opened on the email', await showing(visitor, 'Your seat is open.'), await title(visitor));
    {
      // Opened from nowhere, there is nothing to go back to but the flow's own first screen.
      const cold = await web.newPage();
      cold.setDefaultTimeout(10000);
      await go(cold, `${WEB}/signin`);
      await cold.getByRole('button', { name: 'Back' }).click();
      check('and back from it, opened from nowhere, is the opening and never the homepage', (await opening(cold)) && new URL(cold.url()).pathname === '/signin', cold.url());
      await cold.close();
    }
    await visitor.getByLabel('University email').fill(email);
    const asked = logLength();
    await visitor.getByRole('button', { name: 'Email me a code' }).click();
    await showing(visitor, 'Check your email.');
    const token = await fromLog(asked, /\(token ([^)\s]+)\)/g);
    await visitor.goto(`${WEB}/signin/confirm?token=${encodeURIComponent(token)}`);
    await visitor.waitForURL((url) => !url.pathname.startsWith('/signin'), { timeout: 15000 });
    check('the emailed link signs a player in, past first run', !new URL(visitor.url()).pathname.startsWith('/start') && (await json(web, '/api/v1/account')).card?.handle === me, visitor.url());
    await visitor.goto(`${WEB}/signin/confirm?token=${encodeURIComponent(token)}`);
    check('a link that was used says so, with the way to a new code', (await showing(visitor, 'That link is spent.')) && (await visitor.getByRole('link', { name: 'Get a code' }).getAttribute('href')) === '/signin');
    await shots(visitor, 'signin-spent');
    await web.close();
  }

  // ---- You: your own page as everybody sees it, with your keys on it (docs/PROFILES.md §5) -------------------------
  await go(page, `${WEB}/shop`);
  check('the tab bar is Feed, Arcade and Room', (await page.locator('.ac-tabs a:not(.ac-back)').evaluateAll((tabs) => tabs.map((a) => a.getAttribute('href')).join(' '))) === '/feed /arcade /room');
  await page.locator('.ac-bar a.ac-me').click();
  await page.waitForURL((url) => url.pathname === '/you');
  await page.locator('.pc').waitFor();
  // The streak card asks for its own numbers and draws nothing until they are in.
  await page.locator('.sk-card').waitFor();
  const rooms = ['/shop', '/locker', '/friends', '/scores', '/daily', '/rps', '/drops', '/hunt', '/achievements', '/wrapped', '/invite', '/workshop', '/market', '/store', '/plus', '/guilds', '/events', '/ambassadors', '/schools', '/settings'];
  const linksOf = (within) => within.locator('a[href]').evaluateAll((links) => links.map((a) => new URL(a.href).pathname));
  const youLook = await page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const card = document.querySelector('.sk-card');
    const keys = [...document.querySelectorAll('.pc-key, .pc-corner .ac-more')];
    return {
      keys: keys.length,
      small: keys.filter((k) => box(k).width < 44 || box(k).height < 44).length,
      wall: document.querySelectorAll('main .ac-ways, main .rp-list').length,
      sentences: card ? [...card.querySelectorAll('p, summary, li')].filter((el) => !el.closest('.sk-stops') && !el.closest('[role=status]')).length : -1,
      ice: card ? box(card.querySelector('.sk-ice')).height : -1,
      flame: card ? box(card.querySelector('.sk-flame')).height : 0,
      blocks: card ? card.querySelectorAll('.sk-block').length : 0,
      goals: card ? [...card.querySelectorAll('.sk-stop')].filter((li) => !/^\d[\d,]*\/\d[\d,]*$/.test(li.querySelector('.sk-goal')?.textContent ?? '')).length : -1,
      tall: document.scrollingElement.scrollHeight,
    };
  });
  check('You is your profile with two keys and a gear on it, each a thumb wide and tall, and no wall of doors', youLook.keys === 3 && youLook.small === 0 && youLook.wall === 0, JSON.stringify(youLook));
  check('the streak card prints no sentence and no rules', youLook.sentences === 0, `${youLook.sentences}`);
  check('the freezes stand stacked beside the count, no taller than the flame', youLook.blocks >= 1 && youLook.ice > 0 && youLook.ice <= youLook.flame + 1, `${youLook.ice} against ${youLook.flame}`);
  check('each daily prints its score over its goal', youLook.goals === 0, `${youLook.goals}`);
  check('You is at most two phone screens long', youLook.tall <= 2 * SIZES.phone.height, `${youLook.tall}px`);
  await page.getByRole('button', { name: 'Your account' }).click();
  const gear = page.locator('.pc-corner');
  check('the gear holds Settings and Sign out, and no staff desk for a player', (await gear.getByRole('link', { name: 'Settings' }).isVisible()) && (await gear.getByRole('button', { name: 'Sign out' }).isVisible()) && (await gear.locator('a[href="/admin"]').count()) === 0);
  await shots(page, 'you-gear');
  await page.keyboard.press('Escape');
  // The achievement flash is a popover too, and no menu: it leaves by itself and has nothing to press.
  await go(page, `${WEB}/shop`);
  check('the shell has no menu to search through', (await page.locator('[popover]:not(.yay)').count()) === 0);
  // The streak's fire: with a long streak's count in it, the bar still shows its whole name from 360px, the fire stays in its key,
  // and the count never covers its face, which ends at row 22 of 32.
  // At 320px the name gives way, as the bar's own rule says, but the fire takes no more than a key's 40px.
  const longStreak = async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), current: 365, best: 365 } });
  };
  await page.route('**/api/v1/streak', longStreak);
  for (const width of [320, 360, 390, 430, 600, 860, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await go(page, `${WEB}/you`);
    await page.locator('.sk-top-fire[data-stage="6"]').waitFor();
    await page.locator('.sk-card .sk-fire[data-stage="6"]').waitFor();
    const bar = await page.evaluate(() => {
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const mark = document.querySelector('.ac-bar-mark');
      const [key, fire, n, bell, tix] = ['.sk-top', '.sk-top-fire', '.sk-top-n', '.ac-bell', '.ac-bar-tix'].map(box);
      return { cut: mark.scrollWidth - mark.clientWidth, over: fire.top < key.top - 1 || fire.bottom > key.bottom + 1, touch: n.right > bell.left || fire.left < tix.right, inside: n.right <= key.right + 3, wide: key.width, face: n.left < fire.right && n.top < fire.top + (fire.height * 22) / 32 };
    });
    check(`a 365 day streak fits the bar at ${width}px`, (width < 360 || bar.cut <= 1) && (width >= 560 || bar.wide <= 40) && !bar.over && !bar.touch && !bar.face && bar.inside, JSON.stringify(bar));
  }
  await page.unroute('**/api/v1/streak', longStreak);
  await page.setViewportSize(SIZES.phone);
  // The bar is one thin line and the page starts right under it (--ac-bar-h, platform/rooms.css).
  for (const [size, most] of [['phone', 52], ['desktop', 76]]) {
    await page.setViewportSize(SIZES[size]);
    for (const path of ['/you', '/feed', '/arcade', '/shop']) {
      await go(page, `${WEB}${path}`);
      const bar = await page.evaluate(() => {
        const keys = [...document.querySelectorAll('.ac-bar a, .ac-bar button')].map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0);
        const next = document.querySelector('.ac-bar').nextElementSibling.getBoundingClientRect().top + scrollY;
        return { next, off: keys.filter((b) => b.left < 0 || b.right > innerWidth || b.bottom + scrollY > next).length };
      });
      check(`${path} starts within ${most}px of the top on a ${size}, with every key of the bar whole`, bar.next <= most && bar.off === 0, JSON.stringify(bar));
    }
  }
  // The arcade is a column up to 1099px and a grid from there: its first piece sits on that same line in
  // both, measured on what is seen, since the page's own box hides a padding or a margin counted twice.
  for (const [width, top] of [[375, 52], [859, 52], [860, 76], [1000, 76], [1099, 76], [1100, 76], [1440, 76]]) {
    await page.setViewportSize({ width, height: 900 });
    await go(page, `${WEB}/arcade`);
    const first = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.ar-page > *')].map((el) => el.getBoundingClientRect()).filter((b) => b.height > 0).map((b) => b.top + scrollY)));
    check(`the arcade's first piece is ${top}px down at ${width}px wide`, Math.abs(first - top) <= 1, `${first}px`);
  }
  await page.setViewportSize(SIZES.phone);
  await go(page, `${WEB}/you`);
  check('the You button is lit on You', (await page.locator('.ac-bar a.ac-me').getAttribute('aria-current')) === 'page');
  await shots(page, 'you');

  // ---- No room is a dead end: with nothing in it yet, each still has something to press ------------------
  // A new player, a day with no daily, no tournament, no bracket and nobody on a board.
  const bare = await playerContext.newPage();
  await bare.route('**/api/v1/daily', async (route) => {
    const res = await route.fetch();
    return res.ok() ? route.fulfill({ response: res, json: { ...(await res.json()), status: 'closed' } }) : route.fulfill({ response: res });
  });
  await bare.route('**/api/v1/rps', async (route) => {
    const res = await route.fetch();
    return res.ok() ? route.fulfill({ response: res, json: { ...(await res.json()), tournaments: [] } }) : route.fulfill({ response: res });
  });
  await bare.route(/\/api\/v1\/bracket(\?|$)/, (route) => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Not here.' } } }));
  await bare.route(/\/api\/v1\/scores\?/, async (route) => {
    const res = await route.fetch();
    return res.ok() ? route.fulfill({ response: res, json: { ...(await res.json()), rows: [], total: 0, nextCursor: null, you: null } }) : route.fulfill({ response: res });
  });
  const shut = [];
  for (const room of [...rooms, '/bracket']) {
    await go(bare, `${WEB}${room}`);
    const ways = () => bare.locator('main').first().evaluate((el) => [...el.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled)')].filter((x) => !x.closest('footer') && x.checkVisibility()).length);
    if ((await until(ways, (n) => n > 0, 4000)) === 0) shut.push(room);
  }
  check('no room is a dead end, whatever it has in it', shut.length === 0, shut.join(' '));
  await go(bare, `${WEB}/achievements`);
  await until(() => bare.locator('.av-go a').count(), (n) => n > 0, 4000);
  const earned = await bare.locator('.av-go a').evaluateAll((all) => all.map((a) => a.getAttribute('href')));
  check('each group of achievements leads to where it is earned', earned.length === (await bare.locator('.av-grid').count()) && ['/arcade', '/friends', '/invite', '/shop', '/events'].every((href) => earned.includes(href)), earned.join(' '));
  await go(bare, `${WEB}/daily`);
  check('a day with no daily leads to the arcade', (await bare.locator('.daily-stage a[href="/arcade"]').count()) === 1, await text(bare.locator('.daily-line')));
  await shots(bare, 'daily-none');
  await go(bare, `${WEB}/scores`);
  check('an empty board leads to its game', ((await bare.locator('.ac-empty a').first().getAttribute('href')) ?? '').endsWith('/canvas'));
  await go(bare, `${WEB}/rps`);
  await bare.locator('.rps-quick').waitFor();
  await shots(bare, 'rps-quick');
  const handsBefore = (await json(playerContext, '/api/v1/quick')).left;
  for (const move of ['Rock', 'Paper', 'Scissors']) await bare.locator('.rps-quick').getByRole('button', { name: move, exact: true }).click();
  await bare.locator('.rps-quick').getByRole('button', { name: 'Throw', exact: true }).click();
  await bare.locator('.rps-quick').getByRole('button', { name: 'Again', exact: true }).click();
  await bare.locator('.rps-quick').getByRole('button', { name: 'Rock', exact: true }).waitFor();
  check('with no tournament on, RPS is a match to play, one hand after another', (await json(playerContext, '/api/v1/quick')).left === handsBefore - 1);
  await bare.close();

  // ---- How streaks work: the rules are picture cards behind the streak card's "?" key ----------------------
  const how = page.locator('dialog.ht[open]');
  const askHow = page.getByRole('button', { name: 'How streaks work' });
  // The page notes "seen" when the sheet's close event arrives, a frame after the sheet is off the screen.
  // Whatever comes next (clearing the note, leaving the page) waits for it, or it lands on either side of it.
  const noted = (id) => until(() => page.evaluate((key) => window.localStorage.getItem(key), `ac.how.${id}.1`), (v) => v === '1');
  /** Turn through the open cards on the smallest phone we fit: what they say, and whatever of one is off its screen or broken. */
  const turnThrough = async (sheet, { stay = false } = {}) => {
    const cards = sheet.locator('.fd-card');
    const total = await cards.count();
    const lines = [];
    const cut = [];
    for (let i = 0; i < total; i += 1) {
      const card = cards.nth(i);
      await until(() => card.evaluate((el) => Math.round(el.getBoundingClientRect().left - el.parentElement.getBoundingClientRect().left)), (x) => x === 0);
      lines.push(await text(card.locator('.fd-line')), await text(card.locator('.fd-word')));
      if ((await card.locator('.fd-word').evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size; })) > 1) cut.push(`${i + 1} the word breaks`);
      for (const part of ['.fd-line', '.ht-sub', '.fd-key']) {
        const box = (await card.locator(part).count()) ? await card.locator(part).boundingBox() : null;
        if (box && (box.x < 0 || box.y < 0 || box.x + box.width > 320 || box.y + box.height > 568)) cut.push(`${i + 1} ${part}`);
      }
      if (!stay || i < total - 1) await card.locator('.fd-key').click();
    }
    return { total, said: lines.join(' '), cut };
  };
  /** A game's own first cards (docs/FRONTEND.md §9b-3): there by themselves the first time a player opens it, and never again. */
  const introduces = async (p, id) => {
    const { title, page: path } = HOW_TOS.find((h) => h.id === id);
    const sheet = p.locator('dialog.ht[open]');
    await p.setViewportSize({ width: 320, height: 568 });
    await go(p, `${WEB}${path}`);
    const opened = await sheet.waitFor({ timeout: 8000 }).then(() => sheet.getAttribute('aria-label'), () => 'nothing');
    check(`${title}: the first time the game is opened, it says what it is`, opened === title, opened);
    if (opened !== title) return;
    const { total, cut } = await turnThrough(sheet);
    check(`${title}: three cards, all of each on a small phone`, total === 3 && cut.length === 0, `${total} cards ${cut.join(', ')}`);
    await until(() => p.evaluate((key) => window.localStorage.getItem(key), `ac.how.${id}.1`), (v) => v === '1');
    await go(p, `${WEB}${path}`);
    await until(() => p.getByRole('button', { name: title }).isEnabled().catch(() => false), Boolean);
    check(`${title}: the next time it is the game, with the cards behind the "?"`, (await sheet.count()) === 0 && (await p.getByRole('button', { name: title }).count()) === 1);
    const hung = await cornerKey(p, title);
    check(`${title}: the "?" is on the game, clear of the bar and of its words, and nothing covers it`, hung.ok, JSON.stringify(hung));
  };
  check('with no streak yet, how streaks work waits behind its key', (await askHow.isEnabled()) && (await how.count()) === 0);
  await askHow.click();
  await how.waitFor();
  const howCards = await how.locator('.fd-card').count();
  check('it is five cards', howCards === 5, `${howCards}`);
  const onServer = await json(playerContext, '/api/v1/streak');
  const back = await text(how.locator('.fd-card').nth(howCards - 1).locator('.fd-line'));
  check("its numbers are the server's", back.includes(`${onServer.comebackAfterDays} days`) && back.includes(`${onServer.comebackTickets}`), back);
  const spots = await how.locator('.fd-card').evaluateAll((cards) => cards.map((el) => [el.offsetLeft, el.offsetTop]));
  check('they are read left to right, one beside the other', spots.every(([x, y], i) => y === spots[0][1] && (i === 0 || x > spots[i - 1][0])), JSON.stringify(spots));
  const cardAt = () => how.locator('.ht-row').evaluate((el) => Math.round(el.scrollLeft / el.clientWidth));
  await page.keyboard.press('ArrowRight');
  check('the arrow keys turn them too', (await until(cardAt, (n) => n === 1)) === 1);
  await how.locator('.fd-card').nth(1).getByRole('button', { name: 'Back' }).click();
  check('and Back goes back one', (await until(cardAt, (n) => n === 0)) === 0);
  for (let i = 0; i < howCards; i += 1) {
    await how.locator('.fd-card').nth(i).locator('.fd-key').click();
    if (i < howCards - 1) await until(cardAt, (n) => n === i + 1);
  }
  check('its keys turn the cards and the last one closes it, back on the key', (await until(() => how.count(), (n) => n === 0)) === 0 && (await askHow.evaluate((el) => el === document.activeElement)));
  check('and it is noted as seen', (await noted('streak')) === '1');
  // The first time there is a streak to keep it opens by itself, once. The server's own answer, three days in.
  await page.evaluate(() => window.localStorage.removeItem('ac.how.streak.1'));
  await page.route('**/api/v1/streak', async (route) => {
    const res = await route.fetch();
    return route.fulfill({ response: res, json: { ...(await res.json()), current: 3, best: 3, freezes: 1 } });
  });
  // In the shop the player is there to buy: the freeze's "?" is a key, and nothing opens over its tray.
  await go(page, `${WEB}/shop#freezes`);
  const freezeTray = page.locator('dialog.sp-tray[open]');
  await freezeTray.getByRole('button', { name: 'How streaks work' }).waitFor();
  await sleep(500);
  check('the streak freeze in the shop has the how-to behind its key, and it never opens there by itself', (await how.count()) === 0);
  await freezeTray.getByRole('button', { name: 'How streaks work' }).click();
  await how.waitFor();
  await how.getByRole('button', { name: 'Close' }).click();
  check('closing it there leaves the freeze where it was', (await until(() => how.count(), (n) => n === 0)) === 0 && (await freezeTray.count()) === 1);
  await freezeTray.getByRole('button', { name: 'How streaks work' }).click();
  await how.waitFor();
  await page.keyboard.press('Escape');
  await until(() => how.count(), (n) => n === 0);
  // The tray takes a moment to go, so it is given one.
  await sleep(400);
  check('and so does Escape', (await how.count()) === 0 && (await freezeTray.count()) === 1);
  await noted('streak');
  await page.evaluate(() => window.localStorage.removeItem('ac.how.streak.1'));
  await go(page, `${WEB}/you`);
  await how.waitFor({ timeout: 8000 });
  await page.keyboard.press('Escape');
  check('it opens by itself the first time there is a streak, and Escape closes it', (await until(() => how.count(), (n) => n === 0)) === 0);
  await noted('streak');
  await go(page, `${WEB}/you`);
  await page.locator('.sk-n').filter({ hasText: '3' }).waitFor();
  await sleep(500);
  check('and never by itself again', (await how.count()) === 0);
  await page.unroute('**/api/v1/streak');

  // ---- One bar everywhere: leaving the arcade keeps the same bar, so it never flashes ----------------------
  await go(page, `${WEB}/`);
  await page.evaluate(() => {
    document.querySelector('.ac-tabs').dataset.kept = 'yes';
  });
  await page.locator('.ac-tabs a[href="/feed"]').click();
  await page.waitForURL((url) => url.pathname === '/feed');
  check('Arcade to Feed keeps the same bar (no flash)', (await page.locator('.ac-tabs').getAttribute('data-kept')) === 'yes');

  // ---- The way back: one round key on every screen that is not a tab or You (docs/FRONTEND.md) ----------
  {
    const back = (tab) => tab.locator('.ac-tabs a.ac-back');
    const press = async (tab, to) => {
      await back(tab).click();
      return tab.waitForURL((url) => url.pathname === to, { timeout: 8000 }).then(() => true, () => false);
    };
    // Opened cold (a link from a message, a bookmark), there is no screen behind this one: the key goes up.
    const cold = await playerContext.newPage();
    await go(cold, `${WEB}/shop`);
    check('a screen with a door in your room, opened cold, shows a back key to the room', (await back(cold).getAttribute('href')) === '/room' && (await back(cold).isVisible()));
    // Bottom left, in the tab bar, on every phone: its own 44px, over no tab, with every tab still a thumb wide.
    for (const width of [320, 375, 430, 768]) {
      await cold.setViewportSize({ width, height: 800 });
      const at = await cold.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const key = box(document.querySelector('.ac-tabs a.ac-back'));
        const tabs = [...document.querySelectorAll('.ac-tabs a:not(.ac-back)')].map(box);
        return { left: key.left, below: innerHeight - key.bottom, size: Math.min(key.width, key.height), clear: key.right < tabs[0].left, narrow: Math.min(...tabs.map((t) => t.width)), name: box(document.querySelector('.ac-bar a.ac-bar-mark')).width };
      });
      check(`the back key sits bottom left at ${width}px, beside the tabs, and the name keeps its place`, at.left === 12 && at.below >= 4 && at.below < 24 && at.size >= 44 && at.clear && at.narrow >= 72 && at.name > 40, JSON.stringify(at));
    }
    await cold.setViewportSize(SIZES.phone);
    check('and pressing it lands in the room', await press(cold, '/room'), cold.url());
    await go(cold, `${WEB}/store`);
    check("another counter of the shop goes back to the shop's shelves", await press(cold, '/shop'), cold.url());
    await go(cold, `${WEB}/settings`);
    check('what has no door in the room goes back to You', await press(cold, '/you'), cold.url());
    check('You itself, a top screen, shows no back key', (await back(cold).count()) === 0);
    await cold.close();
    // A tab that has already been somewhere is not cold, so the game gets a tab of its own.
    const game = await playerContext.newPage();
    await go(game, `${WEB}/daily`);
    check('a game opened cold goes back to the arcade', (await back(game).getAttribute('href')) === '/arcade' && (await press(game, '/arcade')), game.url());
    check('the arcade, a tab, shows no back key', (await back(game).count()) === 0);
    await game.close();
    // Two screens down and opened cold, the key climbs both: the second press never reopens the first page.
    const deep = await playerContext.newPage();
    await go(deep, `${WEB}/guilds/no-such-guild`);
    check('one crew opened cold goes back to the crews', await press(deep, '/guilds'), deep.url());
    check('and the next press goes on to the room, not back to that crew', await press(deep, '/room'), deep.url());
    await deep.close();
    // The content policy is one page for every game: Quad's address lands on Afterclass, and the key leads to the Terms.
    const rules = await playerContext.newPage();
    await go(rules, `${GAME}/policy`);
    check("the content policy opened at Quad's address is Afterclass's page", rules.url() === `${WEB}/policy` && (await rules.locator('.ac-marquee h1').innerText()).toLowerCase() === 'content policy', rules.url());
    check('and its back key goes up to the Terms', await press(rules, '/terms'), rules.url());
    await rules.locator('main a[href="/policy"]').click();
    await rules.waitForURL((url) => url.pathname === '/policy');
    check('the Terms link to it, and the key steps back to them', await press(rules, '/terms'), rules.url());
    await rules.close();
    // Reached from inside, the key steps back to the screen the player came from, not up.
    const walk = await playerContext.newPage();
    await go(walk, `${WEB}/you`);
    await walk.getByRole('button', { name: 'Your account' }).click();
    await walk.locator('main a[href="/settings"]').first().click();
    await walk.waitForURL((url) => url.pathname === '/settings');
    await walk.locator('.ac-foot a[href="/terms"], main a[href="/terms"]').first().click();
    await walk.waitForURL((url) => url.pathname === '/terms');
    const depth = () => walk.evaluate(() => window.navigation?.currentEntry?.index ?? -1);
    const before = await depth();
    check('from a page two steps in, the key steps back one screen', await press(walk, '/settings'), walk.url());
    check('by going back in history, not by opening a new page', before < 0 || (await depth()) === before - 1, `entry ${before} then ${await depth()}`);
    check('and again, to where the player started', await press(walk, '/you'), walk.url());
    await walk.setViewportSize(SIZES.desktop);
    await go(walk, `${WEB}/shop`);
    check('at a desk the bar keeps its name and rooms instead of the key', !(await back(walk).isVisible()) && (await walk.locator('.ac-bar a.ac-bar-mark').isVisible()) && (await walk.locator('.ac-nav').isVisible()));
    await walk.close();
  }

  // ---- The arcade moves: by itself on a phone, under the pointer with a mouse, never for less motion ------
  // The page's clock is stepped by hand, so half a minute of turns takes about one. A piece counts as moved
  // when a part of its drawing is animating while it has its turn, not only the cover it is on.
  const moved = async (options) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 3600 }, ...options });
    const arcade = await context.newPage();
    await arcade.clock.install();
    await arcade.goto(`${WEB}/`);
    await arcade.locator('.ac-shelf .ac-game').first().waitFor();
    await arcade.waitForLoadState('networkidle');
    const names = await arcade.evaluate(() => ({
      hero: document.querySelector('.ac-hero[data-art="stage"] h2')?.textContent,
      covers: [...document.querySelectorAll('.ac-shelf .ac-game h3')].map((h) => h.textContent),
    }));
    const seen = new Set();
    // One round: two seconds for each piece (beatMs), and two turns over for the start.
    for (let i = 0; i < (names.covers.length + 3) * 4; i += 1) {
      await arcade.clock.runFor(500);
      const now = await arcade.evaluate(() =>
        [...document.querySelectorAll('[data-play]')]
          .filter((el) => el.getAnimations({ subtree: true }).some((a) => !a.effect.target.classList.contains('ac-cover')))
          .map((el) => el.querySelector('h2, h3').textContent),
      );
      now.forEach((n) => seen.add(n));
    }
    await context.close();
    return { ...names, seen };
  };
  const turns = async (top) => {
    const [touch, mouse, still] = await Promise.all([
      moved({ isMobile: true, hasTouch: true }),
      moved({}),
      moved({ isMobile: true, hasTouch: true, reducedMotion: 'reduce' }),
    ]);
    const wanted = [touch.hero, ...touch.covers].filter(Boolean);
    const missing = wanted.filter((n) => !touch.seen.has(n));
    check(`with ${top} on top, on a phone every cover and a drawn stage move by themselves, in turn`, wanted.length > 4 && missing.length === 0, missing.length > 0 ? `never moved: ${missing.join(', ')}` : '');
    check(`with ${top} on top, with a mouse only a drawn stage moves by itself`, [...mouse.seen].join() === (mouse.hero ?? ''), [...mouse.seen].join(', '));
    check(`with ${top} on top, nothing in the arcade moves for a player who asked for less motion`, still.seen.size === 0, [...still.seen].join(', '));
    return touch.hero;
  };
  // Quad's stage is its mural, which paints itself; any other game's is a drawn scene that takes its turn.
  check("Quad's stage is its mural, not a drawn scene", (await turns('Quad')) === undefined);
  const swapped = await withGames({ quad: { enabled: false }, bracket: { enabled: true } }, async () => {
    const scene = await turns('the bracket');
    check('without Quad the next week that is open is on top, on its drawn stage', scene === 'THE BRACKET', String(scene));
  });
  check('the arcade was seen with another game on top', swapped || !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to the file the API and the web app read, a copy of scripts/e2e-games.json');
  // A tablet lifted off its trackpad with the page open: from then on its covers take turns too. The stage is
  // scrolled away, so until then nothing on screen has a turn to take.
  {
    const context = await browser.newContext({ viewport: { width: 768, height: 700 } });
    const tablet = await context.newPage();
    await tablet.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      const noHover = Object.assign(new EventTarget(), { matches: false });
      window.matchMedia = (query) => (query === '(hover: none)' ? noHover : real(query));
      window.liftOff = () => {
        noHover.matches = true;
        noHover.dispatchEvent(new Event('change'));
      };
    });
    await tablet.clock.install();
    await tablet.goto(`${WEB}/`);
    await tablet.locator('.ac-shelf .ac-game').last().scrollIntoViewIfNeeded();
    await tablet.waitForLoadState('networkidle');
    const played = async () => {
      for (let i = 0; i < 16; i += 1) {
        await tablet.clock.runFor(500);
        if ((await tablet.locator('.ac-shelf [data-play]').count()) > 0) return true;
      }
      return false;
    };
    const before = await played();
    await tablet.evaluate(() => window.liftOff());
    const after = await played();
    check('covers start taking turns when a tablet comes off its trackpad', !before && after, `with it ${before}, without it ${after}`);
    await context.close();
  }

  // ---- The "what next" note: the player's own character, asking for today's pixel -----------------------
  {
    const context = await browser.newContext({ storageState: await playerContext.storageState(), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const phone = await context.newPage();
    let asked = 0;
    // From the second time on, the server's answer waits until the check lets it go.
    let answer = () => {};
    const held = new Promise((resolve) => (answer = resolve));
    await phone.route('**/api/v1/next', async (route) => {
      asked += 1;
      if (asked > 1) await held;
      await route.continue();
    });
    await go(phone, `${WEB}/arcade`);
    const note = phone.locator('.ac-whatnext');
    await note.waitFor({ timeout: 8000 }).catch(() => {});
    check('Quad leads the arcade before launch', (await text(phone.locator('.ac-hero h2 .ac-sr'))) === 'QUAD' && (await text(phone.locator('.ac-hero-card'))).includes('Early access'), await text(phone.locator('.ac-hero-card')));
    check('a player with no pixel today is asked for one', (await text(note)).includes('No pixel today?'), await text(note));
    const drawing = (at) => phone.locator(at).first().evaluate((svg) => svg.innerHTML);
    check('by their own character, the one in the bar', (await drawing('.ac-whatnext-glad')) === (await drawing('.ac-bar .ac-me svg')));
    await shots(phone, 'arcade-note');
    // Away and back, with the server slow to answer: the note is still there, and the games do not move.
    await phone.locator('.ac-tabs a[href="/feed"]').click();
    await phone.waitForURL((url) => url.pathname === '/feed');
    await phone.locator('.ac-tabs a[href="/arcade"]:not(.ac-back)').click();
    await phone.waitForURL((url) => url.pathname === '/arcade');
    await phone.locator('.ac-hero').waitFor();
    const back = await until(() => note.count(), (n) => n > 0);
    check('coming back, the note stands before the server has answered', back === 1 && (await note.getAttribute('data-arriving')) === null, `${back} notes, asked ${asked} times`);
    const at = async () => (await phone.locator('.ac-hero').boundingBox())?.y;
    const before = await at();
    answer();
    await phone.waitForLoadState('networkidle');
    check('and its answer moves nothing', asked === 2 && (await at()) === before, `asked ${asked} times, the stage at ${before} then ${await at()}`);
    // Its key goes to Quad, and the decision it came from is closed as followed.
    const followed = () => sql("SELECT count(*)::int AS n FROM decisions d JOIN \"User\" u ON u.id = d.user_id WHERE u.\"handleKey\" = lower($1) AND d.action = 'play_quad' AND d.outcome = 'acted'", [me]).then((r) => r[0].n);
    const none = await followed();
    await phone.locator('.ac-whatnext-go').click();
    const onQuad = await phone.waitForURL((url) => url.origin === GAME, { timeout: 8000 }).then(() => true, () => false);
    check('its key opens Quad', onQuad, phone.url());
    check('and the server counts it as followed, once', (await until(followed, (n) => n > none)) === none + 1, `${none} then ${await followed()}`);
    await context.close();
  }

  // ---- One account across games: the Quad host already knows them --------------------------------------
  await go(page, `${GAME}/canvas`);
  const there = await page.evaluate(async () => (await fetch('/api/v1/account')).json());
  check('arriving on the Quad host signed in, as the same player', there.handle === me || there.card?.handle === me, JSON.stringify(there).slice(0, 120));
  await shots(page, 'quad-signed-in');
  // A game on its own host still carries Afterclass: the way back to the arcade, your tickets and you.
  const hud = page.locator('.quad-game-hud');
  check('Quad shows your tickets, linked to the shop', (await hud.locator('a.quad-tix').getAttribute('href')) === '/shop' && (await text(hud.locator('a.quad-tix'))) === Number(there.tickets).toLocaleString('en-US'), await text(hud.locator('a.quad-tix')));
  check('Quad shows your avatar, linked to You', (await hud.locator('a.quad-me').getAttribute('href')) === '/you' && (await hud.locator('a.quad-me svg, a.quad-me img').count()) > 0);
  // A new player's practice round opens over the game; it is put away first, as a player would.
  const practice = page.locator('dialog[open] .quad-tutorial__skip');
  if (await practice.count()) await practice.click();
  await page.locator('a.quad-back:visible').click(); // bottom left on a phone, in the bar at a desk
  const onArcade = await page.waitForURL((url) => url.origin === WEB && url.pathname === '/arcade', { timeout: 8000 }).then(() => true, () => false);
  check('the back key in Quad lands on the arcade', onArcade, page.url());

  // ---- Their profile: a name, never an email or a phone --------------------------------------------------
  await go(page, `${WEB}/u/${me}`);
  const profile = await page.locator('main').innerText();
  check('the profile shows the player', profile.includes(`@${me}`) || profile.includes(me));
  check('the profile shows no email and no phone', !profile.includes('@rutgers.edu') && !/555|\(201\)|\d{3}[\s.-]\d{4}/.test(profile));
  await shots(page, 'profile');

  // ---- The look of the page: anyone tries one, a subscriber keeps it, the server decides -----------------
  const crest = page.locator('.pc');
  const paint = () => page.evaluate(() => getComputedStyle(document.querySelector('.pc')).getPropertyValue('--pc').trim());
  const edit = () => page.getByRole('button', { name: 'Edit profile' }).click();
  const plain = await paint();
  // A player's own color comes from their handle, so the pick is always one the page does not already have.
  const [tint, tintHex] = plain === '#ff7a1a' ? ['Cobalt', '#2743ff'] : ['Ember', '#ff7a1a'];
  await edit();
  const tray = page.locator('.pc-edit');
  // A name and a line about yourself are everybody's to change, where they are read.
  await tray.getByLabel('Name').fill(`Suite ${run}`);
  check('a name is on the card as it is typed', (await text(page.locator('.pc h1'))) === `Suite ${run}`, await text(page.locator('.pc h1')));
  await tray.getByRole('button', { name: 'Cancel' }).click();
  check('and Cancel puts the old one back', (await text(page.locator('.pc h1'))) !== `Suite ${run}` && (await tray.count()) === 0);
  await edit();
  await tray.getByLabel('About you').fill('Here for the squirrels.');
  await tray.getByRole('button', { name: 'Save' }).click();
  await tray.waitFor({ state: 'detached' });
  await go(page, `${WEB}/u/${me}`);
  check('a line about yourself is kept without Afterclass+', (await text(page.locator('.pc-bio'))) === 'Here for the squirrels.');
  await edit();
  await page.getByRole('radio', { name: tint }).click();
  await page.getByRole('radio', { name: 'Marquee' }).click();
  await page.setViewportSize(SIZES.phone);
  const over = await page.locator('.pc').evaluate((card) => {
    const edge = card.getBoundingClientRect().right;
    return [...card.querySelectorAll('button, input, textarea, a, .pc-edit')].filter((el) => el.getBoundingClientRect().right > edge - 8).map((el) => el.textContent.trim() || el.tagName);
  });
  check('on a phone everything on the card being edited is inside it', over.length === 0, over.join(', '));
  check('a pick paints the page at once', (await crest.getAttribute('data-card')) === 'marquee' && (await paint()) === tintHex && plain !== tintHex, `${plain} then ${await paint()}`);
  check('without Afterclass+ a look leads there to be kept', (await tray.locator('a[href="/plus"]').count()) === 1);
  const small = await page.locator('.pc-edit button, .pf-swatch, .pf-cut').evaluateAll((keys) => keys.filter((k) => k.getBoundingClientRect().width < 44 || k.getBoundingClientRect().height < 44).length);
  check('every color and cut is a thumb wide and tall', small === 0, `${small} too small`);
  await page.keyboard.press('ArrowLeft');
  check('the arrow keys move the pick', (await crest.getAttribute('data-card')) === 'photo');
  await shots(page, 'profile-edit');
  const refused = await page.evaluate(async () => (await fetch('/api/v1/account', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"look":{"color":"ember"}}' })).status);
  check('the server refuses a look without Afterclass+', refused === 403, String(refused));
  await sql("INSERT INTO plus_subscriptions(id, user_id, customer_id, status, current_period_start, current_period_end) SELECT $1, id, $2, 'active', now() - interval '1 day', now() + interval '20 days' FROM \"User\" WHERE \"publicHandle\" = $3", [`sub_look_${run}`, `cus_look_${run}`, me]);
  for (const cut of ['Ticket stub', 'Photo corners', 'Marquee']) {
    await go(page, `${WEB}/u/${me}`);
    await edit();
    await page.getByRole('radio', { name: tint }).click();
    await page.getByRole('radio', { name: cut }).click();
    // A slow save: the choices rest until it lands, so no pick is made and lost.
    await page.route('**/api/v1/account', async (route) => { await sleep(300); await route.continue(); }, { times: 1 });
    await page.getByRole('button', { name: 'Save' }).click();
    if (cut === 'Ticket stub') check('the choices rest while a save is on its way', await page.getByRole('radio', { name: 'Grape' }).isDisabled());
    await tray.waitFor({ state: 'detached' });
    await go(page, `${WEB}/u/${me}`);
    const kept = { Marquee: 'marquee', 'Ticket stub': 'ticket', 'Photo corners': 'photo' }[cut];
    check(`a subscriber's ${cut.toLowerCase()} is still there after a reload`, (await crest.getAttribute('data-card')) === kept && (await paint()) === tintHex);
    const face = await page.evaluate(() => { const b = document.querySelector('.pc-face .ac-avatar').getBoundingClientRect(); const top = document.elementFromPoint(b.left + b.width / 2, b.top + 8); return Boolean(top?.closest('.ac-avatar')); });
    check(`the ${cut.toLowerCase()} leaves the face in front`, face);
    await shots(page, `profile-${kept}`);
  }
  await sql('DELETE FROM plus_subscriptions WHERE id = $1', [`sub_look_${run}`]);
  await go(page, `${WEB}/u/${me}`);
  check('the look comes off when the subscription ends', (await crest.getAttribute('data-card')) === null && (await paint()) === plain);

  // ---- The staff account ----------------------------------------------------------------------------------
  const boss = `st${run}`;
  const bossId = await signInQuietly(staffContext, boss);
  await sql(`UPDATE "Membership" SET role = 'admin' WHERE "tenantId" = $1 AND "userId" = $2`, [TENANT, bossId]);

  // ---- Shop and locker: tickets only ----------------------------------------------------------------------
  const before = (await json(playerContext, '/api/v1/wallet')).balance;
  check('first run paid tickets', before > 0, String(before));
  await go(page, `${WEB}/shop`);
  const shelf = (await json(playerContext, '/api/v1/shop')).items;
  // The icons are put away: a player's face is their character, and nothing sells one.
  check('no icon is for sale', shelf.length > 0 && !shelf.some((i) => i.kind === 'avatar'));
  // The shop is a screen, not a page: it fills what is left between the bar and the tabs, and only its aisles scroll.
  await page.locator('.sp-slot').first().waitFor();
  const store = await page.evaluate(() => {
    const box = (q) => document.querySelector(q).getBoundingClientRect();
    return { still: document.scrollingElement.scrollHeight - innerHeight, gap: box('.ac-tabs').top - box('.sp-floor').bottom, foot: document.querySelectorAll('.ac-foot').length, named: document.querySelector('main h1').textContent };
  });
  check('the shop is one screen, down to the tabs', store.still <= 0 && Math.abs(store.gap) <= 1 && store.foot === 0 && store.named === 'Shop', JSON.stringify(store));
  // Every aisle: reached by its key, alone in view, everything in it whole and named, and no price in money anywhere.
  const aisles = page.locator('.sp-aisles [role=tab]');
  const found = [];
  for (let i = 0; i < (await aisles.count()); i += 1) {
    await aisles.nth(i).click();
    const id = await aisles.nth(i).getAttribute('aria-controls');
    const lands = await until(() => page.evaluate((key) => { const b = document.getElementById(key).getBoundingClientRect(); return Math.abs(b.left) < 1 && !document.getElementById(key).inert; }, id), Boolean);
    const aisle = await page.evaluate((key) => {
      const el = document.getElementById(key);
      const things = [...el.querySelectorAll('button[data-item]')];
      const wide = things.filter((b) => [...b.children].some((c) => { const r = c.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1; }));
      return { ids: things.map((b) => b.dataset.item), nameless: things.filter((b) => !b.getAttribute('aria-label')).length, wide: wide.map((b) => b.dataset.item), money: /\$\s?\d|USD|checkout|credit card|buy tickets/i.test(el.innerText) };
    }, id);
    if (!lands || aisle.nameless || aisle.wide.length || aisle.money) check(`the aisle ${id} is whole`, false, JSON.stringify({ lands, ...aisle }));
    if (id === 'sp-yours') check('the last aisle has what is already owned', String([...aisle.ids].sort()) === String(shelf.filter((i) => i.owned).map((i) => i.id).sort()), aisle.ids.join(' '));
    else if (id !== 'sp-window') found.push(...aisle.ids);
  }
  check('every thing on sale stands in one aisle, whole and named, with no price in money', found.length === shelf.length && new Set(found).size === shelf.length, `${found.length} of ${shelf.length}`);
  // A key walks to the next aisle, and its light does not fall back to the aisle it is leaving on the way.
  await aisles.nth(2).click();
  await until(() => page.evaluate(() => Math.abs(document.querySelector('.sp-aisle:nth-child(3)').getBoundingClientRect().left) < 1), Boolean);
  await page.evaluate(() => {
    window.lit = [];
    new MutationObserver((all) => all.forEach((m) => m.target.getAttribute('aria-selected') === 'true' && window.lit.push(m.target.id))).observe(document.querySelector('.sp-aisles'), { attributes: true, attributeFilter: ['aria-selected'], subtree: true });
  });
  await aisles.nth(3).click();
  await until(() => page.evaluate(() => Math.abs(document.querySelector('.sp-aisle:nth-child(4)').getBoundingClientRect().left) < 1), Boolean);
  check('a key lights once on the way to its aisle', (await page.evaluate(() => window.lit.length)) === 1, await page.evaluate(() => window.lit.join(' ')));
  // A swipe does what a key does: the key of the aisle that comes to rest is the lit one, and it ticks.
  await listen(page);
  await sleep(300); // the walk before it has ended
  await page.locator('.sp-floor').evaluate((el) => el.scrollTo({ left: el.clientWidth, behavior: 'instant' }));
  check('a swipe lights the key of the aisle it lands on', (await until(() => page.locator('.sp-aisles [aria-selected=true]').getAttribute('aria-controls'), (v) => v === 'sp-room')) === 'sp-room');
  const aisleTick = await felt(page);
  check('and ticks once', aisleTick === '8', aisleTick);
  await shots(page, 'shop');
  const dialog = page.locator('.sp-tray[open]');
  /** Walk to the aisle a thing stands in and tap it. */
  const reach = async (id) => {
    const at = await page.locator(`.sp-aisle:not(#sp-window) [data-item="${id}"]`).evaluate((el) => el.closest('.sp-aisle').id);
    await page.locator(`[aria-controls="${at}"]`).click();
    await until(() => page.evaluate((key) => Math.abs(document.getElementById(key).getBoundingClientRect().left) < 1, at), Boolean);
    await page.locator(`#${at} [data-item="${id}"]`).click();
    await dialog.waitFor();
  };
  const cheap = shelf.filter((i) => i.price && i.price > 0 && i.price <= before && i.kind === 'frame').sort((a, b) => a.price - b.price)[0];
  // More than they have: how far off it is and how to earn it, and never a way to buy tickets.
  const dear = shelf.filter((i) => i.price && i.price > before && i.left !== 0).sort((a, b) => a.price - b.price)[0];
  await reach(dear.id);
  await dialog.getByRole('button', { name: 'Buy' }).click();
  const short = await dialog.innerText();
  check('a thing they cannot afford says how many tickets are missing, and that tickets are not sold on their own', short.includes(`You need ${(dear.price - before).toLocaleString('en-US')} more`) && short.includes('Tickets are not sold on their own') && !/\$\s?\d|USD/.test(short), short);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  // Pulled down by its handle, the tray goes away; let go early, it comes back up.
  await reach(cheap.id);
  await sleep(300);
  const top = await dialog.locator('.sp-grip').boundingBox();
  const pull = async (by) => {
    await page.mouse.move(top.x + 60, top.y + 60);
    await page.mouse.down();
    await page.mouse.move(top.x + 60, top.y + 60 + by, { steps: 4 });
    await page.mouse.up();
  };
  await pull(40);
  await sleep(300);
  check('a tray let go early stays', Math.abs((await dialog.locator('.sp-grip').boundingBox()).y - top.y) < 1);
  await pull(160);
  check('a tray pulled down goes away', await dialog.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false));
  await reach(cheap.id);
  await shots(page, 'shop-item');
  await dialog.getByRole('button', { name: 'Buy' }).dblclick();
  check('a double tap on Buy spends nothing', (await dialog.getByRole('button', { name: 'Buy' }).isVisible()) && (await json(playerContext, '/api/v1/wallet')).balance === before);
  await dialog.getByRole('button', { name: 'Buy' }).click();
  await dialog.getByRole('button', { name: `Spend ${cheap.price}` }).click();
  await dialog.getByRole('button', { name: 'Wear it' }).waitFor();
  const spent = await until(async () => (await json(playerContext, '/api/v1/wallet/history')).data.find((l) => l.kind === 'shop.purchase'), Boolean);
  check(`buying ${cheap.name} spends ${cheap.price} tickets`, spent?.amount === -cheap.price, JSON.stringify(spent));
  await shots(page, 'shop-bought');
  await go(page, `${WEB}/locker`);
  const tile = page.locator('.wr-grid button', { hasText: cheap.name });
  await tile.click();
  const wearing = await until(async () => (await json(playerContext, '/api/v1/locker')).equipped?.frame ?? null, (v) => v !== null);
  check('the locker puts it on', wearing === cheap.id, JSON.stringify(wearing));
  check('and lists it under Wearing now', (await until(() => text(page.locator('.lk-worn')), (t) => t.includes(cheap.name))).includes(cheap.name));
  await shots(page, 'locker');

  // ---- The character maker: open it from You, change, undo, save, and be seen that way ------------------
  await go(page, `${WEB}/you`);
  await page.getByRole('link', { name: 'Style your character' }).click();
  await page.waitForURL((url) => url.pathname === '/character');
  await page.locator('.ch-maker').waitFor();
  const savedLook = async () => (await json(playerContext, '/api/v1/account')).card.look;
  const oldLook = await savedLook();
  const drawn = () => page.locator('.ch-hop').innerHTML();
  const asSaved = await drawn();
  check('the maker opens on hair, with nothing to undo and nothing to save', (await makerAt(page)) === 'hair, hair' && (await page.getByRole('button', { name: 'Undo' }).isDisabled()) && (await page.getByRole('button', { name: 'Done' }).count()) === 1);
  await page.locator('.ch-option', { hasText: /^Afro$/ }).click();
  check('a pick shows on the character at once', (await until(drawn, (d) => d !== asSaved)) !== asSaved);
  await page.getByRole('button', { name: 'Undo' }).click();
  check('Undo puts it back', (await until(drawn, (d) => d === asSaved)) === asSaved);
  // The mouth goes where its keys say, and stops at each end without losing the key it was moved with.
  await makerPart(page, 'face', 'mouth');
  check('opening another group leaves one row of parts', (await page.locator('.ch-parts').count()) === 1);
  const down = page.getByRole('button', { name: 'Mouth down' });
  const places = [asSaved];
  for (let i = 0; i < 2; i += 1) {
    await down.click();
    places.push(await until(drawn, (d) => d !== places.at(-1)));
  }
  check('the mouth moves down a step at a time', new Set(places).size === 3);
  await shots(page, 'character-mouth');
  check('and stops at the bottom, its key still there', (await down.getAttribute('aria-disabled')) === 'true' && (await down.evaluate((el) => el === document.activeElement)));
  await page.keyboard.press('Enter');
  check('where pressing it again changes nothing', (await drawn()) === places[2]);
  for (let i = 0; i < 2; i += 1) await page.getByRole('button', { name: 'Mouth up' }).click();
  check('and back up it is the face it was', (await until(drawn, (d) => d === asSaved)) === asSaved);
  await down.click();
  await makerPart(page, 'face', 'eyes');
  check('the eyes have keys of their own', (await page.locator('.ch-move button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')))).join() === 'Eyes closer,Eyes wider');
  await makerPart(page, 'hair', 'hat');
  check('and nothing else has any', (await page.locator('.ch-move').count()) === 0);
  await page.locator('.ch-option', { hasText: /^Hijab$/ }).click();
  await makerPart(page, 'hair', 'hair');
  check('hair under a hijab says where it went', (await text(page.locator('.ch-covered'))).includes('covers your hair'));
  await page.locator('.ch-covered').getByRole('button', { name: 'Headwear' }).click();
  check('one key from where it can be taken off', (await makerAt(page)) === 'hair, hat' && (await page.locator('.ch-parts [data-tab=hat]').evaluate((el) => el === document.activeElement)));
  await makerPart(page, 'face', 'eyes');
  await makerPart(page, 'hair');
  check('a group opens where it was left', (await makerAt(page)) === 'hair, hat');
  await makerPart(page, 'hair', 'hair');
  await shots(page, 'character-covered');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.ch-maker').waitFor();
  check('a change that was not saved is still there after a reload', (await page.locator('.ch-covered').count()) === 1 && (await savedLook()) === oldLook);
  await makerPart(page, 'extras', 'tile');
  await page.locator('.ch-option').nth(4).click();
  await shots(page, 'character-backdrop');
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await page.route('**/api/v1/account/character', async (route) => (await answered, route.continue()));
  await page.getByRole('button', { name: 'Save' }).click();
  check('nothing can be picked while it is being saved', (await until(() => page.locator('.ch-panel').evaluate((el) => el.inert), Boolean)) === true);
  answer();
  await page.waitForURL((url) => url.pathname !== '/character');
  await page.unroute('**/api/v1/account/character');
  const newLook = await savedLook();
  check('Save keeps it, on the server, with the mouth where it was put', newLook !== oldLook && newLook.length === oldLook.length + 1, `${oldLook} to ${newLook}`);
  await go(staff, `${WEB}/u/${me}`);
  check('and another player sees that face on the profile', (await staff.locator('.pc-face svg.ac-pixels').count()) > 0);
  const bad = await playerContext.request.put(`${WEB}/api/v1/account/character`, { data: { look: `${newLook}z` } });
  check('a character the art has no picture for is refused', bad.status() === 422 && (await savedLook()) === newLook, String(bad.status()));

  // Out during a slow save, in again, and something else picked before the first one is answered.
  await go(page, `${WEB}/you`);
  const style = page.getByRole('link', { name: 'Style your character' });
  await style.click();
  await page.locator('.ch-maker').waitFor();
  await makerPart(page, 'extras', 'tile');
  await page.locator('.ch-option').nth(2).click();
  let late;
  const slow = new Promise((resolve) => (late = resolve));
  await page.route('**/api/v1/account/character', async (route) => (await slow, route.continue()));
  const lateAnswer = page.waitForResponse('**/api/v1/account/character');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.locator('.ch-lead a').click();
  await page.waitForURL((url) => url.pathname === '/you');
  await style.click();
  await page.locator('.ch-maker').waitFor();
  await makerPart(page, 'extras', 'tile');
  const tileNow = () => page.locator('.ch-maker').evaluate((el) => el.style.getPropertyValue('--tile'));
  const firstTile = await tileNow();
  await page.locator('.ch-option').nth(6).click();
  const laterTile = await until(tileNow, (t) => t !== firstTile);
  late();
  await lateAnswer;
  await until(savedLook, (l) => l !== newLook);
  // The cheer is over well inside this, and with it anything the first save still had to do.
  await page.waitForTimeout(1500);
  check('a save answered late moves nobody', new URL(page.url()).pathname === '/character' && (await page.locator('.ch-maker').count()) === 1, page.url());
  await page.unroute('**/api/v1/account/character');
  await go(page, `${WEB}/character`);
  await page.locator('.ch-maker').waitFor();
  check('and what was changed since is still there', laterTile !== firstTile && (await until(tileNow, (t) => t === laterTile)) === laterTile);

  // ---- A character from a photo: read on the page, sent nowhere (docs/CHARACTER.md §4a) -------------------
  await go(page, `${WEB}/character`);
  await page.locator('.ch-maker').waitFor();
  await makerPart(page, 'start');
  const beforePhoto = await drawn();
  await page.getByRole('button', { name: 'Your photo' }).click();
  check('the photo is asked for with what happens to it', (await text(page.locator('.ch-selfie'))).includes('Your photo stays on this device.'));
  const sent = [];
  const watch = (request) => void (request.method() !== 'GET' || request.postDataBuffer() ? sent.push(`${request.method()} ${request.url()}`) : null);
  page.on('request', watch);
  const kept = () => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]).length);
  const keptBefore = await kept();
  const photo = page.locator('.ch-selfie input[type=file]').last();
  await photo.setInputFiles({ name: 'words.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  check('a file that is not a picture says so', (await text(page.locator('.ch-selfie .ac-notice'))).includes('will not open'));
  await photo.setInputFiles({ name: 'painted.png', mimeType: 'image/png', buffer: paintedPhoto() });
  const frame = page.locator('.ch-frame--fit');
  await frame.waitFor();
  await shots(page, 'character-photo');
  const inFrame = () => page.locator('.ch-frame--fit canvas').evaluate((c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.reduce((sum, v, i) => (sum * 31 + v * (i % 7)) % 1000003, 7));
  const allOut = await inFrame();
  await page.locator('.ch-zoom input').fill('2');
  check('the slider zooms the photo', (await until(inFrame, (p) => p !== allOut)) !== allOut);
  const zoomedIn = await inFrame();
  await frame.focus();
  await page.keyboard.press('ArrowRight');
  check('the arrow keys move it', (await until(inFrame, (p) => p !== zoomedIn)) !== zoomedIn);
  await page.locator('.ch-zoom input').fill('1');
  check('and all the way out it is where it started', (await until(inFrame, (p) => p === allOut)) === allOut);
  await page.getByRole('button', { name: 'Use this' }).click();
  await page.locator('.ch-offered').waitFor();
  check('six people to pick from', (await page.locator('.ch-offered button').count()) === 6);
  check('the photo is off the page', (await page.locator('.ch-selfie canvas').count()) === 0);
  check('the photo was sent nowhere and kept nowhere', sent.length === 0 && (await kept()) === keptBefore, sent.join(', '));
  await page.locator('.ch-offered button').first().click();
  check('the one picked is the character, open on hair', (await until(drawn, (d) => d !== beforePhoto)) !== beforePhoto && (await page.locator('.ch-selfie').count()) === 0 && (await makerAt(page)) === 'hair, hair');
  await page.getByRole('button', { name: 'Undo' }).click();
  check('and Undo takes it back', (await until(drawn, (d) => d === beforePhoto)) === beforePhoto);
  page.off('request', watch);
  await page.locator('.ch-lead a').click();
  check('the cross leaves the maker', await page.waitForURL((url) => url.pathname !== '/character', { timeout: 8000 }).then(() => true, () => false), page.url());

  // ---- Friends: a request, an accept, an invite to a game --------------------------------------------------
  await go(page, `${WEB}/friends`);
  await page.getByPlaceholder('Find a player by username').fill(boss);
  await page.getByRole('button', { name: `Add @${boss} as a friend` }).click();
  await page.getByRole('button', { name: `Cancel your request to @${boss}` }).first().waitFor();
  check('a friend request goes out', true);
  await shots(page, 'friends-requested');
  await go(staff, `${WEB}/friends`);
  await staff.getByRole('button', { name: `Accept @${me} as a friend` }).click();
  const first = staff.locator('.yay');
  await first.waitFor({ timeout: 6000 }).catch(() => {});
  check('a first friend flashes right there, with no reload and no other tab', (await first.count()) === 1 && /achievement unlocked/i.test(await first.innerText()), staff.url());
  check('the other side accepts it', (await until(async () => (await json(staffContext, '/api/v1/friends')).friends?.length ?? 0, (n) => n === 1)) === 1);
  await go(page, `${WEB}/friends`);
  const invite = page.getByRole('button', { name: `Invite @${boss} to QUAD` });
  await invite.click();
  await page.getByRole('button', { name: `Invited @${boss} to QUAD` }).waitFor();
  check('a friend is invited to a game', true);
  await shots(page, 'friends');
  // A long name in a crew, on a phone: the keys go under it, and it is read whole.
  const sized = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 812 });
  const cut = await page.locator('.ac-row--line:has(.ac-more) .ac-player-name').first().evaluate((name) => {
    const [label] = name.children;
    label.textContent = '@sixteenletters16';
    if (!name.querySelector('.ac-tag')) name.insertAdjacentHTML('beforeend', '<span class="ac-tag">CREWS</span>');
    return label.scrollWidth - label.clientWidth;
  });
  check('a friend’s name is whole on a phone beside a crew tag', cut <= 0, `${cut}px cut off`);
  await page.setViewportSize(sized);
  await page.reload();

  // ---- Guilds: start one, invite a friend, its Progress -------------------------------------------------
  await go(page, `${WEB}/guilds`);
  await page.getByRole('button', { name: 'Start a crew' }).first().click();
  const sheet = page.locator('dialog[open]');
  await sheet.getByLabel('Name').fill(`Night ${run}`);
  await sheet.getByLabel('Tag').fill(run.slice(-5).toUpperCase());
  await shots(page, 'guild-new');
  await sheet.getByRole('button', { name: 'Start the crew' }).click();
  await page.waitForURL(/\/guilds\/[^/]+$/);
  const guildUrl = page.url();
  check('a guild starts and opens its page', true, guildUrl);
  await page.locator('summary', { hasText: 'Invite a friend' }).click();
  await page.getByRole('button', { name: 'Invite' }).first().click();
  await page.locator('summary', { hasText: 'Invited, not answered' }).waitFor();
  check('a friend is invited to the guild', true);
  const progress = page.locator('section', { has: page.getByRole('heading', { name: 'Progress' }) });
  const progressText = await progress.innerText();
  check('Progress shows the level', /Level 1/.test(progressText), progressText.slice(0, 80));
  check('Progress shows the weekly challenge and the streak', progressText.includes('challenge') && /Streak/.test(progressText));
  await shots(page, 'guild');
  await page.locator('.ac-crest-actions .ac-more').click();
  await page.getByRole('button', { name: 'Edit crew' }).click();
  await page.getByRole('button', { name: 'Design the emblem' }).click();
  const locked = await page.locator('dialog[open] .ac-pick--locked .ac-pick-lock').allInnerTexts();
  check('locked emblem colors show the level that unlocks them', locked.length > 0 && locked.every((l) => /^L\d+$/.test(l.trim())), locked.join(' '));
  await page.locator('dialog[open] .ac-pick--locked').first().scrollIntoViewIfNeeded();
  await shots(page, 'guild-emblem');
  await page.keyboard.press('Escape');
  await go(staff, guildUrl);
  await staff.getByRole('button', { name: 'Accept invitation' }).click();
  const members = async () => { const d = await json(staffContext, `/api/v1/guilds/${guildUrl.split('/').pop()}`); return (d.guild ?? d).members; };
  check('the invited friend accepts and joins', (await until(members, (n) => n === 2)) === 2);

  // ---- The rules of the rooms are picture cards behind a "?" key (docs/FRONTEND.md §9b-2) ----------------
  await go(page, `${WEB}/guilds`);
  await how.waitFor({ timeout: 8000 });
  check('with a crew to belong to, how crews work opens by itself', (await how.getAttribute('aria-label')) === 'How crews work');
  await page.keyboard.press('Escape');
  await until(() => how.count(), (n) => n === 0);
  await noted('crew');
  const rules = {
    invite: async () => { const { lifetime, game } = await json(playerContext, '/api/v1/invites'); return [lifetime.perFriend, lifetime.welcome, ...(game ? [game.goal, game.reward.tickets] : [])]; },
    crew: async () => { const { scoring, createCost } = await json(playerContext, '/api/v1/guilds'); return [scoring.top, scoring.memberCap, createCost]; },
    market: async () => [`${(await json(playerContext, '/api/v1/market')).rules.feeBps / 100}%`],
  };
  // On the smallest phone we fit: every card says its line, its small print and its key without a scroll.
  await page.setViewportSize({ width: 320, height: 568 });
  for (const { id, title, page: path } of HOW_TOS.filter((h) => h.id in rules)) {
    await go(page, `${WEB}${path}`);
    const ask = page.getByRole('button', { name: title });
    await ask.click();
    await how.waitFor();
    const { total, said: told, cut } = await turnThrough(how);
    const missing = (await rules[id]()).filter((n) => !told.includes(typeof n === 'number' ? n.toLocaleString('en-US') : n));
    check(`${title}: ${total} cards, the server's numbers, all of it on a small phone`, total >= 4 && missing.length === 0 && cut.length === 0, [...missing.map((n) => `no ${n}`), ...cut].join(', '));
    check(`${title}: the last key closes it, back on the "?"`, (await until(() => how.count(), (n) => n === 0)) === 0 && (await ask.evaluate((el) => el === document.activeElement)));
  }
  await page.setViewportSize(SIZES.phone);

  // ---- The room: full screen, a piece placed two ways, a friend in to stamp it, a loft on loan (docs/ROOM.md) ----
  // A filter changes the address and not the page: leaving the room goes back to the board as it was filtered.
  await go(page, `${WEB}/scores`);
  await page.evaluate(() => window.history.replaceState(null, '', '/scores?scope=friends'));
  await page.locator('.ac-tabs a[href="/room"]:not(.ac-back)').click();
  await page.waitForURL('**/room');
  await page.locator('a[aria-label="Leave the room"]').first().click();
  await page.waitForURL('**/scores**');
  check('leaving the room goes back to the same filters', new URL(page.url()).search === '?scope=friends', page.url());

  // Getting there (docs/FRONTEND.md §9c-2): from the arcade, so the way back is not the feed. The tab
  // lights on the tap, the red bus pulls up pointed the way the Room tab sits, and it is gone inside a second and a half.
  await page.locator('.ac-tabs a[href="/arcade"]:not(.ac-back)').click();
  await page.waitForURL((url) => url.pathname === '/arcade');
  check('the tab a player is on is the lit one', (await page.locator('.ac-tabs a[data-lit]').evaluateAll((tabs) => tabs.map((a) => a.getAttribute('href')).join(' '))) === '/arcade');
  const rideAt = Date.now();
  await page.locator('.ac-tabs a[href="/room"]:not(.ac-back)').click();
  const onTap = await page.evaluate(() => ({ lit: [...document.querySelectorAll('.ac-tabs a[data-lit]')].map((a) => a.getAttribute('href')).join(' '), side: document.querySelector('.mo-ride')?.getAttribute('data-side') ?? null, sign: document.querySelector('.mo-sign')?.getAttribute('data-sign') ?? null, sky: document.querySelector('.mo-ride')?.getAttribute('data-sky') ?? null }));
  check('a tapped tab lights before its screen arrives', onTap.lit === '/room', onTap.lit);
  check('the way to the room is a bus pointed the way the Room tab sits, its sign a campus route', onTap.side === 'right' && /^[A-Z0-9 ]{1,6}$/.test(onTap.sign ?? ''), JSON.stringify(onTap));
  const painted = await page.locator('.mo-stage img').evaluateAll((all) => Promise.all(all.map((img) => img.decode().then(() => img.naturalWidth, () => 0)))).catch(() => []);
  check('the street and the bus arrive as pictures, under a sky of the campus clock', ['day', 'dusk', 'night'].includes(onTap.sky) && painted.length === 2 && painted.every((w) => w >= 440), JSON.stringify({ sky: onTap.sky, painted }));
  await page.waitForURL((url) => url.pathname === '/room');
  await page.locator('.rm-view').waitFor();
  await page.locator('.mo-ride').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  const rode = Date.now() - rideAt;
  check('the ride is over and the room is on screen inside a second and a half', (await page.locator('.mo-ride').count()) === 0 && rode < 1500, `${rode}ms`);
  // Leaving goes back to the screen the room was opened from, by the same bus the other way.
  await page.locator('a[aria-label="Leave the room"]').first().click();
  const wayOut = await page.evaluate(() => document.querySelector('.mo-ride')?.getAttribute('data-side') ?? null);
  await page.waitForURL((url) => url.pathname !== '/room');
  check('leaving the room goes back to the screen it was opened from', new URL(page.url()).pathname === '/arcade', page.url());
  check('the way out is the bus the other way', wayOut === 'left', String(wayOut));
  await page.locator('.mo-ride').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  // A second visit draws what the first one showed: the room never opens on its empty floor again.
  await page.locator('.ac-tabs a[href="/room"]:not(.ac-back)').click();
  await page.waitForURL((url) => url.pathname === '/room');
  const second = await page.evaluate(() => ({ waiting: document.querySelectorAll('.rm-shut[data-state="loading"]').length, drawn: document.querySelectorAll('.rm-view').length }));
  check('a second visit to the room draws at once, with no empty floor', second.waiting === 0 && second.drawn === 1, JSON.stringify(second));
  // A room slow to answer stays behind the street: the bus never leaves an empty floor on screen.
  {
    const slow = await browser.newContext({ viewport: SIZES.phone, storageState: await playerContext.storageState() });
    const rider = await slow.newPage();
    await go(rider, `${WEB}/arcade`);
    await rider.route('**/api/v1/room', async (route) => {
      await sleep(1500);
      await route.continue();
    });
    await rider.locator('.ac-tabs a[href="/room"]:not(.ac-back)').click();
    await rider.waitForURL((url) => url.pathname === '/room');
    await sleep(900);
    const held = await rider.evaluate(() => ({ phase: document.querySelector('.mo-ride')?.getAttribute('data-phase') ?? null, drawn: document.querySelectorAll('.rm-view').length }));
    check('the bus waits for a room that is slow to answer', held.phase === 'in' && held.drawn === 0, JSON.stringify(held));
    await rider.locator('.mo-ride').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    check('and leaves once the room is there', (await rider.locator('.mo-ride').count()) === 0 && (await rider.locator('.rm-view').count()) === 1);
    await slow.close();
  }
  // Asked for less motion, a player gets no ride and still gets there.
  {
    const still = await browser.newContext({ viewport: SIZES.phone, reducedMotion: 'reduce', storageState: await playerContext.storageState() });
    const calm = await still.newPage();
    await go(calm, `${WEB}/arcade`);
    await calm.locator('.ac-tabs a[href="/room"]:not(.ac-back)').click();
    const rides = await calm.evaluate(() => document.querySelectorAll('.mo-ride').length);
    await calm.waitForURL((url) => url.pathname === '/room');
    check('with reduced motion there is no ride', rides === 0 && (await calm.locator('.mo-ride').count()) === 0);
    await still.close();
  }
  // Inside the iPhone app (docs/IOS.md §1a): the app's own tab bar stands under the page. The page runs the
  // marks the Swift adds, word for word, against a stand-in for its side of the bridge.
  {
    const native = readFileSync(new URL('../apps/ios/Afterclass/Native.swift', import.meta.url), 'utf8');
    const mark = /tabsHook = "([^"]+)"/.exec(native)?.[1];
    const cover = /coverHook = "(.+)"\n/.exec(native)?.[1];
    const links = /func linkHook[\s\S]*?return """\n([\s\S]*?)\n\s*"""/.exec(native)?.[1]?.replace('\\(root)', new URL(WEB).host).replace('\\(roots)', "'/u/','/guilds/'").replace('\\(list)', "'/arcade','/room','/notifications'");
    if (!mark || !cover || !links) throw new Error('the marks the app puts on a page were not found in Native.swift');
    // A value the Swift fills in and this does not would be a script that never runs, and every check below would blame the page.
    const unfilled = /\\\(\w+\)/.exec(links)?.[0];
    if (unfilled) throw new Error(`the app fills in ${unfilled} in its link script; fill it in here too`);
    const swift = (name) => new RegExp(`${name} = "(.+)"\\n`).exec(native)?.[1] ?? `throw new Error('${name} is gone')`;
    const app = await browser.newContext({ viewport: { width: 393, height: 852 }, storageState: await playerContext.storageState() });
    // As text, not a function: the page's own rules forbid making code from a string.
    await app.addInitScript(`
      window.asked = [];
      window.webkit = { messageHandlers: { afterclass: { postMessage: (message) => { window.asked.push(message); return Promise.resolve(true); } } } };
      const mark = () => { ${mark} };
      if (document.documentElement) mark();
      else new MutationObserver((_, seen) => { if (document.documentElement) { seen.disconnect(); mark(); } }).observe(document, { childList: true });
      document.addEventListener('DOMContentLoaded', () => { ${cover} });
      ${links}
    `);
    const phone = await app.newPage();
    // The island above, and iOS's tab bar and home bar below, as an iPhone 17 reports them to the page.
    const INSET = { top: 59, bottom: 83 };
    await (await app.newCDPSession(phone)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: INSET.top, topMax: INSET.top, bottom: INSET.bottom, bottomMax: INSET.bottom, left: 0, leftMax: 0, right: 0, rightMax: 0 } });
    const bar = () => phone.evaluate(() => window.asked.filter((m) => m.do === 'tabs').at(-1)?.on ?? null);

    await go(phone, `${WEB}/feed`);
    const feed = await phone.evaluate(() => ({
      site: getComputedStyle(document.querySelector('.ac-tabs')).visibility,
      top: Math.min(...[...document.querySelectorAll('.ac-bar a, .ac-bar button')].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.top)),
      reel: document.querySelector('.fd-reel, [style*="--fd-h"]')?.getBoundingClientRect().bottom ?? 0,
      high: window.innerHeight,
    }));
    check('in the app the site puts its own tab bar away', feed.site === 'hidden', JSON.stringify(feed));
    check('and starts below the clock', feed.top >= INSET.top, JSON.stringify(feed));
    check('and a feed card ends where the app\'s bar begins', Math.abs(feed.reel - (feed.high - INSET.bottom)) <= 1, JSON.stringify(feed));
    check('the feed has the app\'s tab bar', (await bar()) === true);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/in-app-feed.png` });

    const reel = () => phone.evaluate(() => document.querySelector('.fd').scrollTop);
    await phone.evaluate(() => { const el = document.querySelector('.fd'); el.scrollTo({ top: el.clientHeight, behavior: 'instant' }); });
    const down = await until(reel, (y) => y > 100);
    await phone.evaluate(swift('topHook'));
    check('a second tap on the feed\'s tab goes back to the first card', down > 100 && (await until(reel, (y) => y === 0)) === 0, String(down));

    await phone.locator('.ac-bar a[href="/notifications"]').first().click();
    const handed = await phone.evaluate(() => window.asked.filter((m) => m.do === 'open').map((m) => new URL(m.url).pathname).join(' '));
    check('a tap on a path drawn in Swift goes to the app, and the page stays', handed === '/notifications' && new URL(phone.url()).pathname === '/feed', handed);

    await go(phone, `${WEB}/shop`);
    await phone.locator('.sh-tile, .wd-tile, .ac-page button').first().waitFor();
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/in-app-shop.png` });
    await phone.evaluate(() => { const box = document.createElement('dialog'); box.id = 'probe'; document.body.append(box); box.showModal(); });
    const covered = await until(bar, (on) => on === false);
    await phone.evaluate(() => document.getElementById('probe').close());
    check('the bar steps aside for anything open over the page, and comes back', covered === false && (await until(bar, (on) => on === true)) === true);

    // A tab kept while the player was elsewhere asks for its page's data again; the feed holds its place.
    const wakes = async (path, api) => {
      await go(phone, `${WEB}${path}`);
      await phone.waitForTimeout(1500);
      const asked = [];
      const note = (request) => asked.push(new URL(request.url()).pathname);
      phone.on('request', note);
      await phone.evaluate(swift('wakeHook'));
      await phone.waitForTimeout(800);
      phone.off('request', note);
      return asked.includes(api);
    };
    check('the room asks what changed when its tab is up again', await wakes('/room', '/api/v1/room'));
    check('and the feed stays on its card', !(await wakes('/feed', '/api/v1/feed')));

    await go(phone, `${WEB}/character`);
    check('the character maker has no bar', (await bar()) === false);
    await app.close();
  }
  await page.locator('.rm-view').waitFor();
  // A player may read rooms 120 times a minute, and a quick runner's walk asks more than that. So the reads of the last
  // minute are counted, the page's own among them, and the walk waits when it has used most of them.
  const reads = [];
  const roomRead = (method, url) => method === 'GET' && /\/api\/v1\/rooms?(\/|$)/.test(new URL(url).pathname) && reads.push(Date.now());
  const countReads = (context) => context.on('request', (request) => roomRead(request.method(), request.url()));
  countReads(playerContext);
  const room = async () => {
    while (reads.filter((at) => at > Date.now() - 60_000).length > 80) await sleep(500);
    roomRead('GET', `${WEB}/api/v1/room`);
    return json(playerContext, '/api/v1/room');
  };
  const standing = async () => (await room()).standing?.length ?? 0;
  const dock = (target, name) => target.locator('.rm-dock-key', { hasText: name });
  const BED = 'Twin XL'; // the starter bed stands against the short wall, where a loft goes
  check('a new room has its starter set standing and one piece to place', (await page.locator('.rm-piece').count()) === 4 && Number(await text(page.locator('.rm-count'))) >= 1);
  const covers = await page.locator('.rm-game').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const under = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 4);
    return { fills: box.left <= 0 && box.top <= 0 && box.right >= window.innerWidth && box.bottom >= window.innerHeight, own: el.contains(under) };
  });
  check('the room is the whole screen, over the bar and the tabs', covers.fills && covers.own, JSON.stringify(covers));
  await shots(page, 'room');
  // The pieces are one row over the room. A piece chosen from it lands in the room at once, picked.
  const mine = (await room()).items;
  const named = (id) => mine.find((i) => i.id === id).name;
  const at = async (id) => (await room()).standing?.find((s) => s.itemId === id);
  const piece = (target, name) => target.getByRole('button', { name, exact: true });
  // What each key says under it (a price on one is drawn, not said there).
  const saidBy = (keys) => keys.evaluateAll((all) => all.map((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()).join(', '));
  const keysOf = (name) => saidBy(page.locator(`nav.rm-dock[aria-label="${name}"] .rm-dock-key`));
  const key = (name, label) => page.locator(`nav.rm-dock[aria-label="${name}"] .rm-dock-key`, { hasText: label });
  const camera = () => page.locator('.rm-world').evaluate((el) => el.style.transform);
  // The room fits itself to the window a frame after the window changes size, so a reading taken right
  // after the pictures can still be the last size's: read it once it says the same two frames running.
  const settledCamera = async () => {
    let was = '';
    for (let i = 0; i < 50; i += 1) {
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
      const now = await camera();
      if (now === was) return now;
      was = now;
    }
    return was;
  };
  const drag = async (name, dx, dy) => {
    const box = await piece(page, name).boundingBox();
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i += 1) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8);
    await page.mouse.up();
  };
  const FERN = named('fur_fern');
  const DESK = named('fur_dorm_desk');
  const BOARD = named('wal_whiteboard');
  await dock(page, 'Pieces').click();
  await page.locator('.rm-strip').waitFor();
  const strip = await page.locator('.rm-strip').evaluate((el) => el.getBoundingClientRect().height / window.innerHeight);
  check('the pieces are one row, with the room in view over it', strip < 0.2 && (await page.locator('.rm-tray').evaluate((el) => el.children.length)) > 5, `${Math.round(strip * 100)}% of the screen`);
  await shots(page, 'room-pieces');
  await page.getByRole('button', { name: `Place ${FERN}` }).click();
  const landed = await until(() => at('fur_fern'), Boolean);
  check('a piece chosen lands in the room at once, by the middle of the floor', landed?.surface === 'floor' && landed.x === 3.5 && landed.y === 2 && landed.turn === 0, JSON.stringify(landed));
  await key(FERN, 'Lock').waitFor();
  check('it lands picked: lit on the floor, with its own keys', (await piece(page, FERN).getAttribute('aria-pressed')) === 'true' && (await page.locator('.rm-foot').count()) === 1 && (await keysOf(FERN)) === 'Turn, Put away, Lock', await keysOf(FERN));
  check('a piece says the day it was got and how', /\d{4} · Came with the room/.test(await text(page.locator('.rm-line'))), await text(page.locator('.rm-line')));
  await shots(page, 'room-piece-picked');
  // Pressed and dragged, it slides by quarters of a tile and the room under it stays where it is.
  // A tile toward the front right is 16 art cells across and 8 down.
  const parked = await settledCamera();
  const scale = Number(/scale\(([\d.]+)\)/.exec(parked)?.[1] ?? 1);
  await drag(FERN, 16 * scale, 8 * scale);
  const slid = await until(() => at('fur_fern'), (s) => s?.x === 4.5);
  check('a picked piece slides under a finger, and the room does not move', slid?.x === 4.5 && slid.y === 2 && (await camera()) === parked, `${JSON.stringify(slid)} ${await camera()}`);
  check('and stays picked', (await piece(page, FERN).getAttribute('aria-pressed')) === 'true');
  await page.getByRole('button', { name: 'Slide down and left' }).click();
  check('a step key moves it a quarter of a tile', (await until(() => at('fur_fern'), (s) => s?.y === 2.25))?.y === 2.25);
  await key(FERN, 'Turn').click();
  check('Turn faces it the next way', (await until(() => at('fur_fern'), (s) => s?.turn === 1))?.turn === 1);
  await key(FERN, 'Lock').click();
  check('Lock sets it down: nothing is picked and the room keys are back', (await piece(page, FERN).getAttribute('aria-pressed')) === 'false' && (await dock(page, 'Pieces').count()) === 1 && (await page.locator('.rm-foot').count()) === 0);
  // A locked piece is not dragged: the same press moves the room.
  await drag(FERN, 40, 24);
  await sleep(300);
  const after = await at('fur_fern');
  check('a locked piece stays put under a drag, and the room moves instead', after.x === 4.5 && after.y === 2.25 && (await camera()) !== parked && (await piece(page, FERN).getAttribute('aria-pressed')) === 'false', `${JSON.stringify(after)} ${await camera()}`);
  await piece(page, FERN).click();
  check('a tap picks it up again', (await piece(page, FERN).getAttribute('aria-pressed')) === 'true' && (await keysOf(FERN)) === 'Turn, Put away, Lock');
  await page.getByRole('button', { name: 'Empty tile, column 1, row 5' }).click();
  check('a tap on the floor locks it and opens nothing', (await piece(page, FERN).getAttribute('aria-pressed')) === 'false' && (await page.locator('.rm-strip').count()) === 0);
  // A second finger on a piece that is being slid is not a slide of its own, and the first one's still counts.
  await piece(page, FERN).click();
  const held = await piece(page, FERN).boundingBox();
  const grip = { x: held.x + held.width / 2, y: held.y + held.height / 2 };
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 16 * scale, grip.y + 8 * scale, { steps: 6 });
  await piece(page, FERN).evaluate((el) => {
    for (const type of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 77, pointerType: 'touch' }));
  });
  await page.mouse.up();
  check('a second finger does not take a slide away from the first', (await until(() => at('fur_fern'), (s) => s?.x === 5.5))?.x === 5.5, JSON.stringify(await at('fur_fern')));
  // Lock pressed by another finger while the piece is still held: it is set down where it was, and the next slide works.
  await page.mouse.move(grip.x + 16 * scale, grip.y + 8 * scale);
  await page.mouse.down();
  await page.mouse.move(grip.x + 8 * scale, grip.y + 4 * scale, { steps: 4 });
  await key(FERN, 'Lock').evaluate((el) => el.click());
  await page.mouse.up(); // a mouse let go over the piece is also a tap on it, a finger that has slid is not
  if ((await piece(page, FERN).getAttribute('aria-pressed')) !== 'true') await piece(page, FERN).click();
  await drag(FERN, -16 * scale, -8 * scale);
  check('a piece locked while a finger is on it can be slid again', (await until(() => at('fur_fern'), (s) => s?.x === 4.5))?.x === 4.5, JSON.stringify(await at('fur_fern')));
  // The hand hears of it: a tick for each step a piece passes, and a thud when it is locked.
  await listen(page);
  await drag(FERN, 16 * scale, 8 * scale);
  const ticks = await felt(page);
  check('a piece ticks for every step it is slid past', /^8( 8)+$/.test(ticks), ticks);
  await until(() => at('fur_fern'), (s) => s?.x === 5.5);
  await drag(FERN, -16 * scale, -8 * scale);
  await until(() => at('fur_fern'), (s) => s?.x === 4.5);
  await felt(page);
  await key(FERN, 'Lock').click();
  check('and lands with a thud when it is locked', (await felt(page)) === '24');
  await piece(page, FERN).click();
  // The answer to Put away is held back: the piece is still on the page, and a slide now must not bring it back.
  await page.route('**/api/v1/room/placements/fur_fern', async (route) => {
    if (route.request().method() === 'DELETE') await sleep(700);
    await route.continue();
  });
  await key(FERN, 'Put away').click();
  await piece(page, FERN).click();
  await piece(page, FERN).press('ArrowUp');
  check('a piece is put away without being lost', (await until(standing, (n) => n === 4)) === 4);
  await sleep(500);
  check('and a slide made while it was on its way out does not bring it back', (await standing()) === 4 && (await piece(page, FERN).count()) === 0);
  await page.unroute('**/api/v1/room/placements/fur_fern');
  // From a tile: tap where it should go, then pick it. The rightmost column takes a piece two tiles
  // long, held against the wall.
  // The desk carries the laptop, so a tap on it opens what the laptop opens; Move, in that row, picks the desk up.
  await page.locator('.rm-piece[data-place="laptop"]').click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  check('Move, behind the laptop, takes the desk in hand', (await piece(page, DESK).getAttribute('aria-pressed')) === 'true' && (await keysOf(DESK)) === 'Turn, Put away, Lock', await keysOf(DESK));
  await key(DESK, 'Put away').click();
  await until(standing, (n) => n === 3);
  check('with the desk put away the laptop is on the floor, and still opens', (await until(() => page.locator('.rm-me[data-place="laptop"]').count(), (n) => n === 1)) === 1);
  await page.getByRole('button', { name: 'Empty tile, column 8, row 4' }).click();
  await page.locator('.rm-tile[data-aimed]').waitFor();
  await page.getByRole('button', { name: `Place ${DESK}` }).click();
  const edge = await until(() => at('fur_dorm_desk'), Boolean);
  check('a tile tapped first takes the piece picked for it, the rightmost column too', edge?.x === 6 && edge.y === 3, JSON.stringify(edge));
  await key(DESK, 'Lock').click();
  // Not a tile the player's own figure stands before: a tap there is a tap on them.
  await page.getByRole('button', { name: 'Empty tile, column 1, row 5' }).click();
  await page.getByRole('button', { name: `Place ${FERN}` }).click();
  check('the next piece lands with its middle on the tile tapped', (await until(() => at('fur_fern'), Boolean))?.y === 4);
  await key(FERN, 'Lock').click();
  // A wall piece slides along its wall the same way: down the lean of it, and up and down.
  await piece(page, BOARD).click();
  check('a wall piece has the same keys, less Turn', (await keysOf(BOARD)) === 'Put away, Lock', await keysOf(BOARD));
  const hungAt = await at('wal_whiteboard');
  await page.getByRole('button', { name: 'Slide up', exact: true }).click();
  const up = await until(() => at('wal_whiteboard'), (s) => s?.y === hungAt.y - 0.25);
  check('a step key moves it a quarter up the wall', up?.x === hungAt.x && up.y === hungAt.y - 0.25, JSON.stringify(up));
  const wallScale = Number(/scale\(([\d.]+)\)/.exec(await settledCamera())?.[1] ?? 1);
  await drag(BOARD, 0, 20 * wallScale);
  const lower = await until(() => at('wal_whiteboard'), (s) => s?.y === up.y + 1.25);
  check('and it slides under a finger, clear under the window', lower?.surface === 'wall' && lower.x === hungAt.x && lower.y === up.y + 1.25, JSON.stringify(lower));
  await shots(page, 'room-wall-piece');
  await key(BOARD, 'Lock').click();

  // ---- The shop, from inside the room (docs/ROOM.md §5a): tried where it would stand, then bought --------
  const purse = async () => (await json(playerContext, '/api/v1/wallet')).balance;
  const topUp = await staffContext.request.post(`${WEB}/api/v1/staff/tickets`, { data: { handle: me, delta: 500, reason: 'For the room' }, headers: { 'Idempotency-Key': `room-${run}` } });
  check('staff can pay the player tickets to spend here', topUp.ok(), String(topUp.status()));
  await go(page, `${WEB}/room`);
  await page.locator('.rm-view').waitFor();
  const onShelf = async () => (await json(playerContext, '/api/v1/room/shop')).items;
  const crate = (await onShelf()).find((i) => i.kind === 'furniture' && i.price > 0 && i.w === 1 && i.h === 1);
  const had = await purse();
  await page.locator('.rm-purse').click();
  const slot = page.getByRole('button', { name: `Try ${crate.name}, ${crate.price} tickets` });
  await slot.waitFor();
  check('the ticket purse opens the row at what is for sale', await page.getByRole('button', { name: /^Try / }).first().evaluate((el) => el.getBoundingClientRect().left < window.innerWidth));
  await shots(page, 'room-shelf');
  await slot.click();
  await piece(page, crate.name).waitFor();
  check('something from the shop stands in the room to be tried, with a price where the lock is', (await keysOf(crate.name)) === 'Turn, Put back, Buy' && (await piece(page, crate.name).getAttribute('aria-pressed')) === 'true', await keysOf(crate.name));
  await shots(page, 'room-trying');
  await page.getByRole('button', { name: 'Slide down and left' }).click();
  await key(crate.name, 'Turn').click();
  await sleep(400);
  check('trying it, moving it and turning it cost nothing and tell the server nothing', (await purse()) === had && (await at(crate.id)) === undefined);
  await key(crate.name, 'Put back').click();
  check('Put back takes it out of the room and opens the shelf again', (await piece(page, crate.name).count()) === 0 && (await slot.count()) === 1);
  await slot.click();
  // Two quick taps in one place: the second lands on Back, so nothing is spent.
  await key(crate.name, 'Buy').dblclick();
  await sleep(400);
  check('a double tap on Buy spends nothing', (await purse()) === had && (await keysOf(crate.name)) === 'Turn, Put back, Buy', await keysOf(crate.name));
  await key(crate.name, 'Buy').click();
  check('Buy says what is left after', (await text(page.locator('.rm-line'))).includes(`After, ${(had - crate.price).toLocaleString('en-US')}.`), await text(page.locator('.rm-line')));
  await shots(page, 'room-buying');
  await key(crate.name, 'Spend').click();
  const stood = await until(() => at(crate.id), Boolean);
  check('bought, it is charged once and stands where it was tried', stood?.surface === 'floor' && (await purse()) === had - crate.price, `${JSON.stringify(stood)} ${await purse()}`);
  await dock(page, 'Pieces').waitFor();
  check('buying sets it down, off the shelf, and a tap picks it up like any other', (await piece(page, crate.name).getAttribute('aria-pressed')) === 'false' && !(await onShelf()).some((i) => i.id === crate.id));
  await piece(page, crate.name).click();
  check('with the keys of a piece that is theirs', (await keysOf(crate.name)) === 'Turn, Put away, Lock', await keysOf(crate.name));
  await key(crate.name, 'Put away').click();
  await until(() => at(crate.id), (s) => s === undefined);
  // The shop answers, and the answer is lost on the way: the piece is theirs and still in hand.
  const cash = await purse();
  const lost = (await onShelf()).filter((i) => i.kind === 'furniture' && i.price > 0 && i.price <= cash).sort((a, b) => a.price - b.price)[0];
  await page.route('**/api/v1/shop/*/buy', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await dock(page, 'Pieces').click();
  await page.getByRole('button', { name: `Try ${lost.name}, ${lost.price} ` }).click();
  await key(lost.name, 'Buy').click();
  await key(lost.name, 'Spend').click();
  await key(lost.name, 'Lock').waitFor();
  check('a piece bought while the connection dropped is charged once and stays in hand where it was tried', (await purse()) === cash - lost.price && (await at(lost.id)) === undefined && (await piece(page, lost.name).count()) === 1, `${cash} ${lost.price} ${await purse()}`);
  await page.unroute('**/api/v1/shop/*/buy');
  await key(lost.name, 'Lock').click();
  check('and Lock sets it down there', (await until(() => at(lost.id), Boolean))?.surface === 'floor' && (await purse()) === cash - lost.price);
  await piece(page, lost.name).click();
  await key(lost.name, 'Put away').click();
  await until(() => at(lost.id), (s) => s === undefined);
  await page.route('**/api/v1/room/shop', (route) => route.abort());
  await go(page, `${WEB}/room`);
  await dock(page, 'Pieces').click();
  const again = page.getByRole('button', { name: 'Try again' });
  await again.waitFor();
  check('a shop that does not answer says so in the row, not that it is empty', (await text(page.locator('.rm-line'))).includes("Can't reach Afterclass") && (await page.getByRole('button', { name: /^Place / }).count()) > 0, await text(page.locator('.rm-line')));
  check('with the key that asks again in sight', await again.evaluate((el) => el.getBoundingClientRect().right <= document.querySelector('.rm-strip [aria-label="Close"]').getBoundingClientRect().left));
  await shots(page, 'room-shelf-down');
  await page.unroute('**/api/v1/room/shop');
  await again.click();
  await page.getByRole('button', { name: /^Try .+ ticket/ }).first().waitFor();
  check('and asking again fills it', (await again.count()) === 0);
  await page.getByRole('button', { name: 'Close' }).click();
  // A floor is tried by laying it: the row stays open under it.
  await dock(page, 'Paint').click();
  const rug = (await onShelf()).filter((i) => i.kind === 'floor').sort((a, b) => a.price - b.price)[0];
  const lay = page.getByRole('button', { name: `Try ${rug.name}, ${rug.price} tickets` });
  await lay.click();
  check('a floor from the shop is laid to be tried, and named with its price', (await lay.getAttribute('aria-pressed')) === 'true' && (await text(page.locator('.rm-ask-line'))).includes(rug.name) && (await room()).floor === null);
  await shots(page, 'room-paint');
  await page.getByRole('button', { name: 'Close' }).click();
  check('and closing the row takes it up again', (await page.locator('.rm-strip').count()) === 0 && (await room()).floor === null);

  // Sent here by the shop page: what is for sale arrives in hand to be tried, what was just bought arrives
  // in hand to be placed, and nothing moves in the room until it is locked.
  const [trial, bought] = (await onShelf()).filter((i) => i.kind === 'furniture' && i.price > 0).sort((a, b) => a.price - b.price);
  const coins = await purse();
  await go(page, `${WEB}/shop`);
  await reach(trial.id);
  await dialog.getByRole('link', { name: 'Try it in your room' }).click();
  await piece(page, trial.name).waitFor();
  check('the shop page sends a piece to the room to be tried', (await keysOf(trial.name)) === 'Turn, Put back, Buy' && (await purse()) === coins && (await at(trial.id)) === undefined, await keysOf(trial.name));
  await go(page, `${WEB}/shop`);
  await reach(bought.id);
  await dialog.getByRole('button', { name: 'Buy' }).click();
  await dialog.getByRole('button', { name: `Spend ${bought.price}` }).click();
  await dialog.getByRole('link', { name: 'Put it in your room' }).click();
  await piece(page, bought.name).waitFor();
  check('a piece bought on the shop page is in hand in the room, placed by nobody yet', (await keysOf(bought.name)) === 'Turn, Put away, Lock' && (await purse()) === coins - bought.price && (await at(bought.id)) === undefined, await keysOf(bought.name));
  await key(bought.name, 'Lock').click();
  check('and Lock sets it down', Boolean(await until(() => at(bought.id), Boolean)));
  await piece(page, bought.name).click();
  await key(bought.name, 'Put away').click();
  await until(() => at(bought.id), (s) => s === undefined);

  // A friend's link, opened by someone who has no account yet.
  const stranger = await browser.newContext({ viewport: SIZES.phone });
  const knock = await stranger.newPage();
  await go(knock, `${WEB}/room/${me}`);
  await knock.locator('.rm-shut .rm-name').waitFor();
  check("a room's link says whose room it is to someone signed out", (await text(knock.locator('.rm-name'))) === `@${me}'s room`, await text(knock.locator('.rm-name')));
  await shots(knock, 'room-knock');
  await knock.locator('.rm-shut').getByRole('link', { name: 'Sign in' }).click();
  await knock.waitForURL((url) => url.pathname === '/signin');
  check('and signing in from its door leads back to it', new URL(knock.url()).searchParams.get('next') === `/room/${me}`, knock.url());
  await stranger.close();

  await go(staff, `${WEB}/friends`);
  await staff.locator(`a[href="/room/${me}"]`).click(); // the door on the friends list
  await staff.waitForURL((url) => url.pathname === `/room/${me}`);
  await staff.locator('.rm-view').waitFor();
  check('a profile has a door to the room too', (await (async () => { const look = await staffContext.newPage(); await go(look, `${WEB}/u/${me}`); const n = await look.locator(`a[href="/room/${me}"]`).count(); await look.close(); return n; })()) === 1);
  check('a friend is let in and sees the same room', (await staff.locator('.rm-piece').count()) === 5);
  const visitKeys = () => saidBy(staff.locator('.rm-dock-key'));
  check('a visitor gets no keys to change it: a stamp to leave, their own room and the way out', (await visitKeys()) === 'Leave, My room, Stamp' && (await staff.locator('.rm-tile, .rm-purse').count()) === 0, await visitKeys());
  // The room is drawn where it is: on its floor of the visitor's own building, with the floors over it
  // see-through and out of the way of a tap.
  check('a friend\'s room is on its floor of the visitor\'s building', (await staff.locator('.rm-view').getAttribute('data-floor')) === '1' && (await staff.locator('.rm-glass .rm-ghost').count()) === 1, String(await staff.locator('.rm-view').getAttribute('data-floor')));
  check('what is drawn over a visit takes no tap', (await staff.locator('.rm-glass :is(a, button)').count()) === 0 && (await staff.locator('.rm-glass').evaluate((el) => el.inert === true && getComputedStyle(el).pointerEvents === 'none')));
  const bedSeen = staff.getByRole('button', { name: BED, exact: true });
  await bedSeen.click(); // a real tap, through the floors above
  check('and the room under it is used as if nothing were over it', (await bedSeen.getAttribute('aria-pressed')) === 'true' && (await text(staff.locator('.rm-line'))).includes(BED), await text(staff.locator('.rm-line')));
  await bedSeen.click();
  await dock(staff, 'Stamp').click();
  await shots(staff, 'room-stamping');
  await staff.getByRole('button', { name: 'Stamp: star' }).click();
  check('the friend leaves one stamp', (await until(async () => (await room()).stamps?.length ?? 0, (n) => n === 1)) === 1);
  await staff.locator('.rm-sticker').waitFor();
  check('and is not asked for another', (await staff.getByRole('button', { name: 'Stamp: heart' }).count()) === 0 && (await dock(staff, 'Stamped').isDisabled()));
  await shots(staff, 'room-visit');
  await go(staff, `${WEB}/room`); // the friend moves in, so they have a door of their own
  await staff.locator('.rm-view').waitFor();

  await go(page, `${WEB}/room`);
  await page.locator('.rm-view').waitFor();
  check('the stamp is on the owner\'s wall', (await page.locator('.rm-sticker').count()) === 1);
  const home = page.locator(`a.rm-out-home[href="/room/${boss}"]:not([aria-hidden])`);
  check('a friend with an open door has a floor of the building, and it leads to their room', (await home.count()) === 1 && (await home.getAttribute('data-floor')) === '1' && (await home.locator('.rm-out-pane > *').count()) === 1, String(await home.count()));
  await home.click(); // on screen under the room at the size of a phone
  await page.waitForURL((url) => url.pathname === `/room/${boss}`);
  await page.locator('.rm-view[data-floor="1"]').waitFor();
  check('the friend\'s room opens on that floor, with the visitor\'s own room still over it', (await page.locator('.rm-ghost .rm-still').count()) === (await room()).standing.length, String(await page.locator('.rm-ghost .rm-still').count()));
  await shots(page, 'room-visit-floor');
  await go(page, `${WEB}/room`);
  await page.locator('.rm-view').waitFor();
  check('and at home again the friend is on the same floor', (await home.getAttribute('data-floor')) === '1');
  // ---- The rest of Afterclass, from what is in the room (docs/ROOM.md §13): nothing added, no dead door -----------
  {
    const thing = (place) => page.locator(`.rm-view button[data-place="${place}"]`);
    const row = page.locator('.rm-strip');
    const inRoom = async () => {
      await go(page, `${WEB}/room`);
      await page.locator('.rm-view').waitFor();
    };
    const wanted = { laptop: ['/shop', '/daily', '/rps', '/notifications'], board: ['/guilds', '/events', '/hunt', '/drops'], window: ['/friends', '/passing', '/invite'], you: ['/locker', '/character', '/achievements', '/scores', '/wrapped'] };
    for (const [place, hrefs] of Object.entries(wanted)) {
      await thing(place).click();
      await row.waitFor();
      const has = await linksOf(row);
      check(`the ${place} opens a row of its doors`, hrefs.every((h) => has.includes(h)) && (await thing(place).getAttribute('aria-expanded')) === 'true', has.join(' '));
      await page.setViewportSize(SIZES.phone);
      const cut = await row.evaluate((el) => {
        const out = el.querySelector('[aria-label="Close"]').getBoundingClientRect();
        const tray = el.querySelector('.rm-tray').getBoundingClientRect();
        return [...el.querySelectorAll('.rp-key')].map((key) => [key, key.getBoundingClientRect()]).filter(([key, box]) => box.right > out.left || box.left < tray.left || box.bottom > tray.bottom + 1 || key.scrollWidth > key.clientWidth + 1).map(([key]) => key.textContent);
      });
      check(`every key of the ${place} is whole on a phone`, cut.length === 0, cut.join(', '));
      await shots(page, `room-${place}`);
      await page.getByRole('button', { name: 'Close' }).click();
    }
    // Tap to what it opens, with no ride on the way: two taps from a room that is standing.
    await thing('laptop').click();
    const tapped = Date.now();
    await row.locator('a[href="/shop"]').click();
    await page.locator('.sp-floor, .sp-aisles').first().waitFor();
    const took = Date.now() - tapped;
    check('a door opens what it names inside a second and a half, and no bus is taken for it', took < 1500 && (await page.locator('.mo-ride').count()) === 0, `${took}ms`);
    const shopRow = await linksOf(page.getByRole('navigation', { name: "The shop's counters" }));
    await page.setViewportSize(SIZES.desktop);
    // The page comes in a touch larger than it stands (mo-arrive), so it is measured once it has arrived.
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    const edges = await page.evaluate(() => ['.cn-row a', '.ac-bar a'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().left)));
    check('on a desktop the counters start where the bar does', Math.abs(edges[0] - edges[1]) <= 2, edges.join(' and '));
    await page.setViewportSize(SIZES.phone);
    await page.locator('.ac-tabs a.ac-back').click();
    await page.waitForURL((url) => url.pathname === '/room');
    check('and the way back is the room', true);
    await page.locator('.rm-view').waitFor();
    await page.getByRole('button', { name: "What's here" }).click();
    const here = await linksOf(page.getByRole('region', { name: "What's here" }));
    check('the whole list shows at once on a phone', await page.getByRole('region', { name: "What's here" }).evaluate((el) => el.scrollHeight <= el.clientHeight + 1));
    await shots(page, 'room-here');
    await go(page, `${WEB}/arcade`);
    const arcade = await linksOf(page.locator('main'));
    await go(page, `${WEB}/you`);
    await page.locator('.pc').waitFor();
    const reached = new Set([...here, ...shopRow, ...arcade, ...(await linksOf(page.locator('main')))]);
    const lost = rooms.filter((r) => !reached.has(r));
    check('every room is behind something in the dorm, at a counter of the shop, in the arcade or on You', lost.length === 0, `not reached: ${lost.join(' ')}`);
    // What waits is a stored number: an unread note is on the laptop, and read, it is gone.
    const unread = (await json(playerContext, '/api/v1/account')).unread;
    await inRoom();
    const says = await thing('laptop').getAttribute('aria-label');
    check('the laptop wears the unread count the server has, or none', unread > 0 ? says.includes(`${unread} unread`) : !says.includes('unread'), `${unread}: ${says}`);
  }

  // Where you live (docs/ROOM.md §2b): asked for once, picked from the campus's halls, and the building becomes it.
  await page.locator('.hs-ground[data-drawn]').waitFor({ state: 'attached' });
  check('until a hall is picked the building is a made-up one', !(await room()).hall && (await room()).own.hall === null);
  await page.getByRole('button', { name: 'Where do you live?' }).click();
  await page.locator('.hl-hall .hl-name').first().waitFor();
  await page.getByRole('button', { name: 'Off campus', exact: true }).click();
  check('the list has the buildings off campus too', (await page.locator('.hl-name').allTextContents()).includes('VERVE'));
  await page.getByRole('button', { name: 'College Ave', exact: true }).click();
  await page.locator('.hl-art[data-drawn]').first().waitFor();
  await shots(page, 'room-hall');
  /** The drawn block as one number, so two buildings can be told apart. */
  const block = () => page.locator('.hs-ground').evaluate((el) => {
    let sum = 0;
    for (const canvas of el.querySelectorAll('canvas')) for (const byte of canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data) sum = (sum * 31 + byte) >>> 0;
    return sum;
  });
  const madeUp = await block();
  await page.locator('.hl-hall', { hasText: 'Tinsley Hall' }).click();
  const housed = await until(room, (r) => r.own?.hall === 'tinsley');
  check('a hall is picked, and it is kept', housed.own?.hall === 'tinsley' && housed.hall?.name === 'Tinsley Hall', JSON.stringify(housed.own?.hall));
  await until(async () => (await page.locator('.hs-ground[data-drawn]').count()) === 1 && (await block()), (sum) => sum !== false && sum !== madeUp);
  check('and the building round the room is drawn as that hall', (await block()) !== madeUp);
  await go(page, `${WEB}/room`);
  await page.locator('.hs-ground[data-drawn]').waitFor({ state: 'attached' });
  check('it is not asked for again', (await page.getByRole('button', { name: 'Where do you live?' }).count()) === 0);
  const whole = page.getByRole('button', { name: 'See the whole building' });
  const wide = () => page.locator('.rm-floor').first().evaluate((el) => el.getBoundingClientRect().width);
  const near = await wide();
  // The rest of the block is drawn while nobody looks, so a step back is never on to squares still to be filled in.
  const ground = page.locator('.hs-ground');
  await page.locator('.hs-ground[data-drawn][data-ahead]').waitFor({ state: 'attached', timeout: 30000 });
  const squares = await ground.locator('canvas').count();
  await whole.click();
  const far = await until(wide, (w) => w < near / 2);
  check('the house key steps back until the whole hall is on the screen', far < near / 2 && (await whole.getAttribute('aria-pressed')) === 'true', `${near} to ${far}`);
  check('the words under the keys have an ink edge, so they read over a sunlit block', (await dock(page, 'Paint').evaluate((el) => getComputedStyle(el).textShadow)) !== 'none');
  check('and the count on a key has none, which would blot it out', (await page.locator('.rm-count').count()) === 0 || (await page.locator('.rm-count').first().evaluate((el) => getComputedStyle(el).textShadow)) === 'none');
  check('and the whole block is there at once', (await page.locator('.hs-ground[data-drawn]').count()) === 1 && (await ground.locator('canvas').count()) === squares, `${squares} squares`);
  await shots(page, 'room-hall-whole');
  // Out here its street has two doors of its own (§13).
  const street = (place) => page.locator(`a.rp-street[data-place="${place}"]`).getAttribute('href');
  check('the bus stop on the street leads to the arcade, and the campus board to what is on', (await street('stop')) === '/arcade' && (await street('post')) === '/whats-on');
  await whole.click();
  check('and goes back in on a second tap', Math.abs((await until(wide, (w) => Math.abs(w - near) < 2)) - near) < 2);
  // The sky goes on over an open room, and the building is drawn once: an answer with the same hall in it redraws nothing.
  {
    const evening = await browser.newContext({ viewport: SIZES.phone, storageState: await playerContext.storageState() });
    countReads(evening);
    const open = await evening.newPage();
    let sky = { light: 'day', weather: 'clear' };
    let asked = 0;
    let held = Promise.resolve();
    await open.route('**/api/v1/room', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      asked += 1;
      await held;
      const res = await route.fetch();
      const answer = await res.json();
      return route.fulfill({ response: res, json: { ...answer, sky: { ...answer.sky, ...sky } } });
    });
    await open.clock.install();
    await open.goto(`${WEB}/room`);
    const drawn = async () => {
      for (let n = 0; n < 200 && (await open.locator('.hs-ground[data-drawn]').count()) === 0; n += 1) await open.clock.runFor(100);
      return open.locator('.hs-ground[data-drawn]').count();
    };
    await open.locator('.rm-view').waitFor();
    await drawn();
    await open.locator('.hs-sheet').evaluate((el) => { el.dataset.first = ''; });
    // Any change made in the room has the whole answer sent again, the hall with it.
    const again = open.waitForResponse((res) => res.url().endsWith('/api/v1/room') && res.request().method() === 'GET');
    await dock(open, 'Door').click();
    await open.getByRole('button', { name: 'Friends', exact: true }).click();
    await again;
    await open.clock.runFor(1000);
    check('the same hall answered again is not drawn again', (await drawn()) === 1 && (await open.locator('.hs-sheet[data-first]').count()) === 1);
    sky = { light: 'night', weather: 'rain' };
    const later = open.waitForResponse((res) => res.url().endsWith('/api/v1/room') && res.request().method() === 'GET');
    await open.clock.runFor(21_000);
    await later;
    await open.clock.runFor(500);
    check('night falls and rain starts over a room that stays open', (await open.locator('.rm-view').getAttribute('data-light')) === 'night' && (await open.locator('.hs-falling[data-kind="rain"]').count()) === 1, String(await open.locator('.rm-view').getAttribute('data-light')));
    // Coming back to the tab while the sky is being asked for does not start a second round of asking.
    let answerNow;
    held = new Promise((done) => { answerNow = done; });
    asked = 0;
    await open.clock.runFor(5 * 60_000 + 1000);
    await open.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await open.clock.runFor(3000);
    await sleep(200);
    check('one request for the sky at a time, however often the player comes back', asked === 1, String(asked));
    answerNow();
    await open.unrouteAll({ behavior: 'wait' });
    await evening.close();
  }
  // Only a friend of a player who said they are 18 or over is told the hall; to anyone else it is as if none were picked.
  const toldTo = (await room()).own.hallSeenBy;
  const seenByFriend = (await json(staffContext, `/api/v1/rooms/${me}`)).hall?.id ?? null;
  check('a friend is told the hall only when its owner is an adult', seenByFriend === (toldTo === 'friends' ? 'tinsley' : null), `${toldTo}: ${seenByFriend}`);

  await dock(page, 'Door').click();
  const inRow = await page.locator('.rm-strip .rm-slot--named').evaluateAll((keys) => {
    const out = document.querySelector('.rm-strip [aria-label="Close"]').getBoundingClientRect().left;
    return keys.map((key) => ({ says: key.textContent.trim(), whole: key.getBoundingClientRect().right <= out && key.scrollWidth <= key.clientWidth }));
  });
  check('the three doors and the hall are whole beside the way out', inRow.length === 4 && inRow.every((key) => key.whole), JSON.stringify(inRow));
  check('the owner sees who stopped by', (await page.locator(`.rm-strip a.rm-chip[href="/room/${boss}"]`).count()) === 1);
  check('every room is up for room of the week, with no switch', (await page.getByText(/^(If yours is|Yours is the) room of the week/).count()) === 1 && (await page.getByRole('button', { name: /mine/i }).count()) === 0);
  await shots(page, 'room-door');
  // Told once to slow down, the page keeps the room and the strip that is open, and asks again when it may.
  let slowed = 0;
  const slowDown = (route) =>
    route.request().method() === 'GET' && slowed++ === 0
      ? route.fulfill({ status: 429, headers: { 'retry-after': '1' }, json: { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } } })
      : route.fallback();
  await page.route('**/api/v1/room', slowDown);
  await page.getByRole('button', { name: 'Nobody' }).click();
  await until(async () => (await room()).own?.entry, (entry) => entry === 'nobody');
  await until(async () => slowed, (n) => n > 0);
  await sleep(200);
  check('a room asked for too often stays on screen, its open strip too', (await page.locator('.rm-view').count()) === 1 && (await page.getByRole('button', { name: 'Friends', exact: true }).count()) === 1);
  check('a door shut to everyone keeps the room out of it', (await room()).own?.weekly === false && (await until(() => page.getByText('If yours is room of the week').count(), (n) => n === 0)) === 0);
  await page.unroute('**/api/v1/room', slowDown);
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  check('and opened again it is back in', (await until(async () => (await room()).own?.weekly, (on) => on === true)) === true);
  await page.getByRole('button', { name: 'Close' }).click();
  await dock(page, 'Grow').click();
  await page.getByRole('button', { name: /^Add a loft/ }).click();
  const grown = await until(room, (r) => r.layout?.loft === true);
  check('a loft is added at once, on a loan with nothing paid', grown.layout?.loft === true && grown.own?.loan?.paid === 0 && grown.own?.loan?.amount > 0, JSON.stringify(grown.own?.loan));
  await page.locator('.rm-loan').waitFor();
  await page.locator('.rm-deck').waitFor();
  await shots(page, 'room-loft');
  await page.getByRole('button', { name: 'Close' }).click();
  // The bed stands where the deck now is. The eye key turns the loft see-through, and the bed takes a tap.
  const under = page.getByRole('button', { name: 'See under the loft' });
  check('a loft is solid until it is looked under', (await under.getAttribute('aria-pressed')) === 'false' && (await page.locator('.rm-loft[data-see]').count()) === 0);
  await under.click();
  check('the eye key turns the loft see-through', (await under.getAttribute('aria-pressed')) === 'true' && (await page.locator('.rm-loft[data-see]').count()) === 1);
  // The front post stands right before the corkboard (docs/ROOM.md §13): a tap there is still for the board.
  const onBoard = await page.locator('.rm-view button[data-place="board"]').evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  });
  check('and the corkboard takes a tap in its middle, past the post', onBoard);
  const bed = page.getByRole('button', { name: BED, exact: true });
  await bed.click(); // a real tap, through the deck
  check('and what is under it can be picked', (await bed.getAttribute('aria-pressed')) === 'true' && (await page.locator(`nav.rm-dock[aria-label="${BED}"]`).count()) === 1);
  await shots(page, 'room-under-loft');
  await bed.click();
  await under.click();
  check('and solid again on a second tap', (await under.getAttribute('aria-pressed')) === 'false' && (await page.locator('.rm-loft[data-see]').count()) === 0);
  await dock(page, 'Door').click();
  await page.getByRole('button', { name: 'Nobody' }).click();
  check('the room can be shut to everyone', (await until(async () => (await room()).own?.entry, (e) => e === 'nobody')) === 'nobody');
  await page.getByRole('button', { name: 'Close' }).click();
  // The way out is where a thumb is: the first key along the bottom.
  const exitKey = await page.locator('a.rm-leave').evaluate((el) => {
    const box = el.getBoundingClientRect();
    return { left: Math.round(box.left), low: Math.round(window.innerHeight - box.bottom), wide: Math.round(box.width), tall: Math.round(box.height) };
  });
  check('Leave is the bottom left key of the room, thumb-sized', exitKey.left <= 24 && exitKey.low <= 48 && exitKey.wide >= 44 && exitKey.tall >= 44, JSON.stringify(exitKey));
  {
    // ---- First run, left halfway: from the way in, and from every step after it -------------------------
    // On a touch screen with a keyboard that comes up over the page, as an iPhone's does.
    const KEYBOARD = 336;
    const typed = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
    await softKeyboard(typed, KEYBOARD);
    const typedPage = await typed.newPage();
    typedPage.setDefaultTimeout(10000);
    /**
     * A step that is typed into, from the tap on its field to the keyboard put away again. `sees` is what has to
     * stay in view above the keyboard besides the field and the key, all of it.
     */
    const typing = async (name, field, sees = []) => {
      // Some steps open with their field already in hand, the keyboard with it.
      await typedPage.evaluate(() => document.activeElement.blur());
      await keyboardIs(typedPage, 0);
      await sleep(400);
      const fromHere = await typedPage.locator('.st-panel').boundingBox();
      await typedPage.evaluate(() => {
        window.__moved = 0;
        const panel = document.querySelector('.st-panel');
        window.__tops = [];
        const look = () => {
          window.__tops.push(Math.round(panel.getBoundingClientRect().top));
          if (window.__tops.length < 60) requestAnimationFrame(look);
        };
        look();
      });
      await field.tap();
      await keyboardIs(typedPage, KEYBOARD);
      await sleep(600);
      const tops = await typedPage.evaluate(() => window.__tops);
      check(`${name}: the keyboard moves the screen once, one way, with no jump`, (await typedPage.evaluate(() => window.__moved)) === 0 && tops.every((top, i) => i === 0 || (top <= tops[i - 1] + 1 && top >= tops[i - 1] - 90)), tops.filter((top, i) => top !== tops[i - 1]).join(' '));
      const floor = 852 - KEYBOARD;
      const boxes = {};
      for (const [what, on] of [['the field', field], ['the key', typedPage.locator('.st-slide:not([inert]) .st-key').first()], ...sees]) {
        const box = await on.boundingBox();
        boxes[what] = box && [Math.round(box.y), Math.round(box.y + box.height)];
      }
      check(`${name}: with the keyboard up, all there is to see and press is above it`, Object.values(boxes).every((box) => box && box[0] >= 0 && box[1] <= floor), `${JSON.stringify(boxes)} above ${floor}`);
      if (SHOTS) await typedPage.screenshot({ path: `${SHOTS}/start-typing-${name.replaceAll(' ', '-')}.png` });
      // A finger drawn down puts it away, and the screen is as it was.
      const finger = await typed.newCDPSession(typedPage);
      const at = { x: 196, y: Math.round((await typedPage.locator('.st-panel').boundingBox()).y) + 20 };
      await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      for (let i = 1; i <= 5; i += 1) await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...at, y: at.y + i * 16 }] });
      await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await finger.detach();
      await keyboardIs(typedPage, 0);
      await sleep(400);
      const now = await typedPage.locator('.st-panel').boundingBox();
      check(`${name}: a swipe down puts the keyboard away`, (await typedPage.evaluate(() => document.activeElement === document.body)) && Math.abs(now.y - fromHere.y) <= 1, `${Math.round(fromHere.y)} then ${Math.round(now.y)}`);
    };
    await go(typedPage, `${WEB}/signin`);
    await typing('the email', typedPage.getByLabel('University email'));
    await typedPage.getByLabel('University email').fill(`cd${run}@rutgers.edu`);
    const asked = logLength();
    await typedPage.getByRole('button', { name: 'Email me a code' }).click();
    await showing(typedPage, 'Check your email.');
    const digits = await fromLog(asked, /\) code (\d{6})/g);
    // A reload (the app coming back from Mail) keeps the code field, without the address.
    await typedPage.reload();
    check('a reload keeps the code field', await showing(typedPage, 'Check your email.'));
    check('and forgets the address', !(await text(typedPage.locator('.st-panel'))).includes(`cd${run}`) && (await typedPage.getByRole('button', { name: 'Use a different email' }).count()) === 1);
    await typing('the code', typedPage.getByLabel('Six-digit code from the email'), [['the six boxes', typedPage.locator('.st-boxes')]]);
    // Pasted with a space in the middle, as a mail app copies it.
    await typedPage.getByLabel('Six-digit code from the email').fill(`${digits.slice(0, 3)} ${digits.slice(3)}`);
    check('the typed code signs a new account in, and its name comes next', (await showing(typedPage, 'Pick your name')) && new URL(typedPage.url()).pathname === '/start', typedPage.url());
    // The name being typed is read in two places, the field and the sticker by the seat, and so is whose it is.
    await typedPage.locator('#st-handle').fill('nightbus');
    await typing('the name', typedPage.locator('#st-handle'), [['the name on the sticker', typedPage.locator('.st-tag')], ['the hint', typedPage.locator('#st-name-hint')]]);
    // Left there: an account that walks away from first run is brought back to it from the feed.
    await typedPage.goto(`${WEB}/feed`);
    await typedPage.waitForURL(/\/start/);
    check('an account that left first run is brought back to it from the feed', new URL(typedPage.url()).pathname === '/start' && new URL(typedPage.url()).searchParams.get('next') === '/feed', typedPage.url());
    check('and to the step it left, not to the start of it', await showing(typedPage, 'Pick your name'), await title(typedPage));
    // An older account, through first run before a name and a phone were asked for, on a campus that
    // texts: its real answers with those two facts changed. Its name comes first, then its phone.
    const older = async (page) => {
      await page.route('**/api/v1/account', async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const res = await route.fetch();
        return route.fulfill({ response: res, json: { ...(await res.json()), onboarded: true } });
      });
      await page.route('**/api/v1/notifications/preferences', async (route) => {
        const res = await route.fetch();
        const prefs = await res.json();
        return route.fulfill({ response: res, json: { ...prefs, available: true, phone: { ...prefs.phone, verified: false } } });
      });
      await page.goto(`${WEB}/start`);
      await until(() => title(page).catch(() => ''), (t) => t !== '');
      const line = page.locator('.st-along + .ac-sr');
      const shown = `${await title(page)}, ${(await line.count()) ? await text(line) : 'the only step'}`;
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      return shown;
    };
    const unnamed = await older(typedPage);
    check('an older account with no name and no phone is asked its name first', unnamed === 'Pick your name, Step 1 of 2', unnamed);
    await typedPage.goto(`${WEB}/start`);
    await typedPage.locator('#st-handle').waitFor();
    // Until a name is picked the account plays nothing, whatever page asks: the server refuses.
    const early = await typed.request.post(`${WEB}/api/v1/friends/requests`, { data: { handle: me } });
    check('the server refuses a play from an account with no name yet', early.status() === 409 && (await early.json()).error?.details?.reason === 'name_required', `${early.status()}`);
    // An account back for its name alone is done when it has one. The server says no the first time: the name step
    // says so, and the same key asks again.
    const quitter = `q${run}`.slice(0, 20);
    let refusals = 0;
    await typedPage.route('**/api/v1/account', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      return route.fulfill({ response: res, json: { ...(await res.json()), onboarded: true } });
    });
    await typedPage.route('**/api/v1/account/onboarding/complete', (route) => {
      refusals += 1;
      if (refusals === 1) return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Not right now. Try again.' } } });
      return route.fulfill({ json: { onboarded: true, next: '/privacy', granted: 0 } });
    });
    await typedPage.goto(`${WEB}/start`);
    await typedPage.locator('#st-handle').fill(quitter);
    await typedPage.getByRole('button', { name: 'Continue' }).click();
    const refused = await until(() => text(typedPage.locator('.st-step .ac-notice')).catch(() => ''), (t) => t !== '');
    check('first run that will not end says so on the step it ended on', refused !== '' && (await title(typedPage)) === 'Pick your name', refused);
    await typedPage.getByRole('button', { name: 'Continue' }).click();
    check('and the same key tries again', (await typedPage.waitForURL((url) => url.pathname === '/privacy').then(() => true, () => false)) && refusals === 2, `${refusals} tries, ${typedPage.url()}`);
    await typedPage.unrouteAll({ behavior: 'ignoreErrors' });
    // Quit: the app is closed on the class step.
    await typedPage.goto(`${WEB}/start`);
    await typedPage.getByRole('heading', { name: 'Pick your class' }).waitFor();
    await typedPage.close();
    // Opened again, on whatever page: back in first run, on the step they left, and that page is next.
    const again = await typed.newPage();
    again.setDefaultTimeout(10000);
    for (const [path, wanted] of [['/arcade', '/arcade'], ['/you', '/you'], [`/room/${me}`, `/room/${me}`], ['/', '/feed']]) {
      await again.goto(`${WEB}${path}`);
      await again.waitForURL(/\/start/);
      const at = new URL(again.url());
      check(`an account that quit first run is brought back to it from ${path}`, at.pathname === '/start' && at.searchParams.get('next') === wanted, again.url());
    }
    // Quad's own pages do the same, the archive too, which asks for nothing but the account in its corner.
    for (const path of ['/canvas', '/archives']) {
      await again.goto(`${GAME}${path}`);
      const sent = await again.waitForURL(/\/start/).then(() => true, () => false);
      check(`and from Quad's ${path}`, sent && new URL(again.url()).searchParams.get('next') === path, again.url());
    }
    if (new URL(again.url()).pathname !== '/start') await again.goto(`${WEB}/start`);
    await again.getByRole('heading', { name: 'Pick your class' }).waitFor();
    check('on the step where they left, under the name they picked', (await text(again.locator('.st-tag'))) === `@${quitter}`);
    await shots(again, 'start-resumed');
    const named = await older(again);
    check('and once it has a name, its phone and nothing else', named === 'Verify your phone, the only step', named);
    // What stays open: the rules anyone may read, and the settings, where an account is deleted.
    await again.goto(`${WEB}/privacy`);
    await sleep(800);
    check('the privacy page stays open before first run ends', new URL(again.url()).pathname === '/privacy', again.url());
    // The one way out that is not the end: signed out, the way in is waiting.
    await again.goto(`${WEB}/start`);
    await showing(again, 'Pick your class');
    await again.getByRole('button', { name: 'Back' }).click();
    await showing(again, 'Pick your name');
    await again.getByRole('button', { name: 'Sign out' }).click();
    check('signing out of first run leaves a visitor at its first screen', (await opening(again)) && (await again.evaluate(async () => (await fetch('/api/v1/account')).json())).authenticated === false);

    await typed.close();

    const leaver = await browser.newContext({ viewport: SIZES.phone });
    await signInQuietly(leaver, `del${run}`);
    const deletion = await leaver.newPage();

    // ---- Delete a separate account from Settings: typed username, signed out, gone for good ---------------------
    await go(deletion, `${WEB}/settings`);
    const mine = await deletion.evaluate(async () => (await (await fetch('/api/v1/account', { credentials: 'include' })).json()).card.handle);
    await deletion.getByRole('button', { name: 'Delete account', exact: true }).click();
    const last = deletion.getByRole('button', { name: 'Delete my account' });
    check('deleting waits for the username', await last.isDisabled());
    await deletion.getByLabel(/Type your username/).fill('not-me');
    check('a wrong username keeps the key shut', await last.isDisabled());
    await shots(deletion, 'settings-delete');
    await deletion.getByLabel(/Type your username/).fill(mine);
    await last.click();
    await deletion.waitForURL((u) => new URL(u).pathname !== '/settings');
    const after = await deletion.evaluate(async () => (await (await fetch('/api/v1/account', { credentials: 'include' })).json()).authenticated);
    check('deleting the account signs the player out', after === false);
    await leaver.close();

    // ---- Start over, a private test site's key: absent here, and where the server allows it, back to first run ---
    const fresh = await browser.newContext({ viewport: SIZES.phone });
    await signInQuietly(fresh, `ovr${run}`);
    const over = await fresh.newPage();
    await go(over, `${WEB}/settings`);
    await over.getByRole('button', { name: 'Delete account', exact: true }).waitFor();
    check('no Start over on a site that is not a test site', (await over.getByRole('button', { name: 'Start over' }).count()) === 0);
    // The setting is the only thing pretended: the account it wipes and the pages after it are real.
    await over.route('**/api/v1/account', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const answer = await route.fetch();
      const body = await answer.json();
      return route.fulfill({ response: answer, json: body.authenticated ? { ...body, canStartOver: true } : body });
    });
    await over.evaluate(() => {
      localStorage.setItem('ac.start.step', 'room');
      sessionStorage.setItem('ac_arrived', '1');
    });
    await go(over, `${WEB}/settings`);
    await over.getByRole('button', { name: 'Start over' }).click();
    await shots(over, 'settings-start-over');
    await over.getByRole('button', { name: 'Wipe it' }).click();
    await over.waitForURL((u) => new URL(u).pathname === '/start');
    check('starting over opens first run on its first screen', await opening(over), await title(over));
    check('signed out, with nothing remembered', await over.evaluate(async () => (await (await fetch('/api/v1/account')).json()).authenticated === false && localStorage.getItem('ac.start.step') === null));
    await fresh.close();
  }

  const other = await browser.newContext({ viewport: SIZES.phone });
  const holderId = await signInQuietly(other, `rm${run}`);
  const door = await other.newPage();
  await go(door, `${WEB}/room/${me}`);
  await door.locator('.rm-door').waitFor();
  check('a shut room shows a door and nothing of the room', (await door.locator('.rm-view').count()) === 0);
  await shots(door, 'room-shut');

  // ---- A playable moment (docs/MOMENTS.md): another player's winning run, met and ended in the reel ---------
  // The three accounts already here play it: sign-ins have a budget per address, and this suite uses most of it.
  const holder = `rm${run}`;
  // Three rocks, on a run of nine. How a run makes the moment is held by platform-moments.integration.test.ts.
  await sql("INSERT INTO quick_plays(id, tenant_id, user_id, day, moves, at) VALUES ($1, $2, $3, to_char(now(), 'YYYY-MM-DD'), 'rrr', now())", [`hand${run}`, TENANT, holderId]);
  await sql("INSERT INTO moments(id, tenant_id, game, type, owner_user_id, about, facts, expires_at) VALUES ($1, $2, 'quick', 'ghost', $3, $4, '{\"streak\": 9}', now() + interval '1 day')", [`mom${run}`, TENANT, holderId, `hand${run}`]);
  for (const [size, viewport, from] of [['phone', SIZES.phone, playerContext], ['desktop', SIZES.desktop, staffContext]]) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce', storageState: await from.storageState() });
    const reader = (await json(context, '/api/v1/account')).card.handle;
    // A reader the reel has never dealt to meets one of each kind first, so the card comes for certain.
    await sql('DELETE FROM feed_shows s USING "User" u WHERE u.id = s.user_id AND u."publicHandle" = $1', [reader]);
    const reel = await context.newPage();
    reel.on('pageerror', (err) => errors.push(String(err)));
    // Read on its way to the page, so nothing dealt is missed however fast the reel turns.
    const sent = [];
    await reel.route(/\/feed\/mix(\?|$)/, async (route) => {
      const res = await route.fetch();
      sent.push(await res.text());
      await route.fulfill({ response: res });
    });
    await go(reel, `${WEB}/feed`);
    const card = reel.locator('.fd-card[data-kind="moment"]').filter({ hasText: `@${holder}` });
    // The reel asks for more as it is turned, so turn it until the card comes.
    for (let i = 0; i < 20 && (await card.count()) === 0; i += 1) {
      await reel.locator('.fd-card').last().evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
      await sleep(400);
    }
    await card.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    check(`${size}: the reel deals a run another player is on, in the words its numbers earned`, (await text(card.locator('.fd-line'))) === `End @${holder}'s 9-win streak.`, await text(card.locator('.fd-line')));
    // The hand itself, or the way to it. "rrr" alone could be part of somebody's look, which is written in letters.
    const all = sent.join('\n');
    const seen = { dealt: all.includes(`mom${run}`), moves: all.includes('"rrr"'), hand: all.includes(`hand${run}`) };
    check(`${size}: the hand to meet is not sent with the card`, seen.dealt && !seen.moves && !seen.hand, JSON.stringify(seen));
    await shots(reel, `moment-${size}`);
    const moves = size === 'phone' ? 'Paper' : 'Scissors';
    for (let i = 0; i < 3; i += 1) await card.getByRole('button', { name: moves, exact: true }).click();
    await card.getByRole('button', { name: 'Throw', exact: true }).click();
    await card.locator('.fx-met').waitFor();
    const said = await text(card.locator('.fd-line'));
    check(`${size}: the try is judged against the hand really locked, and says how it went`, size === 'phone' ? said === `You ended @${holder}'s streak.` : said === `@${holder} holds.`, said);
    await shots(reel, `moment-${size}-played`);
    if (size === 'phone') {
      // The one who won has a run: its sticker is pinned to the reel, which is a narrow column on a wide screen.
      for (const [name, at] of [['desktop', SIZES.desktop], ['phone', SIZES.phone]]) {
        await reel.setViewportSize(at);
        await sleep(300);
        const [run, column] = [await reel.locator('.fx-run').boundingBox(), await reel.locator('.fd').boundingBox()];
        const on = run !== null && column !== null && run.x >= column.x && run.x + run.width <= column.x + column.width && run.y >= column.y;
        check(`the run's sticker is on the reel (${name})`, on, JSON.stringify({ run, column }));
      }
    }
    const [row] = await sql('SELECT t.outcome FROM moment_tries t JOIN "User" u ON u.id = t.user_id WHERE t.moment_id = $1 AND u."publicHandle" = $2', [`mom${run}`, reader]);
    check(`${size}: the try is stored as it was told`, row?.outcome === (size === 'phone' ? 'beat' : 'missed'), row?.outcome);
    check(`${size}: a second try is refused`, (await context.request.post(`${WEB}/api/v1/moments/mom${run}/try`, { data: { moves: ['paper', 'paper', 'paper'] } })).status() === 404);
    await context.close();
    // Losing a hand ends the run in the game; the second reader meets the same one, so it is put back.
    await sql('UPDATE moments SET ended_at = NULL WHERE id = $1', [`mom${run}`]);
  }
  // A moment played in its own game: the key takes the try first, and leaves only once it is stored.
  {
    const context = await browser.newContext({ viewport: SIZES.phone, reducedMotion: 'reduce', storageState: await playerContext.storageState() });
    const reel = await context.newPage();
    reel.on('pageerror', (err) => errors.push(String(err)));
    await reel.route('**/api/v1/feed/mix**', (route) => route.request().method() !== 'GET' ? route.fulfill({ status: 204 }) : route.fulfill({ json: { cards: [{ id: `day${run}`, slot: 0, kind: 'moment', moment: `day${run}`, game: 'daily', type: 'beat', owner: { handle: holder, look: '15002105000010id00100d000011ad0b110b003' }, facts: { score: 1 }, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: {} }], next: null, opensAt: null } }));
    let refuse = true;
    await reel.route('**/api/v1/moments/*/try', (route) => (refuse ? route.fulfill({ status: 429, json: { error: { message: 'Too fast. Wait a moment.' } } }) : route.fulfill({ json: { outcome: 'open', tally: { tried: 0, beat: 0 } } })));
    await go(reel, `${WEB}/feed`);
    const card = reel.locator('.fd-card[data-kind="moment"]');
    for (let i = 0; i < 20 && (await card.count()) === 0; i += 1) {
      await reel.locator('.fd-card').last().evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
      await sleep(400);
    }
    await card.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    await card.locator('.fd-key').click();
    await card.locator('.fd-line[role="status"]').waitFor();
    check('a try that was not stored says so and keeps the reader on the card', (await text(card.locator('.fd-line'))) === 'Too fast. Wait a moment.' && new URL(reel.url()).pathname === '/feed', reel.url());
    refuse = false;
    await card.locator('.fd-key').click();
    await reel.waitForURL('**/daily');
    check('once it is stored the key opens the game', new URL(reel.url()).pathname === '/daily');
    await context.close();
  }
  await go(door, `${WEB}/feed`);
  const told = door.locator('.fd-card[data-kind="held"]');
  await told.waitFor();
  check('the player hears who went for theirs', (await text(told.locator('.fd-line'))) === '2 players went for yours. 1 beat it.', await text(told.locator('.fd-line')));
  await other.close();

  // ---- Scores and achievements --------------------------------------------------------------------------
  await go(page, `${WEB}/scores`);
  await page.getByRole('button', { name: 'Achievement points' }).click().catch(() => page.getByRole('link', { name: 'Achievement points' }).click());
  check('the achievement board ranks the player', (await until(() => page.locator('main').innerText(), (t) => t.includes(me))).includes(me));
  await shots(page, 'scores');
  await go(page, `${WEB}/achievements`);
  const unlocked = await page.locator('main').innerText();
  check('setting up and a first friend are unlocked', /UNLOCKED\s*\n?\s*([2-9]|\d\d) of/i.test(unlocked), unlocked.slice(0, 120));
  await shots(page, 'achievements');
  // An unlock flashes over whatever screen the player is on, once, and is gone by itself (docs/FRONTEND.md §9c-3).
  await page.locator('.yay').first().waitFor({ state: 'detached', timeout: 6000 }).catch(() => {});
  const [{ id: meId }] = await sql('SELECT id FROM "User" WHERE email = $1', [`${me}@rutgers.edu`]);
  await sql("INSERT INTO notifications(id, user_id, type, data) VALUES ($1, $2, 'achievement', $3)", [`e2e${run}yay`, meId, JSON.stringify({ name: `Night Owl ${run}`, tickets: 25 })]);
  // The iPhone app's side of the bridge, stood in for: what the page asks the phone to do is written down.
  await page.evaluate(() => {
    window.asked = [];
    window.webkit = { messageHandlers: { afterclass: { postMessage: async (m) => void window.asked.push(m) } } };
    window.dispatchEvent(new Event('focus'));
  });
  const flash = page.locator(`.yay[data-cheer="e2e${run}yay"]`);
  await flash.waitFor({ timeout: 5000 }).catch(() => {});
  const said = (await flash.count()) === 1 ? await flash.innerText() : '';
  check('an unlock flashes over the screen with its name and what it paid', said.includes(`Night Owl ${run}`) && /achievement unlocked/i.test(said) && said.includes('+25'), said);
  const wins = (await page.evaluate(() => window.asked)).filter((m) => m.do === 'feel' && m.kind === 'win').length;
  check('the iPhone app is asked for one win it can be felt by', wins === 1, String(wins));
  await page.evaluate(() => delete window.webkit);
  check('the flash takes no tap: the page under it still answers', (await flash.count()) === 0 || (await flash.evaluate((el) => getComputedStyle(el).pointerEvents)) === 'none');
  if (SHOTS && (await flash.count()) === 1) {
    await sleep(600);
    await page.screenshot({ path: `${SHOTS}/achievement-flash-phone.png` });
  }
  await flash.waitFor({ state: 'detached', timeout: 4000 }).catch(() => {});
  check('the flash is gone by itself inside two seconds or so', (await flash.count()) === 0);
  // A new page knows nothing of the last one but the mark kept on the device: still unread, and not flashed again.
  const inboxRead = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/notifications', { timeout: 8000 }).then(() => true, () => false);
  await page.reload();
  check('a reload reads the unread unlocks again', await inboxRead);
  await sleep(700);
  check('the same unlock is never flashed twice', (await page.locator('.yay').count()) === 0);

  // Another account signs in from a second tab: the screen left open here asks again as them, and never
  // goes on showing the last player's things (docs/FRONTEND.md §9c-2).
  const shared = await browser.newContext({ viewport: SIZES.phone, storageState: await playerContext.storageState() });
  const left = await shared.newPage();
  left.on('pageerror', (err) => errors.push(String(err)));
  left.setDefaultTimeout(10000);
  await go(left, `${WEB}/achievements`);
  await left.locator('main').getByText(/unlocked/i).first().waitFor();
  await shared.clearCookies();
  await shared.addCookies(await staffContext.cookies());
  const askedAgain = left.waitForRequest((r) => new URL(r.url()).pathname === '/api/v1/achievements', { timeout: 8000 }).then(() => true, () => false);
  await left.evaluate(() => window.dispatchEvent(new Event('focus')));
  check('a screen left open asks again when another account signs in', await askedAgain);
  await shared.close();

  // ---- The inbox -------------------------------------------------------------------------------------
  await go(staff, `${WEB}/notifications`);
  const inbox = await staff.locator('main').innerText();
  check('the inbox has the friend request, the game invite, the guild invite and a reward', inbox.includes(`@${me} wants to be`) && inbox.includes(`@${me} invited you to play QUAD`) && inbox.includes(`@${me} invited you to Night ${run}`) && inbox.includes('Achievement unlocked'), inbox.slice(0, 300));
  await shots(staff, 'notifications');

  // ---- Events: a free event set up by staff, entered and withdrawn -------------------------------------
  const now = Date.now();
  const iso = (ms) => new Date(now + ms).toISOString();
  const made = await staffContext.request.post(`${WEB}/api/v1/staff/events`, {
    data: { title: `Pixel Sprint ${run}`, description: 'Most pixels placed in an hour.', format: 'leaderboard', entryKind: 'solo', gameId: 'quad', registrationOpensAt: iso(-60000), registrationClosesAt: iso(3600000), startsAt: iso(3600000), endsAt: iso(7200000), prizes: [{ rank: 1, tickets: 100 }] },
  });
  const event = await made.json();
  const slug = event.slug ?? event.event?.slug;
  check('staff set up a free event', made.ok(), `${made.status()} ${JSON.stringify(event).slice(0, 120)}`);
  const published = await staffContext.request.post(`${WEB}/api/v1/staff/events/${slug}/publish`, { data: {} });
  check('and publish it', published.ok(), String(published.status()));
  const paid = await staffContext.request.post(`${WEB}/api/v1/staff/events`, { data: { title: 'Paid entry', description: 'x', format: 'leaderboard', entryKind: 'solo', gameId: 'quad', entryFeeCents: 500 } });
  check('a paid event is refused', paid.status() === 422, String(paid.status()));
  await go(page, `${WEB}/events`);
  check('the event is on the board', (await page.locator('main').innerText()).includes(`Pixel Sprint ${run}`));
  await shots(page, 'events');
  await go(page, `${WEB}/events/${slug}`);
  await page.locator('.ev-enter').click();
  await page.getByRole('button', { name: 'Withdraw' }).waitFor();
  const viewer = async () => { const e = await json(playerContext, `/api/v1/events/${slug}`); return (e.event ?? e).viewer; };
  check('the player enters', (await viewer())?.canWithdraw === true);
  await shots(page, 'event-entered');
  await page.getByRole('button', { name: 'Withdraw' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Withdraw' }).click();
  await page.locator('.ev-enter').waitFor();
  check('and withdraws', (await viewer())?.canEnter === true);

  // ---- Workshop: a small drawing, approved by staff ---------------------------------------------------
  await go(page, `${WEB}/workshop`);
  const bench = page.locator('[role="application"]');
  const box = await bench.boundingBox();
  for (const [x, y] of [[5, 5], [6, 5], [9, 5], [10, 5], [5, 10], [6, 11], [7, 11], [8, 11], [9, 11], [10, 10]]) {
    await page.mouse.click(box.x + ((x + 0.5) * box.width) / 16, box.y + ((y + 0.5) * box.height) / 16);
  }
  const itemName = `Smile ${run}`;
  await page.getByLabel('Name').fill(itemName);
  await page.getByLabel('Price in tickets').fill('100');
  await shots(page, 'workshop-drawn');
  await page.getByRole('button', { name: 'Send to staff' }).click();
  await page.locator('main', { hasText: itemName }).locator('.ws-sent, li, article', { hasText: itemName }).first().waitFor();
  check('the drawing is sent to staff', true);
  await go(staff, `${WEB}/admin/workshop`);
  const row = staff.locator('li, article', { hasText: itemName }).last();
  await row.getByRole('button', { name: 'Approve' }).click();
  await staff.locator('dialog[open]').getByRole('button', { name: 'Approve' }).click();
  const onSale = await until(async () => (await json(playerContext, '/api/v1/shop')).items.some((i) => i.name === itemName), (v) => v);
  check('staff approve it and the shop sells it', onSale);
  await shots(staff, 'desk-workshop');

  // ---- The staff desk and its rooms ------------------------------------------------------------------------
  await go(staff, `${WEB}/admin`);
  const doors = await staff.locator('.ad-door').allInnerTexts();
  check('the desk has its rooms, Crews and the Quad rules door among them', doors.some((d) => d.includes('Crews')) && doors.some((d) => d.includes('Quad rules')), doors.length + ' doors');
  await shots(staff, 'desk');
  for (const room of ['reports', 'guilds', 'events', 'tickets', 'scores', 'schools', 'texts', 'activity']) {
    await go(staff, `${WEB}/admin/${room}`);
    check(`desk room ${room} opens`, (await staff.locator('main h1').count()) > 0 && !(await staff.locator('main').innerText()).includes('do not have permission'));
    await shots(staff, `desk-${room}`);
  }
  await go(staff, `${WEB}/admin`);
  await staff.locator('.ad-door', { hasText: 'Quad rules' }).click();
  await staff.getByRole('heading', { name: 'Game controls' }).waitFor();
  check('the Quad rules door opens the game controls on the Quad host', new URL(staff.url()).host.startsWith('quad.'), staff.url());
  await shots(staff, 'desk-quad-rules');
  await go(page, `${WEB}/admin`);
  check('a player is kept out of the desk', (await page.locator('.ad-door').count()) === 0);
  check('and the staff API refuses them', (await playerContext.request.get(`${WEB}/api/v1/staff/reports`)).status() === 403);

  // ---- Add your school: the counts are the server's ------------------------------------------------------
  await go(page, `${WEB}/schools`);
  await page.getByLabel('Find your school').fill('Princeton');
  await page.locator('#ac-school-results a', { hasText: 'Princeton' }).first().click();
  await page.waitForURL(/\/schools\/[^/]+$/);
  const schoolUrl = page.url();
  const schoolPath = `/api/v1/schools/${schoolUrl.split('/').pop()}`;
  const tally = () => text(page.locator('.ac-tally strong'));
  const count = async () => { const s = await json(playerContext, schoolPath); return (s.school ?? s).count; };
  const counted = await count();
  check('the school page shows the server count', (await tally()) === String(counted), `${await tally()} vs ${counted}`);
  await shots(page, 'school');
  const asked = logLength();
  await page.getByLabel('University email').fill(`asker${run}@princeton.edu`);
  await page.getByRole('button', { name: 'Count me in' }).click();
  await page.getByText('We sent a link to confirm your address').waitFor();
  check('asking does not count anyone until the address is confirmed', (await count()) === counted);
  await shots(page, 'school-asked');
  const link = await fromLog(asked, /(\/schools\/confirm\?\S+)/g);
  await go(page, `${WEB}${link}`);
  await page.getByRole('button', { name: 'Count me in' }).click();
  await page.getByRole('heading', { name: "You're counted" }).waitFor();
  check('a confirmed address counts once, on the server', (await count()) === counted + 1);
  await go(page, schoolUrl);
  check('and the page shows what the server counted', (await until(tally, (t) => t === String(counted + 1))) === String(counted + 1));

  // Somebody new, who has opened no game yet: each one introduces itself to them, below, where the run has it on.
  const newcomerContext = await browser.newContext({ viewport: SIZES.phone });
  const newcomer = await newcomerContext.newPage();
  // ---- The daily game: a visitor plays a whole game before signing in -----------------------------------
  const dailyOpen = (await playerContext.request.get(`${WEB}/api/v1/daily?campus=rutgers`)).status() !== 404;
  if (!dailyOpen) {
    check('the daily game is on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"daily":{"enabled":true}} on the API and the web app');
  } else {
    // A day's worth of approved prompts (four facts and an opinion), each with one listed answer, so
    // today has a game whatever ran before.
    for (let i = 1; i <= 5; i += 1) {
      await sql("INSERT INTO daily_prompts(id, tenant_id, kind, text, status, approved_at) VALUES ($1, $2, $3, $4, 'approved', now() - make_interval(mins => $5))", [`e2e${run}p${i}`, TENANT, i === 5 ? 'opinion' : 'fact', `Browser check prompt ${i}: say "alpha".`, 10 - i]);
      await sql('INSERT INTO daily_answers(id, prompt_id, label, aliases) VALUES ($1, $2, $3, $4)', [`e2e${run}a${i}`, `e2e${run}p${i}`, 'Alpha', ['alpha']]);
    }
    const guestContext = await browser.newContext({ viewport: SIZES.phone });
    const guest = await guestContext.newPage();
    guest.on('pageerror', (err) => errors.push(String(err)));
    guest.setDefaultTimeout(10000);
    // The visitor arrives by the link a shared result carries.
    const fromShare = async () => Number((await sql("SELECT coalesce(sum(n), 0)::int AS n FROM daily_counters WHERE metric = 'daily_source' AND key = 'daily/share' AND tenant_id = $1", [TENANT]))[0].n);
    const sharedBefore = await fromShare();
    await go(guest, `${WEB}/daily?campus=rutgers&utm_source=daily&utm_medium=share`);
    await guest.getByRole('button', { name: 'Start' }).waitFor();
    check('the campaign tags are taken off the address once the arrival is counted', (await until(() => guest.url(), (u) => !u.includes('utm_'))).endsWith('/daily?campus=rutgers'), guest.url());
    check('the daily game opens on its artwork, with one main heading', (await guest.locator('.daily-scene').count()) === 1 && (await guest.locator('h1').count()) === 1);
    await shots(guest, 'daily-start');
    await guest.getByRole('button', { name: 'Start' }).click();
    await guest.getByLabel('Prompt 1 of 5').waitFor();
    check('a game begun from a shared result is counted as one, once', (await until(fromShare, (n) => n === sharedBefore + 1)) === sharedBefore + 1);
    for (let i = 1; i <= 5; i += 1) {
      await guest.getByLabel(`Prompt ${i} of 5`).waitFor();
      if (i === 1) await shots(guest, 'daily-prompt');
      await guest.getByLabel('Your answer').fill(i === 5 ? 'something nobody listed' : 'alpha');
      await guest.keyboard.press('Enter');
    }
    await guest.locator('.daily-total').waitFor();
    const state = await json(guestContext, `/api/v1/daily?campus=rutgers&guest=${await guest.evaluate(() => window.localStorage.getItem('daily:guest:rutgers'))}`);
    check('a guest finishes a game and sees the score the server holds', state.status === 'done' && (await text(guest.locator('.daily-total strong'))) === String(state.result.score), `${state.status} ${state.result?.score}`);
    check('the result has a tile per prompt, and the unlisted answer scores nothing', (await guest.locator('.daily-tiles li').count()) === 5 && (await text(guest.locator('.daily-tiles li').nth(4))) === '0');
    await shots(guest, 'daily-done');
    await guest.reload();
    await guest.locator('.daily-total').waitFor();
    check('the result is still there after a reload', (await text(guest.locator('.daily-total strong'))) === String(state.result.score));
    await unfurls(guestContext, `${WEB}/daily?campus=rutgers`);
    await guestContext.close();

    // The arcade's key for today's game answers for whoever is signed in now. Somebody else signing in from
    // another tab is stood in for here by changing what the server says about the player and their game.
    const shared = await playerContext.newPage();
    let someoneElse = false;
    await shared.route('**/api/v1/account', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (someoneElse) body.card.handle = `other_${run}`;
      await route.fulfill({ response, json: body });
    });
    await shared.route('**/api/v1/daily', (route) => route.fulfill({ json: { status: someoneElse ? 'ready' : 'done', closesAt: new Date(Date.now() + 36e5).toISOString() } }));
    await go(shared, `${WEB}/arcade`);
    const dailyKey = () => text(shared.locator('.ac-daily-play, .ac-daily-note'));
    check("the arcade's key for a finished daily says Results", (await until(dailyKey, (t) => t === 'Results')) === 'Results', await dailyKey());
    someoneElse = true;
    await shared.evaluate(() => window.dispatchEvent(new Event('focus')));
    check('and says Play again when somebody else signs in from another tab', (await until(dailyKey, (t) => t === 'Play', 4000)) === 'Play', await dailyKey());
    await shared.close();

    // The same game from the feed is played over the card its key is on (docs/DAILY.md, The page).
    const hereContext = await browser.newContext({ viewport: SIZES.phone });
    const here = await hereContext.newPage();
    here.on('pageerror', (err) => errors.push(String(err)));
    here.setDefaultTimeout(10000);
    // A slow answer: the card that waits is the card that lands, in the same place and size.
    await here.route('**/api/v1/feed?*', async (route) => (await sleep(1200), route.continue()));
    await here.goto(`${WEB}/feed?campus=rutgers`, { waitUntil: 'commit' });
    const boxOf = (sel) => here.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return [r.top, r.height, el.querySelector('.fd-scene').getBoundingClientRect().height].map(Math.round); });
    await here.locator('.fd-card[data-kind="waiting"]').waitFor();
    // The page puts a card of its own in the server's place as it wakes up. One measured in that very moment is off
    // the page and has no size, so it is measured again.
    const early = await until(() => boxOf('.fd-card[data-kind="waiting"]'), ([, height]) => height > 0, 1000);
    await here.locator('.fd-card[data-kind="today"]').waitFor();
    const landed = await boxOf('.fd-card[data-kind="today"]');
    check('the feed lands in the card that was waiting: nothing grows or jumps', early.every((v, i) => Math.abs(v - landed[i]) <= 3), `${early} then ${landed}`);
    await here.unroute('**/api/v1/feed?*');
    const key = here.locator('.fd-card[data-kind="today"] .fd-key');
    await key.waitFor();
    await shots(here, 'feed-today');
    const from = here.url();
    await key.click();
    const box = here.locator('dialog.daily-here');
    await box.getByLabel('Prompt 1 of 5').waitFor();
    check('one press plays today\'s game right there: the first prompt, no other page and no second Start', here.url() === from && (await here.getByRole('button', { name: 'Start' }).count()) === 0, here.url());
    check('the answer box already has the keyboard', (await until(() => here.evaluate(() => document.activeElement?.id), (id) => id === 'daily-answer')) === 'daily-answer');
    const fits = await box.evaluate((el) => ({ wide: el.scrollWidth <= el.clientWidth, w: el.clientWidth === window.innerWidth, h: el.clientHeight === window.innerHeight, over: el.scrollHeight - el.clientHeight }));
    check('the game fills the screen and nothing of it hangs off', fits.wide && fits.w && fits.h && fits.over <= 0, JSON.stringify(fits));
    await shots(here, 'daily-here-prompt');
    await box.getByLabel('Your answer').fill('alpha');
    await here.keyboard.press('Enter');
    await box.getByLabel('Prompt 2 of 5').waitFor();
    check('the next prompt keeps the keyboard', (await until(() => here.evaluate(() => document.activeElement?.id), (id) => id === 'daily-answer')) === 'daily-answer');
    await here.goBack();
    await box.waitFor({ state: 'detached' });
    check('going back leaves the game and not the feed, and the key says there is one to go back to', here.url() === from && (await text(key)) === 'Keep going', `${here.url()} ${await text(key)}`);
    await key.click();
    await box.getByLabel('Prompt 2 of 5').waitFor();
    for (let i = 2; i <= 5; i += 1) {
      await box.getByLabel(`Prompt ${i} of 5`).waitFor();
      await box.getByLabel('Your answer').fill('alpha');
      await here.keyboard.press('Enter');
    }
    await box.locator('.daily-total').waitFor();
    await shots(here, 'daily-here-done');
    const scored = await text(box.locator('.daily-total strong'));
    await box.getByRole('button', { name: 'Close' }).click();
    await box.waitFor({ state: 'detached' });
    check('closing it is the feed again, with the card done and its score', here.url() === from && (await text(here.locator('.fd-card[data-kind="today"] .fd-sub'))).startsWith(`${scored} so far`), await text(here.locator('.fd-card[data-kind="today"]')));
    await hereContext.close();

    // ---- Each game says what it is at its own door, once (docs/FRONTEND.md §9b-3) --------------------------
    await signInQuietly(newcomerContext, `new${run}`);
    newcomer.on('pageerror', (err) => errors.push(String(err)));
    newcomer.setDefaultTimeout(10000);
    for (const id of ['rps', 'squirrels', 'bus']) await introduces(newcomer, id);
    // Today's game, pressed on the feed: its cards come before its clock, and their last key is the start.
    await go(newcomer, `${WEB}/feed`);
    const today = newcomer.locator('.fd-card[data-kind="today"] .fd-key');
    await today.waitFor();
    const feedAt = newcomer.url();
    await today.click();
    const intro = newcomer.locator('dialog.ht[open]');
    await intro.waitFor();
    const begunYet = async () => (await json(newcomerContext, '/api/v1/daily')).status;
    check("a first daily opens on how it works, over the feed, and no clock is running", (await intro.getAttribute('aria-label')) === 'How Daily works' && newcomer.url() === feedAt && (await begunYet()) === 'ready', await begunYet());
    const five = await turnThrough(intro, { stay: true });
    const numbers = await json(newcomerContext, '/api/v1/daily');
    check('its three cards say the numbers the server plays by, all of each on a small phone', five.total === 3 && five.cut.length === 0 && [`${numbers.prompts} prompts`, `${numbers.seconds} seconds`].every((n) => five.said.includes(n)), `${five.said} ${five.cut.join(', ')}`);
    await intro.getByRole('button', { name: 'Play', exact: true }).click();
    await newcomer.locator('dialog.daily-here').getByLabel('Prompt 1 of 5').waitFor();
    check('"Play" on the last card is the start: the first prompt, with the keyboard, on the same screen', (await until(() => newcomer.evaluate(() => document.activeElement?.id), (id) => id === 'daily-answer')) === 'daily-answer' && newcomer.url() === feedAt && (await intro.count()) === 0);
    await newcomer.goBack();
    await newcomer.locator('dialog.daily-here').waitFor({ state: 'detached' });
  }

  // ---- The installed app: a manifest whose icons answer, and the service worker (docs/FRONTEND.md §9g) ----
  const manifestRes = await playerContext.request.get(`${WEB}/manifest.webmanifest`);
  const manifest = manifestRes.status() === 200 ? await manifestRes.json() : {};
  check('the site has a web app manifest that opens full screen from the Home Screen', manifest.display === 'standalone' && manifest.scope === '/' && manifest.start_url?.startsWith('/'), `${manifestRes.status()} ${manifest.display}`);
  const icons = await Promise.all((manifest.icons ?? []).map(async (icon) => ({ icon, res: await playerContext.request.get(`${WEB}${icon.src}`) })));
  check('every manifest icon answers a PNG, one of them maskable', icons.length >= 3 && icons.every(({ res }) => res.status() === 200 && res.headers()['content-type'] === 'image/png') && icons.some(({ icon }) => icon.purpose === 'maskable'), icons.map(({ icon, res }) => `${icon.src} ${res.status()}`).join(', '));
  check('the homepage links the manifest', /<link rel="manifest" href="\/manifest\.webmanifest"/.test(await (await playerContext.request.get(`${WEB}/`)).text()));
  const worker = await playerContext.request.get(`${WEB}/sw.js`);
  check('the service worker is served as a script', worker.status() === 200 && /javascript/.test(worker.headers()['content-type'] ?? ''), `${worker.status()} ${worker.headers()['content-type']}`);

  // ---- Push (docs/NOTIFICATIONS.md §14): asked only after a first result, on in one tap, off in one tap ----
  const pushBefore = await json(playerContext, '/api/v1/push');
  if (!pushBefore.available || !dailyOpen) {
    check('push and the daily game are on for this run', !process.env.E2E_REQUIRE_PUSH, 'set PUSH_DEV_LOG=1 on the API, and turn the daily game on');
  } else {
    const device = { endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${run}`, keys: { p256dh: `B${'A'.repeat(86)}`, auth: 'A'.repeat(22) } };
    check('a player with no result yet is not asked, and the server refuses a subscription', pushBefore.earned === false && pushBefore.on === false && (await playerContext.request.post(`${WEB}/api/v1/push`, { data: device })).status() === 409);
    await playerContext.request.post(`${WEB}/api/v1/daily/start`, { data: {} });
    for (let i = 1; i <= 5; i += 1) await playerContext.request.post(`${WEB}/api/v1/daily/answer`, { data: { position: i, text: 'alpha' } });
    // A headless browser refuses notifications and has no push service to subscribe with, so the
    // browser's answer and the subscription are stood in for. Everything else is real: the worker's
    // registration under the page's policy, the request and what the server keeps.
    const result = await playerContext.newPage();
    result.on('pageerror', (err) => errors.push(String(err)));
    result.setDefaultTimeout(10000);
    await result.addInitScript((made) => {
      if (!window.PushManager || !window.Notification) return;
      let permission = 'default';
      Object.defineProperty(window.Notification, 'permission', { get: () => permission });
      window.Notification.requestPermission = async () => (permission = 'granted');
      // Kept across page loads the way a browser keeps a subscription.
      const KEPT = 'e2e-push-kept';
      const subscription = { endpoint: made.endpoint, toJSON: () => made, unsubscribe: async () => (window.sessionStorage.removeItem(KEPT), true) };
      window.PushManager.prototype.subscribe = async () => (window.sessionStorage.setItem(KEPT, '1'), subscription);
      window.PushManager.prototype.getSubscription = async () => (window.sessionStorage.getItem(KEPT) ? subscription : null);
    }, device);
    await go(result, `${WEB}/daily`);
    const ask = result.locator('.pw-ask--key');
    await ask.waitFor();
    check('a finished game offers push with one key and one line that says what it sends', (await result.locator('.pw-ask').count()) === 1 && (await text(ask)).startsWith('Tell me when my score settles.'), await text(ask));
    await shots(result, 'daily-push-ask');
    // The arcade's tile opens it over the arcade too, on the result of a game that is done.
    await go(result, `${WEB}/arcade`);
    await result.locator('a.ac-daily').click();
    await result.locator('dialog.daily-here .daily-total').waitFor();
    check('the arcade opens today\'s game over itself', new URL(result.url()).pathname === '/arcade', result.url());
    await result.keyboard.press('Escape');
    await result.locator('dialog.daily-here').waitFor({ state: 'detached' });
    check('and Escape closes it on the arcade', new URL(result.url()).pathname === '/arcade', result.url());
    await go(result, `${WEB}/daily`);
    await ask.waitFor();
    await ask.click();
    await result.locator('.pw-ask--on').waitFor();
    const kept = await sql('SELECT s.endpoint FROM push_subscriptions s JOIN "User" u ON u.id = s.user_id WHERE u.email = $1', [email]);
    check('one tap turns it on: the server keeps this browser, and the worker is registered', kept.length === 1 && kept[0].endpoint === device.endpoint && (await result.evaluate(async () => (await navigator.serviceWorker.getRegistration('/'))?.active?.scriptURL ?? '')).endsWith('/sw.js'), JSON.stringify(kept));
    // Somebody else signs in while the page is asking again: the last player's answer, landing late, is not shown.
    const mine = await json(playerContext, '/api/v1/daily');
    let dailyAsks = 0;
    await result.route((url) => url.pathname === '/api/v1/account', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.card.handle = `other_${run}`;
      await route.fulfill({ response, json: body });
    });
    await result.route((url) => url.pathname === '/api/v1/daily', async (route) => {
      dailyAsks += 1;
      if (dailyAsks > 1) return route.fulfill({ json: { ...mine, status: 'ready', result: null, prompt: null } });
      await sleep(1500);
      return route.fulfill({ json: mine }).catch(() => {});
    });
    await result.evaluate(() => window.dispatchEvent(new Event('focus')));
    await result.getByRole('button', { name: 'Start', exact: true }).waitFor({ timeout: 5000 }).catch(() => {});
    await sleep(2000);
    check("a late answer for the last player never lands on the next one's game", dailyAsks >= 2 && (await result.getByRole('button', { name: 'Start', exact: true }).count()) === 1, `${dailyAsks} asks`);
    await result.unrouteAll({ behavior: 'ignoreErrors' });
    await go(result, `${WEB}/daily`);
    // The same page left open past midnight: coming back to it opens the new day's game, and a game in play is left alone.
    const nextDay = { ...(await json(playerContext, '/api/v1/daily')), status: 'ready', result: null, prompt: null, day: '2099-01-01' };
    let asks = 0;
    const isDaily = (url) => url.pathname === '/api/v1/daily';
    await result.route(isDaily, (route) => ((asks += 1), route.fulfill({ json: nextDay })));
    const settled = result.waitForRequest((r) => new URL(r.url()).pathname === '/api/v1/daily/days/latest', { timeout: 5000 }).then(() => true, () => false);
    await result.evaluate(() => window.dispatchEvent(new Event('focus')));
    const startKey = result.getByRole('button', { name: 'Start', exact: true });
    await startKey.waitFor({ timeout: 5000 }).catch(() => {});
    check('a daily page left open overnight opens the new game when the player comes back', (await startKey.count()) === 1);
    check('and asks again for the day that has just settled', await settled);
    await result.route((url) => url.pathname === '/api/v1/daily/start', (route) => route.fulfill({ json: { ...nextDay, status: 'playing', prompt: { position: 1, of: 5, text: 'Name a letter', kind: 'fact', seconds: 10, deadline: new Date(Date.now() + 9000).toISOString() } } }));
    await startKey.click();
    await result.locator('.daily-prompt').waitFor({ timeout: 5000 }).catch(() => {});
    asks = 0;
    await result.evaluate(() => window.dispatchEvent(new Event('focus')));
    await sleep(700);
    check('and coming back in the middle of a prompt loads nothing over it', asks === 0 && (await result.locator('.daily-prompt').count()) === 1, `${asks} reloads`);
    await result.unrouteAll({ behavior: 'ignoreErrors' });
    await go(result, `${WEB}/settings`);
    const pushSwitch = result.getByLabel(/Tell me when my daily score settles/);
    await pushSwitch.waitFor();
    check('Settings shows the switch on', await pushSwitch.isChecked());
    await pushSwitch.click();
    await result.getByText('Off on every device.').waitFor();
    check('one tap in Settings turns it off everywhere', (await sql('SELECT 1 FROM push_subscriptions s JOIN "User" u ON u.id = s.user_id WHERE u.email = $1', [email])).length === 0 && !(await pushSwitch.isChecked()));
    await shots(result, 'settings-push');
    await result.close();
  }

  // ---- Drops: staff make a code and its sticker, a player scans it and claims once ---------------------------
  await go(staff, `${WEB}/admin/drops`);
  await staff.getByLabel('Name on the sticker').fill(`Browser drop ${run}`);
  await staff.getByLabel('Where it is').fill('The table by the door');
  const given = (await json(staffContext, '/api/v1/staff/drops')).items[0];
  await staff.getByLabel(/Item it gives/).selectOption(given.id);
  await staff.getByRole('button', { name: 'Make the code' }).click();
  const sticker = staff.locator('.dd-drop', { hasText: `Browser drop ${run}` });
  await sticker.waitFor();
  const dropMade = (await json(staffContext, '/api/v1/staff/drops')).drops.find((d) => d.name === `Browser drop ${run}`);
  check('a new drop shows as a sticker with a QR code and its code in letters', (await sticker.locator('svg.ac-qr').count()) === 1 && (await text(sticker.locator('.dd-sticker-letters span'))).replace(/\s/g, '').toLowerCase() === dropMade.code, dropMade.code);
  await shots(staff, 'desk-drops');
  // A scan opens a new tab, which is when a visit is counted and its tags come off the address.
  const scan = await playerContext.newPage();
  scan.on('pageerror', (err) => errors.push(String(err)));
  scan.setDefaultTimeout(10000);
  await go(scan, `${WEB}/d/${dropMade.code}?utm_source=qr&utm_medium=sticker&utm_campaign=${dropMade.code}`);
  await scan.getByRole('button', { name: 'Claim' }).waitFor();
  check('the scan page is the item, with one main heading and no tags left in the address', (await scan.locator('.drop-item').count()) === 1 && (await scan.locator('h1').count()) === 1 && !(await until(async () => scan.url(), (u) => !u.includes('utm_'))).includes('utm_'), scan.url());
  await shots(scan, 'drop-live');
  await scan.getByRole('button', { name: 'Claim' }).click();
  await scan.locator('.drop-yours').waitFor();
  const dropMine = await json(playerContext, `/api/v1/drops/${dropMade.code}`);
  check('claiming once gives the item, and the page shows the count the server holds', dropMine.mine !== null && dropMine.claimed === 1 && (await text(scan.locator('.drop-stamp span'))) === '1 claimed', JSON.stringify({ mine: dropMine.mine, claimed: dropMine.claimed }));
  check('a second claim changes nothing', (await playerContext.request.post(`${WEB}/api/v1/drops/${dropMade.code}/claim`, { data: {} })).status() === 200 && (await json(playerContext, `/api/v1/drops/${dropMade.code}`)).claimed === 1);
  await shots(scan, 'drop-mine');
  await go(scan, `${WEB}/d/n0tadr0p0000`);
  await scan.getByRole('heading', { name: 'Not a drop' }).waitFor();
  check('a code that is not a drop says so and leads on', (await scan.getByRole('link', { name: "See what's on" }).count()) === 1);

  // ---- A tag, a set and The Hunt (docs/DROPS.md §8 to §11) -------------------------------------------------
  // No tag exists here, so each tap is signed as the tag would sign it, with the key a local API runs on.
  const { signTap, tagKeys } = await import('../apps/api/dist/platform/drop-tags.js');
  const TAG_SECRET = process.env.AFTERCLASS_HASH_SECRET ?? 'afterclass-local-development-only';
  let taps = Math.floor(Date.now() / 1000);
  const tapLink = (code) => {
    const tap = signTap(tagKeys(TAG_SECRET, code), { uid: '04a1b2c3d4e5f6', counter: (taps += 1) % 0xffffff });
    return `${WEB}/d/${code}?e=${tap.e}&c=${tap.c}`;
  };
  // This week, Monday 00:00 to Friday 23:00 on the campus clock, whatever day the suite runs.
  const zoneOffset = Date.now() - new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })).getTime();
  const monday = new Date(Date.now() - zoneOffset);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  const week = { startsAt: new Date(monday.getTime() + zoneOffset).toISOString(), endsAt: new Date(monday.getTime() + zoneOffset + (4 * 24 + 23) * 3600_000).toISOString() };
  const weekend = Date.now() >= Date.parse(week.endsAt);
  if (weekend) {
    console.log('skip The Hunt: it is the weekend on the campus clock, and a hunt cannot be opened for a week that is over');
  } else {
    const staffPost = async (path, data) => {
      const res = await staffContext.request.post(`${WEB}${path}`, { data });
      return { status: res.status(), body: await res.json().catch(() => ({})) };
    };
    const before = await json(staffContext, '/api/v1/staff/drops');
    const pins = before.items.filter((i) => /^col_s27_(cup|slice)$/.test(i.id)).map((i) => i.id).sort();
    const open = before.seasons.find((s) => s.hunt && s.state === 'live');
    const hunt = open ?? (await staffPost('/api/v1/staff/drop-seasons', { name: `Hunt ${run}`, bonusItemId: 'col_s27_sign', hunt: true, ...week })).body;
    check('an admin opens a hunt for this week', Boolean(hunt.id) && pins.length === 2, JSON.stringify({ hunt, pins }));
    const spots = [];
    for (const itemId of pins) {
      const made = await staffPost('/api/v1/staff/drops', { name: `Spot ${itemId.slice(8)} ${run}`, place: `Counter ${itemId.slice(8)}`, itemId, rareItemId: `${itemId}_gold`, rareOneIn: 20, kind: 'tag', seasonId: hunt.id, ...week });
      if (made.status === 201) spots.push(made.body);
    }
    // A hunt that an earlier run already finished takes no new spot; then there is nothing here to play.
    if (spots.length < 2) {
      console.log('skip The Hunt play: this database already holds a finished set for this week');
    } else {
      const [first, second] = spots;
      await go(scan, `${WEB}/d/${first.code}`);
      check('a tag drop opened without a tap asks for one and offers no claim', (await text(scan.locator('.drop-status'))) === 'To claim it, tap the tag.' && (await scan.getByRole('button', { name: 'Claim' }).count()) === 0);
      const link = tapLink(first.code);
      await go(scan, link);
      await scan.getByRole('button', { name: 'Claim' }).waitFor();
      check('a tap lands on the same claim page, with the proof gone from the address', /\?h=[\w-]{32}$/.test(scan.url()) && (await scan.locator('h1').count()) === 1, scan.url());
      check('the rare colour is shown with the odds the server rolls', (await text(scan.locator('.drop-rare'))) === '1 in 20 claims gets this colour.');
      check('the set is shown as its items: none found yet, the bonus last', (await scan.locator('.drop-set-spot[data-found="false"]').count()) >= 3 && (await scan.locator('.drop-set-bonus').count()) === 1);
      await shots(scan, 'drop-tap');
      await scan.getByRole('button', { name: 'Claim' }).click();
      await scan.locator('.drop-yours').waitFor();
      check('claiming after a tap gives the item and lights it in the set', (await scan.locator('.drop-set-spot[data-found="true"]').count()) === 1);
      // The same link, sent to a friend.
      const friend = await staffContext.newPage();
      await go(friend, link);
      check('a forwarded tap link is refused', (await text(friend.locator('.drop .ac-notice'))).includes('already used') && (await friend.getByRole('button', { name: 'Claim' }).count()) === 0, await text(friend.locator('.drop-status')));
      await friend.close();
      await go(scan, `${WEB}/hunt`);
      await scan.locator('.hunt-street').waitFor();
      const set = (await json(playerContext, '/api/v1/hunt')).season;
      check('The Hunt shows every spot as a plinth with its place, and what is found', (await scan.locator('.hunt-spot[data-bonus="false"]').count()) === set.spots.length && (await scan.locator('.hunt-spot[data-found="true"]').count()) === set.spots.filter((s) => s.found).length && (await scan.locator('h1').count()) === 1, JSON.stringify(set.spots.map((s) => s.found)));
      check('its stamp is the count of the player\'s own finds', (await text(scan.locator('.hunt-stamp span'))) === `${set.spots.filter((s) => s.found).length} of ${set.spots.length}`);
      await shots(scan, 'hunt');
      if (set.spots.length === 2) {
        await go(scan, tapLink(second.code));
        await scan.getByRole('button', { name: 'Claim' }).click();
        await scan.locator('.drop-yours').waitFor();
        check('the last spot pays the set', (await text(scan.locator('.drop-status'))) === 'That was the last one. The set is in your locker.' && (await scan.locator('.drop-set-bonus[data-found="true"]').count()) === 1);
        await shots(scan, 'drop-set');
      }
    }
    await introduces(newcomer, 'hunt');
    await unfurls(await browser.newContext(), `${WEB}/hunt`);
  }
  await scan.close();

  // ---- A shop's deal: taken, asked about, shown to the cashier, spent (docs/SPONSORS.md §9.1) ----------------
  {
    const post = async (path, data) => (await staffContext.request.post(`${WEB}${path}`, { data })).json();
    const span = { startsAt: new Date(Date.now() - 3600_000).toISOString(), endsAt: new Date(Date.now() + 24 * 3600_000).toISOString() };
    const shop = await post('/api/v1/staff/sponsors', { name: `Burgers ${run}`, category: 'food' });
    const offer = await post('/api/v1/staff/sponsor-placements', { sponsorId: shop.id, slot: 'game', text: 'Burgers after class.', link: 'https://shop.example.com', coupon: '20% off', couponMinCents: 1800, ...span });
    // The desk wants a second admin and this run has one, so the approval is written where theirs would be. It is
    // moved to an event nobody opens, so the deal changes no other page of the run.
    await sql("UPDATE sponsor_placements SET status = 'approved', slot = 'event', event_slug = 'nowhere', reviewed_at = now(), reviewed_by_user_id = (SELECT id FROM \"User\" WHERE id <> created_by_user_id LIMIT 1) WHERE id = $1", [offer.id]);
    check('a player takes the deal', (await playerContext.request.post(`${WEB}/api/v1/slots/coupon/${offer.id}`, { data: {} })).status() === 201);
    const deal = page.locator('.ac-coupons li', { hasText: `Burgers ${run}` });
    await go(page, `${WEB}/you`);
    await deal.waitFor();
    check('it is under You with its minimum order and how often', (await text(deal)).includes('20% off, $18 or more') && (await text(deal)).includes('Once a week.'), await text(deal));
    await deal.getByRole('button', { name: 'Activate' }).click();
    const sheet = page.locator('.shc[open]');
    check('it asks first: the deal, the least to spend, how often and how long', (await text(sheet.locator('.shc-deal'))) === '20% off' && (await text(sheet.locator('.shc-min'))) === '$18 or more' && (await text(sheet.locator('.shc-how'))).startsWith('Once a week, for 30 minutes.'));
    await shots(page, 'deal-ask');
    await sheet.getByRole('button', { name: 'Not yet' }).click();
    check('closing it uses nothing', (await json(playerContext, '/api/v1/coupons')).coupons.find((c) => c.sponsor === `Burgers ${run}`).state === 'ready');
    await deal.getByRole('button', { name: 'Activate' }).click();
    await sheet.getByRole('button', { name: 'Activate' }).click();
    await sheet.locator('.shc-clock').waitFor();
    const handle = (await json(playerContext, '/api/v1/session').catch(() => ({})))?.player?.card?.handle;
    const who = await text(sheet.locator('.shc-who'));
    check("the cashier's screen has the deal, the least to spend and whose it is, and no code", /^@\w+/.test(who) && (!handle || who === `@${handle}`) && (await text(sheet.locator('.shc-min'))) === '$18 or more' && !/[A-Z2-9]{5}-[A-Z2-9]{5}/.test(await text(sheet)), who);
    const clock = () => text(sheet.locator('.shc-clock strong'));
    const first = await clock();
    check('its clock runs down from 30 minutes', /^(30:00|29:\d\d)$/.test(first) && (await until(clock, (t) => t !== first)) !== first, first);
    await shots(page, 'deal-live');
    await page.reload();
    await deal.getByRole('button', { name: 'Show it' }).click();
    await sheet.locator('.shc-clock').waitFor();
    check('a reload keeps the time that is left', /^29:\d\d$/.test(await clock()), await clock());
    // A second screen of the same account takes it over, and this one stops showing the deal.
    const second = await playerContext.newPage();
    await go(second, `${WEB}/you`);
    await second.locator('.ac-coupons li', { hasText: `Burgers ${run}` }).getByRole('button', { name: 'Show it' }).click();
    await second.locator('.shc[open] .shc-clock').waitFor();
    await sheet.getByText('Open on another screen').waitFor({ timeout: 15000 });
    check('one screen shows it at a time', (await sheet.locator('.shc-clock').count()) === 0);
    await second.close();
    // A phone that cannot ask whether the deal is still its own stops showing it, and shows it again once it can.
    await sheet.getByRole('button', { name: 'Show it here' }).click();
    await sheet.locator('.shc-clock').waitFor();
    await page.route('**/api/v1/coupons/*/screen*', (route) => route.abort());
    await page.waitForTimeout(12_000);
    check('one missed check does not take the deal off the phone', (await sheet.locator('.shc-clock').count()) === 1);
    await sheet.getByText('No signal').waitFor({ timeout: 30_000 });
    check('a phone with no signal shows no deal', (await sheet.locator('.shc-clock').count()) === 0 && !(await text(sheet)).includes('20% off'), await text(sheet));
    await shots(page, 'deal-lost');
    await page.unroute('**/api/v1/coupons/*/screen*');
    await sheet.locator('.shc-clock').waitFor({ timeout: 15_000 });
    check('the deal comes back with the signal', true);
    // Its half hour runs out in a new week: the page asks, and the key is back without a reload.
    const period = (await sql('SELECT period FROM sponsor_deal_uses WHERE sponsor_id = $1', [shop.id]))[0].period;
    await sql("UPDATE sponsor_deal_uses SET active_until = now() + interval '8 seconds', period = 'week:2000-01-03' WHERE sponsor_id = $1", [shop.id]);
    await page.reload();
    await deal.getByRole('button', { name: 'Show it' }).waitFor();
    await deal.getByRole('button', { name: 'Activate' }).waitFor({ timeout: 20_000 });
    check('a deal that ends in a new week is good again on the spot', (await text(deal)).includes('Once a week.'), await text(deal));
    await sql('UPDATE sponsor_deal_uses SET active_until = now(), period = $2 WHERE sponsor_id = $1', [shop.id, period]);
    await page.reload();
    await deal.waitFor();
    check('after its time it is used until next week', (await text(deal)).includes('Used. Yours again Monday') && (await deal.getByRole('button').count()) === 0, await text(deal));
    await go(staff, `${WEB}/admin/sponsors`);
    check('the desk counts it as activated', (await until(async () => /1 deals taken · 1 activated/.test(await staff.locator('body').innerText()), Boolean)) === true);
  }

  // ---- A shop's two numbers: activated, and what its register sold (docs/SPONSORS.md §19) ---------------------
  {
    const shop = await (await staffContext.request.post(`${WEB}/api/v1/staff/sponsors`, { data: { name: `Bagels ${run}`, category: 'food' } })).json();
    const token = randomBytes(32).toString('base64url');
    // The plan is written as Stripe's word would leave it: there is no Stripe here.
    await sql(
      `INSERT INTO sponsor_plans (id, sponsor_id, tenant_id, interval, status, stripe_subscription_id, amount_cents, currency, started_at, period_end, live_until, manage_hash, created_at, created_by_user_id, updated_at)
       SELECT $1, id, $2, 'month', 'active', $1, 4900, 'usd', now(), now() + interval '30 days', now() + interval '30 days', $3, now(), created_by_user_id, now() FROM sponsors WHERE id = $4`,
      [`plan_${run}`, TENANT, createHash('sha256').update(token).digest('hex'), shop.id],
    );
    const shopPage = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await go(shopPage, `${WEB}/partners/plan/${token}`);
    const slips = shopPage.locator('.shs-slip');
    await slips.first().waitFor();
    check('a shop sees its deals activated, and no sales while nothing counts them', (await slips.count()) === 1 && /^0\s*deals activated$|^deals activated\s*0$/.test(await text(slips.first())), await text(slips.first()));
    // The desk types in what the shop's own register says.
    await go(staff, `${WEB}/admin/sponsors`);
    const form = staff.locator('form', { hasText: 'Save the month' });
    const month = (await (await shopPage.request.get(`${WEB}/api/v1/partners/plan/${token}`)).json()).months[0].month;
    await form.getByLabel('Shop').selectOption({ label: `Bagels ${run}` });
    await form.getByLabel('Month').fill(month);
    await form.getByLabel('Orders').fill('18');
    await form.getByLabel('Dollars, after the discount').fill('$1,512.40');
    await form.getByRole('button', { name: 'Save the month' }).click();
    await form.getByText('Saved.').waitFor();
    const row = staff.locator('tr', { hasText: `Bagels ${run}` }).filter({ hasText: month });
    await row.first().waitFor();
    check('the report shows it as the shop\'s own count', /18\s*\$1,512 \(shop\)/.test(await text(row.first())), await text(row.first()));
    await shopPage.reload();
    await shopPage.locator('.shs-slip[data-kind="sold"]').waitFor();
    check('the shop sees its sales beside its activations', /18/.test(await text(shopPage.locator('.shs-slip[data-kind="sold"]'))) && (await text(shopPage.locator('.shs-slip[data-kind="sold"]'))).includes('sales, $1,512'), await text(shopPage.locator('.shs-pair')));
    await shots(shopPage, 'shop-sales');
    // Connecting: Square is not set up in this stack, so its answers are played; the press has to leave for Square.
    await shopPage.route('**/api/v1/partners/plan/*', async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), register: { kind: 'square', state: 'off' } } }));
    await shopPage.route('**/api/v1/partners/plan/*/register', (route) => route.fulfill({ json: { url: `${WEB}/partners/plan/${token}?register=no` } }));
    await shopPage.reload();
    await shopPage.getByRole('button', { name: 'Connect Square' }).click();
    await shopPage.getByText('Not connected. You can do it any time.').waitFor();
    check('an owner who says no comes back to their page, told so once', !shopPage.url().includes('register='), shopPage.url());
    await shots(shopPage, 'shop-connect');
    await shopPage.context().close();
  }

  // ---- The campus bracket: staff write a field and put it on, a player votes and sees the split -------------
  const bracketOpen = (await playerContext.request.get(`${WEB}/api/v1/bracket?campus=rutgers`)).status() !== 404;
  if (!bracketOpen) {
    check('the bracket is on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"bracket":{"enabled":true}} on the API and the web app');
  } else {
    await go(staff, `${WEB}/admin/bracket`);
    await staff.getByLabel('Name', { exact: true }).fill(`Browser bracket ${run}`);
    await staff.getByLabel(/^The field/).fill('The bus loop\nThe dining hall\nThe library steps\nThe quad');
    await staff.getByRole('button', { name: 'Save the draft' }).click();
    const draft = staff.locator('.db-bracket', { hasText: `Browser bracket ${run}` });
    await draft.waitFor();
    check('a new field is a draft, drawn as its tree', (await text(draft.locator('.ad-state'))) === 'Draft' && (await draft.locator('.db-tree svg rect').count()) === 4);
    await shots(staff, 'desk-bracket');
    await draft.getByRole('button', { name: 'Put it on' }).click();
    await staff.locator('dialog[open]').getByRole('button', { name: 'Put it on' }).click();
    await until(async () => text(draft.locator('.ad-state')), (state) => state === 'On');
    const soon = await json(playerContext, '/api/v1/bracket');
    check('a bracket that is on and has not started says when it opens', soon.state === 'soon' && soon.title === `Browser bracket ${run}`, JSON.stringify({ state: soon.state }));
    await go(page, `${WEB}/bracket`);
    check('before its first day the page is the field as a tree, with one main heading', (await page.locator('.bk-tree svg').count()) === 1 && (await page.locator('h1').count()) === 1 && (await page.locator('button.bk-slab').count()) === 0);
    await shots(page, 'bracket-soon');
    await introduces(newcomer, 'bracket');
    // Its first day is next Monday; move it to the campus's today so a round is open. The campus clock's
    // offset is read from what the server said (when the first day starts).
    // ponytail: within an hour of the campus's midnight in a week the clocks change, this picks the wrong day.
    const offset = Date.parse(soon.at) - Date.parse(`${soon.startDay}T00:00:00Z`);
    await sql('UPDATE campus_brackets SET start_day = $1 WHERE id = $2', [new Date(Date.now() - offset).toISOString().slice(0, 10), soon.id]);
    await go(page, `${WEB}/bracket`);
    await page.locator('button.bk-slab').first().waitFor();
    check('on its day the page is one matchup: two slabs to press and no split yet', (await page.locator('.bk-stage button.bk-slab').count()) === 2 && (await page.locator('.bk-stage .bk-share').count()) === 0 && (await page.locator('h1').count()) === 1);
    await shots(page, 'bracket-vote');
    await page.locator('.bk-stage button.bk-slab').first().click();
    await page.locator('.bk-stage .bk-yours').waitFor();
    const voted = (await json(playerContext, '/api/v1/bracket')).matchups.find((m) => m.pick);
    check('a vote shows the split the server holds, and cannot be cast again', voted?.votesA + voted?.votesB === 1 && (await text(page.locator('.bk-stage .bk-share'))) === '100%' && (await page.locator('.bk-stage button.bk-slab').count()) === 0, JSON.stringify(voted));
    check('a second vote on the same matchup is refused', (await playerContext.request.post(`${WEB}/api/v1/bracket/vote`, { data: { id: soon.id, round: voted.round, slot: voted.slot, entry: voted.b } })).status() === 409);
    await shots(page, 'bracket-voted');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.locator('.bk-stage button.bk-slab').nth(1).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.locator('.bk-tree svg').waitFor();
    check('with every vote of the day in, the stage is the tree again and says when the next round is', (await text(page.locator('.bk-line'))).startsWith('Your votes are in.'));
    await shots(page, 'bracket-all-voted');
    await unfurls(playerContext, `${WEB}/bracket?campus=rutgers`);
    // Leave no bracket on: a later run starts its own.
    await sql('DELETE FROM campus_brackets WHERE id = $1', [soon.id]);
  }

  // ---- Valentine, from the cover on the arcade to a match ----------------------------------------------
  await walkValentine({ browser, WEB, TENANT, run, sql, go, shots, check, text, until, json, signInQuietly, staff, errors });
  await walkRide({ browser, WEB, TENANT, run, sql, go, shots, check, text, json, signInQuietly, errors });

  // ---- Roommates: one household on two phones (docs/HOUSEHOLD.md) ----------------------------------------
  await walkHousehold({ browser, WEB, run, go, shots, check, text, until, json, signInQuietly, stranger: staffContext, errors });

  // ---- Common Ground: two students, one camp --------------------------------------------------------------
  await walkGround({ browser, WEB, run, sql, go, shots, check, text, until, signInQuietly, unfurls, errors });

  // ---- Houses, clubs and what's on, with two players at one door -----------------------------------------
  if (process.env.AFTERCLASS_GAMES_FILE) await walkHouses({ browser, WEB, run, go, shots, check, text, until, json, signInQuietly, staff, errors });
  else check('Houses can be walked in this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to the games file the API and the web app read');

  // ---- Blackout: a player picks the campus they light, once, and sees it (docs/BLACKOUT.md) --------------
  // The event's days are the campus's launch week, so what can be pressed depends on the day this runs.
  const blackout = await playerContext.request.get(`${WEB}/api/v1/blackout`);
  if (blackout.status() === 404) {
    check('Blackout is on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"blackout":{"enabled":true}} on the API and the web app');
  } else {
    const before = await blackout.json();
    if (before.state !== 'over') await introduces(newcomer, 'blackout');
    await go(page, `${WEB}/blackout`);
    await page.locator('.bo-side').first().waitFor();
    check("every side's players on the page are the server's count", JSON.stringify(await page.locator('.bo-count').allTextContents()) === JSON.stringify(before.sides.map((s) => s.players.toLocaleString('en-US'))));
    await page.waitForFunction(() => [...document.querySelectorAll('.bo-hall canvas')].every((c) => c.dataset.drawn !== undefined));
    if (before.state === 'over') {
      check('once it is over there is nothing left to pick', (await playerContext.request.post(`${WEB}/api/v1/blackout/side`, { data: { zone: before.sides[0].zone } })).status() === 409);
    } else if (!before.mine.picked) {
      await page.locator('.bo-side').last().click();
      await page.locator('.bo-side').last().and(page.locator('[aria-pressed="true"]')).waitFor();
      const last = before.sides.at(-1);
      await page.waitForFunction(() => { const s = document.querySelector('.bo-strip'); return Math.abs(s.scrollLeft - (s.scrollWidth - s.clientWidth)) < 2; });
      await page.getByRole('button', { name: `Light ${last.name}` }).click();
      await page.getByRole('button', { name: `Light ${last.name}` }).waitFor({ state: 'detached' });
      const after = await json(playerContext, '/api/v1/blackout');
      check('the campus a player presses is the one the server holds for them', after.mine.zone === last.zone && after.mine.picked === true, JSON.stringify(after.mine));
      check('a second pick is refused', (await playerContext.request.post(`${WEB}/api/v1/blackout/side`, { data: { zone: before.sides[0].zone } })).status() === 409);
    }
    await shots(page, 'blackout');
    {
      // A page left open past the last midnight: it goes to the hall that won, unless the reader chose where to look.
      const live = await json(playerContext, '/api/v1/blackout'), [mine, won] = [live.sides[0].zone, live.sides.at(-1).zone];
      let over = false;
      const feed = (route) => route.fulfill({ json: over ? { ...live, state: 'over', at: null, winners: [won] } : { ...live, state: 'on', at: new Date(Date.now() + 500).toISOString(), winners: [], mine: { ...live.mine, zone: mine } } });
      const shown = () => page.evaluate(() => { const s = document.querySelector('.bo-strip'); return Math.round(s.scrollLeft / s.clientWidth); });
      await page.route('**/api/v1/blackout', feed);
      for (const chose of [false, true]) {
        over = false;
        await go(page, `${WEB}/blackout`);
        await page.locator('.bo-side').first().waitFor();
        if (chose) { await page.locator('.bo-side').nth(1).click(); await page.waitForFunction(() => { const s = document.querySelector('.bo-strip'); return Math.abs(s.scrollLeft - s.clientWidth) < 2; }); }
        over = true;
        await page.getByText('Final night').waitFor({ timeout: 15_000 });
        await page.waitForTimeout(300);
        const at = await shown();
        check(chose ? 'the result leaves a reader on the hall they chose' : "the result brings an open page to the winner's hall", at === (chose ? 1 : live.sides.length - 1), `hall ${at}`);
      }
      await page.unroute('**/api/v1/blackout', feed);
    }
    await unfurls(playerContext, `${WEB}/blackout?campus=rutgers`);
  }

  // ---- Squirrels: a visitor practises, a student plays the computer, and two students meet ------------------
  const duelHome = await playerContext.request.get(`${WEB}/api/v1/duels/squirrels`);
  if (!duelHome.ok() || !(await duelHome.json()).open) {
    check('Squirrels is on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"squirrels":{"enabled":true}} on the API and the web app');
  } else {
    // The keyboard plays the whole match, so nothing here has to find a squirrel in a picture.
    // The page asks for a first tap until there has been one.
    const playUntilTapped = async (p) => {
      await until(() => text(p.locator('.sq-clock')), (t) => t !== '');
      const cue = await until(async () => {
        await p.keyboard.press('Space');
        return p.locator('.sq-stage').getAttribute('data-cue');
      }, (c) => c !== 'tap', 20000);
      return cue !== 'tap';
    };
    // On a slow machine nobody has defended for half a minute by now, so the computer can win between the two
    // presses and take the key away. The match is over either way; who won is checked where it matters.
    const giveUp = async (p) => {
      const over = p.locator('.sq-verdict').waitFor();
      const quit = async () => {
        await p.getByRole('button', { name: 'Give up' }).click();
        await p.getByRole('button', { name: 'Sure?' }).click();
      };
      await Promise.race([over, quit().catch(() => {})]);
      await over;
    };
    const visitorContext = await browser.newContext({ viewport: SIZES.phone });
    const visitor = await visitorContext.newPage();
    visitor.on('pageerror', (e) => errors.push(`squirrels visitor: ${e.message}`));
    const sockets = [];
    visitor.on('websocket', (ws) => sockets.push(ws.url()));
    await go(visitor, `${WEB}/squirrels`);
    await shots(visitor, 'squirrels-lobby');
    await visitor.getByRole('button', { name: 'Play', exact: true }).click();
    check("a visitor's opponent is called the computer", (await text(visitor.locator('.sq-who b'))) === 'Computer' && (await text(visitor.locator('.sq-chip'))) === 'CPU');
    check('the keyboard taps a squirrel', await playUntilTapped(visitor));
    await shots(visitor, 'squirrels-match');
    await giveUp(visitor);
    check('a practice match says it counts nowhere, and opens no socket for a visitor', (await text(visitor.locator('.sq-over'))).includes('It counts nowhere') && !sockets.some((url) => url.includes('/duels/')), sockets.join(' '));
    check('the result counts the squirrels tapped', Number(await text(visitor.locator('.sq-stats dd'))) > 0);
    check('a loss offers another match and nothing to buy', (await visitor.locator('.sq-over a').count()) === 0 && (await visitor.locator('.sq-over button').allTextContents()).join(' ') === 'Again Done');
    await shots(visitor, 'squirrels-result');
    await visitor.getByRole('button', { name: 'Again' }).click();
    check('Again starts the next match in one press', await visitor.locator('.sq-verdict').waitFor({ state: 'detached', timeout: 5000 }).then(() => visitor.locator('.sq-clock').isVisible(), () => false));
    await visitorContext.close();

    // Another player's win, met in the reel: the key takes the try, and the next match decides it (docs/MOMENTS.md §5.5).
    // How a win makes the moment is held by platform-duels.integration.test.ts. Only the deal is staged here.
    const winner = (await json(staffContext, '/api/v1/account')).card;
    await sql("INSERT INTO moments(id, tenant_id, game, type, owner_user_id, about, facts, play, expires_at) SELECT $1, $2, 'squirrels', 'beat', u.id, $1, '{\"score\": 14}', '{\"computer\": true}', now() + interval '1 day' FROM \"User\" u WHERE u.\"publicHandle\" = $3", [`sq${run}`, TENANT, winner.handle]);
    const dealt = { id: `sq${run}`, slot: 0, kind: 'moment', moment: `sq${run}`, game: 'squirrels', type: 'beat', owner: winner, facts: { score: 14 }, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: { computer: true } };
    await page.route('**/api/v1/feed/mix**', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { cards: [dealt], next: null, opensAt: null } }) : route.fulfill({ status: 204 })));
    await go(page, `${WEB}/feed`);
    const win = page.locator('.fd-card[data-kind="moment"]');
    for (let i = 0; i < 20 && (await win.count()) === 0; i += 1) {
      await page.locator('.fd-card').last().evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
      await sleep(400);
    }
    await win.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    check('a Squirrels win is a card with the fries to beat, and says it was the computer', (await text(win.locator('.fd-line'))) === `@${winner.handle} beat the computer with 14 fries left. Win with more.`, await text(win.locator('.fd-line')));
    await shots(page, 'moment-squirrels');
    await win.getByRole('button', { name: 'Play Squirrels' }).click();
    await page.waitForURL('**/squirrels');
    await page.unroute('**/api/v1/feed/mix**');
    const tried = async () => (await sql('SELECT outcome FROM moment_tries WHERE moment_id = $1', [`sq${run}`]))[0]?.outcome;
    check('its key takes the try and opens the game', (await tried()) === 'open', await tried());
    await page.getByRole('button', { name: 'vs computer' }).click();
    check('a student can play the computer straight away, and it is labelled', (await text(page.locator('.sq-who b'))) === 'Computer');
    await playUntilTapped(page);
    await giveUp(page);
    const alone = await json(playerContext, '/api/v1/duels/squirrels');
    check('the result shows the rating the server kept', alone.played === 1 && alone.lost === 1 && (await text(page.locator('.sq-rating b'))) === String(alone.rating), JSON.stringify(alone));
    check('and the match decides the try', (await until(tried, (o) => o !== 'open')) === 'missed', await tried());

    await page.getByRole('button', { name: 'Done' }).click();
    await go(staff, `${WEB}/squirrels`);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await staff.getByRole('button', { name: 'Play', exact: true }).click();
    await page.locator('.sq-clock').waitFor();
    check('two students who both press Play meet each other', (await page.locator('.sq-chip').count()) === 0 && (await staff.locator('.sq-chip').count()) === 0, `${await text(page.locator('.sq-who b'))} / ${await text(staff.locator('.sq-who b'))}`);
    await playUntilTapped(page);
    await giveUp(staff);
    await page.locator('.sq-verdict').waitFor();
    check('when one gives up the other wins', (await text(page.locator('.sq-verdict'))) === 'You win' && (await text(staff.locator('.sq-verdict'))) === 'You lose');
    const [kept] = await sql('SELECT computer_skill, winner_seat FROM duel_matches WHERE seat_b IS NOT NULL ORDER BY finished_at DESC LIMIT 1');
    check('the match is kept as one between two students, with no computer level in it', kept !== undefined && kept.computer_skill === null && kept.winner_seat !== null, JSON.stringify(kept));

    // The same match on a second device, with other squirrels picked there.
    const sends = (p) => p.locator('.sq-send').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')).join(' | '));
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'vs computer' }).click();
    await page.locator('.sq-clock').waitFor();
    const four = await sends(page);
    const device = await browser.newContext({ viewport: SIZES.phone, storageState: await playerContext.storageState() });
    await howTosSeen(device);
    await device.addInitScript(() => window.localStorage.setItem('ac.squirrels.deck', JSON.stringify(['gang', 'hoodie', 'mustard', 'digger'])));
    const there = await device.newPage();
    there.on('pageerror', (e) => errors.push(`squirrels second device: ${e.message}`));
    await go(there, `${WEB}/squirrels`);
    await there.locator('.sq-clock').waitFor();
    check('a match opened on another device has the four it is played with', four !== '' && (await sends(there)) === four, await sends(there));
    await page.getByRole('button', { name: 'Play here' }).waitFor();
    check('and the first device shows nothing of it', (await page.locator('.sq-clock').count()) === 0);
    // The lobby cannot be read as the match ends: the result is still shown.
    const lobby = '**/api/v1/duels/squirrels';
    await there.route(lobby, (r) => r.abort());
    await playUntilTapped(there); // past the count-in, when nobody can give up yet
    await giveUp(there);
    await sleep(1000);
    check('a lobby that cannot be read leaves the result up', (await there.locator('.sq-verdict').count()) === 1, await text(there.locator('.sq')));
    await device.close();
  }

  // A run waits when a frame takes over a quarter of a second, as if the player had looked away (AWAY_MS in
  // run-client.ts). Every page still open draws its own scene, and on a machine with no graphics card the games
  // below then stand still until the suite gives up. So whatever the walks above left open is put away first.
  for (const context of browser.contexts()) for (const left of context.pages()) if (left !== page) await left.goto('about:blank');

  // ---- Last Bus: a visitor practises, and a student's run is scored by the server (docs/LAST_BUS.md) ----------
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
    const visitorContext = await browser.newContext({ viewport: SIZES.phone });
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
    await visitor.getByRole('button', { name: 'Sure?' }).click();
    check('quitting is the lobby again, and a visitor sent the server nothing', (await visitor.getByRole('button', { name: 'Play', exact: true }).waitFor().then(() => true, () => false)) && asked.length === 0, asked.join(' '));
    await visitorContext.close();

    // Every run here is dealt a crowd that shoving straight at the doors gets through, and the server scores that one.
    const dealing = (url) => url.pathname === '/api/v1/runs/bus';
    await page.route(dealing, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const response = await route.fetch();
      const deal = await response.json();
      await sql('UPDATE solo_runs SET seed = 148 WHERE id = $1', [deal.id]);
      return route.fulfill({ response, json: { ...deal, seed: 148 } });
    });
    await go(page, `${WEB}/bus`);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.locator('.lb-plate--end b').filter({ hasText: '1/5' }).waitFor();
    const over = async () => (await page.locator('.lb-over').count()) > 0;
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
    check('the result offers another run and nothing to buy', (await page.locator('.lb-over a').count()) === 0 && (await page.locator('.lb-over button').allTextContents()).join(' ') === 'Again Done');
    await shots(page, 'last-bus-result');
    await page.getByRole('button', { name: 'Done' }).click();
    check("the run is on today's board", (await text(page.locator('.lb-board li[data-you] strong'))) === scored.toLocaleString('en-US'));
    const board = await json(playerContext, '/api/v1/scores?board=bus.best&scope=university&period=week');
    await page.unroute(dealing);
    check('and on the scores page', board.rows.length === 1 && board.rows[0].score === scored, JSON.stringify(board.rows));
  }

  // ---- Eyes Down: a visitor sits four exams and is caught in the next, and the server marks a student's ------
  const examHome = await playerContext.request.get(`${WEB}/api/v1/runs/exam`);
  if (!examHome.ok() || !(await examHome.json()).open) check('Eyes Down is on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"exam":{"enabled":true}} on the API and the web app');
  else {
    await walkExam({ browser, WEB, TENANT, go, shots, check, text, sql, json, playerContext, sizes: SIZES, errors });
    await unfurls(playerContext, `${WEB}/exam`);
  }

  // ---- Drunk Deadline: who is let in, a round by mouse, one by keyboard and one lost ------------------------
  await walkDeadline({ browser, WEB, sql, go, shots, check, text, signInQuietly, errors, run });

  // ---- The shop deal calculator: the answer and the email follow the controls (docs/SPONSORS.md §8.3) -----
  {
    await go(page, `${WEB}/partners/deal`);
    const deal = async () => (await text(page.locator('.sdl-deal'))).replace(/\s+/g, ' ');
    const slide = (label, to) => page.getByLabel(label, { exact: true }).fill(String(to));
    const mailed = async () => new URL(await page.getByRole('link', { name: 'Email us this deal' }).getAttribute('href')).searchParams.get('body') ?? '';
    check('the calculator opens on an answer', (await deal()) === '20% off $17 or more', await deal());
    await slide('A usual order', 2000);
    check('a bigger usual order asks for a bigger minimum', (await deal()) === '20% off $28 or more', await deal());
    check('the email carries the deal on the page', (await mailed()).includes('20% off $28 or more.'), await mailed());
    await slide('Food cost', 60);
    await slide('Percent off', 30);
    check('a deal past twice a usual order is too steep', (await deal()).startsWith('Too steep'), await deal());
    check('and cannot be emailed', (await page.getByRole('link', { name: 'Email us this deal' }).count()) === 0);
    await slide('Percent off', 10);
    check('taking less off brings the answer back', (await deal()) === '10% off $27 or more', await deal());
    check('and the email with it', (await mailed()).includes('10% off $27 or more.'), await mailed());
    await shots(page, 'shop-deal');
  }

  // ---- A party room and the game in it, on as many phones as it has players --------------------------------
  await walkParty({ browser, WEB, run, sql, go, shots, check, text, until, signInQuietly, page, playerContext, staff, boss, errors });
  // Pass It Back and Space Bus, on five phones.
  await walkPhones({ browser, WEB, run, sql, go, check, text, until, signInQuietly, page, playerContext, staff, errors });
  // The seven pregame games, on five phones.
  await walkPregame({ browser, WEB, run, sql, go, check, text, until, signInQuietly, page, playerContext, staff, errors });

  // ---- Link previews: the card a message app shows for a shared link -----------------------------------
  // A signed-in player's / is the feed, which has a card of its own; a crawler carries no sign-in and gets the front door's.
  await unfurls(await browser.newContext(), `${WEB}/`);
  for (const url of [`${WEB}/`, `${WEB}/feed`, `${WEB}/?invited=1`, `${WEB}/invite`, `${WEB}/schools`, `${WEB}/schools/princeton`, `${GAME}/canvas`]) await unfurls(playerContext, url);

  check('no script error on either page', errors.length === 0, errors.join(' | '));
} catch (err) {
  failed += 1;
  console.log(`FAIL stopped early: ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await db.end();
  await browser.close();
}
console.log(failed === 0 ? '\nplatform e2e: all checks passed' : `\nplatform e2e: ${failed} check(s) FAILED`);
process.exit(failed === 0 ? 0 : 1);
