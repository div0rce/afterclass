// The store (docs/PAYMENTS.md §11): the starter pack once per account, the season tracks and pass,
// limited drops with a true stock, settled by the signed webhook once per purchase however events are
// replayed or race, refunds and disputes that take back what was granted, the prestige ladder on the
// profile, and staff counts without load-test accounts. Stripe is a fake: nothing here reaches it.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { CATALOG } from '../platform/catalog.js';
import type { Payments } from '../platform/platform.js';
import { signForTest, StripeError, type StripeCheckout, type StripeClient, type StripePrice } from '../platform/stripe.js';
import { PLATFORM_HOST, call, give, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';
import { FakeInvoices } from './fake-invoices.js';

const SECRET = 'whsec_test_only_not_a_real_secret';
const MIN = 60_000;
// Inside the default season (2026-12-21 to 2027-03-21).
const START = Date.parse('2027-01-10T15:00:00.000Z');
const PRICES = { starter: 'price_starter', season: 'price_season', 'drop:bnr_first_edition': 'price_drop' };

class FakeStripe extends FakeInvoices implements StripeClient {
  readonly sessions = new Map<string, StripeCheckout>();
  readonly created: Array<{ userId: string; purchaseId: string; priceId: string; expiresAt: Date }> = [];
  prices: Record<string, StripePrice | null> = {
    price_starter: { amountCents: 499, currency: 'usd', interval: null },
    price_season: { amountCents: 999, currency: 'usd', interval: null },
    price_drop: { amountCents: 1499, currency: 'usd', interval: null },
  };
  down = false;

  async createCheckout(): Promise<{ id: string; url: string }> {
    throw new Error('not used');
  }
  async expireCheckout(id: string): Promise<StripeCheckout | null> {
    const s = this.sessions.get(id);
    if (s?.status === 'open') this.sessions.set(id, { ...s, status: 'expired', url: null });
    return this.sessions.get(id) ?? null;
  }
  async createPortal(): Promise<{ url: string }> {
    throw new Error('not used');
  }
  async getSubscription() {
    return null;
  }
  async cancelSubscription() {
    return null;
  }
  async getPrice(id: string): Promise<StripePrice | null> {
    return this.prices[id] ?? null;
  }
  async createPaymentCheckout(input: { userId: string; purchaseId: string; priceId: string; expiresAt: Date }): Promise<{ id: string; url: string }> {
    if (this.down) throw new StripeError(500);
    this.created.push(input);
    const id = `cs_test_${this.created.length}`;
    const url = `https://checkout.stripe.com/c/pay/${id}`;
    this.sessions.set(id, { id, status: 'open', paymentStatus: 'unpaid', paymentIntentId: null, amountCents: null, currency: null, purchaseId: input.purchaseId, url });
    await this.opening?.();
    return { id, url };
  }
  /** Runs while a checkout is being opened, before its request hears back. */
  opening: (() => Promise<void>) | null = null;
  async getCheckoutSession(id: string): Promise<StripeCheckout | null> {
    if (this.down) throw new StripeError(500);
    return this.sessions.get(id) ?? null;
  }
  /** The buyer pays: the session completes and its PaymentIntent exists. */
  pay(id: string): StripeCheckout {
    const s = this.sessions.get(id);
    if (!s) throw new Error(`no session ${id}`);
    const paid = { ...s, status: 'complete', paymentStatus: 'paid', paymentIntentId: `pi_${id}`, amountCents: 499, currency: 'usd', url: null };
    this.sessions.set(id, paid);
    return paid;
  }
  expire(id: string): void {
    const s = this.sessions.get(id);
    if (s) this.sessions.set(id, { ...s, status: 'expired', url: null });
  }
}

let world: World;
let stripe: FakeStripe;
let ana: Player;
let events = 0;

const payments = (prices: Record<string, string> = PRICES): Payments => ({ stripe, priceId: 'price_plus_monthly', webhookSecret: SECRET, prices });
const store = (p: Player) => call<platform.StoreResponse>(world, p, 'GET', '/api/v1/store');
const buy = (p: Player, product: string, extra: Record<string, unknown> = {}) => call<platform.PlusRedirect>(world, p, 'POST', '/api/v1/store/checkout', { product, adult: true, ...extra });
const claim = (p: Player) => call<platform.SeasonClaimResponse>(world, p, 'POST', '/api/v1/store/claim', {});
const balance = async (p: Player): Promise<number> => (await prisma.wallet.findUnique({ where: { userId: p.userId } }))?.balance ?? 0;
const owns = async (p: Player, itemId: string): Promise<boolean> => (await prisma.inventoryItem.count({ where: { userId: p.userId, itemId } })) === 1;
const sold = async (itemId: string): Promise<number> => (await prisma.item.findUniqueOrThrow({ where: { id: itemId } })).sold;
const sessionOf = (url: string): string => url.split('/').at(-1) ?? '';

/** POST an event to the webhook, signed as Stripe would sign it. */
async function deliver(type: string, object: Record<string, unknown>, id = `evt_${++events}`) {
  const raw = JSON.stringify({ id, object: 'event', type, data: { object } });
  const res = await world.app.inject({
    method: 'POST',
    url: '/api/v1/plus/webhook',
    headers: { host: PLATFORM_HOST, 'content-type': 'application/json', 'stripe-signature': signForTest(raw, SECRET, new Date(world.clock.now)) },
    payload: raw,
  });
  return res.statusCode;
}

/** The session event Stripe sends; the handler reads the session itself, so the body only names it. */
const sessionEvent = (type: string, sessionId: string, id?: string) => {
  const s = stripe.sessions.get(sessionId);
  return deliver(type, { id: sessionId, object: 'checkout.session', mode: 'payment', metadata: { purchase_id: s?.purchaseId } }, id);
};

/** Check out and pay: answers the session id. */
async function bought(p: Player, product: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await buy(p, product, extra);
  expect(res.status, res.raw).toBe(200);
  const id = sessionOf(res.body.url);
  stripe.pay(id);
  expect(await sessionEvent('checkout.session.completed', id)).toBe(200);
  return id;
}

async function points(p: Player, day: string, score: number): Promise<void> {
  await prisma.gameDay.create({ data: { userId: p.userId, gameId: 'quad', day: new Date(day), tenantId: 'ten_rutgers', score } });
}

async function fresh(withPayments: Payments | null = null, usePayments = true): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  const ids = new Set(['frm_open_late', 'bnr_first_edition', 'ttl_season_one', 'frm_season_pass', 'bnr_season_pass', 'frm_plus']);
  await platformRepo.economy.syncCatalog(CATALOG.filter((i) => ids.has(i.id)));
  stripe = new FakeStripe();
  world = await makeWorld({ at: new Date(START).toISOString(), sessionTtlSeconds: 400 * 24 * 3600, ...(usePayments ? { payments: withPayments ?? payments() } : {}) });
  ana = await signIn(world, 'ana');
}

beforeEach(() => fresh());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('without prices', () => {
  it('without Stripe the season’s free track still runs, nothing is for sale and checkout answers 503', async () => {
    await fresh(null, false);
    const body = (await store(ana)).body;
    expect(body.starter).toBeNull();
    expect(body.drops).toEqual([]);
    expect(body.season?.free).toHaveLength(5);
    expect(body.season?.paid).toBeUndefined();
    expect(body.season?.pass).toEqual({ price: null, owned: false, pending: false });
    expect((await buy(ana, 'starter')).status).toBe(503);
  });

  it('with Stripe but no catalogue prices, nothing is for sale', async () => {
    await fresh(payments({}));
    const body = (await store(ana)).body;
    expect(body.starter).toBeNull();
    expect(body.drops).toEqual([]);
    expect((await buy(ana, 'starter')).status).toBe(503);
    expect((await buy(ana, 'drop', { itemId: 'bnr_first_edition' })).status).toBe(503);
    expect(stripe.created).toHaveLength(0);
  });

  it('a recurring price is not sold as a one-time product', async () => {
    stripe.prices['price_starter'] = { amountCents: 499, currency: 'usd', interval: 'month' };
    expect((await store(ana)).body.starter).toBeNull();
    expect((await buy(ana, 'starter')).status).toBe(503);
  });
});

describe('the starter pack', () => {
  it('states the bundle with the real shop price of its item and Stripe’s price', async () => {
    const shop = await prisma.item.findUniqueOrThrow({ where: { id: 'frm_open_late' } });
    expect((await store(ana)).body.starter).toEqual({
      price: { amountCents: 499, currency: 'usd' },
      tickets: 500,
      item: expect.objectContaining({ id: 'frm_open_late', name: 'Open Late' }),
      shopPrice: shop.price,
      worth: 500 + (shop.price ?? 0),
      bought: false,
      pending: false,
    });
    // The compared price is the shop's, read each time: change it and the page follows.
    await prisma.item.update({ where: { id: 'frm_open_late' }, data: { price: 700 } });
    expect((await store(ana)).body.starter).toMatchObject({ shopPrice: 700, worth: 1200 });
  });

  it('refuses without the 18+ answer and for load-test accounts, storing nothing', async () => {
    expect((await call(world, ana, 'POST', '/api/v1/store/checkout', { product: 'starter', adult: false })).status).toBe(403);
    expect((await call(world, ana, 'POST', '/api/v1/store/checkout', { product: 'starter' })).status).toBe(422);
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    expect((await buy(ana, 'starter')).status).toBe(403);
    expect(await prisma.cataloguePurchase.count()).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).adultAttestedAt).toBeNull();
  });

  it('a paid checkout grants the tickets (as bought) and the item once; a replay or a second event grants nothing', async () => {
    const before = await balance(ana);
    const res = await buy(ana, 'starter');
    expect(res.status).toBe(200);
    expect(stripe.created[0]).toMatchObject({ userId: ana.userId, priceId: 'price_starter' });
    expect(stripe.created[0]?.expiresAt.getTime()).toBe(START + 31 * MIN);
    const id = sessionOf(res.body.url);
    // Completed but not yet paid (a delayed payment method): nothing yet.
    expect(await sessionEvent('checkout.session.completed', id, 'evt_early')).toBe(200);
    expect(await balance(ana)).toBe(before);
    stripe.pay(id);
    expect(await sessionEvent('checkout.session.async_payment_succeeded', id, 'evt_paid')).toBe(200);
    expect(await sessionEvent('checkout.session.async_payment_succeeded', id, 'evt_paid')).toBe(200);
    expect(await sessionEvent('checkout.session.completed', id, 'evt_other')).toBe(200);
    expect(await balance(ana)).toBe(before + 500);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'catalogue.starter' } })).toBe(1);
    expect(await owns(ana, 'frm_open_late')).toBe(true);
    expect(await prisma.notification.count({ where: { userId: ana.userId, type: 'catalogue.paid' } })).toBe(1);
    expect((await store(ana)).body.starter).toMatchObject({ bought: true, price: null });
  });

  it('a checkout still being opened when the account is deleted is closed, and its address never given out', async () => {
    stripe.opening = async () => {
      stripe.opening = null;
      expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    };
    const res = await buy(ana, 'starter');
    expect(res.status).toBe(409);
    expect(res.raw).not.toContain('checkout.stripe.com');
    expect(stripe.sessions.get('cs_test_1')).toMatchObject({ status: 'expired' });
    expect(await prisma.cataloguePurchase.count({ where: { userId: ana.userId, status: 'pending' } })).toBe(0);
  });

  it('two webhooks for one payment at the same moment grant once', async () => {
    const id = sessionOf((await buy(ana, 'starter')).body.url);
    stripe.pay(id);
    const codes = await Promise.all([
      sessionEvent('checkout.session.completed', id, 'evt_a'),
      sessionEvent('checkout.session.async_payment_succeeded', id, 'evt_b'),
      sessionEvent('checkout.session.completed', id, 'evt_a'),
    ]);
    expect(codes).toEqual([200, 200, 200]);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'catalogue.starter' } })).toBe(1);
    expect(await prisma.stripeEvent.count({ where: { id: { in: ['evt_a', 'evt_b'] } } })).toBe(2);
  });

  it('is one per account: a second checkout is refused, even after a refund', async () => {
    const id = await bought(ana, 'starter');
    expect((await buy(ana, 'starter')).status).toBe(409);
    await deliver('charge.refunded', { object: 'charge', payment_intent: `pi_${id}`, refunded: true });
    expect((await buy(ana, 'starter')).status).toBe(409);
    expect(stripe.created).toHaveLength(1);
  });

  it('two checkouts at once open one purchase; an open one is resumed, not doubled', async () => {
    const [a, b] = await Promise.all([buy(ana, 'starter'), buy(ana, 'starter')]);
    expect([a.status, b.status]).toContain(200);
    expect(await prisma.cataloguePurchase.count({ where: { userId: ana.userId } })).toBe(1);
    expect(stripe.created).toHaveLength(1);
    const again = await buy(ana, 'starter');
    expect(again.status).toBe(200);
    expect(again.body.url).toBe(stripe.sessions.get('cs_test_1')?.url);
    expect(stripe.created).toHaveLength(1);
  });

  it('while its checkout is open, the starter item cannot be bought in the ticket shop; once it lapses it can', async () => {
    await give(ana, 5000);
    const id = sessionOf((await buy(ana, 'starter')).body.url);
    const shopBuy = (key: string) => call<{ error: { details: { reason: string } } }>(world, ana, 'POST', '/api/v1/shop/frm_open_late/buy', undefined, { 'idempotency-key': key });
    const refused = await shopBuy('open-late-1');
    expect(refused.status).toBe(409);
    expect(refused.body.error.details.reason).toBe('checkout_open');
    expect(await owns(ana, 'frm_open_late')).toBe(false);
    stripe.expire(id);
    expect(await sessionEvent('checkout.session.expired', id)).toBe(200);
    expect((await shopBuy('open-late-2')).status).toBe(201);
  });

  it('an open, unpaid checkout is pending, not bought: the store offers to resume it, starter, pass and drop alike', async () => {
    const starter = await buy(ana, 'starter');
    await buy(ana, 'season');
    await buy(ana, 'drop', { itemId: 'bnr_first_edition' });
    const body = (await store(ana)).body;
    expect(body.starter).toMatchObject({ bought: false, pending: true, price: { amountCents: 499, currency: 'usd' } });
    expect(body.season?.pass).toEqual({ price: { amountCents: 999, currency: 'usd' }, owned: false, pending: true });
    expect(body.drops[0]).toMatchObject({ owned: false, pending: true, left: 99 });
    // Resuming sends them back to the same session, never a second one.
    const again = await buy(ana, 'starter');
    expect(again.body.url).toBe(starter.body.url);
    expect(stripe.created).toHaveLength(3);
  });

  it('is off for a player who already owns its item', async () => {
    await prisma.inventoryItem.create({ data: { userId: ana.userId, itemId: 'frm_open_late', source: 'purchase', refId: 'k' } });
    expect((await buy(ana, 'starter')).status).toBe(409);
    expect(stripe.created).toHaveLength(0);
  });

  it('an abandoned checkout expires and can be tried again; a Stripe failure charges nothing and holds nothing', async () => {
    const id = sessionOf((await buy(ana, 'starter')).body.url);
    stripe.expire(id);
    expect(await sessionEvent('checkout.session.expired', id)).toBe(200);
    expect((await prisma.cataloguePurchase.findFirstOrThrow({ where: { userId: ana.userId } })).status).toBe('expired');
    stripe.down = true;
    expect((await buy(ana, 'starter')).status).toBe(502);
    stripe.down = false;
    expect((await buy(ana, 'starter')).status).toBe(200);
  });

  it('a Stripe outage on the webhook answers 503 and records nothing, so Stripe retries', async () => {
    const id = sessionOf((await buy(ana, 'starter')).body.url);
    stripe.pay(id);
    stripe.down = true;
    expect(await sessionEvent('checkout.session.completed', id, 'evt_retry')).toBe(503);
    expect(await prisma.stripeEvent.count()).toBe(0);
    stripe.down = false;
    expect(await sessionEvent('checkout.session.completed', id, 'evt_retry')).toBe(200);
    expect(await owns(ana, 'frm_open_late')).toBe(true);
  });
});

describe('refunds and disputes', () => {
  it('a full refund takes back the tickets it can and the item, and records what was already spent', async () => {
    const id = await bought(ana, 'starter');
    await prisma.equippedItem.create({ data: { userId: ana.userId, slot: 'frame', itemId: 'frm_open_late' } });
    const after = await balance(ana);
    // Spend all but 200 of the balance.
    await platformRepo.economy.apply({ userId: ana.userId, delta: -(after - 200), kind: 'shop.purchase', idempotencyKey: 'spend' });
    // A partial refund takes nothing back.
    expect(await deliver('charge.refunded', { object: 'charge', payment_intent: `pi_${id}`, refunded: false })).toBe(200);
    expect(await balance(ana)).toBe(200);
    expect(await deliver('charge.refunded', { object: 'charge', payment_intent: `pi_${id}`, refunded: true }, 'evt_refund')).toBe(200);
    expect(await deliver('charge.refunded', { object: 'charge', payment_intent: `pi_${id}`, refunded: true }, 'evt_refund')).toBe(200);
    expect(await balance(ana)).toBe(0);
    expect(await owns(ana, 'frm_open_late')).toBe(false);
    expect(await prisma.equippedItem.count({ where: { userId: ana.userId } })).toBe(0);
    const row = await prisma.cataloguePurchase.findFirstOrThrow({ where: { userId: ana.userId } });
    expect(row).toMatchObject({ status: 'revoked', revokeReason: 'refund', unrecovered: 300 });
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'catalogue.revoke' } })).toBe(1);
    // A second refund event (a new id) changes nothing more.
    expect(await deliver('charge.dispute.created', { object: 'dispute', payment_intent: `pi_${id}` })).toBe(200);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'catalogue.revoke' } })).toBe(1);
    // A session event that arrives after the take-back (a Stripe retry) never grants the purchase again.
    expect(await sessionEvent('checkout.session.completed', id, 'evt_after_refund')).toBe(200);
    expect(await owns(ana, 'frm_open_late')).toBe(false);
    expect((await prisma.cataloguePurchase.findFirstOrThrow({ where: { userId: ana.userId } })).status).toBe('revoked');
  });

  it('a full refund that arrives before the checkout is settled is kept: the completion then grants nothing', async () => {
    const before = await balance(ana);
    const id = sessionOf((await buy(ana, 'starter')).body.url);
    stripe.pay(id);
    // Stripe delivers the refund first; no purchase has this PaymentIntent yet.
    expect(await deliver('charge.refunded', { object: 'charge', payment_intent: `pi_${id}`, refunded: true }, 'evt_early_refund')).toBe(200);
    expect(await sessionEvent('checkout.session.completed', id)).toBe(200);
    expect(await balance(ana)).toBe(before);
    expect(await owns(ana, 'frm_open_late')).toBe(false);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'catalogue.starter' } })).toBe(0);
    expect(await prisma.cataloguePurchase.findFirstOrThrow({ where: { userId: ana.userId } })).toMatchObject({ status: 'revoked', revokeReason: 'refund', paymentIntentId: `pi_${id}` });
    expect((await prisma.notification.findMany({ where: { userId: ana.userId } })).map((n) => n.type)).toEqual(['catalogue.revoked']);
    expect((await store(ana)).body.starter).toMatchObject({ bought: true, pending: false, price: null });
  });

  it('a dispute before settling, found by the timed pass instead, grants nothing and puts the drop’s unit back', async () => {
    const id = sessionOf((await buy(ana, 'drop', { itemId: 'bnr_first_edition' })).body.url);
    stripe.pay(id);
    expect(await deliver('charge.dispute.created', { object: 'dispute', payment_intent: `pi_${id}` })).toBe(200);
    world.clock.now += 45 * MIN;
    await (world.app as unknown as { runPlusSweep: () => Promise<void> }).runPlusSweep();
    expect(await owns(ana, 'bnr_first_edition')).toBe(false);
    expect(await sold('bnr_first_edition')).toBe(0);
    expect(await prisma.cataloguePurchase.findFirstOrThrow()).toMatchObject({ status: 'revoked', revokeReason: 'dispute' });
  });

  it('a refund naming a payment the store does not know is recorded and ignored', async () => {
    expect(await deliver('charge.refunded', { object: 'charge', payment_intent: 'pi_plus_invoice', refunded: true }, 'evt_plus')).toBe(200);
    expect(await prisma.stripeEvent.count({ where: { id: 'evt_plus' } })).toBe(1);
  });
});

describe('limited drops', () => {
  it('shows the true stock, is not in the ticket shop, and a dispute puts the unit back', async () => {
    expect((await store(ana)).body.drops).toEqual([expect.objectContaining({ item: expect.objectContaining({ id: 'bnr_first_edition' }), left: 100, of: 100, owned: false, pending: false, price: { amountCents: 1499, currency: 'usd' } })]);
    const shop = await call<platform.ShopResponse>(world, ana, 'GET', '/api/v1/shop');
    expect(shop.body.items.some((i) => i.id === 'bnr_first_edition')).toBe(false);
    const id = await bought(ana, 'drop', { itemId: 'bnr_first_edition' });
    expect(await owns(ana, 'bnr_first_edition')).toBe(true);
    expect((await store(ana)).body.drops[0]).toMatchObject({ left: 99, owned: true });
    expect((await buy(ana, 'drop', { itemId: 'bnr_first_edition' })).status).toBe(409);
    expect(await deliver('charge.dispute.created', { object: 'dispute', charge: 'ch_1', payment_intent: `pi_${id}` })).toBe(200);
    expect(await owns(ana, 'bnr_first_edition')).toBe(false);
    expect(await sold('bnr_first_edition')).toBe(0);
  });

  it('never sells past its stock when many buy at once; sold out means sold out until a hold expires', async () => {
    await prisma.item.update({ where: { id: 'bnr_first_edition' }, data: { maxSupply: 3 } });
    const players = [ana, ...(await Promise.all(['bob', 'cyd', 'dia', 'eddy', 'fey'].map((n) => signIn(world, n))))];
    const results = await Promise.all(players.map((p) => buy(p, 'drop', { itemId: 'bnr_first_edition' })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409 && (r.body as unknown as { error: { details: { reason: string } } }).error.details.reason === 'sold_out')).toHaveLength(3);
    expect(await sold('bnr_first_edition')).toBe(3);
    expect((await store(ana)).body.drops[0]?.left).toBe(0);
    // One buyer walks away: Stripe expires the session and the unit is for sale again.
    const open = results.find((r) => r.status === 200);
    const id = sessionOf(open?.body.url ?? '');
    stripe.expire(id);
    expect(await sessionEvent('checkout.session.expired', id)).toBe(200);
    expect(await sold('bnr_first_edition')).toBe(2);
    expect((await store(ana)).body.drops[0]?.left).toBe(1);
  });

  it('the timed pass lets go of a hold whose checkout ended without a word from Stripe', async () => {
    const id = sessionOf((await buy(ana, 'drop', { itemId: 'bnr_first_edition' })).body.url);
    expect(await sold('bnr_first_edition')).toBe(1);
    const sweep = (world.app as unknown as { runPlusSweep: () => Promise<void> }).runPlusSweep;
    await sweep();
    expect(await sold('bnr_first_edition')).toBe(1); // still within its hold
    stripe.expire(id);
    world.clock.now += 45 * MIN;
    await sweep();
    expect(await sold('bnr_first_edition')).toBe(0);
    expect((await prisma.cataloguePurchase.findFirstOrThrow()).status).toBe('expired');
  });
});

describe('the timed pass', () => {
  it('moves past a full page of delayed payments still waiting, to a newer purchase that needs settling', async () => {
    const sweep = (world.app as unknown as { runPlusSweep: () => Promise<void> }).runPlusSweep;
    const long = START - 3 * 3600_000;
    for (let i = 0; i < 51; i++) {
      const sessionId = `cs_wait_${i}`;
      const row = await prisma.cataloguePurchase.create({
        data: { userId: ana.userId, product: 'starter', liveKey: `wait:${i}`, sessionId, holdUntil: new Date(long + i * 1000), createdAt: new Date(long) },
      });
      stripe.sessions.set(sessionId, { id: sessionId, status: 'complete', paymentStatus: 'unpaid', paymentIntentId: `pi_wait_${i}`, amountCents: 499, currency: 'usd', purchaseId: row.id, url: null });
    }
    const id = sessionOf((await buy(ana, 'starter')).body.url);
    stripe.pay(id);
    world.clock.now += 45 * MIN;
    await sweep();
    await sweep();
    expect((await prisma.cataloguePurchase.findUniqueOrThrow({ where: { sessionId: id } })).status).toBe('paid');
    expect(await owns(ana, 'frm_open_late')).toBe(true);
    expect(await prisma.cataloguePurchase.count({ where: { status: 'pending' } })).toBe(51);
  });
});

describe('the season', () => {
  it('counts points from every game inside the season only, and claims each reached tier once', async () => {
    await points(ana, '2026-12-20', 500); // the day before it starts
    await points(ana, '2027-01-02', 60);
    await points(ana, '2027-01-09', 50);
    const season = (await store(ana)).body.season;
    expect(season?.points).toBe(110);
    expect(season?.free.map((t) => t.reached)).toEqual([true, true, false, false, false]);
    expect(season?.claimBy).toBe('2027-03-28T00:00:00.000Z');
    const before = await balance(ana);
    expect((await claim(ana)).body).toEqual({ tickets: 125, items: [] });
    expect((await claim(ana)).body).toEqual({ tickets: 0, items: [] });
    expect(await balance(ana)).toBe(before + 125);
    expect((await store(ana)).body.season?.free.map((t) => t.claimed)).toEqual([true, true, false, false, false]);
  });

  it('the pass opens the paid track, including tiers already reached; a refund takes it back and stops it', async () => {
    await points(ana, '2027-01-05', 120);
    expect((await store(ana)).body.season?.pass).toEqual({ price: { amountCents: 999, currency: 'usd' }, owned: false, pending: false });
    const id = await bought(ana, 'season');
    const season = (await store(ana)).body.season;
    expect(season?.pass).toEqual({ price: null, owned: true, pending: false });
    expect(season?.paid?.filter((t) => t.reached)).toHaveLength(2);
    const got = (await claim(ana)).body;
    expect(got).toEqual({ tickets: 50 + 75 + 150 + 200, items: ['Season Pass'] });
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'season.paid' } })).toBe(2);
    expect((await buy(ana, 'season')).status).toBe(409);
    await deliver('charge.refunded', { object: 'charge', payment_intent: `pi_${id}`, refunded: true });
    expect(await owns(ana, 'frm_season_pass')).toBe(false);
    // The paid-track tickets came back; the free track's stayed.
    expect(await prisma.cataloguePurchase.findFirstOrThrow({ where: { userId: ana.userId } })).toMatchObject({ status: 'revoked', unrecovered: 0 });
    await points(ana, '2027-01-06', 200);
    const later = (await claim(ana)).body;
    expect(later.tickets).toBe(100); // free tier 3 only
    expect((await store(ana)).body.season?.paid).toBeUndefined();
    // A claim that read the pass as paid just before the refund landed still finds it revoked under its lock.
    const pass = await prisma.cataloguePurchase.findFirstOrThrow({ where: { userId: ana.userId } });
    const raced = await platformRepo.catalogue.claim({
      userId: ana.userId, seasonId: 'season-race', points: 10_000, free: [], paid: [{ count: 1, tickets: 999 }], passId: pass.id, now: new Date(world.clock.now),
    });
    expect(raced).toEqual({ tickets: 0, items: [] });
  });

  it('the pass is not sold before or after its season, and claims close a week after the end', async () => {
    world.clock.now = Date.parse('2027-03-22T00:00:00.000Z');
    expect((await buy(ana, 'season')).status).toBe(409);
    expect((await store(ana)).body.season?.pass.price).toBeNull();
    expect((await claim(ana)).status).toBe(200);
    world.clock.now = Date.parse('2027-03-28T00:00:01.000Z');
    expect((await store(ana)).body.season).toBeNull();
    expect((await claim(ana)).status).toBe(409);
  });
});

describe('prestige and staff counts', () => {
  it('the profile shows the rank to others and the amount only to its owner', async () => {
    const bo = await signIn(world, 'bob');
    await give(ana, 6000);
    await platformRepo.economy.apply({ userId: ana.userId, delta: -5200, kind: 'shop.purchase', idempotencyKey: 'big' });
    await platformRepo.economy.apply({ userId: ana.userId, delta: 100, kind: 'shop.refund', idempotencyKey: 'back' });
    const mine = (await call<platform.PlayerProfile>(world, ana, 'GET', '/api/v1/players/ana')).body;
    expect(mine.prestige).toEqual({ level: 2, rank: 'Patron', spent: 5100, next: { name: 'Benefactor', spent: 15000 } });
    const theirs = (await call<platform.PlayerProfile>(world, bo, 'GET', '/api/v1/players/ana')).body;
    expect(theirs.prestige).toEqual({ rank: 'Patron', level: 2 });
    expect((await call<platform.PlayerProfile>(world, ana, 'GET', '/api/v1/players/bob')).body.prestige).toBeUndefined();
  });

  it('counts paid and revoked purchases of real players only', async () => {
    const dean = await signIn(world, 'dean');
    await promote(dean, 'admin');
    await bought(ana, 'starter');
    const bot = await signIn(world, 'bot');
    await bought(bot, 'season');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    const counts = (await call<platform.StaffPlusResponse>(world, dean, 'GET', '/api/v1/staff/plus')).body.catalogue;
    expect(counts).toEqual({ starterPacks: 1, seasonPasses: 0, drops: 0, revoked: 0 });
  });
});

describe('the store money gate (ADR-0020, PAYMENTS.md §12)', () => {
  it('closed, the store shows no price and refuses checkout; what was bought stays', async () => {
    await bought(ana, 'starter');
    const open = (await store(ana)).body;
    expect(open.drops).toHaveLength(1);
    expect(open.season?.pass.price).not.toBeNull();

    await prisma.moneyGate.deleteMany({ where: { surface: 'store' } });
    const made = stripe.created.length;
    const closed = (await store(ana)).body;
    expect(closed.starter).toMatchObject({ bought: true, price: null });
    expect(closed.drops).toEqual([]);
    expect(closed.season?.pass).toEqual({ price: null, owned: false, pending: false });
    expect(closed.season?.free).toHaveLength(5);
    expect((await buy(ana, 'season')).status).toBe(503);
    expect((await buy(ana, 'drop', { itemId: 'bnr_first_edition' })).status).toBe(503);
    expect(stripe.created).toHaveLength(made);
  });
});
