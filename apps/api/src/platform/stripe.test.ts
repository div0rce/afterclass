// The Stripe edge (docs/PAYMENTS.md): the webhook signature scheme, both subscription shapes, and
// which subscription an event is about. Nothing here reaches Stripe.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseInvoice, parseSubscription, planCheckoutForm, planEventOf, signForTest, sponsorInvoiceForm, StripeRest, subscriptionIdOf, verifySignature } from './stripe.js';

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
        currentPeriodStart: new Date(1_800_000_000_000), currentPeriodEnd: new Date(1_802_592_000_000), planId: null, pausedUntil: null, interval: null,
      });
    }
  });

  it("reads a shop's plan id and a pause, and a pause with no end as far in the future", () => {
    const period = { items: { data: [{ current_period_start: 1_800_000_000, current_period_end: 1_802_592_000 }] } };
    const plan = parseSubscription({ ...base, ...period, metadata: { sponsor_plan_id: 'plan_1' }, pause_collection: { behavior: 'void', resumes_at: 1_810_000_000 } });
    expect(plan).toMatchObject({ planId: 'plan_1', userId: null, pausedUntil: new Date(1_810_000_000_000) });
    const open = parseSubscription({ ...base, ...period, pause_collection: { behavior: 'void', resumes_at: null } });
    expect(open?.pausedUntil?.getUTCFullYear()).toBe(9999);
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
      return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new StripeRest({ secretKey: 'sk_test_fake', fetch: fake });
    const out = await client.createCheckout({ userId: 'u1', customerId: 'cus_1', priceId: 'price_1', successUrl: 'https://a/plus?checkout=done', cancelUrl: 'https://a/plus' });
    expect(out).toEqual({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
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

  it('closes an open Checkout Session, and reads back one Stripe will not close', async () => {
    const seen: string[] = [];
    const session = (status: string) => JSON.stringify({ object: 'checkout.session', id: 'cs_1', status, payment_status: status === 'complete' ? 'paid' : 'unpaid', subscription: status === 'complete' ? 'sub_9' : null });
    const open = (async (url: string, init: RequestInit) => {
      seen.push(`${init.method} ${url}`);
      return new Response(session('expired'), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await new StripeRest({ secretKey: 'sk_test_fake', fetch: open }).expireCheckout('cs_1')).toMatchObject({ id: 'cs_1', status: 'expired' });
    expect(seen).toEqual(['POST https://api.stripe.com/v1/checkout/sessions/cs_1/expire']);

    // Already paid: Stripe refuses the expire, and the session is read as it is, with its subscription.
    const paid = (async (_url: string, init: RequestInit) =>
      init.method === 'POST' ? new Response('{"error":{}}', { status: 400 }) : new Response(session('complete'), { status: 200 })) as unknown as typeof fetch;
    expect(await new StripeRest({ secretKey: 'sk_test_fake', fetch: paid }).expireCheckout('cs_1')).toMatchObject({ status: 'complete', subscriptionId: 'sub_9' });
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

describe("a shop's invoice", () => {
  const input = { customerId: 'cus_shop', ref: 'inv_ours', amountCents: 24_900, currency: 'usd', description: 'Feed card, two weeks', dueDays: 14, footer: 'Refund terms.', tax: 'none' as const };
  const invoice = (status: string, total = 0) => ({ id: 'in_1', object: 'invoice', status, total, metadata: { sponsor_invoice_id: 'inv_ours' }, hosted_invoice_url: status === 'draft' ? null : 'https://invoice.stripe.com/i/in_1', status_transitions: { paid_at: status === 'paid' ? 1800000000 : null } });

  /** A Stripe that holds one invoice and moves it the way the real one does. */
  function stripeWith(start: string | null, total = 0) {
    let status = start;
    let sum = total;
    const calls: Array<{ method: string; path: string; form: Record<string, string>; key: string | undefined }> = [];
    const fake = (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname.replace('/v1', '');
      calls.push({ method: String(init.method), path, form: Object.fromEntries(new URLSearchParams(String(init.body ?? ''))), key: (init.headers as Record<string, string>)['idempotency-key'] });
      if (init.method === 'POST' && path === '/invoices') status = 'draft';
      else if (path === '/invoiceitems') {
        sum += 24_900;
        return new Response(JSON.stringify({ id: 'ii_1', object: 'invoiceitem' }), { status: 200 });
      } else if (path.endsWith('/finalize')) status = 'open';
      else if (path.endsWith('/void')) status = 'void';
      else if (init.method === 'DELETE') {
        status = null;
        return new Response(JSON.stringify({ id: 'in_1', deleted: true }), { status: 200 });
      }
      return status === null ? new Response('{}', { status: 404 }) : new Response(JSON.stringify(invoice(status, sum)), { status: 200 });
    }) as unknown as typeof fetch;
    return { client: new StripeRest({ secretKey: 'sk_test_fake', fetch: fake }), calls };
  }

  it('is sent by email to be paid on Stripe\'s page, never charged, and names our invoice', () => {
    expect(sponsorInvoiceForm(input)).toEqual({
      customer: 'cus_shop', collection_method: 'send_invoice', days_until_due: '14', auto_advance: 'false', currency: 'usd', description: 'Feed card, two weeks', footer: 'Refund terms.',
      'metadata[sponsor_invoice_id]': 'inv_ours', 'automatic_tax[enabled]': 'false',
    });
    expect(sponsorInvoiceForm({ ...input, tax: 'stripe' })['automatic_tax[enabled]']).toBe('true');
  });

  it('reads an invoice, and nothing that is not one', () => {
    expect(parseInvoice(invoice('paid', 24_900))).toEqual({ id: 'in_1', status: 'paid', ref: 'inv_ours', paidAt: new Date(1800000000 * 1000), hostedUrl: 'https://invoice.stripe.com/i/in_1', totalCents: 24_900 });
    expect(parseInvoice(invoice('draft'))).toMatchObject({ status: 'draft', paidAt: null, hostedUrl: null });
    expect(parseInvoice({ id: 'sub_1', object: 'subscription', status: 'active' })).toBeNull();
    expect(parseInvoice(null)).toBeNull();
  });

  it('makes the draft, adds one line, finalizes and sends, each step with its own idempotency key', async () => {
    const { client, calls } = stripeWith(null);
    const created: string[] = [];
    const out = await client.createInvoice({ ...input, onCreated: async (id) => void created.push(id) });
    expect(out).toMatchObject({ id: 'in_1', status: 'open', totalCents: 24_900 });
    expect(created).toEqual(['in_1']);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /invoices', 'GET /invoices/in_1', 'POST /invoiceitems', 'POST /invoices/in_1/finalize', 'POST /invoices/in_1/send']);
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.key)).toEqual(['sponsor-invoice:inv_ours:create', 'sponsor-invoice:inv_ours:item', 'sponsor-invoice:inv_ours:finalize', 'sponsor-invoice:inv_ours:send']);
    expect(calls[2]?.form).toMatchObject({ customer: 'cus_shop', invoice: 'in_1', amount: '24900', currency: 'usd' });
  });

  it('carries on from where an earlier try stopped, repeating no step', async () => {
    const drafted = stripeWith('draft', 24_900);
    await drafted.client.createInvoice({ ...input, stripeInvoiceId: 'in_1' });
    expect(drafted.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /invoices/in_1', 'POST /invoices/in_1/finalize', 'POST /invoices/in_1/send']);
    const paid = stripeWith('paid', 24_900);
    expect((await paid.client.createInvoice({ ...input, stripeInvoiceId: 'in_1' })).status).toBe('paid');
    expect(paid.calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('calls off an unpaid one: a draft is deleted, an open one voided, a paid one left alone', async () => {
    const draft = stripeWith('draft');
    expect((await draft.client.cancelInvoice('in_1'))?.status).toBe('void');
    expect(draft.calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/invoices/in_1' });
    const open = stripeWith('open', 24_900);
    expect((await open.client.cancelInvoice('in_1'))?.status).toBe('void');
    expect(open.calls.at(-1)?.path).toBe('/invoices/in_1/void');
    const paid = stripeWith('paid', 24_900);
    expect((await paid.client.cancelInvoice('in_1'))?.status).toBe('paid');
    expect(paid.calls).toHaveLength(1);
    expect(await stripeWith(null).client.cancelInvoice('in_1')).toBeNull();
  });
});

describe("a shop's plan at Stripe", () => {
  it('starts as a subscription checkout that names the plan on the session and the subscription, with no Managed Payments', () => {
    const form = planCheckoutForm({ customerId: 'cus_shop_1', priceId: 'price_shop_month', planId: 'plan_1', successUrl: 'https://afterclass.example/ok', cancelUrl: 'https://afterclass.example/back', tax: 'none' });
    expect(form).toMatchObject({ mode: 'subscription', customer: 'cus_shop_1', 'line_items[0][price]': 'price_shop_month', 'metadata[sponsor_plan_id]': 'plan_1', 'subscription_data[metadata][sponsor_plan_id]': 'plan_1' });
    expect(Object.keys(form).join(' ')).not.toMatch(/managed_payments|automatic_tax/);
    expect(planCheckoutForm({ customerId: 'c', priceId: 'p', planId: 'plan_1', successUrl: 'https://a.example', cancelUrl: 'https://a.example', tax: 'stripe' })['automatic_tax[enabled]']).toBe('true');
  });

  it('finds the plan an event is about on the subscription, or on what an invoice kept of it', () => {
    expect(planEventOf({ type: 'customer.subscription.updated', object: { id: 'sub_1', object: 'subscription', metadata: { sponsor_plan_id: 'plan_1' } } })).toEqual({ subscriptionId: 'sub_1', planId: 'plan_1' });
    expect(planEventOf({ type: 'invoice.paid', object: { id: 'in_1', object: 'invoice', parent: { subscription_details: { subscription: 'sub_1', metadata: { sponsor_plan_id: 'plan_1' } } } } })).toEqual({ subscriptionId: 'sub_1', planId: 'plan_1' });
    expect(planEventOf({ type: 'invoice.paid', object: { id: 'in_1', object: 'invoice', subscription: 'sub_1' } })).toEqual({ subscriptionId: 'sub_1', planId: null });
    expect(planEventOf({ type: 'invoice.paid', object: { id: 'in_1', object: 'invoice' } })).toBeNull();
  });
});
