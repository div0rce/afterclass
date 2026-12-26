// Afterclass — photographs every screen of a running stack for the look check (docs/TESTING.md §5.3):
// every page the web app has, on a phone and on a desktop, as a visitor, a brand-new player, an active
// player and (the staff desk) a staff account; every step of first run; and every email. It writes one
// PNG per screen and a manifest that also says what went wrong on each: a script error, a picture that
// did not load, a screen that would not hold still.
//
// It judges nothing. scripts/look/compare.mjs sets two of these folders side by side.
//
//   E2E_URL=http://afterclass.localhost:8088 E2E_API_LOG=api.log DATABASE_URL=... LOOK_OUT=<folder> node scripts/look/capture.mjs
//   LOOK_ONLY=/arcade,/room photographs only those pages. LOOK_MAIL=<apps/api/dist of the stack> adds its emails.
//   LOOK_GAMES=<the stack's own games file> lets a flow turn on a game that is still off (scripts/look/flows.mjs).
//
// The database must be a fresh local one (migrated, with the campus row): the seed signs its own
// accounts up, and the same accounts on the same build give the same pictures.
/* global document */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { howTosSeen } from '../how-tos.mjs';
import { addresses, countsFirst, pages, partsFor, uncovered } from '../pages.mjs';
import { pictures as watchPictures } from '../pictures.mjs';
import { UNDRAWN, hangTheSky } from './drawn.mjs';
import { gmailDark } from './gmail-dark.mjs';
import { FLOWS } from './flows.mjs';
import { PEOPLE, seed } from './seed.mjs';

const WEB = (process.env.E2E_URL ?? 'http://afterclass.localhost:8088').replace(/\/+$/, '');
const API_LOG = process.env.E2E_API_LOG;
const DATABASE_URL = process.env.DATABASE_URL;
const OUT = process.env.LOOK_OUT;
const ONLY = process.env.LOOK_ONLY?.split(',').map((s) => s.trim());
const MAIL = process.env.LOOK_MAIL;
const GAMES = process.env.LOOK_GAMES;
const TENANT = process.env.E2E_TENANT_ID ?? 'ten_rutgers';
if (!API_LOG || !DATABASE_URL || !OUT) {
  console.error('E2E_API_LOG, DATABASE_URL and LOOK_OUT are required (see the top of this file).');
  process.exit(2);
}
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(DATABASE_URL)) {
  console.error('Refusing to run: DATABASE_URL is not a local database.');
  process.exit(2);
}

/** A phone first (the size most players hold), then a laptop. The iPhone app is the phone size with its own user agent. */
export const DEVICES = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
};
const APP_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 AfterclassApp/1.0';
/** Taller than this and the picture is cut: an endless list is not a screen. */
const TALLEST = 6000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slug = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';

/** Lay games over the stack's games file, which it reads on every request; `games({})` puts it back. */
const gamesFile = GAMES ? JSON.parse(readFileSync(GAMES, 'utf8')) : null;
const games = (over) => {
  if (!gamesFile) throw new Error('LOOK_GAMES has to name the games file this stack reads');
  writeFileSync(GAMES, JSON.stringify({ ...gamesFile, ...over }));
};

// The pages this stack has. LOOK_APP is its own apps/web/src/app when the stack is another commit (the base of
// a pull request): a page it does not have is not photographed there, and shows up as new.
const routes = pages(process.env.LOOK_APP);
const parts = partsFor(process.env.LOOK_APP);
const missing = uncovered(routes, parts);
if (missing.length > 0) {
  console.error(`These pages have a [part] in their path and no entry in PARTS (scripts/e2e-layout.mjs), so they would go unphotographed:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
const screens = [];

/** Wait until the page has said everything it is going to say. */
async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); // a game keeps a socket open
  await page.locator('.ac-loading').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  // What a page draws by itself is empty until it is drawn: a hall and its block (docs/ROOM.md §2b), Blackout's lit windows.
  await page.waitForFunction((undrawn) => document.querySelector(undrawn) === null, UNDRAWN, { timeout: 15000 }).catch(() => {});
  await page
    .evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})));
      // Pictures further down load when they are scrolled to; the photograph is of the whole page.
      for (const img of document.images) img.loading = 'eager';
      await Promise.all([...document.images].filter((img) => !img.complete).map((img) => new Promise((done) => { img.onload = done; img.onerror = done; setTimeout(done, 4000); })));
    })
    .catch(() => {});
}

/**
 * A clock is not a design. The time of day, a countdown, "3 minutes ago" and a code made up for each
 * account are different on every run, so each is rewritten to a fixed stand-in of the same shape just
 * before the picture: the words around it, its type and its place are still compared. Anything else
 * that moves by itself is marked on the page with data-look="live" and painted over.
 */
async function still(page) {
  await page.evaluate(hangTheSky).catch(() => {});
  const flattened = await page
    .evaluate(() => {
      const boxes = () => document.body.querySelectorAll('*').length;
      const before = boxes();
      const rules = [
        [/\b(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?\b/g, (m, day) => `${day} 00:00`], // a timestamp shown raw
        [/\b\d{1,2}:\d{2}(:\d{2})?(\s?[AP]M)?\b/gi, (m) => `00:00${/m$/i.test(m) ? ' PM' : ''}`],
        [/\b\d+\s?[dhm](\s\d+\s?[hms]){1,3}\b/g, (m) => m.replace(/\d+/g, '00')],
        // One wording for every short while: "just now", "1 minute ago" and "2 minutes ago" are the same screen a moment apart.
        [/\b(\d+|an?)\s(seconds?|minutes?|mins?|hours?|hrs?)\s(ago|left)\b/gi, (m, n, unit, tail) => `0 minutes ${tail}`],
        [/\bin\s(\d+|an?)\s(seconds?|minutes?|mins?|hours?|hrs?)\b/gi, 'in 0 minutes'],
        [/\bjust now\b/gi, '0 minutes ago'],
        [/\/r\/[0-9A-Z]{2,}/g, (m) => `/r/${'0'.repeat(m.length - 3)}`],
        [/\blocalhost:\d{2,5}/g, 'localhost'], // the port this stack happens to run on
      ];
      const walker = document.createTreeWalker(document.body, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!/\d|just now/i.test(node.nodeValue) || node.parentElement?.closest('script, style, [data-look="live"]')) continue;
        let text = node.nodeValue;
        for (const [pattern, to] of rules) text = text.replace(pattern, to);
        if (text !== node.nodeValue) node.nodeValue = text;
      }
      // A <time> is a clock or a date by its own word, however its pieces are nested.
      for (const el of document.body.querySelectorAll('time')) {
        if (el.closest('[data-look="live"]')) continue;
        // Text by text: writing the whole element would flatten a countdown's boxes into one line of words.
        const pieces = document.createTreeWalker(el, 4);
        for (let node = pieces.nextNode(); node; node = pieces.nextNode()) {
          if (/\d/.test(node.nodeValue)) node.nodeValue = node.nodeValue.replace(/\d+/g, '00');
        }
      }
      // A framework writes "5h 18m 21s" as several pieces of text in one element: read them as the one line they are.
      for (const el of document.body.querySelectorAll('*')) {
        if (el.childNodes.length < 2 || el.childElementCount > 0 || !/\d/.test(el.textContent) || el.closest('script, style, [data-look="live"]')) continue;
        let text = el.textContent;
        for (const [pattern, to] of rules) text = text.replace(pattern, to);
        if (text !== el.textContent) el.textContent = text;
      }
      for (const input of document.querySelectorAll('input[type="datetime-local"], input[type="time"], input[type="date"]')) {
        input.value = input.type === 'time' ? '00:00' : input.type === 'date' ? '2000-01-01' : '2000-01-01T00:00';
      }
      for (const input of document.querySelectorAll('input[type="text"], input:not([type]), input[type="url"]')) {
        const value = input.value.replace(/\/r\/[0-9A-Z]{2,}/g, (m) => `/r/${'0'.repeat(m.length - 3)}`).replace(/\blocalhost:\d{2,5}/g, 'localhost');
        if (value !== input.value) input.value = value;
      }
      return before - boxes();
    })
    .catch(() => 0);
  // Only words may be rewritten. An element lost here is a piece of the design nobody compares any more.
  if (flattened > 0) throw new Error(`the look check itself removed ${flattened} element${flattened === 1 ? '' : 's'} from the page while stilling its clocks`);
}

/**
 * One screen: the picture, and what was wrong with it. A picture is taken until two in a row are the
 * same, so a screen caught mid-change is not mistaken for a changed design; one that never holds
 * still is marked, and the compare step fails on it.
 */
async function shoot(page, name, facts, missingPictures) {
  const file = `${name}.png`;
  mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  const height = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
  // Under a modal dialog the screen is the picture. A picture of the whole page stretches the window to the
  // page's length first, and a reel inside the dialog is then turned back to its first card.
  const modal = await page.evaluate(() => document.querySelector('dialog:modal') !== null).catch(() => false);
  const options = {
    animations: 'disabled',
    caret: 'hide',
    mask: [page.locator('[data-look="live"]')],
    maskColor: '#ff00ff',
    ...(modal ? {} : height > TALLEST ? { clip: { x: 0, y: 0, width: page.viewportSize().width, height: TALLEST }, fullPage: true } : { fullPage: true }),
  };
  const take = async () => {
    await still(page);
    return page.screenshot(options);
  };
  let last = await take();
  let steady = false;
  for (let i = 0; i < 5 && !steady; i += 1) {
    await sleep(250);
    const next = await take();
    steady = next.equals(last);
    last = next;
  }
  writeFileSync(path.join(OUT, file), last);
  // An <img>, an SVG <image> and a CSS background alike: whatever was asked for and did not arrive as a picture.
  const broken = await missingPictures().catch((err) => [`the pictures could not be checked: ${String(err?.message ?? err).split('\n')[0].slice(0, 160)}`]);
  screens.push({ name, file, steady, broken, ...facts });
}

/**
 * Every account here is minutes old, so its first unlocks would flash over whichever page came next
 * (docs/FRONTEND.md §9c-3) and be photographed on some runs and not others. Each browser is told they
 * were cheered already; the platform suite is what checks the flash.
 */
function cheeredAlready() {
  const get = Storage.prototype.getItem;
  Storage.prototype.getItem = function getItem(key) {
    return String(key).startsWith('ac_cheered:') ? String(Number.MAX_SAFE_INTEGER) : get.call(this, key);
  };
}

/** A page, opened fresh at one size by one person. Errors the page throws are the page's, and are kept. */
async function visit(browser, state, device, deviceName, url, name, act) {
  const context = await browser.newContext({ ...device, reducedMotion: 'reduce', storageState: state.storage, ...(state.agent ? { userAgent: state.agent } : {}) });
  // A how-to opens over its page once by itself (docs/FRONTEND.md §9b-2). The page is what is photographed; each how-to has a flow of its own (flows.mjs).
  await howTosSeen(context);
  // The iPhone app's web view has no web push, so nothing about notifications in a browser belongs on its screens.
  if (state.agent === APP_AGENT) await context.addInitScript(() => ['PushManager', 'Notification'].forEach((name) => delete globalThis[name]));
  await context.addInitScript(cheeredAlready);
  const page = await context.newPage();
  const errors = [];
  const missingPictures = watchPictures(page);
  page.on('pageerror', (err) => errors.push(String(err.message).split('\n')[0].slice(0, 200)));
  try {
    const res = await page.goto(`${WEB}${url}`, { timeout: 30000 });
    await settle(page);
    const landed = new URL(page.url());
    const facts = { path: name.path, state: state.name, device: deviceName, status: res?.status() ?? 0, landed: `${landed.host === new URL(WEB).host ? '' : landed.host}${landed.pathname}` };
    if (act) await act({ page, settle, db, tenant: TENANT, games, shoot: (step) => shoot(page, `${state.name}/${slug(`${name.path}-${step}`)}@${deviceName}`, { ...facts, path: `${name.path}: ${step}`, errors: [...errors] }, missingPictures) });
    else await shoot(page, `${state.name}/${slug(name.path)}@${deviceName}`, { ...facts, errors }, missingPictures);
  } catch (err) {
    screens.push({ name: `${state.name}/${slug(name.path)}@${deviceName}`, path: name.path, state: state.name, device: deviceName, failed: String(err?.message ?? err).split('\n')[0].slice(0, 300), steady: true, broken: [], errors });
  } finally {
    if (act && gamesFile) games({});
    await context.close();
  }
}

/** The bytes of the attachment an `<img src="cid:...">` names, if the mail carries it. */
const carried = (mail, src) => {
  const found = (mail.attachments ?? []).find((a) => a.contentId === src.slice(4));
  return found ? Buffer.from(found.content, 'base64') : null;
};
/** What kind of picture these bytes are, of the kinds mail apps draw. */
const kind = (bytes) => (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : bytes.subarray(0, 4).toString('latin1') === 'GIF8' ? 'image/gif' : null);

const started = Date.now();
const pg = createRequire(new URL('../../packages/db/package.json', import.meta.url))('pg');
const db = new pg.Client({ connectionString: DATABASE_URL, options: '-c TimeZone=UTC' });
const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
await db.connect();
let seedFailures = [];
try {
  const seeded = await seed({ browser, web: WEB, apiLog: API_LOG, db, tenant: TENANT, viewport: DEVICES.phone.viewport });
  seedFailures = seeded.failed;
  const storage = {};
  for (const [who, context] of Object.entries(seeded.contexts)) {
    storage[who] = await context.storageState();
    await context.close();
  }
  const empty = { cookies: [], origins: [] };
  const wanted = (url) => !ONLY || ONLY.includes(url);
  const desk = (url) => url === '/admin' || url.startsWith('/admin/');
  // The moderation rooms open for staff only: everyone else is shown the door, so they are photographed as both.
  const staffRoom = (url) => desk(url) || url === '/moderation' || url.startsWith('/moderation/');
  const everyone = addresses(routes, PEOPLE.active, parts, seeded.made).filter((u) => u !== '/start' && !desk(u));

  // Each person is one line of work, in a fixed order: opening a page can change the next one (an inbox
  // read, a card seen), and the same order on both sides keeps that from showing up as a difference.
  const lines = [
    { name: 'out', storage: empty, urls: everyone },
    { name: 'new', storage: storage.new, urls: addresses(routes, PEOPLE.fresh, parts, seeded.made).filter((u) => u !== '/start' && !desk(u)) },
    { name: 'active', storage: storage.active, urls: everyone },
    { name: 'staff', storage: storage.staff, urls: addresses(routes, PEOPLE.staff, parts, seeded.made).filter(staffRoom) },
    // The iPhone app is the site in a shell that names itself in the user agent; pages hide what makes no sense there.
    // It is the active player again, so it waits its turn behind them.
    { name: 'app', storage: storage.active, agent: APP_AGENT, urls: everyone, devices: ['phone'], after: 'active' },
  ];
  const walk = async (state) => {
    for (const url of state.urls.filter(wanted)) {
      for (const deviceName of state.devices ?? Object.keys(DEVICES)) await visit(browser, state, DEVICES[deviceName], deviceName, url, { path: url });
    }
    for (const next of lines.filter((l) => l.after === state.name)) await walk(next);
  };
  // Pages that count what players do are taken before anyone walks: beside the walk, their numbers
  // depend on who got to the homepage first.
  const staffLine = lines.find((l) => l.name === 'staff');
  const { counts, rest } = countsFirst(staffLine.urls);
  await walk({ ...staffLine, urls: counts });
  staffLine.urls = rest;
  await Promise.all(lines.filter((l) => !l.after).map(walk));

  // ---- Journeys with screens no address reaches: first run, a game in play, a menu open -------------
  for (const flow of FLOWS.filter((f) => wanted(f.path))) {
    const people = { out: empty, new: storage.new, active: storage.active, staff: storage.staff, app: storage.active };
    let state = { name: flow.as, storage: people[flow.as], ...(flow.as === 'app' ? { agent: APP_AGENT, devices: ['phone'] } : {}) };
    if (flow.as === 'unnamed') {
      // An account that has signed in and not yet picked a name: one per device, since walking first run uses it up.
      for (const deviceName of Object.keys(DEVICES)) {
        const made = await seeded.signUp(`lookrun${deviceName}`);
        state = { name: 'new', storage: await made.storageState() };
        await made.close();
        await visit(browser, state, DEVICES[deviceName], deviceName, flow.path, { path: flow.path }, flow.walk);
      }
      continue;
    }
    for (const deviceName of state.devices ?? Object.keys(DEVICES)) await visit(browser, state, DEVICES[deviceName], deviceName, flow.path, { path: flow.path }, flow.walk);
  }

  // ---- Every email, as a mail app draws it, with its pictures fetched the way a mail app fetches them ----
  if (MAIL && (!ONLY || ONLY.includes('mail'))) {
    const catalogue = path.join(MAIL, 'auth', 'email-catalogue.js');
    if (existsSync(catalogue)) {
      const { emailCatalogue } = await import(pathToFileURL(catalogue).href);
      // The mail is written for the real site, word for word as it is sent; its pictures are asked of this stack.
      const SITE = 'https://afterclass.lol';
      const here = (address) => (address.startsWith(`${SITE}/`) ? `${WEB}${address.slice(SITE.length)}` : address);
      const outside = await browser.newContext(); // no cookie, no referrer: a stranger, as a mail app is
      for (const mail of await emailCatalogue(SITE)) {
        const sources = [...mail.html.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
        const pictures = [];
        for (const src of sources) {
          const problem = await (async () => {
            if (src.startsWith('cid:')) {
              // A picture carried inside the mail: nothing to fetch, but it has to be there and be a picture.
              const bytes = carried(mail, src);
              if (!bytes) return 'names an attachment the mail does not carry';
              return kind(bytes) ? null : 'is carried in the mail but is not a PNG, JPEG or GIF';
            }
            if (!/^https:\/\//.test(src)) return 'is not a full https address, so a mail app cannot fetch it';
            if (!src.startsWith(`${SITE}/`)) return 'is not served by the site';
            const res = await outside.request.get(here(src), { maxRedirects: 0 }).catch((err) => ({ failed: String(err.message).split('\n')[0] }));
            if (res.failed) return `did not answer (${res.failed})`;
            if (res.status() !== 200) return `answered ${res.status()} to a stranger`;
            const type = res.headers()['content-type'] ?? '';
            if (!/^image\/(png|jpeg|gif)\b/.test(type)) return `is ${type || 'no kind of picture'}; mail apps draw PNG, JPEG and GIF`;
            return (await res.body()).length > 0 ? null : 'is empty';
          })();
          pictures.push({ src, problem });
        }
        for (const [deviceName, device] of Object.entries(DEVICES)) {
          const context = await browser.newContext({ ...device, viewport: deviceName === 'desktop' ? { width: 800, height: 900 } : device.viewport });
          await context.route(`${SITE}/**`, async (route) => route.fulfill({ response: await outside.request.get(here(route.request().url()), { maxRedirects: 0 }) }));
          const page = await context.newPage();
          const missingPictures = watchPictures(page);
          // Carried pictures are drawn from their own bytes, as a mail app does.
          const html = mail.html.replace(/src="(cid:[^"]+)"/g, (whole, src) => {
            const bytes = carried(mail, src);
            return bytes && kind(bytes) ? `src="data:${kind(bytes)};base64,${bytes.toString('base64')}"` : whole;
          });
          // On a phone, once more as Gmail's dark mode draws it, which turns every color over.
          for (const [look, drawn] of deviceName === 'phone' ? [['', html], [', Gmail dark', gmailDark(html)]] : [['', html]]) {
            await page.setContent(drawn, { waitUntil: 'load' });
            await settle(page);
            await shoot(page, `mail/${slug(`${mail.name}${look}`)}@${deviceName}`, { path: `mail/${mail.name}`, state: 'mail', device: deviceName, status: 200, landed: '', errors: [], pictures }, missingPictures);
          }
          await context.close();
        }
      }
      await outside.close();
    }
  }
} finally {
  await browser.close();
  await db.end();
}

screens.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify({ web: WEB, seedFailures, screens }, null, 1)}\n`);
const crashed = screens.filter((s) => s.failed);
console.log(`look: ${screens.length} screens photographed in ${Math.round((Date.now() - started) / 1000)}s${seedFailures.length ? `, ${seedFailures.length} seed steps failed` : ''}${crashed.length ? `, ${crashed.length} would not open` : ''}`);
for (const line of seedFailures) console.log(`  seed: ${line}`);
for (const s of crashed) console.log(`  ${s.name}: ${s.failed}`);
