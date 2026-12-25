// Afterclass — every page fits its screen (docs/TESTING.md §5.2). Walks every page the web app has, at a
// phone, a tablet and a desktop width, signed out and signed in, plus each step of first run, and runs
// the layout audit (scripts/layout-audit.mjs) on each: nothing scrolls sideways, nothing a player reads
// or presses is off the screen, no text runs out of its box, and no two pieces of text overlap. It also
// checks that every picture a page asks for arrives as a picture.
// On a phone it also checks that no page is a dead end: each one is a lit tab or carries a back key in the
// top left corner, and signed in that key is pressed and has to leave the page.
//
// The list of pages is read from apps/web/src/app, so a new page is walked the day it is added. A page
// with a `[part]` in its path needs an entry in PARTS below; without one this script fails and says so.
//
// It needs the same LOCAL, non-production stack as scripts/e2e-platform.mjs:
//
//   E2E_URL=http://afterclass.localhost:3163 E2E_API_LOG=api.log DATABASE_URL=... node scripts/e2e-layout.mjs
//   E2E_SHOTS=<folder> saves a screenshot of every page that fails. E2E_ONLY=/start,/plus walks only those.
/* global document, getComputedStyle, Image, location */
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { auditLayout } from './layout-audit.mjs';

const WEB = (process.env.E2E_URL ?? 'http://afterclass.localhost:3163').replace(/\/+$/, '');
const API_LOG = process.env.E2E_API_LOG;
const DATABASE_URL = process.env.DATABASE_URL;
const SHOTS = process.env.E2E_SHOTS;
const ONLY = process.env.E2E_ONLY?.split(',').map((s) => s.trim());
const TENANT = process.env.E2E_TENANT_ID ?? 'ten_rutgers';
if (!API_LOG || !DATABASE_URL) {
  console.error('E2E_API_LOG and DATABASE_URL are required (see the top of this file).');
  process.exit(2);
}
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(DATABASE_URL)) {
  console.error('Refusing to run: DATABASE_URL is not a local database.');
  process.exit(2);
}

export const SIZES = { phone: { width: 375, height: 667 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1440, height: 900 } };

/**
 * What stands in for each `[part]` of a page's path. A value that names nothing real still walks the
 * page: its "not found" state is a screen a player can land on, and has to fit like any other.
 * `me` is replaced by the signed-in player's handle.
 */
const PARTS = {
  '/u/[handle]': ['me'],
  '/d/[code]': ['n0tadr0p0000'],
  '/partners/plan/[token]': ['not-a-plan'],
  '/room/[handle]': ['me', 'no_such_player'],
  '/admin/[section]': ['plus', 'growth', 'visits', 'reports'],
  '/admin/events/[slug]': ['no-such-event'],
  '/events/[slug]': ['no-such-event'],
  '/guilds/[slug]': ['no-such-guild'],
  '/schools/[slug]': ['no-such-school'],
  '/rps/[id]': ['no-such-bracket'],
  '/ambassadors/certificate/[term]': ['f26'],
  '/archives/[term]': ['f26'],
  '/archives/[term]/replay': ['f26'],
};

/** Every page path under apps/web/src/app: route groups `(x)` drop out, `[part]` stays for PARTS. */
function pages() {
  const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'src', 'app');
  const found = [];
  const walk = (dir, route) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), /^\(.*\)$/.test(entry.name) ? route : `${route}/${entry.name}`);
      else if (entry.name === 'page.tsx') found.push(route || '/');
    }
  };
  walk(app, '');
  return found.sort();
}

let failed = 0;
let walked = 0;
function check(name, ok, detail = '') {
  if (!ok) failed += 1;
  if (!ok || process.env.E2E_VERBOSE) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `\n       ${detail}` : ''}`);
}
let phones = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const slug = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';

async function fromLog(from, pattern) {
  for (let i = 0; i < 80; i += 1) {
    const hit = [...readFileSync(API_LOG, 'utf8').slice(from).matchAll(pattern)].at(-1)?.[1];
    if (hit) return hit;
    await sleep(100);
  }
  throw new Error(`nothing matching ${pattern} in the API log: is E2E_API_LOG the running API and is it outside production?`);
}

/** A signed-in browser. With `named`, first run is already behind them. */
async function signIn(browser, handle, named) {
  const context = await browser.newContext({ viewport: SIZES.phone });
  const from = readFileSync(API_LOG, 'utf8').length;
  const asked = await context.request.post(`${WEB}/api/v1/auth/verify/request`, { data: { email: `${handle}@rutgers.edu` } });
  if (asked.status() !== 202) throw new Error(`sign-in request: ${asked.status()} ${await asked.text()}`);
  const token = await fromLog(from, /\(token ([^)\s]+)\)/g);
  const confirmed = await context.request.post(`${WEB}/api/v1/auth/verify/confirm`, { data: { token } });
  if (confirmed.status() !== 200) throw new Error(`sign-in confirm: ${confirmed.status()} ${await confirmed.text()}`);
  if (named) {
    const set = await context.request.patch(`${WEB}/api/v1/account`, { data: { handle } });
    if (set.status() !== 200) throw new Error(`username: ${set.status()} ${await set.text()}`);
    // Where the stack can text a code (TEXTS_DEV_LOG=1), first run cannot end without a verified number.
    const prefs = await (await context.request.get(`${WEB}/api/v1/notifications/preferences`)).json();
    if (prefs.available === true && !prefs.phone?.verified) {
      phones += 1;
      const sent = readFileSync(API_LOG, 'utf8').length;
      const number = `(201) 555-${String((Date.now() + phones) % 10000).padStart(4, '0')}`;
      const texted = await context.request.post(`${WEB}/api/v1/account/phone`, { data: { phone: number } });
      if (texted.status() >= 300) throw new Error(`phone: ${texted.status()} ${await texted.text()}`);
      const code = await fromLog(sent, /\[texts\][^\n]*?\b(\d{6})\b/g);
      const verified = await context.request.post(`${WEB}/api/v1/account/phone/verify`, { data: { code } });
      if (verified.status() >= 300) throw new Error(`phone code: ${verified.status()} ${await verified.text()}`);
    }
    // First run asks for the class year and the age answer before it ends.
    const offer = await (await context.request.get(`${WEB}/api/v1/account/onboarding`)).json();
    const about = await context.request.patch(`${WEB}/api/v1/account`, { data: { graduationYear: offer.years[0], adult: true } });
    if (about.status() !== 200) throw new Error(`class year: ${about.status()} ${await about.text()}`);
    const done = await context.request.post(`${WEB}/api/v1/account/onboarding/complete`, { data: {} });
    if (done.status() !== 200) throw new Error(`first run: ${done.status()} ${await done.text()}`);
  }
  return context;
}

/** The page as it stands, at every size. */
async function fits(page, name) {
  const was = page.viewportSize();
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport);
    await sleep(250);
    const problems = await auditLayout(page);
    walked += 1;
    check(`${name} @${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 6).join('\n       '));
    if (SHOTS && problems.length > 0) await page.screenshot({ path: `${SHOTS}/${slug(name)}-${size}.png`, fullPage: true });
  }
  if (was) await page.setViewportSize(was);
}

/**
 * No screen is a dead end (docs/FRONTEND.md "The way back"). On a phone every page either is a place
 * the player is standing on (its tab, or You, is lit) or carries one round key in the top left corner
 * that is a real link to another page. A one-job page (sign-in, first run) has no tabs and keeps the
 * name as its way out. With `press`, the key is pressed too and has to leave the page.
 */
async function wayBack(page, name, press) {
  const found = await page.evaluate(() => {
    const seen = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || r.width === 0 || r.height === 0) return null;
      return { left: r.left, top: r.top, width: r.width, height: r.height, href: el.getAttribute('href') ?? '' };
    };
    const first = (selector) => [...document.querySelectorAll(selector)].map(seen).find(Boolean) ?? null;
    return {
      key: first('a.ac-back, a.quad-back, a.rm-round'),
      lit: first('.ac-tabs a[aria-current="page"], .ac-bar a.ac-me[aria-current="page"]'),
      tabs: first('.ac-tabs'),
      name: first('.ac-bar a.ac-bar-mark'),
      path: location.pathname,
    };
  });
  if (found.lit) return;
  if (!found.key) {
    check(`${name} has a way back`, !found.tabs && Boolean(found.name), 'no back key in the bar, no lit tab, and no name to go home by');
    return;
  }
  const { key } = found;
  const to = key.href ? new URL(key.href, page.url()).pathname : '';
  check(`${name}: the back key is thumb-sized, in the top left corner`, key.width >= 44 && key.height >= 44 && key.left < 96 && key.top < 140, `${Math.round(key.width)}x${Math.round(key.height)} at ${Math.round(key.left)},${Math.round(key.top)}`);
  check(`${name}: the back key is a link to another page`, to !== '' && to !== found.path, `href ${key.href || '(none)'}`);
  if (!press) return;
  // A new player's practice round opens over the game; it is put away first, as a player would.
  const skip = page.locator('dialog[open] .quad-tutorial__skip');
  if (await skip.count()) await skip.click();
  const from = new URL(page.url());
  const pressed = await page.locator('a.ac-back:visible, a.quad-back:visible, a.rm-round:visible').first().click({ timeout: 5000 }).then(() => true, () => false);
  const left = pressed && (await page.waitForURL((url) => url.pathname !== from.pathname || url.origin !== from.origin, { timeout: 8000 }).then(() => true, () => false));
  check(`${name}: pressing the back key leaves the page`, left, pressed ? `still at ${page.url()}` : 'the key could not be pressed: something covers it');
}

async function open(page, url) {
  await page.goto(url);
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); // a game keeps a socket open
  await page.locator('.ac-loading').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  // Entrances finish before anything is measured: a card half-way through sliding in overlaps its neighbour.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
}

/**
 * Every picture a page asks for arrives as a picture. Watches the page's image requests (an `<img>`, an
 * SVG `<image>`, a CSS background) and answers the ones that failed since it was last asked: a 404, or a
 * redirect that ends on a page of words, leaves a hole where the art was and nothing else notices.
 */
function pictures(page) {
  let broken = [];
  let arrived = [];
  page.on('response', (res) => {
    if (res.request().resourceType() !== 'image') return;
    const status = res.status();
    if (status >= 300 && status < 400) return; // followed; where it ends is judged
    const type = res.headers()['content-type'] ?? '';
    if (status >= 400 || !type.startsWith('image/')) broken.push(`${new URL(res.url()).pathname} answered ${status} ${type || 'with no type'}`);
    else arrived.push(res.url());
  });
  page.on('requestfailed', (req) => {
    const why = req.failure()?.errorText ?? '';
    if (req.resourceType() === 'image' && !why.includes('ERR_ABORTED')) broken.push(`${new URL(req.url()).pathname} failed: ${why}`);
  });
  return async () => {
    // A file that arrived as a picture and cannot be drawn (a corrupt PNG, an SVG that does not parse):
    // each one is decoded again in the page, so an SVG <image> and a CSS background are judged like an <img>.
    // Only on a page of the picture's own host: a page may draw its own pictures and no one else's
    // (img-src 'self'), and the back key that ends a page's turn can land on the other host.
    const here = new URL(page.url()).origin;
    const urls = [...new Set(arrived)].filter((src) => new URL(src).origin === here);
    const undrawn = await page.evaluate(
      (list) =>
        Promise.all(
          list.map((src) => {
            const img = new Image();
            img.src = src;
            return img.decode().then(
              () => (img.naturalWidth > 0 || src.split('?')[0].endsWith('.svg') ? null : `${new URL(src).pathname} could not be drawn`),
              () => `${new URL(src).pathname} could not be drawn`,
            );
          }),
        ).then((found) => found.filter(Boolean)),
      urls,
    );
    const all = [...new Set([...broken, ...undrawn])];
    broken = [];
    arrived = [];
    return all;
  };
}

const routes = pages();
const missing = routes.filter((r) => r.includes('[') && !PARTS[r]);
if (missing.length > 0) {
  console.error(`These pages have a [part] in their path and no entry in PARTS (scripts/e2e-layout.mjs), so they would go unwalked:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const pg = createRequire(new URL('../packages/db/package.json', import.meta.url))('pg');
const db = new pg.Client({ connectionString: DATABASE_URL });
const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
await db.connect();
try {
  const me = `fit${run}`.slice(0, 20);
  const player = await signIn(browser, me, true);
  await db.query(`UPDATE "Membership" m SET role = 'admin' FROM "User" u WHERE u.id = m."userId" AND u.email = $1 AND m."tenantId" = $2`, [`${me}@rutgers.edu`, TENANT]);
  const guest = await browser.newContext({ viewport: SIZES.phone });
  const urls = routes.flatMap((r) => (r.includes('[') ? PARTS[r].map((v) => r.replace(/\[[^\]]+\]/, v === 'me' ? me : v)) : [r])).filter((u) => !ONLY || ONLY.includes(u));

  for (const [who, context] of [['signed out', guest], ['signed in', player]]) {
    const page = await context.newPage();
    const brokenPictures = pictures(page);
    for (const url of urls) {
      if (url === '/start') continue; // walked step by step below
      await open(page, `${WEB}${url}`);
      await fits(page, `${url} (${who})`);
      const broken = await brokenPictures();
      check(`${url} (${who}): every picture loads`, broken.length === 0, broken.slice(0, 6).join('\n       '));
      // Last, because it leaves the page. Pressed once per page, signed in: that is where every room opens.
      await wayBack(page, `${url} (${who})`, who === 'signed in');
    }
    await page.close();
  }
  // A page nobody made: the not-found screen.
  if (!ONLY) {
    const page = await guest.newPage();
    const brokenPictures = pictures(page);
    // On Afterclass an unknown top-level address goes home (routes.ts); one under a real room is a 404.
    const lost = await page.goto(`${WEB}/u/no-such/page-${run}`);
    check('a missing Afterclass page answers 404 with the drawn page', lost?.status() === 404 && (await page.locator('.lost-room svg').count()) === 1, `status ${lost?.status()} at ${page.url()}`);
    await fits(page, 'a missing Afterclass page');
    const lostPictures = await brokenPictures();
    check('a missing Afterclass page: every picture loads', lostPictures.length === 0, lostPictures.slice(0, 6).join('\n       '));
    // The same on the game host, which /canvas leads to.
    await page.goto(`${WEB}/canvas`);
    const game = new URL(page.url()).origin;
    const gone = await page.goto(`${game}/no-such-page-${run}`);
    check('a missing Quad page answers 404 with the drawn page', gone?.status() === 404 && (await page.locator('.lost-quad svg').count()) === 1, `status ${gone?.status()} at ${page.url()}`);
    await fits(page, 'a missing Quad page');
    const gonePictures = await brokenPictures();
    check('a missing Quad page: every picture loads', gonePictures.length === 0, gonePictures.slice(0, 6).join('\n       '));
    for (const [name, origin] of [['Afterclass', WEB], ['Quad', game]]) {
      const robots = await page.request.get(`${origin}/robots.txt`);
      const map = await page.request.get(`${origin}/sitemap.xml`);
      const text = await robots.text();
      check(`${name} serves robots.txt and a sitemap`, robots.status() === 200 && text.includes(`Sitemap: ${origin}/sitemap.xml`) && text.includes('Disallow: /api/') && map.status() === 200 && (await map.text()).includes(`<loc>${origin}/`), `robots ${robots.status()}, sitemap ${map.status()}`);
    }
    await page.close();
  }

  // ---- First run, step by step, as a new account sees it ---------------------------------------------
  if (!ONLY || ONLY.includes('/start')) {
    const fresh = await signIn(browser, `new${run}`.slice(0, 20), false);
    const page = await fresh.newPage();
    const brokenPictures = pictures(page);
    await open(page, `${WEB}/start`);
    await page.locator('.st-progress').waitFor();
    await fits(page, '/start: Pick your name (empty)');
    // The longest name allowed, and one that is taken: the two widest states of the card and the hint.
    await page.locator('#st-handle').fill('W'.repeat(24));
    await sleep(700);
    await fits(page, '/start: Pick your name (24 characters)');
    await page.locator('#st-handle').fill(me);
    await page.locator('#st-name-hint').filter({ hasText: 'taken' }).waitFor({ timeout: 8000 });
    await fits(page, '/start: Pick your name (taken)');
    await page.locator('#st-handle').fill(`new${run}`.slice(0, 20));
    await page.locator('#st-name-hint').filter({ hasText: 'is free' }).waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: 'Continue' }).click();
    const seen = ['Pick your name'];
    for (let i = 0; i < 6; i += 1) {
      const heading = await page
        .locator('.st-head h1')
        .filter({ hasNotText: new RegExp(`^(${seen.join('|').replace(/\?/g, '\\?')})$`) })
        .first()
        .textContent({ timeout: 8000 })
        .catch(() => null);
      if (!heading) break;
      seen.push(heading.trim());
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
      await fits(page, `/start: ${heading.trim()}`);
      // The phone step cannot be skipped and needs a texted code; the platform suite walks past it.
      if (heading.trim() === 'Verify your phone' || heading.trim() === 'Bring friends?') break;
      if (heading.trim() === 'Pick your class') {
        await page.locator('.st-class-go').click();
        await page.locator('.st-step .ac-notice').waitFor();
        await fits(page, '/start: Pick your class (nothing picked)');
        await page.locator('.st-later').click();
        await fits(page, '/start: Pick your class (every year)');
        await page.locator('.st-year').last().click();
        await page.locator('.st-age-key').last().click();
        await fits(page, '/start: Pick your class (answered)');
      }
      await page.locator('.st-step').getByRole('button', { name: /Skip|Got it|Continue/ }).first().click();
    }
    check('first run was walked past the name', seen.length >= 3, seen.join(' > '));
    const startPictures = await brokenPictures();
    check('/start, every step: every picture loads', startPictures.length === 0, startPictures.slice(0, 6).join('\n       '));
    await page.close();
  }
} finally {
  await browser.close();
  await db.end();
}

console.log(failed === 0 ? `layout e2e: ${routes.length} pages, ${walked} screens, all fit` : `layout e2e: ${failed} checks failed over ${walked} screens (a screen that does not fit, or a picture that did not load)`);
process.exit(failed === 0 ? 0 : 1);
