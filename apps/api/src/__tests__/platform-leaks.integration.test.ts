// The leak finder, end to end (ADR-0038, docs/PAYMENTS.md §16): each kind of payment that is failing,
// about to stop or was never finished is counted once with its price, what came back before is counted
// from the records, people it must not chase are left out, and the read keeps to the reader's campus.
// Records are written as the webhook would leave them: nothing here reaches Stripe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import type { Payments } from '../platform/platform.js';
import type { StripeClient } from '../platform/stripe.js';
import { TENANT_ID, call, makeWorld, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-04-19T15:00:00.000Z';
const DAY = 86_400_000;
const at = (days: number): Date => new Date(Date.parse(NOW) + days * DAY);
const stripe = { getPrice: async () => ({ amountCents: 599, currency: 'usd', interval: 'month' }) } as unknown as StripeClient;
const payments: Payments = { stripe, priceId: 'price_plus_monthly', webhookSecret: 'whsec_test', prices: {} };

let world: World;
let boss: Player;
let n = 0;

async function member(over: { isSynthetic?: boolean; minorSaidAt?: Date; status?: string; banned?: boolean; adultAttestedAt?: Date; plusCheckoutAt?: Date } = {}): Promise<string> {
  const { banned, ...user } = over;
  const id = `lk${++n}`;
  await prisma.user.create({ data: { id, email: `${id}@rutgers.edu`, status: 'active', ...user, memberships: { create: { tenantId: TENANT_ID, role: 'player', status: banned ? 'banned' : 'active' } } } });
  return id;
}
/** A subscription whose paid period ends `ends` days from now. */
const sub = (userId: string, ends: number, over: { status?: string; cancelAtPeriodEnd?: boolean; amountCents?: number | null; currency?: string; createdAt?: Date } = {}) =>
  prisma.plusSubscription.create({ data: { id: `sub_lk_${++n}`, userId, customerId: `cus_${n}`, status: 'active', currentPeriodStart: at(ends - 30), currentPeriodEnd: at(ends), amountCents: 499, currency: 'usd', createdAt: at(ends - 30), ...over } });
const buy = (userId: string, product: string, days: number, paid: number | null) =>
  prisma.cataloguePurchase.create({ data: { userId, product, status: paid === null ? 'expired' : 'paid', holdUntil: at(days), createdAt: at(days), ...(paid === null ? {} : { liveKey: `${userId}:${product}`, sessionId: `cs_${++n}`, paymentIntentId: `pi_${n}`, paidAt: at(days), amountCents: paid, currency: 'usd' }) } });
const visit = (userId: string, days: number) => prisma.sitting.create({ data: { tenantId: TENANT_ID, userId, startedAt: at(days), endedAt: at(days), firstSurface: 'feed', lastSurface: 'feed' } });
const report = (p: Player | null = boss, q = '') => call<platform.StaffLeaksResponse>(world, p, 'GET', `/api/v1/staff/leaks${q}`);
/** What was found, as id → [payments, cents, unpriced]. */
const found = async (): Promise<Record<string, number[]>> => {
  const res = await report();
  expect(res.status).toBe(200);
  return Object.fromEntries(res.body.leaks.map((l) => [l.id, [l.count, l.cents, l.unpriced]]));
};

beforeEach(async () => {
  await reset();
  await seedWorld();
  await world?.app.close();
  world = await makeWorld({ at: NOW, payments });
  boss = await signIn(world, 'boss');
  await promote(boss, 'admin');
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('Afterclass+', () => {
  it('finds nothing where nobody is leaving', async () => {
    const a = await member();
    await sub(a, 10);
    await visit(a, -2);
    expect(await found()).toEqual({});
  });

  it('counts a failing card, a member leaving and a member gone quiet, each once and at their own price', async () => {
    await sub(await member(), 3, { status: 'past_due', amountCents: 399 });
    await sub(await member(), 10, { cancelAtPeriodEnd: true });
    await sub(await member(), -1, { cancelAtPeriodEnd: true }); // already over
    const quiet = await member();
    await sub(quiet, 5);
    await visit(quiet, -15);
    await sub(await member(), 25); // joined five days ago: too new to be quiet
    const active = await member();
    await sub(active, 5);
    await visit(active, -13);
    expect(await found()).toEqual({ plus_failing: [1, 399, 0], plus_leaving: [1, 499, 0], plus_quiet: [1, 499, 0] });
  });

  it('counts a checkout opened and never paid, at the price it sells for now', async () => {
    const open = (days: number) => member({ adultAttestedAt: at(days), plusCheckoutAt: at(days) });
    await open(-3);
    await open(-0.5); // they may still be paying
    await open(-29); // no longer a lead
    await member({ adultAttestedAt: at(-3) }); // confirmed 18, never reached checkout
    await member({ adultAttestedAt: at(-3), plusCheckoutAt: at(-60) }); // an old one here, and a box ticked in the store since
    const paid = await open(-3);
    await sub(paid, 27, { createdAt: at(-2.9) });
    expect(await found()).toEqual({ plus_unpaid: [1, 599, 0] });
  });

  it('counts a member who left once, not one who is back, and one who opened a checkout again only there', async () => {
    const gone = await member();
    await sub(gone, -80, { status: 'canceled' });
    await sub(gone, -20, { status: 'canceled', amountCents: 399 });
    const back = await member();
    await sub(back, -40, { status: 'canceled' });
    await sub(back, 20);
    await visit(back, -1);
    await sub(await member(), -91, { status: 'canceled' });
    const again = await member({ adultAttestedAt: at(-3), plusCheckoutAt: at(-3) });
    await sub(again, -20, { status: 'canceled' });
    expect(await found()).toEqual({ plus_ended: [1, 399, 0], plus_unpaid: [1, 599, 0] });
  });

  it('leaves out load-test, deleted and banned accounts and players who said they are under 18, and other currencies', async () => {
    for (const over of [{ isSynthetic: true }, { status: 'deleted' }, { banned: true }, { minorSaidAt: at(-1) }]) await sub(await member(over), 3, { status: 'past_due' });
    await sub(await member(), 3, { status: 'past_due', currency: 'eur' });
    expect(await found()).toEqual({});
    await sub(await member(), 3, { status: 'past_due', amountCents: null, currency: undefined });
    expect(await found()).toEqual({ plus_failing: [1, 0, 1] });
  });
});

describe('the store', () => {
  it('counts a product left unpaid once a player, at what it last sold for, unless they came back for it', async () => {
    const [a, b, c] = [await member(), await member(), await member()];
    await buy(a, 'starter', -9, null);
    await buy(a, 'starter', -8, null);
    await buy(b, 'starter', -9, null);
    await buy(b, 'starter', -7, 299);
    await buy(c, 'starter', -20, 499);
    await buy(c, 'season:never-sold', -3, null);
    expect(await found()).toEqual({ store_unpaid: [2, 299, 1] });
  });

  it('knows what comes back from what did, and only with enough of it', async () => {
    await buy(await member(), 'starter', -5, null);
    for (let i = 0; i < 29; i++) {
      const p = await member();
      await buy(p, 'starter', -60, null);
      if (i < 12) await buy(p, 'starter', -58, 1000);
    }
    expect((await report()).body.leaks[0]).toMatchObject({ id: 'store_unpaid', count: 1, cents: 1000, comesBack: null, worth: null });
    await buy(await member(), 'starter', -60, null);
    const leak = (await report()).body.leaks[0];
    expect(leak?.comesBack).toMatchObject({ k: 12, n: 30 });
    expect(leak?.worth).toBeGreaterThan(200);
    expect(leak?.worth).toBeLessThan(400);
  });
});

describe('members who left', () => {
  it('counts who came back from losses that are no longer a lead', async () => {
    await sub(await member(), -10, { status: 'canceled' });
    for (let i = 0; i < 30; i++) {
      const p = await member();
      await sub(p, -120, { status: 'canceled' });
      if (i < 15) { await sub(p, 20, { createdAt: at(-100) }); await visit(p, -1); }
    }
    expect((await report()).body.leaks[0]).toMatchObject({ id: 'plus_ended', count: 1, comesBack: { k: 15, n: 30 } });
  });
});

describe('members leaving and checkouts left', () => {
  it('counts who paid after all from the save and win back rows, message or not', async () => {
    await sub(await member(), 10, { cancelAtPeriodEnd: true });
    for (let i = 0; i < 30; i++) {
      const p = await member();
      await prisma.winback.create({ data: { kind: 'leaving', ref: `l${i}`, userId: p, tenantId: TENANT_ID, arm: i % 2 ? 'sent' : 'held', at: at(-60) } });
      // Ten renewed in time; five much later, which is not coming back from this.
      if (i < 15) await prisma.moneyEvent.create({ data: { id: `me_lk${i}`, source: 'plus', kind: 'paid', ref: `lk${i}`, amountCents: 499, currency: 'usd', at: at(i < 10 ? -58 : -20), tenantId: TENANT_ID, userId: p, postedAt: at(-20) } });
    }
    expect((await report()).body.leaks[0]).toMatchObject({ id: 'plus_leaving', count: 1, comesBack: { k: 10, n: 30 } });
  });
});

describe('shops', () => {
  const shop = () => prisma.sponsor.create({ data: { name: `Shop ${++n}`, category: 'food', createdByUserId: boss.userId } });
  const plan = async (status: string, over: Record<string, unknown> = {}) => prisma.sponsorPlan.create({ data: { sponsorId: (await shop()).id, tenantId: TENANT_ID, interval: 'month', status, manageHash: `h${++n}`.padEnd(64, '0'), createdAt: at(-10), updatedAt: at(-10), createdByUserId: boss.userId, amountCents: 4900, currency: 'usd', ...(status === 'pending' ? {} : { stripeSubscriptionId: `sub_shop_${n}`, periodEnd: at(10), liveUntil: at(10), startedAt: at(-10) }), ...(status === 'ended' ? { endedAt: at(-1) } : {}), ...over } });
  const invoice = async (status: string, sent: number, dueDays = 14) => prisma.sponsorInvoice.create({ data: { sponsorId: (await shop()).id, tenantId: TENANT_ID, amountCents: 20_000, memo: 'x', dueDays, status, stripeInvoiceId: `in_${++n}`, createdAt: at(sent), createdByUserId: boss.userId, sentAt: at(sent), ...(status === 'paid' ? { paidAt: at(sent + 1) } : {}) } });

  it('counts plans failing, leaving and never paid, and invoices past due', async () => {
    await plan('past_due');
    await plan('active', { cancelAtPeriodEnd: true });
    await plan('active');
    await plan('ended');
    await plan('pending', { amountCents: null, currency: null });
    await plan('pending', { createdAt: at(-1) });
    await invoice('open', -15);
    await invoice('open', -13);
    await invoice('paid', -40);
    expect(await found()).toEqual({ shop_overdue: [1, 20_000, 0], shop_failing: [1, 4900, 0], shop_leaving: [1, 4900, 0], shop_unopened: [1, 0, 1] });
  });
});

describe('who may read it', () => {
  it('is for admins, keeps to their campus, and names nobody', async () => {
    const id = await member();
    await sub(id, 3, { status: 'past_due' });
    expect((await report(null)).status).toBe(401);
    expect((await report(await signIn(world, 'pat'))).status).toBe(403);
    const mine = await report(boss, '?campus=somewhere-else');
    expect(mine.body).toMatchObject({ campus: TENANT_ID, leaks: [{ id: 'plus_failing' }] });
    expect(mine.raw).not.toContain(id);
    await promote(boss, 'operator');
    expect((await report(boss)).body).toMatchObject({ campus: null, leaks: [{ count: 1 }] });
    expect((await report(boss, '?campus=somewhere-else')).body.leaks).toEqual([]);
  });
});
