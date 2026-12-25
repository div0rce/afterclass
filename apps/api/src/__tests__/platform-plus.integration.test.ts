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
import { FakeInvoices } from './fake-invoices.js';

const SECRET = 'whsec_test_only_not_a_real_secret';
const DAY = 24 * 3600 * 1000;
const START = Date.parse('2026-12-18T15:00:00.000Z');

class FakeStripe extends FakeInvoices implements StripeClient {
  readonly subs = new Map<string, StripeSubscription>();
  readonly checkouts: Array<{ userId: string; customerId: string | null; priceId: string }> = [];
  readonly portals: string[] = [];
  readonly cancels: string[] = [];
  price: StripePrice | null = { amountCents: 499, currency: 'usd', interval: 'month' };
  down = false;
  /** Set to make a cancel be refused (a 4xx such as a rate limit), leaving the subscription as it is. */
  refuse = false;
  /** Set to make the next read take its snapshot, say so on `read`, then wait for `release`. */
  hold: { read: () => void; release: Promise<void> } | null = null;

  /** Checkout Sessions by id: open until paid (`complete`, with its subscription) or closed (`expired`). */
  readonly sessions = new Map<string, { status: string; subscriptionId: string | null }>();
  /** Runs while a checkout is being opened, before its request hears back. */
  opening: (() => Promise<void>) | null = null;
  async createCheckout(input: { userId: string; customerId: string | null; priceId: string }): Promise<{ id: string; url: string }> {
    this.checkouts.push({ userId: input.userId, customerId: input.customerId, priceId: input.priceId });
    const id = `cs_test_${this.checkouts.length}`;
    this.sessions.set(id, { status: 'open', subscriptionId: null });
    await this.opening?.();
    return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
  }
  async expireCheckout(id: string): Promise<StripeCheckout | null> {
    if (this.down) throw new StripeError(500);
    const s = this.sessions.get(id);
    if (!s) return null;
    // Stripe closes only an open session; any other is read back as it is.
    if (s.status === 'open' && !this.refuse) s.status = 'expired';
    return { id, status: s.status, paymentStatus: s.status === 'complete' ? 'paid' : 'unpaid', paymentIntentId: null, amountCents: null, currency: null, purchaseId: null, url: null, subscriptionId: s.subscriptionId };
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
    if (this.refuse) throw new StripeError(429);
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
    // The renewal's payment failed: past due, kept on through the grace (§6a), nothing paid.
    const late = subscribe(ana, { status: 'past_due', currentPeriodStart: sub.currentPeriodEnd, currentPeriodEnd: new Date(sub.currentPeriodEnd.getTime() + 30 * DAY) });
    await deliver('invoice.payment_failed', { object: 'invoice', subscription: sub.id });
    expect((await page(ana)).body.me).toMatchObject({ plus: true, status: 'past_due' });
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
    expect((await page(ana)).body.me).toMatchObject({ plus: true, status: 'past_due', billing: true });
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

  it('deleting an account ends its subscription with Stripe first, and deletes nothing while Stripe is down', async () => {
    const sub = subscribe(ana);
    await updated(sub);
    stripe.down = true;
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(503);
    expect(stripe.cancels).toEqual([]);
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true, card: { handle: 'ana' } });
    stripe.down = false;
    // A refused cancel leaves it billing: reading it back as active is not an ended subscription.
    stripe.refuse = true;
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(503);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).status).toBe('active');
    stripe.refuse = false;
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    expect(stripe.cancels).toEqual([sub.id]);
    // The payment record stays, ended, on the emptied account.
    expect(await prisma.plusSubscription.findUniqueOrThrow({ where: { id: sub.id } })).toMatchObject({ status: 'canceled', userId: ana.userId });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).status).toBe('deleted');
  });

  it('deleting an account closes a checkout left open, and ends a subscription paid for but not yet heard of', async () => {
    // Ana opens checkout in one tab and deletes in another: the page can no longer be paid.
    expect((await call(world, ana, 'POST', '/api/v1/plus/checkout', { adult: true })).status).toBe(200);
    stripe.refuse = true; // Stripe will not close it: the account stays
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(503);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).status).toBe('active');
    stripe.refuse = false;
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    expect(stripe.sessions.get('cs_test_1')).toMatchObject({ status: 'expired' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).plusCheckoutIds).toEqual([]);

    // The admin paid a moment ago and Stripe's event has not arrived: the subscription it made is ended.
    expect((await call(world, admin, 'POST', '/api/v1/plus/checkout', { adult: true })).status).toBe(200);
    const sub = subscribe(admin);
    stripe.sessions.set('cs_test_2', { status: 'complete', subscriptionId: sub.id });
    expect((await call(world, admin, 'DELETE', '/api/v1/account', { confirm: admin.handle })).status).toBe(204);
    expect(stripe.cancels).toEqual([sub.id]);
    expect(await prisma.plusSubscription.findUniqueOrThrow({ where: { id: sub.id } })).toMatchObject({ status: 'canceled', userId: admin.userId });
  });

  it('deleting an account ends every subscription and closes every checkout, not only the newest', async () => {
    // Three tabs, opened before paying in any: two get paid, the third is left open.
    for (let i = 0; i < 3; i += 1) expect((await call(world, ana, 'POST', '/api/v1/plus/checkout', { adult: true })).status).toBe(200);
    const first = subscribe(ana);
    const second = subscribe(ana, { id: 'sub_ana_2' });
    await updated(first);
    await updated(second);
    stripe.sessions.set('cs_test_1', { status: 'complete', subscriptionId: first.id });
    stripe.sessions.set('cs_test_2', { status: 'complete', subscriptionId: second.id });
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    expect([...stripe.cancels].sort()).toEqual([first.id, second.id].sort());
    expect(stripe.sessions.get('cs_test_3')).toMatchObject({ status: 'expired' });
    for (const sub of [first, second]) expect(await prisma.plusSubscription.findUniqueOrThrow({ where: { id: sub.id } })).toMatchObject({ status: 'canceled' });
  });

  it('a checkout still being opened when the account is deleted is closed, and its address never given out', async () => {
    stripe.opening = async () => {
      stripe.opening = null;
      expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    };
    const res = await call(world, ana, 'POST', '/api/v1/plus/checkout', { adult: true });
    expect(res.status).toBe(409);
    expect(res.raw).not.toContain('checkout.stripe.com');
    expect(stripe.sessions.get('cs_test_1')).toMatchObject({ status: 'expired' });
  });

  it('a checkout recorded while the account is being deleted stops the deletion until it is closed', async () => {
    expect((await call(world, ana, 'POST', '/api/v1/plus/checkout', { adult: true })).status).toBe(200);
    expect(await platformRepo.erasure.erase(ana.userId, new Date(), [])).toBe('checkout_open');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).status).toBe('active');
    expect(await platformRepo.erasure.erase(ana.userId, new Date(), ['cs_test_1'])).toBe('ok');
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

describe('a failed renewal: grace and reminders (docs/PAYMENTS.md §6a)', () => {
  const sweep = () => (world.app as unknown as { runPlusSweep: () => Promise<void> }).runPlusSweep();
  const badge = async (viewer: Player) => (await call<platform.PlayerProfile>(world, viewer, 'GET', '/api/v1/players/ana')).body.plus;
  const reminders = () => world.mail.messages.filter((m) => m.subject.includes('Afterclass+'));

  /** Ana subscribed a month ago and her renewal just failed. */
  async function failRenewal(): Promise<StripeSubscription> {
    const sub = subscribe(ana);
    await updated(sub);
    world.clock.now += 30 * DAY + 60_000;
    const late = subscribe(ana, { status: 'past_due', currentPeriodStart: sub.currentPeriodEnd, currentPeriodEnd: new Date(sub.currentPeriodEnd.getTime() + 30 * DAY), latestInvoicePaid: false });
    await deliver('invoice.payment_failed', { object: 'invoice', subscription: sub.id });
    return late;
  }

  it('keeps Afterclass+ for seven days from the failure, shows the date, and stops after it', async () => {
    const ben = await signIn(world, 'ben');
    await failRenewal();
    const failedAt = world.clock.now;
    const me = (await page(ana)).body.me;
    expect(me).toMatchObject({ plus: true, status: 'past_due', billing: true });
    expect(me.paymentFailed).toEqual({ since: new Date(failedAt).toISOString(), graceEnds: new Date(failedAt + 7 * DAY).toISOString() });
    expect(await badge(ben)).toBe(true);
    // Another event about the same failure does not move the date.
    world.clock.now += 2 * DAY;
    await updated(stripe.subs.get('sub_ana') as StripeSubscription);
    expect((await page(ana)).body.me.paymentFailed?.since).toBe(new Date(failedAt).toISOString());
    world.clock.now = failedAt + 7 * DAY - 1000;
    expect((await page(ana)).body.me.plus).toBe(true);
    world.clock.now = failedAt + 7 * DAY;
    expect((await page(ana)).body.me).toMatchObject({ plus: false, status: 'past_due', billing: true });
    expect(await badge(ben)).toBeUndefined();
    // No tickets were paid for the unpaid month at any point.
    expect(await granted(ana)).toBe(1);
  });

  it('tells the player once in the app, however many events mention the failure', async () => {
    const late = await failRenewal();
    await updated(late);
    await deliver('invoice.payment_failed', { object: 'invoice', subscription: late.id });
    const notes = await prisma.notification.findMany({ where: { userId: ana.userId, type: 'plus.payment_failed' } });
    expect(notes).toHaveLength(1);
    expect(notes[0]?.data).toEqual({ graceEnds: new Date(world.clock.now + 7 * DAY).toISOString() });
  });

  it('emails at the failure, on day 3 and on day 6, once each, with the days left counted from the failure', async () => {
    await failRenewal();
    const failedAt = world.clock.now;
    await sweep();
    await sweep();
    expect(reminders()).toHaveLength(1);
    const address = (await prisma.user.findUniqueOrThrow({ where: { id: ana.userId }, select: { email: true } })).email;
    expect(reminders()[0]).toMatchObject({ to: address, subject: 'Your Afterclass+ payment did not go through' });
    expect(reminders()[0]?.text).toContain('You keep Afterclass+ for 7 more days');
    expect(reminders()[0]?.text).toContain(`http://${PLATFORM_HOST}/plus`);
    expect(reminders()[0]?.headers).toBeUndefined();
    world.clock.now = failedAt + 3 * DAY - 60_000;
    await sweep();
    expect(reminders()).toHaveLength(1);
    world.clock.now = failedAt + 3 * DAY;
    await sweep();
    await sweep();
    expect(reminders()).toHaveLength(2);
    expect(reminders()[1]?.text).toContain('You keep Afterclass+ for 4 more days');
    world.clock.now = failedAt + 6 * DAY;
    await sweep();
    await sweep();
    expect(reminders()).toHaveLength(3);
    expect(reminders()[2]?.subject).toBe('Your Afterclass+ stops soon: your card still needs updating');
    expect(reminders()[2]?.text).toContain('You keep Afterclass+ for 1 more day ');
    world.clock.now = failedAt + 8 * DAY;
    await sweep();
    expect(reminders()).toHaveLength(3);
  });

  it('a pass that was down for days sends the one email due, and none once the grace is over', async () => {
    await failRenewal();
    const failedAt = world.clock.now;
    world.clock.now = failedAt + 4 * DAY;
    await sweep();
    expect(reminders().map((m) => m.subject)).toEqual(['Your Afterclass+ payment still has not gone through']);
    world.clock.now = failedAt + 6 * DAY + 60_000;
    await sweep();
    expect(reminders()).toHaveLength(2);

    await fresh();
    await failRenewal();
    world.clock.now += 7 * DAY;
    await sweep();
    expect(reminders()).toHaveLength(0);
  });

  it('stops when the retry goes through, pays that month, and a later failure starts over', async () => {
    const late = await failRenewal();
    await sweep();
    world.clock.now += DAY;
    subscribe(ana, { currentPeriodStart: late.currentPeriodStart, currentPeriodEnd: late.currentPeriodEnd });
    await deliver('invoice.paid', { object: 'invoice', parent: { subscription_details: { subscription: late.id } } });
    const me = (await page(ana)).body.me;
    expect(me).toMatchObject({ plus: true, status: 'active' });
    expect(me.paymentFailed).toBeUndefined();
    expect(await granted(ana)).toBe(2);
    world.clock.now += 5 * DAY;
    await sweep();
    expect(reminders()).toHaveLength(1);
    // The month after, it fails again: a new grace, a new notification, a new first email.
    world.clock.now = late.currentPeriodEnd.getTime() + 60_000;
    subscribe(ana, { status: 'past_due', currentPeriodStart: late.currentPeriodEnd, currentPeriodEnd: new Date(late.currentPeriodEnd.getTime() + 30 * DAY), latestInvoicePaid: false });
    await deliver('invoice.payment_failed', { object: 'invoice', subscription: late.id });
    expect((await page(ana)).body.me.paymentFailed?.since).toBe(new Date(world.clock.now).toISOString());
    await sweep();
    expect(reminders().map((m) => m.subject)).toEqual(['Your Afterclass+ payment did not go through', 'Your Afterclass+ payment did not go through']);
    expect(await prisma.notification.count({ where: { userId: ana.userId, type: 'plus.payment_failed' } })).toBe(2);
  });

  it('stops when the player cancels, and never mails a load-test account', async () => {
    const late = await failRenewal();
    subscribe(ana, { ...late, status: 'canceled' });
    await updated(late);
    await sweep();
    expect(reminders()).toHaveLength(0);
    expect((await page(ana)).body.me).toMatchObject({ plus: false, billing: false });

    await fresh();
    await failRenewal();
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    await sweep();
    expect(reminders()).toHaveLength(0);
  });

  it('stops once the player schedules a cancellation, as the email promises', async () => {
    const late = await failRenewal();
    const failedAt = world.clock.now;
    await sweep();
    expect(reminders()).toHaveLength(1);
    subscribe(ana, { ...late, cancelAtPeriodEnd: true });
    await updated(late);
    world.clock.now = failedAt + 3 * DAY;
    await sweep();
    world.clock.now = failedAt + 6 * DAY;
    await sweep();
    expect(reminders()).toHaveLength(1);
  });

  it('an event about the same failure after an email does not send that email again', async () => {
    const late = await failRenewal();
    await sweep();
    await updated(late);
    await deliver('invoice.payment_failed', { object: 'invoice', subscription: late.id });
    await sweep();
    expect(reminders()).toHaveLength(1);
    expect((await prisma.plusSubscription.findUniqueOrThrow({ where: { id: late.id }, select: { remindersSent: true } })).remindersSent).toBe(1);
  });

  it('older failures waiting for their next email do not crowd a new failure out of the batch', async () => {
    const ben = await signIn(world, 'ben');
    await failRenewal();
    await sweep();
    world.clock.now += DAY;
    const benSub = subscribe(ben, { status: 'past_due', latestInvoicePaid: false });
    await deliver('invoice.payment_failed', { object: 'invoice', subscription: benSub.id });
    const due = await platformRepo.plus.remindersDue(new Date(world.clock.now), 1);
    expect(due.map((r) => [r.userId, r.step])).toEqual([[ben.userId, 0]]);
  });

  it('a mail outage loses that one email and nothing else: the next step still goes out', async () => {
    await failRenewal();
    const failedAt = world.clock.now;
    world.mail.failing = true;
    await sweep();
    world.mail.failing = false;
    await sweep();
    expect(reminders()).toHaveLength(0);
    world.clock.now = failedAt + 3 * DAY;
    await sweep();
    expect(reminders()).toHaveLength(1);
  });

  it('two passes at once send one email', async () => {
    await failRenewal();
    await Promise.all([sweep(), sweep(), sweep()]);
    expect(reminders()).toHaveLength(1);
  });
});

