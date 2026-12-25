// The money ledger, end to end (docs/PAYMENTS.md §15, ADR-0033): the timed pass posts one event per
// payment the records hold, however often it runs; a refund posts its own negative event; a renewal
// posts only once it has settled; load-test accounts post nothing; a payment is tied to the offer its
// payer was shown; and the staff read keeps to the reader's campus. Records are written straight to
// the database as the webhook would leave them: nothing here reaches Stripe.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { TENANT_ID, call, makeWorld, outsider, platformRepo, policyId, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-19T15:00:00.000Z';
const HOUR = 3_600_000;
const at = (ms: number): Date => new Date(Date.parse(NOW) + ms);

let world: World;
let ana: Player;
let boss: Player;
let n = 0;

const later = (ms: number): void => {
  world.clock.now += ms;
};
const pass = async (): Promise<void> => {
  await world.app.runEvents?.();
};
const events = () => prisma.moneyEvent.findMany({ orderBy: [{ at: 'asc' }, { amountCents: 'desc' }] });
const report = (p: Player | null, q = '') => call<platform.StaffMoneyResponse>(world, p, 'GET', `/api/v1/staff/money${q}`);

async function purchase(userId: string, over: { paidAt?: Date | null; revokedAt?: Date; amountCents?: number | null; status?: string } = {}) {
  const id = ++n;
  const paidAt = over.paidAt === undefined ? at(-HOUR) : over.paidAt;
  const status = over.status ?? (over.revokedAt ? 'revoked' : paidAt ? 'paid' : 'pending');
  const product = `drop:itm_${id}`;
  return prisma.cataloguePurchase.create({
    data: {
      userId, product, status, liveKey: status === 'expired' ? null : `${userId}:${product}`, sessionId: `cs_test_${id}`, paymentIntentId: paidAt ? `pi_test_${id}` : null,
      amountCents: over.amountCents === undefined ? 499 : over.amountCents, currency: 'usd', holdUntil: at(HOUR), paidAt, revokedAt: over.revokedAt ?? null, revokeReason: over.revokedAt ? 'refund' : null,
    },
  });
}

async function subscription(userId: string, over: { status?: string; start?: Date; amountCents?: number | null; createdAt?: Date } = {}) {
  const start = over.start ?? at(-24 * HOUR);
  return prisma.plusSubscription.create({
    data: {
      id: `sub_test_${++n}`, userId, customerId: `cus_test_${n}`, status: over.status ?? 'active', currentPeriodStart: start, currentPeriodEnd: new Date(start.getTime() + 30 * 24 * HOUR),
      amountCents: over.amountCents === undefined ? 499 : over.amountCents, currency: 'usd', createdAt: over.createdAt ?? new Date(start.getTime() + 5_000),
    },
  });
}

async function shop(name: string) {
  return prisma.sponsor.create({ data: { name, category: 'food', createdByUserId: boss.userId } });
}

async function decision(userId: string, action: string, when: Date, policy = 'baseline-v1') {
  return prisma.decision.create({ data: { tenantId: TENANT_ID, userId, surface: 'home', policy, policyVersions: [await policyId('next-baseline')], action, candidates: [], createdAt: when } });
}

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW });
  ana = await signIn(world, 'ana');
  boss = await signIn(world, 'boss');
  await promote(boss, 'admin');
});

afterEach(async () => {
  await world.app.close();
});

afterAll(async () => {
  await reset();
  await prisma.$disconnect();
});

describe('posting', () => {
  it('removes the payer on deletion and keeps later refunds anonymous', async () => {
    const bought = await purchase(ana.userId);
    await pass();
    expect((await events())[0]?.userId).toBe(ana.userId);
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    await prisma.cataloguePurchase.update({ where: { id: bought.id }, data: { status: 'revoked', revokedAt: at(HOUR), revokeReason: 'refund' } });
    later(2 * HOUR);
    await pass();
    expect((await events()).map((row) => [row.amountCents, row.userId])).toEqual([[499, null], [-499, null]]);
  });

  it('posts one event for each payment on record and nothing for what was not paid', async () => {
    const bought = await purchase(ana.userId);
    await purchase(ana.userId, { paidAt: null }); // still at checkout
    await purchase(ana.userId, { paidAt: null, status: 'expired' });
    const sub = await subscription(ana.userId);
    await subscription(ana.userId, { status: 'trialing' });
    await subscription(ana.userId, { status: 'past_due' });
    await subscription(ana.userId, { amountCents: null });
    const cafe = await shop('Corner Cafe');
    const invoice = await prisma.sponsorInvoice.create({ data: { sponsorId: cafe.id, tenantId: TENANT_ID, amountCents: 20_000, memo: 'Week 3', dueDays: 14, status: 'paid', stripeInvoiceId: 'in_test_1', sentAt: at(-47 * HOUR), createdAt: at(-48 * HOUR), createdByUserId: boss.userId, paidAt: at(-3 * HOUR) } });
    await prisma.sponsorInvoice.create({ data: { sponsorId: cafe.id, tenantId: TENANT_ID, amountCents: 9_000, memo: 'Week 4', dueDays: 14, status: 'open', stripeInvoiceId: 'in_test_2', sentAt: at(-HOUR), createdAt: at(-HOUR), createdByUserId: boss.userId } });

    await pass();
    const rows = await events();
    expect(rows.map((r) => [r.source, r.kind, r.ref, r.amountCents])).toEqual([
      ['plus', 'paid', `${sub.id}:${Math.floor(sub.currentPeriodStart.getTime() / 1000)}`, 499],
      ['shop_invoice', 'paid', invoice.id, 20_000],
      ['store', 'paid', bought.id, 499],
    ]);
    expect(rows[0]).toMatchObject({ userId: ana.userId, tenantId: TENANT_ID, sponsorId: null, currency: 'usd' });
    expect(rows[1]).toMatchObject({ userId: null, tenantId: TENANT_ID, sponsorId: cafe.id });
    expect(rows[2]!.at.toISOString()).toBe(at(-HOUR).toISOString());
  });

  it('posts nothing twice, however often the pass runs', async () => {
    await purchase(ana.userId);
    await subscription(ana.userId);
    await pass();
    for (let i = 0; i < 3; i++) {
      later(6 * 60_000);
      await pass();
    }
    expect(await platformRepo.money.post(new Date(world.clock.now))).toBe(0);
    expect(await events()).toHaveLength(2);
  });

  it('posts at most once every five minutes', async () => {
    await pass();
    await purchase(ana.userId);
    later(60_000);
    await pass();
    expect(await events()).toHaveLength(0);
    later(5 * 60_000);
    await pass();
    expect(await events()).toHaveLength(1);
  });

  it('posts a refund as its own negative event and keeps the payment', async () => {
    const bought = await purchase(ana.userId);
    await pass();
    await prisma.cataloguePurchase.update({ where: { id: bought.id }, data: { status: 'revoked', revokedAt: at(2 * HOUR), revokeReason: 'refund' } });
    later(6 * 60_000);
    await pass();
    expect((await events()).map((r) => [r.kind, r.amountCents])).toEqual([['paid', 499], ['reversed', -499]]);
  });

  it('posts a renewal once it has settled, and each period once', async () => {
    const sub = await subscription(ana.userId);
    await pass();
    // Stripe moves the period on before it has taken the payment.
    const renewed = at(30 * 60_000);
    await prisma.plusSubscription.update({ where: { id: sub.id }, data: { currentPeriodStart: renewed, currentPeriodEnd: new Date(renewed.getTime() + 30 * 24 * HOUR) } });
    later(HOUR);
    await pass();
    expect(await events()).toHaveLength(1);
    later(2 * HOUR);
    await pass();
    expect((await events()).map((r) => r.at.toISOString())).toEqual([sub.currentPeriodStart.toISOString(), renewed.toISOString()]);
  });

  it("posts a new subscription's first payment at once, so a cancel soon after does not lose it (regression)", async () => {
    const sub = await subscription(ana.userId, { start: at(-10 * 60_000) });
    await pass();
    expect(await events()).toMatchObject([{ source: 'plus', amountCents: 499 }]);
    await prisma.plusSubscription.update({ where: { id: sub.id }, data: { status: 'canceled' } });
    later(6 * 60_000);
    await pass();
    expect(await events()).toHaveLength(1);
  });

  it('makes a period that began long after the record was made wait to settle', async () => {
    await subscription(ana.userId, { start: at(-10 * 60_000), createdAt: at(-40 * 24 * HOUR) });
    await pass();
    expect(await events()).toEqual([]);
    later(2 * HOUR);
    await pass();
    expect(await events()).toHaveLength(1);
  });

  it("posts a shop plan's paid period without waiting, so ending the plan soon after does not lose it (regression)", async () => {
    const cafe = await shop('Corner Cafe');
    const end = at(30 * 24 * HOUR);
    const plan = await prisma.sponsorPlan.create({
      data: { sponsorId: cafe.id, tenantId: TENANT_ID, interval: 'month', status: 'active', stripeSubscriptionId: 'sub_test_new', amountCents: 4_900, currency: 'usd', periodEnd: end, liveUntil: end, manageHash: 'hash_c', createdAt: at(-60_000), createdByUserId: boss.userId, updatedAt: at(-60_000) },
    });
    await pass();
    await prisma.sponsorPlan.update({ where: { id: plan.id }, data: { status: 'ended', liveUntil: at(HOUR) } });
    later(6 * 60_000);
    await pass();
    expect(await events()).toMatchObject([{ source: 'shop_plan', amountCents: 4_900 }]);
  });

  it('never posts a renewal whose payment failed', async () => {
    const sub = await subscription(ana.userId);
    await pass();
    const renewed = at(30 * 60_000);
    await prisma.plusSubscription.update({ where: { id: sub.id }, data: { currentPeriodStart: renewed, status: 'past_due' } });
    later(5 * HOUR);
    await pass();
    expect(await events()).toHaveLength(1);
  });

  it("posts a shop plan's paid period, dated at its start, and not one Stripe has not said was paid", async () => {
    const cafe = await shop('Corner Cafe');
    const end = at(20 * 24 * HOUR);
    const plan = await prisma.sponsorPlan.create({
      data: { sponsorId: cafe.id, tenantId: TENANT_ID, interval: 'month', status: 'active', stripeSubscriptionId: 'sub_test_shop', amountCents: 4_900, currency: 'usd', periodEnd: end, liveUntil: end, manageHash: 'hash_a', createdAt: at(-HOUR), createdByUserId: boss.userId, updatedAt: at(-HOUR) },
    });
    const bar = await shop('Late Bar');
    await prisma.sponsorPlan.create({
      data: { sponsorId: bar.id, tenantId: TENANT_ID, interval: 'year', status: 'active', stripeSubscriptionId: 'sub_test_bar', amountCents: 39_900, currency: 'usd', periodEnd: end, liveUntil: at(-HOUR), manageHash: 'hash_b', createdAt: at(-HOUR), createdByUserId: boss.userId, updatedAt: at(-HOUR) },
    });
    await pass();
    const rows = await events();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'shop_plan', ref: `${plan.id}:${Math.floor(end.getTime() / 1000)}`, amountCents: 4_900, sponsorId: cafe.id, tenantId: TENANT_ID, userId: null });
    expect(rows[0]!.at.getTime()).toBeLessThan(Date.parse(NOW));
  });

  it('posts nothing for a load-test account', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    await purchase(ana.userId);
    await subscription(ana.userId);
    await pass();
    expect(await events()).toEqual([]);
  });

  it('keeps the payment when the account is deleted', async () => {
    const cyd = await outsider('cyd');
    await purchase(cyd);
    await pass();
    await prisma.cataloguePurchase.deleteMany({ where: { userId: cyd } });
    await prisma.membership.deleteMany({ where: { userId: cyd } });
    await prisma.user.delete({ where: { id: cyd } });
    expect(await events()).toMatchObject([{ userId: null, amountCents: 499, tenantId: 'ten_other' }]);
  });
});

describe('the offer a payment followed', () => {
  it('is the matching offer its payer was last shown in the 24 hours before', async () => {
    await decision(ana.userId, 'store_offer', at(-30 * HOUR), 'old-policy'); // too long before
    await decision(ana.userId, 'plus_offer', at(-2 * HOUR)); // sells something else
    await decision(ana.userId, 'store_offer', at(-5 * HOUR), 'first');
    await decision(ana.userId, 'store_offer', at(-3 * HOUR), 'second');
    await decision(ana.userId, 'store_offer', at(HOUR), 'after'); // after the payment
    await purchase(ana.userId, { paidAt: at(-HOUR) });
    later(2 * HOUR);
    await pass();
    expect(await events()).toMatchObject([{ decisionAction: 'store_offer', decisionPolicy: 'second' }]);
  });

  it('is nothing when no offer was shown; a refund carries the offer its payment followed', async () => {
    const bea = await signIn(world, 'bea');
    await decision(bea.userId, 'store_offer', at(-2 * HOUR));
    await purchase(ana.userId); // ana was shown nothing
    await purchase(bea.userId, { revokedAt: at(-30 * 60_000) });
    await pass();
    const rows = await events();
    expect(rows.find((r) => r.userId === ana.userId)).toMatchObject({ decisionAction: null, decisionPolicy: null });
    expect(rows.find((r) => r.userId === bea.userId && r.kind === 'paid')).toMatchObject({ decisionAction: 'store_offer' });
    expect(rows.find((r) => r.kind === 'reversed')).toMatchObject({ decisionAction: 'store_offer' });
  });
  it("gives a refund its payment's offer even after the decision is deleted (regression)", async () => {
    await decision(ana.userId, 'store_offer', at(-2 * HOUR), 'second');
    const bought = await purchase(ana.userId);
    await pass();
    await prisma.decision.deleteMany({});
    await prisma.cataloguePurchase.update({ where: { id: bought.id }, data: { status: 'revoked', revokedAt: at(HOUR), revokeReason: 'refund' } });
    later(6 * 60_000);
    await pass();
    expect((await events()).map((r) => [r.kind, r.decisionAction, r.decisionPolicy])).toEqual([['paid', 'store_offer', 'second'], ['reversed', 'store_offer', 'second']]);
    expect((await report(boss)).body.lines).toMatchObject([{ source: 'store', net: 0, afterOffer: { net: 0, payments: 1 } }]);
  });
});

describe('GET /api/v1/staff/money', () => {
  it('is for admins', async () => {
    expect((await report(null)).status).toBe(401);
    expect((await report(ana)).status).toBe(403);
    const mod = await signIn(world, 'mia');
    await promote(mod, 'moderator');
    expect((await report(mod)).status).toBe(403);
    expect((await report(boss)).status).toBe(200);
  });

  it('adds the events up by source: paid, taken back, net, and the part that followed an offer', async () => {
    await decision(ana.userId, 'store_offer', at(-2 * HOUR));
    await purchase(ana.userId);
    await purchase(ana.userId, { amountCents: 1_499, revokedAt: at(-10 * 60_000) });
    await subscription(ana.userId);
    await pass();
    const res = await report(boss);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ days: 30, campus: TENANT_ID, audit: { missing: 0, extra: 0 } });
    expect(res.body.lines).toEqual([
      { source: 'plus', currency: 'usd', paid: 499, reversed: 0, net: 499, payments: 1, afterOffer: { net: 0, payments: 0 } },
      { source: 'store', currency: 'usd', paid: 1_998, reversed: 1_499, net: 499, payments: 2, afterOffer: { net: 499, payments: 2 } },
    ]);
  });

  it('adds up to what the records say (regression: the ledger and the records agree)', async () => {
    const amounts = [499, 999, 1_499, 250, 75];
    for (const [i, cents] of amounts.entries()) await purchase(ana.userId, { amountCents: cents, ...(i % 2 ? { revokedAt: at(-60_000) } : {}) });
    await pass();
    const fromRecords = await prisma.cataloguePurchase.findMany({ where: { paidAt: { not: null } } });
    const expectedNet = fromRecords.reduce((sum, p) => sum + (p.amountCents ?? 0) - (p.revokedAt ? (p.amountCents ?? 0) : 0), 0);
    const res = await report(boss);
    expect(res.body.lines.find((l) => l.source === 'store')?.net).toBe(expectedNet);
    expect(res.body.audit).toEqual({ missing: 0, extra: 0 });
  });

  it('says when a payment on record has no event yet, and when an event has lost its record', async () => {
    const bought = await purchase(ana.userId);
    expect((await report(boss)).body.audit).toEqual({ missing: 1, extra: 0 });
    await pass();
    expect((await report(boss)).body.audit).toEqual({ missing: 0, extra: 0 });
    await prisma.cataloguePurchase.update({ where: { id: bought.id }, data: { amountCents: 999 } });
    expect((await report(boss)).body.audit).toEqual({ missing: 0, extra: 1 });
  });

  it('counts only the days asked for, between one day and 400', async () => {
    await purchase(ana.userId, { paidAt: at(-10 * 24 * HOUR) });
    await purchase(ana.userId, { paidAt: at(-HOUR), amountCents: 100 });
    await pass();
    expect((await report(boss, '?days=7')).body.lines).toMatchObject([{ source: 'store', paid: 100, payments: 1 }]);
    expect((await report(boss, '?days=30')).body.lines).toMatchObject([{ source: 'store', paid: 599, payments: 2 }]);
    expect((await report(boss, '?days=0')).body.days).toBe(1);
    expect((await report(boss, '?days=9999')).body.days).toBe(400);
    expect((await report(boss, '?days=soon')).body.days).toBe(30);
  });

  it("keeps an admin to their own campus, whatever they ask for; the operator sees every campus or one", async () => {
    const far = await outsider('dee');
    await purchase(far, { amountCents: 700 });
    await purchase(ana.userId);
    await pass();
    const own = await report(boss, '?campus=ten_other');
    expect(own.body.campus).toBe(TENANT_ID);
    expect(own.body.lines).toMatchObject([{ source: 'store', paid: 499 }]);

    const op = await signIn(world, 'opp');
    await promote(op, 'operator');
    expect((await report(op)).body).toMatchObject({ campus: null, lines: [{ source: 'store', paid: 1_199, payments: 2 }] });
    expect((await report(op, '?campus=ten_other')).body).toMatchObject({ campus: 'ten_other', lines: [{ source: 'store', paid: 700 }] });
  });

  it("keeps the audit to the reader's campus too (regression)", async () => {
    const far = await outsider('fay');
    await purchase(far);
    expect((await report(boss)).body.audit).toEqual({ missing: 0, extra: 0 });
    const op = await signIn(world, 'opp');
    await promote(op, 'operator');
    expect((await report(op)).body.audit).toEqual({ missing: 1, extra: 0 });
    expect((await report(op, '?campus=ten_other')).body.audit).toEqual({ missing: 1, extra: 0 });
    expect((await report(op, `?campus=${TENANT_ID}`)).body.audit).toEqual({ missing: 0, extra: 0 });
  });
});
