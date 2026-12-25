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
  /** `metadata.sponsor_plan_id`, set by a shop's checkout (docs/SPONSORS.md §14). */
  readonly planId?: string | null;
  /** How often its price recurs (`month`, `year`), as Stripe has it. */
  readonly interval?: string | null;
  /** Payment collection is paused until then (`pause_collection`); a pause with no end reads as far in the future. */
  readonly pausedUntil?: Date | null;
}

export interface StripePrice {
  readonly amountCents: number;
  readonly currency: string;
  /** `month` for a recurring price; null for a one-time price (the paid catalogue). */
  readonly interval: string | null;
  /** How many intervals pass between charges (`recurring.interval_count`); 1 when Stripe does not say. */
  readonly intervalCount?: number;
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
  /** The subscription a completed `subscription` session made (Afterclass+). */
  readonly subscriptionId?: string | null;
}

/** An invoice to a shop (docs/SPONSORS.md §12), as Stripe has it now. */
export interface StripeInvoice {
  readonly id: string;
  /** draft | open | paid | void | uncollectible */
  readonly status: string;
  /** Our invoice id, `metadata.sponsor_invoice_id`. */
  readonly ref: string | null;
  readonly paidAt: Date | null;
  /** Stripe's page for it: what the shop is emailed. Null while it is a draft. */
  readonly hostedUrl: string | null;
  /** What its lines add up to, in cents. Zero for a draft with no line yet. */
  readonly totalCents: number;
}

/** What it takes to bill a shop once. `ref` is our invoice id: it keys every step, so a retry repeats none. */
export interface SponsorInvoiceInput {
  readonly customerId: string;
  readonly ref: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly description: string;
  readonly dueDays: number;
  /** The refund terms, printed at the foot of the invoice. */
  readonly footer: string;
  /** `stripe`: Stripe Tax works the tax out. `none`: no tax line. */
  readonly tax: 'none' | 'stripe';
  /** Stripe's id for it, when an earlier try got as far as making the draft: that invoice is carried on, and no new one is made. */
  readonly stripeInvoiceId?: string;
  /** Called with Stripe's id as soon as the draft exists, before it is finalized or sent. */
  readonly onCreated?: (stripeInvoiceId: string) => Promise<void>;
}

/** What the routes need from Stripe. Tests pass a fake; nothing in a test reaches Stripe. */
export interface StripeClient {
  createCheckout(input: { userId: string; customerId: string | null; priceId: string; successUrl: string; cancelUrl: string }): Promise<{ id: string; url: string }>;
  /**
   * Close an open Checkout Session so it can no longer be paid, and return how Stripe then has it. One
   * Stripe will not close (already paid, already expired) is read back as it is; null when unknown.
   */
  expireCheckout(id: string): Promise<StripeCheckout | null>;
  createPortal(input: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
  getSubscription(id: string): Promise<StripeSubscription | null>;
  /** Cancel now, without a refund (Stripe's default). Null when Stripe has no such subscription. */
  cancelSubscription(id: string): Promise<StripeSubscription | null>;
  getPrice(id: string): Promise<StripePrice | null>;
  /** A one-time Checkout Session (`mode=payment`) for one paid-catalogue purchase, expiring at `expiresAt`. */
  createPaymentCheckout(input: { userId: string; purchaseId: string; priceId: string; expiresAt: Date; successUrl: string; cancelUrl: string }): Promise<{ id: string; url: string }>;
  getCheckoutSession(id: string): Promise<StripeCheckout | null>;
  /** A customer for a shop we invoice: its name and the address its invoices go to. */
  createCustomer(input: { ref: string; name: string; email: string }): Promise<{ id: string }>;
  updateCustomer(id: string, input: { name: string; email: string }): Promise<void>;
  /** Make a one-off invoice, finalize it and email it to the shop. It is collected by Stripe's hosted page, never here. */
  createInvoice(input: SponsorInvoiceInput): Promise<StripeInvoice>;
  getInvoice(id: string): Promise<StripeInvoice | null>;
  /** Call off an unpaid invoice: a draft is deleted, an open one voided. The invoice as it then is; null when Stripe has none. */
  cancelInvoice(id: string): Promise<StripeInvoice | null>;
  /** A Checkout Session (`mode=subscription`) where a shop pays for its plan by card. Afterclass is the seller. */
  createPlanCheckout(input: PlanCheckoutInput): Promise<{ url: string }>;
  /** Stop charging a shop until `until`: invoices in between are voided, and charging starts again by itself. */
  pauseSubscription(id: string, until: Date): Promise<StripeSubscription | null>;
  resumeSubscription(id: string): Promise<StripeSubscription | null>;
  /** End at the close of the paid period (true), or take that back (false). Nothing is refunded or charged. */
  setCancelAtPeriodEnd(id: string, cancel: boolean): Promise<StripeSubscription | null>;
}

/** What it takes to start a shop's plan. `planId` is ours: it rides on the session and the subscription. */
export interface PlanCheckoutInput {
  readonly customerId: string;
  readonly priceId: string;
  readonly planId: string;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly tax: 'none' | 'stripe';
}

/** The form for a shop's plan checkout. No Managed Payments: this is a sale to a business, with Afterclass as the seller. */
export function planCheckoutForm(input: PlanCheckoutInput): Record<string, string> {
  return {
    mode: 'subscription',
    customer: input.customerId,
    'line_items[0][price]': input.priceId,
    'line_items[0][quantity]': '1',
    client_reference_id: input.planId,
    'metadata[sponsor_plan_id]': input.planId,
    // Copied onto the subscription, so every later event names the plan even if it arrives first.
    'subscription_data[metadata][sponsor_plan_id]': input.planId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    ...(input.tax === 'stripe' ? { 'automatic_tax[enabled]': 'true', 'customer_update[address]': 'auto', billing_address_collection: 'required' } : {}),
  };
}

/** A pause with no end date, read as a date: far enough out that nothing treats it as over. */
const PAUSED_FOR_GOOD = new Date(Date.UTC(9999, 0, 1));

/**
 * The shop plan an event is about: the subscription, and our plan id when the object carries it
 * (a subscription's own metadata, a checkout session's, or the copy an invoice keeps). Null when the
 * event names no subscription.
 */
export function planEventOf(event: { type: string; object: Json }): { subscriptionId: string; planId: string | null } | null {
  const subscriptionId = subscriptionIdOf(event);
  if (!subscriptionId) return null;
  const o = event.object;
  const own = isRecord(o['metadata']) ? str(o['metadata']['sponsor_plan_id']) : null;
  const parent = isRecord(o['parent']) && isRecord(o['parent']['subscription_details']) ? o['parent']['subscription_details'] : {};
  const details = isRecord(o['subscription_details']) ? o['subscription_details'] : {};
  const kept = [parent['metadata'], details['metadata']].map((m) => (isRecord(m) ? str(m['sponsor_plan_id']) : null)).find((v) => v) ?? null;
  return { subscriptionId, planId: own ?? kept };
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
    interval: isRecord(price['recurring']) ? str(price['recurring']['interval']) : null,
    currency: str(price['currency']),
    userId: str(metadata['user_id']),
    latestInvoicePaid: isRecord(invoice) && invoice['status'] === 'paid',
    planId: str(metadata['sponsor_plan_id']),
    pausedUntil: isRecord(raw['pause_collection']) ? (num(raw['pause_collection']['resumes_at']) !== null ? new Date((num(raw['pause_collection']['resumes_at']) as number) * 1000) : PAUSED_FOR_GOOD) : null,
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
    subscriptionId: idOf(raw['subscription']),
  };
}

/** An Invoice object; null when it is not one. */
export function parseInvoice(raw: unknown): StripeInvoice | null {
  if (!isRecord(raw) || raw['object'] !== 'invoice') return null;
  const id = str(raw['id']);
  const status = str(raw['status']);
  if (!id || !status) return null;
  const metadata = isRecord(raw['metadata']) ? raw['metadata'] : {};
  const transitions = isRecord(raw['status_transitions']) ? raw['status_transitions'] : {};
  const paid = num(transitions['paid_at']);
  return { id, status, ref: str(metadata['sponsor_invoice_id']), paidAt: paid === null ? null : new Date(paid * 1000), hostedUrl: str(raw['hosted_invoice_url']), totalCents: num(raw['total']) ?? 0 };
}

/**
 * The form for a shop's invoice: sent by email and paid on Stripe's hosted page within `dueDays`,
 * never charged automatically (`auto_advance=false`: only our own finalize and send move it on), with
 * our invoice id in its metadata so every event about it names ours. This is an ordinary invoice with
 * Afterclass as the seller: Managed Payments sells digital goods through Checkout and does not cover it.
 */
export function sponsorInvoiceForm(input: SponsorInvoiceInput): Record<string, string> {
  return {
    customer: input.customerId,
    collection_method: 'send_invoice',
    days_until_due: String(input.dueDays),
    auto_advance: 'false',
    currency: input.currency,
    description: input.description,
    footer: input.footer,
    'metadata[sponsor_invoice_id]': input.ref,
    'automatic_tax[enabled]': input.tax === 'stripe' ? 'true' : 'false',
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

  /** `key`: Stripe's Idempotency-Key. The same key on a retry gets the first answer back and makes nothing new. */
  async #call(method: 'GET' | 'POST' | 'DELETE', path: string, form?: Record<string, string>, key?: string): Promise<Json | null> {
    let response: Response;
    try {
      response = await this.#fetch(`${API}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.#key}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...(key ? { 'idempotency-key': key } : {}) },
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

  async createCheckout(input: { userId: string; customerId: string | null; priceId: string; successUrl: string; cancelUrl: string }): Promise<{ id: string; url: string }> {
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
    const id = str(session?.['id']);
    const url = str(session?.['url']);
    if (!id || !url) throw new StripeError(502);
    return { id, url };
  }

  async expireCheckout(id: string): Promise<StripeCheckout | null> {
    try {
      return parseCheckout(await this.#call('POST', `/checkout/sessions/${encodeURIComponent(id)}/expire`));
    } catch (err) {
      if (err instanceof StripeError && err.status >= 400 && err.status < 500) return this.getCheckoutSession(id);
      throw err;
    }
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

  async createPlanCheckout(input: PlanCheckoutInput): Promise<{ url: string }> {
    const url = str((await this.#call('POST', '/checkout/sessions', planCheckoutForm(input)))?.['url']);
    if (!url) throw new StripeError(502);
    return { url };
  }

  async #updateSubscription(id: string, form: Record<string, string>): Promise<StripeSubscription | null> {
    return parseSubscription(await this.#call('POST', `/subscriptions/${encodeURIComponent(id)}?expand%5B%5D=latest_invoice`, form));
  }

  async pauseSubscription(id: string, until: Date): Promise<StripeSubscription | null> {
    return this.#updateSubscription(id, { 'pause_collection[behavior]': 'void', 'pause_collection[resumes_at]': String(Math.floor(until.getTime() / 1000)) });
  }

  async resumeSubscription(id: string): Promise<StripeSubscription | null> {
    // An empty value unsets it (Stripe's documented way to resume collection).
    return this.#updateSubscription(id, { pause_collection: '' });
  }

  async setCancelAtPeriodEnd(id: string, cancel: boolean): Promise<StripeSubscription | null> {
    return this.#updateSubscription(id, { cancel_at_period_end: cancel ? 'true' : 'false' });
  }

  async getPrice(id: string): Promise<StripePrice | null> {
    const price = await this.#call('GET', `/prices/${encodeURIComponent(id)}`);
    const recurring = isRecord(price?.['recurring']) ? price['recurring'] : {};
    const amountCents = num(price?.['unit_amount']);
    const currency = str(price?.['currency']);
    const interval = str(recurring['interval']);
    return amountCents !== null && currency && price?.['active'] !== false ? { amountCents, currency, interval, intervalCount: num(recurring['interval_count']) ?? 1 } : null;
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

  async createCustomer(input: { ref: string; name: string; email: string }): Promise<{ id: string }> {
    const customer = await this.#call('POST', '/customers', { name: input.name, email: input.email, 'metadata[sponsor_id]': input.ref }, `sponsor-customer:${input.ref}:${input.email}`);
    const id = str(customer?.['id']);
    if (!id) throw new StripeError(502);
    return { id };
  }

  async updateCustomer(id: string, input: { name: string; email: string }): Promise<void> {
    if (!(await this.#call('POST', `/customers/${encodeURIComponent(id)}`, { name: input.name, email: input.email }))) throw new StripeError(404);
  }

  async createInvoice(input: SponsorInvoiceInput): Promise<StripeInvoice> {
    const key = `sponsor-invoice:${input.ref}`;
    let id = input.stripeInvoiceId ?? null;
    if (!id) {
      const draft = parseInvoice(await this.#call('POST', '/invoices', sponsorInvoiceForm(input), `${key}:create`));
      if (!draft) throw new StripeError(502);
      id = draft.id;
      await input.onCreated?.(id);
    }
    const at = `/invoices/${encodeURIComponent(id)}`;
    // Stripe's own state decides each step, so a retry repeats none: the line is added only to a
    // draft that has none, a draft is finalized, and only an open invoice is sent.
    let invoice = parseInvoice(await this.#call('GET', at));
    if (!invoice) throw new StripeError(502);
    if (invoice.status === 'draft' && invoice.totalCents < input.amountCents) {
      const item = await this.#call('POST', '/invoiceitems', {
        customer: input.customerId, invoice: id, amount: String(input.amountCents), currency: input.currency, description: input.description,
      }, `${key}:item`);
      if (!item) throw new StripeError(502);
    }
    if (invoice.status === 'draft') {
      invoice = parseInvoice(await this.#call('POST', `${at}/finalize`, { auto_advance: 'false' }, `${key}:finalize`));
      if (!invoice) throw new StripeError(502);
    }
    if (invoice.status !== 'open') return invoice;
    const sent = parseInvoice(await this.#call('POST', `${at}/send`, {}, `${key}:send`));
    if (!sent) throw new StripeError(502);
    return sent;
  }

  async getInvoice(id: string): Promise<StripeInvoice | null> {
    return parseInvoice(await this.#call('GET', `/invoices/${encodeURIComponent(id)}`));
  }

  async cancelInvoice(id: string): Promise<StripeInvoice | null> {
    const at = `/invoices/${encodeURIComponent(id)}`;
    const now = parseInvoice(await this.#call('GET', at));
    if (!now) return null;
    if (now.status === 'draft') {
      await this.#call('DELETE', at);
      return { ...now, status: 'void' };
    }
    if (now.status === 'open' || now.status === 'uncollectible') return parseInvoice(await this.#call('POST', `${at}/void`, {}));
    return now;
  }
}
