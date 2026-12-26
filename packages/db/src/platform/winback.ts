// @quad/db — save and win back (ADR-0039, docs/NOTIFICATIONS.md §15): who is due one message, the row
// that makes it one, and what each half then paid. Only players known to be 18 or older; load-test,
// deleted and banned accounts are never picked.
import { platform as contracts, type platform } from '@quad/core';
import { realPlayer, type Db } from './shared.js';
import { notify } from './progress.js';

/** Someone due a message. The address never leaves the API. */
export interface WinbackCandidate {
  readonly userId: string;
  readonly tenantId: string;
  readonly email: string;
  readonly kind: platform.WinbackKind;
  readonly ref: string;
  /** What was left in the store: starter | season:<id> | drop:<item id>. */
  readonly product: string | null;
  /** When the membership ends, or ended. */
  readonly endsAt: Date | null;
  /** What their own membership renews at. */
  readonly amountCents: number | null;
  readonly currency: string | null;
}

/** One player of W-01, from the first message they were due: net cents paid and whether they were back. */
export interface WinbackHalfRow {
  readonly arm: platform.WinbackArm;
  readonly cents: number;
  readonly back: boolean;
}

export interface WinbackRepository {
  due(input: { now: Date; tenantIds: readonly string[]; kinds: readonly platform.WinbackKind[]; after: string; limit: number }): Promise<WinbackCandidate[]>;
  claim(input: { candidate: WinbackCandidate; arm: platform.WinbackArm; at: Date; inbox: { type: string; data: Record<string, unknown> } }): Promise<boolean>;
  emailed(kind: string, ref: string, at: Date): Promise<void>;
  first(): Promise<Date | null>;
  halves(input: { since: Date; now: Date }): Promise<WinbackHalfRow[]>;
  /** Delete rows from before `before`. Returns how many. */
  purge(before: Date): Promise<number>;
}

export function winback(db: Db): WinbackRepository {
  /**
   * Up to `limit` players at these campuses who are due one, in order of id from `after` on, each with the first kind that fits. Left out:
   * anyone who had one of any kind lately, paid for anything lately, or turned these messages off.
   * `kinds` holds only what is on sale, so nobody is sent to something they cannot buy.
   */
  async function due(input: { now: Date; tenantIds: readonly string[]; kinds: readonly platform.WinbackKind[]; after: string; limit: number }): Promise<WinbackCandidate[]> {
    const { now } = input;
    const back = (ms: number): Date => new Date(now.getTime() - ms);
    const ahead = (ms: number): Date => new Date(now.getTime() + ms);
    const billing = ['active', 'trialing', 'past_due', 'unpaid', 'paused'];
    return db.$queryRaw<WinbackCandidate[]>`
      WITH lost AS (
        SELECT s.user_id, 'leaving' AS kind, s.id || ':' || to_char(s.current_period_end, 'YYYY-MM-DD') AS ref, NULL AS product, s.current_period_end AS ends_at, s.amount_cents, s.currency
        FROM plus_subscriptions s
        WHERE s.status = 'active' AND s.cancel_at_period_end
          AND s.current_period_end > ${ahead(contracts.WINBACK_LEAVING_MS.to)} AND s.current_period_end <= ${ahead(contracts.WINBACK_LEAVING_MS.from)}
        UNION ALL
        SELECT u.id, 'unpaid', u.id || ':' || to_char(u."plusCheckoutAt", 'YYYY-MM-DD"T"HH24:MI:SS'), NULL, NULL, NULL, NULL
        FROM "User" u
        WHERE u."plusCheckoutAt" > ${back(contracts.WINBACK_UNPAID_MS.to)} AND u."plusCheckoutAt" <= ${back(contracts.WINBACK_UNPAID_MS.from)}
          AND NOT EXISTS (SELECT 1 FROM plus_subscriptions s WHERE s.user_id = u.id AND (s.status = ANY(${billing}) OR s.created_at >= u."plusCheckoutAt"))
        UNION ALL
        SELECT c.user_id, 'store_unpaid', c.id, c.product, NULL, NULL, NULL
        FROM catalogue_purchases c
        WHERE c.status = 'expired' AND c.hold_until > ${back(contracts.WINBACK_UNPAID_MS.to)} AND c.hold_until <= ${back(contracts.WINBACK_UNPAID_MS.from)}
          AND NOT EXISTS (SELECT 1 FROM catalogue_purchases l WHERE l.user_id = c.user_id AND l.product = c.product AND l.created_at > c.created_at)
        UNION ALL
        SELECT s.user_id, 'ended', s.id || ':' || to_char(s.current_period_end, 'YYYY-MM-DD'), NULL, s.current_period_end, NULL, NULL
        FROM plus_subscriptions s
        WHERE s.status = 'canceled' AND s.current_period_end > ${back(contracts.WINBACK_ENDED_MS.to)} AND s.current_period_end <= ${back(contracts.WINBACK_ENDED_MS.from)}
          AND NOT EXISTS (SELECT 1 FROM plus_subscriptions l WHERE l.user_id = s.user_id AND l.id <> s.id AND (l.status = ANY(${billing}) OR l.current_period_end > s.current_period_end))
      ),
      picked AS (
        SELECT DISTINCT ON (l.user_id) l.*, u.email,
          (SELECT m."tenantId" FROM "Membership" m WHERE m."userId" = u.id AND m.status = 'active' ORDER BY m."createdAt", m.id LIMIT 1) AS tenant_id
        FROM lost l JOIN "User" u ON u.id = l.user_id
        WHERE l.kind = ANY(${[...input.kinds]}::text[])
          AND NOT u."isSynthetic" AND u.status <> 'deleted' AND u."adultAttestedAt" IS NOT NULL AND u."minorSaidAt" IS NULL AND u."offersOffAt" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m.status IN ('banned', 'deleted'))
          AND NOT EXISTS (SELECT 1 FROM winbacks w WHERE w.user_id = u.id AND w.at > ${back(contracts.WINBACK_REST_MS)})
          AND NOT EXISTS (SELECT 1 FROM winbacks w WHERE w.kind = l.kind AND w.ref = l.ref)
          AND NOT EXISTS (SELECT 1 FROM money_events e WHERE e.user_id = u.id AND e.kind = 'paid' AND e.at > ${back(contracts.WINBACK_PAID_MS)})
        ORDER BY l.user_id, array_position(${[...contracts.WINBACK_KINDS]}::text[], l.kind), l.ref
      )
      SELECT user_id AS "userId", tenant_id AS "tenantId", email, kind, ref, product, ends_at AS "endsAt", amount_cents AS "amountCents", currency
      FROM picked WHERE tenant_id = ANY(${[...input.tenantIds]}::text[]) AND user_id > ${input.after} ORDER BY user_id LIMIT ${input.limit}`;
  }

  /**
   * Take a player's one message, with its inbox line in the same transaction, or write down that they
   * were held. False when it was already taken, or the player turned these off or had another since they
   * were picked: the row of "User" is locked, so two servers cannot both take one.
   */
  async function claim(input: { candidate: WinbackCandidate; arm: platform.WinbackArm; at: Date; inbox: { type: string; data: Record<string, unknown> } }): Promise<boolean> {
    const { candidate: c, arm, at } = input;
    return db.$transaction(async (tx) => {
      const free = await tx.$queryRaw<unknown[]>`SELECT 1 FROM "User" WHERE id = ${c.userId} AND status <> 'deleted' AND "offersOffAt" IS NULL AND "minorSaidAt" IS NULL FOR UPDATE`;
      if (free.length === 0) return false;
      const taken = await tx.$executeRaw`
        INSERT INTO winbacks (kind, ref, user_id, tenant_id, arm, at)
        SELECT ${c.kind}, ${c.ref}, ${c.userId}, ${c.tenantId}, ${arm}, ${at}
        WHERE NOT EXISTS (SELECT 1 FROM winbacks w WHERE w.user_id = ${c.userId} AND w.at > ${new Date(at.getTime() - contracts.WINBACK_REST_MS)})
        ON CONFLICT DO NOTHING`;
      if (taken === 0) return false;
      if (arm === 'sent') await notify(tx, c.userId, input.inbox.type, input.inbox.data);
      return true;
    });
  }

  async function emailed(kind: string, ref: string, at: Date): Promise<void> {
    await db.winback.updateMany({ where: { kind, ref }, data: { emailedAt: at } });
  }

  /** When W-01 began: the first message a real player was due. */
  async function first(): Promise<Date | null> {
    return (await db.winback.aggregate({ where: { user: { isSynthetic: false } }, _min: { at: true } }))._min.at;
  }

  /**
   * W-01, one row per player: from the first message they were due since `since`, what they paid (less
   * what was taken back) and whether they opened the homepage in the 14 days after. Only players whose
   * 14 days are over.
   */
  async function halves(input: { since: Date; now: Date }): Promise<WinbackHalfRow[]> {
    const ms = contracts.WINBACK_READ_MS;
    return db.$queryRaw<WinbackHalfRow[]>`
      WITH mine AS (
        SELECT DISTINCT ON (w.user_id) w.user_id, w.arm, w.at, w.at + ${ms} * interval '1 millisecond' AS until
        FROM winbacks w WHERE w.at >= ${input.since} AND ${realPlayer('w.user_id')} ORDER BY w.user_id, w.at
      )
      SELECT m.arm,
        coalesce((SELECT sum(e.amount_cents) FROM money_events e WHERE e.user_id = m.user_id AND e.currency = 'usd' AND e.at >= m.at AND e.at < m.until), 0)::int AS cents,
        EXISTS (SELECT 1 FROM decisions d WHERE d.user_id = m.user_id AND d.created_at >= m.at AND d.created_at < m.until) AS back
      FROM mine m WHERE m.until <= ${input.now} ORDER BY m.user_id`;
  }

  async function purge(before: Date): Promise<number> {
    return (await db.winback.deleteMany({ where: { at: { lt: before } } })).count;
  }

  return { due, claim, emailed, first, halves, purge };
}
