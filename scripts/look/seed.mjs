// Afterclass — the people and things the look check photographs (docs/TESTING.md §5.3). It brings a
// fresh local stack to one known state: a visitor, a brand-new player, an active player with a friend
// and things on every page, and a staff account. Names and wording are fixed, so two runs on the same
// build give the same screens.
//
// A feature adds its own state here, in a `step`, in the pull request that adds its pages. A step that
// fails is written down and the run goes on: this file is run against the base of a pull request too,
// and the base may not have the feature yet.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CHORE_PHOTO } from '../chore-photo.mjs';

export const PEOPLE = { fresh: 'looknew', active: 'lookactive', pal: 'lookpal', staff: 'lookstaff' };
/** A character somebody made: long waves, freckles, round glasses, a cardigan (docs/CHARACTER.md §2). */
export const LOOK = '15002105000010id00100d000011ad0b110b003';
/** The address of the shop's plan page this file makes. It opens nothing anywhere else. */
export const SHOP_TOKEN = `${'look'.repeat(10)}abc`;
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
        if (offer.years?.length) await send(context, 'patch', '/api/v1/account', { graduationYear: offer.years[0], adult: true, ageLine: true });
      });
      await send(context, 'post', '/api/v1/account/onboarding/complete', {});
    }
    return context;
  };

  // An account's id is random, and what a player starts with is drawn from it (their character is): give each one
  // an id made of its address, so the same people have the same faces on every fresh database.
  await step('ids', () =>
    db.query(`
      CREATE OR REPLACE FUNCTION look_id() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.id := 'look_' || split_part(NEW.email, '@', 1); RETURN NEW; END $$;
      DROP TRIGGER IF EXISTS look_id ON "User";
      CREATE TRIGGER look_id BEFORE INSERT ON "User" FOR EACH ROW EXECUTE FUNCTION look_id();
    `),
  );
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
  // Somebody they made themselves, not the character a new account is given.
  await step('character', () => send(active, 'put', '/api/v1/account/character', { look: LOOK }));
  await step('friends', async () => {
    await send(active, 'post', '/api/v1/friends/requests', { handle: PEOPLE.pal });
    await send(pal, 'post', `/api/v1/friends/requests/${PEOPLE.active}/accept`, {});
  });
  await step('a request from the new player', () => send(fresh, 'post', '/api/v1/friends/requests', { handle: PEOPLE.active }));
  // The records with a page of their own: their addresses are photographed beside the "no such" ones.
  const made = {};

  // ---- Quad: a board with pixels on it, and the term before it in the archive ----
  // Quad starts events by itself: the director by a roll of the dice each minute, Power Hour by the clock. Either
  // would put a banner on one side's board and not the other's, so both are off before there is a board to run on.
  // Asked from Quad's own page: its staff routes answer on the campus host only.
  await step('no surprise events on Quad', async () => {
    const page = await staff.newPage();
    await page.goto(`${web}/moderation/quad`, { waitUntil: 'load' });
    const left = await page.evaluate(async () => {
      const path = '/api/v1/admin/quad';
      const res = await fetch(`${path}/rules`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'look-quad-rules' },
        body: JSON.stringify({ director: { enabled: false }, events: { powerHour: { enabled: false } } }),
      });
      if (!res.ok) return `${res.status} ${(await res.text()).slice(0, 160)}`;
      const { rules } = await (await fetch(path)).json();
      return rules.director.enabled || rules.events.powerHour.enabled ? 'the director or Power Hour is still on' : '';
    });
    await page.close();
    if (left) throw new Error(left);
  });
  // Written straight into the tables, the log and the board it adds up to, so every cell, color and hour is fixed.
  await step('Quad boards', async () => {
    const people = await db.query('SELECT id, email FROM "User" WHERE email = ANY($1)', [[`${PEOPLE.active}@rutgers.edu`, `${PEOPLE.pal}@rutgers.edu`]]);
    const id = (who) => people.rows.find((r) => r.email === `${who}@rutgers.edu`).id;
    const painters = [id(PEOPLE.active), id(PEOPLE.pal)];
    const picture = ['..1111..', '.122221.', '12233221', '12333321', '12333321', '12233221', '.122221.', '..1111..'];
    for (const board of [{ key: 'look_now', term: 'F26', status: 'active', days: -2, x: 16, y: 11 }, { key: 'look_then', term: 'S26', status: 'archived', days: -200, x: 4, y: 4 }]) {
      const at = day(board.days);
      await db.query('INSERT INTO "Canvas"(id, "tenantId", "termLabel", status, width, height, "startsAt", "archivedAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, 40, 30, $5, $6, $5, $5)', [board.key, tenant, board.term, board.status, at, board.status === 'archived' ? day(board.days + 100) : null]);
      let seq = 0;
      for (const [dy, line] of picture.entries()) {
        for (const [dx, cell] of [...line].entries()) {
          if (cell === '.') continue;
          seq += 1;
          const [x, y, color, who, event] = [board.x + dx, board.y + dy, Number(cell), painters[dy < 5 ? 0 : 1], `${board.key}_${seq}`];
          await db.query("INSERT INTO pixel_events(id, tenant_id, canvas_id, user_id, type, seq, x, y, new_color, idempotency_key, created_at) VALUES ($1, $2, $3, $4, 'PixelPlaced', $5, $6, $7, $8, $1, $9)", [event, tenant, board.key, who, seq, x, y, color, at]);
          await db.query('INSERT INTO pixels(tenant_id, canvas_id, x, y, color, owner_user_id, last_event_id, seq, placed_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [tenant, board.key, x, y, color, who, event, seq, at]);
        }
      }
    }
    made['/archives/[term]'] = ['S26'];
    made['/archives/[term]/replay'] = ['S26'];
  });
  // The new player meets the practice round over the board; the active one has done it and sees the board.
  await step('the practice round', async () => {
    const { version } = await get(active, '/api/v1/tutorials/quad');
    await send(active, 'post', '/api/v1/tutorials/quad/complete', { version });
  });

  await step('crew', async () => {
    const crew = await send(active, 'post', '/api/v1/guilds', { name: 'Look Crew', tag: 'LOOK', description: 'The crew the look check photographs.', visibility: 'public' });
    if (crew?.slug) made['/guilds/[slug]'] = [crew.slug];
  });
  // A room with every piece of the starter set in it, a loft over the bed, and a friend's stamp.
  await step('room', async () => {
    await get(active, '/api/v1/room'); // the first look at a room sets out its starter pieces
    const room = await get(active, '/api/v1/room');
    const standing = new Set(room.standing.map((s) => s.itemId));
    const spare = room.items.find((i) => i.kind === 'furniture' && !standing.has(i.id));
    if (!spare) throw new Error('no furniture in the locker is left to place');
    await send(active, 'put', `/api/v1/room/placements/${spare.id}`, { auto: true });
    await send(active, 'post', '/api/v1/room/loans', { expansion: 'loft' });
    await send(active, 'put', '/api/v1/room/hall', { hall: 'tinsley' });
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
  // Two runs of each solo game, the player's and a friend's, straight into the table: what a run scores is held by its own tests.
  await step('a day of solo games', async () => {
    if (!(await db.query("SELECT to_regclass('solo_runs') AS t")).rows[0].t) return; // the base may not have it yet
    for (const [game, who, score, version = 2] of [['bus', PEOPLE.active, 2310], ['bus', PEOPLE.pal, 2945], ['exam', PEOPLE.active, 308], ['exam', PEOPLE.pal, 370], ['sandwich', PEOPLE.active, 24, 1], ['sandwich', PEOPLE.pal, 31, 1]]) {
      await db.query(`INSERT INTO solo_runs(id, tenant_id, user_id, game, seed, version, began_at, ended_at, day, score, ticks) SELECT $1, $2, id, $5, 1, $6, now(), now(), to_char(now() AT TIME ZONE 'America/New_York', 'YYYY-MM-DD'), $3, 1500 FROM "User" WHERE "publicHandle" = $4`, [`lookrun-${game}-${who}`, tenant, score, who, game, version]); // a best is by today's rules, so the version is each game's own
    }
    // A bookbag with something in it and something to get.
    if ((await db.query("SELECT to_regclass('solo_progress') AS t")).rows[0].t) await db.query(`INSERT INTO solo_progress(user_id, game, earned, kit, reach) SELECT id, 'exam', 145, '{"year":1,"lens":1}', 1 FROM "User" WHERE "publicHandle" = $1 ON CONFLICT DO NOTHING`, [PEOPLE.active]);
    // Somebody halfway: one upgrade in reach, one full, two not yet (docs/LAST_BUS.md §3).
    if ((await db.query("SELECT to_regclass('solo_progress') AS t")).rows[0].t) await db.query(`INSERT INTO solo_progress(user_id, game, earned, kit, reach) SELECT id, 'bus', 1420, '{"nerve":5,"arms":1,"shoes":1}', 6 FROM "User" WHERE "publicHandle" = $1`, [PEOPLE.active]);
  });
  // Blackout's second night (run.sh turns it on): a crowd that showed up today, straight into the tables, more for
  // some campuses than others. They are on both sides of a comparison, the event or not. The active player has picked
  // a side and their window is on; the new one has not.
  await step('a crowd', async () => {
    const campusDay = (at) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(at);
    const crowd = [41, 52, 23, 9].flatMap((n, side) => Array.from({ length: n }, (_, i) => ({ email: `lookcrowd${side}x${i}@rutgers.edu`, side })));
    const emails = crowd.map((c) => c.email);
    await db.query(`INSERT INTO "User"(id, email, status, "createdAt", "updatedAt") SELECT e, e, 'active', '2026-01-01', '2026-01-01' FROM unnest($1::text[]) e`, [emails]);
    await db.query(`INSERT INTO "Membership"(id, "tenantId", "userId", role, status, "createdAt", "updatedAt") SELECT 'm_' || id, $1, id, 'participant', 'active', '2026-01-01', '2026-01-01' FROM "User" WHERE email = ANY($2)`, [tenant, emails]);
    await db.query(`INSERT INTO active_days(tenant_id, day, user_id, first_at, last_at) SELECT $1, $2::date, id, now(), now() FROM "User" WHERE email = ANY($3)`, [tenant, campusDay(Date.now()), emails]);
    if (!(await db.query("SELECT to_regclass('blackout_sides') AS t")).rows[0].t) return; // the base may not have it yet
    const zones = (await get(active, '/api/v1/blackout')).sides.map((s) => s.zone);
    await db.query(
      `INSERT INTO blackout_sides(tenant_id, first_day, user_id, zone, at) SELECT $1, $2, u.id, c.zone, now() FROM unnest($3::text[], $4::text[]) c(email, zone) JOIN "User" u ON u.email = c.email`,
      [tenant, campusDay(Date.now() - 86400000), emails, crowd.map((c) => zones[c.side])],
    );
    await send(active, 'post', '/api/v1/blackout/side', { zone: zones[0] });
  });
  await step('an event', async () => {
    const cup = await send(staff, 'post', '/api/v1/staff/events', { title: 'Look Cup', description: 'The event the look check photographs.', format: 'leaderboard', entryKind: 'solo', gameId: 'quad', registrationOpensAt: day(-1), registrationClosesAt: day(7), startsAt: day(7), endsAt: day(8), prizes: [{ rank: 1, tickets: 100 }] });
    await send(staff, 'post', `/api/v1/staff/events/${cup.slug}/publish`, {});
    await send(active, 'post', `/api/v1/events/${cup.slug}/enter`, {});
    made['/events/[slug]'] = [cup.slug];
    made['/admin/events/[slug]'] = [cup.slug];
  });

  // ---- Two shops' deals (docs/SPONSORS.md §9.1): one ready to use, one on the cashier's screen ----
  // The placements are approved in the table: the desk wants a second admin, and there is one here. They are
  // moved to an event nobody opens, so the deals show under You and nowhere else.
  await step("shops' deals", async () => {
    for (const [name, kind, color, coupon, couponMinCents] of [['Look Burgers', 'burger', '#e5484d', '20% off', 1800], ['Look Boba', 'boba', '#b072ff', 'Free topping on any large drink', 700]]) {
      const shop = await send(staff, 'post', '/api/v1/staff/sponsors', { name, category: 'food' });
      await send(staff, 'post', `/api/v1/staff/sponsors/${shop.id}/look`, { kind, color });
      const offer = await send(staff, 'post', '/api/v1/staff/sponsor-placements', { sponsorId: shop.id, slot: 'game', text: 'Open after class.', link: 'https://shop.example.com', coupon, couponMinCents, startsAt: day(-1), endsAt: day(30) });
      await db.query(`UPDATE sponsor_placements SET status = 'approved', slot = 'event', event_slug = 'nowhere', reviewed_at = now(), reviewed_by_user_id = 'look_${PEOPLE.pal}' WHERE id = $1`, [offer.id]);
      const deal = await send(active, 'post', `/api/v1/slots/coupon/${offer.id}`, {});
      if (kind !== 'boba') continue;
      const used = await active.request.post(`${web}/api/v1/coupons/${deal.id}/activate`, { data: { screen: 'look'.repeat(8) } });
      if (used.status() === 404) continue; // a commit from before a deal could be activated
      if (used.status() !== 201) throw new Error(`activate: ${used.status()} ${(await used.text()).slice(0, 160)}`);
      // The pictures can take longer than half an hour: hold the screen open.
      await db.query("UPDATE sponsor_deal_uses SET active_until = now() + interval '3 hours'");
    }
  });

  await step('save and win back lines', async () => {
    const kinds = [{ kind: 'leaving', day: 'Wednesday, March 3' }, { kind: 'ended', day: 'Wednesday, March 3' }, { kind: 'unpaid' }, { kind: 'store_unpaid', name: 'the starter pack' }];
    for (const [i, data] of kinds.entries()) {
      const { rowCount } = await db.query("INSERT INTO notifications(id, user_id, type, data) SELECT $1, id, 'offer.back', $2 FROM \"User\" WHERE \"publicHandle\" = $3 ON CONFLICT DO NOTHING", [`lookw${i}`, JSON.stringify(data), PEOPLE.active]);
      if (rowCount !== 1) throw new Error('no such player');
    }
  });

  // The staff Money board: two payments, one after an offer, and a card the brain thought about.
  await step('money board', async () => {
    const move = (action, today, later) => ({ action, dropped: null, today, later, spread: 0, score: today + later });
    const thought = { policy: 'brain-2', action: 'plus_offer', situation: 'quiet', explored: false, choices: 2, moves: [move('plus_offer', 2.4, 6.1), move('none', 0, 7.2)], arm: 'brain', live: false };
    const who = 'FROM "User" WHERE "publicHandle" = $1 ON CONFLICT DO NOTHING';
    for (const [id, hours, action] of [['lookm1', 26, null], ['lookm2', 2, 'plus_offer']]) {
      await db.query(`INSERT INTO money_events(id, source, kind, ref, amount_cents, currency, at, tenant_id, user_id, decision_action, posted_at) SELECT $2, 'plus', 'paid', $2, 499, 'usd', now() - make_interval(hours => $3), $4, id, $5, now() ${who}`, [PEOPLE.pal, id, hours, tenant, action]);
    }
    const { rowCount } = await db.query(`INSERT INTO decisions(id, tenant_id, user_id, surface, policy, action, candidates, created_at, outcome, outcome_at) SELECT 'lookd1', $2, id, 'home', 'baseline-1', 'plus_offer', '[]', now() - interval '3 hours', 'acted', now() - interval '2 hours' ${who}`, [PEOPLE.pal, tenant]);
    if (rowCount !== 1) throw new Error('no such player');
    // The commit compared with may not keep thoughts yet; the decision itself is on its Growth page too.
    if ((await db.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'decisions' AND column_name = 'thought'")).rowCount) {
      await db.query("UPDATE decisions SET thought = $1 WHERE id = 'lookd1'", [JSON.stringify(thought)]);
    }
  });

  // A shop on a plan, with a settled month behind it: its own page, and what the Sponsors desk says it was told.
  await step('a shop on a plan', async () => {
    const token = 'look-check-shop-'.padEnd(43, 'x');
    const at = '2026-01-02T12:00:00Z';
    await db.query("INSERT INTO sponsors(id, name, category, created_by_user_id, art_kind, art_color) VALUES ('looks1', 'Look Pizza', 'food', 'look', 'pizza', '#e5484d')");
    await db.query("INSERT INTO sponsor_plans(id, sponsor_id, tenant_id, interval, status, stripe_subscription_id, amount_cents, currency, period_end, live_until, manage_hash, created_at, created_by_user_id, started_at, updated_at) VALUES ('lookp1', 'looks1', $1, 'month', 'active', 'sub_look', 4900, 'usd', '2099-03-12T15:00:00Z', '2099-03-12T15:00:00Z', $2, $3, 'look', $3, $3)", [tenant, createHash('sha256').update(token).digest('hex'), at]);
    // The commit compared with may not have the table yet.
    if ((await db.query("SELECT to_regclass('shop_proofs') AS t")).rows[0].t) {
      await db.query("INSERT INTO shop_proofs(sponsor_id, tenant_id, month, views, clicks, claimed, redeemed, visits, repeats, tapped, set_aside, at) VALUES ('looks1', $1, to_char(now() - interval '40 days', 'YYYY-MM'), 1204, 61, 38, 9, 31, 4, 22, '{\"staff\": 2}', now())", [tenant]);
    }
    // Costs made up for the picture: they are nobody's bills.
    if ((await db.query("SELECT to_regclass('shop_costs') AS t")).rows[0].t) {
      await db.query("INSERT INTO shop_costs(id, server, services, tags, help, dues, fee_bps, fee_cents, margin_bps, at) VALUES ('lookc1', 4000, 2000, 3000, 0, 1000, 290, 30, 2000, $1)", [at]);
    }
    made['/partners/plan/[token]'] = [token];
  });

  // The staff pages are photographed as the operator, who sees everything an admin does and the parts kept from them.
  await step('the operator', () => db.query(`UPDATE "Membership" m SET role = 'operator' FROM "User" u WHERE u.id = m."userId" AND u.email = $1 AND m."tenantId" = $2`, [`${PEOPLE.staff}@rutgers.edu`, tenant]));

  // ---- A shop's own page (docs/SPONSORS.md §14, §19): a plan that is paid, and a register that counts ----
  await step("a shop's plan", async () => {
    const shop = await send(staff, 'post', '/api/v1/staff/sponsors', { name: 'Look Bagels', category: 'food' });
    await send(staff, 'post', `/api/v1/staff/sponsors/${shop.id}/look`, { kind: 'bagel', color: '#2f9e6e' });
    const hash = createHash('sha256').update(SHOP_TOKEN).digest('hex');
    await db.query(
      `INSERT INTO sponsor_plans (id, sponsor_id, tenant_id, interval, status, stripe_subscription_id, amount_cents, currency, started_at, period_end, live_until, manage_hash, created_at, created_by_user_id, updated_at)
       SELECT 'look_plan', $1, $2, 'month', 'active', 'sub_look_bagels', 4900, 'usd', now(), $3::timestamp, $3::timestamp, $4, now(), created_by_user_id, now() FROM sponsors WHERE id = $1`,
      [shop.id, tenant, day(30), hash],
    );
    (made['/partners/plan/[token]'] ??= []).push(SHOP_TOKEN);
    const offer = await send(staff, 'post', '/api/v1/staff/sponsor-placements', { sponsorId: shop.id, slot: 'game', text: 'Open early.', link: 'https://shop.example.com', coupon: '20% off', couponMinCents: 1200, startsAt: day(-1), endsAt: day(30) });
    await db.query("INSERT INTO daily_counters (day, tenant_id, metric, key, n) VALUES ((now() AT TIME ZONE 'America/New_York')::date, $1, 'coupon_redeem', $2, 41)", [tenant, offer.id]);
    // Never read: its next look at Square is years away, and there is no Square set up here.
    await db.query(`INSERT INTO sponsor_registers (sponsor_id, tenant_id, kind, merchant_id, access_token, refresh_token, token_expires_at, discount_ids, connected_at, read_to, next_read_at) VALUES ($1, $2, 'square', 'look', 'none', 'none', now(), '{look}', now(), now(), now() + interval '9 years')`, [shop.id, tenant]);
    await db.query("INSERT INTO sponsor_register_sales (sponsor_id, order_id, tenant_id, day, cents) SELECT $1, 'look' || n, $2, (now() AT TIME ZONE 'America/New_York')::date, 2847 FROM generate_series(1, 18) n", [shop.id, tenant]);
  });

  // The API posts payments to the money ledger every five minutes: on one side of a comparison that fell before
  // the money board was photographed and on the other after it. Both shops' payments are posted here instead.
  await step("the shops' payments in the ledger", () =>
    db.query(
      `INSERT INTO money_events(id, source, kind, ref, amount_cents, currency, at, tenant_id, sponsor_id, posted_at)
       SELECT 'look' || pl.id, 'shop_plan', 'paid', pl.id || ':' || extract(epoch FROM pl.period_end)::bigint, pl.amount_cents, pl.currency, (pl.period_end - interval '1 month')::timestamp(3), pl.tenant_id, pl.sponsor_id, now()
       FROM sponsor_plans pl WHERE pl.status = 'active' AND pl.live_until = pl.period_end ON CONFLICT DO NOTHING`,
    ),
  );

  // What a club has on (docs/CLUBS.md): the active player's crew is a club staff checked, with tonight's event and a
  // later one, and another crew is asking to be. Straight into the tables, so the hours are the same on every run.
  await step("a club's events", async () => {
    // Made on both sides, so the pages a crew is on are compared with the same crews.
    await send(pal, 'post', '/api/v1/guilds', { name: 'Look House', tag: 'HOUSE', description: 'A house asking to be checked.', visibility: 'public' });
    if (!(await db.query("SELECT to_regclass('club_events') AS t")).rows[0].t) return; // the base may not have it yet
    await db.query("UPDATE guilds SET kind = 'club' WHERE slug = 'look-crew' AND tenant_id = $1", [tenant]);
    for (const [id, days, hour, title, place, picture] of [
      ['look_ev1', 0, '23:59', 'Dumpling night', 'The courtyard', 'food'],
      ['look_ev2', 2, '19:30', 'Open mic, bring a friend', 'Student center, room 120', 'music'],
      ['look_ev3', 2, '20:00', 'Chess on the lawn', 'Front lawn', 'games'],
      ['look_ev4', 5, '18:00', 'Five a side', 'The turf field', 'sport'],
    ]) {
      await db.query(
        `INSERT INTO club_events(id, tenant_id, guild_id, created_by_user_id, title, place, starts_at, picture, created_at)
         SELECT $1, $2, g.id, g.created_by_user_id, $3, $4, (((now() AT TIME ZONE 'America/New_York')::date + $5::int + $6::time) AT TIME ZONE 'America/New_York') AT TIME ZONE 'UTC', $7, now() FROM guilds g WHERE g.slug = 'look-crew' AND g.tenant_id = $2`,
        [id, tenant, title, place, days, hour, picture],
      );
    }
    await db.query("INSERT INTO club_replies(event_id, user_id, at) SELECT 'look_ev1', id, now() FROM \"User\" WHERE email LIKE 'lookcrowd1x%@rutgers.edu'");
    await send(active, 'put', '/api/v1/clubs/events/look_ev2/going', { going: true });
    await send(pal, 'post', '/api/v1/clubs/look-house/ask', { kind: 'house' });
  });

  // Enough players on three games for the arcade's row of them (docs/CLUBS.md).
  await step('games played this week', () =>
    db.query(
      `INSERT INTO campus_days(tenant_id, game_id, day, user_id) SELECT $1, g.id, (now() AT TIME ZONE 'America/New_York')::date, u.id FROM (VALUES ('squirrels', 'lookcrowd1x%'), ('list', 'lookcrowd0x%'), ('daily', 'lookcrowd2x%')) g(id, who) JOIN "User" u ON u.email LIKE g.who ON CONFLICT DO NOTHING`,
      [tenant],
    ),
  );

  // Passing on for three players, and two of them passed: one yesterday too. The iPhone app's pictures use it as well.
  await step('passing', async () => {
    for (const player of [active, pal, staff]) await send(player, 'post', '/api/v1/passing', {});
    for (const [who, ago] of [[PEOPLE.pal, 0], [PEOPLE.pal, 1], [PEOPLE.staff, 0]]) {
      const [low, high] = [`look_${PEOPLE.active}`, `look_${who}`].sort();
      await db.query("INSERT INTO passes(tenant_id, low_user_id, high_user_id, day, source, shown_at) VALUES ($1, $2, $3, ((now() AT TIME ZONE 'America/New_York')::date - $4::int)::text, 'beacon', now() - interval '1 hour')", [tenant, low, high, ago]);
    }
  });

  // Three roommates in the middle of their week (docs/HOUSEHOLD.md): a chore done, one with its photo, things
  // bought, costs to settle and jars part empty. Asking, moving in and ticking ring bells and pay tickets, which
  // every other screen would show, so the bells are taken down again and the chore is ticked in the table.
  await step('a household', async () => {
    const home = '/api/v1/household';
    for (const handle of [PEOPLE.pal, PEOPLE.staff]) await send(active, 'post', `${home}/invites`, { handle });
    for (const player of [pal, staff]) {
      const { invites } = await get(player, home);
      await send(player, 'post', `${home}/invitations/${invites[0].id}`, {});
    }
    const { home: at } = await send(active, 'post', `${home}/list`, {});
    const turn = (common) => at.list.turns.find((t) => t.common === common).id;
    await db.query("UPDATE household_turns SET done_at = now(), user_id = $2 WHERE id = $1", [turn('floors'), `look_${PEOPLE.pal}`]);
    await db.query('INSERT INTO household_helpers(turn_id, user_id) VALUES ($1, $2), ($1, $3)', [turn('floors'), `look_${PEOPLE.pal}`, `look_${PEOPLE.active}`]);
    await db.query('UPDATE household_turns SET user_id = $2 WHERE id = $1', [turn('dishes'), `look_${PEOPLE.active}`]);
    await db.query('UPDATE household_turns SET user_id = $2 WHERE id = $1', [turn('trash'), `look_${PEOPLE.pal}`]);
    await send(active, 'put', `${home}/turns/${turn('dishes')}/photo`, { jpeg: CHORE_PHOTO });
    for (const name of ['Oat milk', 'Oat milk', 'Eggs', 'Rice', 'Dish soap']) {
      const { home: now } = await send(active, 'post', `${home}/groceries`, { name });
      if (name === 'Oat milk' || name === 'Eggs') await send(active, 'put', `${home}/groceries/${now.groceries.open.find((g) => g.name === name).id}`, { got: true });
    }
    for (const [jar, cents] of [['food', 30000], ['bills', 12000]]) await send(active, 'put', `${home}/jars/${jar}`, { cents });
    const all = [PEOPLE.active, PEOPLE.pal, PEOPLE.staff];
    for (const [i, [what, jar, cents, paidBy]] of [['Internet', 'bills', 6000, PEOPLE.active], ['Groceries', 'food', 8450, PEOPLE.pal], ['Pizza', 'fun', 2700, PEOPLE.staff]].entries()) {
      await send(active, 'post', `${home}/costs`, { what, jar, cents, paidBy, for: all, key: `lookcost${i}` });
    }
    const { mine } = await get(active, `${home}/room`);
    for (const piece of mine.filter((i) => i.kind === 'furniture').slice(0, 4)) await send(active, 'put', `${home}/room/${piece.id}`, {});
    await db.query("DELETE FROM notifications WHERE type LIKE 'household.%'");
  });

  await pal.close();
  return { contexts: { new: fresh, active, staff }, failed, made, signUp: (handle) => signIn(handle, false) };
}
