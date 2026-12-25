// Quad — the arcade rules in a real browser (docs/GAMEPLAY.md, docs/TESTING.md). Two signed-in people,
// a player on a phone and an admin, against a running API and web app:
//
//   the practice round (done by doing, finished once, replayable, skippable)
//   the battery (pips empty as pixels land; the button counts down when it is empty)
//   an event announced, called off and started by the admin, arriving live on the player's screen
//   a free Frenzy pixel, a power-up from a Supply Drop, a Burst, a Shield, a Second Wind, a full hand
//   the rules sheet, the remembered sound switch, the admin's numbers and the emergency switch
//   and that at four screen sizes nothing scrolls sideways and the one button stays on screen
//
// The server rules themselves (races, replays, limits) are the API integration tests'; this holds
// the screens to them. It exits non-zero on any failure.
//
// It needs a LOCAL, non-production stack it may write to:
//   - the API with its output in a file (outside production the mail transport prints sign-in links
//     there instead of sending them), e.g.
//       PORT=3161 DATABASE_URL=... REDIS_URL=... node apps/api/dist/index.js > api.log 2>&1
//   - the web app in front of it, on the tenant's local host, e.g.
//       API_PROXY_ORIGIN=http://rutgers.localhost:3161 NEXT_PUBLIC_API_BASE=http://rutgers.localhost:3161 \
//         pnpm --filter web exec next build && ... next start -p 3162
//   - DATABASE_URL of that same database: the script opens a fresh 64x64 canvas, makes its second
//     account an admin, and puts known power-ups in the player's hand (which ones a player earns is
//     the server's dice, so a screen check cannot wait for a particular one).
//
//   E2E_URL=http://rutgers.localhost:3162 E2E_API_LOG=api.log DATABASE_URL=... node scripts/e2e-quad-gameplay.mjs
//   E2E_CHANNEL=chrome uses an installed Chrome; E2E_SHOTS=<folder> saves screenshots of every state.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { finishFirstRun } from './e2e-first-run.mjs';
import { postSignIn } from './e2e-sign-in.mjs';

const WEB = (process.env.E2E_URL ?? 'http://rutgers.localhost:3162').replace(/\/+$/, '');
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

const SIZES = { phone: { width: 390, height: 844 }, small: { width: 360, height: 640 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1280, height: 800 } };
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

/** A shared link unfurls: its HTML, as a link-preview crawler reads it, names an absolute og:image that answers a PNG. */
async function unfurls(context, url) {
  const html = await (await context.request.get(url)).text();
  const meta = (key) => new RegExp(`<meta (?:property|name)="${key}" content="([^"]+)"`).exec(html)?.[1]?.replaceAll('&amp;', '&');
  const image = meta('og:image');
  const res = image?.startsWith('http') ? await context.request.get(image) : null;
  const ok = Boolean(meta('og:title')) && meta('twitter:card') === 'summary_large_image' && res?.status() === 200 && res.headers()['content-type'] === 'image/png';
  check(`${url} unfurls into a card`, ok, `${image} ${res?.status()} ${res?.headers()['content-type']}`);
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** One state at every size. The page is left at the size it came in with. */
async function shots(page, name, sizes = Object.keys(SIZES)) {
  const was = page.viewportSize();
  for (const size of sizes) {
    await page.setViewportSize(SIZES[size]);
    await sleep(350); // the board re-fits a frame after the stage changes size
    const fits = await page.evaluate(() => {
      const el = document.scrollingElement;
      const button = document.querySelector('dialog[open] .quad-place, dialog[open] .quad-btn--primary') ?? document.querySelector('.quad-game-dock .quad-place') ?? document.querySelector('.quad-btn');
      const box = button?.getBoundingClientRect();
      return { sideways: el.scrollWidth > window.innerWidth + 1, button: !box || (box.top >= 0 && box.bottom <= window.innerHeight + 0.5 && box.right <= window.innerWidth + 0.5) };
    });
    check(`${name} @${size}: no sideways scroll`, !fits.sideways);
    check(`${name} @${size}: the action is on screen`, fits.button);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${size}.png` });
  }
  if (was) await page.setViewportSize(was);
  await sleep(350);
}

/** Sign a synthetic student in through the real link flow; the link is read from the API's own log. */
async function signIn(context, handle) {
  const from = readFileSync(API_LOG, 'utf8').length;
  await postSignIn(context, `${WEB}/api/v1/auth/verify/request`, { email: `${handle}@rutgers.edu` }, { what: 'sign-in request', expected: 202 });
  let token;
  for (let i = 0; i < 50 && !token; i += 1) {
    await sleep(100);
    token = [...readFileSync(API_LOG, 'utf8').slice(from).matchAll(/\(token ([^)\s]+)\)/g)].at(-1)?.[1];
  }
  if (!token) throw new Error('no sign-in link in the API log: is E2E_API_LOG the running API and is it outside production?');
  await postSignIn(context, `${WEB}/api/v1/auth/verify/confirm`, { token }, { what: 'sign-in confirm', expected: 200 });
  const named = await context.request.patch(`${WEB}/api/v1/account`, { data: { handle } });
  if (named.status() !== 200) throw new Error(`username: ${named.status()} ${await named.text()}`);
  // The game's page sends an account that has not finished first run back to it.
  await finishFirstRun(context, { web: WEB, apiLog: API_LOG });
  const [user] = await sql('SELECT id FROM "User" WHERE email = $1', [`${handle}@rutgers.edu`]);
  return user.id;
}

/** Click a cell of the real board. A mouse is exact at any zoom, so the view does not move. */
async function clickCell(page, x, y, size = 64) {
  const box = await page.locator('canvas.quad-canvas').boundingBox();
  await page.mouse.click(box.x + ((x + 0.5) * box.width) / size, box.y + ((y + 0.5) * box.height) / size);
}
const place = (page) => page.locator('.quad-game-dock .quad-place');
const toast = (page) => page.locator('.quad-toast');
const battery = (page) => page.locator('.quad-game-dock .quad-battery');
/** The ticket count in the player's corner (the HUD on a phone, the bar at a desk), once it has answered. */
const tix = (page) => page.locator('a.quad-tix:visible').first();
const tickets = async (page) => Number((await text(tix(page))).replace(/\D/g, ''));
const text = async (locator) => ((await locator.textContent()) ?? '').trim();
async function until(read, want, ms = 8000) {
  const end = Date.now() + ms;
  let got = await read();
  while (!want(got) && Date.now() < end) {
    await sleep(150);
    got = await read();
  }
  return got;
}
async function placeAt(page, x, y) {
  await clickCell(page, x, y);
  await page.waitForFunction(() => document.querySelector('.quad-game-dock .quad-place')?.getAttribute('data-state') === 'ready');
  await place(page).click();
  await page.waitForFunction(() => (document.querySelector('.quad-toast')?.textContent ?? '') !== '');
  return text(toast(page));
}
async function menu(page, item) {
  await page.locator('button.quad-plate').click();
  await page.locator('#quad-game-menu button', { hasText: item }).click();
}

const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
await db.connect();
try {
  // ---- A fresh canvas, a player and an admin -------------------------------------------------------
  await sql(`UPDATE "Canvas" SET status = 'archived', "archivedAt" = now(), "updatedAt" = now() WHERE "tenantId" = $1 AND status = 'active'`, [TENANT]);
  const canvasId = `cv_e2e_${run}`;
  await sql(`INSERT INTO "Canvas"(id, "tenantId", "termLabel", status, width, height, "updatedAt") VALUES ($1, $2, $3, 'active', 64, 64, now())`, [canvasId, TENANT, `E2E-${run}`]);
  // Default rules, but nothing starts an event on its own: the director starts a Frenzy or Supply Drop
  // on a quiet, watched canvas outside night hours, and Power Hour (9 PM campus time) and the term's
  // Finale come on by the clock. Any of them would race the events this suite starts, so a run at
  // 9 PM Eastern would see a banner it never asked for.
  await sql(
    `INSERT INTO quad_rules(tenant_id, overrides, updated_at)
     VALUES ($1, '{"director":{"enabled":false},"events":{"powerHour":{"enabled":false},"finale":{"enabled":false}}}', now())
     ON CONFLICT (tenant_id) DO UPDATE SET overrides = EXCLUDED.overrides, updated_by = NULL, updated_at = now()`,
    [TENANT],
  );

  const playerContext = await browser.newContext({ viewport: SIZES.phone });
  const adminContext = await browser.newContext({ viewport: SIZES.phone });
  const playerId = await signIn(playerContext, `pix${run}`);
  const adminId = await signIn(adminContext, `adm${run}`);
  await sql(`UPDATE "Membership" SET role = 'admin' WHERE "tenantId" = $1 AND "userId" = $2`, [TENANT, adminId]);
  // A known hand and battery: `charges` banked, the rest each on its own ten-minute way back (the cap is 3).
  const hand = (powerups, charges) =>
    sql(
      `UPDATE quad_player_state SET powerups = $1, spent_at = clock_timestamp(),
         refills = (SELECT COALESCE(jsonb_agg(jsonb_build_array(ms, ms + 600000)), '[]'::jsonb)
                    FROM (SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS ms FROM generate_series(1, 3 - $2::int)) AS spent)
       WHERE canvas_id = $3 AND user_id = $4`,
      [powerups, charges, canvasId, playerId],
    );

  const page = await playerContext.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(`${WEB}/canvas`, { waitUntil: 'networkidle' });

  // ---- The practice round: offered once to a new player, finished by doing --------------------------
  const tutorial = page.locator('dialog.quad-tutorial[open]');
  await tutorial.waitFor({ timeout: 10000 });
  await tix(page).waitFor();
  const ticketsAtFirst = await tickets(page);
  check('a new player is offered the practice round', true);
  const next = tutorial.locator('.quad-tutorial__next');
  const practice = tutorial.locator('.quad-place');
  const square = (x, y) => tutorial.getByRole('button', { name: `Square ${x}, ${y}`, exact: true });
  check('Next waits until the step is done', (await next.count()) === 0);
  await shots(page, 'tutorial-1-place');
  await tutorial.locator('.quad-swatch').first().click();
  await square(3, 3).click();
  await practice.click();
  check('step 1: placing a practice pixel completes it', await next.isEnabled());
  await next.click();
  check('step 2: the battery shows a spent charge', ((await tutorial.locator('.quad-battery').getAttribute('aria-label')) ?? '').startsWith('2 of 3'));
  await square(4, 3).click();
  await practice.click();
  await shots(page, 'tutorial-2-battery', ['phone', 'small']);
  await next.click();
  const burst = tutorial.locator('.quad-slot', { hasText: 'Burst' });
  await burst.waitFor();
  await burst.click();
  await square(6, 6).click();
  check('step 3: an armed Burst previews its block', (await tutorial.locator('.quad-practice__cell[data-preview]').count()) === 9);
  await shots(page, 'tutorial-3-powerup', ['phone', 'small']);
  await practice.click();
  check('step 3: the Burst lands', (await text(tutorial.locator('.quad-practice__said'))).startsWith('Burst: 9'));
  await next.click();
  check('step 4: a Frenzy is announced on the banner', (await text(tutorial.locator('.quad-event'))).includes('Frenzy'));
  await square(1, 1).click();
  await shots(page, 'tutorial-4-event', ['phone', 'small']);
  const label = await until(() => text(practice), (t) => t === 'Place free pixel', 12000);
  check('step 4: while it runs the pixel is free', label === 'Place free pixel', label);
  await practice.click();
  await next.click(); // Finish
  const ending = await until(() => text(tutorial.locator('.quad-tutorial__end p')), (t) => t !== '');
  check('finishing pays the tutorial reward once', /^\+\d+ tickets/.test(ending), ending);
  await shots(page, 'tutorial-5-finished', ['phone', 'small']);
  await tutorial.locator('.quad-tutorial__end .quad-place').click();
  const ticketsAfterPractice = await until(() => tickets(page), (n) => n > ticketsAtFirst);
  check('the count in the corner shows the reward without a reload', ticketsAfterPractice > ticketsAtFirst, `${ticketsAtFirst} then ${ticketsAfterPractice}`);
  const status = await (await playerContext.request.get(`${WEB}/api/v1/tutorials/quad`)).json();
  check('the platform has the tutorial as completed', status.completed === true);
  const [{ n: practiceEvents }] = await sql('SELECT count(*)::int AS n FROM pixel_events WHERE canvas_id = $1', [canvasId]);
  check('the practice round wrote nothing to the real canvas', practiceEvents === 0, `${practiceEvents} events`);
  await page.reload({ waitUntil: 'networkidle' });
  await battery(page).waitFor();
  check('it is not offered again', (await page.locator('dialog.quad-tutorial[open]').count()) === 0);

  // ---- The battery ----------------------------------------------------------------------------------
  check('a new player starts with a full battery', (await battery(page).getAttribute('aria-label')) === '3 of 3 charges, full');
  check('no power-up slots with an empty hand', (await page.locator('.quad-game-dock .quad-slot').count()) === 0);
  check('no banner with no event', (await text(page.locator('.quad-game-board > .quad-event'))) === '');
  await shots(page, 'game-battery-full');
  await page.locator('.quad-game-dock .quad-swatch').first().click();
  const ticketsBeforePixel = await tickets(page);
  check('a pixel lands', (await placeAt(page, 10, 10)) === 'Pixel placed.');
  const ticketsAfterPixel = await until(() => tickets(page), (n) => n > ticketsBeforePixel);
  check('and the tickets it pays show in the corner at once', ticketsAfterPixel > ticketsBeforePixel, `${ticketsBeforePixel} then ${ticketsAfterPixel}`);
  // Quad's own first unlock is flashed on the board it was earned on, and told once: its notice is read.
  const yay = page.locator('.yay', { hasText: 'First pixel' });
  await yay.waitFor({ timeout: 8000 }).catch(() => {});
  check('a first pixel flashes its achievement over the board', (await yay.count()) === 1 && /achievement unlocked/i.test(await yay.innerText()));
  const type = (await yay.count()) === 1 ? await yay.locator('.yay-name').evaluate((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), face: getComputedStyle(el).fontFamily })) : null;
  check('with its name set large, in the pixel type', type !== null && type.size >= 18 && /press/i.test(type.face), JSON.stringify(type));
  await sleep(600);
  await shots(page, 'game-achievement-flash', ['phone']);
  await yay.waitFor({ state: 'detached', timeout: 6000 }).catch(() => {});
  check('and leaves by itself', (await yay.count()) === 0);
  const told = await until(() => sql("SELECT read_at FROM notifications WHERE user_id = $1 AND type = 'achievement' AND data->>'name' = 'First pixel'", [playerId]), (rows) => rows[0]?.read_at != null);
  check('its notice is read, so Afterclass does not flash it again', told.length === 1 && told[0].read_at != null);
  check('and spends one charge', ((await battery(page).getAttribute('aria-label')) ?? '').startsWith('2 of 3 charges, next in'));
  await shots(page, 'game-battery-charging', ['phone', 'desktop']);
  await placeAt(page, 11, 10);
  await placeAt(page, 12, 10);
  await clickCell(page, 13, 10);
  const empty = await until(() => text(place(page)), (t) => t.startsWith('Next pixel in'));
  check('an empty battery counts down on the button', /^Next pixel in \d+:\d\d$/.test(empty) && (await place(page).isDisabled()), empty);
  await shots(page, 'game-battery-empty', ['phone', 'small']);

  // ---- The admin: an event announced, called off, and started ------------------------------------------
  const admin = await adminContext.newPage();
  admin.on('pageerror', (err) => errors.push(String(err)));
  await admin.goto(`${WEB}/moderation/quad`, { waitUntil: 'networkidle' });
  await admin.getByRole('heading', { name: 'Game controls' }).waitFor();
  const said = admin.locator('.quad-admin__said');
  const adminDid = async (act, want) => {
    await act();
    const got = await until(() => text(said), (t) => t === want);
    check(`admin: ${want}`, got === want, got);
  };
  await shots(admin, 'admin-controls');
  const guest = await (await playerContext.request.get(`${WEB}/api/v1/admin/quad`)).status();
  check('a player is refused the admin controls', guest === 403, String(guest));

  await admin.locator('select').selectOption('frenzy');
  await adminDid(() => admin.getByRole('button', { name: 'Start now' }).click(), 'Event started.');
  const announced = await until(() => text(page.locator('.quad-game-board > .quad-event')), (t) => t.includes('Frenzy'));
  check('the player sees it announced, live', announced.includes('Frenzy') && announced.includes('starts soon'), announced);
  await shots(page, 'game-event-announced', ['phone', 'small']);
  await adminDid(() => admin.getByRole('button', { name: 'Call off' }).first().click(), 'Event called off.');
  check('a called-off event leaves the banner', (await until(() => text(page.locator('.quad-game-board > .quad-event')), (t) => t === '')) === '');

  const lead = admin.locator('fieldset', { hasText: 'Frenzy' }).getByLabel('Announced ahead (s)');
  await lead.fill('9999');
  await adminDid(() => admin.getByRole('button', { name: 'Save numbers' }).click(), 'events.frenzy.announceSec must be a whole number from 0 to 600.');
  await lead.fill('0');
  await adminDid(() => admin.getByRole('button', { name: 'Save numbers' }).click(), 'Saved.');
  await adminDid(() => admin.getByRole('button', { name: 'Start now' }).click(), 'Event started.');
  const running = await until(() => text(page.locator('.quad-game-board > .quad-event')), (t) => t.includes('free pixel'));
  check('a running Frenzy says what it gives and how long is left', /Frenzy.*a free pixel every 30s.*\d:\d\d/.test(running), running);
  await clickCell(page, 13, 10);
  const free = await until(() => text(place(page)), (t) => t === 'Place free pixel');
  check('with no charges the Frenzy pixel is offered', free === 'Place free pixel', free);
  await shots(page, 'game-event-running');
  await place(page).click();
  check('it lands free', (await until(() => text(toast(page)), (t) => t !== '')) === 'Free pixel placed.');
  check('and leaves the battery alone', ((await battery(page).getAttribute('aria-label')) ?? '').startsWith('0 of 3'));
  await adminDid(() => admin.getByRole('button', { name: 'Call off' }).first().click(), 'Event called off.');

  // ---- A power-up from a Supply Drop -------------------------------------------------------------------
  await hand([], 3);
  await page.reload({ waitUntil: 'networkidle' });
  await battery(page).waitFor();
  await admin.locator('select').selectOption('supply_drop');
  await adminDid(() => admin.getByRole('button', { name: 'Start now' }).click(), 'Event started.');
  await until(() => text(page.locator('.quad-game-board > .quad-event')), (t) => t.includes('Supply Drop'));
  await page.locator('.quad-game-dock .quad-swatch').nth(2).click();
  const earned = await placeAt(page, 20, 20);
  check('a pixel placed in a Supply Drop earns a power-up', /^Pixel placed\. You earned (Second Wind|Burst|Shield)\.$/.test(earned), earned);
  check('and it shows in a slot', (await page.locator('.quad-game-dock .quad-slot').count()) === 1);
  await shots(page, 'game-powerup-earned', ['phone']);
  await adminDid(() => admin.getByRole('button', { name: 'Call off' }).first().click(), 'Event called off.');

  // ---- Burst, Shield, Second Wind: arm, then act -------------------------------------------------------
  await hand(['burst', 'shield'], 3);
  await page.reload({ waitUntil: 'networkidle' });
  await battery(page).waitFor();
  await page.locator('.quad-game-dock .quad-swatch').nth(4).click();
  const slot = (name) => page.locator('.quad-game-dock .quad-slot', { hasText: name });
  await slot('Burst').click();
  check('arming a slot presses it in', (await slot('Burst').getAttribute('aria-pressed')) === 'true');
  await clickCell(page, 30, 30);
  check('the button becomes the Burst', (await text(place(page))) === 'Burst here');
  check('the board previews its block', (await page.locator('.quad-armed').count()) === 1);
  await shots(page, 'game-burst-armed');
  await place(page).click();
  check('the Burst lands as nine pixels', (await until(() => text(toast(page)), (t) => t !== '')) === 'Burst landed: 9 pixels.');
  const corner = await (await playerContext.request.get(`${WEB}/api/v1/canvas/current/pixels/29/29`)).json();
  const centre = await (await playerContext.request.get(`${WEB}/api/v1/canvas/current/pixels/30/30`)).json();
  check('all of them are on the canvas', Number.isInteger(corner.color) && corner.color === centre.color, JSON.stringify(corner));
  check('and the Burst is spent', (await page.locator('.quad-game-dock .quad-slot').count()) === 1);

  await slot('Shield').click();
  await clickCell(page, 45, 45);
  check('the button becomes the Shield', (await text(place(page))) === 'Raise shield');
  await place(page).click();
  check('the Shield goes up', /^Shield up for \d+:\d\d\.$/.test(await until(() => text(toast(page)), (t) => t !== '')));
  check('and is outlined on the board', (await page.locator('.quad-shield').count()) === 1);
  await clickCell(page, 44, 44);
  const shielded = await until(() => text(place(page)), (t) => t.startsWith('Shielded'));
  check('a tap inside says how long it lasts and holds the button', /^Shielded \d+:\d\d$/.test(shielded) && (await place(page).isDisabled()), shielded);
  await shots(page, 'game-shield');
  await page.getByRole('button', { name: 'Cancel selection' }).click();

  // What is in hand never covers the battery: one or two of the longest name, beside a full battery and
  // beside one that is counting down (the widest it gets).
  for (const [held, charges] of [[2, 3], [2, 1], [1, 1]]) {
    await hand(Array(held).fill('second_wind'), charges);
    await page.reload({ waitUntil: 'networkidle' });
    await battery(page).waitFor();
    for (const [name, size] of Object.entries({ ...SIZES, narrow: { width: 320, height: 640 }, sideways: { width: 844, height: 390 } })) {
      await page.setViewportSize(size);
      await sleep(350);
      const tray = await page.locator('.quad-game-dock').evaluate((el) => {
        const box = (part) => part.getBoundingClientRect();
        const edge = box(el).left + el.clientLeft + el.clientWidth;
        const keys = [...el.querySelectorAll('.quad-slot')].map(box);
        const shown = [...el.querySelectorAll('.quad-battery *')].map(box);
        const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        return { keys: keys.length, covered: shown.filter((part) => keys.some((key) => over(part, key))).length, cut: [...keys, ...shown].filter((part) => part.right > edge).length };
      });
      check(`${held} in hand, ${charges} of 3 charges @${name}: the battery and every power-up are in sight`, tray.keys === held && tray.covered === 0 && tray.cut === 0, JSON.stringify(tray));
    }
    await shots(page, `game-hand-${held}-charges-${charges}`);
    await page.setViewportSize(SIZES.phone);
  }

  await hand(['second_wind'], 1);
  await page.reload({ waitUntil: 'networkidle' });
  await battery(page).waitFor();
  await slot('Second Wind').click();
  check('a Second Wind needs no cell', (await text(place(page))) === 'Use Second Wind');
  await place(page).click();
  check('it gives a charge back', (await until(() => text(toast(page)), (t) => t !== '')) === 'Second Wind: one charge back.');
  check('to the battery', ((await battery(page).getAttribute('aria-label')) ?? '').startsWith('2 of 3'));

  // ---- The rules sheet, the sound switch, the replay ---------------------------------------------------
  await menu(page, 'How it works');
  const sheet = page.locator('dialog.quad-sheet[open]');
  await sheet.waitFor();
  const rules = await text(sheet);
  check('the rules sheet states the rules in force', rules.includes('You bank up to 3 charges') && rules.includes('Tickets never buy'), rules.slice(0, 80));
  await shots(page, 'game-how-it-works', ['phone', 'small', 'desktop']);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.locator('button.quad-plate').click();
  await page.locator('#quad-game-menu button', { hasText: 'Sound: on' }).click();
  check('the sound switch turns off', (await page.locator('#quad-game-menu button', { hasText: 'Sound: off' }).count()) === 1);
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'networkidle' });
  await battery(page).waitFor();
  await page.locator('button.quad-plate').click();
  check('and stays off after a reload', (await page.locator('#quad-game-menu button', { hasText: 'Sound: off' }).count()) === 1);
  await page.locator('#quad-game-menu button', { hasText: 'Practice round' }).click();
  await page.locator('dialog.quad-tutorial[open]').waitFor();
  check('the practice round replays from the menu', true);
  await page.locator('.quad-tutorial__skip').click();
  check('and can be skipped', (await page.locator('dialog.quad-tutorial[open]').count()) === 0);

  // ---- The emergency switch ----------------------------------------------------------------------------
  await hand(['burst'], 3);
  await page.reload({ waitUntil: 'networkidle' });
  await battery(page).waitFor();
  await adminDid(() => admin.getByRole('button', { name: 'Emergency: switch off' }).click(), 'Arcade rules are off. Plain cooldown for everyone.');
  const plain = await until(() => battery(page).getAttribute('aria-label'), (t) => (t ?? '').includes('of 1 charges'), 10000);
  check('the emergency switch reaches the player without a reload: one charge', (plain ?? '').includes('of 1 charges'), plain ?? '');
  check('and the power-ups are put away', (await page.locator('.quad-game-dock .quad-slot').count()) === 0);
  await shots(page, 'game-emergency', ['phone']);
  await admin.evaluate(() => window.scrollTo(0, 0)); // the switch sits at the top; the click left the page scrolled
  await shots(admin, 'admin-emergency', ['phone']);
  await adminDid(() => admin.getByRole('button', { name: 'Switch back on' }).click(), 'Arcade rules are back on.');
  const back = await until(() => battery(page).getAttribute('aria-label'), (t) => (t ?? '').includes('of 3 charges'), 10000);
  check('switching back on restores the battery and the hand', (back ?? '').includes('of 3 charges') && (await page.locator('.quad-game-dock .quad-slot').count()) === 1, back ?? '');

  const audit = await sql('SELECT action_type AS action, count(*)::int AS n FROM moderation_actions WHERE actor_user_id = $1 GROUP BY 1', [adminId]);
  const audited = Object.fromEntries(audit.map((row) => [row.action, row.n]));
  check('every admin change was audited', audited.quad_event === 3 && audited.quad_event_cancel === 3 && audited.quad_rules === 1 && audited.quad_emergency === 2, JSON.stringify(audited));
  // A shared link to the game unfurls into Quad's card, with the canvas this run painted.
  await unfurls(playerContext, `${WEB}/canvas`);

  // ---- The archive ---------------------------------------------------------------------------------
  // A finished term whose name has a space in it (as "Fall 2026" does) and one pixel on it. Its card
  // paints the term's picture, and its picture and its replay open from the card: the address carries
  // the name encoded, and the page has to read it back as the name.
  const pastTerm = `Fall ${run}`;
  const pastId = `cv_e2e_past_${run}`;
  await sql(`INSERT INTO "Canvas"(id, "tenantId", "termLabel", status, width, height, "archivedAt", "updatedAt") VALUES ($1, $2, $3, 'archived', 16, 12, now(), now())`, [pastId, TENANT, pastTerm]);
  await sql(
    `INSERT INTO pixel_events(id, tenant_id, canvas_id, user_id, type, seq, x, y, prev_color, new_color, idempotency_key) VALUES ($1, $2, $3, $4, 'PixelPlaced', 1, 3, 2, NULL, 2, $1)`,
    [`pe_e2e_past_${run}`, TENANT, pastId, playerId],
  );
  await sql(
    `INSERT INTO pixels(tenant_id, canvas_id, x, y, color, owner_user_id, last_event_id, seq, placed_at) VALUES ($1, $2, 3, 2, 2, $3, $4, 1, now())`,
    [TENANT, pastId, playerId, `pe_e2e_past_${run}`],
  );
  await page.goto(`${WEB}/archives`, { waitUntil: 'networkidle' });
  const card = page.locator('ul[aria-label="Past terms"] > li', { hasText: pastTerm });
  await card.waitFor();
  const painted = await until(() => card.locator('.quad-thumb').getAttribute('data-painted'), (v) => v === 'yes', 10000);
  check('a past term’s card paints its finished picture', painted === 'yes', painted ?? '');
  check('the archive has the way back and the player’s corner', (await page.locator('a.quad-back').isVisible()) && (await page.locator('a.quad-me').isVisible()));
  await shots(page, 'archives', ['phone']);
  await card.getByRole('link', { name: `${pastTerm} final image` }).click();
  await page.waitForURL((url) => url.pathname === `/archives/${encodeURIComponent(pastTerm)}`);
  await page.locator('canvas.quad-canvas').waitFor();
  check('a term with a space in its name opens its picture', (await text(page.locator('h1'))).includes(pastTerm) && (await page.getByText('No archive for that term.').count()) === 0, await text(page.locator('h1')));
  await shots(page, 'archive-term', ['phone']);
  await page.goto(`${WEB}/archives/${encodeURIComponent(pastTerm)}/replay`, { waitUntil: 'networkidle' });
  check('and its replay', (await page.getByText('No archive for that term.').count()) === 0 && (await page.getByRole('button', { name: /play/i }).count()) > 0);
  await shots(page, 'archive-replay', ['phone']);
  check('no script error on either page', errors.length === 0, errors.join(' | '));
} catch (err) {
  failed += 1;
  console.log(`FAIL stopped early: ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await db.end();
  await browser.close();
}
console.log(failed === 0 ? '\nquad gameplay e2e: all checks passed' : `\nquad gameplay e2e: ${failed} check(s) FAILED`);
process.exit(failed === 0 ? 0 : 1);
