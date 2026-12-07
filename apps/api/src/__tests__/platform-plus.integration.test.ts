// Afterclass+ (docs/PAYMENTS.md): closed without Stripe, the 18+ gate, signed and idempotent webhooks,
// the subscription following Stripe's status, the monthly tickets once per paid period, the
// entitlement, cancelling through the portal, and staff counts that leave load-test accounts out.
// Stripe itself is a fake: nothing here reaches it.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { CATALOG } from '../platform/catalog.js';
import type { Payments } from '../platform/platform.js';
import { signForTest, StripeError, type StripeCheckout, type StripeClient, type StripePrice, type StripeSubscription } from '../platform/stripe.js';
import { PLATFORM_HOST, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const SECRET = 'whsec_test_only_not_a_real_secret';
const DAY = 24 * 3600 * 1000;
const START = Date.parse('2026-12-18T15:00:00.000Z');

class FakeStripe implements StripeClient {
  readonly subs = new Map<string, StripeSubscription>();
  readonly checkouts: Array<{ userId: string; customerId: string | null; priceId: string }> = [];
  readonly portals: string[] = [];
  readonly cancels: string[] = [];
  price: StripePrice | null = { amountCents: 499, currency: 'usd', interval: 'month' };
  down = false;
  /** Set to make the next read take its snapshot, say so on `read`, then wait for `release`. */
  hold: { read: () => void; release: Promise<void> } | null = null;

  async createCheckout(input: { userId: string; customerId: string | null; priceId: string }): Promise<{ url: string }> {
    this.checkouts.push({ userId: input.userId, customerId: input.customerId, priceId: input.priceId });
    return { url: `https://checkout.stripe.com/c/pay/cs_test_${this.checkouts.length}` };
  }
  async createPortal(input: { customerId: string }): Promise<{ url: string }> {
    this.portals.push(input.customerId);
    return { url: 'https://billing.stripe.com/p/session/test_1' };
  }
  async getSubscription(id: string): Promise<StripeSubscription | null> {
    if (this.down) throw new StripeError(500);
    const snapshot = this.subs.get(id) ?? null;
    const hold = this.hold;
    if (hold) {
      this.hold = null;
      hold.read();
      await hold.release;
    }
    return snapshot;
  }
  async cancelSubscription(id: string): Promise<StripeSubscription | null> {
    if (this.down) throw new StripeError(500);
    const sub = this.subs.get(id);
    if (!sub) return null;
    if (sub.status === 'canceled') throw new StripeError(400);
    const ended = { ...sub, status: 'canceled' };
    this.subs.set(id, ended);
    this.cancels.push(id);
    return ended;
  }
  async getPrice(): Promise<StripePrice | null> {
    return this.price;
  }
  async createPaymentCheckout(): Promise<{ id: string; url: string }> {
    throw new Error('the store is not under test here');
  }
  async getCheckoutSession(): Promise<StripeCheckout | null> {
    return null;
  }
}

let world: World;
let stripe: FakeStripe;
let ana: Player;
let admin: Player;
let events = 0;

const payments = (): Payments => ({ stripe, priceId: 'price_plus_monthly', webhookSecret: SECRET });
const page = (p: Player) => call<platform.PlusResponse>(world, p, 'GET', '/api/v1/plus');
const checkout = (p: Player, payload: unknown = { adult: true }) => call<platform.PlusRedirect>(world, p, 'POST', '/api/v1/plus/checkout', payload);
const granted = async (p: Player): Promise<number> => prisma.ledgerEntry.count({ where: { userId: p.userId, kind: 'plus.grant' } });
const balance = async (p: Player): Promise<number> => (await prisma.wallet.findUnique({ where: { userId: p.userId } }))?.balance ?? 0;

/** Stripe's current view of one subscription; the webhook reads it from here. */
function subscribe(p: Player, over: Partial<StripeSubscription> = {}): StripeSubscription {
  const sub: StripeSubscription = {
    id: `sub_${p.handle}`,
    customerId: `cus_${p.handle}`,
    status: 'active',
    currentPeriodStart: new Date(world.clock.now),
    currentPeriodEnd: new Date(world.clock.now + 30 * DAY),
    cancelAtPeriodEnd: false,
    amountCents: 499,
    currency: 'usd',
    userId: p.userId,
    latestInvoicePaid: true,
    ...over,
  };
  stripe.subs.set(sub.id, sub);
  return sub;
}

/** POST an event to the webhook, signed as Stripe would sign it (or with `signature`). */
async function deliver(type: string, object: Record<string, unknown>, opts: { id?: string; signature?: string } = {}) {
  const raw = JSON.stringify({ id: opts.id ?? `evt_${++events}`, object: 'event', type, data: { object } });
  const res = await world.app.inject({
    method: 'POST',
    url: '/api/v1/plus/webhook',
    headers: { host: PLATFORM_HOST, 'content-type': 'application/json; charset=utf-8', 'stripe-signature': opts.signature ?? signForTest(raw, SECRET, new Date(world.clock.now)) },
    payload: raw,
  });
  return res.statusCode;
}

const updated = (sub: StripeSubscription, id?: string) => deliver('customer.subscription.updated', { id: sub.id, object: 'subscription' }, id ? { id } : {});

async function fresh(withPayments = true): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  await platformRepo.economy.syncCatalog(CATALOG.filter((i) => i.id === 'frm_plus'));
  stripe = new FakeStripe();
  world = await makeWorld({ at: new Date(START).toISOString(), sessionTtlSeconds: 400 * 24 * 3600, ...(withPayments ? { payments: payments() } : {}) });
  ana = await signIn(world, 'ana');
  admin = await signIn(world, 'dean');
  await promote(admin, 'admin');
}

beforeEach(() => fresh());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('without Stripe configured', () => {
  it('the page says it is not open and every money route answers 503', async () => {
    await fresh(false);
    const body = (await page(ana)).body;
    expect(body.open).toBe(false);
    expect(body.price).toBeNull();
    expect(body.me.plus).toBe(false);
    expect((await checkout(ana)).status).toBe(503);
    expect((await call(world, ana, 'POST', '/api/v1/plus/portal', {})).status).toBe(503);
    expect(await deliver('customer.subscription.updated', { id: 'sub_x' })).toBe(503);
    // Nothing was recorded: not even the attestation.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).adultAttestedAt).toBeNull();
  });

  it('a configured Stripe whose price cannot be read is not open either', async () => {
    stripe.price = null;
    expect((await page(ana)).body.open).toBe(false);
    expect((await checkout(ana)).status).toBe(503);
  });
});

describe('checkout and the 18+ gate', () => {
  it('shows the price Stripe has, and the perks', async () => {
    const body = (await page(ana)).body;
    expect(body).toMatchObject({ open: true, price: { amountCents: 499, currency: 'usd', interval: 'month' }, perks: { tickets: 500, item: { name: 'Plus' } }, adFree: false });
    // A changed price shows once the ten-minute copy expires: never a number typed into the app.
    stripe.price = { amountCents: 599, currency: 'usd', interval: 'month' };
    world.clock.now += 11 * 60_000;
    expect((await page(ana)).body.price?.amountCents).toBe(599);
  });

  it('refuses an under-18 answer or no answer, and stores nothing', async () => {
    expect((await checkout(ana, { adult: false })).status).toBe(403);
    expect((await checkout(ana, {})).status).toBe(422);
    expect((await checkout(ana, { adult: 'yes' })).status).toBe(422);
    expect(stripe.checkouts).toHaveLength(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).adultAttestedAt).toBeNull();
    expect((await call(world, null, 'POST', '/api/v1/plus/checkout', { adult: true })).status).toBe(401);
  });

  it('an 18+ answer is stored with its time and opens a Checkout Session for the player', async () => {
    const res = await checkout(ana);
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(stripe.checkouts).toEqual([{ userId: ana.userId, customerId: null, priceId: 'price_plus_monthly' }]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).adultAttestedAt?.getTime()).toBe(world.clock.now);
    expect((await page(ana)).body.me.adultAttestedAt).toBe(new Date(world.clock.now).toISOString());
  });

  it('a load-test account cannot subscribe', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    expect((await checkout(ana)).status).toBe(403);
    expect(stripe.checkouts).toHaveLength(0);
  });
});

describe('the webhook', () => {
  it('refuses a bad or stale signature and stores nothing', async () => {
    const sub = subscribe(ana);
    const object = { id: sub.id, object: 'subscription' };
    expect(await deliver('customer.subscription.created', object, { signature: 't=1,v1=00' })).toBe(400);
    const raw = JSON.stringify({ id: 'evt_old', type: 'customer.subscription.created', data: { object } });
    const stale = signForTest(raw, SECRET, new Date(world.clock.now - 10 * 60_000));
    const res = await world.app.inject({ method: 'POST', url: '/api/v1/plus/webhook', headers: { host: PLATFORM_HOST, 'content-type': 'application/json', 'stripe-signature': stale }, payload: raw });
    expect(res.statusCode).toBe(400);
    expect(await prisma.plusSubscription.count()).toBe(0);
    expect(await prisma.stripeEvent.count()).toBe(0);
  });

  it('checkout completes: the player is a subscriber, gets the month’s tickets and the frame once, and a replay pays nothing', async () => {
    const sub = subscribe(ana);
    const before = await balance(ana);
    expect(await deliver('checkout.session.completed', { object: 'checkout.session', client_reference_id: ana.userId, subscription: sub.id }, { id: 'evt_done' })).toBe(200);
    const body = (await page(ana)).body;
    expect(body.me).toMatchObject({ plus: true, status: 'active', cancelAtPeriodEnd: false, canManage: true, periodEnd: sub.currentPeriodEnd.toISOString() });
    expect(body.adFree).toBe(true);
    expect(await balance(ana)).toBe(before + 500);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'frm_plus' } })).toBe(1);

    // The same event again, and other events about the same paid period: one grant.
    expect(await deliver('checkout.session.completed', { object: 'checkout.session', client_reference_id: ana.userId, subscription: sub.id }, { id: 'evt_done' })).toBe(200);
    expect(await deliver('invoice.paid', { object: 'invoice', parent: { subscription_details: { subscription: sub.id } } })).toBe(200);
    expect(await updated(sub)).toBe(200);
    expect(await granted(ana)).toBe(1);
    expect(await balance(ana)).toBe(before + 500);
    expect(await prisma.stripeEvent.count()).toBe(3);
  });

  it('pays once per period: a renewal pays again, a failed renewal does not, and the frame is granted once', async () => {
    const sub = subscribe(ana);
    await updated(sub);
    world.clock.now += 30 * DAY + 60_000;
    // The renewal's payment failed: past due, no longer a subscriber, nothing paid.
    const late = subscribe(ana, { status: 'past_due', currentPeriodStart: sub.currentPeriodEnd, currentPeriodEnd: new Date(sub.currentPeriodEnd.getTime() + 30 * DAY) });
    await deliver('invoice.payment_failed', { object: 'invoice', subscription: sub.id });
    expect((await page(ana)).body.me).toMatchObject({ plus: false, status: 'past_due' });
    expect(await granted(ana)).toBe(1);
    // Stripe retried and it went through: that period pays once.
    subscribe(ana, { currentPeriodStart: late.currentPeriodStart, currentPeriodEnd: late.currentPeriodEnd });
    await deliver('invoice.paid', { object: 'invoice', parent: { subscription_details: { subscription: sub.id } } });
    await updated(sub);
    expect((await page(ana)).body.me.plus).toBe(true);
    expect(await granted(ana)).toBe(2);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'frm_plus' } })).toBe(1);
    const notes = await prisma.notification.findMany({ where: { userId: ana.userId, type: 'plus.grant' } });
    expect(notes).toHaveLength(2);
  });

  it('a renewal whose invoice is still a draft pays nothing until the invoice is paid', async () => {
    const sub = subscribe(ana);
    await updated(sub);
    world.clock.now = sub.currentPeriodEnd.getTime() + 60_000;
    // Stripe has moved the period on and kept it active, but the new invoice is an unpaid draft.
    const next = { currentPeriodStart: sub.currentPeriodEnd, currentPeriodEnd: new Date(sub.currentPeriodEnd.getTime() + 30 * DAY) };
    subscribe(ana, { ...next, latestInvoicePaid: false });
    await deliver('invoice.created', { object: 'invoice', parent: { subscription_details: { subscription: sub.id } } });
    await updated(sub);
    expect(await granted(ana)).toBe(1);
    subscribe(ana, next);
    await deliver('invoice.paid', { object: 'invoice', parent: { subscription_details: { subscription: sub.id } } });
    expect(await granted(ana)).toBe(2);
  });

  it('a failed renewal cannot be paid for twice: checkout is refused until it is fixed or cancelled', async () => {
    const sub = subscribe(ana);
    await updated(sub);
    subscribe(ana, { status: 'past_due' });
    await updated(sub);
    expect((await checkout(ana)).status).toBe(409);
    subscribe(ana, { status: 'unpaid' });
    await updated(sub);
    expect((await checkout(ana)).status).toBe(409);
    expect(stripe.checkouts).toHaveLength(0);
    subscribe(ana, { status: 'canceled' });
    await updated(sub);
    expect((await checkout(ana)).status).toBe(200);
  });

  it('cancelling keeps it to the end of the paid period, then it ends; a late, older event cannot bring it back', async () => {
    const sub = subscribe(ana);
    await updated(sub);
    subscribe(ana, { cancelAtPeriodEnd: true });
    await updated(sub);
    expect((await page(ana)).body.me).toMatchObject({ plus: true, cancelAtPeriodEnd: true });
    world.clock.now = sub.currentPeriodEnd.getTime() + 1000;
    // Even before Stripe's "deleted" arrives, a period that has ended is not entitled.
    expect((await page(ana)).body.me.plus).toBe(false);
    subscribe(ana, { status: 'canceled', cancelAtPeriodEnd: true });
    await deliver('customer.subscription.deleted', { id: sub.id, object: 'subscription' });
    // An "updated" from before the cancel, delivered late: the webhook reads Stripe's current view.
    await updated(sub);
    expect((await page(ana)).body.me).toMatchObject({ plus: false, status: 'canceled' });
    expect(await granted(ana)).toBe(1);
    // Subscribing again reuses the Stripe customer.
    expect((await checkout(ana)).status).toBe(200);
    expect(stripe.checkouts.at(-1)?.customerId).toBe(sub.customerId);
  });

  it('a Stripe outage answers 503 and lets the retry through', async () => {
    const sub = subscribe(ana);
    stripe.down = true;
    expect(await updated(sub, 'evt_retry')).toBe(503);
    expect(await prisma.stripeEvent.count()).toBe(0);
    stripe.down = false;
    expect(await updated(sub, 'evt_retry')).toBe(200);
    expect((await page(ana)).body.me.plus).toBe(true);
  });

  it('ignores events it does not handle, and subscriptions naming no account here', async () => {
    expect(await deliver('charge.refunded', { id: 'ch_1', object: 'charge' })).toBe(200);
    subscribe(ana, { id: 'sub_ghost', userId: 'nobody' });
    expect(await deliver('customer.subscription.created', { id: 'sub_ghost', object: 'subscription' })).toBe(200);
    expect(await prisma.plusSubscription.count()).toBe(0);
  });

  it('a load-test account is never paid', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    await updated(subscribe(ana));
    expect(await granted(ana)).toBe(0);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'frm_plus' } })).toBe(0);
  });
});

describe('entitlement, managing and counts', () => {
  it('a subscriber cannot buy twice; the badge shows on the profile while it lasts', async () => {
    const ben = await signIn(world, 'ben');
    const badge = async () => (await call<platform.PlayerProfile>(world, ben, 'GET', '/api/v1/players/ana')).body.plus;
    expect(await badge()).toBeUndefined();
    const sub = subscribe(ana);
    await updated(sub);
    expect(await badge()).toBe(true);
    expect((await checkout(ana)).status).toBe(409);
    subscribe(ana, { status: 'canceled' });
    await updated(sub);
    expect(await badge()).toBeUndefined();
  });

  it('a renewal Stripe is retrying blocks a second checkout until it is settled', async () => {
    const sub = subscribe(ana);
    await updated(sub);
    subscribe(ana, { status: 'past_due' });
    await updated(sub);
    expect((await page(ana)).body.me).toMatchObject({ plus: false, status: 'past_due', billing: true });
    expect((await checkout(ana)).status).toBe(409);
    expect(stripe.checkouts).toHaveLength(0);
    subscribe(ana, { status: 'canceled' });
    await updated(sub);
    expect((await page(ana)).body.me.billing).toBe(false);
    expect((await checkout(ana)).status).toBe(200);
  });

  it('shows a subscriber what they renew at, not the price new subscribers pay', async () => {
    await updated(subscribe(ana, { amountCents: 399 }));
    const body = (await page(ana)).body;
    expect(body.price?.amountCents).toBe(499);
    expect(body.me.price).toEqual({ amountCents: 399, currency: 'usd' });
  });

  it('two events for one subscription cannot leave the older read on top', async () => {
    const sub = subscribe(ana);
    let read = (): void => undefined;
    let release = (): void => undefined;
    const reading = new Promise<void>((r) => (read = r));
    stripe.hold = { read, release: new Promise<void>((r) => (release = r)) };
    const first = updated(sub); // reads "active", then stalls
    await reading;
    subscribe(ana, { status: 'canceled' });
    const second = updated(sub); // reads "canceled"
    await new Promise((r) => setTimeout(r, 300));
    release();
    expect(await Promise.all([first, second])).toEqual([200, 200]);
    expect((await prisma.plusSubscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('canceled');
    expect((await page(ana)).body.me.plus).toBe(false);
  });

  it("a ban cancels the player's subscription with Stripe, retried until Stripe answers", async () => {
    const sweep = (world.app as unknown as { runPlusSweep: () => Promise<void> }).runPlusSweep;
    const sub = subscribe(ana);
    await updated(sub);
    await sweep();
    expect(stripe.cancels).toEqual([]);
    await prisma.membership.updateMany({ where: { userId: ana.userId }, data: { status: 'banned' } });
    stripe.down = true;
    await sweep(); // Stripe down: nothing changes, and the next pass tries again
    expect((await prisma.plusSubscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('active');
    stripe.down = false;
    await sweep();
    expect(stripe.cancels).toEqual([sub.id]);
    expect((await prisma.plusSubscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe('canceled');
    await sweep();
    expect(stripe.cancels).toEqual([sub.id]);
  });

  it('Manage subscription opens the portal for their own customer; nothing to manage is a 404', async () => {
    expect((await call(world, ana, 'POST', '/api/v1/plus/portal', {})).status).toBe(404);
    await updated(subscribe(ana));
    const res = await call<platform.PlusRedirect>(world, ana, 'POST', '/api/v1/plus/portal', {});
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^https:\/\/billing\.stripe\.com\//);
    expect(stripe.portals).toEqual(['cus_ana']);
  });

  it('staff counts are true and leave load-test accounts out', async () => {
    const counts = async () => (await call<platform.StaffPlusResponse>(world, admin, 'GET', '/api/v1/staff/plus')).body;
    expect(await counts()).toEqual({ active: 0, cancelling: 0, pastDue: 0, ever: 0, catalogue: { starterPacks: 0, seasonPasses: 0, drops: 0, revoked: 0 } });
    const ben = await signIn(world, 'ben');
    const bot = await signIn(world, 'bot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await updated(subscribe(ana));
    await updated(subscribe(ben, { cancelAtPeriodEnd: true }));
    await updated(subscribe(bot));
    expect(await counts()).toMatchObject({ active: 2, cancelling: 1, pastDue: 0, ever: 2 });
    await updated(subscribe(ben, { status: 'past_due' }));
    expect(await counts()).toMatchObject({ active: 1, cancelling: 0, pastDue: 1, ever: 2 });
    // The bot turning real counts at once: the count reads the flag when asked.
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: false } });
    expect((await counts()).active).toBe(2);
    const mod = await signIn(world, 'mona');
    await promote(mod, 'moderator');
    expect((await call(world, mod, 'GET', '/api/v1/staff/plus')).status).toBe(403);
  });
});
