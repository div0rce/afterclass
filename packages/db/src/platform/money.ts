// @quad/db — the money ledger (ADR-0033, docs/PAYMENTS.md §15). One event per payment received or
// taken back, posted in sets from the records the Stripe webhook keeps: a paid store purchase, a
// purchase taken back, a paid shop invoice, and each paid period of a player's or a shop's plan.
// Posting is one INSERT ... SELECT per source and can run any number of times: an event's
// (source, kind, ref) is unique. Load-test accounts post nothing.
import { platform as contracts, type platform } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import { realPlayer, type Db } from './shared.js';

export interface MoneyRepository {
  /** Post every payment on record that has no event yet. Returns how many events were written. */
  post(now: Date): Promise<number>;
  /** Totals of events at or after `since` (and before `until`): one campus, or (null) all. */
  totals(since: Date, tenantId: string | null, until?: Date): Promise<platform.MoneyTotalRow[]>;
  /** Payments on record with no event, and events whose record no longer says so: one campus, or (null) all. */
  audit(now: Date, tenantId: string | null): Promise<platform.MoneyAudit>;
}

const WINDOW = Prisma.sql`interval '24 hours'`;

/**
 * What the records say was paid or taken back, as rows shaped like events. A renewed subscription's
 * period counts once it began MONEY_SETTLE_MS ago and the subscription is still active: at a renewal
 * Stripe moves the period on before it has taken the payment, and a payment that fails turns the
 * status past_due inside that time. A subscription's first period (its record was made after the
 * period began) does not wait: it is only active once paid. A shop plan's period counts as soon as
 * Stripe has said it is paid (live_until has reached period_end); its record keeps the end of the
 * period, so its start is one interval before.
 */
const expected = (now: Date): Prisma.Sql => {
  const settled = new Date(now.getTime() - contracts.MONEY_SETTLE_MS);
  return Prisma.sql`
  SELECT 'plus' AS source, 'paid' AS kind, s.id || ':' || extract(epoch FROM s.current_period_start)::bigint AS ref,
         s.amount_cents AS amount_cents, s.currency, s.current_period_start AS at, s.current_period_start AS paid_at, s.user_id, NULL::text AS sponsor_id,
         (SELECT m."tenantId" FROM "Membership" m WHERE m."userId" = s.user_id ORDER BY m."tenantId" LIMIT 1) AS tenant_id
  FROM plus_subscriptions s
  WHERE s.status = 'active' AND s.amount_cents IS NOT NULL AND s.currency IS NOT NULL AND (s.current_period_start <= ${settled} OR s.created_at >= s.current_period_start) AND ${realPlayer('s.user_id')}
  UNION ALL
  SELECT 'store', 'paid', p.id, p.amount_cents, p.currency, p.paid_at, p.paid_at, p.user_id, NULL,
         (SELECT m."tenantId" FROM "Membership" m WHERE m."userId" = p.user_id ORDER BY m."tenantId" LIMIT 1)
  FROM catalogue_purchases p
  WHERE p.paid_at IS NOT NULL AND p.amount_cents IS NOT NULL AND p.currency IS NOT NULL AND ${realPlayer('p.user_id')}
  UNION ALL
  SELECT 'store', 'reversed', p.id, -p.amount_cents, p.currency, p.revoked_at, p.paid_at, p.user_id, NULL,
         (SELECT m."tenantId" FROM "Membership" m WHERE m."userId" = p.user_id ORDER BY m."tenantId" LIMIT 1)
  FROM catalogue_purchases p
  WHERE p.paid_at IS NOT NULL AND p.revoked_at IS NOT NULL AND p.amount_cents IS NOT NULL AND p.currency IS NOT NULL AND ${realPlayer('p.user_id')}
  UNION ALL
  SELECT 'shop_invoice', 'paid', i.id, i.amount_cents, i.currency, i.paid_at, i.paid_at, NULL, i.sponsor_id, i.tenant_id
  FROM sponsor_invoices i
  WHERE i.status = 'paid' AND i.paid_at IS NOT NULL
  UNION ALL
  SELECT 'shop_plan', 'paid', pl.id || ':' || extract(epoch FROM pl.period_end)::bigint, pl.amount_cents, pl.currency, pl.began, pl.began, NULL, pl.sponsor_id, pl.tenant_id
  FROM (SELECT *, (period_end - CASE "interval" WHEN 'year' THEN interval '1 year' ELSE interval '1 month' END)::timestamp(3) AS began FROM sponsor_plans) pl
  WHERE pl.status = 'active' AND pl.amount_cents IS NOT NULL AND pl.currency IS NOT NULL AND pl.period_end IS NOT NULL
    AND pl.live_until = pl.period_end`;
};

export function money(db: Db): MoneyRepository {
  async function post(now: Date): Promise<number> {
    // The offer the payer was last shown on the homepage card in the 24 hours before, if it was the
    // one that sells this (plus_offer for Afterclass+, store_offer for the store). Copied onto the
    // event, since the decision itself is deleted after 90 days. A payment taken back carries the
    // offer its payment followed, so what an offer earned is net of refunds: copied from the payment's
    // own event when that is already posted (its decision may be long deleted), looked up otherwise.
    // What is already posted is left out before the lookup; the unique key still settles a race.
    return db.$executeRaw`
      INSERT INTO money_events (id, source, kind, ref, amount_cents, currency, at, tenant_id, user_id, sponsor_id, decision_action, decision_policy, posted_at)
      SELECT gen_random_uuid()::text, e.source, e.kind, e.ref, e.amount_cents, e.currency, e.at, e.tenant_id, payer.id, e.sponsor_id,
             CASE WHEN pe.id IS NOT NULL THEN pe.decision_action ELSE d.action END, CASE WHEN pe.id IS NOT NULL THEN pe.decision_policy ELSE d.policy END, ${now}
      FROM (${expected(now)}) e
      LEFT JOIN "User" payer ON payer.id = e.user_id AND payer.status <> 'deleted'
      LEFT JOIN money_events pe ON e.kind = 'reversed' AND pe.source = e.source AND pe.kind = 'paid' AND pe.ref = e.ref
      LEFT JOIN LATERAL (
        SELECT dd.action, dd.policy FROM decisions dd
        WHERE dd.user_id = e.user_id AND dd.created_at <= e.paid_at AND dd.created_at > e.paid_at - ${WINDOW}
          AND dd.action = CASE e.source WHEN 'plus' THEN 'plus_offer' WHEN 'store' THEN 'store_offer' END
        ORDER BY dd.created_at DESC LIMIT 1) d ON pe.id IS NULL
      WHERE NOT EXISTS (SELECT 1 FROM money_events m WHERE m.source = e.source AND m.kind = e.kind AND m.ref = e.ref)
      ON CONFLICT (source, kind, ref) DO NOTHING`;
  }

  async function totals(since: Date, tenantId: string | null, until?: Date): Promise<platform.MoneyTotalRow[]> {
    return db.$queryRaw`
      SELECT source, currency, kind, sum(amount_cents)::float8 AS cents, count(*)::int AS events,
             coalesce(sum(amount_cents) FILTER (WHERE decision_action IS NOT NULL), 0)::float8 AS "offeredCents",
             (count(*) FILTER (WHERE decision_action IS NOT NULL))::int AS "offeredEvents"
      FROM money_events
      WHERE at >= ${since} ${until ? Prisma.sql`AND at < ${until}` : Prisma.empty} AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId})
      GROUP BY source, currency, kind`;
  }

  async function audit(now: Date, tenantId: string | null): Promise<platform.MoneyAudit> {
    // A subscription's earlier periods are no longer on its record, so only what can be checked is:
    // every payment now on record has its event, and no store or invoice event lacks its record.
    const [row] = await db.$queryRaw<Array<{ missing: number; extra: number }>>`
      WITH e AS (SELECT * FROM (${expected(now)}) x WHERE ${tenantId}::text IS NULL OR x.tenant_id = ${tenantId})
      SELECT
        (SELECT count(*) FROM e WHERE NOT EXISTS (SELECT 1 FROM money_events m WHERE m.source = e.source AND m.kind = e.kind AND m.ref = e.ref))::int AS missing,
        (SELECT count(*) FROM money_events m WHERE m.source IN ('store', 'shop_invoice') AND (${tenantId}::text IS NULL OR m.tenant_id = ${tenantId})
           AND NOT EXISTS (SELECT 1 FROM e WHERE e.source = m.source AND e.kind = m.kind AND e.ref = m.ref AND e.amount_cents = m.amount_cents))::int AS extra`;
    return row ?? { missing: 0, extra: 0 };
  }

  return { post, totals, audit };
}
