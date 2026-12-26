// apps/api — Afterclass+ (docs/PAYMENTS.md). A player confirms they are 18 or older and is sent to
// Stripe's hosted Checkout; Stripe's webhook tells us what happened, and `plus_subscriptions` keeps a
// copy. Cancelling is Stripe's Customer Portal, one button on the same page as subscribing. Nothing
// here sees a card. Without Stripe configured every money route answers 503 and the page says so.
import type { FastifyPluginAsync } from 'fastify';
import { platformOrigin } from '@quad/config';
import { platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { StripeError, subscriptionIdOf, verifySignature, type StripeClient, type StripePrice, type StripeSubscription } from './stripe.js';
import { body, fail, noStore, requireAccount, requireStaff } from './http.js';
import type { PlusReminder } from '@quad/db';
import { handleStoreEvent, isStoreEvent, runStoreSweep } from './store.js';
import { handleSponsorInvoiceEvent, isSponsorInvoiceEvent } from './sponsors.js';
import { handlePlanEvent } from './sponsor-plans.js';
import type { MailMessage } from '../auth/mail.js';
import { renderEmail } from '../auth/email-layout.js';
import { moneyOpen } from './money-gates.js';

const NOT_OPEN = 'Afterclass+ is not open yet. Nothing was charged.';
const PRICE_TTL_MS = 10 * 60_000;
/** Stripe event payloads (an invoice with its lines) can pass the app's 16 KiB default body limit. */
const WEBHOOK_BODY_LIMIT = 1024 * 1024;

/** The entitlement every API decision reads: a paid-up subscription in its current period. */
export function isPlus(platform: Platform, userId: string): Promise<boolean> {
  return platform.repo.plus.isPlus(userId, platform.now());
}

// The price shown is the one Stripe will charge, read from Stripe; kept ten minutes, per platform.
type Recurring = StripePrice & { readonly interval: string };
const priceCache = new WeakMap<Platform, { price: Recurring; at: number }>();

/**
 * The Afterclass+ price as Stripe reads it, or null when it cannot be read or is not a recurring price.
 * `/plus` shows itself open only with this price, so anything that says Afterclass+ is open (the
 * homepage offer, ADR-0023) asks this too.
 */
export async function plusPrice(platform: Platform): Promise<Recurring | null> {
  const { payments } = platform;
  if (!payments) return null;
  const now = platform.now().getTime();
  const cached = priceCache.get(platform);
  if (cached && now - cached.at < PRICE_TTL_MS) return cached.price;
  try {
    const read = await payments.stripe.getPrice(payments.priceId);
    // A subscription needs a recurring price; a one-time price here would be a setup mistake.
    const fresh = read?.interval ? { ...read, interval: read.interval } : null;
    if (fresh) priceCache.set(platform, { price: fresh, at: now });
    else priceCache.delete(platform);
    return fresh;
  } catch (err) {
    platform.warn('plus: could not read the price from Stripe', err);
    return null;
  }
}

export function makePlusRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards, payments } = platform;
  const read = { preHandler: platform.limit('plus', 60, 60) };
  const go = { preHandler: platform.limit('plus-go', 10, 600) };

  return async (app) => {
    app.get('/api/v1/plus', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      // A closed money gate (ADR-0020) hides the price and the Subscribe button; members keep everything.
      const [latest, billing, plus, attested, item, shown] = await Promise.all([
        repo.plus.latest(account.userId),
        repo.plus.billing(account.userId),
        repo.plus.isPlus(account.userId, now),
        repo.plus.attestedAt(account.userId),
        repo.economy.getItem(rewards.plus.itemId),
        moneyOpen(platform, 'plus').then((open) => (open ? plusPrice(platform) : null)),
      ]);
      const response: contracts.PlusResponse = {
        open: !!shown,
        price: shown,
        perks: { tickets: rewards.plus.tickets, ...(item && item.status !== 'removed' ? { item: { name: item.name } } : {}) },
        me: {
          plus,
          status: latest?.status ?? null,
          ...(latest ? { periodEnd: latest.currentPeriodEnd.toISOString() } : {}),
          cancelAtPeriodEnd: latest?.cancelAtPeriodEnd ?? false,
          billing: !!billing,
          // Their own renewal price, which a new price for new subscribers does not change.
          ...(latest?.amountCents != null && latest.currency ? { price: { amountCents: latest.amountCents, currency: latest.currency } } : {}),
          // The grace after a failed renewal (docs/PAYMENTS.md §6a): the date it ends is theirs to see.
          ...(latest?.status === 'past_due' && latest.pastDueSince
            ? { paymentFailed: { since: latest.pastDueSince.toISOString(), graceEnds: contracts.plusGraceEnds(latest.pastDueSince).toISOString() } }
            : {}),
          canManage: !!latest && !!payments,
          ...(attested ? { adultAttestedAt: attested.toISOString() } : {}),
        },
        adFree: !contracts.seesAds(plus),
      };
      noStore(reply);
      return reply.send(response);
    });

    app.post('/api/v1/plus/checkout', go, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!payments || !(await moneyOpen(platform, 'plus'))) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
      // The 18+ attestation (ADR-0013 §2 item 10): a required box, answered on every checkout.
      const adult = body(request)['adult'];
      if (adult === false) return fail(reply, request, 403, 'FORBIDDEN', 'Afterclass+ is for players 18 or older. Everything free on Afterclass stays free.');
      if (adult !== true) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Confirm you are 18 or older: { adult: true }.');
      // A load-test account never pays or is paid (docs/TESTING.md "Synthetic accounts").
      if (await repo.accounts.isSynthetic(account.userId)) return fail(reply, request, 403, 'FORBIDDEN', 'This account cannot subscribe.');
      const now = platform.now();
      if (await repo.plus.isPlus(account.userId, now)) return fail(reply, request, 409, 'CONFLICT', 'You already have Afterclass+. Manage it from this page.');
      const latest = await repo.plus.latest(account.userId);
      // A renewal Stripe is retrying (or a paused one) can still charge: a second one would bill twice.
      if (await repo.plus.billing(account.userId)) return fail(reply, request, 409, 'CONFLICT', 'Your subscription is still open with Stripe. Fix or cancel it with Manage subscription.');
      if (!(await plusPrice(platform))) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
      await repo.plus.attestAdult(account.userId, now);
      const origin = platformOrigin(request.headers.host);
      try {
        const session = await payments.stripe.createCheckout({
          userId: account.userId,
          customerId: latest?.customerId ?? null,
          priceId: payments.priceId,
          successUrl: `${origin}/plus?checkout=done`,
          cancelUrl: `${origin}/plus`,
        });
        // Remembered so that deleting the account can close it before it is paid (PRIVACY.md §6).
        // One that could not be recorded is closed before anyone is given its address.
        const kept = await repo.plus.rememberCheckout(account.userId, session.id, now).catch((err: unknown) => {
          platform.warn('plus: a checkout could not be recorded', err);
          return false;
        });
        if (!kept) {
          await endCheckouts(platform, [session.id]);
          return fail(reply, request, 409, 'CONFLICT', 'That checkout was closed. Nothing was charged.');
        }
        noStore(reply);
        return reply.send({ url: session.url } satisfies contracts.PlusRedirect);
      } catch (err) {
        platform.warn('plus: checkout session failed', err);
        return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing was charged. Try again.');
      }
    });

    app.post('/api/v1/plus/portal', go, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!payments) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
      const latest = await repo.plus.latest(account.userId);
      if (!latest) return fail(reply, request, 404, 'NOT_FOUND', 'You have no subscription to manage.');
      try {
        const session = await payments.stripe.createPortal({ customerId: latest.customerId, returnUrl: `${platformOrigin(request.headers.host)}/plus` });
        noStore(reply);
        return reply.send({ url: session.url } satisfies contracts.PlusRedirect);
      } catch (err) {
        platform.warn('plus: portal session failed', err);
        return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Try again, or cancel from the receipt Stripe emailed you.');
      }
    });

    app.get('/api/v1/staff/plus', { preHandler: platform.limit('staff-desk', 120, 60) }, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      noStore(reply);
      const [counts, catalogue] = await Promise.all([repo.plus.counts(account.tenantId, platform.now()), repo.catalogue.counts(account.tenantId)]);
      return reply.send({ ...counts, catalogue } satisfies contracts.StaffPlusResponse);
    });
  };
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Events that can change a subscription. Anything else is acknowledged and ignored. */
const HANDLED = (type: string): boolean =>
  type.startsWith('checkout.session.') || type.startsWith('customer.subscription.') || type.startsWith('invoice.') || type === 'charge.refunded' || type === 'charge.dispute.created';

/**
 * Stripe's webhook, in a plugin of its own: the signature is over the exact bytes received, so this
 * route (and only this route) takes its body as text and parses it after checking. Each event is a
 * prompt, not the truth: the subscription is read fresh from Stripe and stored as Stripe has it now,
 * so events that arrive late or out of order cannot roll it back.
 */
export function makePlusWebhookRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards, payments } = platform;
  return async (app) => {
    app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: WEBHOOK_BODY_LIMIT }, (_request, raw, done) => done(null, raw));

    app.post('/api/v1/plus/webhook', { bodyLimit: WEBHOOK_BODY_LIMIT, preHandler: platform.limit('plus-webhook', 600, 60, 'ip') }, async (request, reply) => {
      if (!payments) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
      const rawBody = typeof request.body === 'string' ? request.body : '';
      const header = request.headers['stripe-signature'];
      const now = platform.now();
      if (!verifySignature({ header: typeof header === 'string' ? header : undefined, rawBody, secret: payments.webhookSecret, now })) {
        return fail(reply, request, 400, 'UNAUTHENTICATED', 'Signature check failed.');
      }
      let event: unknown;
      try {
        event = JSON.parse(rawBody);
      } catch {
        event = null;
      }
      const id = isRecord(event) && typeof event['id'] === 'string' ? event['id'] : null;
      const type = isRecord(event) && typeof event['type'] === 'string' ? event['type'] : null;
      const object = isRecord(event) && isRecord(event['data']) && isRecord(event['data']['object']) ? event['data']['object'] : null;
      if (!id || !type || !object) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Not an event.');
      if (!HANDLED(type)) return reply.send({ received: true });
      // A shop's invoice (docs/SPONSORS.md §12): paid here is the only thing that lets its placements serve.
      if (isSponsorInvoiceEvent(type, object)) {
        try {
          await handleSponsorInvoiceEvent(platform, { id, type, object }, now);
        } catch (err) {
          if (err instanceof StripeError) return fail(reply, request, 503, 'INTERNAL', 'Stripe did not answer; retry.');
          throw err;
        }
        return reply.send({ received: true });
      }
      // The store's one-time purchases, refunds and disputes (docs/PAYMENTS.md §11): same lock-and-record rules.
      if (isStoreEvent(type, object)) {
        try {
          await handleStoreEvent(platform, { id, type, object }, now);
        } catch (err) {
          if (err instanceof StripeError) return fail(reply, request, 503, 'INTERNAL', 'Stripe did not answer; retry.');
          throw err;
        }
        return reply.send({ received: true });
      }
      // A shop's plan (docs/SPONSORS.md §14): its subscription is not a player's, and is stored apart.
      try {
        if (await handlePlanEvent(platform, { id, type, object }, now)) return reply.send({ received: true });
      } catch (err) {
        if (err instanceof StripeError) return fail(reply, request, 503, 'INTERNAL', 'Stripe did not answer; retry.');
        throw err;
      }
      const subId = subscriptionIdOf({ type, object });
      if (!subId) {
        await repo.plus.recordEvent(id, type, now);
        return reply.send({ received: true });
      }
      const fromSession = type === 'checkout.session.completed' && typeof object['client_reference_id'] === 'string' ? object['client_reference_id'] : null;
      try {
        // Stripe delivers at least once: the event id is recorded with the change it made, in one
        // transaction, so a replay is skipped and a crash part-way leaves it to be handled again.
        const outcome = await repo.plus.refresh(subId, () => readSubscription(payments.stripe, subId, fromSession), rewards.plus, now, { id, type });
        if (outcome === 'unknown_user') platform.warn(`plus: ${type} names no account here`, null);
        if (outcome === 'not_found') platform.warn(`plus: ${type} could not be matched to a subscription and a player`, null);
      } catch (err) {
        // A Stripe outage: answer 5xx so Stripe retries the event later. Nothing was recorded.
        if (err instanceof StripeError) return fail(reply, request, 503, 'INTERNAL', 'Stripe did not answer; retry.');
        throw err;
      }
      return reply.send({ received: true });
    });
  };
}

/** Stripe's current view of a subscription, with the player it belongs to; null when either is unknown. */
async function readSubscription(stripe: StripeClient, id: string, fromSession: string | null, read: (id: string) => Promise<StripeSubscription | null> = (s) => stripe.getSubscription(s)) {
  const sub = await read(id);
  const userId = sub?.userId ?? fromSession;
  return sub && userId ? { ...sub, userId } : null;
}

/**
 * The timed pass for bans (TERMS.md §6): a banned player's subscription is cancelled with Stripe so
 * nothing renews, and the row is stored as Stripe then has it. One that fails (Stripe down) is left
 * as it was and tried again on the next pass, so a ban always ends the billing. The same pass then
 * settles store purchases whose checkout hold has ended.
 */
/**
 * End a subscription with Stripe now and store what Stripe then has (account deletion, PRIVACY.md §6).
 * Throws when Stripe cannot be reached or still has it billing, so the caller deletes nothing while billing could go on.
 */
export async function cancelPlusNow(platform: Platform, subscriptionId: string): Promise<void> {
  const { repo, rewards, payments } = platform;
  if (!payments) throw new Error('payments are not configured');
  let after: StripeSubscription | null = null;
  await repo.plus.refresh(subscriptionId, () => readSubscription(payments.stripe, subscriptionId, null, async (s) => (after = await cancelled(payments.stripe, s))), rewards.plus, platform.now());
  // A refused cancel (a 4xx such as a rate limit) falls back to reading the subscription, which can
  // still be billing. Only an ended one, or one Stripe does not know, lets the deletion go on.
  const left = after as StripeSubscription | null;
  if (left && !ENDED.has(left.status)) throw new Error(`the subscription is still ${left.status} after the cancel`);
}

/**
 * Close every checkout a player left open, so none can be paid once the account is gone (account
 * deletion). One already paid for Afterclass+ has made a subscription, whether or not its event has
 * reached us: that subscription is ended here. Throws when Stripe cannot be reached or a session is
 * still open afterwards, so the caller deletes nothing.
 */
export async function endCheckouts(platform: Platform, sessionIds: readonly string[]): Promise<void> {
  const { payments } = platform;
  if (!payments) return;
  for (const id of sessionIds) {
    const session = await payments.stripe.expireCheckout(id);
    if (!session || session.status === 'expired') continue;
    if (session.status !== 'complete') throw new Error(`checkout ${session.status} after the expire`);
    if (session.subscriptionId) await cancelPlusNow(platform, session.subscriptionId);
  }
}

/** Stripe statuses that can never bill again. */
const ENDED = new Set(['canceled', 'incomplete_expired']);

export async function runPlusSweep(platform: Platform): Promise<void> {
  const { repo, rewards, payments } = platform;
  if (!payments) return;
  for (const id of await repo.plus.bannedBilling()) {
    try {
      const now = platform.now();
      await repo.plus.refresh(id, () => readSubscription(payments.stripe, id, null, (s) => cancelled(payments.stripe, s)), rewards.plus, now);
    } catch (err) {
      platform.warn(`plus: could not cancel a banned or deleted player's subscription; will retry`, err);
    }
  }
  await runPlusReminders(platform);
  // Store purchases whose checkout hold ended (docs/PAYMENTS.md §11).
  await runStoreSweep(platform);
}

const DAY_MS = 24 * 3600_000;

/**
 * One failed-payment email (docs/PAYMENTS.md §6a). A billing notice about the reader's own
 * subscription, so it carries no unsubscribe: it stops when the card is fixed or the subscription is
 * cancelled, and both are one tap from its button. Every number in it is counted from the failure.
 */
export function reminderEmail(siteUrl: string, reminder: Pick<PlusReminder, 'email' | 'failedAt' | 'step'>, now: Date): MailMessage {
  const daysLeft = Math.max(1, Math.ceil((contracts.plusGraceEnds(reminder.failedAt).getTime() - now.getTime()) / DAY_MS));
  const left = daysLeft === 1 ? '1 more day' : `${daysLeft} more days`;
  const last = reminder.step >= contracts.PLUS_REMINDER_MS.length - 1;
  const subject = last ? 'Your Afterclass+ stops soon: your card still needs updating' : reminder.step === 0 ? 'Your Afterclass+ payment did not go through' : 'Your Afterclass+ payment still has not gone through';
  const lead = [
    reminder.step === 0
      ? 'Your card was declined when Afterclass+ renewed. This usually means the card expired or the bank replaced it.'
      : 'We still could not charge your card for Afterclass+.',
    `You keep Afterclass+ for ${left} while Stripe tries the card again. After that it stops until a payment goes through.`,
    'Update your card on the Afterclass+ page. It takes a minute, and you can cancel from the same place.',
  ];
  return {
    to: reminder.email,
    subject,
    ...renderEmail({
      siteUrl,
      subject,
      preheader: `You keep Afterclass+ for ${left}. Update your card to stay subscribed.`,
      heading: last ? 'Last reminder about your card' : 'Your payment did not go through',
      lead,
      button: { label: 'Update your card', href: new URL('/plus', siteUrl).toString() },
      after: ['Nothing extra is charged for a retry. If you meant to stop, cancel on the same page and no more emails come.'],
      reason: 'You got this because you subscribe to Afterclass+ and its renewal payment failed.',
    }),
  };
}

/**
 * The failed-payment emails: one when a renewal fails, one on day 3, one the day before the grace
 * ends. Each is claimed in the database before it is sent, so two servers or a repeated pass send it
 * once, and a send that fails is logged and not retried (the next step still goes out on its day).
 */
export async function runPlusReminders(platform: Platform): Promise<void> {
  const { repo } = platform;
  const now = platform.now();
  for (const reminder of await repo.plus.remindersDue(now)) {
    if (!(await repo.plus.claimReminder(reminder))) continue;
    try {
      await platform.mail.send(reminderEmail(platform.siteUrl, reminder, now));
    } catch (err) {
      platform.warn('plus: a failed-payment email could not be sent', new Error(err instanceof Error ? err.message.replace(/\S+@\S+/g, '[address]') : 'mail error'));
    }
  }
}

/**
 * Cancel with Stripe and answer its view after. Stripe refuses to cancel one it already ended (a 4xx):
 * then its current view is read instead, so the row catches up and the pass stops asking.
 * ponytail: a subscription Stripe no longer knows at all stays on the list and is retried each pass;
 * mark such rows ended if that ever shows up in the logs.
 */
async function cancelled(stripe: StripeClient, id: string): Promise<StripeSubscription | null> {
  try {
    return await stripe.cancelSubscription(id);
  } catch (err) {
    if (err instanceof StripeError && err.status >= 400 && err.status < 500) return stripe.getSubscription(id);
    throw err;
  }
}
