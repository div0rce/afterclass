// Afterclass — made-up players and things to do for the private test site (docs/DEPLOYMENT.md §6a), so
// that the one person who may open it meets a campus with something on in every room, not an empty one.
//
//   node scripts/demo-campus.mjs --api http://127.0.0.1:3033 --host <platform host> --log <that API's log> \
//     [--prompts <drafts.json>]... [--friend <username>]
//   …the same with --staff-only: make the account that sets the week up, and stop. It has to be made an admin
//     before the rest can run.
//   node scripts/demo-campus.mjs --emails: the addresses these players sign in with, and nothing else.
//
// `testsite.sh demo` runs it, against a second API that exists only while this runs: that API mails
// nobody and writes the sign-in tokens of these players to a log this script reads. Everything is done
// the way a player or a staff member does it, over the API, so no rule is stepped around: the players
// sign in, pick their names, finish first run, and play.
//
// Never for a site real players use. It talks to this machine only, and only to an API whose log says it
// may write to exactly these players' addresses: any other would mail them, or already has real players.
// Safe to run again: what is there stays, what a run that stopped halfway left out is added, and what
// goes stale (today's daily, this week's hunt, a cup to enter, a tournament to join) is made anew.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { parseArgs } from 'node:util';

const { values: opt } = parseArgs({ options: { api: { type: 'string' }, host: { type: 'string' }, log: { type: 'string' }, prompts: { type: 'string', multiple: true, default: [] }, friend: { type: 'string' }, emails: { type: 'boolean', default: false }, 'staff-only': { type: 'boolean', default: false } } });

const STAFF = 'frontdesk';
// Nobody's name: things that turn up in a dorm. Every address starts with demo-, which is how these are told from people.
const PLAYERS = ['nightbus', 'coldfries', 'lostlanyard', 'umbrellathief', 'gymsock', 'lastlecture', 'secondsnooze', 'paperjam', 'quietfloor', 'extracredit', 'hallpass', 'sockdrawer', 'minifridge', 'loftbed', 'boxfan', 'stringlights'];
// A character for each of them, in the same order: picks in the form the server checks (packages/core/src/character/look.ts).
const LOOKS = `
1m000001000063o000000d200021050b0000003 170000000020004000100d00000118010401003 1d1000020000102200001d0000114b310002003 133001000030409660000d00003153010003003
1g000007004161g100000d0000112e1b0004003 1q3000010020503050000d00001173113305003 1a000203000000e800000d000011a72h0006003 1j1000000030002270004a000011900h2007003
15002005000010qd00000d000011bd0b110b003 1s000001000040b000320d100011365b0008003 1c000004005070y100000d000011cf01000a003 11000002000000l900000d00001169420019003
1l000000002000u23000e300001101420002003 1f000012000062h000000d001011803f0006003 180000060070707c00000d03001141011101003 1o000007004050r000000d200012241b0004003`.trim().split(/\s+/);
const CREWS = [['Night Shift', 'NITE'], ['Snooze Club', 'ZZZ'], ['Fire Drill', 'BEEP'], ['Bottom Bunk', 'BUNK']];
const emailOf = (handle) => `demo-${handle}@rutgers.edu`;
// The launcher asks for the addresses first, to tell its API that these are the only ones it may answer.
if (opt.emails) {
  console.log([STAFF, ...PLAYERS].map(emailOf).join(','));
  process.exit(0);
}

const refuse = (why) => {
  console.error(`demo-campus: ${why}`);
  process.exit(2);
};
if (!opt.api || !opt.host || !opt.log) refuse('usage: demo-campus.mjs --api <url> --host <platform host> --log <the API log> [--prompts <drafts.json>]... [--friend <username>] [--staff-only]');
if (!['127.0.0.1', '::1', 'localhost'].includes(new URL(opt.api).hostname)) refuse('--api is an API on this machine: these players are made up, and belong on no site but a test one');
const only = `mail goes to ${PLAYERS.length + 1} named addresses only`;
if (!readFileSync(opt.log, 'utf8').includes(only)) refuse(`${opt.log} does not say "${only}": start the API with AFTERCLASS_MAIL_ONLY_TO set to what --emails prints`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const api = new URL(opt.api);
const failed = [];
const done = [];
/** One thing the campus gets. One that fails is named at the end, and the rest go on. */
const step = async (name, run) => {
  try {
    done.push(`${name}: ${(await run()) ?? 'done'}`);
  } catch (err) {
    failed.push(`${name}: ${String(err?.message ?? err).split('\n')[0].slice(0, 240)}`);
  }
};

/** A browser's worth of a player: a cookie jar and an address of its own (the documentation range of RFC 5737). */
function visitor(n) {
  const jar = new Map();
  const send = (method, path, data, { host = opt.host, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const body = data === undefined ? null : JSON.stringify(data);
      const req = httpRequest(
        {
          host: api.hostname, port: api.port, method, path,
          headers: {
            host, 'x-forwarded-for': `203.0.113.${n}`, 'x-forwarded-proto': 'https', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
            ...(body === null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }), ...headers,
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (part) => (raw += part));
          res.on('end', () => {
            for (const line of res.headers['set-cookie'] ?? []) {
              const [pair] = line.split(';');
              const at = pair.indexOf('=');
              jar.set(pair.slice(0, at), pair.slice(at + 1));
            }
            let json = {};
            try {
              json = JSON.parse(raw);
            } catch { /* an empty body, or a page */ }
            resolve({ status: res.statusCode, body: json, retryAfter: Number(res.headers['retry-after'] ?? 5) });
          });
        },
      );
      req.on('error', reject);
      req.end(body ?? undefined);
    });
  /** A call that is allowed to be refused: the answer comes back with its status. A busy limit waits its turn. */
  const ask = async (method, path, data, options) => {
    for (let attempt = 0; ; attempt += 1) {
      const res = await send(method, path, data, options);
      if (res.status !== 429 || attempt >= 6 || res.body?.error?.code === 'COOLDOWN_ACTIVE') return res;
      await sleep(Math.min(61, res.retryAfter + 1) * 1000);
    }
  };
  /** A call that has to work. */
  const must = async (method, path, data, options) => {
    const res = await ask(method, path, data, options);
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${res.body?.error?.message ?? ''}`);
    return res.body;
  };
  /** A call that has to have happened, by now or before: a conflict says it did. */
  const settle = async (method, path, data, options) => {
    const res = await ask(method, path, data, options);
    if (res.status >= 300 && res.status !== 409) throw new Error(`${method} ${path}: ${res.status} ${res.body?.error?.message ?? ''}`);
    return res.status < 300;
  };
  return { ask, must, settle };
}

/** Sign in as a player does. The first time, pick the name and finish first run; an account that did both keeps both. */
async function signIn(handle, n) {
  const who = { handle, ...visitor(n) };
  const from = readFileSync(opt.log, 'utf8').length;
  await who.must('POST', '/api/v1/auth/verify/request', { email: emailOf(handle) });
  let token;
  for (let i = 0; i < 100 && !token; i += 1) {
    token = [...readFileSync(opt.log, 'utf8').slice(from).matchAll(/\(token ([^)\s]+)\)/g)].at(-1)?.[1];
    if (!token) await sleep(50);
  }
  if (!token) throw new Error(`no sign-in token for ${handle} in ${opt.log}`);
  await who.must('POST', '/api/v1/auth/verify/confirm', { token });
  const account = await who.must('GET', '/api/v1/account');
  if (account.handle !== handle) await who.must('PATCH', '/api/v1/account', { handle });
  if (!account.onboarded) {
    const first = await who.must('GET', '/api/v1/account/onboarding');
    if (first.years?.length) await who.must('PATCH', '/api/v1/account', { graduationYear: first.years[n % first.years.length], adult: true, ageLine: true });
    await who.must('POST', '/api/v1/account/onboarding/complete', {});
  }
  return who;
}

// One sign-in at a time: the token in the log does not say whose it is.
const staff = await signIn(STAFF, 1);
if (opt['staff-only']) {
  console.log(STAFF);
  process.exit(0);
}
if ((await staff.ask('GET', '/api/v1/staff/drops')).status !== 200) refuse(`${STAFF} is not an admin yet: run with --staff-only, make ${STAFF} an admin, and run again`);
const players = [];
for (const [i, handle] of PLAYERS.entries()) players.push(await signIn(handle, i + 2));
const each = (run) => Promise.all(players.map(run));
const once = (name) => ({ headers: { 'idempotency-key': `demo-${name}` } });

// ---- Who they are: tickets, crews, friends, rooms ------------------------------------------------------
await step('tickets', async () => {
  for (const p of players) await staff.must('POST', '/api/v1/staff/tickets', { handle: p.handle, delta: 2500, reason: 'Demo account on the test site' }, once(`tickets-${p.handle}`));
});
await step('crews', async () => {
  const size = Math.ceil(players.length / CREWS.length);
  let made = 0;
  for (const [i, [name, tag]] of CREWS.entries()) {
    const [founder, ...rest] = players.slice(i * size, (i + 1) * size);
    let { mine } = await founder.must('GET', '/api/v1/guilds');
    if (!mine) {
      mine = await founder.must('POST', '/api/v1/guilds', { name, tag, description: 'A demo crew on the test site.', visibility: 'public' });
      made += 1;
    }
    for (const p of rest) if (!(await p.must('GET', '/api/v1/guilds')).mine) await p.must('POST', `/api/v1/guilds/${mine.slug}/join`, {});
  }
  return `${made} new, ${CREWS.length} in all`;
});
await step('friends', async () => {
  // Each knows the next three round the table, so every crew has friends outside it.
  for (const [i, p] of players.entries()) {
    for (const far of [1, 2, 3]) {
      const other = players[(i + far) % players.length];
      await p.ask('POST', '/api/v1/friends/requests', { handle: other.handle });
      await other.ask('POST', `/api/v1/friends/requests/${p.handle}/accept`, {});
    }
  }
});
await step(`requests to ${opt.friend ?? 'you'}`, async () => {
  if (!opt.friend) return 'nobody named';
  // One from each crew, for the person looking round to accept: a friend's room opens to friends.
  let sent = 0;
  for (const p of players.filter((_, i) => i % 4 === 0)) if ((await p.ask('POST', '/api/v1/friends/requests', { handle: opt.friend })).status < 300) sent += 1;
  if (sent === 0 && (await players[0].ask('GET', `/api/v1/players/${opt.friend}`)).status === 404) throw new Error(`no player goes by ${opt.friend}`);
  return `${sent} new`;
});
const items = await players[0].must('GET', '/api/v1/shop').then((shop) => shop.items);
await step('faces', async () => {
  // A different person each (docs/CHARACTER.md §2), and a banner bought at the shop's price.
  const banners = items.filter((item) => item.kind === 'banner' && item.price > 0 && item.price <= 800);
  await each(async (p, i) => {
    await p.must('PUT', '/api/v1/account/character', { look: LOOKS[i] });
    const item = banners[i % (banners.length || 1)];
    if (!item) return;
    await p.ask('POST', `/api/v1/shop/${item.id}/buy`, { expectedPrice: item.price }, once(`look-${p.handle}-${item.id}`));
    await p.must('PUT', '/api/v1/locker/equipped/banner', { itemId: item.id });
  });
  return `${LOOKS.length} different`;
});
await step('rooms', async () => {
  await each(async (p, i) => {
    // What a room of their own holds, bought at the shop's price: a different three for each.
    const wares = items.filter((item) => ['furniture', 'wall', 'wallpaper', 'floor'].includes(item.kind) && item.price > 0 && item.price <= 400);
    for (const at of [0, 1, 2]) {
      const item = wares[(i * 3 + at) % (wares.length || 1)];
      if (item) await p.ask('POST', `/api/v1/shop/${item.id}/buy`, { expectedPrice: item.price }, once(`room-${p.handle}-${item.id}`));
    }
    const room = await p.must('GET', '/api/v1/room');
    const placed = new Set((room.standing ?? []).map((s) => s.itemId));
    for (const item of room.items ?? []) {
      if (item.kind === 'wallpaper' || item.kind === 'floor') await p.ask('PUT', `/api/v1/room/${item.kind}`, { itemId: item.id });
      else if (!placed.has(item.id)) await p.ask('PUT', `/api/v1/room/placements/${item.id}`, { auto: true });
    }
  });
  // A friend calls round and leaves a stamp.
  await each((p, i) => p.ask('POST', `/api/v1/rooms/${players[(i + 1) % players.length].handle}/stamp`, { stamp: ['star', 'heart', 'star'][i % 3] }));
});

// ---- The daily: the drafts given, approved by the demo account on this site only, and today's game played ----
const drafts = opt.prompts.flatMap((file) => JSON.parse(readFileSync(file, 'utf8')).prompts);
await step('daily prompts', async () => {
  if (drafts.length === 0) return 'none given';
  const PAGE = 500; // the most the staff page's list gives
  const known = new Map();
  for (const status of ['draft', 'approved', 'proven', 'retired']) {
    const { prompts } = await staff.must('GET', `/api/v1/staff/daily/prompts?status=${status}&limit=${PAGE}`);
    // Past one page nobody can tell from here what is in the bank already, and a guess would add it twice.
    if (prompts.length >= PAGE) throw new Error(`the bank has ${PAGE} or more ${status} prompts, more than can be compared; none was added`);
    for (const row of prompts) known.set(row.text, { id: row.id, status });
  }
  const approve = (id) => staff.must('POST', `/api/v1/staff/daily/prompts/${id}/status`, { status: 'approved' });
  // Left as drafts by a run that stopped halfway.
  const waiting = drafts.flatMap((d) => (known.get(d.text)?.status === 'draft' ? [known.get(d.text).id] : []));
  for (const id of waiting) await approve(id);
  const fresh = drafts.filter((d) => !known.has(d.text));
  const facts = fresh.filter((d) => d.kind === 'fact');
  const opinions = fresh.filter((d) => d.kind === 'opinion');
  for (let at = 0; at < fresh.length; at += 25) {
    const batch = [...facts, ...opinions].slice(at, at + 25);
    const { ids } = await staff.must('POST', '/api/v1/staff/daily/prompts', { prompts: batch });
    for (const id of ids) await approve(id);
  }
  return `${fresh.length} new, ${known.size + fresh.length} in the bank`;
});
await step("today's daily", async () => {
  const answers = new Map(drafts.map((d) => [d.text, d.answers.map((a) => a.label)]));
  let played = 0;
  await each(async (p) => {
    let { status, prompt } = await p.must('POST', '/api/v1/daily/start', {});
    while (status === 'playing' && prompt) {
      const list = answers.get(prompt.text) ?? ['no idea'];
      // Most people say one of the first few; some reach further down the list.
      const text = list[Math.min(randomInt(list.length), randomInt(list.length))];
      ({ status, prompt } = (await p.must('POST', '/api/v1/daily/answer', { position: prompt.position, text })).state);
    }
    if (status === 'done') played += 1;
  });
  if (played === 0) throw new Error('nobody could play: is there a game today?');
  return `${played} played`;
});

// ---- Quick matches and tournaments ---------------------------------------------------------------------
const MOVES = ['rock', 'paper', 'scissors'];
const anyMove = () => MOVES[randomInt(3)];
await step('quick matches', async () => {
  for (let hand = 0; hand < 3; hand += 1) for (const p of players) await p.ask('POST', '/api/v1/quick', { moves: [anyMove(), anyMove(), anyMove()] });
});
const joinAll = async (id, entrants) => {
  for (const p of entrants) await p.settle('POST', `/api/v1/rps/tournaments/${id}/join`, {});
};
const tournament = async (entrants) => {
  const { id } = await staff.must('POST', '/api/v1/staff/rps/tournaments', { bestOf: 3 });
  await joinAll(id, entrants);
  return id;
};
await step('RPS tournaments', async () => {
  const listed = (await staff.must('GET', '/api/v1/rps')).tournaments;
  const made = [];
  if (!listed.some((t) => t.status === 'done')) {
    // One played to the end, so there is a champion and a bracket to look at.
    const entrants = players.slice(0, 8);
    const id = await tournament(entrants);
    await staff.must('POST', `/api/v1/staff/rps/tournaments/${id}/start`, {});
    const until = Date.now() + 90_000;
    let status = 'live';
    while (status === 'live' && Date.now() < until) {
      for (const phase of ['commit', 'reveal']) {
        await Promise.all(entrants.map(async (p) => {
          const view = await p.must('GET', `/api/v1/rps/tournaments/${id}`);
          status = view.status;
          const { seat, live } = view.mine ?? {};
          if (!live || live.match.phase !== phase) return;
          const { id: match, round } = live.match;
          const secret = `${match}:${round}`;
          if (phase === 'commit') {
            p.throws ??= new Map();
            const thrown = p.throws.get(secret) ?? { move: anyMove(), salt: randomBytes(16).toString('hex') };
            p.throws.set(secret, thrown);
            const commit = createHash('sha256').update(`rps:${match}:${round}:${seat}:${thrown.move}:${thrown.salt}`).digest('hex');
            await p.ask('POST', `/api/v1/rps/matches/${match}/commit`, { round, commit });
          } else if (p.throws?.has(secret)) await p.ask('POST', `/api/v1/rps/matches/${match}/reveal`, { round, ...p.throws.get(secret) });
        }));
      }
    }
    if (status === 'live') throw new Error('the sample tournament was still going after 90 seconds');
    made.push('one played out');
  }
  const open = listed.find((t) => t.status === 'open');
  if (open) await joinAll(open.id, players.slice(8, 15));
  else {
    await tournament(players.slice(8, 15));
    made.push('one to join');
  }
  return made.join(', ') || 'both there already';
});

// ---- The week: a hunt, a season of drops and a cup ------------------------------------------------------
const HOUR = 3_600_000;
const iso = (ms) => new Date(ms).toISOString();
/** Monday 00:00 to Friday 23:00 on the campus clock: this week's, or next week's once this one's is over. */
function huntWeek() {
  const offset = Math.round((Date.now() - new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })).getTime()) / HOUR) * HOUR;
  const monday = new Date(Date.now() - offset);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  const end = (4 * 24 + 23) * HOUR;
  const start = monday.getTime() + offset + (Date.now() >= monday.getTime() + offset + end ? 7 * 24 * HOUR : 0);
  return { startsAt: iso(start), endsAt: iso(start + end) };
}
/** A season with a printed code at each place, found by some of the players. One that is on already gets what it lacks. */
async function season({ name, places, hunt, window }) {
  const desk = await staff.must('GET', '/api/v1/staff/drops?limit=200');
  const running = desk.seasons.filter((s) => s.hunt === hunt && s.state !== 'ended');
  const on = running.find((s) => s.name === name);
  if (!on && running.length > 0) return `${running[0].name} is on`;
  const items = desk.items.filter((i) => !i.id.endsWith('_gold'));
  const [bonus, ...pins] = [...items.filter((i) => i.id.startsWith('col_')), ...items.filter((i) => !i.id.startsWith('col_'))];
  if (pins.length < places.length) throw new Error(`the catalogue has only ${items.length} items a drop may give`);
  const made = on ?? (await staff.must('POST', '/api/v1/staff/drop-seasons', { name, bonusItemId: bonus.id, hunt, ...window }));
  // A place is open exactly as long as its season is.
  const { startsAt, endsAt } = on ?? window;
  const there = new Map(desk.drops.filter((d) => d.seasonId === made.id).map((d) => [d.place, d.code]));
  const codes = [];
  for (const [i, place] of places.entries()) codes.push(there.get(place) ?? (await staff.must('POST', '/api/v1/staff/drops', { name: pins[i].name, place, itemId: pins[i].id, seasonId: made.id, hint: `Keep an eye out for this one: ${pins[i].name}.`, startsAt, endsAt })).code);
  // Nobody has the whole set: the last place is still to be found.
  if (made.state === 'live') for (const [i, code] of codes.slice(0, -1).entries()) for (const p of players.filter((_, k) => (k + i) % (i + 2) === 0)) await p.settle('POST', `/api/v1/drops/${code}/claim`, {});
  const added = places.length - there.size;
  return added === 0 ? 'there already' : `${name}, ${added} places`;
}
await step('the hunt', () => season({ name: 'Bus Stop Week', places: ['Student center stop', 'Library stop', 'Gym stop'], hunt: true, window: huntWeek() }));
await step('a season of drops', () => season({ name: 'Night Owls', places: ['The all-night study room', 'The late grill', 'The bridge'], hunt: false, window: { startsAt: iso(Date.now() - HOUR), endsAt: iso(Date.now() + 28 * 24 * HOUR) } }));
await step('a cup', async () => {
  const title = 'Dorm Cup';
  const day = 24 * HOUR;
  const { events } = await staff.must('GET', '/api/v1/staff/events');
  // A cup nobody can enter any more is over for this: the next one opens. So is a draft whose dates have passed.
  const on = events.find((e) => e.title === title && ['draft', 'registration'].includes(e.state) && Date.parse(e.registrationClosesAt) > Date.now());
  const { slug } = on ?? (await staff.must('POST', '/api/v1/staff/events', {
    title, description: 'Most pixels placed on Quad in a day.', format: 'leaderboard', entryKind: 'solo', gameId: 'quad',
    registrationOpensAt: iso(Date.now() - day), registrationClosesAt: iso(Date.now() + 6 * day), startsAt: iso(Date.now() + 6 * day), endsAt: iso(Date.now() + 7 * day), prizes: [{ rank: 1, tickets: 300 }, { rank: 2, tickets: 150 }],
  }));
  if (!on || on.state === 'draft') await staff.must('POST', `/api/v1/staff/events/${slug}/publish`, {});
  let entered = 0;
  for (const p of players.slice(0, 11)) if (await p.settle('POST', `/api/v1/events/${slug}/enter`, {})) entered += 1;
  return on && entered === 0 ? 'there already' : `${entered} entered`;
});

// ---- Quad: one pixel each, which is all a cooldown allows, and together they make a heart ----------------
const RED = 2; // packages/config/src/palette.ts, where the first six never move
await step('a heart on the canvas', async () => {
  const host = `quad.${opt.host}`;
  const canvas = await staff.must('GET', '/api/v1/canvas/current', undefined, { host });
  const heart = ['.x.x.', 'xxxxx', 'xxxxx', '.xxx.', '..x..'].flatMap((row, y) => [...row].flatMap((c, x) => (c === 'x' ? [{ x, y }] : [])));
  const left = Math.floor(canvas.width / 2) - 2;
  const top = Math.floor(canvas.height / 4);
  let placed = 0;
  for (const [i, at] of heart.entries()) {
    const spot = { x: left + at.x, y: top + at.y };
    // Someone's pixel stays theirs.
    if ((await staff.ask('GET', `/api/v1/canvas/current/pixels/${spot.x}/${spot.y}`, undefined, { host })).status !== 404) continue;
    const res = await players[i].ask('POST', '/api/v1/canvas/current/pixels', { at: spot, color: RED }, { host, headers: { 'idempotency-key': `demo-heart-${canvas.id}-${spot.x}-${spot.y}` } });
    if (res.status === 201) placed += 1;
  }
  return `${placed} pixels`;
});

for (const line of done) console.log(`ok   ${line}`);
for (const line of failed) console.log(`FAIL ${line}`);
console.log(failed.length === 0 ? `demo-campus: ${players.length} demo players on ${opt.host}` : `demo-campus: ${failed.length} step(s) failed`);
process.exit(failed.length === 0 ? 0 : 1);
