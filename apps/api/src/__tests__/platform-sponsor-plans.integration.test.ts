// A shop's plan (docs/SPONSORS.md §14), through the real app and database: opened by staff, paid on
// Stripe's page, the code on only while Stripe says the period is paid, a pause staff set for a shop that asks,
// cancelling, and the shop's own address as the only key to its page.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { feed, platform } from '@quad/core';
import type { Payments } from '../platform/platform.js';
import { signForTest, type StripeClient, type StripePrice, type StripeSubscription } from '../platform/stripe.js';
import { FakeInvoices } from './fake-invoices.js';
import { PLATFORM_HOST, call, makeWorld, outsider, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-20T18:00:00.000Z';
const DAY = 24 * 3600_000;
const SECRET = 'whsec_test_only_not_a_real_secret';
const SUB = 'sub_shop_plan_1';
const at = (days: number): Date => new Date(Date.parse(NOW) + days * DAY);

class FakeStripe extends FakeInvoices {
  prices = new Map<string, StripePrice>([
    ['price_shop_month', { amountCents: 4900, currency: 'usd', interval: 'month' }],
    ['price_shop_year', { amountCents: 39900, currency: 'usd', interval: 'year' }],
  ]);
  portals: string[] = [];
  async createCheckout(): Promise<never> { throw new Error('not under test'); }
  async createPortal(input: { customerId: string; returnUrl: string }): Promise<{ url: string }> {
    this.portals.push(input.returnUrl);
    return { url: 'https://billing.stripe.com/p/session/test_shop' };
  }
  async getSubscription(id: string): Promise<StripeSubscription | null> { return this.planSubs.get(id) ?? null; }
  async cancelSubscription(id: string): Promise<StripeSubscription | null> {
    const had = this.planSubs.get(id);
    return had ? this.planSub(id, { planId: had.planId ?? null, status: 'canceled', cancelAtPeriodEnd: false }) : null;
  }
  async getPrice(id: string): Promise<StripePrice | null> { return this.prices.get(id) ?? null; }
  async createPaymentCheckout(): Promise<never> { throw new Error('not under test'); }
  async getCheckoutSession(): Promise<null> { return null; }
}

let world: World;
let stripe: FakeStripe;
let ana: Player;
let dean: Player;
let rosa: Player;
let events = 0;

type Opened = platform.PlanLinkResponse;
const open = (p: Player, payload: Record<string, unknown>) => call<Opened>(world, p, 'POST', '/api/v1/staff/sponsor-plans', payload);
const desk = (p: Player) => call<platform.StaffSponsorsResponse>(world, p, 'GET', '/api/v1/staff/sponsors');
const tokenOf = (url: string): string => url.split('/partners/plan/')[1] ?? '';
const view = (token: string) => call<platform.ShopPlanResponse>(world, null, 'GET', `/api/v1/partners/plan/${token}`);
const act = (token: string, what: string, payload: Record<string, unknown> = {}) => call<platform.ShopPlanResponse & { url?: string }>(world, null, 'POST', `/api/v1/partners/plan/${token}/${what}`, payload);
const pauseBy = (p: Player, planId: string, payload: Record<string, unknown>) => call<platform.StaffPlan>(world, p, 'POST', `/api/v1/staff/sponsor-plans/${planId}/pause`, payload);
const catchUp = (p: Player) => call<feed.FeedResponse>(world, p, 'GET', '/api/v1/feed');

async function shop(name: string): Promise<string> {
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsors', { name, category: 'food' });
  expect(made.status, made.raw).toBe(201);
  return made.body.id;
}

/** A feed placement billed by the shop's plan, made by dean and approved by rosa. */
async function card(sponsorId: string): Promise<string> {
  const made = await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
    sponsorId, slot: 'feed', billing: 'plan', text: 'Pancakes after class, every night.', link: 'https://griddle.example.com/menu',
    startsAt: at(-1).toISOString(), endsAt: at(300).toISOString(),
  });
  expect(made.status, made.raw).toBe(201);
  expect((await call(world, rosa, 'POST', `/api/v1/staff/sponsor-placements/${made.body.id}/approve`, {})).status).toBe(200);
  return made.body.id;
}

async function deliver(type: string, object: Record<string, unknown>, opts: { id?: string; signature?: string } = {}): Promise<number> {
  const raw = JSON.stringify({ id: opts.id ?? `evt_plan_${++events}`, object: 'event', type, data: { object } });
  const res = await world.app.inject({
    method: 'POST', url: '/api/v1/plus/webhook',
    headers: { host: PLATFORM_HOST, 'content-type': 'application/json; charset=utf-8', 'stripe-signature': opts.signature ?? signForTest(raw, SECRET, new Date(world.clock.now)) },
    payload: raw,
  });
  return res.statusCode;
}
/** Stripe says something happened to the subscription; what it is now is whatever the fake holds. */
const subEvent = (type: string, planId: string | null, id = SUB) => deliver(type, { id, object: 'subscription', metadata: planId ? { sponsor_plan_id: planId } : {} });

const stateOf = async (placementId: string): Promise<string | undefined> => (await desk(dean)).body.placements.find((p) => p.id === placementId)?.state;

async function fresh(over: Partial<Payments> | null = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  stripe = new FakeStripe();
  const payments: Payments = {
    stripe: stripe as StripeClient, priceId: 'price_plus_monthly', webhookSecret: SECRET, sponsorTax: 'none',
    shopPrices: { month: 'price_shop_month', year: 'price_shop_year' }, ...over,
  };
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600, ...(over ? { payments } : {}) });
  ana = await signIn(world, 'ana');
  dean = await signIn(world, 'dean');
  rosa = await signIn(world, 'rosa');
  await promote(dean, 'admin');
  await promote(rosa, 'admin');
}

/** A monthly plan opened by dean and paid: Stripe's subscription runs to `days` from now. */
async function running(days = 30, interval: 'month' | 'year' = 'month'): Promise<{ sponsorId: string; planId: string; token: string }> {
  const sponsorId = await shop('Griddle House');
  const made = await open(dean, { sponsorId, interval, email: 'owner@griddle.example.com' });
  expect(made.status, made.raw).toBe(201);
  const planId = made.body.plan.id;
  stripe.planSub(SUB, { planId, currentPeriodStart: at(0), currentPeriodEnd: at(days), amountCents: interval === 'month' ? 4900 : 39900 });
  expect(await subEvent('customer.subscription.created', planId)).toBe(200);
  return { sponsorId, planId, token: tokenOf(made.body.manageUrl) };
}

beforeEach(() => fresh());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('opening a plan', () => {
  it('SPONSOR-PLAN-1: the price a shop is shown is the one Stripe charges, and none is shown when none is set', async () => {
    const res = await call<platform.PlanPricesResponse>(world, null, 'GET', '/api/v1/partners/plans');
    expect(res.body).toEqual({ month: { amountCents: 4900, currency: 'usd' }, year: { amountCents: 39900, currency: 'usd' } });
    // A price that bills every three months is not a monthly price.
    await fresh();
    stripe.prices.set('price_shop_month', { amountCents: 12000, currency: 'usd', interval: 'month', intervalCount: 3 });
    expect((await call<platform.PlanPricesResponse>(world, null, 'GET', '/api/v1/partners/plans')).body.month).toBeNull();
    // A yearly setting that points at a monthly price is not sold as a year.
    await fresh({ shopPrices: { month: 'price_shop_month', year: 'price_shop_month' } });
    expect((await call<platform.PlanPricesResponse>(world, null, 'GET', '/api/v1/partners/plans')).body).toEqual({ month: { amountCents: 4900, currency: 'usd' }, year: null });
    await fresh({ shopPrices: {} });
    expect((await call<platform.PlanPricesResponse>(world, null, 'GET', '/api/v1/partners/plans')).body).toEqual({ month: null, year: null });
    const sponsorId = await shop('Griddle House');
    expect((await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' })).status).toBe(503);
    expect((await desk(dean)).body.planSales.open).toBe(false);
  });

  it('SPONSOR-PLAN-2: an admin opens a plan and gets a payment page and the shop\'s own address; nothing is live yet', async () => {
    const sponsorId = await shop('Griddle House');
    const placementId = await card(sponsorId);
    expect((await open(ana, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' })).status).toBe(403);
    expect((await open(dean, { sponsorId, interval: 'week', email: 'owner@griddle.example.com' })).status).toBe(422);
    expect((await open(dean, { sponsorId, interval: 'month' })).status).toBe(422);
    const made = await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' });
    expect(made.status, made.raw).toBe(201);
    expect(made.body.payUrl).toContain('checkout.stripe.com');
    expect(made.body.plan).toMatchObject({ status: 'pending', live: false, interval: 'month' });
    const sent = stripe.planCheckouts[0];
    expect(sent).toMatchObject({ priceId: 'price_shop_month', planId: made.body.plan.id, customerId: 'cus_shop_1', tax: 'none' });
    const token = tokenOf(made.body.manageUrl);
    expect(token).toHaveLength(43);
    expect(sent?.successUrl).toBe(`${made.body.manageUrl}?paid=1`);
    // Only the hash of the address is kept.
    const row = await prisma.sponsorPlan.findUniqueOrThrow({ where: { id: made.body.plan.id } });
    expect(row.manageHash).not.toContain(token);
    expect(JSON.stringify((await desk(dean)).body)).not.toContain(token);
    expect(await stateOf(placementId)).toBe('unpaid');
    expect((await view(token)).body).toMatchObject({ shop: 'Griddle House', status: 'pending', live: false });
    // The shop can ask for a fresh payment page itself.
    expect((await act(token, 'pay')).body.url).toContain('checkout.stripe.com');
  });

  it('SPONSOR-PLAN-3: returning from Stripe marks nothing; only a signed event about a paid subscription turns the code on', async () => {
    const sponsorId = await shop('Griddle House');
    const placementId = await card(sponsorId);
    const made = await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' });
    const token = tokenOf(made.body.manageUrl);
    expect((await call(world, null, 'GET', `/api/v1/partners/plan/${token}?paid=1`)).status).toBe(200);
    expect((await view(token)).body.live).toBe(false);
    // A forged event changes nothing.
    stripe.planSub(SUB, { planId: made.body.plan.id, currentPeriodStart: at(0), currentPeriodEnd: at(30) });
    expect(await subEvent('customer.subscription.created', made.body.plan.id, SUB)).toBe(200);
    expect(await deliver('customer.subscription.updated', { id: SUB, object: 'subscription' }, { signature: 't=1,v1=00' })).toBe(400);
    const seen = await view(token);
    expect(seen.body).toMatchObject({ status: 'active', live: true, amountCents: 4900, liveUntil: at(30).toISOString() });
    expect(await stateOf(placementId)).toBe('live');
    // The same event again is taken once.
    expect(await deliver('customer.subscription.updated', { id: SUB, object: 'subscription' }, { id: 'evt_same' })).toBe(200);
    expect(await deliver('customer.subscription.updated', { id: SUB, object: 'subscription' }, { id: 'evt_same' })).toBe(200);
    expect(await prisma.staffAction.count({ where: { action: 'sponsor.plan.active' } })).toBe(1);
  });

  it('SPONSOR-PLAN-4: a subscription that is not paid yet opens nothing, and a second one for the same plan is flagged, not bound', async () => {
    const sponsorId = await shop('Griddle House');
    const made = await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' });
    const planId = made.body.plan.id;
    const token = tokenOf(made.body.manageUrl);
    stripe.planSub(SUB, { planId, status: 'incomplete', latestInvoicePaid: false, currentPeriodEnd: at(30) });
    expect(await subEvent('customer.subscription.created', planId)).toBe(200);
    expect((await view(token)).body).toMatchObject({ status: 'pending', live: false });
    stripe.planSub(SUB, { planId, status: 'active', latestInvoicePaid: true });
    expect(await subEvent('customer.subscription.updated', planId)).toBe(200);
    expect((await view(token)).body.live).toBe(true);
    stripe.planSub('sub_shop_plan_2', { planId, currentPeriodEnd: at(400) });
    expect(await subEvent('customer.subscription.created', planId, 'sub_shop_plan_2')).toBe(200);
    expect((await view(token)).body.liveUntil).toBe(at(30).toISOString());
    expect((await prisma.sponsorPlan.findUniqueOrThrow({ where: { id: planId } })).stripeSubscriptionId).toBe(SUB);
    // A shop with a plan running is not opened a second one.
    expect((await open(dean, { sponsorId, interval: 'year' })).status).toBe(409);
  });

  it('SPONSOR-PLAN-5: once a shop has a billing address, only the operator changes it', async () => {
    const { sponsorId, token } = await running();
    await prisma.sponsorPlan.updateMany({ data: { status: 'ended', liveUntil: at(-1), endedAt: at(-1) } });
    expect((await view(token)).body.live).toBe(false);
    expect((await open(rosa, { sponsorId, interval: 'month', email: 'someone-else@example.com' })).status).toBe(403);
    expect(stripe.customers.get('cus_shop_1')?.email).toBe('owner@griddle.example.com');
    const again = await open(rosa, { sponsorId, interval: 'year' });
    expect(again.status, again.raw).toBe(201);
    expect(stripe.planCheckouts.at(-1)).toMatchObject({ priceId: 'price_shop_year', customerId: 'cus_shop_1' });
    // A new plan gets a new address; the old one is dead.
    expect((await view(token)).status).toBe(404);
  });
});

describe('the code follows payment', () => {
  it('SPONSOR-PLAN-6: a renewal extends the code only once its invoice is paid; a failed one gets three days, then the code is off', async () => {
    const { sponsorId, planId, token } = await running(30);
    const placementId = await card(sponsorId);
    const id = (await call<{ id: string }>(world, dean, 'POST', '/api/v1/staff/sponsor-placements', {
      sponsorId, slot: 'feed', billing: 'plan', text: 'Second card.', link: 'https://griddle.example.com/menu', startsAt: at(-1).toISOString(), endsAt: at(300).toISOString(),
    })).status;
    expect(id).toBe(201);
    expect((await catchUp(ana)).status).toBe(200);
    world.clock.now = at(30).getTime() + 60_000;
    // Stripe has moved the period on, but the new invoice is still a draft.
    stripe.planSub(SUB, { planId, currentPeriodStart: at(30), currentPeriodEnd: at(60), latestInvoicePaid: false });
    expect(await subEvent('customer.subscription.updated', planId)).toBe(200);
    expect((await view(token)).body).toMatchObject({ live: true, liveUntil: at(30).toISOString() });
    // The charge fails.
    stripe.planSub(SUB, { planId, status: 'past_due' });
    expect(await deliver('invoice.payment_failed', { id: 'in_plan_2', object: 'invoice', subscription: SUB })).toBe(200);
    expect((await view(token)).body).toMatchObject({ status: 'past_due', live: true });
    expect(await stateOf(placementId)).toBe('live');
    world.clock.now = at(33).getTime() + 120_000;
    expect((await view(token)).body).toMatchObject({ status: 'past_due', live: false });
    // The page that says "fix your card" also lets the shop walk away, and Stripe then stops trying the card.
    expect(await stateOf(placementId)).toBe('unpaid');
    expect(await stateOf(placementId)).toBe('unpaid');
    // The card goes through on a retry: the code is back for the period that was paid.
    stripe.planSub(SUB, { planId, status: 'active', latestInvoicePaid: true });
    expect(await deliver('invoice.paid', { id: 'in_plan_2', object: 'invoice', subscription: SUB })).toBe(200);
    expect((await view(token)).body).toMatchObject({ status: 'active', live: true, liveUntil: at(60).toISOString() });
    expect(await stateOf(placementId)).toBe('live');
  });

  it('SPONSOR-PLAN-7: an admin pauses a monthly plan for 1 to 4 months, never the shop: the paid month runs out, nothing is charged, and it comes back', async () => {
    const { sponsorId, planId, token } = await running(10);
    const placementId = await card(sponsorId);
    // The shop's own address has no pause.
    expect((await act(token, 'pause', { months: 3 })).status).toBe(404);
    expect((await pauseBy(ana, planId, { months: 3, reason: 'Closed for the summer.' })).status).toBe(403);
    expect((await pauseBy(dean, planId, { months: 3 })).status).toBe(422);
    expect((await pauseBy(dean, planId, { months: 0, reason: 'Closed for the summer.' })).status).toBe(422);
    expect((await pauseBy(dean, planId, { months: 5, reason: 'Closed for the summer.' })).status).toBe(422);
    const paused = await pauseBy(dean, planId, { months: 3, reason: 'Closed for the summer.' });
    expect(paused.status, paused.raw).toBe(200);
    expect(await prisma.staffAction.count({ where: { action: 'sponsor.plan.pause', targetId: planId } })).toBe(1);
    expect(paused.body.pausedUntil).not.toBeNull();
    expect(paused.body.live).toBe(true);
    world.clock.now = at(11).getTime();
    // Stripe keeps the subscription active through a pause and voids the invoice: nothing was paid.
    stripe.planSub(SUB, { planId, currentPeriodStart: at(10), currentPeriodEnd: at(40), latestInvoicePaid: false });
    expect(await subEvent('customer.subscription.updated', planId)).toBe(200);
    expect((await view(token)).body).toMatchObject({ status: 'active', live: false });
    expect(await stateOf(placementId)).toBe('unpaid');
    const back = await act(token, 'resume');
    expect(back.status, back.raw).toBe(200);
    expect(back.body.pausedUntil).toBeNull();
    // Coming back from a pause pays for nothing by itself: the code stays off until an invoice is paid.
    expect(back.body.live).toBe(false);
    expect(await stateOf(placementId)).toBe('unpaid');
    expect((await act(token, 'resume')).status).toBe(409);
    stripe.planSub(SUB, { planId, currentPeriodStart: at(11), currentPeriodEnd: at(41), latestInvoicePaid: true });
    expect(await deliver('invoice.paid', { id: 'in_plan_3', object: 'invoice', subscription: SUB })).toBe(200);
    expect((await view(token)).body).toMatchObject({ live: true, liveUntil: at(41).toISOString() });
  });

  it('SPONSOR-PLAN-8: a yearly plan does not pause', async () => {
    const { planId, token } = await running(365, 'year');
    const seen = await view(token);
    expect(seen.body).toMatchObject({ interval: 'year', amountCents: 39900 });
    expect((await pauseBy(dean, planId, { months: 2, reason: 'Asked.' })).status).toBe(409);
  });

  it('SPONSOR-PLAN-9: cancelling keeps what was paid for, can be taken back, and ends the code when the period does', async () => {
    const { sponsorId, planId, token } = await running(30);
    const placementId = await card(sponsorId);
    const cancelled = await act(token, 'cancel');
    expect(cancelled.status, cancelled.raw).toBe(200);
    expect(cancelled.body).toMatchObject({ cancelAtPeriodEnd: true, live: true, liveUntil: at(30).toISOString() });
    expect((await act(token, 'keep')).body.cancelAtPeriodEnd).toBe(false);
    expect((await act(token, 'keep')).status).toBe(409);
    expect((await act(token, 'cancel')).body.cancelAtPeriodEnd).toBe(true);
    world.clock.now = at(30).getTime() + 1000;
    stripe.planSub(SUB, { planId, status: 'canceled' });
    expect(await subEvent('customer.subscription.deleted', planId)).toBe(200);
    expect((await view(token)).body).toMatchObject({ status: 'ended', live: false });
    expect(await stateOf(placementId)).toBe('unpaid');
    expect((await act(token, 'cancel')).status).toBe(409);
  });

  it('SPONSOR-PLAN-10: the operator ends a plan now, with a reason; an admin cannot', async () => {
    const { sponsorId, planId, token } = await running(30);
    const placementId = await card(sponsorId);
    const end = (p: Player, payload: Record<string, unknown>) => call(world, p, 'POST', `/api/v1/staff/sponsor-plans/${planId}/end`, payload);
    expect((await end(rosa, { reason: 'Asked to stop.' })).status).toBe(403);
    await promote(rosa, 'operator');
    expect((await end(rosa, {})).status).toBe(422);
    expect((await end(rosa, { reason: 'Sells something we do not take.' })).status).toBe(200);
    expect((await view(token)).body).toMatchObject({ status: 'ended', live: false });
    expect(await stateOf(placementId)).toBe('unpaid');
    const logged = await prisma.staffAction.findFirstOrThrow({ where: { action: 'sponsor.plan.ended' } });
    expect(logged.details).toMatchObject({ reason: 'Sells something we do not take.' });
  });

  it('SPONSOR-PLAN-14: cancelling after a failed renewal ends the plan now, so the card is not tried again', async () => {
    const { planId, token } = await running(30);
    world.clock.now = at(31).getTime();
    stripe.planSub(SUB, { planId, status: 'past_due', currentPeriodStart: at(30), currentPeriodEnd: at(60), latestInvoicePaid: false });
    expect(await deliver('invoice.payment_failed', { id: 'in_plan_9', object: 'invoice', subscription: SUB })).toBe(200);
    expect((await view(token)).body).toMatchObject({ status: 'past_due', live: true });
    const gone = await act(token, 'cancel');
    expect(gone.status, gone.raw).toBe(200);
    expect(gone.body).toMatchObject({ status: 'ended', live: false });
    expect(stripe.planSubs.get(SUB)?.status).toBe('canceled');
  });

  it('SPONSOR-PLAN-15: a plan is what was bought: an old monthly payment link paid after the plan was reopened as yearly makes it monthly', async () => {
    const sponsorId = await shop('Griddle House');
    const first = await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' });
    const again = await open(dean, { sponsorId, interval: 'year' });
    expect(again.body.plan).toMatchObject({ id: first.body.plan.id, interval: 'year' });
    const token = tokenOf(again.body.manageUrl);
    stripe.planSub(SUB, { planId: first.body.plan.id, interval: 'month', currentPeriodEnd: at(30) });
    expect(await subEvent('customer.subscription.created', first.body.plan.id)).toBe(200);
    expect((await view(token)).body).toMatchObject({ interval: 'month', live: true, amountCents: 4900 });
  });

  it('SPONSOR-PLAN-16: two subscriptions paid at the same moment for one plan: one is bound, the other is not', async () => {
    const sponsorId = await shop('Griddle House');
    const made = await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' });
    const planId = made.body.plan.id;
    stripe.planSub(SUB, { planId, currentPeriodEnd: at(30) });
    stripe.planSub('sub_shop_plan_2', { planId, currentPeriodEnd: at(31) });
    const codes = await Promise.all([subEvent('customer.subscription.created', planId), subEvent('customer.subscription.created', planId, 'sub_shop_plan_2')]);
    expect(codes).toEqual([200, 200]);
    const row = await prisma.sponsorPlan.findUniqueOrThrow({ where: { id: planId } });
    const bound = row.stripeSubscriptionId;
    expect([SUB, 'sub_shop_plan_2']).toContain(bound);
    // Whichever lost stays unbound, whatever arrives about it later.
    const other = bound === SUB ? 'sub_shop_plan_2' : SUB;
    expect(await subEvent('customer.subscription.updated', planId, other)).toBe(200);
    expect((await prisma.sponsorPlan.findUniqueOrThrow({ where: { id: planId } })).stripeSubscriptionId).toBe(bound);
    expect(await prisma.staffAction.count({ where: { action: 'sponsor.plan.active' } })).toBe(1);
  });

  it('SPONSOR-PLAN-20: reopening an unpaid plan while its payment lands never wipes the payment', async () => {
    const sponsorId = await shop('Griddle House');
    const made = await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' });
    const planId = made.body.plan.id;
    stripe.planSub(SUB, { planId, currentPeriodStart: at(0), currentPeriodEnd: at(30), amountCents: 4900 });
    const [again, event] = await Promise.all([open(dean, { sponsorId, interval: 'month' }), subEvent('customer.subscription.created', planId)]);
    expect(event).toBe(200);
    expect([201, 409]).toContain(again.status);
    const row = await prisma.sponsorPlan.findUniqueOrThrow({ where: { id: planId } });
    expect(row).toMatchObject({ status: 'active', stripeSubscriptionId: SUB, liveUntil: at(30) });
    // And once it is paid, reopening is refused.
    expect((await open(dean, { sponsorId, interval: 'month' })).status).toBe(409);
  });

  it('SPONSOR-PLAN-17: when Stripe cannot make the shop a customer nothing is opened, and no link is handed out', async () => {
    const sponsorId = await shop('Griddle House');
    stripe.invoicesDown = true;
    const res = await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' });
    expect(res.status).toBe(502);
    expect(await prisma.sponsorPlan.count()).toBe(0);
    stripe.invoicesDown = false;
    expect((await open(dean, { sponsorId, interval: 'month', email: 'owner@griddle.example.com' })).status).toBe(201);
  });

  it('SPONSOR-PLAN-18: a change is stored as Stripe has the plan after it, not as the call answered', async () => {
    const { planId } = await running(30);
    // The pause is answered, and before it is stored Stripe ends the subscription.
    const pause = stripe.pauseSubscription.bind(stripe);
    stripe.pauseSubscription = async (id, until) => {
      const answered = await pause(id, until);
      stripe.planSub(SUB, { planId, status: 'canceled', pausedUntil: null });
      return answered;
    };
    const res = await pauseBy(dean, planId, { months: 2, reason: 'Asked.' });
    expect(res.status, res.raw).toBe(200);
    expect(res.body).toMatchObject({ status: 'ended', pausedUntil: null });
  });
});

describe('the shop\'s own address', () => {
  it('SPONSOR-PLAN-19: an admin sees, reopens and re-addresses only plans opened at their own campus; the operator any', async () => {
    const { sponsorId, planId, token } = await running();
    await outsider('zed');
    await prisma.sponsorPlan.updateMany({ where: { id: planId }, data: { tenantId: 'ten_other' } });
    expect((await desk(dean)).body.plans).toEqual([]);
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsor-plans/${planId}/link`, {})).status).toBe(404);
    expect((await view(token)).status).toBe(200);
    // Nor reopen it once it has ended, which would also replace the address.
    await prisma.sponsorPlan.updateMany({ where: { id: planId }, data: { status: 'ended', liveUntil: at(-1), endedAt: at(-1) } });
    expect((await open(dean, { sponsorId, interval: 'month' })).status).toBe(409);
    expect((await view(token)).status).toBe(200);
    await promote(dean, 'operator');
    expect((await desk(dean)).body.plans).toHaveLength(1);
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsor-plans/${planId}/link`, {})).status).toBe(200);
    expect((await view(token)).status).toBe(404);
  });

  it('SPONSOR-PLAN-11: a wrong address opens nothing, a new one replaces the old, and Stripe\'s page comes back to it', async () => {
    const { sponsorId, planId, token } = await running();
    // The shop's page is drawn as that shop: its look goes with the plan.
    expect((await view(token)).body.look).toMatchObject({ kind: 'shop', logo: null });
    expect((await call(world, dean, 'POST', `/api/v1/staff/sponsors/${sponsorId}/look`, { kind: 'pancakes', color: '#e5484d' })).status).toBe(200);
    expect((await view(token)).body.look).toEqual({ kind: 'pancakes', color: '#e5484d', logo: null });
    expect((await view('x'.repeat(43))).status).toBe(404);
    expect((await view('short')).status).toBe(404);
    expect((await act('x'.repeat(43), 'cancel')).status).toBe(404);
    const portal = await act(token, 'portal');
    expect(portal.body.url).toContain('billing.stripe.com');
    expect(stripe.portals[0]).toContain(`/partners/plan/${token}`);
    expect((await call(world, ana, 'POST', `/api/v1/staff/sponsor-plans/${planId}/link`, {})).status).toBe(403);
    const relinked = await call<Opened>(world, dean, 'POST', `/api/v1/staff/sponsor-plans/${planId}/link`, {});
    expect(relinked.status, relinked.raw).toBe(200);
    const next = tokenOf(relinked.body.manageUrl);
    expect(next).not.toBe(token);
    expect((await view(token)).status).toBe(404);
    expect((await view(next)).body.live).toBe(true);
  });

  it('SPONSOR-PLAN-12: when Stripe is down a change says so and changes nothing, and the event is asked for again', async () => {
    const { planId, token } = await running();
    stripe.plansDown = true;
    expect((await act(token, 'cancel')).status).toBe(502);
    expect((await view(token)).body.cancelAtPeriodEnd).toBe(false);
    stripe.plansDown = false;
    const down = stripe.getSubscription.bind(stripe);
    const { StripeError } = await import('../platform/stripe.js');
    stripe.getSubscription = async () => { throw new StripeError(500); };
    expect(await deliver('customer.subscription.updated', { id: SUB, object: 'subscription', metadata: { sponsor_plan_id: planId } }, { id: 'evt_retry' })).toBe(503);
    stripe.getSubscription = down;
    stripe.planSub(SUB, { planId, cancelAtPeriodEnd: true });
    expect(await deliver('customer.subscription.updated', { id: SUB, object: 'subscription', metadata: { sponsor_plan_id: planId } }, { id: 'evt_retry' })).toBe(200);
    expect((await view(token)).body.cancelAtPeriodEnd).toBe(true);
  });

  it('SPONSOR-PLAN-13: a player\'s own subscription is never taken for a shop\'s plan', async () => {
    await running();
    const before = await prisma.sponsorPlan.findFirstOrThrow();
    expect(await deliver('customer.subscription.updated', { id: 'sub_some_player', object: 'subscription', metadata: { user_id: ana.id } })).toBe(200);
    expect((await prisma.sponsorPlan.findFirstOrThrow()).updatedAt).toEqual(before.updatedAt);
  });
});

describe('the least a plan can cost (docs/SPONSORS.md §17)', () => {
  const costs = { monthly: { server: 9_000, services: 2_000, tags: 3_000, help: 0, dues: 1_000 }, feeBps: 290, feeCents: 30, marginBps: 2_000 };
  const read = (p: Player | null) => call<platform.ShopFloorResponse>(world, p, 'GET', '/api/v1/staff/shop-floor');
  const give = (p: Player | null, payload: Record<string, unknown>) => call<platform.ShopFloorResponse>(world, p, 'PUT', '/api/v1/staff/shop-floor', payload);

  it('SPONSOR-FLOOR-1: is the operator’s alone, to read and to set', async () => {
    for (const [who, status] of [[null, 401], [ana, 403], [dean, 403]] as const) {
      expect((await read(who)).status).toBe(status);
      expect((await give(who, costs)).status).toBe(status);
    }
    expect(await prisma.shopCosts.count()).toBe(0);
  });

  it('SPONSOR-FLOOR-2: is unknown until every cost is given, then follows the shops paying and Stripe’s price', async () => {
    await promote(rosa, 'operator');
    expect((await read(rosa)).body).toEqual({ costs: null, setAt: null, paying: 0, floors: [], prices: [] });
    const short = await give(rosa, { ...costs, monthly: { server: 9_000 } });
    expect([short.status, short.raw.includes('Domain, email and other services')]).toEqual([422, true]);
    expect(await prisma.shopCosts.count()).toBe(0);

    const set = await give(rosa, costs);
    expect(set.status, set.raw).toBe(200);
    expect(set.body).toMatchObject({ costs, setAt: NOW, paying: 0 });
    // $150 a month: four shops at $49, five at $399 a year. No shop pays yet, so nobody can say it is under.
    expect(set.body.prices).toEqual([{ interval: 'month', cents: 4_900, covers: 4, under: null }, { interval: 'year', cents: 39_900, covers: 5, under: null }]);

    await running();
    const one = (await read(rosa)).body;
    expect([one.paying, one.floors.find((r) => r.now)?.shops, one.prices.map((p) => p.under)]).toEqual([1, 1, [true, true]]);
    // The paid month ends and is not renewed: nobody pays any more.
    world.clock.now = at(40).getTime();
    expect((await read(rosa)).body.paying).toBe(0);
  });

  it('SPONSOR-FLOOR-3: keeps the costs it had, and the staff log says they changed without the amounts', async () => {
    await promote(rosa, 'operator');
    await give(rosa, costs);
    world.clock.now += 60_000;
    expect((await give(rosa, { ...costs, marginBps: 0 })).body.costs?.marginBps).toBe(0);
    expect(await prisma.shopCosts.count()).toBe(2);
    const log = await prisma.staffAction.findMany({ where: { action: 'sponsor.costs' } });
    expect([log.length, log.every((l) => l.details === null)]).toEqual([2, true]);
  });
});
