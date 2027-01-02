// @quad/db — Afterclass+ (docs/PAYMENTS.md). Stripe is the record of every subscription; these rows
// are a copy the webhook keeps in step, so the API can answer "is this player a subscriber" without
// calling Stripe. Money never moves here: Stripe Checkout takes it, and the only thing this file pays
// out is tickets, through the ledger, once per paid billing period.
import { platform as rules } from '@quad/core';
import type { Db, Tx } from './shared.js';
import { realPlayer } from './shared.js';
import { ageOf } from './accounts.js';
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

/** A stored subscription, with the failed renewal it is in the middle of, if any. */
export type StoredSubscription = PlusSubscriptionRow & { readonly pastDueSince: Date | null };

/** A failed renewal whose next reminder email is due. */
export interface PlusReminder {
  readonly subscriptionId: string;
  readonly userId: string;
  readonly email: string;
  readonly failedAt: Date;
  /** Its place in `PLUS_REMINDER_MS`: 0 is the first email. */
  readonly step: number;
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

/** In the grace after a failed renewal (docs/PAYMENTS.md §6a): Stripe is retrying and Afterclass+ stays on. */
export const inGrace = (row: Pick<StoredSubscription, 'status' | 'pastDueSince'> | null, now: Date): boolean =>
  !!row && row.status === 'past_due' && !!row.pastDueSince && rules.plusGraceEnds(row.pastDueSince) > now;

const SELECT = {
  id: true, userId: true, customerId: true, status: true, currentPeriodStart: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, amountCents: true, currency: true, pastDueSince: true,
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
  // A failed renewal is dated from the first time it is seen past due, and that date holds while
  // Stripe retries. Any other status clears it, so the next failure starts a new grace and new emails.
  const before = await tx.plusSubscription.findUnique({ where: { id: sub.id }, select: { status: true, pastDueSince: true } });
  const pastDue = sub.status === 'past_due';
  const failing = pastDue && before?.status === 'past_due' && before.pastDueSince;
  const data = {
    userId: sub.userId, customerId: sub.customerId, status: sub.status, currentPeriodStart: sub.currentPeriodStart, currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd, amountCents: sub.amountCents, currency: sub.currency, updatedAt: now,
    pastDueSince: failing ? before.pastDueSince : pastDue ? now : null,
  };
  // While the same failure is retried the reminder count is left alone, not written back: a sweep
  // may claim a reminder between the read above and this write, and its count must not move backward.
  await tx.plusSubscription.upsert({
    where: { id: sub.id }, create: { id: sub.id, ...data, remindersSent: 0 }, update: failing ? data : { ...data, remindersSent: 0 },
  });
  if (pastDue && !failing && !user.isSynthetic) await notify(tx, sub.userId, 'plus.payment_failed', { graceEnds: rules.plusGraceEnds(now).toISOString() });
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
  async function latest(userId: string): Promise<StoredSubscription | null> {
    return db.plusSubscription.findFirst({ where: { userId }, orderBy: { updatedAt: 'desc' }, select: SELECT });
  }

  /** `isPlus`: any subscription of theirs is paid up and in its period, or in the grace after a failed renewal. */
  async function isPlus(userId: string, now: Date): Promise<boolean> {
    const graceFrom = new Date(now.getTime() - rules.PLUS_GRACE_MS);
    return (await db.plusSubscription.count({
      where: { userId, OR: [{ status: { in: ENTITLED }, currentPeriodEnd: { gt: now } }, { status: 'past_due', pastDueSince: { gt: graceFrom } }] },
    })) > 0;
  }

  /**
   * Failed renewals with a reminder email due (`plusReminderDue`), oldest failure first. Only rows
   * with a step due now are selected, so renewals waiting for their next email never fill the batch.
   * A player who has scheduled a cancellation gets no more. Load-test and banned accounts get none:
   * a ban cancels the subscription on the same pass.
   */
  async function remindersDue(now: Date, limit = 50): Promise<PlusReminder[]> {
    const rows = await db.plusSubscription.findMany({
      where: {
        status: 'past_due', cancelAtPeriodEnd: false, pastDueSince: { gt: new Date(now.getTime() - rules.PLUS_GRACE_MS) },
        OR: rules.PLUS_REMINDER_MS.map((at, step) => ({ remindersSent: { lte: step }, pastDueSince: { lte: new Date(now.getTime() - at) } })),
        user: { isSynthetic: false, memberships: { none: { status: { in: ['banned', 'deleted'] } } } },
      },
      select: { id: true, userId: true, pastDueSince: true, remindersSent: true, user: { select: { email: true } } },
      orderBy: { pastDueSince: 'asc' },
      take: limit,
    });
    return rows.flatMap((r) => {
      const step = r.pastDueSince ? rules.plusReminderDue(r.pastDueSince, r.remindersSent, now) : null;
      return step === null || !r.pastDueSince ? [] : [{ subscriptionId: r.id, userId: r.userId, email: r.user.email, failedAt: r.pastDueSince, step }];
    });
  }

  /**
   * Take one reminder before it is sent: true for exactly one caller, and only while that failure is
   * still being retried. Counting it first means a crash after the send never mails twice.
   */
  async function claimReminder(reminder: Pick<PlusReminder, 'subscriptionId' | 'failedAt' | 'step'>): Promise<boolean> {
    const res = await db.plusSubscription.updateMany({
      where: { id: reminder.subscriptionId, status: 'past_due', cancelAtPeriodEnd: false, pastDueSince: reminder.failedAt, remindersSent: { lte: reminder.step } },
      data: { remindersSent: reminder.step + 1 },
    });
    return res.count === 1;
  }

  /** Record that the player confirmed they are 18 or older, now. */
  async function attestAdult(userId: string, now: Date): Promise<void> {
    await db.user.updateMany({ where: { id: userId, status: { not: 'deleted' } }, data: { adultAttestedAt: now } });
  }

  /**
   * What a player themselves said of their age, or null: going past the line that Afterclass is 18 and over is
   * not enough here (ADR-0059). Only `adult` may be profiled or enrolled in an offers test, and
   * `minor` is offered nothing for sale. "Under 18" said in Settings wins over a box ticked at checkout (`ageOf`).
   */
  async function age(userId: string): Promise<'adult' | 'minor' | null> {
    const u = await db.user.findUnique({ where: { id: userId }, select: { adultAttestedAt: true, minorSaidAt: true } });
    return u && ageOf({ ...u, ageLineAt: null });
  }

  async function attestedAt(userId: string): Promise<Date | null> {
    return (await db.user.findUnique({ where: { id: userId }, select: { adultAttestedAt: true } }))?.adultAttestedAt ?? null;
  }

  /**
   * An Afterclass+ Checkout Session they opened, added to the list account deletion closes: a player can
   * have several open in several tabs, and each could be paid. False when the account is deleted: the
   * session is on no list, so the caller must close it.
   */
  async function rememberCheckout(userId: string, sessionId: string, now: Date): Promise<boolean> {
    const res = await db.user.updateMany({ where: { id: userId, status: { not: 'deleted' } }, data: { plusCheckoutIds: { push: sessionId }, plusCheckoutAt: now } });
    return res.count === 1;
  }

  /** Every subscription of theirs that can still charge them (`BILLABLE`): account deletion ends each. */
  async function billable(userId: string): Promise<string[]> {
    return (await db.plusSubscription.findMany({ where: { userId, status: { in: BILLABLE } }, select: { id: true } })).map((s) => s.id);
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
      where: { status: { in: BILLABLE }, user: { memberships: { some: { status: { in: ['banned', 'deleted'] } } } } },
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

  return { latest, rememberCheckout, billing, billable, isPlus, remindersDue, claimReminder, attestAdult, age, attestedAt, refresh, recordEvent, bannedBilling, counts, recurring };
}
