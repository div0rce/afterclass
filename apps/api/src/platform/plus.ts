// apps/api — Afterclass+ (docs/PAYMENTS.md). A player confirms they are 18 or older and is sent to
// Stripe's hosted Checkout; Stripe's webhook tells us what happened, and `plus_subscriptions` keeps a
// copy. Cancelling is Stripe's Customer Portal, one button on the same page as subscribing. Nothing
// here sees a card. Without Stripe configured every money route answers 503 and the page says so.
import type { FastifyPluginAsync } from 'fastify';
import { platformOrigin } from '@quad/config';
import { platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { StripeError, subscriptionIdOf, verifySignature, type StripePrice } from './stripe.js';
import { body, fail, noStore, requireAccount, requireStaff } from './http.js';

const NOT_OPEN = 'Afterclass+ is not open yet. Nothing was charged.';
const PRICE_TTL_MS = 10 * 60_000;
/** Stripe statuses of a subscription whose renewal failed but which Stripe has not ended. */
const FAILING = ['past_due', 'unpaid'];
/** Stripe event payloads (an invoice with its lines) can pass the app's 16 KiB default body limit. */
const WEBHOOK_BODY_LIMIT = 1024 * 1024;

/** The entitlement every API decision reads: a paid-up subscription in its current period. */
export function isPlus(platform: Platform, userId: string): Promise<boolean> {
  return platform.repo.plus.isPlus(userId, platform.now());
}

export function makePlusRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards, payments } = platform;
  const read = { preHandler: platform.limit('plus', 60, 60) };
  const go = { preHandler: platform.limit('plus-go', 10, 600) };

  // The price shown is the one Stripe will charge, read from Stripe; kept ten minutes.
  let cached: { price: StripePrice; at: number } | null = null;
  async function price(): Promise<StripePrice | null> {
    if (!payments) return null;
    const now = platform.now().getTime();
    if (cached && now - cached.at < PRICE_TTL_MS) return cached.price;
    try {
      const fresh = await payments.stripe.getPrice(payments.priceId);
      cached = fresh ? { price: fresh, at: now } : null;
      return fresh;
    } catch (err) {
      platform.warn('plus: could not read the price from Stripe', err);
      return null;
    }
  }

  return async (app) => {
    app.get('/api/v1/plus', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const [latest, plus, attested, item, shown] = await Promise.all([
        repo.plus.latest(account.userId),
        repo.plus.isPlus(account.userId, now),
        repo.plus.attestedAt(account.userId),
        repo.economy.getItem(rewards.plus.itemId),
        price(),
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
      if (!payments) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
      // The 18+ attestation (ADR-0013 §2 item 10): a required box, answered on every checkout.
      const adult = body(request)['adult'];
      if (adult === false) return fail(reply, request, 403, 'FORBIDDEN', 'Afterclass+ is for players 18 or older. Everything free on Afterclass stays free.');
      if (adult !== true) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Confirm you are 18 or older: { adult: true }.');
      // A load-test account never pays or is paid (docs/TESTING.md "Synthetic accounts").
      if (await repo.accounts.isSynthetic(account.userId)) return fail(reply, request, 403, 'FORBIDDEN', 'This account cannot subscribe.');
      const now = platform.now();
      if (await repo.plus.isPlus(account.userId, now)) return fail(reply, request, 409, 'CONFLICT', 'You already have Afterclass+. Manage it from this page.');
      const latest = await repo.plus.latest(account.userId);
      // A failed renewal is still a live subscription Stripe keeps retrying: a second one would charge twice.
      if (latest && FAILING.includes(latest.status)) return fail(reply, request, 409, 'CONFLICT', 'Your renewal did not go through. Fix or cancel it with Manage subscription.');
      if (!(await price())) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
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
      return reply.send((await repo.plus.counts(account.tenantId, platform.now())) satisfies contracts.StaffPlusResponse);
    });
  };
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Events that can change a subscription. Anything else is acknowledged and ignored. */
const HANDLED = (type: string): boolean => type === 'checkout.session.completed' || type.startsWith('customer.subscription.') || type.startsWith('invoice.');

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
      // Stripe delivers at least once: an event id already handled is acknowledged and skipped.
      if (!(await repo.plus.claimEvent(id, type, now))) return reply.send({ received: true });
      try {
        const subId = subscriptionIdOf({ type, object });
        const sub = subId ? await payments.stripe.getSubscription(subId) : null;
        const fromSession = type === 'checkout.session.completed' && typeof object['client_reference_id'] === 'string' ? object['client_reference_id'] : null;
        const userId = sub?.userId ?? fromSession;
        if (sub && userId) {
          const stored = await repo.plus.sync({ ...sub, userId }, rewards.plus, now);
          if (stored === 'unknown_user') platform.warn(`plus: ${type} names no account here`, null);
        } else if (subId) {
          platform.warn(`plus: ${type} could not be matched to a subscription and a player`, null);
        }
      } catch (err) {
        await repo.plus.releaseEvent(id);
        // A Stripe outage: answer 5xx so Stripe retries the event later.
        if (err instanceof StripeError) return fail(reply, request, 503, 'INTERNAL', 'Stripe did not answer; retry.');
        throw err;
      }
      return reply.send({ received: true });
    });
  };
}
