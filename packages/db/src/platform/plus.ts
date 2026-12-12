// @quad/db — Afterclass+ (docs/PAYMENTS.md). Stripe is the record of every subscription; these rows
// are a copy the webhook keeps in step, so the API can answer "is this player a subscriber" without
// calling Stripe. Money never moves here: Stripe Checkout takes it, and the only thing this file pays
// out is tickets, through the ledger, once per paid billing period.
import type { Db, Tx } from './shared.js';
import { realPlayer } from './shared.js';
import { applyLedger, grantItem } from './economy.js';
import { notify } from './progress.js';

/** One subscription as Stripe last described it. */
export interface PlusSubscriptionRow {
  readonly id: string;
  readonly userId: string;
  readonly customerId: string;
  readonly status: string;
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  readonly cancelAtPeriodEnd: boolean;
  /** What it renews at, as Stripe has it; null if Stripe did not say. */
  readonly amountCents: number | null;
  readonly currency: string | null;
}

/**
 * A subscription as Stripe has it now, with whether its latest invoice is paid. At a renewal Stripe
 * moves the period on and keeps the status `active` for about an hour while the new invoice is still
 * a draft, so `active` alone does not mean the new period was paid.
 */
export type PaidSubscription = PlusSubscriptionRow & { readonly latestInvoicePaid: boolean };

/** What each paid billing period brings (apps/api `rewards.plus`). */
export interface PlusPerks {
  readonly tickets: number;
  /** A catalog item granted with the first paid period, kept for good like any reward. */
  readonly itemId?: string;
}

export interface PlusCounts {
  /** Subscribed right now (`entitled`). */
  readonly active: number;
  /** Of those, set to end at the close of the period they paid for. */
  readonly cancelling: number;
  /** A renewal payment failed and Stripe is retrying: not entitled meanwhile. */
  readonly pastDue: number;
  /** Players who ever had a subscription, ended or not. */
  readonly ever: number;
}

/** Stripe statuses that mean "paid up". `past_due` is not: the renewal was not paid. */
const ENTITLED = ['active', 'trialing'];

/**
 * Statuses that can still charge the player: a paid-up subscription, or one Stripe is retrying or has
 * paused. While one exists a second checkout is refused, so a recovered payment never bills twice.
 * `canceled` and `incomplete_expired` are final; `incomplete` (a first payment that never went
 * through) lapses on its own within a day and is not counted.
 */
export const BILLABLE = ['active', 'trialing', 'past_due', 'unpaid', 'paused'];

/** A subscriber right now: a paid-up status and a period that has not ended. */
export const entitled = (row: Pick<PlusSubscriptionRow, 'status' | 'currentPeriodEnd'> | null, now: Date): boolean =>
  !!row && ENTITLED.includes(row.status) && row.currentPeriodEnd > now;

const SELECT = {
  id: true, userId: true, customerId: true, status: true, currentPeriodStart: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, amountCents: true, currency: true,
} as const;

/** How long one refresh may hold its subscription's lock: Stripe answers in well under this. */
const REFRESH_TIMEOUT_MS = 20_000;

/**
 * Write Stripe's current view of a subscription and, when it is `active` and its latest invoice is
 * paid (the period is paid), pay that period's perks. The ledger key names the subscription and the period's start, so each paid
 * period pays once however many events mention it. A load-test account is paid nothing. Returns
 * 'unknown_user' when the subscription names no account here (nothing is stored).
 */
async function write(tx: Tx, sub: PaidSubscription, perks: PlusPerks, now: Date): Promise<'stored' | 'unknown_user'> {
  const user = await tx.user.findUnique({ where: { id: sub.userId }, select: { isSynthetic: true } });
  if (!user) return 'unknown_user';
  const data = {
    userId: sub.userId, customerId: sub.customerId, status: sub.status, currentPeriodStart: sub.currentPeriodStart, currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd, amountCents: sub.amountCents, currency: sub.currency, updatedAt: now,
  };
  await tx.plusSubscription.upsert({ where: { id: sub.id }, create: { id: sub.id, ...data }, update: data });
  if (sub.status !== 'active' || !sub.latestInvoicePaid || !entitled(sub, now) || user.isSynthetic) return 'stored';
  const paid = perks.tickets > 0 && (await applyLedger(tx, {
    userId: sub.userId, delta: perks.tickets, kind: 'plus.grant', idempotencyKey: `plus:grant:${sub.id}:${sub.currentPeriodStart.toISOString()}`,
    refType: 'plus', refId: sub.id, memo: 'Afterclass+ monthly tickets',
  }, undefined, now)).kind === 'applied';
  const item = perks.itemId ? await tx.item.findUnique({ where: { id: perks.itemId }, select: { id: true, name: true } }) : null;
  const granted = item && (await grantItem(tx, sub.userId, item.id, 'reward', 'plus')) ? item.name : null;
  if (paid || granted) await notify(tx, sub.userId, 'plus.grant', { tickets: paid ? perks.tickets : 0, ...(granted ? { item: granted } : {}) });
  return 'stored';
}

export function plus(db: Db) {
  /** The player's most recently updated subscription, ended or not. */
  async function latest(userId: string): Promise<PlusSubscriptionRow | null> {
    return db.plusSubscription.findFirst({ where: { userId }, orderBy: { updatedAt: 'desc' }, select: SELECT });
  }

  /** `isPlus`: any subscription of theirs is paid up and in its period. */
  async function isPlus(userId: string, now: Date): Promise<boolean> {
    return (await db.plusSubscription.count({ where: { userId, status: { in: ENTITLED }, currentPeriodEnd: { gt: now } } })) > 0;
  }

  /** Record that the player confirmed they are 18 or older, now. */
  async function attestAdult(userId: string, now: Date): Promise<void> {
    await db.user.update({ where: { id: userId }, data: { adultAttestedAt: now } });
  }

  async function attestedAt(userId: string): Promise<Date | null> {
    return (await db.user.findUnique({ where: { id: userId }, select: { adultAttestedAt: true } }))?.adultAttestedAt ?? null;
  }

  /** A subscription of theirs that can still charge them (`BILLABLE`), newest first, or null. */
  async function billing(userId: string): Promise<PlusSubscriptionRow | null> {
    return db.plusSubscription.findFirst({ where: { userId, status: { in: BILLABLE } }, orderBy: { updatedAt: 'desc' }, select: SELECT });
  }

  /**
   * Store Stripe's current view of one subscription and pay a paid period's perks, one subscription
   * at a time: a lock on its id is held while `fetch` reads it from Stripe and the row is written, so
   * two events for it cannot interleave and leave an older read on top. With `event`, the event id is
   * recorded in the same transaction: a crash before the commit leaves it unrecorded, so Stripe's
   * redelivery is handled; an id already recorded is skipped. `fetch` throwing rolls everything back.
   */
  async function refresh(
    subscriptionId: string,
    fetch: () => Promise<PaidSubscription | null>,
    perks: PlusPerks,
    now: Date,
    event?: { readonly id: string; readonly type: string },
  ): Promise<'stored' | 'unknown_user' | 'not_found' | 'duplicate'> {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plus:${subscriptionId}`}))`;
      if (event && (await tx.stripeEvent.count({ where: { id: event.id } })) > 0) return 'duplicate';
      const sub = await fetch();
      const outcome = sub ? await write(tx, sub, perks, now) : 'not_found';
      if (event) await tx.stripeEvent.create({ data: { id: event.id, type: event.type, receivedAt: now } });
      return outcome;
    }, { timeout: REFRESH_TIMEOUT_MS });
  }

  /** Record an event that names no subscription (nothing to lock), once. */
  async function recordEvent(id: string, type: string, now: Date): Promise<void> {
    await db.stripeEvent.createMany({ data: [{ id, type, receivedAt: now }], skipDuplicates: true });
  }

  /**
   * Subscriptions that can still charge a player who is banned from a campus (TERMS.md §6: a ban
   * cancels the subscription so nothing renews). The timed pass cancels each with Stripe; one that
   * fails stays on this list and is tried again on the next pass.
   */
  async function bannedBilling(limit = 50): Promise<string[]> {
    const rows = await db.plusSubscription.findMany({
      where: { status: { in: BILLABLE }, user: { memberships: { some: { status: 'banned' } } } },
      select: { id: true },
      orderBy: { updatedAt: 'asc' },
      take: limit,
    });
    return rows.map((r) => r.id);
  }

  /** Subscribers among a campus's members, load-test accounts left out (docs/TESTING.md). */
  async function counts(tenantId: string, now: Date): Promise<PlusCounts> {
    const [row] = await db.$queryRaw<Array<{ active: number; cancelling: number; pastDue: number; ever: number }>>`
      WITH latest AS (
        SELECT DISTINCT ON (s.user_id) s.user_id, s.status, s.current_period_end, s.cancel_at_period_end
        FROM plus_subscriptions s
        JOIN "Membership" m ON m."userId" = s.user_id AND m."tenantId" = ${tenantId}
        WHERE ${realPlayer('s.user_id')}
        ORDER BY s.user_id, (s.status IN ('active', 'trialing') AND s.current_period_end > ${now}) DESC, s.updated_at DESC)
      SELECT
        count(*) FILTER (WHERE status IN ('active', 'trialing') AND current_period_end > ${now})::int AS active,
        count(*) FILTER (WHERE status IN ('active', 'trialing') AND current_period_end > ${now} AND cancel_at_period_end)::int AS cancelling,
        count(*) FILTER (WHERE status = 'past_due')::int AS "pastDue",
        count(*)::int AS ever
      FROM latest`;
    return row ?? { active: 0, cancelling: 0, pastDue: 0, ever: 0 };
  }

  /**
   * Subscriptions whose period has not ended, for MRR (docs/ANALYTICS.md §13.7): a campus's members,
   * or (null) everyone. Load-test accounts left out. No player is named in what is returned.
   */
  async function recurring(tenantId: string | null, now: Date): Promise<Array<{ status: string; amountCents: number | null; currency: string | null; currentPeriodEnd: Date }>> {
    return db.$queryRaw`
      SELECT s.status, s.amount_cents AS "amountCents", s.currency, s.current_period_end AS "currentPeriodEnd"
      FROM plus_subscriptions s
      WHERE s.current_period_end > ${now} AND ${realPlayer('s.user_id')}
        AND (${tenantId}::text IS NULL OR EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = s.user_id AND m."tenantId" = ${tenantId}))`;
  }

  return { latest, billing, isPlus, attestAdult, attestedAt, refresh, recordEvent, bannedBilling, counts, recurring };
}
