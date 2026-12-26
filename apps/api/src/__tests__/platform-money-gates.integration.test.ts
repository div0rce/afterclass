// Money gates (ADR-0020, docs/ECONOMY.md "Money gates"): a money surface answers 404 or 503 unless an
// approved gate row with evidence exists; the approval needs a second admin; every change is on the
// staff record; and a closed gate never blocks Stripe's webhook or a member's perks.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import type { Payments } from '../platform/platform.js';
import { signForTest, type StripeCheckout, type StripeClient, type StripePrice, type StripeSubscription } from '../platform/stripe.js';
import { PLATFORM_HOST, call, makeWorld, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';
import { FakeInvoices } from './fake-invoices.js';

useGameHost();

const SECRET = 'whsec_test_only_not_a_real_secret';
const NOW = '2026-12-20T15:00:00.000Z';
const DAY = 24 * 3600_000;

class FakeStripe extends FakeInvoices implements StripeClient {
  readonly subs = new Map<string, StripeSubscription>();
  async createCheckout(): Promise<{ id: string; url: string }> {
    return { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' };
  }
  async expireCheckout(): Promise<StripeCheckout | null> {
    return null;
  }
  async createPortal(): Promise<{ url: string }> {
    return { url: 'https://billing.stripe.com/p/session/test_1' };
  }
  async getSubscription(id: string): Promise<StripeSubscription | null> {
    return this.subs.get(id) ?? null;
  }
  async cancelSubscription(): Promise<StripeSubscription | null> {
    return null;
  }
  async getPrice(): Promise<StripePrice | null> {
    return { amountCents: 499, currency: 'usd', interval: 'month' };
  }
  async createPaymentCheckout(): Promise<{ id: string; url: string }> {
    throw new Error('not reached');
  }
  async getCheckoutSession(): Promise<StripeCheckout | null> {
    return null;
  }
}

let world: World;
let stripe: FakeStripe;
let ana: Player;
let dean: Player;
let rosa: Player;

const gates = (p: Player) => call<platform.StaffMoneyGatesResponse>(world, p, 'GET', '/api/v1/staff/money-gates');
const gate = (p: Player, surface: string, action: string, payload: unknown = {}) => call(world, p, 'POST', `/api/v1/staff/money-gates/${surface}/${action}`, payload);
const evidence = { kind: 'active-users', value: 1200, source: 'staff Growth report, WAU week of Dec 14' };
const plusCheckout = (p: Player) => call(world, p, 'POST', '/api/v1/plus/checkout', { adult: true });
const recorded = (action: string, surface: string) => prisma.staffAction.count({ where: { action, targetType: 'money_gate', targetId: surface } });

async function deliver(type: string, object: Record<string, unknown>): Promise<number> {
  const raw = JSON.stringify({ id: `evt_${type}_${Date.now()}`, object: 'event', type, data: { object } });
  const res = await world.app.inject({
    method: 'POST', url: '/api/v1/plus/webhook',
    headers: { host: PLATFORM_HOST, 'content-type': 'application/json; charset=utf-8', 'stripe-signature': signForTest(raw, SECRET, new Date(world.clock.now)) },
    payload: raw,
  });
  return res.statusCode;
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  stripe = new FakeStripe();
  const payments: Payments = { stripe, priceId: 'price_plus_monthly', webhookSecret: SECRET, prices: {} };
  world = await makeWorld({ at: NOW, payments });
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

describe('a money surface needs an approved gate with evidence', () => {
  it('the migration keeps surfaces live before M6 open, and ads closed', async () => {
    const list = (await gates(dean)).body.gates;
    expect(list.filter((g) => g.open).map((g) => g.surface).sort()).toEqual(['market', 'plus', 'sponsors', 'store']);
    expect(list.find((g) => g.surface === 'plus')).toMatchObject({ state: 'approved', evidence: { kind: 'pre-gate launch' }, reason: 'live before M6' });
    expect(list.find((g) => g.surface === 'ads')).toMatchObject({ state: null, open: false });
  });

  it('with no approval row, Plus and store checkout answer 503 and the market 404; with one they sell', async () => {
    expect((await plusCheckout(ana)).status).toBe(200);
    expect((await call(world, ana, 'GET', '/api/v1/market')).status).toBe(200);
    // Validation runs after the gate: open, a bad body is a 422.
    expect((await call(world, ana, 'POST', '/api/v1/store/checkout', { product: 'nope', adult: true })).status).toBe(422);

    await prisma.moneyGate.deleteMany({});
    expect((await plusCheckout(ana)).status).toBe(503);
    expect((await call<platform.PlusResponse>(world, ana, 'GET', '/api/v1/plus')).body).toMatchObject({ open: false, price: null });
    expect((await call(world, ana, 'POST', '/api/v1/store/checkout', { product: 'nope', adult: true })).status).toBe(503);
    const store = (await call<platform.StoreResponse>(world, ana, 'GET', '/api/v1/store')).body;
    expect(store.drops).toEqual([]);
    expect(store.starter).toBeNull();
    expect((await call(world, ana, 'GET', '/api/v1/market')).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/market/listings', { itemId: 'x', price: 10 })).status).toBe(404);
    // Staff can still see the market to clear it up.
    expect((await call(world, dean, 'GET', '/api/v1/staff/market')).status).toBe(200);
  });

  it('a proposal alone opens nothing; a second admin approves what they saw; both are on the staff record', async () => {
    await prisma.moneyGate.deleteMany({});
    const mona = await signIn(world, 'mona');
    await promote(mona, 'admin');
    expect((await gate(dean, 'plus', 'propose', { evidence: { kind: 'active-users', value: 0, source: 'x' }, reason: 'go' })).status).toBe(422);
    expect((await gate(dean, 'plus', 'propose', { evidence: { kind: 'active-users', value: 2 ** 31, source: 'x' }, reason: 'go' })).status).toBe(422);
    expect((await gate(dean, 'plus', 'propose', { evidence, reason: 'Past 1k weekly players.' })).status).toBe(200);
    expect((await plusCheckout(ana)).status).toBe(503);
    const seen = { proposedAt: (await gates(rosa)).body.gates.find((g) => g.surface === 'plus')?.proposedAt };
    expect(seen.proposedAt).toBe(NOW);
    expect((await gate(dean, 'plus', 'approve', seen)).status).toBe(409);
    expect((await gate(ana, 'plus', 'approve', seen)).status).toBe(403);
    expect((await gate(rosa, 'plus', 'approve')).status).toBe(422);
    // A newer proposal made after rosa looked is not approved unseen.
    world.clock.now += 1000;
    expect((await gate(mona, 'plus', 'propose', { evidence: { kind: 'experiment', experimentId: 'exp-1', grade: 'C' }, reason: 'Swap.' })).status).toBe(200);
    expect((await gate(rosa, 'plus', 'approve', seen)).status).toBe(409);
    const fresh = { proposedAt: (await gates(rosa)).body.gates.find((g) => g.surface === 'plus')?.proposedAt };
    expect((await gate(rosa, 'plus', 'approve', fresh)).body).toEqual({ state: 'approved' });
    expect((await plusCheckout(ana)).status).toBe(200);
    expect(await recorded('money_gate.propose', 'plus')).toBe(2);
    expect(await recorded('money_gate.approve', 'plus')).toBe(1);
    const row = (await gates(dean)).body;
    expect(row.gates.find((g) => g.surface === 'plus')).toMatchObject({ open: true, proposedBy: 'mona', approvedBy: 'rosa', evidence: { kind: 'experiment', experimentId: 'exp-1', grade: 'C' } });
    expect(row.record.map((r) => r.action)).toEqual(['money_gate.approve', 'money_gate.propose', 'money_gate.propose']);
    // Open: new evidence needs a revoke first.
    expect((await gate(dean, 'plus', 'propose', { evidence, reason: 'again' })).status).toBe(409);
  });

  it('revoking closes the surface at once and is recorded with its reason', async () => {
    expect((await gate(dean, 'market', 'revoke', {})).status).toBe(422);
    expect((await gate(dean, 'market', 'revoke', { reason: 'Pausing to review fees.' })).body).toEqual({ state: 'revoked' });
    expect((await call(world, ana, 'GET', '/api/v1/market')).status).toBe(404);
    const entry = await prisma.staffAction.findFirstOrThrow({ where: { action: 'money_gate.revoke', targetId: 'market' } });
    expect(entry).toMatchObject({ actorId: dean.userId, tenantId: null, details: { label: 'market', reason: 'Pausing to review fees.' } });
  });

  it('a closed sponsors gate shows house lines, serves no sponsor link and hands out no new deal', async () => {
    const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name: 'Hansel n Griddle', category: 'food' });
    const placed = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
      sponsorId: made.body.id, slot: 'game', text: 'Pancakes after class.', link: 'https://griddle.example.com/menu', coupon: 'Free syrup with any stack', couponMinCents: 1800,
      startsAt: new Date(Date.parse(NOW) - 3600_000).toISOString(), endsAt: new Date(Date.parse(NOW) + DAY).toISOString(),
    });
    expect((await call(world, rosa, 'POST', `/api/v1/staff/sponsor-placements/${placed.body.id}/approve`, {})).status).toBe(200);
    const slot = () => call<platform.SlotResponse>(world, ana, 'POST', '/api/v1/slots/game', {});
    const go = () => world.app.inject({ method: 'GET', url: `/api/v1/slots/go/${placed.body.id}`, headers: { host: PLATFORM_HOST } });
    expect((await slot()).body.line.kind).toBe('sponsor');
    expect((await go()).statusCode).toBe(302);
    const claim = (p: Player) => call(world, p, 'POST', `/api/v1/slots/coupon/${placed.body.id}`, {});
    expect((await claim(ana)).status).toBe(201);
    await gate(dean, 'sponsors', 'revoke', { reason: 'Contract under review.' });
    expect((await slot()).body.line.kind).toBe('house');
    expect((await go()).statusCode).toBe(404);
    expect((await claim(rosa)).status).toBe(404);
    // A deal already taken stays the player's to use, like a checkout already open.
    expect((await call(world, ana, 'GET', '/api/v1/coupons')).body).toMatchObject({ coupons: [{ offer: 'Free syrup with any stack' }] });
  });

  it('a closed Plus gate never blocks Stripe’s webhook or a member’s perks', async () => {
    await gate(dean, 'plus', 'revoke', { reason: 'Pausing new subscriptions.' });
    stripe.subs.set('sub_ana', {
      id: 'sub_ana', customerId: 'cus_ana', status: 'active', currentPeriodStart: new Date(NOW), currentPeriodEnd: new Date(Date.parse(NOW) + 30 * DAY),
      cancelAtPeriodEnd: false, amountCents: 499, currency: 'usd', userId: ana.userId, latestInvoicePaid: true,
    });
    expect(await deliver('customer.subscription.updated', { id: 'sub_ana', object: 'subscription' })).toBe(200);
    const page = (await call<platform.PlusResponse>(world, ana, 'GET', '/api/v1/plus')).body;
    expect(page).toMatchObject({ open: false, me: { plus: true, canManage: true } });
    expect((await call(world, ana, 'POST', '/api/v1/plus/portal', {})).status).toBe(200);
  });

  it('only admins reach the gates', async () => {
    const mona = await signIn(world, 'mona');
    await promote(mona, 'moderator');
    for (const who of [ana, mona]) {
      expect((await gates(who)).status).toBe(403);
      expect((await gate(who, 'ads', 'propose', { evidence, reason: 'x' })).status).toBe(403);
    }
    expect((await gate(dean, 'casino', 'propose', { evidence, reason: 'x' })).status).toBe(404);
  });
});
