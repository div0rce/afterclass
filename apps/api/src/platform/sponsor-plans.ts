// apps/api — a shop's plan (docs/SPONSORS.md §14). A shop pays by the month or the year to keep its
// discount code in the game. Stripe holds the subscription and the card; the code is on while Stripe
// says the plan's period is paid.
//
//   GET  /api/v1/partners/plans                  what a plan costs now, read from Stripe (public, cached).
//   POST /api/v1/staff/sponsor-plans             admins open a plan for a shop: a payment link and the
//                                                shop's own manage address, each shown once.
//   POST /api/v1/staff/sponsor-plans/:id/link    a new manage address (the old one stops working).
//   POST /api/v1/staff/sponsor-plans/:id/pause   { months, reason } an admin stops charging a monthly plan for
//                                                1 to 4 months, for a shop that asked. Not offered on the shop's page.
//   POST /api/v1/staff/sponsor-plans/:id/resume  { reason } an admin starts it again.
//   POST /api/v1/staff/sponsor-plans/:id/end     the operator ends a plan now, at Stripe.
//   GET  /api/v1/partners/plan/:token            the shop's own view of its plan.
//   POST /api/v1/partners/plan/:token/pay        a fresh Stripe payment page, while nothing is paid.
//   POST /api/v1/partners/plan/:token/portal     Stripe's page for the card and receipts.
//   POST /api/v1/partners/plan/:token/resume     start charging again, when staff paused it.
//   POST /api/v1/partners/plan/:token/cancel     end when the paid period ends (now, if the renewal failed).
//   POST /api/v1/partners/plan/:token/keep       take a cancellation back before it ends.
//
// A shop has no account here. Its manage address holds 32 random bytes; only their SHA-256 is stored,
// so the address cannot be read back out of the database. No route here can mark a plan paid: a plan
// is stored only as Stripe has it, after a signed event (the webhook in plus.ts hands it to
// `handlePlanEvent`) or one of our own calls to Stripe.
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts } from '@quad/core';
import { platformOrigin } from '@quad/config';
import type { PlanAtStripe, PlanRow } from '@quad/db';
import type { Payments, Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, requireStaff } from './http.js';
import { makeRegisterRoutes, shopMonths } from './registers.js';
import { planEventOf, StripeError, type StripeSubscription } from './stripe.js';

const PRICE_TTL_MS = 10 * 60_000;
const LIST_MAX = 200;

export const planTokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');
const newToken = (): string => randomBytes(32).toString('base64url');

const planAt = (s: StripeSubscription): PlanAtStripe => ({
  id: s.id, status: s.status, ref: s.planId ?? null, periodEnd: s.currentPeriodEnd, cancelAtPeriodEnd: s.cancelAtPeriodEnd,
  amountCents: s.amountCents, currency: s.currency, interval: s.interval ?? null, latestInvoicePaid: s.latestInvoicePaid, pausedUntil: s.pausedUntil ?? null,
});

export const planView = (p: PlanRow, createdBy: string, now: Date): contracts.StaffPlan => ({
  id: p.id, sponsor: { id: p.sponsor.id, name: p.sponsor.name }, interval: p.interval, status: p.status, live: contracts.planLive(p, now),
  amountCents: p.amountCents, currency: p.currency, periodEnd: p.periodEnd?.toISOString() ?? null, liveUntil: p.liveUntil?.toISOString() ?? null,
  cancelAtPeriodEnd: p.cancelAtPeriodEnd, pausedUntil: p.pausedUntil?.toISOString() ?? null, createdBy,
});

/** A month that has settled is told one way everywhere on the page: less what was not a customer (docs/SPONSORS.md §16). */
export const settledMonths = (months: readonly contracts.ShopMonth[], proof: contracts.ShopProof | null): contracts.ShopMonth[] =>
  months.map((m) => (proof?.month === m.month ? { ...m, activated: proof.redeemed } : m));

async function shopView(platform: Platform, p: PlanRow, now: Date): Promise<contracts.ShopPlanResponse> {
  const [proof, numbers] = await Promise.all([platform.repo.proof.latest(p.sponsor.id), shopMonths(platform, p, now)]);
  return {
    shop: p.sponsor.name, look: contracts.shopLook(p.sponsor.name, p.sponsor), interval: p.interval, status: p.status, live: contracts.planLive(p, now),
    amountCents: p.amountCents, currency: p.currency, periodEnd: p.periodEnd?.toISOString() ?? null, liveUntil: p.liveUntil?.toISOString() ?? null,
    cancelAtPeriodEnd: p.cancelAtPeriodEnd, pausedUntil: p.pausedUntil?.toISOString() ?? null,
    terms: contracts.PLAN_TERMS[p.interval], proof, ...numbers, months: settledMonths(numbers.months, proof),
  };
}

let priced: { at: number; of: Payments; prices: contracts.PlanPricesResponse } | null = null;

/**
 * What a plan costs now: each price is read from Stripe (and kept for ten minutes), so the number a
 * shop is shown is the number Stripe charges. A price that is not set, does not recur every one month
 * (or one year), or cannot be read is null, and that plan is not on sale.
 */
export async function planPrices(platform: Platform): Promise<contracts.PlanPricesResponse> {
  const payments = platform.payments;
  if (!payments?.shopPrices) return { month: null, year: null };
  const now = platform.now().getTime();
  if (priced && priced.of === payments && now - priced.at < PRICE_TTL_MS && now >= priced.at) return priced.prices;
  const read = async (interval: contracts.PlanInterval): Promise<contracts.PlanPrice | null> => {
    const id = payments.shopPrices?.[interval];
    if (!id) return null;
    try {
      const price = await payments.stripe.getPrice(id);
      return price && price.interval === interval && (price.intervalCount ?? 1) === 1 && price.amountCents > 0 ? { amountCents: price.amountCents, currency: price.currency } : null;
    } catch (err) {
      platform.warn(`sponsor plans: the ${interval} price could not be read from Stripe`, err);
      return null;
    }
  };
  const prices = { month: await read('month'), year: await read('year') };
  priced = { at: now, of: payments, prices };
  return prices;
}

/** Whether a plan can be sold from here now, and if not, the one thing missing. */
export async function planSales(platform: Platform): Promise<contracts.StaffSponsorsResponse['planSales']> {
  const prices = await planPrices(platform);
  if (!platform.payments) return { open: false, why: 'Stripe is not set up on this server.', prices };
  if (!platform.payments.sponsorTax) return { open: false, why: 'Sales tax on what shops pay has not been decided (STRIPE_SPONSOR_INVOICE_TAX).', prices };
  if (!prices.month && !prices.year) return { open: false, why: 'No plan price is set (STRIPE_PRICE_SHOP_MONTHLY, STRIPE_PRICE_SHOP_YEARLY).', prices };
  return { open: true, why: null, prices };
}

/**
 * A signed event that may be about a shop's plan. True when it was (and is now handled): the
 * subscription is read fresh from Stripe and stored as Stripe has it. False: not a shop's plan, so
 * the caller carries on. A StripeError leaves nothing recorded, so Stripe sends the event again.
 */
export async function handlePlanEvent(platform: Platform, event: { id: string; type: string; object: Record<string, unknown> }, now: Date): Promise<boolean> {
  const stripe = platform.payments?.stripe;
  const about = planEventOf(event);
  if (!stripe || !about) return false;
  if (!about.planId && !(await platform.repo.sponsors.isPlanSubscription(about.subscriptionId))) return false;
  const outcome = await platform.repo.sponsors.syncPlan(
    about.subscriptionId,
    async () => {
      const sub = await stripe.getSubscription(about.subscriptionId);
      // An invoice keeps the plan id the subscription had; the subscription read now is the truth for the rest.
      return sub ? { ...planAt(sub), ref: sub.planId ?? about.planId } : null;
    },
    { id: event.id, type: event.type },
    now,
  );
  if (outcome === 'unknown') platform.warn(`sponsor plans: ${event.type} names a plan that is not on record here`, null);
  if (outcome === 'stray') platform.warn(`sponsor plans: ${event.type} is for a second subscription to a plan that already has one. Refund and cancel it in Stripe.`, null);
  return true;
}

export function makeSponsorPlanRoutes(platform: Platform, opts: { readonly cookieSecure: boolean }): FastifyPluginAsync {
  const { repo } = platform;
  const act = { preHandler: platform.limit('staff-act', 60, 60) };
  // A shop's address is a secret in a link: per address, so guessing one is hopeless and a shop is never locked out by another.
  const shopRead = { preHandler: platform.limit('shop-plan-read', 120, 600, 'ip') };
  const shopAct = { preHandler: platform.limit('shop-plan-act', 20, 600, 'ip') };
  const prices = { preHandler: platform.limit('plan-prices', 120, 60, 'ip') };

  const manageUrl = (request: FastifyRequest, token: string): string => `${platformOrigin(request.headers.host)}/partners/plan/${token}`;

  const payUrl = async (request: FastifyRequest, plan: PlanRow, token: string): Promise<string> => {
    const payments = platform.payments;
    const priceId = payments?.shopPrices?.[plan.interval];
    if (!payments?.sponsorTax || !priceId || !plan.sponsor.stripeCustomerId) throw new StripeError(503);
    const back = manageUrl(request, token);
    return (await payments.stripe.createPlanCheckout({ customerId: plan.sponsor.stripeCustomerId, priceId, planId: plan.id, successUrl: `${back}?paid=1`, cancelUrl: back, tax: payments.sponsorTax })).url;
  };

  const planOf = async (token: string): Promise<PlanRow | null> => (contracts.isPlanToken(token) ? repo.sponsors.planByHash(planTokenHash(token)) : null);
  /** The plan a shop's address opens, or a 404 that says nothing about why. */
  const shopPlan = async (request: FastifyRequest, reply: FastifyReply): Promise<{ plan: PlanRow; token: string } | null> => {
    const token = param(request, 'token');
    const plan = await planOf(token);
    if (!plan) {
      fail(reply, request, 404, 'NOT_FOUND', 'This link is not a plan. Ask Afterclass for a new one: hello@afterclass.lol');
      return null;
    }
    return { plan, token };
  };

  const fresh = async (subscriptionId: string): Promise<PlanAtStripe | null> => {
    const sub = await platform.payments?.stripe.getSubscription(subscriptionId);
    return sub ? planAt(sub) : null;
  };

  /** One change at Stripe, then the plan stored as Stripe then has it. */
  const change = async (request: FastifyRequest, reply: FastifyReply, plan: PlanRow, call: (subscriptionId: string) => Promise<StripeSubscription | null>, done?: (after: PlanRow, now: Date) => Promise<unknown>): Promise<FastifyReply> => {
    const subscriptionId = plan.stripeSubscriptionId;
    if (!platform.payments || !subscriptionId) return fail(reply, request, 409, 'CONFLICT', 'This plan has not started.');
    const now = platform.now();
    try {
      await call(subscriptionId);
      // Read again under the plan's lock: an answer captured before a later event must not be stored after it.
      await repo.sponsors.syncPlan(subscriptionId, async () => fresh(subscriptionId), null, now);
    } catch (err) {
      if (!(err instanceof StripeError)) throw err;
      platform.warn('sponsor plans: Stripe did not take a change', err);
      return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing changed; try again.');
    }
    const after = (await repo.sponsors.getPlan(plan.id)) ?? plan;
    noStore(reply);
    return reply.send(done ? await done(after, now) : await shopView(platform, after, now));
  };

  return async (app) => {
    app.get('/api/v1/partners/plans', prices, async (_request, reply) => {
      void reply.header('cache-control', 'public, max-age=600');
      return reply.send(await planPrices(platform));
    });

    // ---- The staff desk: admins only. ----

    app.post('/api/v1/staff/sponsor-plans', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const sales = await planSales(platform);
      const payments = platform.payments;
      if (!sales.open || !payments) return fail(reply, request, 503, 'INTERNAL', sales.why ?? 'Plans are not on sale.');
      const input = body(request);
      const sponsor = typeof input['sponsorId'] === 'string' ? await repo.sponsors.getSponsor(input['sponsorId']) : null;
      if (!sponsor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a shop.');
      const interval = input['interval'];
      if (!contracts.isPlanInterval(interval) || !sales.prices[interval]) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick monthly or yearly, one that has a price.');
      const refused = contracts.sponsorRefusal(sponsor.category, sponsor.name);
      if (refused) return fail(reply, request, 422, 'VALIDATION_ERROR', refused);
      // The shop's billing address goes to Stripe and is not stored here. Once set, only the operator changes it.
      const email = input['email'] === undefined || input['email'] === '' ? null : contracts.readBillingEmail(input['email']);
      if (input['email'] !== undefined && input['email'] !== '' && !email) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That is not an email address.');
      let customerId = await repo.sponsors.customerOf(sponsor.id);
      let made = false;
      if (!customerId && !email) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Give the email the shop wants its receipts sent to.');
      if (customerId && email && account.role !== 'operator') return fail(reply, request, 403, 'FORBIDDEN', 'This shop already has a billing address. The operator changes it.');
      // The customer first, when the shop has none: without one its own address could never make a payment page.
      if (!customerId && email) {
        try {
          customerId = (await payments.stripe.createCustomer({ ref: sponsor.id, name: sponsor.name, email })).id;
          await repo.sponsors.setCustomer(sponsor.id, customerId);
        } catch (err) {
          if (!(err instanceof StripeError)) throw err;
          platform.warn('sponsor plans: Stripe did not make the shop a customer', err);
          return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing was opened; try again.');
        }
        made = true;
      }
      const now = platform.now();
      const token = newToken();
      // Opened first: a shop whose plan is running is refused before anything reaches Stripe.
      const plan = await repo.sponsors.openPlan({ sponsorId: sponsor.id, tenantId: account.tenantId, anyCampus: account.role === 'operator', interval, manageHash: planTokenHash(token), byUserId: account.userId, now });
      if (!plan) return fail(reply, request, 409, 'CONFLICT', 'This shop already has a plan, running or opened at another campus. A running plan is managed from the shop\'s own link.');
      const handle = (await repo.accounts.cards([account.userId])).get(account.userId)?.handle ?? 'staff';
      try {
        if (customerId && email && !made) {
          await payments.stripe.updateCustomer(customerId, { name: sponsor.name, email });
        }
        const fresh = (await repo.sponsors.getPlan(plan.id)) ?? plan;
        return reply.status(201).send({ plan: planView(fresh, handle, now), payUrl: await payUrl(request, fresh, token), manageUrl: manageUrl(request, token) } satisfies contracts.PlanLinkResponse);
      } catch (err) {
        if (!(err instanceof StripeError)) throw err;
        // The plan is on record as waiting. The manage address still works, and makes a payment page when Stripe is back.
        platform.warn('sponsor plans: Stripe did not make a payment page', err);
        return reply.status(202).send({ plan: planView(plan, handle, now), payUrl: null, manageUrl: manageUrl(request, token) } satisfies contracts.PlanLinkResponse);
      }
    });

    app.post('/api/v1/staff/sponsor-plans/:id/link', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const now = platform.now();
      const token = newToken();
      const plan = await repo.sponsors.relinkPlan({ id: param(request, 'id'), manageHash: planTokenHash(token), byUserId: account.userId, actorTenantId: account.tenantId, anyCampus: account.role === 'operator', now });
      if (!plan) return fail(reply, request, 404, 'NOT_FOUND', 'No plan by that id.');
      const handle = (await repo.accounts.cards([plan.createdByUserId])).get(plan.createdByUserId)?.handle ?? 'former staff';
      noStore(reply);
      return reply.send({ plan: planView(plan, handle, now), payUrl: null, manageUrl: manageUrl(request, token) } satisfies contracts.PlanLinkResponse);
    });

    // A pause is not on the shop's page. A shop that asks for one writes to us, and an admin at its campus sets it here.
    const staffPlan = async (request: FastifyRequest, reply: FastifyReply): Promise<{ plan: PlanRow; account: { userId: string; tenantId: string }; reason: string } | null> => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return null;
      const reason = cleanText(body(request)['reason'], 300);
      if (!reason) { fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.'); return null; }
      const plan = await repo.sponsors.getPlan(param(request, 'id'));
      if (!plan || (account.role !== 'operator' && plan.tenantId !== account.tenantId)) { fail(reply, request, 404, 'NOT_FOUND', 'No plan by that id.'); return null; }
      return { plan, account, reason };
    };
    const staffDone = (account: { userId: string; tenantId: string }, action: 'pause' | 'resume', reason: string) => async (after: PlanRow, now: Date): Promise<contracts.StaffPlan> => {
      await repo.sponsors.notePlan({ id: after.id, action, byUserId: account.userId, actorTenantId: account.tenantId, label: after.sponsor.name, reason, until: after.pausedUntil });
      return planView(after, (await repo.accounts.cards([after.createdByUserId])).get(after.createdByUserId)?.handle ?? 'former staff', now);
    };

    app.post('/api/v1/staff/sponsor-plans/:id/pause', act, async (request, reply) => {
      const found = await staffPlan(request, reply);
      if (!found) return reply;
      const { plan, account, reason } = found;
      if (plan.interval !== 'month') return fail(reply, request, 409, 'CONFLICT', 'A yearly plan does not pause: its price already leaves the quiet months out.');
      if (plan.status !== 'active' || plan.cancelAtPeriodEnd) return fail(reply, request, 409, 'CONFLICT', 'Only a running plan can be paused.');
      const until = contracts.pauseEnds(platform.now(), body(request)['months']);
      if (!until) return fail(reply, request, 422, 'VALIDATION_ERROR', `Pause for 1 to ${contracts.PLAN_PAUSE_MONTHS_MAX} months: { months }.`);
      return change(request, reply, plan, (id) => (platform.payments as Payments).stripe.pauseSubscription(id, until), staffDone(account, 'pause', reason));
    });

    app.post('/api/v1/staff/sponsor-plans/:id/resume', act, async (request, reply) => {
      const found = await staffPlan(request, reply);
      if (!found) return reply;
      if (!found.plan.pausedUntil) return fail(reply, request, 409, 'CONFLICT', 'This plan is not paused.');
      return change(request, reply, found.plan, (id) => (platform.payments as Payments).stripe.resumeSubscription(id), staffDone(found.account, 'resume', found.reason));
    });

    app.post('/api/v1/staff/sponsor-plans/:id/end', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      if (account.role !== 'operator') return fail(reply, request, 403, 'FORBIDDEN', 'Only the operator ends a shop\'s plan. The shop can cancel from its own link.');
      const reason = cleanText(body(request)['reason'], 300);
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      const plan = await repo.sponsors.getPlan(param(request, 'id'));
      const stripe = platform.payments?.stripe;
      if (!plan) return fail(reply, request, 404, 'NOT_FOUND', 'No plan by that id.');
      const subscriptionId = plan.stripeSubscriptionId;
      if (!subscriptionId || plan.status === 'ended') return fail(reply, request, 409, 'CONFLICT', 'There is nothing running to end.');
      if (!stripe) return fail(reply, request, 503, 'INTERNAL', 'Stripe is not set up on this server.');
      const now = platform.now();
      try {
        await stripe.cancelSubscription(subscriptionId);
        // Ended now, on our word: the code goes off at once, whatever the period had left. A refund is made in Stripe.
        await repo.sponsors.syncPlan(subscriptionId, async () => { const at = await fresh(subscriptionId); return at ? { ...at, cancelAtPeriodEnd: false } : null; }, null, now, { userId: account.userId, tenantId: account.tenantId, reason });
      } catch (err) {
        if (err instanceof StripeError) return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing changed; try again.');
        throw err;
      }
      return reply.send({ state: 'ended' });
    });

    // ---- The shop's own page. No account: the address is the key. ----

    await app.register(makeRegisterRoutes(platform, { cookieSecure: opts.cookieSecure, shopPlan, planOf, view: (plan, now) => shopView(platform, plan, now) }));

    app.get('/api/v1/partners/plan/:token', shopRead, async (request, reply) => {
      const found = await shopPlan(request, reply);
      if (!found) return reply;
      noStore(reply);
      return reply.send(await shopView(platform, found.plan, platform.now()));
    });

    app.post('/api/v1/partners/plan/:token/pay', shopAct, async (request, reply) => {
      const found = await shopPlan(request, reply);
      if (!found) return reply;
      if (found.plan.status !== 'pending') return fail(reply, request, 409, 'CONFLICT', 'This plan is already paid for.');
      if (!(await planSales(platform)).open) return fail(reply, request, 503, 'INTERNAL', 'Plans are not on sale right now. Nothing was charged.');
      try {
        noStore(reply);
        return reply.send({ url: await payUrl(request, found.plan, found.token) } satisfies contracts.PlanGoResponse);
      } catch (err) {
        if (!(err instanceof StripeError)) throw err;
        return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing was charged. Try again.');
      }
    });

    app.post('/api/v1/partners/plan/:token/portal', shopAct, async (request, reply) => {
      const found = await shopPlan(request, reply);
      if (!found) return reply;
      const customerId = found.plan.sponsor.stripeCustomerId;
      if (!platform.payments || !customerId) return fail(reply, request, 409, 'CONFLICT', 'There is no card on this plan yet.');
      try {
        const session = await platform.payments.stripe.createPortal({ customerId, returnUrl: manageUrl(request, found.token) });
        noStore(reply);
        return reply.send({ url: session.url } satisfies contracts.PlanGoResponse);
      } catch (err) {
        if (!(err instanceof StripeError)) throw err;
        return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Try again.');
      }
    });

    app.post('/api/v1/partners/plan/:token/resume', shopAct, async (request, reply) => {
      const found = await shopPlan(request, reply);
      if (!found) return reply;
      if (!found.plan.pausedUntil) return fail(reply, request, 409, 'CONFLICT', 'This plan is not paused.');
      return change(request, reply, found.plan, (id) => (platform.payments as Payments).stripe.resumeSubscription(id));
    });

    app.post('/api/v1/partners/plan/:token/cancel', shopAct, async (request, reply) => {
      const found = await shopPlan(request, reply);
      if (!found) return reply;
      if (found.plan.status !== 'active' && found.plan.status !== 'past_due') return fail(reply, request, 409, 'CONFLICT', 'This plan is not running.');
      const { stripe } = platform.payments as Payments;
      // A plan whose renewal failed has nothing paid left to run out: it ends now, so Stripe stops trying the card.
      return change(request, reply, found.plan, (id) => (found.plan.status === 'past_due' ? stripe.cancelSubscription(id) : stripe.setCancelAtPeriodEnd(id, true)));
    });

    app.post('/api/v1/partners/plan/:token/keep', shopAct, async (request, reply) => {
      const found = await shopPlan(request, reply);
      if (!found) return reply;
      if (found.plan.status !== 'active' || !found.plan.cancelAtPeriodEnd) return fail(reply, request, 409, 'CONFLICT', 'This plan is not set to end.');
      return change(request, reply, found.plan, (id) => (platform.payments as Payments).stripe.setCancelAtPeriodEnd(id, false));
    });
  };
}

/** Plans for the staff desk, newest change first: a campus's own, or all of them for the operator (`null`). */
export async function staffPlans(platform: Platform, tenantId: string | null, now: Date): Promise<contracts.StaffPlan[]> {
  const rows = await platform.repo.sponsors.listPlans(tenantId, LIST_MAX);
  const cards = await platform.repo.accounts.cards(rows.map((r) => r.createdByUserId));
  return rows.map((r) => planView(r, cards.get(r.createdByUserId)?.handle ?? 'former staff', now));
}
