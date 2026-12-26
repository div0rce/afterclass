// Shops' deals and the monthly sponsor report (docs/SPONSORS.md §9, §10): one deal per player per offer, how
// often it is used held by the database, and a report that is exactly the day counters.
import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { call, makeWorld, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

// 23:30 on New Year's Eve in New Brunswick, already 2027 in UTC.
const NOW = '2027-01-01T04:30:00.000Z';
const HOUR = 3600_000;

let world: World;
let ana: Player;
let dean: Player;
let rosa: Player;

const at = (offsetHours: number): string => new Date(Date.parse(NOW) + offsetHours * HOUR).toISOString();
const claim = (p: Player | null, id: string) => call<platform.PlayerCoupon>(world, p, 'POST', `/api/v1/slots/coupon/${id}`, {});
const SCREEN = 'a1'.repeat(16);
const activate = (p: Player | null, id: string, screen: string = SCREEN) => call<platform.ActivateResponse>(world, p, 'POST', `/api/v1/coupons/${id}/activate`, { screen });
const screenOf = (p: Player | null, id: string, screen: string = SCREEN) => call<platform.ScreenResponse>(world, p, 'GET', `/api/v1/coupons/${id}/screen?screen=${screen}`);
const mine = async (p: Player) => (await call<platform.CouponsResponse>(world, p, 'GET', '/api/v1/coupons')).body.coupons;
const setEvery = async (p: Player, every: unknown) => call(world, p, 'POST', `/api/v1/staff/sponsors/${(await prisma.sponsor.findFirstOrThrow()).id}/deal`, { every });
const report = (p: Player) => call<platform.SponsorReportResponse>(world, p, 'GET', '/api/v1/staff/sponsor-report?months=2');
const counter = async (metric: string, key: string): Promise<number> =>
  (await prisma.dailyCounter.aggregate({ where: { metric, key }, _sum: { n: true } }))._sum.n ?? 0;

/** A live placement with a coupon offer: dean writes it, rosa approves it. */
async function offer(over: Record<string, unknown> = {}): Promise<string> {
  const sponsor = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Hansel n Griddle', category: 'food' });
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
    sponsorId: sponsor.body.id, slot: 'game', text: 'Pancakes after class.', link: 'https://griddle.example.com', coupon: 'Free syrup with any stack', couponMinCents: 1800,
    startsAt: at(-1), endsAt: at(24 * 7), ...over,
  });
  expect(made.status).toBe(201);
  expect((await call(world, rosa, 'POST', `/api/v1/staff/sponsor-placements/${made.body.id}/approve`, {})).status).toBe(200);
  return made.body.id;
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 400 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  dean = await signIn(world, 'dean');
  rosa = await signIn(world, 'rosa');
  await promote(dean, 'admin');
  await promote(rosa, 'admin');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('taking a deal', () => {
  it('one deal per player per offer, with no code on it anywhere; a load-test account claims but adds nothing', async () => {
    const id = await offer();
    const line = await call<platform.SlotResponse>(world, ana, 'POST', '/api/v1/slots/game', {});
    expect(line.body.line).toMatchObject({ kind: 'sponsor', id, coupon: 'Free syrup with any stack, $18 or more' });

    const first = await claim(ana, id);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ sponsor: 'Hansel n Griddle', offer: 'Free syrup with any stack', every: 'week', state: 'ready', activeMs: 0, againOn: null, look: { kind: 'shop', logo: null } });
    const kept = await prisma.sponsorCouponCode.findFirstOrThrow({ where: { userId: ana.userId } });
    expect(first.raw).not.toContain(kept.code);
    const again = await claim(ana, id);
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    // Two taps at once still make one deal.
    const racing = await Promise.all([claim(dean, id), claim(dean, id), claim(dean, id)]);
    expect(new Set(racing.map((r) => r.body.id)).size).toBe(1);
    expect(racing.map((r) => r.body.id)).not.toContain(first.body.id);

    const bot = await signIn(world, 'loadbot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    expect((await claim(bot, id)).status).toBe(201);

    expect(await prisma.sponsorCouponCode.count({ where: { placementId: id } })).toBe(3);
    expect(await counter('coupon_claim', id)).toBe(2);
    expect((await mine(ana)).map((c) => c.id)).toEqual([first.body.id]);
  });

  it('needs an account, a live placement and an offer', async () => {
    const id = await offer();
    expect((await claim(null, id)).status).toBe(401);
    const plain = await offer({ coupon: undefined, couponMinCents: undefined });
    expect((await claim(ana, plain)).status).toBe(404);
    world.clock.now = Date.parse(at(24 * 7 + 1));
    expect((await claim(ana, id)).status).toBe(404);
  });

  it('refuses an offer that is too short or names a banned category', async () => {
    const sponsor = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Griddle', category: 'food' });
    const base = { sponsorId: sponsor.body.id, slot: 'game', text: 'Pancakes.', link: 'https://griddle.example.com', startsAt: at(-1), endsAt: at(24) };
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { ...base, coupon: 'ok', couponMinCents: 1800 })).status).toBe(422);
    // Too long is refused, never cut short, even when collapsing its spaces would bring the first 81 under.
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { ...base, coupon: `Free  ${'a'.repeat(76)}` })).status).toBe(422);
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { ...base, coupon: 'Free beer with a stack', couponMinCents: 1800 })).status).toBe(422);
  });
});

describe('activating a deal', () => {
  it('under 50 concurrent requests is used exactly once, counts once, and one screen has it', async () => {
    const id = await offer();
    const deal = (await claim(ana, id)).body;
    const all = await Promise.all(Array.from({ length: 50 }, (_, i) => activate(ana, deal.id, `${'b2'.repeat(12)}${String(i).padStart(2, '0')}`)));
    expect(all.filter((r) => r.status === 201)).toHaveLength(1);
    expect(all.filter((r) => r.status === 200)).toHaveLength(49);
    expect(await prisma.sponsorDealUse.count()).toBe(1);
    expect(await counter('coupon_redeem', id)).toBe(1);
    const here = await Promise.all(Array.from({ length: 50 }, (_, i) => screenOf(ana, deal.id, `${'b2'.repeat(12)}${String(i).padStart(2, '0')}`)));
    expect(here.filter((r) => r.body.here)).toHaveLength(1);
  });

  it('lasts 30 minutes by the server, keeps its end through a reload, and moves to the last screen that asked', async () => {
    const deal = (await claim(ana, await offer())).body;
    const first = await activate(ana, deal.id);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ started: true, coupon: { state: 'active', activeMs: 30 * 60_000, againOn: '2027-01-04' } });
    world.clock.now += 10 * 60_000;
    const other = 'c3'.repeat(16);
    expect((await activate(ana, deal.id, other)).body).toMatchObject({ started: false, coupon: { state: 'active', activeMs: 20 * 60_000 } });
    expect((await screenOf(ana, deal.id)).body).toEqual({ here: false, activeMs: 20 * 60_000 });
    expect((await screenOf(ana, deal.id, other)).body).toEqual({ here: true, activeMs: 20 * 60_000 });
    world.clock.now += 20 * 60_000;
    expect((await screenOf(ana, deal.id, other)).body).toEqual({ here: false, activeMs: 0 });
    expect((await activate(ana, deal.id)).status).toBe(409);
    expect(await mine(ana)).toMatchObject([{ state: 'used', activeMs: 0, againOn: '2027-01-04' }]);
  });

  it('is once a week from Monday at the campus until staff say what the owner chose', async () => {
    const id = await offer({ endsAt: at(24 * 60) });
    const deal = (await claim(ana, id)).body;
    expect((await activate(ana, deal.id)).status).toBe(201);
    // Sunday 23:30 in New Brunswick, already Monday in UTC: still the same week.
    world.clock.now = Date.parse('2027-01-04T04:30:00.000Z');
    expect((await activate(ana, deal.id)).status).toBe(409);
    world.clock.now = Date.parse('2027-01-04T05:01:00.000Z');
    expect(await mine(ana)).toMatchObject([{ state: 'ready' }]);
    expect((await activate(ana, deal.id)).status).toBe(201);
    expect(await counter('coupon_redeem', id)).toBe(2);

    expect((await setEvery(ana, 'day')).status).toBe(403);
    expect((await setEvery(dean, 'hourly')).status).toBe(422);
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsors/nope/deal', { every: 'day' })).status).toBe(404);
    expect((await setEvery(dean, 'day')).status).toBe(200);
    expect(await prisma.staffAction.count({ where: { action: 'sponsor.deal' } })).toBe(1);
    world.clock.now += 24 * HOUR;
    expect((await activate(ana, deal.id)).status).toBe(201);
    expect((await setEvery(dean, 'once')).status).toBe(200);
    world.clock.now += 24 * HOUR;
    expect((await activate(ana, deal.id)).status).toBe(201);
    world.clock.now += 40 * 24 * HOUR;
    expect((await activate(ana, deal.id)).status).toBe(409);
    expect(await mine(ana)).toMatchObject([{ every: 'once', state: 'used', againOn: null }]);
  });

  it("is one use for the shop, whichever of its offers: a second placement does not double it", async () => {
    const id = await offer();
    const { id: second } = await prisma.sponsorPlacement.create({
      data: { ...(await prisma.sponsorPlacement.findUniqueOrThrow({ where: { id } })), id: 'the_second_one', slot: 'feed' }, select: { id: true },
    });
    const [one, two] = [(await claim(ana, id)).body, (await claim(ana, second)).body];
    const both = await Promise.all([activate(ana, one.id), activate(ana, two.id)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    // Someone else's week is their own.
    expect((await activate(dean, (await claim(dean, id)).body.id)).status).toBe(201);
  });

  it('has no limit for an Afterclass+ member, one at a time, unless the owner capped members', async () => {
    const id = await offer();
    const deal = (await claim(ana, id)).body;
    await prisma.plusSubscription.create({
      data: { id: 'sub_ana', userId: ana.userId, customerId: 'cus_ana', status: 'active', currentPeriodStart: new Date(NOW), currentPeriodEnd: new Date(at(24 * 30)), cancelAtPeriodEnd: false },
    });
    expect(await mine(ana)).toMatchObject([{ every: 'any', state: 'ready' }]);
    // Twenty taps at once are one use, and the next one can start when its half hour ends.
    const taps = await Promise.all(Array.from({ length: 20 }, () => activate(ana, deal.id)));
    expect(taps.filter((r) => r.status === 201)).toHaveLength(1);
    expect(taps.filter((r) => r.status === 200)).toHaveLength(19);
    for (let n = 2; n <= 4; n += 1) {
      world.clock.now += 30 * 60_000;
      expect((await activate(ana, deal.id)).status).toBe(201);
      expect(await prisma.sponsorDealUse.count()).toBe(n);
    }
    expect(await counter('coupon_redeem', id)).toBe(4);

    const { id: sponsorId } = await prisma.sponsor.findFirstOrThrow();
    const cap = (everyPlus: unknown) => call(world, dean, 'POST', `/api/v1/staff/sponsors/${sponsorId}/deal`, { every: 'week', everyPlus });
    expect((await cap('hourly')).status).toBe(422);
    expect((await cap('day')).body).toEqual({ every: 'week', everyPlus: 'day' });
    world.clock.now += 30 * 60_000;
    expect((await activate(ana, deal.id)).status).toBe(201);
    world.clock.now += 30 * 60_000;
    expect((await activate(ana, deal.id)).status).toBe(409);
  });

  it("runs one at a time for a player: a second shop's deal waits for the first one's end, also when both start at once", async () => {
    const deals = [(await claim(ana, await offer())).body, (await claim(ana, await offer({ slot: 'feed' }))).body];
    const both = await Promise.all(deals.map((d) => activate(ana, d.id)));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const waiting = deals[both.findIndex((r) => r.status === 409)]!;
    expect((await mine(ana)).find((c) => c.id === waiting.id)).toMatchObject({ state: 'ready' });
    world.clock.now += 30 * 60_000;
    expect((await activate(ana, waiting.id)).status).toBe(201);
  });

  it("is the player's own, needs a screen, and a load-test account adds nothing", async () => {
    const id = await offer();
    const deal = (await claim(ana, id)).body;
    expect((await activate(null, deal.id)).status).toBe(401);
    expect((await activate(dean, deal.id)).status).toBe(404);
    expect((await screenOf(dean, deal.id)).status).toBe(404);
    expect((await activate(ana, 'nope')).status).toBe(404);
    expect((await activate(ana, deal.id, 'short')).status).toBe(422);
    const bot = await signIn(world, 'loadbot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    expect((await activate(bot, (await claim(bot, id)).body.id)).status).toBe(201);
    expect(await counter('coupon_redeem', id)).toBe(0);
  });

  it('after the offer ends, honors a deal that was never used for 14 days, and no more of one that was', async () => {
    const id = await offer();
    const [saved, spent] = [(await claim(ana, id)).body, (await claim(dean, id)).body];
    expect((await activate(dean, spent.id)).status).toBe(201);
    world.clock.now = Date.parse(at(24 * 7 + 24 * 13));
    expect((await activate(dean, spent.id)).status).toBe(409);
    expect((await activate(ana, saved.id)).status).toBe(201);
    world.clock.now = Date.parse(at(24 * 7 + 24 * 14 + 1));
    expect(await mine(ana)).toMatchObject([{ state: 'over' }]);
  });

  it('the upgrade keeps a deal staff redeemed by hand as used: not good again once its offer is over, and not counted twice', async () => {
    const id = await offer();
    const [byHand, saved] = [(await claim(ana, id)).body, (await claim(dean, id)).body];
    await prisma.sponsorCouponCode.update({ where: { id: byHand.id }, data: { redeemedAt: new Date(at(1)), redeemedByUserId: rosa.userId, redeemKey: 'by-hand-1' } });
    const counted = await counter('coupon_redeem', id);
    // The migration's own statement, over the rows an older version left.
    const sql = readFileSync(new URL('../../../../packages/db/prisma/migrations/20270223090000_deal_uses/migration.sql', import.meta.url), 'utf8');
    await prisma.$executeRawUnsafe(sql.slice(sql.indexOf('INSERT INTO "sponsor_deal_uses"')));
    expect(await prisma.sponsorDealUse.findMany({ select: { codeId: true, userId: true, period: true } })).toEqual([{ codeId: byHand.id, userId: ana.userId, period: `once:${id}` }]);
    expect(await counter('coupon_redeem', id)).toBe(counted);
    world.clock.now = Date.parse(at(24 * 8));
    expect(await mine(ana)).toMatchObject([{ state: 'over' }]);
    expect((await activate(ana, byHand.id)).status).toBe(409);
    expect((await activate(dean, saved.id)).status).toBe(201);
  });

  it('carries the least to spend from the desk to every place the offer is read', async () => {
    const make = async (extra: Record<string, unknown>) => {
      const { id: sponsorId } = await prisma.sponsor.findFirstOrThrow();
      return call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
        sponsorId, slot: 'game', text: 'Pancakes after class.', link: 'https://griddle.example.com/menu', startsAt: at(-1), endsAt: at(24), ...extra,
      });
    };
    await prisma.sponsorPlacement.update({ where: { id: await offer() }, data: { status: 'ended' } });
    for (const couponMinCents of [undefined, null, 99, 50_001, 18.5, '1800']) expect((await make({ coupon: '20% off', couponMinCents })).status).toBe(422);
    expect((await make({ couponMinCents: 1800 })).status).toBe(422);
    const { body } = await make({ coupon: '20% off', couponMinCents: 1800 });
    expect((await call(world, rosa, 'POST', `/api/v1/staff/sponsor-placements/${body.id}/approve`, {})).status).toBe(200);
    expect((await call<platform.SlotResponse>(world, ana, 'POST', '/api/v1/slots/game', {})).body.line).toMatchObject({ coupon: '20% off, $18 or more' });
    expect((await claim(ana, body.id)).body).toMatchObject({ offer: '20% off', minCents: 1800 });
    await expect(prisma.sponsorPlacement.update({ where: { id: body.id }, data: { coupon: null } })).rejects.toThrow(/sponsor_placements_coupon_min_check/);
  });

  it('the database refuses a second use in a period whatever the app does', async () => {
    const deal = (await claim(ana, await offer())).body;
    expect((await activate(ana, deal.id)).status).toBe(201);
    const row = { ...(await prisma.sponsorDealUse.findFirstOrThrow()), id: 'another' };
    await expect(prisma.sponsorDealUse.create({ data: row })).rejects.toThrow(/Unique constraint/);
    await expect(prisma.$executeRaw`UPDATE sponsors SET deal_every = 'always'`).rejects.toThrow(/sponsors_deal_every_check/);
  });

  it('nobody marks a deal used by hand any more', async () => {
    const res = await call(world, dean, 'POST', '/api/v1/staff/coupons/redeem', { code: 'ABCDE-23456' }, { 'idempotency-key': 'k' });
    expect(res.status).toBe(404);
  });

  it('deals and their uses are deleted by the timed pass 90 days after their last day, and the counts stay', async () => {
    const old = await offer({ endsAt: at(2) });
    expect((await activate(ana, (await claim(ana, old)).body.id)).status).toBe(201);
    const fresh = await offer({ endsAt: at(24 * 400) });
    await claim(ana, fresh);
    // One minute short of 104 days, the timed pass keeps it; past that, it deletes it with no claim needed.
    world.clock.now = Date.parse(at(2 + 24 * (14 + 90))) - 60_000;
    await world.app.runEvents?.();
    expect(await prisma.sponsorCouponCode.count({ where: { placementId: old } })).toBe(1);
    world.clock.now = Date.parse(at(2 + 24 * (14 + 90) + 1));
    await world.app.runEvents?.();
    expect(await prisma.sponsorCouponCode.count({ where: { placementId: old } })).toBe(0);
    expect(await prisma.sponsorCouponCode.count({ where: { placementId: fresh } })).toBe(1);
    expect(await prisma.sponsorDealUse.count()).toBe(0);
    expect(await counter('coupon_claim', old)).toBe(1);
  });
});

describe('the monthly report', () => {
  it('equals the raw day counters, month by month, across a month boundary in campus time', async () => {
    const id = await offer();
    // 23:30 Dec 31 in New Brunswick, 04:30 Jan 1 in UTC: December's at this campus.
    await call(world, ana, 'POST', '/api/v1/slots/game', {});
    expect((await world.app.inject({ method: 'GET', url: `/api/v1/slots/go/${id}`, headers: { host: 'afterclass.localhost', cookie: ana.cookie } })).statusCode).toBe(302);
    const deal = (await claim(ana, id)).body;
    // 00:30 Jan 1 in New Brunswick: January's.
    world.clock.now = Date.parse(at(1));
    await call(world, dean, 'POST', '/api/v1/slots/game', {});
    await claim(dean, id);
    expect((await activate(ana, deal.id)).status).toBe(201);

    const raw = await prisma.$queryRaw<Array<{ month: string; metric: string; n: number }>>`
      SELECT to_char(day, 'YYYY-MM') AS month, metric, sum(n)::int AS n FROM daily_counters WHERE key = ${id} GROUP BY 1, 2`;
    const sum = (month: string, metric: string): number => raw.find((r) => r.month === month && r.metric === metric)?.n ?? 0;

    const res = await report(dean);
    expect(res.status).toBe(200);
    expect(res.body.since).toBe('2026-12-01');
    expect(res.body.rows.map((r) => r.month)).toEqual(['2027-01', '2026-12']);
    for (const row of res.body.rows) {
      expect(row).toMatchObject({
        views: sum(row.month, 'sponsor_view'), clicks: sum(row.month, 'sponsor_click'), claimed: sum(row.month, 'coupon_claim'), redeemed: sum(row.month, 'coupon_redeem'), visits: sum(row.month, 'drop_visit'), repeats: sum(row.month, 'drop_repeat'),
      });
    }
    expect(res.body.rows).toEqual([
      { month: '2027-01', sponsor: { id: expect.any(String), name: 'Hansel n Griddle' }, views: 1, clicks: 0, claimed: 1, redeemed: 1, visits: 0, repeats: 0, sales: null },
      { month: '2026-12', sponsor: { id: expect.any(String), name: 'Hansel n Griddle' }, views: 1, clicks: 1, claimed: 1, redeemed: 0, visits: 0, repeats: 0, sales: null },
    ]);

    const csv = await world.app.inject({ method: 'GET', url: '/api/v1/staff/sponsor-report?months=2&format=csv', headers: { host: 'afterclass.localhost', cookie: dean.cookie } });
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.body.split('\r\n').slice(1, 3).map((l) => l.split(',').slice(3).join(','))).toEqual(['1,0,1,1,0,0,,,', '1,1,1,0,0,0,,,']);
    expect((await report(ana)).status).toBe(403);
  });

  it('leaves out load-test accounts, and shows a campus admin only placements their campus can see', async () => {
    const id = await offer();
    const bot = await signIn(world, 'loadbot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await call(world, bot, 'POST', '/api/v1/slots/game', {});
    await claim(bot, id);
    // Another campus's placement, counted straight into daily_counters.
    const other = await prisma.sponsorPlacement.create({
      data: { sponsorId: (await prisma.sponsor.findFirstOrThrow()).id, tenantId: 'ten_elsewhere', slot: 'game', text: 'x', link: 'https://x.example.com', startsAt: new Date(at(-1)), endsAt: new Date(at(1)), createdByUserId: 'op' },
    });
    await prisma.dailyCounter.create({ data: { day: new Date('2027-01-01'), tenantId: 'ten_elsewhere', metric: 'sponsor_view', key: other.id, n: 5 } });
    const rows = (await report(dean)).body.rows;
    expect(rows).toEqual([]);
  });
});
