// apps/api — the only file that talks to Stripe (docs/PAYMENTS.md). Plain `fetch` against Stripe's
// REST API (form-encoded, Bearer key) and Stripe's documented webhook signature scheme, so there is no
// SDK to keep current. Everything about Stripe's shapes stays here; the routes see `StripeClient`.
// Afterclass uses Stripe Managed Payments (Stripe is the merchant of record), which works only with
// hosted Checkout: no card form, no card number and no Payment Intent ever touches Afterclass.
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface StripeSubscription {
  readonly id: string;
  readonly customerId: string;
  readonly status: string;
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  readonly cancelAtPeriodEnd: boolean;
  /** What it renews at: its own price, which a new price for new subscribers does not change. */
  readonly amountCents: number | null;
  readonly currency: string | null;
  /** `metadata.user_id`, set by our checkout. */
  readonly userId: string | null;
  /**
   * The subscription's latest invoice is paid. At a renewal Stripe moves the period on and keeps the
   * status `active` for about an hour while the new invoice is still a draft, so `active` alone does
   * not mean the new period was paid. Needs `latest_invoice` expanded; unexpanded reads as false.
   */
  readonly latestInvoicePaid: boolean;
}

export interface StripePrice {
  readonly amountCents: number;
  readonly currency: string;
  /** `month` for a recurring price; null for a one-time price (the paid catalogue). */
  readonly interval: string | null;
}

/** A Checkout Session in `payment` mode (the paid catalogue), as Stripe has it now. */
export interface StripeCheckout {
  readonly id: string;
  /** open | complete | expired */
  readonly status: string;
  /** paid | unpaid | no_payment_required */
  readonly paymentStatus: string;
  readonly paymentIntentId: string | null;
  readonly amountCents: number | null;
  readonly currency: string | null;
  /** Our purchase id, `metadata.purchase_id`. */
  readonly purchaseId: string | null;
  /** The hosted page, while the session is open. */
  readonly url: string | null;
}

/** What the routes need from Stripe. Tests pass a fake; nothing in a test reaches Stripe. */
export interface StripeClient {
  createCheckout(input: { userId: string; customerId: string | null; priceId: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }>;
  createPortal(input: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
  getSubscription(id: string): Promise<StripeSubscription | null>;
  /** Cancel now, without a refund (Stripe's default). Null when Stripe has no such subscription. */
  cancelSubscription(id: string): Promise<StripeSubscription | null>;
  getPrice(id: string): Promise<StripePrice | null>;
  /** A one-time Checkout Session (`mode=payment`) for one paid-catalogue purchase, expiring at `expiresAt`. */
  createPaymentCheckout(input: { userId: string; purchaseId: string; priceId: string; expiresAt: Date; successUrl: string; cancelUrl: string }): Promise<{ id: string; url: string }>;
  getCheckoutSession(id: string): Promise<StripeCheckout | null>;
}

export class StripeError extends Error {
  constructor(readonly status: number) {
    super(`stripe request failed (${status})`);
    this.name = 'StripeError';
  }
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** An id that is either a string or an expanded object with one. */
const idOf = (v: unknown): string | null => str(v) ?? (isRecord(v) ? str(v['id']) : null);

/**
 * Read a subscription object in either shape Stripe has used: the period on the subscription itself
 * (API versions before 2025-03-31) or on its items (since). Cancelling from the portal sets
 * `cancel_at_period_end` (classic billing) or `cancel_at` (flexible billing); either means "ends at
 * the close of this period".
 */
export function parseSubscription(raw: unknown): StripeSubscription | null {
  if (!isRecord(raw) || raw['object'] !== 'subscription') return null;
  const items = isRecord(raw['items']) && Array.isArray(raw['items']['data']) ? (raw['items']['data'] as unknown[]) : [];
  const item = isRecord(items[0]) ? items[0] : {};
  const start = num(raw['current_period_start']) ?? num(item['current_period_start']);
  const end = num(raw['current_period_end']) ?? num(item['current_period_end']);
  const id = str(raw['id']);
  const customerId = idOf(raw['customer']);
  const status = str(raw['status']);
  if (!id || !customerId || !status || start === null || end === null) return null;
  const metadata = isRecord(raw['metadata']) ? raw['metadata'] : {};
  const invoice = raw['latest_invoice'];
  const price = isRecord(item['price']) ? item['price'] : {};
  return {
    id,
    customerId,
    status,
    currentPeriodStart: new Date(start * 1000),
    currentPeriodEnd: new Date(end * 1000),
    cancelAtPeriodEnd: raw['cancel_at_period_end'] === true || num(raw['cancel_at']) !== null,
    amountCents: num(price['unit_amount']),
    currency: str(price['currency']),
    userId: str(metadata['user_id']),
    latestInvoicePaid: isRecord(invoice) && invoice['status'] === 'paid',
  };
}

/** A Checkout Session object; null when it is not one. */
export function parseCheckout(raw: unknown): StripeCheckout | null {
  if (!isRecord(raw) || raw['object'] !== 'checkout.session') return null;
  const id = str(raw['id']);
  const status = str(raw['status']);
  if (!id || !status) return null;
  const metadata = isRecord(raw['metadata']) ? raw['metadata'] : {};
  return {
    id,
    status,
    paymentStatus: str(raw['payment_status']) ?? 'unpaid',
    paymentIntentId: idOf(raw['payment_intent']),
    amountCents: num(raw['amount_total']),
    currency: str(raw['currency']),
    purchaseId: str(metadata['purchase_id']),
    url: str(raw['url']),
  };
}

/** The subscription an event is about, whatever kind of object it carries. */
export function subscriptionIdOf(event: { type: string; object: Json }): string | null {
  const o = event.object;
  if (event.type.startsWith('customer.subscription.')) return str(o['id']);
  if (event.type === 'checkout.session.completed') return idOf(o['subscription']);
  if (event.type.startsWith('invoice.')) {
    // Since API 2025-03-31 an invoice names its subscription under `parent`; before, at the top.
    const parent = isRecord(o['parent']) && isRecord(o['parent']['subscription_details']) ? o['parent']['subscription_details'] : {};
    return idOf(parent['subscription']) ?? idOf(o['subscription']);
  }
  return null;
}

// ---- Webhook signatures --------------------------------------------------------------------------

/** Stripe's own libraries refuse a signature older than five minutes; so do we. */
export const SIGNATURE_TOLERANCE_SEC = 300;

/**
 * True when the `Stripe-Signature` header proves Stripe sent exactly `rawBody`: some `v1` entry is
 * the hex HMAC-SHA256 of "<t>.<raw body>" under the endpoint's signing secret, and `t` is within the
 * tolerance of now. `v0` (sandbox) and any other entry are ignored. Anything malformed is false.
 */
export function verifySignature(input: { header: string | undefined; rawBody: string; secret: string; now: Date; toleranceSec?: number }): boolean {
  if (!input.header || !input.secret) return false;
  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of input.header.split(',')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === 't') timestamp = value;
    else if (key === 'v1') signatures.push(value);
  }
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(input.now.getTime() / 1000 - Number(timestamp)) > (input.toleranceSec ?? SIGNATURE_TOLERANCE_SEC)) return false;
  const expected = createHmac('sha256', input.secret).update(`${timestamp}.${input.rawBody}`, 'utf8').digest();
  return signatures.some((sig) => {
    if (!/^[0-9a-f]{64}$/i.test(sig)) return false;
    return timingSafeEqual(Buffer.from(sig, 'hex'), expected);
  });
}

/** Sign a body the way Stripe does. Tests use it to send genuine-looking events; nothing else does. */
export function signForTest(rawBody: string, secret: string, at: Date): string {
  const t = Math.floor(at.getTime() / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex')}`;
}

// ---- The REST client -----------------------------------------------------------------------------

/**
 * The form for a one-time Checkout Session: Managed Payments (Stripe is the merchant of record), our
 * purchase id in its metadata so every event about it names the purchase, and an expiry that matches
 * the purchase's hold (Stripe allows 30 minutes to 24 hours).
 */
export function paymentCheckoutForm(input: { userId: string; purchaseId: string; priceId: string; expiresAt: Date; successUrl: string; cancelUrl: string }): Record<string, string> {
  return {
    mode: 'payment',
    'line_items[0][price]': input.priceId,
    'line_items[0][quantity]': '1',
    'managed_payments[enabled]': 'true',
    client_reference_id: input.userId,
    'metadata[user_id]': input.userId,
    'metadata[purchase_id]': input.purchaseId,
    expires_at: String(Math.floor(input.expiresAt.getTime() / 1000)),
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
  };
}

const API = 'https://api.stripe.com/v1';

export class StripeRest implements StripeClient {
  readonly #key: string;
  readonly #fetch: typeof fetch;

  constructor(options: { secretKey: string; fetch?: typeof fetch }) {
    this.#key = options.secretKey;
    this.#fetch = options.fetch ?? fetch;
  }

  async #call(method: 'GET' | 'POST' | 'DELETE', path: string, form?: Record<string, string>): Promise<Json | null> {
    let response: Response;
    try {
      response = await this.#fetch(`${API}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.#key}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // The cause is dropped on purpose: it can quote the request, key included.
      throw new StripeError(0);
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new StripeError(response.status);
    const parsed: unknown = await response.json().catch(() => null);
    if (!isRecord(parsed)) throw new StripeError(response.status);
    return parsed;
  }

  async createCheckout(input: { userId: string; customerId: string | null; priceId: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }> {
    const session = await this.#call('POST', '/checkout/sessions', {
      mode: 'subscription',
      'line_items[0][price]': input.priceId,
      'line_items[0][quantity]': '1',
      // Stripe is the merchant of record (Managed Payments): it charges, files tax and handles refunds.
      'managed_payments[enabled]': 'true',
      client_reference_id: input.userId,
      'metadata[user_id]': input.userId,
      // Copied onto the subscription, so every later event names the player even if it arrives first.
      'subscription_data[metadata][user_id]': input.userId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      ...(input.customerId ? { customer: input.customerId } : {}),
    });
    const url = str(session?.['url']);
    if (!url) throw new StripeError(502);
    return { url };
  }

  async createPortal(input: { customerId: string; returnUrl: string }): Promise<{ url: string }> {
    const session = await this.#call('POST', '/billing_portal/sessions', { customer: input.customerId, return_url: input.returnUrl });
    const url = str(session?.['url']);
    if (!url) throw new StripeError(502);
    return { url };
  }

  async getSubscription(id: string): Promise<StripeSubscription | null> {
    return parseSubscription(await this.#call('GET', `/subscriptions/${encodeURIComponent(id)}?expand%5B%5D=latest_invoice`));
  }

  async cancelSubscription(id: string): Promise<StripeSubscription | null> {
    return parseSubscription(await this.#call('DELETE', `/subscriptions/${encodeURIComponent(id)}`));
  }

  async getPrice(id: string): Promise<StripePrice | null> {
    const price = await this.#call('GET', `/prices/${encodeURIComponent(id)}`);
    const recurring = isRecord(price?.['recurring']) ? price['recurring'] : {};
    const amountCents = num(price?.['unit_amount']);
    const currency = str(price?.['currency']);
    const interval = str(recurring['interval']);
    return amountCents !== null && currency && price?.['active'] !== false ? { amountCents, currency, interval } : null;
  }

  async createPaymentCheckout(input: { userId: string; purchaseId: string; priceId: string; expiresAt: Date; successUrl: string; cancelUrl: string }): Promise<{ id: string; url: string }> {
    const session = await this.#call('POST', '/checkout/sessions', paymentCheckoutForm(input));
    const id = str(session?.['id']);
    const url = str(session?.['url']);
    if (!id || !url) throw new StripeError(502);
    return { id, url };
  }

  async getCheckoutSession(id: string): Promise<StripeCheckout | null> {
    return parseCheckout(await this.#call('GET', `/checkout/sessions/${encodeURIComponent(id)}`));
  }
}
