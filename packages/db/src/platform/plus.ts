// @quad/db — Afterclass+ (docs/PAYMENTS.md). Stripe is the record of every subscription; these rows
// are a copy the webhook keeps in step, so the API can answer "is this player a subscriber" without
// calling Stripe. Money never moves here: Stripe Checkout takes it, and the only thing this file pays
// out is tickets, through the ledger, once per paid billing period.
import type { Db } from './shared.js';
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
}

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

/** A subscriber right now: a paid-up status and a period that has not ended. */
export const entitled = (row: Pick<PlusSubscriptionRow, 'status' | 'currentPeriodEnd'> | null, now: Date): boolean =>
  !!row && ENTITLED.includes(row.status) && row.currentPeriodEnd > now;

const SELECT = { id: true, userId: true, customerId: true, status: true, currentPeriodStart: true, currentPeriodEnd: true, cancelAtPeriodEnd: true } as const;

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

  /** True the first time an event id is seen. */
  async function claimEvent(id: string, type: string, now: Date): Promise<boolean> {
    return (await db.stripeEvent.createMany({ data: [{ id, type, receivedAt: now }], skipDuplicates: true })).count === 1;
  }

  /** Handling failed: forget the event so Stripe's retry is processed. */
  async function releaseEvent(id: string): Promise<void> {
    await db.stripeEvent.deleteMany({ where: { id } });
  }

  /**
   * Store Stripe's current view of a subscription and, when it is `active` and its latest invoice is
   * paid (the period is paid: at a renewal Stripe moves the period on an hour before it charges), pay
   * that period's perks. The ledger key names the subscription and the period's start, so each
   * paid period pays once however many events mention it. A load-test account is paid nothing.
   * Returns 'unknown_user' when the subscription names no account here (nothing is stored).
   */
  async function sync(sub: PlusSubscriptionRow & { readonly latestInvoicePaid: boolean }, perks: PlusPerks, now: Date): Promise<'stored' | 'unknown_user'> {
    const user = await db.user.findUnique({ where: { id: sub.userId }, select: { isSynthetic: true } });
    if (!user) return 'unknown_user';
    await db.$transaction(async (tx) => {
      const data = {
        userId: sub.userId, customerId: sub.customerId, status: sub.status, currentPeriodStart: sub.currentPeriodStart,
        currentPeriodEnd: sub.currentPeriodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd, updatedAt: now,
      };
      await tx.plusSubscription.upsert({ where: { id: sub.id }, create: { id: sub.id, ...data }, update: data });
      if (sub.status !== 'active' || !sub.latestInvoicePaid || !entitled(sub, now) || user.isSynthetic) return;
      const paid = perks.tickets > 0 && (await applyLedger(tx, {
        userId: sub.userId, delta: perks.tickets, kind: 'plus.grant', idempotencyKey: `plus:grant:${sub.id}:${sub.currentPeriodStart.toISOString()}`,
        refType: 'plus', refId: sub.id, memo: 'Afterclass+ monthly tickets',
      }, undefined, now)).kind === 'applied';
      const item = perks.itemId ? await tx.item.findUnique({ where: { id: perks.itemId }, select: { id: true, name: true } }) : null;
      const granted = item && (await grantItem(tx, sub.userId, item.id, 'reward', 'plus')) ? item.name : null;
      if (paid || granted) await notify(tx, sub.userId, 'plus.grant', { tickets: paid ? perks.tickets : 0, ...(granted ? { item: granted } : {}) });
    });
    return 'stored';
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

  return { latest, isPlus, attestAdult, attestedAt, claimEvent, releaseEvent, sync, counts };
}
