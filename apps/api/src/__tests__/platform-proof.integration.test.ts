// A shop's monthly proof, end to end (ADR-0041, docs/SPONSORS.md §16): counted through the real routes,
// written once the month has settled, with what was not a customer left out; never changed afterwards;
// seen by the shop on its own page as counts and by staff with the reasons.
import { createHash } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { createProofPass } from '../platform/proof.js';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

/** Noon in New Brunswick on February 26. */
const NOW = '2027-02-26T17:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ITEM = 'proof-pin';
const TOKEN = 'p'.repeat(43);

let world: World;
let dean: Player;
let rosa: Player;
let ana: Player;
let ben: Player;

const at = (ms: number): Date => new Date(Date.parse(NOW) + ms);
const go = (iso: string): void => { world.clock.now = Date.parse(iso); };
const warned: string[] = [];
const pass = (): Promise<void> => createProofPass({ repo: platformRepo, now: () => new Date(world.clock.now), warn: (m) => { warned.push(m); } })();
const rows = () => prisma.shopProof.findMany({ orderBy: [{ month: 'asc' }, { sponsorId: 'asc' }] });

async function shop(name = 'Look Pizza'): Promise<string> {
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name, category: 'food' });
  expect(made.status, made.raw).toBe(201);
  return made.body.id;
}
async function offer(sponsorId: string): Promise<string> {
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', { sponsorId, slot: 'game', text: 'A slice after class.', link: 'https://pizza.example.com', coupon: 'Free garlic knots', couponMinCents: 1800, startsAt: at(-HOUR).toISOString(), endsAt: at(20 * DAY).toISOString() });
  expect((await call(world, rosa, 'POST', `/api/v1/staff/sponsor-placements/${made.body.id}/approve`, {})).status).toBe(200);
  return made.body.id;
}
async function drop(sponsorId: string, name = 'Counter pin'): Promise<string> {
  const made = await call<{ code: string }>(world, dean, 'POST', '/api/v1/staff/drops', { name, place: 'The counter', itemId: ITEM, startsAt: at(-HOUR).toISOString(), endsAt: at(20 * DAY).toISOString(), sponsorId });
  expect(made.status, made.raw).toBe(201);
  return made.body.code;
}
const scan = async (p: Player, code: string): Promise<void> => {
  const res = await call(world, p, 'POST', `/api/v1/drops/${code}/claim`, {});
  expect(res.status, res.raw).toBe(201);
};

const take = async (p: Player, placement: string): Promise<string> => {
  const res = await call<platform.PlayerCoupon>(world, p, 'POST', `/api/v1/slots/coupon/${placement}`, {});
  expect(res.status, res.raw).toBe(201);
  return res.body.id;
};
const activate = async (p: Player, deal: string): Promise<void> => {
  const res = await call(world, p, 'POST', `/api/v1/coupons/${deal}/activate`, { screen: 'ab'.repeat(16) });
  expect(res.status, res.raw).toBe(201);
};

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  warned.length = 0;
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 400 * 24 * 3600 });
  [dean, rosa, ana, ben] = [await signIn(world, 'dean'), await signIn(world, 'rosa'), await signIn(world, 'ana'), await signIn(world, 'ben')];
  await promote(dean, 'admin');
  await promote(rosa, 'admin');
  await prisma.item.deleteMany({ where: { id: ITEM } });
  await prisma.item.create({ data: { id: ITEM, kind: 'collectible', name: 'Counter pin', rarity: 'rare', price: null, art: { kind: 'pixels', size: 1, rows: ['#'] } } });
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the month a shop is told', () => {
  it('counts customers and not the staff member trying the sticker, once the month has settled, and then never moves', async () => {
    const pizza = await shop();
    const placement = await offer(pizza);
    const [one, two] = [await drop(pizza), await drop(pizza, 'Second pin')];
    await call(world, ana, 'POST', '/api/v1/slots/game', {});
    // Both activate it. The staff member's is taken off, so the shop is told of one.
    for (const p of [ana, dean]) await activate(p, await take(p, placement));
    for (const p of [ana, ben, dean]) await scan(p, one);
    world.clock.now += HOUR;
    for (const p of [ana, dean]) await scan(p, two);

    go('2027-03-03T12:00:00Z');
    await pass();
    expect(await rows()).toEqual([]); // not settled
    go('2027-03-04T12:00:00Z');
    await pass();
    expect(await rows()).toEqual([expect.objectContaining({ sponsorId: pizza, tenantId: TENANT_ID, month: '2027-02', views: 1, clicks: 0, claimed: 1, redeemed: 1, visits: 3, repeats: 1, tapped: 0, setAside: { staff: 3 } })]);

    // Ana is made staff afterwards: February was already told, so it stays told.
    await promote(ana, 'moderator');
    go('2027-03-20T12:00:00Z');
    await pass();
    expect((await rows())[0]).toMatchObject({ visits: 3, claimed: 1 });
    expect(warned).toEqual([]);

    const staff = await call<platform.StaffProofResponse>(world, rosa, 'GET', '/api/v1/staff/sponsor-proof');
    expect(staff.body.proofs).toEqual([expect.objectContaining({ month: '2027-02', sponsor: { id: pizza, name: 'Look Pizza' }, campus: TENANT_ID, visits: 3, setAside: [{ why: 'staff', n: 3 }] })]);
    expect(staff.body.proofs[0]?.says).toBe('Look Pizza, February 2027: your deal was activated 1 time; 1 student took your deal; 3 visits to scan your item, 1 by someone who had been before; 1 time your card was shown. We left out 3 that did not look like real customers.');
    for (const secret of ['ana', 'ben', ana.userId, ben.userId]) expect(staff.raw).not.toContain(`"${secret}"`);
    expect((await call(world, ben, 'GET', '/api/v1/staff/sponsor-proof')).status).toBe(403);
    expect((await call(world, null, 'GET', '/api/v1/staff/sponsor-proof')).status).toBe(401);
  });

  it('counts a deal once for each week it is activated, and takes off every one of a second account’s', async () => {
    const pizza = await shop();
    const placement = await offer(pizza);
    const twin = await signIn(world, 'anatwo');
    await prisma.user.updateMany({ where: { id: { in: [ana.userId, twin.userId] } }, data: { identityKey: 'one-mailbox' } });
    const deals: Array<readonly [Player, string]> = [];
    for (const p of [ana, ben, twin]) {
      deals.push([p, await take(p, placement)]);
      world.clock.now += 60_000;
    }
    // A day in each of three weeks, one of them in February.
    for (const day of ['2027-02-27T17:00:00Z', '2027-03-02T17:00:00Z', '2027-03-09T17:00:00Z']) {
      go(day);
      for (const [p, deal] of deals) {
        await activate(p, deal);
        world.clock.now += 60_000;
      }
    }
    expect(await prisma.sponsorDealUse.count()).toBe(9);
    go('2027-04-04T12:00:00Z');
    await pass();
    expect(await rows()).toEqual([
      expect.objectContaining({ month: '2027-02', claimed: 2, redeemed: 2, setAside: { twin: 1 } }),
      expect.objectContaining({ month: '2027-03', claimed: 0, redeemed: 4, setAside: { twin: 1 } }),
    ]);
  });

  it('knows a ring by the evening it took the deal, also in the month after when it is activated on separate days', async () => {
    const pizza = await shop();
    const placement = await offer(pizza);
    const ring: Array<readonly [Player, string]> = [];
    // The first two on the last night of February at the campus, the other two after midnight. One wave.
    for (const [i, when] of ['2027-03-01T04:50:00Z', '2027-03-01T04:55:00Z', '2027-03-01T05:05:00Z', '2027-03-01T05:10:00Z'].entries()) {
      go(when);
      const p = await signIn(world, `ring${i}`);
      await prisma.platformReferral.deleteMany({ where: { referredUserId: p.userId } });
      await prisma.platformReferral.create({ data: { referrerUserId: ben.userId, referredUserId: p.userId } });
      ring.push([p, await take(p, placement)]);
    }
    go('2027-02-27T17:00:00Z');
    const honest = await take(ana, placement);
    for (const [i, [p, deal]] of ([...ring, [ana, honest]] as const).entries()) {
      go(`2027-03-0${i + 3}T17:00:00Z`);
      await activate(p, deal);
    }
    go('2027-04-04T12:00:00Z');
    await pass();
    expect(await rows()).toEqual([
      expect.objectContaining({ month: '2027-02', claimed: 1, redeemed: 0, setAside: { farm: 2 } }),
      expect.objectContaining({ month: '2027-03', claimed: 0, redeemed: 1, setAside: { farm: 4 } }),
    ]);
    expect(warned).toEqual([]);
  });

  it('knows a second account by a first that came in an earlier month, at a drop and at a deal', async () => {
    const pizza = await shop();
    const [code, placement] = [await drop(pizza), await offer(pizza)];
    const twin = await signIn(world, 'anatwo');
    await prisma.user.updateMany({ where: { id: { in: [ana.userId, twin.userId] } }, data: { identityKey: 'one-mailbox' } });
    await scan(ana, code);
    await activate(ana, await take(ana, placement));
    // In March only the second account comes, and one honest student.
    for (const [day, p] of [['03', twin], ['04', ben]] as const) {
      go(`2027-03-${day}T17:00:00Z`);
      await scan(p, code);
      await activate(p, await take(p, placement));
    }
    go('2027-04-04T12:00:00Z');
    await pass();
    expect(await rows()).toEqual([
      expect.objectContaining({ month: '2027-02', visits: 1, claimed: 1, redeemed: 1, setAside: {} }),
      expect.objectContaining({ month: '2027-03', visits: 1, claimed: 1, redeemed: 1, setAside: { twin: 2 } }),
    ]);
  });

  it('files a visit under the campus day, so 11 PM on the last of the month is that month’s', async () => {
    const pizza = await shop();
    const code = await drop(pizza);
    go('2027-03-01T04:30:00Z'); // 11:30 PM on February 28 in New Brunswick
    await scan(dean, code);
    go('2027-03-01T05:30:00Z');
    await scan(ana, code);
    go('2027-04-04T12:00:00Z');
    await pass();
    expect(await rows()).toEqual([expect.objectContaining({ month: '2027-02', visits: 0, setAside: { staff: 1 } }), expect.objectContaining({ month: '2027-03', visits: 1, setAside: {} })]);
  });

  it('knows a second account, a ring made to scan and one scan at two shops, from what is really stored', async () => {
    const [pizza, bagels] = [await shop(), await shop('Look Bagels')];
    const [atPizza, atBagels] = [await drop(pizza), await drop(bagels, 'Bagel pin')];
    await scan(ana, atPizza);
    world.clock.now += 20_000;
    await scan(ana, atBagels); // twenty seconds later, across town
    const twin = await signIn(world, 'anatwo');
    await prisma.user.updateMany({ where: { id: { in: [ana.userId, twin.userId] } }, data: { identityKey: 'one-mailbox' } });
    world.clock.now += 10 * 60_000;
    await scan(twin, atPizza);
    for (let i = 0; i < 4; i += 1) {
      const p = await signIn(world, `ring${i}`);
      await prisma.platformReferral.deleteMany({ where: { referredUserId: p.userId } });
      await prisma.platformReferral.create({ data: { referrerUserId: ben.userId, referredUserId: p.userId } });
      await scan(p, atBagels);
    }
    // One of a second four played the day after: they are friends, not a ring.
    for (let i = 0; i < 4; i += 1) {
      const p = await signIn(world, `pals${i}`);
      await prisma.platformReferral.create({ data: { referrerUserId: ana.userId, referredUserId: p.userId } });
      await scan(p, atPizza);
      if (i === 0) await prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId: p.userId, day: at(DAY), firstAt: at(DAY), lastAt: at(DAY) } });
    }
    go('2027-03-10T12:00:00Z');
    await pass();
    const byShop = new Map((await rows()).map((r) => [r.sponsorId, r]));
    expect(byShop.get(pizza)).toMatchObject({ visits: 5, setAside: { twin: 1 } });
    expect(byShop.get(bagels)).toMatchObject({ visits: 0, setAside: { farm: 4, two_places: 1 } });
  });

  it('leaves a load-test account out of the count and out of what was left out', async () => {
    const pizza = await shop();
    const code = await drop(pizza);
    await prisma.user.update({ where: { id: ben.userId }, data: { isSynthetic: true } });
    await scan(ben, code);
    await scan(ana, code);
    go('2027-03-10T12:00:00Z');
    await pass();
    expect(await rows()).toEqual([expect.objectContaining({ visits: 1, setAside: {} })]);
  });

  it('is on the shop’s own page as counts only: no reasons, no staff words', async () => {
    const pizza = await shop();
    await prisma.sponsorPlan.create({ data: { sponsorId: pizza, tenantId: TENANT_ID, interval: 'month', status: 'active', stripeSubscriptionId: 'sub_proof', amountCents: 4900, currency: 'usd', periodEnd: at(60 * DAY), liveUntil: at(60 * DAY), manageHash: createHash('sha256').update(TOKEN).digest('hex'), createdAt: at(0), updatedAt: at(0), createdByUserId: dean.userId, startedAt: at(0) } });
    const page = () => call<platform.ShopPlanResponse>(world, null, 'GET', `/api/v1/partners/plan/${TOKEN}`);
    expect((await page()).body.proof).toBeNull();
    const code = await drop(pizza);
    for (const p of [ana, ben, dean]) await scan(p, code);
    go('2027-03-10T12:00:00Z');
    await pass();
    expect((await page()).body.proof).toEqual({ month: '2027-02', views: 0, claimed: 0, redeemed: 0, visits: 2 });
    expect((await page()).raw).not.toContain('etAside');
  });

  it('gives one number for a settled month on the shop’s page, also where the register’s sales stand beside it', async () => {
    const pizza = await shop();
    await prisma.sponsorPlan.create({ data: { sponsorId: pizza, tenantId: TENANT_ID, interval: 'month', status: 'active', stripeSubscriptionId: 'sub_proof', amountCents: 4900, currency: 'usd', periodEnd: at(60 * DAY), liveUntil: at(60 * DAY), manageHash: createHash('sha256').update(TOKEN).digest('hex'), createdAt: at(0), updatedAt: at(0), createdByUserId: dean.userId, startedAt: at(0) } });
    const months = async () => (await call<platform.ShopPlanResponse>(world, null, 'GET', `/api/v1/partners/plan/${TOKEN}`)).body.months;
    const placement = await offer(pizza);
    for (const p of [ana, dean]) await activate(p, await take(p, placement));
    expect(await months()).toEqual([expect.objectContaining({ month: '2027-02', activated: 2 })]); // as it was counted
    go('2027-03-10T12:00:00Z');
    await pass();
    expect((await months())[1]).toMatchObject({ month: '2027-02', activated: 1 }); // less the staff member's
  });

  it('shows an admin their own campus only, and the operator every one', async () => {
    const pizza = await shop();
    const row = { sponsorId: pizza, month: '2027-01', views: 1, clicks: 0, claimed: 0, redeemed: 0, visits: 0, repeats: 0, tapped: 0, setAside: {}, at: at(0) };
    await prisma.shopProof.createMany({ data: [{ ...row, tenantId: TENANT_ID }, { ...row, tenantId: 'ten_elsewhere' }, { ...row, tenantId: '' }] });
    const campuses = async () => (await call<platform.StaffProofResponse>(world, dean, 'GET', '/api/v1/staff/sponsor-proof')).body.proofs.map((p) => p.campus);
    expect(await campuses()).toEqual([null, TENANT_ID]);
    await promote(dean, 'operator');
    expect((await campuses()).sort()).toEqual([null, TENANT_ID, 'ten_elsewhere'].sort());
  });

  it('refuses, in the database, a month written twice or counts that cannot be', async () => {
    const pizza = await shop();
    const row = { sponsorId: pizza, tenantId: TENANT_ID, month: '2027-01', views: 1, clicks: 0, claimed: 0, redeemed: 0, visits: 1, repeats: 0, tapped: 0, setAside: {}, at: at(0) };
    await prisma.shopProof.create({ data: row });
    await expect(prisma.shopProof.create({ data: row })).rejects.toThrow();
    await expect(prisma.shopProof.create({ data: { ...row, month: '2026-12', repeats: 2 } })).rejects.toThrow(/shop_proofs_counts_check/);
    await expect(prisma.shopProof.create({ data: { ...row, month: '2026-13' } })).rejects.toThrow(/shop_proofs_month_check/);
  });
});
