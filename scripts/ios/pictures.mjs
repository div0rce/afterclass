// Afterclass — signs the look check's made-up players in and photographs the iPhone app as them
// (scripts/ios/pictures.sh starts everything this needs). A screen drawn in Swift is named "swift-…",
// one that is still the site's page "web-…", from the app's own list (apps/ios/Afterclass/Screens.swift),
// so neither is ever taken for the other.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { withGames } from '../e2e-games-file.mjs';
import { PEOPLE, seed } from '../look/seed.mjs';
import { panelFaults } from './panel.mjs';
import { hung, onceMoreIfHung } from './hung.mjs';
import { stages } from './stages.mjs';

const { PHONES, APP, CA, OUT, E2E_URL: WEB, E2E_API_LOG, DATABASE_URL, EDGE_LOG } = process.env;
const [PHONE, SMALL, LARGE] = PHONES.split(' ');
const BUNDLE = 'lol.afterclass.app';
/** A run for a few pictures: their names with commas between, such as `swift-passing,swift-notifications`. Nothing named is all of them. */
const only = new Set((process.env.IOS_PICTURES_ONLY ?? '').split(',').map((name) => name.trim()).filter(Boolean));
const missed = new Set(only);
const wanted = (name) => {
  missed.delete(name);
  // The first launch on a fresh phone is slow, so it is always made.
  // A phone of another size is woken when a picture on it is asked for.
  return only.size === 0 || only.has(name) || name === 'first' || [...only].some((one) => name === `the ${one.split('-').pop()} phone`);
};
/** How long a screen has before its picture, in milliseconds. */
const SCREEN = 9000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** A simulator that stops answering costs one picture and not the whole run. */
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 90_000 }).toString();
/** Seconds of work the app has done so far: it runs as a process of the Mac. */
const worked = (pid) => execFileSync('ps', ['-o', 'time=', '-p', pid]).toString().trim().split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
/** A small copy of a picture in the log, for a reader who can open the log and not the artifact: as it is taken, so a run cut short still shows what it had. */
const inLog = (file, side) => {
  if (!process.env.IOS_PICTURES_IN_LOG) return;
  const name = path.basename(file);
  const small = path.join(tmpdir(), name.replace('.png', '.jpg'));
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', String(side), file, '--out', small], { stdio: 'ignore' });
  console.log(`::group::${name}\n${readFileSync(small).toString('base64').replace(/.{1,4000}/g, `PICTURE ${name} $&\n`)}::endgroup::`);
};

const screens = readFileSync(new URL('../../apps/ios/Afterclass/Screens.swift', import.meta.url), 'utf8');
const drawn = [.../static let paths: \[String\] = \[([^\]]*)\]/.exec(screens)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
/** Pages with a name at the end (`Drawn.named`): "/u/<name>". */
const named = [.../static let named: \[String\] = \[([^\]]*)\]/.exec(screens)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
/** Tabs whose front has a view in Swift (`Front.face`): anything but a plain `.web`. */
const fronts = ['feed', 'arcade', 'room'].filter((tab) => !new RegExp(`case \\.${tab}: \\.web\\n`).test(screens)).map((tab) => `/${tab}`);
drawn.push(...fronts);
// First run stands in place of the tabs, so it is in none of their lists.
drawn.push('/start');
// Quad's board stands on a game's host, so it is not among the root's paths; the root hands /canvas on to it. A pixel is placed there, so it is last.
drawn.push('/canvas');
const inSwift = (screen) => drawn.includes(screen) || named.includes(path.posix.dirname(screen));
/** Places inside a Swift screen that no address leads to (`-rehearse-part`): the character maker's sheets and each step of its photo, the shop's aisles and what its tray holds, first run's screens (those with a field also as they are with the keyboard up), Fat Sandwich's three, and Quad's board on its way, in play and cheering. */
const INSIDE = {
  '/character': ['start', 'skin', 'mouth', 'hat', 'bottom', 'tile', 'photo', 'fit', 'pick'],
  '/shop': ['room', 'frames', 'banners', 'titles', 'tray', 'sure', 'wear', 'freeze'],
  '/start': [.../enum Screen: Int, CaseIterable \{\s*case ([^\n]+)/.exec(readFileSync(new URL('../../apps/ios/Afterclass/Start.swift', import.meta.url), 'utf8'))[1].split(', ')].filter((part) => part !== 'wait').flatMap((part) => (['email', 'code', 'name'].includes(part) ? [part, `${part}.typing`] : [part])),
  // Fat Sandwich's first play, a run half way and a won one, each played by the game's own rules from one seed.
  '/sandwich': ['teach', 'run', 'over'],
  '/canvas': ['load', 'practice', 'cheer', 'pick', 'mix', 'place'],
};
/** Everything drawn in Swift, and the tabs whichever way they are drawn. */
const shots = [...new Set(['/feed', '/arcade', '/room', ...drawn])].flatMap((screen) => {
  const name = screen.slice(1).replaceAll('/', '-');
  // First run's own front is a visitor's (below): a player who has finished it gets it only a step at a time.
  return [...(screen === '/start' ? [] : [{ name, screen }]), ...(INSIDE[screen] ?? []).map((part) => ({ name: `${name}-${part}`, screen, more: ['-rehearse-part', part], ...(screen === '/shop' ? { asks: 'GET /api/v1/shop ' } : {}) }))];
});
/** A shop's deal over /you, on each of its screens (Rehearsal.swift). Nothing is used: the seed holds one ready and one running. */
for (const mode of ['ask', 'live', 'lost', 'elsewhere']) shots.push({ screen: '/you', name: `you-deal-${mode}`, more: ['-rehearse-deal', mode] });

const { Client } = createRequire(new URL('../../packages/db/package.json', import.meta.url))('pg');
const db = new Client({ connectionString: DATABASE_URL });
await db.connect();
const browser = await chromium.launch();
const { contexts, failed, made } = await seed({ browser, web: WEB, apiLog: E2E_API_LOG, db, tenant: 'ten_rutgers', viewport: { width: 390, height: 844 } });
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
const cookie = async (context) => (await context.cookies()).find((c) => c.name === 'ac_session').value;
const session = await cookie(player);
const fresh = await cookie(contexts.new);
/** Screens with more to show than the one player's: who is on it, and what they do just before the app opens. */
const states = [
  { name: 'u-self', screen: `/u/${PEOPLE.active}`, as: session },
  { name: 'u-pal', screen: `/u/${PEOPLE.pal}`, as: session },
  ...(made['/guilds/[slug]'] ?? []).map((slug) => ({ name: 'guilds-own', screen: `/guilds/${slug}`, as: session })),
  // Without a crew: the way to start one, and the switch that lets crews find you.
  { name: 'guilds-none', screen: '/guilds', as: fresh },
  // The game's own cards, one by one, then the door they lead to.
  ...[1, 2, 3].map((card) => ({ name: `daily-how-${card}`, screen: '/daily', as: fresh, more: ['-rehearse-part', `how.${card}`] })),
  // A game's door has the tab bar under it and a round in play has the whole glass (docs/FRONTEND.md §9h). No picture can be held
  // to a bar that is or is not in it, so the app says it of itself and `says` is what it has to say here (`Rehearsal.sayBar`).
  { name: 'daily-start', screen: '/daily', as: fresh, says: 'bar' },
  // The clock is running: the picture is of the prompt, not of a game that ran out while the app opened.
  { name: 'daily-play', screen: '/daily', as: fresh, first: () => contexts.new.request.post(`${WEB}/api/v1/daily/start`, { data: {} }), wait: 6000, says: 'bare in play' },
];
/** The room as it is lived in: something open in it, a view from across the street, and a friend's on their own floor. */
const friend = made['/room/[handle]']?.[0];
const ROOMS = {
  'room-pieces': ['/room', 'pieces'], 'room-paint': ['/room', 'paint'], 'room-door': ['/room', 'door'], 'room-hold': ['/room', 'hold'], 'room-back': ['/room', 'back'],
  // What opens the rest of Afterclass from it (docs/ROOM.md §13).
  ...Object.fromEntries(['here', 'laptop', 'board', 'window', 'you'].map((pose) => [`room-${pose}`, ['/room', pose]])),
  ...(friend ? { 'room-friend': [`/room/${friend}`] } : {}),
};
const all = [...shots.map((shot) => ({ ...shot, as: session })), ...states];

/** What the app asked the server so far, by its own name for itself: everything, or one thing. */
const asked = (what = '') => readFileSync(EDGE_LOG, 'utf8').split('\n').filter((line) => line.startsWith(what) && line.includes('AfterclassApp/')).length;
/** One request is one view a sponsor is told of (docs/SPONSORS.md §4), so a page up once asks once. */
const SLOT = 'POST /api/v1/slots/game ';
const bad = friend ? [] : ['no friend with a room was made'];
const stop = (phone) => { try { simctl('terminate', phone, BUNDLE); } catch { /* not running yet */ } };
// A crash leaves the home screen: the app has to be still there.
const gone = (phone) => !simctl('spawn', phone, 'launchctl', 'list').includes(BUNDLE);
/** Does one part of the run. What goes wrong in it is written down, and the rest still happens. */
async function part(name, take) {
  if (!wanted(name)) return;
  try { await take(); } catch (error) {
    // The phone's own words where it had any: the message of a command is the command, with the player's session on it.
    const why = hung(error) ? 'the simulator stopped answering' : String(error.stderr ?? '').trim() || (error.status ? `it ended with ${error.status}` : error.message);
    bad.push(`${name}: ${why.split('\n')[0].slice(0, 200)}`);
  }
}
/** Why something went wrong, in the phone's own words. */
function why() {
  try {
    const words = simctl('spawn', up, 'log', 'show', '--last', '5m', '--style', 'compact', '--predicate', 'process == "Afterclass" AND (messageType == error OR messageType == fault)');
    console.error(words.split('\n').slice(0, 40).map((line) => line.slice(0, 400)).join('\n'));
  } catch { console.error('the phone had nothing to say'); }
}
let up;
/** This phone's turn. The one before it is put away first: beside the site and its database, GitHub's Mac has little room for one phone. */
function turn(phone) {
  if (up) {
    if (bad.length > 0) why();
    simctl('shutdown', up);
  }
  up = phone;
  for (const words of [
    ['bootstatus', phone, '-b'],
    ['keychain', phone, 'add-root-cert', CA],
    ['status_bar', phone, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100', '--cellularBars', '4', '--wifiBars', '3'],
    ['install', phone, APP],
  ]) execFileSync('xcrun', ['simctl', ...words], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 600_000 });
}
turn(PHONE);
/** Waits until the app has asked the server nothing for three seconds, and never longer than fifteen: beside the site GitHub's Mac is
 * slow, and a screen that asks one thing after another was photographed while it was still loading (Dec 26: passing, the shop's aisles). */
async function quiet() {
  const end = Date.now() + 15000;
  for (let last = asked(), since = Date.now(); Date.now() < end && Date.now() - since < 3000; await sleep(500)) {
    if (asked() !== last) [last, since] = [asked(), Date.now()];
  }
}
/** Starts the app as this player with these words on its launch line and photographs what it shows after `wait`. `first`: what the player does just before.
 *  `asks`: what only this screen asks the server, so a picture of another screen fails the run. */
const shoot = (phone, name, wait, { as = session, first, asks }, ...words) => part(name, () => onceMoreIfHung(async () => {
  stop(phone);
  const before = asked();
  const wanted = asks && asked(asks);
  await first?.();
  simctl('launch', phone, BUNDLE, '-rehearse-session', as, ...words);
  await sleep(wait);
  // A slow Mac may not have drawn the app yet, or not have come to the screen's own question: it is the question that says the
  // screen is up (Dec 30: the Daily's result was a bare screen, taken before the app had asked for anything).
  const waiting = () => asked() === before || (asks && asked(asks) === wanted);
  for (const end = Date.now() + 45000; waiting() && Date.now() < end;) await sleep(500);
  // One with a moment of its own (a clock that is running, a cheer on Quad's board) is taken at that moment.
  if (wait === SCREEN && !name.includes('canvas')) await quiet();
  const file = path.join(OUT, `${name}.png`);
  simctl('io', phone, 'screenshot', file);
  if (asked() === before) bad.push(`${name}: the app never reached the server, so the picture is of its "no signal"`);
  if (asks && asked(asks) === wanted) bad.push(`${name}: never asked for ${asks}, so the picture is of another screen`);
  if (gone(phone)) bad.push(`${name}: the app is gone`);
  // First run's panel is inside the glass and nothing lies over its title (Jan 1: the scene behind it was wider than most phones and took it along).
  if (/^swift-start-(line|email|code|name|year|phone|room|done)(\.typing|-small|-large)?$/.test(name)) for (const fault of await panelFaults(browser, file)) bad.push(`${name}: ${fault}`);
  console.log(`${name} -> ${path.basename(file)} (${statSync(file).size} bytes)`);
  inLog(file, 1400);
}, () => console.log(`${name}: the simulator hung, so it is taken once more`)));
// First what no single picture shows, so a run cut short still has it. The first launch on a fresh phone is slow, and so is
// the room's art the first time, so both go ahead of the camera.
await shoot(PHONE, 'first', 25000, {}, '-rehearse-open', '/room');
// From tab to tab at the speed a player sees, filmed whole: a jump between two frames shows in no single picture.
await part('from tab to tab', async () => {
  stop(PHONE);
  const stops = ['arcade', 'feed', 'arcade', 'room', 'feed', 'room', 'arcade', 'room', 'feed'];
  const walked = path.join(simctl('get_app_container', PHONE, BUNDLE, 'data').trim(), 'Documents', 'walk.txt');
  const waited = path.join(path.dirname(walked), 'waits.txt');
  for (const file of [walked, waited]) rmSync(file, { force: true });
  const came = () => (existsSync(walked) ? readFileSync(walked, 'utf8').split('\n') : []);
  const film = path.join(OUT, 'walk.mov');
  const camera = spawn('xcrun', ['simctl', 'io', PHONE, 'recordVideo', '--codec', 'h264', '--force', film], { stdio: 'ignore' });
  const done = new Promise((resolve) => { camera.once('exit', resolve); });
  try {
    await sleep(3000);
    simctl('launch', PHONE, BUNDLE, '-rehearse-session', session, '-rehearse-open', '/feed', '-rehearse-walk', stops.join(','), '-rehearse-after', '9');
    // Nine seconds to the first stop, and five at most at each (`Ride.Stop`). An app that locks writes no more.
    for (const end = Date.now() + 60_000; Date.now() < end && came().length < stops.length; ) await sleep(500);
    await sleep(1000);
  } finally {
    camera.kill('SIGINT');
    await done;
  }
  // Every tab was reached and had something to show, each with its bar and only the room without, and the bus came for the
  // room, both ways, and left again: a locked app stops writing (Dec 25: the second visit to the room). What is in brackets
  // was measured, how long the bus waited and the app stood still, and is there to be read.
  const meant = stops.map((tab, i) => `${tab} ${tab === 'room' ? 'bare' : 'bar'}${tab === 'room' || stops[i - 1] === 'room' ? ' by bus' : ''}`).join(', ');
  console.log(`walk: ${came().join(', ')}`);
  // To be read when a tab came up late or never: what each request on the way waited for.
  if (existsSync(waited)) console.log(`::group::what the requests waited for\n${readFileSync(waited, 'utf8')}\n::endgroup::`);
  const plain = came().map((line) => line.replace(/ \(.*\)$/, '')).join(', ');
  if (plain !== meant) bad.push(`from tab to tab: meant ${meant}; came to ${plain || 'nothing'}`);
  if (process.env.IOS_PICTURES_IN_LOG) {
    const small = path.join(tmpdir(), 'walk.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', film, '-vf', 'fps=30,scale=390:-2', '-an', '-crf', '30', small]);
    console.log(`::group::walk.mov\n${readFileSync(small).toString('base64').replace(/.{1,4000}/g, 'PICTURE walk.mov $&\n')}::endgroup::`);
  }
});
// The bus ride to the room, ten times slower than it is, so each part of it can be looked at (docs/IOS.md §1d).
await part('the ride to the room', async () => {
  stop(PHONE);
  simctl('launch', PHONE, BUNDLE, '-rehearse-session', session, '-rehearse-open', '/feed', '-rehearse-then', '/room', '-rehearse-after', '9', '-rehearse-pace', '10');
  // `launch` returns after the app has been up for a while, so the film starts at once to catch the bus coming in.
  const started = Date.now();
  const rides = [];
  for (let i = 0; Date.now() - started < 22000; i++) {
    const file = path.join(OUT, `ride-${String(i).padStart(2, '0')}.png`);
    simctl('io', PHONE, 'screenshot', file);
    rides.push(file);
  }
  for (const file of rides) inLog(file, 900);
  if (gone(PHONE)) bad.push('the ride to the room: the app is gone');
});
/** Another picture of this screen that is the same to the last byte: the clock and the battery stand still for the camera. */
const taken = [];
const bytes = (name) => { try { return readFileSync(path.join(OUT, `${name}.png`)); } catch { return Buffer.from(name); } };
const twin = (screen, file) => taken.find((one) => one.screen === screen && bytes(one.file).equals(bytes(file)))?.file;
/** The account is asked for before any screen's own things, so the Daily waits for the Daily's own question. */
const OWN = { '/daily': 'GET /api/v1/daily ' };
/** Where the app says, twice a second, whether its tab bar is on the glass and whether it takes a round to be on: "bar", "bare",
 *  "bare in play" (`Rehearsal.sayBar`). The app that was up is stopped before the note is put away, or it would write it again. */
const barNote = () => path.join(simctl('get_app_container', PHONE, BUNDLE, 'data').trim(), 'Documents', 'bar.txt');
const forgetBar = () => rmSync(barNote(), { force: true });
/** Holds the app to those words. A page says a round is on a moment after it is drawn and that it is over a moment after the
 *  server does, so the app has `wait` to come to them. `when` is the moment, for a picture that is held to more than one. */
const says = (name, words, { when = '', wait = 10000 } = {}) => part(name, async () => {
  const note = barNote();
  const said = () => (existsSync(note) ? readFileSync(note, 'utf8').trim() : 'nothing');
  for (const end = Date.now() + wait; said() !== words && Date.now() < end;) await sleep(500);
  console.log(`${name}:${when && ` ${when},`} the app says "${said()}" of its tab bar`);
  if (said() !== words) bad.push(`${name}:${when && ` ${when},`} the app says "${said()}" of its tab bar, and there it is "${words}"`);
});
for (const { name, screen, as, more = [], first, says: words, asks = OWN[screen], wait = SCREEN } of all) {
  const file = `${inSwift(screen) ? 'swift' : 'web'}-${name}`;
  if (!wanted(file)) continue;
  const views = asked(SLOT);
  await shoot(PHONE, file, wait, { as, first: words ? async () => { forgetBar(); await first?.(); } : first, asks }, '-rehearse-open', screen, ...more);
  if (words) await says(file, words);
  // The same picture as another place in the shop was taken before the app got there: once more, with time for a slow Mac.
  if (screen === '/shop' && twin(screen, file)) {
    await shoot(PHONE, file, wait * 3, { as, first, asks }, '-rehearse-open', screen, ...more);
    const same = twin(screen, file);
    if (same) bad.push(`${file}: the same picture as ${same}, so the app never got there`);
  }
  taken.push({ screen, file });
  if (screen === '/arcade' && asked(SLOT) - views !== 1) bad.push(`/arcade: came up once and asked for the slot ${asked(SLOT) - views} times`);
  // The whole way there and back: the app's own key, the session, the server's rules, the board.
  if (name === 'canvas-place' && (await db.query("SELECT 1 FROM pixels WHERE canvas_id = 'look_now' AND x = 12 AND y = 8")).rowCount !== 1) bad.push('the pixel the app placed never reached the board');
}
// A round that a page of the site holds says so through the bridge, and the shell takes the page's word (docs/FRONTEND.md §9h):
// Order Up in a party room. The player in the app opened the room and is one cook; the other cook's phone is a page here, kept
// open so the game has its two. The bar is up in the room, off once the game is on, and back when the host stops it, all on
// the one page, so it is the page's word that moved it and not a new screen.
await part('web-party-play', async () => {
  const host = contexts.new, guest = contexts.staff;
  const opened = await host.request.post(`${WEB}/api/v1/party/rooms`, { data: {} });
  if (!opened.ok()) throw new Error(`no party room could be opened (${opened.status()})`);
  const { code } = await opened.json();
  const table = `${WEB}/api/v1/party/rooms/${code}`;
  const own = `GET /api/v1/party/rooms/${code} `;
  const sat = await guest.request.post(`${table}/join`, { data: {} });
  if (!sat.ok()) throw new Error(`the second cook could not sit down (${sat.status()})`);
  const seat = await guest.newPage();
  try {
    await seat.goto(`${WEB}/party/${code}`);
    stop(PHONE);
    forgetBar();
    const before = asked(own);
    simctl('launch', PHONE, BUNDLE, '-rehearse-session', fresh, '-rehearse-open', `/party/${code}`);
    for (const end = Date.now() + 60000; asked(own) === before && Date.now() < end;) await sleep(500);
    if (asked(own) === before) throw new Error('the app never asked for the room, so there was nothing to photograph');
    await says('web-party-play', 'bar', { when: 'in the room before a game', wait: 20000 });
    const started = await host.request.post(`${table}/start`, { data: { game: 'kitchen' } });
    if (!started.ok()) throw new Error(`Order Up did not start (${started.status()})`);
    await says('web-party-play', 'bare in play', { when: 'with Order Up on', wait: 20000 });
    // The kitchen is drawn, and the count before the first order is over.
    await sleep(6000);
    const file = path.join(OUT, 'web-party-play.png');
    simctl('io', PHONE, 'screenshot', file);
    console.log(`web-party-play -> ${path.basename(file)} (${statSync(file).size} bytes)`);
    inLog(file, 1400);
    if (gone(PHONE)) bad.push('web-party-play: the app is gone');
    const stopped = await host.request.post(`${table}/stop`, { data: {} });
    if (!stopped.ok()) throw new Error(`Order Up did not stop (${stopped.status()})`);
    // The page lets go by itself when the game is over, so nobody is left on a screen with no bar.
    await says('web-party-play', 'bar', { when: 'once the game is stopped', wait: 20000 });
  } finally {
    // The room is closed behind the picture: the two leave, the guest first.
    await seat.close().catch(() => {});
    await guest.request.post(`${table}/leave`, { data: {} }).catch(() => {});
    await host.request.post(`${table}/leave`, { data: {} }).catch(() => {});
  }
});
/** One of the rooms above, on a phone of that size. */
async function room(name, phone, wait, size = '') {
  const [screen, open] = ROOMS[name] ?? [];
  if (screen) await shoot(phone, `swift-${name}${size}`, wait, {}, '-rehearse-open', screen, ...(open ? ['-rehearse-room', open] : []));
}
for (const name of Object.keys(ROOMS)) await room(name, PHONE, SCREEN);
// The same room as the widgets hang it (docs/IOS.md §6): drawn by the app, read back off the shelf the two of them share. A widget
// cannot be put on a simulator's Home Screen from here, so the app says what is on that shelf and the picture is held to it.
await part('swift-widget-room', async () => {
  stop(PHONE);
  const note = path.join(simctl('get_app_container', PHONE, BUNDLE, 'data').trim(), 'Documents', 'glance.txt');
  const said = () => (existsSync(note) ? readFileSync(note, 'utf8') : 'nothing');
  const words = 'ac_session, drew 4 pictures';
  rmSync(note, { force: true });
  simctl('launch', PHONE, BUNDLE, '-rehearse-session', session, '-rehearse-glance', 'YES');
  for (const end = Date.now() + 60000; said() === 'nothing' && Date.now() < end;) await sleep(500);
  if (said() !== words) bad.push(`swift-widget-room: the app says "${said()}" of what it shares with its widgets, and it should be "${words}"`);
  await sleep(1500);
  const file = path.join(OUT, 'swift-widget-room.png');
  simctl('io', PHONE, 'screenshot', file);
  inLog(file, 1400);
  if (gone(PHONE)) bad.push('swift-widget-room: the app is gone');
});
// One of the seed's shops moves to the arcade's slot, so its ticket has a deal to take. After the pictures above, which show our own line there.
const { rowCount: moved } = await db.query("UPDATE sponsor_placements SET slot = 'game', event_slug = NULL WHERE sponsor_id IN (SELECT id FROM sponsors WHERE name = 'Look Burgers')");
if (!moved) bad.push('arcade-offer: the seed made no deal to show');
// The arcade is longer than the glass. A visitor meets first run, whatever they asked for.
for (const [name, ...args] of [
  ['swift-arcade-shelf', session, '-rehearse-at', 'shelf'],
  ['swift-arcade-foot', session, '-rehearse-at', 'foot'],
  ['swift-start', 'none'],
  ['swift-arcade-offer', session, '-rehearse-at', 'slot'],
  ['swift-arcade-deal', session, '-rehearse-at', 'slot', '-rehearse-part', 'deal'],
  ['swift-arcade-adults', session, '-rehearse-at', 'shelf'],
]) {
  const take = async () => {
    stop(PHONE);
    // The app says when it is at the part of the page that was asked for: before that the picture is of the top.
    const to = args[args.indexOf('-rehearse-at') + 1 || args.length];
    const there = path.join(simctl('get_app_container', PHONE, BUNDLE, 'data').trim(), 'Documents', 'at.txt');
    const came = () => existsSync(there) && readFileSync(there, 'utf8') === to;
    rmSync(there, { force: true });
    simctl('launch', PHONE, BUNDLE, '-rehearse-open', '/arcade', '-rehearse-session', ...args);
    await sleep(9000);
    for (const end = Date.now() + 45000; to && !came() && Date.now() < end;) await sleep(500);
    if (to && !came()) bad.push(`${name}: the page never got to its ${to}, so the picture is of its top`);
    // What was scrolled to is drawn, and a deal asked for on the ticket is answered.
    if (to) await sleep(3000);
    const file = path.join(OUT, `${name}.png`);
    simctl('io', PHONE, 'screenshot', file);
    inLog(file, 1400);
    if (gone(PHONE)) bad.push(`${name}: the app is gone`);
  };
  const picture = async () => {
    await part(name, take);
  };
  if (name !== 'swift-arcade-adults') await picture();
  else {
    // The shelf of a player who said 18 or over, with Deadline switched on for the app (ADR-0062).
    const says = (at) => db.query(`UPDATE "User" SET "adultAttestedAt" = ${at} WHERE id = $1`, [`look_${PEOPLE.active}`]);
    await says('now()');
    // With the others off it is the first on the shelf, so it is in the picture.
    const onlyDaily = Object.fromEntries(Object.keys(JSON.parse(readFileSync(process.env.AFTERCLASS_GAMES_FILE, 'utf8'))).map((id) => [id, { enabled: id === 'daily' }]));
    if (!(await withGames({ ...onlyDaily, deadline: { enabled: true, app: true } }, picture))) bad.push(`${name}: the site reads no copy of the games file`);
    await says('NULL');
  }
}
// Somebody stands on the arcade's stage always, and says the server's note from it (ADR-0066, docs/IOS.md §1j). The note is the
// camera's own here, in the shape the server answers in (`-rehearse-note`), so every kind is seen whatever the player's story is
// by now. No picture can be held to who is in it, so the app says who stands on its stage, what they say and what stands off it
// (`Rehearsal.stood`), and each picture is held to those words. Another game on the stage, or none, is the games file's for the
// one picture. The pictures are listed in stages.mjs, where the site's test reads them too.
/** The arcade's stage with this note on it, on that phone, once the app says of itself what `words` say. */
async function stage(phone, name, card, words, games) {
  const take = () => part(name, () => onceMoreIfHung(async () => {
    stop(phone);
    const note = path.join(simctl('get_app_container', phone, BUNDLE, 'data').trim(), 'Documents', 'stand.txt');
    const said = () => (existsSync(note) ? readFileSync(note, 'utf8').trim() : 'nothing');
    // The app that was up is stopped before the last picture's word is put away, or it would write it again.
    rmSync(note, { force: true });
    simctl('launch', phone, BUNDLE, '-rehearse-session', session, '-rehearse-open', '/arcade', '-rehearse-note', JSON.stringify({ decisionId: '', card }));
    await sleep(SCREEN);
    for (const end = Date.now() + 45000; said() !== words && Date.now() < end;) await sleep(500);
    if (said() !== words) bad.push(`${name}: the app says "${said()}" of its stage, and there it is "${words}"`);
    // What is said is out, and the stage has made its room.
    await sleep(2000);
    const file = path.join(OUT, `${name}.png`);
    simctl('io', phone, 'screenshot', file);
    console.log(`${name} -> ${path.basename(file)} (${statSync(file).size} bytes), the app says "${said()}" of its stage`);
    inLog(file, 1400);
    if (gone(phone)) bad.push(`${name}: the app is gone`);
  }, () => console.log(`${name}: the simulator hung, so it is taken once more`)));
  if (!games) return take();
  if (!(await withGames(games, take))) bad.push(`${name}: the site reads no copy of the games file`);
}
for (const { name, card, words, games } of stages()) await stage(PHONE, name, card, words, games);
// Every kind of card the feed can show, from the cards the site's own test writes for the app's checks.
if (fronts.includes('/feed')) {
  const file = fileURLToPath(new URL('../../apps/ios/Checks/reel.json', import.meta.url));
  const sent = JSON.parse(readFileSync(file, 'utf8'));
  const seen = new Set();
  // One of each kind, drawing and hand to throw, and the played face of what is played in the card itself.
  const cards = [...sent.feed.cards, ...sent.mix.cards].map((card, at) => ({ card, at })).filter(({ card: { kind, face, moment } }) => { const look = `${kind} ${face.scene.art} ${moment?.throws ?? 0}`; return !seen.has(look) && seen.add(look); });
  // How much of one core a card takes while it is only looked at: on one where nothing moves and three where something does,
  // and only once the app is done starting, or the start is what is counted.
  const weighed = new Set(['blackout:1', 'week:quad', 'daily:1', 'm14']);
  const takes = [...cards.map((one) => ({ ...one, played: false })), ...cards.filter(({ card }) => card.call || card.match || card.moment?.throws > 0).map((one) => ({ ...one, played: true }))];
  for (const { card, at, played } of takes) {
    const name = `card-${at}-${card.id.replace(/\W+/g, '-')}${played ? '-played' : ''}`;
    await part(name, async () => {
      stop(PHONE);
      const pid = simctl('launch', PHONE, BUNDLE, '-rehearse-session', session, '-rehearse-open', '/feed', '-rehearse-cards', file, '-rehearse-card', String(at), ...(played ? ['-rehearse-play', 'YES'] : [])).trim().split(' ').pop();
      await sleep(6000);
      simctl('io', PHONE, 'screenshot', path.join(OUT, `${name}.png`));
      inLog(path.join(OUT, `${name}.png`), 900);
      if (weighed.has(card.id)) {
        await sleep(6000);
        const [before, since] = [worked(pid), Date.now()];
        await sleep(4000);
        console.log(`${name}: ${Math.round((worked(pid) - before) / ((Date.now() - since) / 1000) * 100)}% of a core`);
      }
      if (gone(PHONE)) bad.push(`${name}: the app is gone`);
    });
  }
  console.log(`${takes.length} cards of the feed`);
}
// A longer list of passes than the glass holds, for the two phones below: some of the seed's crowd get a name and pass the player.
await part('a longer list of passes', async () => {
  const crowd = [0, 1, 2, 3, 4, 5].map((i) => `look_lookcrowd0x${i}`);
  await db.query(`UPDATE "User" SET "publicHandle" = replace(id, 'look_look', ''), "adultAttestedAt" = now() WHERE id = ANY($1)`, [crowd]);
  await db.query('INSERT INTO passing_prefs(user_id, on_at) SELECT unnest($1::text[]), now() ON CONFLICT DO NOTHING', [crowd]);
  const { rowCount } = await db.query("INSERT INTO passes(tenant_id, low_user_id, high_user_id, day, source, shown_at) SELECT 'ten_rutgers', least(u COLLATE \"C\", $2), greatest(u COLLATE \"C\", $2), (now() AT TIME ZONE 'America/New_York')::date::text, 'beacon', now() - interval '1 hour' FROM unnest($1::text[]) u", [crowd, `look_${PEOPLE.active}`]);
  if (rowCount !== crowd.length) throw new Error('nobody passed');
});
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
  await part(`the ${size} phone`, async () => {
    if (!phone) throw new Error('there is none on this Mac');
    turn(phone);
    let first = true;
    for (const [name, shot] of Object.entries(WORLDS)) {
      await shoot(phone, `swift-world-${name}-${size}`, first ? 25000 : 12000, { asks: 'GET /api/v1/room/halls' }, '-rehearse-world', JSON.stringify(shot));
      first = false;
    }
    // Its key and the round back key share the foot of the screen (Rules/Lane.swift).
    await shoot(phone, `swift-passing-many-${size}`, SCREEN, {}, '-rehearse-open', '/passing');
    // The room's art is worked out the first time it is opened on a phone, which a slow Mac takes a while over.
    for (const [i, name] of ['room-pieces', 'room-hold', 'room-friend'].entries()) await room(name, phone, i === 0 ? 20000 : SCREEN, `-${size}`);
    // The stage is two fifths of the glass, so what is said takes another share of it on every size of phone: a long line
    // over Quad's board, and under another game's scene.
    for (const { name, card, words, games } of stages().filter((one) => one.sizes)) await stage(phone, `${name}-${size}`, card, words, games);
    // First run's scene stands behind a panel, so what shows of it is another part on every size of phone.
    for (const [i, step] of ['welcome', 'name', 'year'].entries()) await shoot(phone, `swift-start-${step}-${size}`, i === 0 ? 20000 : SCREEN, {}, '-rehearse-open', '/start', '-rehearse-part', step);
  });
}
await browser.close();
await db.end();
for (const name of missed) bad.push(`${name}: there is no such picture`);
if (bad.length > 0) {
  why();
  console.error(bad.join('\n'));
  process.exit(1);
}
