// Afterclass — signs the look check's made-up players in and photographs the iPhone app as them
// (scripts/ios/pictures.sh starts everything this needs). A screen drawn in Swift is named "swift-…",
// one that is still the site's page "web-…", from the app's own list (apps/ios/Afterclass/Screens.swift),
// so neither is ever taken for the other.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { seed } from '../look/seed.mjs';

const { PHONES, OUT, E2E_URL: WEB, E2E_API_LOG, DATABASE_URL, EDGE_LOG } = process.env;
const [PHONE, SMALL, LARGE] = PHONES.split(' ');
const BUNDLE = 'lol.afterclass.app';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { stdio: ['ignore', 'pipe', 'inherit'] }).toString();

const screens = readFileSync(new URL('../../apps/ios/Afterclass/Screens.swift', import.meta.url), 'utf8');
const drawn = [.../static let paths: \[String\] = \[([^\]]*)\]/.exec(screens)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
/** Tabs whose front has a view in Swift (`Front.face`): anything but a plain `.web`. */
const fronts = ['feed', 'arcade', 'room'].filter((tab) => !new RegExp(`case \\.${tab}: \\.web\\n`).test(screens)).map((tab) => `/${tab}`);
drawn.push(...fronts);
/** Everything drawn in Swift, and the tabs whichever way they are drawn. */
const shots = [...new Set(['/feed', '/arcade', '/room', ...drawn])];

const { Client } = createRequire(new URL('../../packages/db/package.json', import.meta.url))('pg');
const db = new Client({ connectionString: DATABASE_URL });
await db.connect();
const browser = await chromium.launch();
const { contexts, made, failed } = await seed({ browser, web: WEB, apiLog: E2E_API_LOG, db, tenant: 'ten_rutgers', viewport: { width: 390, height: 844 } });
for (const line of failed) console.log(`seed: ${line}`);

const player = contexts.active;
// Something bought and worn, so the shop, the locker and its history have a story.
const { items } = await (await player.request.get(`${WEB}/api/v1/shop`)).json();
for (const kind of ['frame', 'title', 'banner']) {
  const item = items.filter((i) => i.kind === kind && Number.isInteger(i.price) && !i.owned).sort((a, b) => a.price - b.price)[0];
  if (!item) continue;
  const bought = await player.request.post(`${WEB}/api/v1/shop/${item.id}/buy`, { data: { expectedPrice: item.price }, headers: { 'Idempotency-Key': crypto.randomUUID() } });
  const worn = item.slot && bought.ok() ? await player.request.put(`${WEB}/api/v1/locker/equipped/${item.slot}`, { data: { itemId: item.id } }) : null;
  console.log(`${kind}: ${item.name} ${bought.status()} ${worn?.status() ?? ''}`);
}
const session = (await player.cookies()).find((c) => c.name === 'ac_session').value;

const friend = made['/room/[handle]']?.[0];
/** The room as it is lived in: something open in it, a view from across the street, and a friend's on their own floor. */
const ROOMS = {
  'room-pieces': ['/room', 'pieces'], 'room-paint': ['/room', 'paint'], 'room-door': ['/room', 'door'], 'room-hold': ['/room', 'hold'], 'room-back': ['/room', 'back'],
  ...(friend ? { 'room-friend': [`/room/${friend}`] } : {}),
};

/** What the app asked the server so far, by its own name for itself. */
const asked = () => readFileSync(EDGE_LOG, 'utf8').split('\n').filter((line) => line.includes('AfterclassApp/')).length;
const bad = friend ? [] : ['no friend with a room was made'];
/** Starts the app with these words on its launch line and photographs what it shows after `wait`. */
async function shoot(phone, name, wait, ...words) {
  try { simctl('terminate', phone, BUNDLE); } catch { /* not running yet */ }
  const before = asked();
  simctl('launch', phone, BUNDLE, '-rehearse-session', session, ...words);
  await sleep(wait);
  const file = path.join(OUT, `${name}.png`);
  simctl('io', phone, 'screenshot', file);
  if (asked() === before) bad.push(`${name}: the app never reached the server, so the picture is of its "no signal"`);
  // A crash leaves the home screen: the app has to be still there.
  if (!simctl('spawn', phone, 'launchctl', 'list').includes(BUNDLE)) bad.push(`${name}: the app is gone`);
  console.log(`${words.slice(1).join(' ')} -> ${path.basename(file)} (${statSync(file).size} bytes)`);
}
for (const [i, screen] of shots.entries()) {
  // The first launch on a fresh phone is slow; a page on the site also has to load.
  await shoot(PHONE, `${drawn.includes(screen) ? 'swift' : 'web'}-${screen.slice(1).replaceAll('/', '-')}`, i === 0 ? 25000 : 9000, '-rehearse-open', screen);
}
/** One of the rooms above, on a phone of that size. */
async function room(name, phone, wait, size = '') {
  const [screen, open] = ROOMS[name] ?? [];
  if (screen) await shoot(phone, `swift-${name}${size}`, wait, '-rehearse-open', screen, ...(open ? ['-rehearse-room', open] : []));
}
for (const name of Object.keys(ROOMS)) await room(name, PHONE, 9000);
// The world round a room, under skies of our own choosing (WorldStage in Rehearsal.swift), and the halls to
// pick from, on the smallest and the largest phone.
const WORLDS = {
  'day': { hall: 'tinsley', sky: { season: 'fall', light: 'day', weather: 'clear', sun: 0.4 } },
  'night': { hall: 'honors-college', sky: { season: 'spring', light: 'night', weather: 'clear', moon: { at: 0.6, phase: 0.35 } } },
  'snow': { hall: 'tinsley', sky: { season: 'winter', light: 'dusk', weather: 'snow', white: true, sun: 0.95 } },
  'back': { hall: 'honors-college', back: true, sky: { season: 'summer', light: 'dawn', weather: 'cloud', sun: 0.1 } },
  'halls': { sky: { season: 'fall', light: 'day' } },
};
for (const [size, phone] of Object.entries({ small: SMALL, large: LARGE })) {
  if (!phone) { bad.push(`no ${size} phone on this Mac`); continue; }
  let first = true;
  for (const [name, shot] of Object.entries(WORLDS)) {
    // A debug build takes about a sixth of a second for each square of ground.
    await shoot(phone, `swift-world-${name}-${size}`, first ? 25000 : 12000, '-rehearse-world', JSON.stringify(shot));
    first = false;
  }
  for (const name of ['room-pieces', 'room-hold', 'room-friend']) await room(name, phone, 12000, `-${size}`);
}
// A small copy of each in the log, for a reader who can open the log and not the artifact.
if (process.env.IOS_PICTURES_IN_LOG) {
  for (const file of readdirSync(OUT).filter((name) => name.endsWith('.png')).sort()) {
    const small = path.join(tmpdir(), file.replace('.png', '.jpg'));
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', '1400', path.join(OUT, file), '--out', small], { stdio: 'ignore' });
    console.log(`::group::${file}\n${readFileSync(small).toString('base64').replace(/.{1,4000}/g, `PICTURE ${file} $&\n`)}::endgroup::`);
  }
}
await browser.close();
await db.end();
if (bad.length > 0) {
  // Why, in the phone's own words.
  const words = simctl('spawn', PHONE, 'log', 'show', '--last', '5m', '--style', 'compact', '--predicate', 'process == "Afterclass" AND (messageType == error OR messageType == fault)');
  console.error(words.split('\n').slice(0, 40).map((line) => line.slice(0, 400)).join('\n'));
}
if (bad.length > 0) {
  console.error(bad.join('\n'));
  process.exit(1);
}
