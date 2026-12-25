// Afterclass — the people and things the look check photographs (docs/TESTING.md §5.3). It brings a
// fresh local stack to one known state: a visitor, a brand-new player, an active player with a friend
// and things on every page, and a staff account. Names and wording are fixed, so two runs on the same
// build give the same screens.
//
// A feature adds its own state here, in a `step`, in the pull request that adds its pages. A step that
// fails is written down and the run goes on: this file is run against the base of a pull request too,
// and the base may not have the feature yet.
import { readFileSync } from 'node:fs';

export const PEOPLE = { fresh: 'looknew', active: 'lookactive', pal: 'lookpal', staff: 'lookstaff' };
/** Noon UTC so many days from today: a date that reads the same whenever in the day the run starts. */
const day = (n) => new Date(Math.floor(Date.now() / 86400000 + n) * 86400000 + 43200000).toISOString();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function seed({ browser, web, apiLog, db, tenant, viewport }) {
  const failed = [];
  const step = async (name, run) => {
    try {
      await run();
    } catch (err) {
      failed.push(`${name}: ${String(err?.message ?? err).split('\n')[0].slice(0, 200)}`);
    }
  };
  const fromLog = async (from, pattern) => {
    for (let i = 0; i < 80; i += 1) {
      const hit = [...readFileSync(apiLog, 'utf8').slice(from).matchAll(pattern)].at(-1)?.[1];
      if (hit) return hit;
      await sleep(100);
    }
    throw new Error(`nothing matching ${pattern} in the API log: is E2E_API_LOG the running API and is it outside production?`);
  };
  /** A request that must succeed. Sign-in has a per-address budget, so a 429 waits and tries again. */
  const send = async (context, method, path, data) => {
    for (let attempt = 0; ; attempt += 1) {
      const res = await context.request[method](`${web}${path}`, data === undefined ? {} : { data });
      if (res.status() === 429 && attempt < 8) {
        await sleep(Math.min(20, Number(res.headers()['retry-after'] ?? 5) + 1) * 1000);
        continue;
      }
      if (res.status() >= 300) throw new Error(`${method.toUpperCase()} ${path}: ${res.status()} ${(await res.text()).slice(0, 160)}`);
      return res.json().catch(() => ({}));
    }
  };
  const get = async (context, path) => (await context.request.get(`${web}${path}`)).json();

  /** A signed-in browser context. With `named`, first run is already behind them. */
  const signIn = async (handle, named) => {
    const context = await browser.newContext({ viewport });
    const from = readFileSync(apiLog, 'utf8').length;
    await send(context, 'post', '/api/v1/auth/verify/request', { email: `${handle}@rutgers.edu` });
    const token = await fromLog(from, /\(token ([^)\s]+)\)/g);
    await send(context, 'post', '/api/v1/auth/verify/confirm', { token });
    if (named) {
      await send(context, 'patch', '/api/v1/account', { handle });
      // First run asks for the class year and the age answer before it ends; older builds do not.
      await step(`${handle}: class year`, async () => {
        const offer = await get(context, '/api/v1/account/onboarding');
        if (offer.years?.length) await send(context, 'patch', '/api/v1/account', { graduationYear: offer.years[0], adult: true });
      });
      await send(context, 'post', '/api/v1/account/onboarding/complete', {});
    }
    return context;
  };

  // The shop lists the newest item first, and the catalogue is written in whatever order the server gets to it:
  // give every item one birthday, so the shelf is in the same order on every fresh database.
  await step('shop order', () => db.query(`UPDATE items SET created_at = '2026-01-01T00:00:00Z'`));
  const staff = await signIn(PEOPLE.staff, true);
  await db.query(`UPDATE "Membership" m SET role = 'admin' FROM "User" u WHERE u.id = m."userId" AND u.email = $1 AND m."tenantId" = $2`, [`${PEOPLE.staff}@rutgers.edu`, tenant]);
  const active = await signIn(PEOPLE.active, true);
  const pal = await signIn(PEOPLE.pal, true);
  const fresh = await signIn(PEOPLE.fresh, true);
  const key = (name) => ({ headers: { 'idempotency-key': `look-${name}` } });

  // ---- The active player: tickets, a friend, a crew, a room with a stamp, today's daily game played ----
  await step('tickets', async () => {
    const res = await staff.request.post(`${web}/api/v1/staff/tickets`, { data: { handle: PEOPLE.active, delta: 500, reason: 'Look check' }, ...key('tickets') });
    if (res.status() >= 300) throw new Error(`${res.status()} ${(await res.text()).slice(0, 160)}`);
  });
  await step('friends', async () => {
    await send(active, 'post', '/api/v1/friends/requests', { handle: PEOPLE.pal });
    await send(pal, 'post', `/api/v1/friends/requests/${PEOPLE.active}/accept`, {});
  });
  await step('a request from the new player', () => send(fresh, 'post', '/api/v1/friends/requests', { handle: PEOPLE.active }));
  // The records with a page of their own: their addresses are photographed beside the "no such" ones.
  const made = {};
  await step('crew', async () => {
    const crew = await send(active, 'post', '/api/v1/guilds', { name: 'Look Crew', tag: 'LOOK', description: 'The crew the look check photographs.', visibility: 'public' });
    if (crew?.slug) made['/guilds/[slug]'] = [crew.slug];
  });
  // A room with every piece of the starter set in it, a loft over the bed, and a friend's stamp.
  await step('room', async () => {
    const room = await get(active, '/api/v1/room');
    const standing = new Set(room.standing.map((s) => s.itemId));
    const spare = room.items.find((i) => i.kind === 'furniture' && !standing.has(i.id));
    await send(active, 'put', `/api/v1/room/placements/${spare.id}`, { auto: true });
    await send(active, 'post', '/api/v1/room/loans', { expansion: 'loft' });
  });
  // The friend moves in too, so there is a room on a floor of the player's own building to visit.
  await step('a stamp on the room', async () => {
    await get(pal, '/api/v1/room');
    await send(pal, 'post', `/api/v1/rooms/${PEOPLE.active}/stamp`, { stamp: 'star' });
    made['/room/[handle]'] = [PEOPLE.pal];
  });
  await step('daily game', async () => {
    for (let i = 1; i <= 5; i += 1) {
      await db.query("INSERT INTO daily_prompts(id, tenant_id, kind, text, status, approved_at) VALUES ($1, $2, $3, $4, 'approved', now() - make_interval(mins => $5)) ON CONFLICT DO NOTHING", [`lookp${i}`, tenant, i === 5 ? 'opinion' : 'fact', `Look check prompt ${i}: say "alpha".`, 10 - i]);
      await db.query('INSERT INTO daily_answers(id, prompt_id, label, aliases) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [`looka${i}`, `lookp${i}`, 'Alpha', ['alpha']]);
    }
    await send(active, 'post', '/api/v1/daily/start', {});
    for (let i = 1; i <= 5; i += 1) await send(active, 'post', '/api/v1/daily/answer', { position: i, text: 'alpha' });
  });
  await step('an event', async () => {
    const cup = await send(staff, 'post', '/api/v1/staff/events', { title: 'Look Cup', description: 'The event the look check photographs.', format: 'leaderboard', entryKind: 'solo', gameId: 'quad', registrationOpensAt: day(-1), registrationClosesAt: day(7), startsAt: day(7), endsAt: day(8), prizes: [{ rank: 1, tickets: 100 }] });
    await send(staff, 'post', `/api/v1/staff/events/${cup.slug}/publish`, {});
    await send(active, 'post', `/api/v1/events/${cup.slug}/enter`, {});
    made['/events/[slug]'] = [cup.slug];
    made['/admin/events/[slug]'] = [cup.slug];
  });

  await pal.close();
  return { contexts: { new: fresh, active, staff }, failed, made, signUp: (handle) => signIn(handle, false) };
}
