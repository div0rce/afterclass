// Afterclass — the platform site in a real browser (docs/PLATFORM.md, docs/TESTING.md). Two signed-in
// people, a player on a phone and a staff admin, against a running API and web app:
//
//   a first open from the app: the tour, card by card, ending on the way in, and seen only once
//   sign-in by emailed link on the platform root (and by the code in the same mail, typed where it was
//   asked for), and arriving signed in on the Quad host
//   first run (the tour first in a browser that has not seen it, the phone step only where the server
//   can text a code), a profile with no email or phone
//   the shop and the locker (tickets only, no money path), friends, a guild and its Progress section,
//   getting to the room and back (the tab lit on the tap, the bus ride, the way back, a second visit drawn at once),
//   the room (a piece placed, a friend's stamp, a friend's room on its floor, a loft on loan and looked under, a shut door),
//   another player's winning run met and ended in the feed, on a phone and on a laptop, and its owner told
//   scores, achievements and the flash when one unlocks, the inbox, an event entered and withdrawn, a workshop drawing approved by staff
//   the way back: a round key on every screen that is not a tab or You, which steps back to where the
//   player came from or up to the screen this one hangs from, and Quad's own key back to the arcade
//   the arcade's covers and stage moving by themselves on a phone, and staying still for less motion
//   the same pages inside the iPhone app: its tab bar instead of the site's, clear of the clock and the bar
//   the staff desk and its rooms, and Add your school (its counts are the server's)
//   and that at 375x812, 768x1024 and 1440x900 no page scrolls sideways
//   a whole daily game played by a visitor with no account who arrived by a shared result's link (when
//   the daily game is on for the run), counted as a game begun from a share
//   the web app manifest, its icons and the service worker; push offered after a first result, on in one
//   tap and off in one tap in Settings (when PUSH_DEV_LOG=1 puts push on for the run)
//   the campus bracket: staff write a field and put it on, a player votes and sees the split (when it is on)
//   Valentine from the arcade's cover to a match, on dates it sets itself (scripts/e2e-valentine.mjs)
//   and that a shared link to the homepage, an invite, a school, the daily game or Quad unfurls into a PNG card
//
// It exits non-zero on any failure. It needs the same LOCAL, non-production stack as
// scripts/e2e-quad-gameplay.mjs, reachable on the platform root and the Quad subdomain of it
// (QUAD_TENANT_HOSTS=rutgers=quad.afterclass.localhost AFTERCLASS_PLATFORM_HOST=afterclass.localhost on
// both apps; scripts/dev-edge.mjs puts them on one port):
//
//   E2E_URL=http://afterclass.localhost:3163 E2E_API_LOG=api.log DATABASE_URL=... node scripts/e2e-platform.mjs
//   E2E_CHANNEL=chrome uses an installed Chrome; E2E_SHOTS=<folder> saves screenshots of every state.
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { finishFirstRun } from './e2e-first-run.mjs';
import { postSignIn } from './e2e-sign-in.mjs';
import { walkValentine } from './e2e-valentine.mjs';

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
const db = new pg.Client({ connectionString: DATABASE_URL });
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
    await sleep(150);
    got = await read();
  }
  return got;
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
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
  const page = await playerContext.newPage();
  const staff = await staffContext.newPage();
  const errors = [];
  for (const p of [page, staff]) p.on('pageerror', (err) => errors.push(String(err)));
  page.setDefaultTimeout(10000);
  staff.setDefaultTimeout(10000);
  const me = `pl${run}`;
  const email = `${me}@rutgers.edu`;

  // ---- A first open from the app: the tour, then the way in (docs/FRONTEND.md §9b) -----------------------
  const APP = `${WEB}/?utm_source=app&utm_medium=ios`;
  /** The card the reel has come to rest on, counted from the top. */
  const resting = () => page.locator('.fd').evaluate((el) => Math.round(el.scrollTop / Math.max(1, el.querySelector('.fd-card')?.offsetHeight ?? 1)));
  const posters = () => page.locator('.fd-card .fd-word').allTextContents();
  await go(page, APP);
  await page.locator('.fd-card').first().waitFor();
  check('a visitor who opens the app starts on the tour', new URL(page.url()).pathname === '/start', page.url());
  check('the tour is a welcome, a card for each part of Afterclass, and the way in', (await posters()).join(' ') === 'Hey Feed Daily Arcade Room Crews Drops Join', (await posters()).join(' '));
  check('the card the reel rests on is the one whose scene plays', (await until(() => page.locator('.fd-card[data-on]').evaluateAll((on) => on.map((card) => card.querySelector('.fd-word')?.textContent).join(' ')), (t) => t === 'Hey')) === 'Hey');
  await shots(page, 'tour');
  await page.locator('.fd-card').first().getByRole('button', { name: 'Show me' }).click();
  check('the key turns one card', (await until(resting, (n) => n === 1)) === 1);
  check('a tour half seen is not marked seen', (await page.evaluate(() => window.localStorage.getItem('ac.toured'))) === null);
  await page.locator('.fd-card').nth(1).getByRole('button', { name: 'Skip' }).click();
  check('Skip goes to the way in', (await until(resting, (n) => n === 7)) === 7);
  check('the browser remembers the tour was seen', (await page.evaluate(() => window.localStorage.getItem('ac.toured'))) === '1');
  await shots(page, 'tour-way-in');
  await go(page, APP);
  await page.locator('.fd-card').first().waitFor();
  check('once seen, the app opens on the way in', (await posters())[0] === 'Join', (await posters()).join(' '));
  check('the way in leads to sign-in and to the arcade', (await page.locator('.fd-card').first().locator('a').evaluateAll((links) => links.map((a) => a.getAttribute('href')).join(' '))) === '/signin /arcade');
  // Reading the tour again from under the seat, Skip goes back up to it, not to the tour's own end.
  await page.keyboard.press('ArrowDown');
  await until(resting, (n) => n === 1);
  await page.locator('.fd-card').nth(1).getByRole('button', { name: 'Skip' }).click();
  check('Skip on a second look goes to the way in too', (await until(resting, (n) => n === 0)) === 0);
  await go(page, `${WEB}/`);
  check("the arcade is still the website's front door", new URL(page.url()).pathname === '/' && (await page.locator('.fd-card').count()) === 0, page.url());

  // ---- Sign in on the platform root with an emailed link ------------------------------------------------
  await go(page, `${WEB}/signin`);
  await shots(page, 'signin');
  await page.getByLabel('University email').fill(email);
  const from = logLength();
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByRole('heading', { name: 'Check your email' }).waitFor();
  check('asking for a link says where it went', (await text(page.locator('.ac-card'))).includes(email));
  // The mail also carries a code, typed in the browser that asked. A wrong one says so and signs nobody in.
  const mailed = await fromLog(from, /\) code (\d{6})/g);
  await page.getByLabel('Six-digit code from the email').fill(mailed === '000000' ? '000001' : '000000');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  check('a wrong code says so', (await until(() => text(page.locator('.ac-card')), (t) => t.includes("didn't work"))).includes("That code didn't work."));
  await shots(page, 'signin-code');
  {
    // A second browser that learned the code cannot use it: it never asked.
    const thief = await browser.newContext({ viewport: SIZES.phone });
    const stolen = await thief.request.post(`${WEB}/api/v1/auth/verify/code`, { data: { code: mailed } });
    check('the code is no use to a browser that did not ask', stolen.status() === 409, String(stolen.status()));
    await thief.close();
  }
  const token = await fromLog(from, /\(token ([^)\s]+)\)/g);
  await go(page, `${WEB}/signin/confirm?token=${encodeURIComponent(token)}`);
  await page.waitForURL(/\/start/);
  check('a new account lands on first run', new URL(page.url()).pathname === '/start', page.url());

  // ---- First run: the steps are what the server offers ------------------------------------------------
  const prefs = await json(playerContext, '/api/v1/notifications/preferences');
  const offer = await json(playerContext, '/api/v1/account/onboarding');
  const phoneStep = prefs.available === true && !prefs.phone.verified;
  // This browser has seen the tour, so first run starts at the name.
  const steps = 4 + (phoneStep ? 1 : 0);
  await page.locator('.st-progress').waitFor();
  check(`first run has ${steps} steps (texts ${prefs.available ? 'available' : 'not configured'})`, (await text(page.locator('.st-progress span'))) === `Step 1 of ${steps}`, await text(page.locator('.st-progress span')));
  await page.locator('#st-handle').fill(me);
  check('the name is checked as it is typed', (await until(() => text(page.locator('#st-name-hint')), (t) => t.includes('is free'))).includes(`@${me} is free.`));
  await shots(page, 'start-name');
  await page.getByRole('button', { name: 'Continue' }).click();
  const seen = ['Pick your name'];
  for (let i = 0; i < steps - 1; i += 1) {
    // The character maker fills the screen, so its heading is its own.
    const heading = await until(() => text(page.locator('.st-head h1, .ch-title h1')), (t) => t !== '' && !seen.includes(t));
    seen.push(heading);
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
      await shots(page, 'start-class');
      await page.locator('.st-class-go').click();
      check('the class step asks for both answers before it moves on', (await until(() => text(page.locator('.st-step .ac-notice')), (t) => t !== '')).includes('Pick the year'));
      await page.locator('.st-year').first().click();
      await page.locator('.st-age-key').first().click();
      await page.locator('.st-class-go').click();
      const details = await until(async () => (await json(playerContext, '/api/v1/account')).details, (d) => d?.graduationYear !== null);
      check('the class year and the age answer are saved', offer.years.includes(details.graduationYear) && details.age === 'adult', JSON.stringify(details));
    } else if (heading === 'Make it you') {
      await shots(page, 'start-look');
      // Someone to start from, then one thing of their own, then Save.
      const was = (await json(playerContext, '/api/v1/account')).card.look;
      await page.locator('.ch-option', { hasText: 'Person 7' }).click();
      await page.getByRole('tab', { name: 'Hair' }).click();
      await page.locator('.ch-option', { hasText: /^Two buns$/ }).click();
      await shots(page, 'start-look-hair');
      await page.getByRole('button', { name: 'Save' }).click();
      // The answer reads "made" and the look apart, so one asked for mid-save can say made and still show the old look.
      const saved = await until(() => json(playerContext, '/api/v1/account'), (a) => a.characterMade === true && a.card.look !== was);
      check('the character made in first run is saved', saved.characterMade === true && saved.card.look !== was, JSON.stringify(saved.card.look));
    } else if (heading === 'Bring friends?') {
      await shots(page, 'start-last');
      await page.getByRole('button', { name: 'Done' }).click();
    } else {
      check('first run has no step this suite does not know', false, heading);
      break;
    }
  }
  check('the phone step is there only when the server can text a code', seen.includes('Verify your phone') === phoneStep, seen.join(' > '));
  // The last screen: the player in their seat, and what the server says finishing paid.
  await page.locator('.st-tour-end').waitFor();
  check('first run ends by naming the player', (await text(page.locator('.st-tour-end'))) === `You're in, @${me}.`, await text(page.locator('.st-tour-end')));
  check('and shows what finishing paid, from the server', offer.reward > 0 ? (await text(page.locator('.st-tour-paid'))).includes(offer.reward.toLocaleString('en-US')) : (await page.locator('.st-tour-paid').count()) === 0, String(offer.reward));
  await shots(page, 'start-in');
  await page.getByRole('button', { name: 'Start playing' }).click();
  await page.waitForURL((url) => url.pathname !== '/start', { timeout: 15000 });
  const account = await json(playerContext, '/api/v1/account');
  check('finishing first run marks the account set up', account.onboarded === true, JSON.stringify(account).slice(0, 120));

  // ---- Every room in reach: the You button in the bar opens one page with all of them, no menus -------------------------
  await go(page, `${WEB}/shop`);
  check('the tab bar is Feed, Arcade and Room', (await page.locator('.ac-tabs a').evaluateAll((tabs) => tabs.map((a) => a.getAttribute('href')).join(' '))) === '/feed /arcade /room');
  await page.locator('.ac-bar a.ac-me').click();
  await page.waitForURL((url) => url.pathname === '/you');
  await page.locator('.ac-hub-card').waitFor();
  // The streak card asks for its own numbers and draws nothing until they are in.
  await page.locator('.sk-card').waitFor();
  const hub = await page.locator('main a').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
  const rooms = ['/shop', '/locker', '/friends', '/scores', '/daily', '/rps', '/drops', '/hunt', '/achievements', '/wrapped', '/invite', '/workshop', '/market', '/store', '/plus', '/guilds', '/events', '/ambassadors', '/schools', '/settings', `/u/${me}`];
  check('the You button opens a page with every room on it', rooms.every((r) => hub.includes(r)), hub.join(' '));
  // The hub is doors and numbers, not reading: no caption under a door, no section heading, no sentence on the streak card.
  const hubLook = await page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const doors = [...document.querySelectorAll('.ac-ways a.ac-way')];
    const card = document.querySelector('.sk-card');
    return {
      doors: doors.length,
      small: doors.filter((d) => box(d).width < 44 || box(d).height < 44).length,
      cut: doors.filter((d) => { const n = d.querySelector('.ac-way-name'); return n.scrollWidth > n.clientWidth + 1; }).map((d) => d.textContent),
      headings: document.querySelectorAll('main h2, main h3').length,
      sentences: card ? [...card.querySelectorAll('p, summary, li')].filter((el) => !el.closest('.sk-stops') && !el.closest('[role=status]')).length : -1,
      ice: card ? box(card.querySelector('.sk-ice')).height : -1,
      flame: card ? box(card.querySelector('.sk-flame')).height : 0,
      blocks: card ? card.querySelectorAll('.sk-block').length : 0,
      goals: card ? [...card.querySelectorAll('.sk-stop')].filter((li) => !/^\d[\d,]*\/\d[\d,]*$/.test(li.querySelector('.sk-goal')?.textContent ?? '')).length : -1,
      tall: document.scrollingElement.scrollHeight,
    };
  });
  check('the hub is 17 doors, each a thumb wide and tall, with its whole name showing', hubLook.doors === 17 && hubLook.small === 0 && hubLook.cut.length === 0, JSON.stringify(hubLook));
  check('the hub has one heading under the name: the streak', hubLook.headings === 1, `${hubLook.headings}`);
  check('the streak card prints no sentence and no rules', hubLook.sentences === 0, `${hubLook.sentences}`);
  check('the freezes stand stacked beside the count, no taller than the flame', hubLook.blocks >= 1 && hubLook.ice > 0 && hubLook.ice <= hubLook.flame + 1, `${hubLook.ice} against ${hubLook.flame}`);
  check('each daily prints its score over its goal', hubLook.goals === 0, `${hubLook.goals}`);
  check('the hub is at most two phone screens long', hubLook.tall <= 2 * SIZES.phone.height, `${hubLook.tall}px`);
  // The achievement flash is a popover too, and no menu: it leaves by itself and has nothing to press.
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
  check('the You button is lit on the hub', (await page.locator('.ac-bar a.ac-me').getAttribute('aria-current')) === 'page');
  await shots(page, 'you');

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
    const back = (tab) => tab.locator('.ac-bar a.ac-back');
    const press = async (tab, to) => {
      await back(tab).click();
      return tab.waitForURL((url) => url.pathname === to, { timeout: 8000 }).then(() => true, () => false);
    };
    // Opened cold (a link from a message, a bookmark), there is no screen behind this one: the key goes up.
    const cold = await playerContext.newPage();
    await go(cold, `${WEB}/shop`);
    check('a room opened cold shows a back key to You', (await back(cold).getAttribute('href')) === '/you' && (await back(cold).isVisible()));
    check('and pressing it lands on You', await press(cold, '/you'), cold.url());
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
    check('and the next press goes on to You, not back to that crew', await press(deep, '/you'), deep.url());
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
  // The page's clock is stepped by hand, so twenty seconds of turns take about one. A piece counts as moved
  // when a part of its drawing is animating while it has its turn, not only the cover it is on.
  const moved = async (options) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 2600 }, ...options });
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
    for (let i = 0; i < 44; i += 1) {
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
  const [touch, mouse, still] = await Promise.all([
    moved({ isMobile: true, hasTouch: true }),
    moved({}),
    moved({ isMobile: true, hasTouch: true, reducedMotion: 'reduce' }),
  ]);
  const wanted = [touch.hero, ...touch.covers].filter(Boolean);
  const missing = wanted.filter((n) => !touch.seen.has(n));
  check('on a phone every cover and the stage move by themselves, in turn', wanted.length > 4 && missing.length === 0, missing.length > 0 ? `never moved: ${missing.join(', ')}` : '');
  check('with a mouse only the stage moves by itself', [...mouse.seen].join() === (mouse.hero ?? ''), [...mouse.seen].join(', '));
  check('nothing in the arcade moves for a player who asked for less motion', still.seen.size === 0, [...still.seen].join(', '));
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
  await hud.locator('a.quad-back').click();
  const onArcade = await page.waitForURL((url) => url.origin === WEB && url.pathname === '/arcade', { timeout: 8000 }).then(() => true, () => false);
  check('the back key in Quad lands on the arcade', onArcade, page.url());

  // ---- Their profile: a name, never an email or a phone --------------------------------------------------
  await go(page, `${WEB}/u/${me}`);
  const profile = await page.locator('main').innerText();
  check('the profile shows the player', profile.includes(`@${me}`) || profile.includes(me));
  check('the profile shows no email and no phone', !profile.includes('@rutgers.edu') && !/555|\(201\)|\d{3}[\s.-]\d{4}/.test(profile));
  await shots(page, 'profile');

  // ---- The look of the page: anyone tries one, a subscriber keeps it, the server decides -----------------
  const crest = page.locator('.pf-crest');
  const paint = () => page.evaluate(() => getComputedStyle(document.querySelector('.pf-num')).getPropertyValue('--room').trim());
  const plain = await paint();
  // A player's own color comes from their handle, so the pick is always one the page does not already have.
  const [tint, tintHex] = plain === '#ff7a1a' ? ['Cobalt', '#2743ff'] : ['Ember', '#ff7a1a'];
  await page.getByRole('button', { name: 'Style' }).click();
  await page.getByRole('radio', { name: tint }).click();
  await page.getByRole('radio', { name: 'Marquee' }).click();
  check('a pick paints the page at once', (await crest.getAttribute('data-card')) === 'marquee' && (await paint()) === tintHex && plain !== tintHex, `${plain} then ${await paint()}`);
  check('without Afterclass+ the tray leads there and has no Save', (await page.locator('.pf-tray a[href="/plus"]').count()) === 1 && (await page.getByRole('button', { name: 'Save' }).count()) === 0);
  const small = await page.locator('.pf-tray button, .pf-swatch, .pf-cut').evaluateAll((keys) => keys.filter((k) => k.getBoundingClientRect().width < 44 || k.getBoundingClientRect().height < 44).length);
  check('every color and cut is a thumb wide and tall', small === 0, `${small} too small`);
  await page.keyboard.press('ArrowLeft');
  check('the arrow keys move the pick', (await crest.getAttribute('data-card')) === 'photo');
  await shots(page, 'profile-style');
  const refused = await page.evaluate(async () => (await fetch('/api/v1/account', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"look":{"color":"ember"}}' })).status);
  check('the server refuses a look without Afterclass+', refused === 403, String(refused));
  await sql("INSERT INTO plus_subscriptions(id, user_id, customer_id, status, current_period_start, current_period_end) SELECT $1, id, $2, 'active', now() - interval '1 day', now() + interval '20 days' FROM \"User\" WHERE \"publicHandle\" = $3", [`sub_look_${run}`, `cus_look_${run}`, me]);
  for (const cut of ['Ticket stub', 'Photo corners', 'Marquee']) {
    await go(page, `${WEB}/u/${me}`);
    await page.getByRole('button', { name: 'Style' }).click();
    await page.getByRole('radio', { name: tint }).click();
    await page.getByRole('radio', { name: cut }).click();
    // A slow save: the choices rest until it lands, so no pick is made and lost.
    await page.route('**/api/v1/account', async (route) => { await sleep(300); await route.continue(); }, { times: 1 });
    await page.getByRole('button', { name: 'Save' }).click();
    if (cut === 'Ticket stub') check('the choices rest while a save is on its way', await page.getByRole('radio', { name: 'Grape' }).isDisabled());
    await page.locator('.pf-tray').waitFor({ state: 'detached' });
    await go(page, `${WEB}/u/${me}`);
    const kept = { Marquee: 'marquee', 'Ticket stub': 'ticket', 'Photo corners': 'photo' }[cut];
    check(`a subscriber's ${cut.toLowerCase()} is still there after a reload`, (await crest.getAttribute('data-card')) === kept && (await paint()) === tintHex);
    const face = await page.evaluate(() => { const b = document.querySelector('.pf-crest .ac-avatar').getBoundingClientRect(); const top = document.elementFromPoint(b.left + b.width / 2, b.top + 8); return Boolean(top?.closest('.ac-avatar')); });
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
  const shopText = await page.locator('main').innerText();
  check('the shop says tickets are not sold on their own', shopText.includes('Tickets are not sold on their own'));
  check('no price in money and no checkout anywhere in the shop', !/\$\s?\d|USD|checkout|credit card|buy tickets/i.test(shopText));
  await shots(page, 'shop');
  const shelf = (await json(playerContext, '/api/v1/shop')).items;
  // The icons are put away: a player's face is their character, and nothing sells one.
  check('no icon is for sale', shelf.length > 0 && !shelf.some((i) => i.kind === 'avatar'));
  const cheap = shelf.filter((i) => i.price && i.price > 0 && i.price <= before && i.kind === 'frame').sort((a, b) => a.price - b.price)[0];
  await page.locator('button', { hasText: cheap.name }).last().click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  await shots(page, 'shop-item');
  await dialog.getByRole('button', { name: /^Buy for/ }).click();
  await dialog.getByRole('button', { name: `Confirm, spend ${cheap.price}` }).click();
  await dialog.getByRole('button', { name: 'Wear it now' }).waitFor();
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
  check('the maker opens on hair, with nothing to undo and nothing to save', (await page.locator('[role=tab][aria-selected=true]').getAttribute('data-tab')) === 'hair' && (await page.getByRole('button', { name: 'Undo' }).isDisabled()) && (await page.getByRole('button', { name: 'Done' }).count()) === 1);
  await page.locator('.ch-option', { hasText: /^Afro$/ }).click();
  check('a pick shows on the character at once', (await until(drawn, (d) => d !== asSaved)) !== asSaved);
  await page.getByRole('button', { name: 'Undo' }).click();
  check('Undo puts it back', (await until(drawn, (d) => d === asSaved)) === asSaved);
  await page.getByRole('tab', { name: 'Headwear' }).click();
  await page.locator('.ch-option', { hasText: /^Hijab$/ }).click();
  await page.getByRole('tab', { name: 'Hair' }).click();
  check('hair under a hijab says where it went', (await text(page.locator('.ch-covered'))).includes('covers your hair'));
  await shots(page, 'character-covered');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.ch-maker').waitFor();
  check('a change that was not saved is still there after a reload', (await page.locator('.ch-covered').count()) === 1 && (await savedLook()) === oldLook);
  await page.getByRole('tab', { name: 'Backdrop' }).click();
  await page.locator('.ch-option').nth(4).click();
  await shots(page, 'character-backdrop');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForURL((url) => url.pathname !== '/character');
  const newLook = await savedLook();
  check('Save keeps it, on the server', newLook !== oldLook, `${oldLook} to ${newLook}`);
  await go(staff, `${WEB}/u/${me}`);
  check('and another player sees that face on the profile', (await staff.locator('.ac-crest svg.ac-pixels').count()) > 0);
  const bad = await playerContext.request.put(`${WEB}/api/v1/account/character`, { data: { look: `${newLook}z` } });
  check('a character the art has no picture for is refused', bad.status() === 422 && (await savedLook()) === newLook, String(bad.status()));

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

  // ---- The room: full screen, a piece placed two ways, a friend in to stamp it, a loft on loan (docs/ROOM.md) ----
  // A filter changes the address and not the page: leaving the room goes back to the board as it was filtered.
  await go(page, `${WEB}/scores`);
  await page.evaluate(() => window.history.replaceState(null, '', '/scores?scope=friends'));
  await page.locator('.ac-tabs a[href="/room"]').click();
  await page.waitForURL('**/room');
  await page.locator('a[aria-label="Leave the room"]').first().click();
  await page.waitForURL('**/scores**');
  check('leaving the room goes back to the same filters', new URL(page.url()).search === '?scope=friends', page.url());

  // Getting there (docs/FRONTEND.md §9c-2): from the arcade, so the way back is not the feed. The tab
  // lights on the tap, a bus crosses pointed the way the Room tab sits, and it is gone inside a second.
  await page.locator('.ac-tabs a[href="/arcade"]').click();
  await page.waitForURL((url) => url.pathname === '/arcade');
  check('the tab a player is on is the lit one', (await page.locator('.ac-tabs a[data-lit]').evaluateAll((tabs) => tabs.map((a) => a.getAttribute('href')).join(' '))) === '/arcade');
  const rideAt = Date.now();
  await page.locator('.ac-tabs a[href="/room"]').click();
  const onTap = await page.evaluate(() => ({ lit: [...document.querySelectorAll('.ac-tabs a[data-lit]')].map((a) => a.getAttribute('href')).join(' '), side: document.querySelector('.mo-ride')?.getAttribute('data-side') ?? null, sign: document.querySelector('.mo-sign')?.textContent ?? null }));
  check('a tapped tab lights before its screen arrives', onTap.lit === '/room', onTap.lit);
  check('the way to the room is a bus pointed the way the Room tab sits, its sign a campus route', onTap.side === 'right' && /^[A-Z0-9 ]{1,6}$/.test(onTap.sign ?? ''), JSON.stringify(onTap));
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
  await page.locator('.ac-tabs a[href="/room"]').click();
  await page.waitForURL((url) => url.pathname === '/room');
  const second = await page.evaluate(() => ({ waiting: document.querySelectorAll('.rm-shut[data-state="loading"]').length, drawn: document.querySelectorAll('.rm-view').length }));
  check('a second visit to the room draws at once, with no empty floor', second.waiting === 0 && second.drawn === 1, JSON.stringify(second));
  // A room slow to answer stays behind the night: the bus never leaves an empty floor on screen.
  {
    const slow = await browser.newContext({ viewport: SIZES.phone, storageState: await playerContext.storageState() });
    const rider = await slow.newPage();
    await go(rider, `${WEB}/arcade`);
    await rider.route('**/api/v1/room', async (route) => {
      await sleep(1500);
      await route.continue();
    });
    await rider.locator('.ac-tabs a[href="/room"]').click();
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
    await calm.locator('.ac-tabs a[href="/room"]').click();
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
    const links = /func linkHook[\s\S]*?return """\n([\s\S]*?)\n\s*"""/.exec(native)?.[1]?.replace('\\(root)', new URL(WEB).host).replace('\\(list)', "'/arcade','/room','/notifications'");
    if (!mark || !cover || !links) throw new Error('the marks the app puts on a page were not found in Native.swift');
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
  const room = () => json(playerContext, '/api/v1/room');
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
  const keysOf = async (name) => (await page.locator(`nav.rm-dock[aria-label="${name}"] .rm-dock-key`).allInnerTexts()).map((t) => t.trim()).join(', ');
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
  check('the pieces are one row, with the room in view over it', strip < 0.2 && (await text(page.locator('.rm-line'))) === 'Pick a piece.', `${Math.round(strip * 100)}% of the screen`);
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
  await piece(page, DESK).click();
  await key(DESK, 'Put away').click();
  await until(standing, (n) => n === 3);
  await page.getByRole('button', { name: 'Empty tile, column 8, row 4' }).click();
  await page.locator('.rm-tile[data-aimed]').waitFor();
  await page.getByRole('button', { name: `Place ${DESK}` }).click();
  const edge = await until(() => at('fur_dorm_desk'), Boolean);
  check('a tile tapped first takes the piece picked for it, the rightmost column too', edge?.x === 6 && edge.y === 3, JSON.stringify(edge));
  await key(DESK, 'Lock').click();
  await page.getByRole('button', { name: 'Empty tile, column 4, row 5' }).click();
  await page.getByRole('button', { name: `Place ${FERN}` }).click();
  check('the next piece lands with its middle on the tile tapped', (await until(() => at('fur_fern'), Boolean))?.y === 4);
  await key(FERN, 'Lock').click();
  // A wall piece hangs on a hook: Move lights the free ones.
  await piece(page, BOARD).click();
  check('a wall piece has Move where furniture has Turn', (await keysOf(BOARD)) === 'Move, Put away, Lock', await keysOf(BOARD));
  await key(BOARD, 'Move').click();
  await page.locator('.rm-tile--lit').first().waitFor();
  check('its free hooks light up', (await text(page.locator('.rm-line'))) === 'Tap a lit spot.');
  await shots(page, 'room-carrying');
  await page.locator('.rm-tile--lit').first().click();
  const hung = await until(() => at('wal_whiteboard'), (s) => s && !(s.x === 3 && s.y === 1));
  check('and a tap hangs it there', hung?.surface === 'wall' && !(hung.x === 3 && hung.y === 1), JSON.stringify(hung));
  await key(BOARD, 'Lock').click();

  await go(staff, `${WEB}/friends`);
  await staff.locator(`a[href="/room/${me}"]`).click(); // the door on the friends list
  await staff.waitForURL((url) => url.pathname === `/room/${me}`);
  await staff.locator('.rm-view').waitFor();
  check('a profile has a door to the room too', (await (async () => { const look = await staffContext.newPage(); await go(look, `${WEB}/u/${me}`); const n = await look.locator(`a[href="/room/${me}"]`).count(); await look.close(); return n; })()) === 1);
  check('a friend is let in and sees the same room', (await staff.locator('.rm-piece').count()) === 5);
  check('a visitor gets no keys to change it', (await staff.locator('.rm-dock-key').count()) === 0 && (await staff.locator('.rm-tile').count()) === 0);
  // The room is drawn where it is: on its floor of the visitor's own building, with the floors over it
  // see-through and out of the way of a tap.
  check('a friend\'s room is on its floor of the visitor\'s building', (await staff.locator('.rm-view').getAttribute('data-floor')) === '1' && (await staff.locator('.rm-glass .rm-ghost').count()) === 1, String(await staff.locator('.rm-view').getAttribute('data-floor')));
  check('what is drawn over a visit takes no tap', (await staff.locator('.rm-glass :is(a, button)').count()) === 0 && (await staff.locator('.rm-glass').evaluate((el) => el.inert === true && getComputedStyle(el).pointerEvents === 'none')));
  const bedSeen = staff.getByRole('button', { name: BED, exact: true });
  await bedSeen.click(); // a real tap, through the floors above
  check('and the room under it is used as if nothing were over it', (await bedSeen.getAttribute('aria-pressed')) === 'true' && (await text(staff.locator('.rm-line'))).includes(BED), await text(staff.locator('.rm-line')));
  await bedSeen.click();
  await staff.getByRole('button', { name: 'Stamp: star' }).click();
  check('the friend leaves one stamp', (await until(async () => (await room()).stamps?.length ?? 0, (n) => n === 1)) === 1);
  await staff.locator('.rm-sticker').waitFor();
  check('and is not asked for another', (await staff.getByRole('button', { name: 'Stamp: heart' }).count()) === 0);
  await shots(staff, 'room-visit');
  await go(staff, `${WEB}/room`); // the friend moves in, so they have a door of their own
  await staff.locator('.rm-view').waitFor();

  await go(page, `${WEB}/room`);
  await page.locator('.rm-view').waitFor();
  check('the stamp is on the owner\'s wall', (await page.locator('.rm-sticker').count()) === 1);
  const home = page.locator(`a.rm-out-home[href="/room/${boss}"]:not([aria-hidden])`);
  check('a friend with an open door has a floor of the building, and it leads to their room', (await home.count()) === 1 && (await home.getAttribute('data-floor')) === '1' && (await home.locator('.rm-out-pane--friend').count()) >= 1, String(await home.count()));
  await home.click(); // on screen under the room at the size of a phone
  await page.waitForURL((url) => url.pathname === `/room/${boss}`);
  await page.locator('.rm-view[data-floor="1"]').waitFor();
  check('the friend\'s room opens on that floor, with the visitor\'s own room still over it', (await page.locator('.rm-ghost .rm-still').count()) === (await room()).standing.length, String(await page.locator('.rm-ghost .rm-still').count()));
  await shots(page, 'room-visit-floor');
  await go(page, `${WEB}/room`);
  await page.locator('.rm-view').waitFor();
  check('and at home again the friend is on the same floor', (await home.getAttribute('data-floor')) === '1');
  await dock(page, 'Door').click();
  check('the owner sees who stopped by', (await text(page.locator('.rm-visitors'))).includes(`@${boss}`));
  await page.getByRole('button', { name: 'Put mine up' }).click();
  check('the room can be put up for room of the week', (await until(async () => (await room()).own?.showcase, (on) => on === true)) === true);
  await shots(page, 'room-door');
  await page.getByRole('button', { name: 'Mine is up for it' }).click();
  check('and taken down again', (await until(async () => (await room()).own?.showcase, (on) => on === false)) === false);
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
  {
    // ---- A whole sign-in with the typed code, as the iPhone app does it ---------------------------------
    const typed = await browser.newContext({ viewport: SIZES.phone });
    const typedPage = await typed.newPage();
    typedPage.setDefaultTimeout(10000);
    await go(typedPage, `${WEB}/signin`);
    await typedPage.getByLabel('University email').fill(`cd${run}@rutgers.edu`);
    const asked = logLength();
    await typedPage.getByRole('button', { name: 'Email me a code' }).click();
    await typedPage.getByRole('heading', { name: 'Check your email' }).waitFor();
    const digits = await fromLog(asked, /\) code (\d{6})/g);
    // A reload (the app coming back from Mail) keeps the code field, without the address.
    await typedPage.reload();
    await typedPage.getByRole('heading', { name: 'Check your email' }).waitFor();
    check('a reload keeps the code field and forgets the address', !(await text(typedPage.locator('.ac-card'))).includes(`cd${run}@rutgers.edu`));
    await typedPage.getByLabel('Six-digit code from the email').fill(`${digits.slice(0, 3)} ${digits.slice(3)}`);
    await typedPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    await typedPage.waitForURL(/\/start/);
    check('the typed code signs a new account in', new URL(typedPage.url()).pathname === '/start', typedPage.url());
    // This browser never saw the tour, so the new account gets it first, ending where it picks its name.
    await typedPage.locator('.fd-card').first().waitFor();
    check('a new account in a browser that has not seen the tour gets it first', (await typedPage.locator('.fd-card .fd-word').allTextContents()).join(' ') === 'Hey Feed Daily Arcade Room Crews Drops');
    await typedPage.locator('.fd').evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await typedPage.getByRole('button', { name: 'Pick your name' }).click();
    await typedPage.locator('#st-handle').waitFor();
    check("the tour's last key opens the first step of setup", (await text(typedPage.locator('.st-head h1'))) === 'Pick your name');
    // Left there: an account that walks away from first run is brought back to it from the feed.
    await typedPage.goto(`${WEB}/feed`);
    await typedPage.waitForURL(/\/start/);
    check('an account that left first run is brought back to it from the feed', new URL(typedPage.url()).pathname === '/start' && new URL(typedPage.url()).searchParams.get('next') === '/feed', typedPage.url());
    await typedPage.locator('#st-handle').waitFor();
    check('and is not shown the tour again', (await typedPage.locator('.fd-card').count()) === 0);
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
      await page.locator('.st-progress').waitFor();
      const shown = `${await text(page.locator('.st-head h1'))}, ${await text(page.locator('.st-progress span'))}`;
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
    // Pick a name, then quit: the app is closed on the class step.
    const quitter = `q${run}`.slice(0, 20);
    await typedPage.locator('#st-handle').fill(quitter);
    await typedPage.getByRole('button', { name: 'Continue' }).click();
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
    check('on the step where they left, under the name they picked', (await text(again.locator('.st-card-text strong'))) === `@${quitter}`);
    await shots(again, 'start-resumed');
    const named = await older(again);
    check('and once it has a name, its phone and nothing else', named === 'Verify your phone, Step 1 of 1', named);
    // What stays open: the rules anyone may read, and the settings, where an account is deleted.
    await again.goto(`${WEB}/privacy`);
    await sleep(800);
    check('the privacy page stays open before first run ends', new URL(again.url()).pathname === '/privacy', again.url());
    // The one way out that is not the end: signed out, the way in is waiting.
    await again.goto(`${WEB}/start`);
    await again.getByRole('button', { name: 'Sign out' }).click();
    await again.locator('.fd-card .fd-word').first().waitFor();
    check('signing out of first run leaves a visitor at the way in', (await again.evaluate(async () => (await fetch('/api/v1/account')).json())).authenticated === false && (await text(again.locator('.fd-card .fd-word').first())) === 'Join');

    await signInQuietly(typed, `del${run}`);
    const deletion = await typed.newPage();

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
    await typed.close();

    // ---- Start over, a private test site's key: absent here, and where the server allows it, back to the tour ---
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
      localStorage.setItem('ac.toured', '1');
      sessionStorage.setItem('ac_arrived', '1');
    });
    await go(over, `${WEB}/settings`);
    await over.getByRole('button', { name: 'Start over' }).click();
    await shots(over, 'settings-start-over');
    await over.getByRole('button', { name: 'Wipe it' }).click();
    await over.waitForURL((u) => new URL(u).pathname === '/start');
    await over.locator('.fd-card .fd-word').first().waitFor();
    check('starting over opens the tour from its first card', (await text(over.locator('.fd-card .fd-word').first())) === 'Hey');
    check('signed out, with the tour unseen', await over.evaluate(async () => (await (await fetch('/api/v1/account')).json()).authenticated === false && localStorage.getItem('ac.toured') === null));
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
    let sent = '';
    reel.on('response', async (res) => { if (/\/feed\/mix(\?|$)/.test(res.url())) sent += await res.text().catch(() => ''); });
    await go(reel, `${WEB}/feed`);
    const card = reel.locator('.fd-card[data-kind="moment"]').filter({ hasText: `@${holder}` });
    // The reel asks for more as it is turned, so turn it until the card comes.
    for (let i = 0; i < 20 && (await card.count()) === 0; i += 1) {
      await reel.locator('.fd-card').last().evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
      await sleep(400);
    }
    await card.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    check(`${size}: the reel deals a run another player is on, in the words its numbers earned`, (await text(card.locator('.fd-line'))) === `End @${holder}'s 9-win streak.`, await text(card.locator('.fd-line')));
    check(`${size}: the hand to meet is not sent with the card`, sent.includes(`mom${run}`) && !sent.includes('rrr') && !sent.includes(`hand${run}`));
    await shots(reel, `moment-${size}`);
    const moves = size === 'phone' ? 'Paper' : 'Scissors';
    for (let i = 0; i < 3; i += 1) await card.getByRole('button', { name: moves, exact: true }).click();
    await card.getByRole('button', { name: 'Throw', exact: true }).click();
    await card.locator('.fx-met').waitFor();
    const said = await text(card.locator('.fd-line'));
    check(`${size}: the try is judged against the hand really locked, and says how it went`, size === 'phone' ? said === `You ended @${holder}'s streak.` : said === `@${holder} holds.`, said);
    await shots(reel, `moment-${size}-played`);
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
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const flash = page.locator(`.yay[data-cheer="e2e${run}yay"]`);
  await flash.waitFor({ timeout: 5000 }).catch(() => {});
  const said = (await flash.count()) === 1 ? await flash.innerText() : '';
  check('an unlock flashes over the screen with its name and what it paid', said.includes(`Night Owl ${run}`) && /achievement unlocked/i.test(said) && said.includes('+25'), said);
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

  // ---- A shop's two numbers: activated, and what its register sold (docs/SPONSORS.md §16) ---------------------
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
