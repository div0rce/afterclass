// Afterclass — signs the look check's made-up players in and photographs the iPhone app as them
// (scripts/ios/pictures.sh starts everything this needs). A screen drawn in Swift is named "swift-…",
// one that is still the site's page "web-…", from the app's own list (apps/ios/Afterclass/Screens.swift),
// so neither is ever taken for the other.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { seed } from '../look/seed.mjs';

const { PHONE, OUT, E2E_URL: WEB, E2E_API_LOG, DATABASE_URL, EDGE_LOG } = process.env;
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
const { contexts, failed } = await seed({ browser, web: WEB, apiLog: E2E_API_LOG, db, tenant: 'ten_rutgers', viewport: { width: 390, height: 844 } });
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

/** What the app asked the server so far, by its own name for itself. */
const asked = () => readFileSync(EDGE_LOG, 'utf8').split('\n').filter((line) => line.includes('AfterclassApp/')).length;
const bad = [];
for (const [i, screen] of shots.entries()) {
  try { simctl('terminate', PHONE, BUNDLE); } catch { /* not running yet */ }
  const before = asked();
  simctl('launch', PHONE, BUNDLE, '-rehearse-session', session, '-rehearse-open', screen);
  // The first launch on a fresh phone is slow; a page on the site also has to load.
  await sleep(i === 0 ? 25000 : 9000);
  const file = path.join(OUT, `${drawn.includes(screen) ? 'swift' : 'web'}-${screen.slice(1).replaceAll('/', '-')}.png`);
  simctl('io', PHONE, 'screenshot', file);
  if (asked() === before) bad.push(`${screen}: the app never reached the server, so the picture is of its "no signal"`);
  // A crash leaves the home screen: the app has to be still there.
  if (!simctl('spawn', PHONE, 'launchctl', 'list').includes(BUNDLE)) bad.push(`${screen}: the app is gone`);
  console.log(`${screen} -> ${path.basename(file)} (${statSync(file).size} bytes)`);
}
// Every kind of card the feed can show, from the cards the site's own test writes for the app's checks.
if (fronts.includes('/feed')) {
  const file = fileURLToPath(new URL('../../apps/ios/Checks/reel.json', import.meta.url));
  const sent = JSON.parse(readFileSync(file, 'utf8'));
  const seen = new Set();
  // One of each kind and drawing, and the played face of what is played in the card itself.
  const cards = [...sent.feed.cards, ...sent.mix.cards].filter(({ kind, face }) => !seen.has(`${kind} ${face.scene.art}`) && seen.add(`${kind} ${face.scene.art}`));
  const takes = [...cards.map((card) => [card, false]), ...cards.filter((card) => card.call || card.match || card.moment?.throws > 0).map((card) => [card, true])];
  for (const [card, played] of takes) {
    simctl('terminate', PHONE, BUNDLE);
    simctl('launch', PHONE, BUNDLE, '-rehearse-session', session, '-rehearse-open', '/feed', '-rehearse-cards', file, '-rehearse-card', card.id, ...(played ? ['-rehearse-play', 'YES'] : []));
    await sleep(5000);
    simctl('io', PHONE, 'screenshot', path.join(OUT, `card-${card.id.replace(/\W+/g, '-')}${played ? '-played' : ''}.png`));
    if (!simctl('spawn', PHONE, 'launchctl', 'list').includes(BUNDLE)) bad.push(`the card ${card.id}: the app is gone`);
  }
  console.log(`${takes.length} cards of the feed`);
}
// A small copy of each in the log, for a reader who can open the log and not the artifact.
if (process.env.IOS_PICTURES_IN_LOG) {
  for (const file of readdirSync(OUT).filter((name) => name.endsWith('.png')).sort()) {
    const small = path.join(tmpdir(), file.replace('.png', '.jpg'));
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', file.startsWith('card-') ? '900' : '1400', path.join(OUT, file), '--out', small], { stdio: 'ignore' });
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
