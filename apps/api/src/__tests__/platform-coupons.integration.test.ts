// Sponsor coupons and the monthly sponsor report (docs/SPONSORS.md §9, §10): one code per player per
// offer, single-use redemption enforced by the database, and a report that is exactly the day counters.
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
const redeem = (p: Player, code: string, key: string | null) =>
  call<platform.RedeemResponse>(world, p, 'POST', '/api/v1/staff/coupons/redeem', { code }, key === null ? {} : { 'idempotency-key': key });
const report = (p: Player) => call<platform.SponsorReportResponse>(world, p, 'GET', '/api/v1/staff/sponsor-report?months=2');
const counter = async (metric: string, key: string): Promise<number> =>
  (await prisma.dailyCounter.aggregate({ where: { metric, key }, _sum: { n: true } }))._sum.n ?? 0;

/** A live placement with a coupon offer: dean writes it, rosa approves it. */
async function offer(over: Record<string, unknown> = {}): Promise<string> {
  const sponsor = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Hansel n Griddle', category: 'food' });
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
    sponsorId: sponsor.body.id, slot: 'game', text: 'Pancakes after class.', link: 'https://griddle.example.com', coupon: 'Free syrup with any stack',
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

describe('claiming a code', () => {
  it('one code per player per offer, never the same across players; a load-test account claims but adds nothing', async () => {
    const id = await offer();
    const line = await call<platform.SlotResponse>(world, ana, 'POST', '/api/v1/slots/game', {});
    expect(line.body.line).toMatchObject({ kind: 'sponsor', id, coupon: 'Free syrup with any stack' });

    const first = await claim(ana, id);
    expect(first.status).toBe(201);
    expect(first.body.code).toMatch(/^[A-HJKMNP-TV-Z2-9]{5}-[A-HJKMNP-TV-Z2-9]{5}$/);
    expect(first.body).toMatchObject({ sponsor: 'Hansel n Griddle', offer: 'Free syrup with any stack', redeemedAt: null });
    const again = await claim(ana, id);
    expect(again.status).toBe(200);
    expect(again.body.code).toBe(first.body.code);
    // Two taps at once still make one code.
    const racing = await Promise.all([claim(dean, id), claim(dean, id), claim(dean, id)]);
    expect(new Set(racing.map((r) => r.body.code)).size).toBe(1);
    expect(racing.map((r) => r.body.code)).not.toContain(first.body.code);

    const bot = await signIn(world, 'loadbot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    expect((await claim(bot, id)).status).toBe(201);

    expect(await prisma.sponsorCouponCode.count({ where: { placementId: id } })).toBe(3);
    expect(await counter('coupon_claim', id)).toBe(2);
    const mine = await call<platform.CouponsResponse>(world, ana, 'GET', '/api/v1/coupons');
    expect(mine.body.coupons.map((c) => c.code)).toEqual([first.body.code]);
  });

  it('needs an account, a live placement and an offer', async () => {
    const id = await offer();
    expect((await claim(null, id)).status).toBe(401);
    const plain = await offer({ coupon: undefined });
    expect((await claim(ana, plain)).status).toBe(404);
    world.clock.now = Date.parse(at(24 * 7 + 1));
    expect((await claim(ana, id)).status).toBe(404);
  });

  it('refuses an offer that is too short or names a banned category', async () => {
    const sponsor = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Griddle', category: 'food' });
    const base = { sponsorId: sponsor.body.id, slot: 'game', text: 'Pancakes.', link: 'https://griddle.example.com', startsAt: at(-1), endsAt: at(24) };
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { ...base, coupon: 'ok' })).status).toBe(422);
    // Too long is refused, never cut short, even when collapsing its spaces would bring the first 81 under.
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { ...base, coupon: `Free  ${'a'.repeat(76)}` })).status).toBe(422);
    expect((await call(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { ...base, coupon: 'Free beer with a stack' })).status).toBe(422);
  });
});

describe('redeeming a code', () => {
  it('under 50 concurrent attempts a code redeems exactly once, and counts once', async () => {
    const id = await offer();
    const { code } = (await claim(ana, id)).body;
    const attempts = await Promise.all(Array.from({ length: 50 }, (_, i) => redeem(dean, code, `try-${i}`)));
    const won = attempts.filter((r) => r.status === 200);
    expect(won).toHaveLength(1);
    expect(attempts.filter((r) => r.status === 409)).toHaveLength(49);
    expect(await counter('coupon_redeem', id)).toBe(1);

    // The winner's retry is the same answer; anyone else's is a conflict.
    const winner = attempts.findIndex((r) => r.status === 200);
    const replay = await redeem(dean, code, `try-${winner}`);
    expect(replay.status).toBe(200);
    expect(replay.body.redeemedAt).toBe(won[0]?.body.redeemedAt);
    expect((await redeem(rosa, code, 'fresh')).status).toBe(409);
    expect(await counter('coupon_redeem', id)).toBe(1);
    const row = await prisma.sponsorCouponCode.findUniqueOrThrow({ where: { code } });
    expect(row).toMatchObject({ redeemedByUserId: dean.userId, redeemKey: `try-${winner}` });
  });

  it('admins only, an Idempotency-Key, a real code, and before it expires', async () => {
    const id = await offer();
    const { code } = (await claim(ana, id)).body;
    const mona = await signIn(world, 'mona');
    await promote(mona, 'moderator');
    expect((await redeem(ana, code, 'k')).status).toBe(403);
    expect((await redeem(mona, code, 'k')).status).toBe(403);
    expect((await redeem(dean, code, null)).status).toBe(400);
    expect((await redeem(dean, 'ZZZZZ-ZZZZZ', 'k')).status).toBe(404);
    expect((await redeem(dean, 'not a code', 'k')).status).toBe(422);
    world.clock.now = Date.parse(at(24 * 7 + 24 * 14 + 1));
    expect((await redeem(dean, code.toLowerCase(), 'k')).status).toBe(409);
    expect(await counter('coupon_redeem', id)).toBe(0);
  });

  it('the database refuses a second redemption whatever the app does', async () => {
    const id = await offer();
    const { code } = (await claim(ana, id)).body;
    expect((await redeem(dean, code, 'once')).status).toBe(200);
    const again = await prisma.$executeRaw`UPDATE sponsor_coupon_codes SET redeemed_at = now(), redeem_key = 'twice', redeemed_by_user_id = 'x' WHERE code = ${code} AND redeemed_at IS NULL`;
    expect(again).toBe(0);
    await expect(prisma.$executeRaw`UPDATE sponsor_coupon_codes SET redeem_key = NULL WHERE code = ${code}`).rejects.toThrow(/sponsor_coupon_codes_redeemed_check/);
  });

  it('codes are deleted by the timed pass 90 days after the redeem window, and the counts stay', async () => {
    const old = await offer({ endsAt: at(2) });
    await claim(ana, old);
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
    expect(await counter('coupon_claim', old)).toBe(1);
  });
});

describe('the monthly report', () => {
  it('equals the raw day counters, month by month, across a month boundary in campus time', async () => {
    const id = await offer();
    // 23:30 Dec 31 in New Brunswick, 04:30 Jan 1 in UTC: December's at this campus.
    await call(world, ana, 'POST', '/api/v1/slots/game', {});
    expect((await world.app.inject({ method: 'GET', url: `/api/v1/slots/go/${id}`, headers: { host: 'afterclass.localhost', cookie: ana.cookie } })).statusCode).toBe(302);
    const { code } = (await claim(ana, id)).body;
    // 00:30 Jan 1 in New Brunswick: January's.
    world.clock.now = Date.parse(at(1));
    await call(world, dean, 'POST', '/api/v1/slots/game', {});
    await claim(dean, id);
    expect((await redeem(rosa, code, 'r1')).status).toBe(200);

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
      { month: '2027-01', sponsor: { id: expect.any(String), name: 'Hansel n Griddle' }, views: 1, clicks: 0, claimed: 1, redeemed: 1, visits: 0, repeats: 0 },
      { month: '2026-12', sponsor: { id: expect.any(String), name: 'Hansel n Griddle' }, views: 1, clicks: 1, claimed: 1, redeemed: 0, visits: 0, repeats: 0 },
    ]);

    const csv = await world.app.inject({ method: 'GET', url: '/api/v1/staff/sponsor-report?months=2&format=csv', headers: { host: 'afterclass.localhost', cookie: dean.cookie } });
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.body.split('\r\n').slice(1, 3).map((l) => l.split(',').slice(3).join(','))).toEqual(['1,0,1,1,0,0', '1,1,1,0,0,0']);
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
