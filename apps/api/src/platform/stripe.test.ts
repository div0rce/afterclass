// The Stripe edge (docs/PAYMENTS.md): the webhook signature scheme, both subscription shapes, and
// which subscription an event is about. Nothing here reaches Stripe.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseSubscription, signForTest, StripeRest, subscriptionIdOf, verifySignature } from './stripe.js';

const SECRET = 'whsec_test_only_not_a_real_secret';
const NOW = new Date('2026-12-18T12:00:00Z');
const BODY = '{"id":"evt_1","type":"customer.subscription.updated"}';

describe('verifySignature', () => {
  it('accepts a body signed with the secret, at any v1 position, ignoring v0', () => {
    expect(verifySignature({ header: signForTest(BODY, SECRET, NOW), rawBody: BODY, secret: SECRET, now: NOW })).toBe(true);
    const t = Math.floor(NOW.getTime() / 1000);
    const good = createHmac('sha256', SECRET).update(`${t}.${BODY}`).digest('hex');
    expect(verifySignature({ header: `t=${t},v0=${'0'.repeat(64)},v1=${'a'.repeat(64)},v1=${good}`, rawBody: BODY, secret: SECRET, now: NOW })).toBe(true);
  });

  it('refuses a wrong secret, a changed body, a v0-only header and garbage', () => {
    const header = signForTest(BODY, SECRET, NOW);
    expect(verifySignature({ header, rawBody: BODY, secret: 'whsec_other', now: NOW })).toBe(false);
    expect(verifySignature({ header, rawBody: BODY.replace('updated', 'deleted'), secret: SECRET, now: NOW })).toBe(false);
    expect(verifySignature({ header, rawBody: `${BODY} `, secret: SECRET, now: NOW })).toBe(false);
    expect(verifySignature({ header: header.replace('v1=', 'v0='), rawBody: BODY, secret: SECRET, now: NOW })).toBe(false);
    for (const bad of [undefined, '', 't=abc,v1=zz', 'v1=deadbeef', `t=${Math.floor(NOW.getTime() / 1000)}`]) {
      expect(verifySignature({ header: bad, rawBody: BODY, secret: SECRET, now: NOW })).toBe(false);
    }
  });

  it('refuses a timestamp more than five minutes from now, either way', () => {
    const at = (sec: number) => new Date(NOW.getTime() + sec * 1000);
    expect(verifySignature({ header: signForTest(BODY, SECRET, at(-299)), rawBody: BODY, secret: SECRET, now: NOW })).toBe(true);
    expect(verifySignature({ header: signForTest(BODY, SECRET, at(-301)), rawBody: BODY, secret: SECRET, now: NOW })).toBe(false);
    expect(verifySignature({ header: signForTest(BODY, SECRET, at(301)), rawBody: BODY, secret: SECRET, now: NOW })).toBe(false);
  });
});

describe('parseSubscription', () => {
  const base = { object: 'subscription', id: 'sub_1', customer: 'cus_1', status: 'active', metadata: { user_id: 'u1' }, cancel_at_period_end: false, cancel_at: null };

  it('reads the period from the items (current API) or the subscription (older API)', () => {
    const now = parseSubscription({ ...base, items: { data: [{ current_period_start: 1_800_000_000, current_period_end: 1_802_592_000 }] } });
    const old = parseSubscription({ ...base, current_period_start: 1_800_000_000, current_period_end: 1_802_592_000, items: { data: [] } });
    for (const sub of [now, old]) {
      expect(sub).toEqual({
        id: 'sub_1', customerId: 'cus_1', status: 'active', userId: 'u1', cancelAtPeriodEnd: false, latestInvoicePaid: false, amountCents: null, currency: null,
        currentPeriodStart: new Date(1_800_000_000_000), currentPeriodEnd: new Date(1_802_592_000_000),
      });
    }
  });

  it("reads what it renews at from its own item's price", () => {
    const sub = parseSubscription({ ...base, items: { data: [{ current_period_start: 1, current_period_end: 2, price: { unit_amount: 399, currency: 'usd' } }] } });
    expect(sub).toMatchObject({ amountCents: 399, currency: 'usd' });
  });

  it('a cancel in either billing mode means it ends with the period', () => {
    const item = { items: { data: [{ current_period_start: 1, current_period_end: 2 }] } };
    expect(parseSubscription({ ...base, ...item, cancel_at_period_end: true })?.cancelAtPeriodEnd).toBe(true);
    expect(parseSubscription({ ...base, ...item, cancel_at: 2 })?.cancelAtPeriodEnd).toBe(true);
    expect(parseSubscription({ ...base, ...item, customer: { id: 'cus_x' } })?.customerId).toBe('cus_x');
  });

  it('the period counts as paid only when the expanded latest invoice is paid', () => {
    const item = { items: { data: [{ current_period_start: 1, current_period_end: 2 }] } };
    expect(parseSubscription({ ...base, ...item, latest_invoice: { id: 'in_1', status: 'paid' } })?.latestInvoicePaid).toBe(true);
    // A renewal's invoice is a draft for about an hour while the period has already moved on.
    expect(parseSubscription({ ...base, ...item, latest_invoice: { id: 'in_2', status: 'draft' } })?.latestInvoicePaid).toBe(false);
    expect(parseSubscription({ ...base, ...item, latest_invoice: { id: 'in_3', status: 'open' } })?.latestInvoicePaid).toBe(false);
    expect(parseSubscription({ ...base, ...item, latest_invoice: 'in_4' })?.latestInvoicePaid).toBe(false);
  });

  it('is null for anything that is not a whole subscription', () => {
    expect(parseSubscription(null)).toBeNull();
    expect(parseSubscription({ ...base, object: 'invoice' })).toBeNull();
    expect(parseSubscription({ ...base, items: { data: [] } })).toBeNull();
  });
});

describe('subscriptionIdOf', () => {
  it('finds the subscription in each kind of event', () => {
    expect(subscriptionIdOf({ type: 'customer.subscription.deleted', object: { id: 'sub_a' } })).toBe('sub_a');
    expect(subscriptionIdOf({ type: 'checkout.session.completed', object: { subscription: 'sub_b' } })).toBe('sub_b');
    expect(subscriptionIdOf({ type: 'invoice.paid', object: { parent: { subscription_details: { subscription: 'sub_c' } } } })).toBe('sub_c');
    expect(subscriptionIdOf({ type: 'invoice.payment_failed', object: { subscription: 'sub_d' } })).toBe('sub_d');
    expect(subscriptionIdOf({ type: 'charge.refunded', object: { id: 'ch_1' } })).toBeNull();
  });
});

describe('StripeRest', () => {
  it('creates a subscription Checkout Session with Managed Payments, the player and their customer', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new StripeRest({ secretKey: 'sk_test_fake', fetch: fake });
    const out = await client.createCheckout({ userId: 'u1', customerId: 'cus_1', priceId: 'price_1', successUrl: 'https://a/plus?checkout=done', cancelUrl: 'https://a/plus' });
    expect(out.url).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
    expect(seen[0]?.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    const form = new URLSearchParams(String(seen[0]?.init.body));
    expect(Object.fromEntries(form)).toMatchObject({
      mode: 'subscription', 'line_items[0][price]': 'price_1', 'managed_payments[enabled]': 'true', client_reference_id: 'u1',
      'subscription_data[metadata][user_id]': 'u1', customer: 'cus_1',
    });
    expect((seen[0]?.init.headers as Record<string, string>)['authorization']).toBe('Bearer sk_test_fake');
  });

  it('turns an error status into a StripeError and a 404 into null', async () => {
    const answer = (status: number) => (async () => new Response('{}', { status })) as unknown as typeof fetch;
    await expect(new StripeRest({ secretKey: 'sk_test_fake', fetch: answer(500) }).getPrice('price_1')).rejects.toThrow('stripe request failed (500)');
    expect(await new StripeRest({ secretKey: 'sk_test_fake', fetch: answer(404) }).getSubscription('sub_1')).toBeNull();
  });

  it('reads a subscription with its latest invoice expanded', async () => {
    const urls: string[] = [];
    const fake = (async (url: string) => {
      urls.push(url);
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;
    await new StripeRest({ secretKey: 'sk_test_fake', fetch: fake }).getSubscription('sub_1');
    expect(new URL(urls[0] ?? '').searchParams.getAll('expand[]')).toEqual(['latest_invoice']);
  });

  it('cancels with a DELETE on the subscription, asking for no refund', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ object: 'subscription', id: 'sub_1', customer: 'cus_1', status: 'canceled', items: { data: [{ current_period_start: 1, current_period_end: 2 }] } }), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await new StripeRest({ secretKey: 'sk_test_fake', fetch: fake }).cancelSubscription('sub_1');
    expect(out?.status).toBe('canceled');
    expect(seen[0]?.url).toBe('https://api.stripe.com/v1/subscriptions/sub_1');
    expect(seen[0]?.init.method).toBe('DELETE');
    expect(seen[0]?.init.body).toBeUndefined();
  });
});
