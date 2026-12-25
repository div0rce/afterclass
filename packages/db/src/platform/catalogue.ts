// @quad/db — the paid catalogue (docs/PAYMENTS.md §11): starter pack, season pass and limited drops,
// bought through Stripe Checkout, plus season claims and the prestige ladder's spend. Money never moves
// here: Stripe takes it. This file reserves a drop's unit before Checkout opens, grants what a paid
// purchase brings through the ledger, and takes it back when Stripe reports a refund or a dispute.
//
// Lock order, everywhere: the purchase (advisory lock), then the item row, then wallets (by id).
import type { Db, Tx } from './shared.js';
import { isUniqueViolation, realPlayer } from './shared.js';
import { applyLedger, grantItem, lockWallets } from './economy.js';
import { notify } from './progress.js';

export type PurchaseStatus = 'pending' | 'paid' | 'expired' | 'revoked';

export interface PurchaseRow {
  readonly id: string;
  readonly userId: string;
  readonly product: string;
  readonly status: PurchaseStatus;
  readonly sessionId: string | null;
  readonly holdUntil: Date;
}

/** A Checkout Session as Stripe has it now. */
export interface CheckoutState {
  readonly id: string;
  /** open | complete | expired */
  readonly status: string;
  /** paid | unpaid | no_payment_required */
  readonly paymentStatus: string;
  readonly paymentIntentId: string | null;
  readonly amountCents: number | null;
  readonly currency: string | null;
}

/** What a paid purchase brings at once. A season pass brings nothing at once: its track is claimed. */
export interface PurchaseGrant {
  readonly tickets: number;
  /** Ledger kind of those tickets: always a bought kind (`catalogue.starter`). */
  readonly kind: string;
  readonly itemId?: string;
  /** Shown in the ledger and the notification. */
  readonly label: string;
}

export type ReserveResult =
  | { readonly kind: 'ok'; readonly id: string }
  /** `taken`: a live purchase of this product already exists (one starter ever, one pass a season). */
  | { readonly kind: 'taken' | 'sold_out' | 'not_found' | 'owned' };

/** `reversed`: paid, but a full refund or a dispute for it came first, so it granted nothing. */
export type SettleResult = 'paid' | 'reversed' | 'expired' | 'waiting' | 'late' | 'unchanged' | 'duplicate' | 'not_found';

/** A purchase still waiting on Stripe is asked again by the timed pass no sooner than this. */
const RECHECK_MS = 10 * 60_000;

export interface SeasonTrackTier {
  readonly count: number;
  readonly tickets: number;
  readonly itemId?: string;
}

/** Ledger kinds that spend tickets in Afterclass, and the refund that returns one: the prestige ladder's measure. */
export const SPEND_KINDS = ['shop.purchase', 'shop.refund', 'streak.freeze', 'guild.create'] as const;

const dropItem = (product: string): string | null => (product.startsWith('drop:') ? product.slice('drop:'.length) : null);
const lock = (tx: Tx, id: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`catalogue:${id}`}))`;
const lockItem = (tx: Tx, itemId: string) => tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM items WHERE id = ${itemId} FOR UPDATE`;

/** Serialises a PaymentIntent's settling with its refund or dispute, so a reversal is never missed. */
const lockPayment = (tx: Tx, paymentIntentId: string) => lock(tx, `pi:${paymentIntentId}`);

const SELECT = { id: true, userId: true, product: true, status: true, sessionId: true, holdUntil: true } as const;

/** Let a pending purchase go: its live key frees and a drop's unit goes back on sale. */
async function expire(tx: Tx, row: PurchaseRow): Promise<void> {
  const item = dropItem(row.product);
  if (item) {
    await lockItem(tx, item);
    await tx.item.update({ where: { id: item }, data: { sold: { decrement: 1 } } });
  }
  await tx.cataloguePurchase.update({ where: { id: row.id }, data: { status: 'expired', liveKey: null } });
}

/** Grant what a paid purchase brings, once: the ledger key and the inventory row each name the purchase. */
async function fulfil(tx: Tx, row: PurchaseRow, session: CheckoutState, grant: PurchaseGrant, now: Date): Promise<void> {
  await tx.cataloguePurchase.update({
    where: { id: row.id },
    data: { status: 'paid', paidAt: now, sessionId: session.id, paymentIntentId: session.paymentIntentId, amountCents: session.amountCents, currency: session.currency },
  });
  if (grant.tickets > 0) {
    await applyLedger(tx, {
      userId: row.userId, delta: grant.tickets, kind: grant.kind, idempotencyKey: `catalogue:${row.id}`, refType: 'catalogue', refId: row.id, memo: grant.label,
    }, undefined, now);
  }
  const item = grant.itemId ? await tx.item.findUnique({ where: { id: grant.itemId }, select: { id: true, name: true } }) : null;
  const granted = item && (await grantItem(tx, row.userId, item.id, 'catalogue', row.id)) ? item.name : null;
  await notify(tx, row.userId, 'catalogue.paid', { product: grant.label, tickets: grant.tickets, ...(granted ? { item: granted } : {}) });
}

/** Paid, but reversed before it was settled: record the payment, grant nothing, let a drop's unit go. */
async function refuse(tx: Tx, row: PurchaseRow, session: CheckoutState, grant: PurchaseGrant, reason: string, now: Date): Promise<void> {
  const item = dropItem(row.product);
  if (item) {
    await lockItem(tx, item);
    await tx.item.update({ where: { id: item }, data: { sold: { decrement: 1 } } });
  }
  await tx.cataloguePurchase.update({
    where: { id: row.id },
    data: {
      status: 'revoked', paidAt: now, revokedAt: now, revokeReason: reason,
      sessionId: session.id, paymentIntentId: session.paymentIntentId, amountCents: session.amountCents, currency: session.currency,
    },
  });
  await notify(tx, row.userId, 'catalogue.revoked', { reason, tickets: 0, product: grant.label });
}

export function catalogue(db: Db) {
  /**
   * Open a purchase before Checkout: one live purchase per player and product (the `live_key`
   * unique index), and for a drop one unit taken from stock under the item's row lock, so stock can
   * never go below zero (`items_supply_not_oversold` behind it). Released by `release` or `settle`.
   */
  async function reserve(input: { userId: string; product: string; holdUntil: Date; now: Date }): Promise<ReserveResult> {
    const item = dropItem(input.product);
    try {
      return await db.$transaction(async (tx): Promise<ReserveResult> => {
        if (item) {
          if ((await lockItem(tx, item)).length === 0) return { kind: 'not_found' };
          const row = await tx.item.findUniqueOrThrow({ where: { id: item }, select: { status: true, maxSupply: true, sold: true } });
          if (row.status !== 'active' || row.maxSupply === null) return { kind: 'not_found' };
          if (await tx.inventoryItem.findUnique({ where: { userId_itemId: { userId: input.userId, itemId: item } }, select: { id: true } })) return { kind: 'owned' };
          if (await tx.cataloguePurchase.findUnique({ where: { liveKey: `${input.userId}:${input.product}` }, select: { id: true } })) return { kind: 'taken' };
          if (row.sold >= row.maxSupply) return { kind: 'sold_out' };
          await tx.item.update({ where: { id: item }, data: { sold: { increment: 1 } } });
        }
        const created = await tx.cataloguePurchase.create({
          data: { userId: input.userId, product: input.product, liveKey: `${input.userId}:${input.product}`, holdUntil: input.holdUntil, createdAt: input.now },
          select: { id: true },
        });
        return { kind: 'ok', id: created.id };
      });
    } catch (err) {
      // Two checkouts of one product by one player at once: the unique key lets one through.
      if (isUniqueViolation(err)) return { kind: 'taken' };
      throw err;
    }
  }

  /**
   * Record the Checkout Session opened for a purchase. False when the buyer's account was deleted
   * meanwhile: the caller must close the session. The share lock waits for a deletion under way.
   */
  async function attachSession(id: string, sessionId: string): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const [buyer] = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT u.status FROM "User" u WHERE u.id = (SELECT user_id FROM catalogue_purchases WHERE id = ${id}) FOR SHARE`;
      if (!buyer || buyer.status === 'deleted') return false;
      await tx.cataloguePurchase.update({ where: { id }, data: { sessionId } });
      return true;
    });
  }

  /** Checkout never opened (Stripe failed): let the purchase go, if it is still pending. */
  async function release(id: string): Promise<void> {
    await db.$transaction(async (tx) => {
      await lock(tx, id);
      const row = await tx.cataloguePurchase.findUnique({ where: { id }, select: SELECT });
      if (row?.status === 'pending') await expire(tx, row as PurchaseRow);
    });
  }

  /**
   * Settle a purchase from Stripe's current view of its Checkout Session, one purchase at a time
   * (an advisory lock on its id), with the event id recorded in the same transaction so a replay is
   * skipped and a crash part-way is handled again in full. Paid: grant (once). Expired, or an async
   * payment that failed: release the hold. Anything else waits for the next event. `fetch` throwing
   * (Stripe down) rolls everything back.
   */
  async function settle(
    id: string,
    fetch: (row: PurchaseRow) => Promise<CheckoutState | null>,
    grant: (row: PurchaseRow) => PurchaseGrant | null,
    now: Date,
    event?: { readonly id: string; readonly type: string },
  ): Promise<SettleResult> {
    return db.$transaction(async (tx): Promise<SettleResult> => {
      await lock(tx, id);
      if (event && (await tx.stripeEvent.count({ where: { id: event.id } })) > 0) return 'duplicate';
      const row = (await tx.cataloguePurchase.findUnique({ where: { id }, select: SELECT })) as PurchaseRow | null;
      let outcome: SettleResult = 'not_found';
      if (row) {
        const session = await fetch(row);
        const paid = session?.status === 'complete' && session.paymentStatus === 'paid';
        const what = grant(row);
        if (paid && row.status === 'pending' && what) {
          // A refund or dispute that came first was kept by its PaymentIntent (see `revoke`).
          if (session.paymentIntentId) await lockPayment(tx, session.paymentIntentId);
          const reversal = session.paymentIntentId
            ? await tx.catalogueReversal.findUnique({ where: { paymentIntentId: session.paymentIntentId }, select: { reason: true } })
            : null;
          if (reversal) {
            await refuse(tx, row, session, what, reversal.reason, now);
            outcome = 'reversed';
          } else {
            await fulfil(tx, row, session, what, now);
            outcome = 'paid';
          }
        } else if (paid && row.status === 'expired') {
          // Paid after its hold was let go: needs a person (refund in Stripe). Logged by the caller.
          outcome = 'late';
        } else if (row.status === 'pending' && (!session || session.status === 'expired' || event?.type === 'checkout.session.async_payment_failed')) {
          await expire(tx, row);
          outcome = 'expired';
        } else {
          if (row.status === 'pending') {
            // Still waiting (a delayed payment): the timed pass moves on to others until `checkAfter`.
            await tx.cataloguePurchase.update({
              where: { id }, data: { checkAfter: new Date(now.getTime() + RECHECK_MS), ...(session && !row.sessionId ? { sessionId: session.id } : {}) },
            });
          }
          outcome = row.status === 'pending' ? 'waiting' : 'unchanged';
        }
      }
      if (event) await tx.stripeEvent.create({ data: { id: event.id, type: event.type, receivedAt: now } });
      return outcome;
    }, { timeout: 20_000 });
  }

  /**
   * A refund or a dispute: take back what the purchase granted, as far as possible, and record it.
   * Tickets come back up to the player's balance (a wallet never goes negative); what was already
   * spent is recorded as `unrecovered`. Items it granted leave the inventory (and every slot); a drop's
   * unit goes back on sale. A revoked season pass claims no more of its track. Once per purchase.
   *
   * No purchase has this PaymentIntent yet (the refund came before its checkout was settled, or it
   * is not a store payment): the reversal is kept, under the PaymentIntent's lock, and settling
   * the purchase later grants nothing (`held`). Settling takes the same lock before it grants.
   */
  async function revoke(
    paymentIntentId: string, reason: 'refund' | 'dispute', now: Date, event: { readonly id: string; readonly type: string },
  ): Promise<'revoked' | 'unchanged' | 'duplicate' | 'held'> {
    let found = await db.cataloguePurchase.findUnique({ where: { paymentIntentId }, select: { id: true } });
    if (!found) {
      found = await db.$transaction(async (tx) => {
        await lockPayment(tx, paymentIntentId);
        // Settled while this waited for the lock: revoke it below, in its own transaction (purchase lock first).
        const settled = await tx.cataloguePurchase.findUnique({ where: { paymentIntentId }, select: { id: true } });
        if (settled) return settled;
        await tx.catalogueReversal.createMany({ data: [{ paymentIntentId, reason, receivedAt: now }], skipDuplicates: true });
        await tx.stripeEvent.createMany({ data: [{ id: event.id, type: event.type, receivedAt: now }], skipDuplicates: true });
        return null;
      });
      if (!found) return 'held';
    }
    const target = found;
    return db.$transaction(async (tx) => {
      await lock(tx, target.id);
      if ((await tx.stripeEvent.count({ where: { id: event.id } })) > 0) return 'duplicate';
      const row = (await tx.cataloguePurchase.findUniqueOrThrow({ where: { id: target.id }, select: SELECT })) as PurchaseRow;
      let outcome: 'revoked' | 'unchanged' = 'unchanged';
      if (row.status === 'paid') {
        const item = dropItem(row.product);
        if (item) await lockItem(tx, item);
        await lockWallets(tx, [row.userId]);
        const given = await tx.ledgerEntry.aggregate({ where: { userId: row.userId, refType: 'catalogue', refId: row.id, delta: { gt: 0 } }, _sum: { delta: true } });
        const granted = given._sum.delta ?? 0;
        const balance = (await tx.wallet.findUniqueOrThrow({ where: { userId: row.userId }, select: { balance: true } })).balance;
        const back = Math.min(granted, balance);
        if (back > 0) {
          await applyLedger(tx, {
            userId: row.userId, delta: -back, kind: 'catalogue.revoke', idempotencyKey: `catalogue:${row.id}:revoke`, refType: 'catalogue', refId: row.id,
            memo: reason === 'refund' ? 'Refunded purchase' : 'Disputed purchase',
          }, undefined, now);
        }
        const removed = await tx.inventoryItem.deleteMany({ where: { userId: row.userId, source: 'catalogue', refId: row.id } }); // equipped rows go with them
        if (item && removed.count > 0) await tx.item.update({ where: { id: item }, data: { sold: { decrement: 1 } } });
        await tx.cataloguePurchase.update({ where: { id: row.id }, data: { status: 'revoked', revokedAt: now, revokeReason: reason, unrecovered: granted - back } });
        await notify(tx, row.userId, 'catalogue.revoked', { reason, tickets: back });
        outcome = 'revoked';
      }
      await tx.stripeEvent.create({ data: { id: event.id, type: event.type, receivedAt: now } });
      return outcome;
    });
  }

  /**
   * Pending purchases whose hold ended at least `graceMs` ago and that are due a check: the timed pass
   * settles them with Stripe. One still waiting is skipped until its `checkAfter`, so a page of
   * delayed payments never hides the purchases behind it.
   */
  async function stale(now: Date, graceMs: number, limit = 50): Promise<PurchaseRow[]> {
    return (await db.cataloguePurchase.findMany({
      where: { status: 'pending', holdUntil: { lt: new Date(now.getTime() - graceMs) }, OR: [{ checkAfter: null }, { checkAfter: { lte: now } }] },
      select: SELECT, orderBy: { holdUntil: 'asc' }, take: limit,
    })) as PurchaseRow[];
  }

  /** A player's live purchases (pending, paid or revoked), by product. */
  async function mine(userId: string): Promise<ReadonlyMap<string, PurchaseRow>> {
    const rows = await db.cataloguePurchase.findMany({ where: { userId, liveKey: { not: null } }, select: SELECT });
    return new Map(rows.map((r) => [r.product, r as PurchaseRow]));
  }

  /** Season points: what every game counted for the player on the UTC days from `start` up to `end`. */
  async function seasonPoints(userId: string, start: Date, end: Date): Promise<number> {
    const sum = await db.gameDay.aggregate({ where: { userId, day: { gte: start, lt: end } }, _sum: { score: true } });
    return sum._sum.score ?? 0;
  }

  async function claimed(userId: string, seasonId: string): Promise<ReadonlySet<string>> {
    const rows = await db.seasonClaim.findMany({ where: { userId, seasonId }, select: { track: true, tier: true } });
    return new Set(rows.map((r) => `${r.track}:${r.tier}`));
  }

  /**
   * Claim every reached and unclaimed tier: the free track for everyone, the paid track with a paid
   * pass (checked under the pass's lock, so a refund landing at the same moment wins). A claim row
   * per tier, inserted before granting, makes each reward once however often this is sent.
   */
  async function claim(input: {
    userId: string; seasonId: string; points: number; free: readonly SeasonTrackTier[]; paid: readonly SeasonTrackTier[]; passId: string | null; now: Date;
  }): Promise<{ tickets: number; items: string[] }> {
    return db.$transaction(async (tx) => {
      let pass = false;
      if (input.passId) {
        await lock(tx, input.passId);
        pass = (await tx.cataloguePurchase.findUnique({ where: { id: input.passId }, select: { status: true } }))?.status === 'paid';
      }
      const out = { tickets: 0, items: [] as string[] };
      const tracks = [['free', input.free] as const, ...(pass ? [['paid', input.paid] as const] : [])];
      for (const [track, tiers] of tracks) {
        for (const [tier, t] of tiers.entries()) {
          if (input.points < t.count) continue;
          const fresh = await tx.seasonClaim.createMany({ data: [{ userId: input.userId, seasonId: input.seasonId, track, tier, claimedAt: input.now }], skipDuplicates: true });
          if (fresh.count === 0) continue;
          // Free-track tickets are earned; paid-track tickets are bought and name the pass, so a refund finds them.
          const ref = track === 'free' ? { refType: 'season', refId: input.seasonId, source: 'reward' } : { refType: 'catalogue', refId: input.passId as string, source: 'catalogue' };
          if (t.tickets > 0) {
            const paid = await applyLedger(tx, {
              userId: input.userId, delta: t.tickets, kind: `season.${track}`, idempotencyKey: `season:${input.seasonId}:${track}:${tier}`,
              refType: ref.refType, refId: ref.refId, memo: `Season tier ${tier + 1} (${track})`,
            }, undefined, input.now);
            if (paid.kind === 'applied') out.tickets += paid.delta;
          }
          const item = t.itemId ? await tx.item.findUnique({ where: { id: t.itemId }, select: { id: true, name: true } }) : null;
          if (item && (await grantItem(tx, input.userId, item.id, ref.source, ref.refId))) out.items.push(item.name);
        }
      }
      return out;
    });
  }

  /** Tickets spent in Afterclass, net of refunds: the prestige ladder's measure. */
  async function ticketsSpent(userId: string): Promise<number> {
    const sum = await db.ledgerEntry.aggregate({ where: { userId, kind: { in: [...SPEND_KINDS] } }, _sum: { delta: true } });
    return Math.max(0, -(sum._sum.delta ?? 0));
  }

  /** Purchases paid and kept, and revoked, by real members of a campus; load-test accounts never count. */
  async function counts(tenantId: string): Promise<{ starterPacks: number; seasonPasses: number; drops: number; revoked: number }> {
    const [row] = await db.$queryRaw<Array<{ starterPacks: number; seasonPasses: number; drops: number; revoked: number }>>`
      SELECT
        count(*) FILTER (WHERE p.status = 'paid' AND p.product = 'starter')::int AS "starterPacks",
        count(*) FILTER (WHERE p.status = 'paid' AND p.product LIKE 'season:%')::int AS "seasonPasses",
        count(*) FILTER (WHERE p.status = 'paid' AND p.product LIKE 'drop:%')::int AS drops,
        count(*) FILTER (WHERE p.status = 'revoked')::int AS revoked
      FROM catalogue_purchases p
      WHERE EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = p.user_id AND m."tenantId" = ${tenantId}) AND ${realPlayer('p.user_id')}`;
    return row ?? { starterPacks: 0, seasonPasses: 0, drops: 0, revoked: 0 };
  }

  return { reserve, attachSession, release, settle, revoke, stale, mine, seasonPoints, claimed, claim, ticketsSpent, counts };
}
