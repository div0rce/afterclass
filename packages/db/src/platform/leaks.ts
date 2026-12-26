// @quad/db — the leak finder's counts (ADR-0038, docs/PAYMENTS.md §16): payments that are failing, about
// to stop, or were started and never finished, from the records the Stripe webhook keeps. One read, no
// writes, totals only. Left out: load-test accounts, deleted and banned accounts, players who said they
// are under 18, and anything not in US dollars.
import { platform as contracts, type platform } from '@quad/core';
import type { Db } from './shared.js';

export interface LeaksRepository {
  /** `plusCents`: what Afterclass+ sells for now, for checkouts that never became a subscription. Null: unknown. */
  find(input: { now: Date; tenantId: string | null; plusCents: number | null }): Promise<platform.LeakRow[]>;
}

const DAY_MS = 86_400_000;

export function leaks(db: Db): LeaksRepository {
  async function find(input: { now: Date; tenantId: string | null; plusCents: number | null }): Promise<platform.LeakRow[]> {
    const { now, tenantId, plusCents } = input;
    const ago = (days: number): Date => new Date(now.getTime() - days * DAY_MS);
    const history = ago(contracts.LEAK_HISTORY_DAYS);
    return db.$queryRaw`
      WITH players AS (
        SELECT u.id, u."plusCheckoutAt" AS opened FROM "User" u
        WHERE NOT u."isSynthetic" AND u.status <> 'deleted' AND u."minorSaidAt" IS NULL
          AND (${tenantId}::text IS NULL OR EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m."tenantId" = ${tenantId}))
          AND NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m.status IN ('banned', 'deleted'))
      ),
      subs AS (
        SELECT s.id, s.user_id, s.status, s.current_period_end AS ends, s.cancel_at_period_end AS leaving, s.created_at,
          CASE WHEN s.currency = 'usd' THEN s.amount_cents END AS cents,
          s.status IN ('active', 'trialing', 'past_due', 'unpaid', 'paused') AS live
        FROM plus_subscriptions s JOIN players p ON p.id = s.user_id
        WHERE s.currency IS NULL OR s.currency = 'usd'
      ),
      -- One row per member who left: their last subscription, if none is live now.
      ended AS (
        SELECT DISTINCT ON (s.user_id) s.* FROM subs s
        WHERE s.status = 'canceled' AND NOT EXISTS (SELECT 1 FROM subs l WHERE l.user_id = s.user_id AND l.live)
        ORDER BY s.user_id, s.ends DESC, s.id
      ),
      -- One row per player and product left unpaid: the last time.
      unpaid AS (
        SELECT DISTINCT ON (c.user_id, c.product) c.user_id, c.product, c.created_at,
          EXISTS (SELECT 1 FROM catalogue_purchases l WHERE l.user_id = c.user_id AND l.product = c.product AND l.created_at > c.created_at AND l.paid_at IS NOT NULL) AS back,
          (SELECT l.amount_cents FROM catalogue_purchases l WHERE l.product = c.product AND l.paid_at IS NOT NULL AND l.currency = 'usd' ORDER BY l.paid_at DESC, l.id LIMIT 1) AS cents
        FROM catalogue_purchases c JOIN players p ON p.id = c.user_id
        WHERE c.status = 'expired' AND c.created_at >= ${history}
        ORDER BY c.user_id, c.product, c.created_at DESC, c.id
      ),
      shops AS (SELECT pl.*, CASE WHEN pl.currency = 'usd' THEN pl.amount_cents END AS cents FROM sponsor_plans pl
        WHERE (${tenantId}::text IS NULL OR pl.tenant_id = ${tenantId}) AND (pl.currency IS NULL OR pl.currency = 'usd')),
      found (id, cents) AS (
        SELECT 'plus_failing', cents FROM subs WHERE status = 'past_due'
        UNION ALL SELECT 'plus_leaving', cents FROM subs WHERE status IN ('active', 'trialing') AND leaving AND ends > ${now}
        UNION ALL SELECT 'plus_quiet', cents FROM subs s WHERE status = 'active' AND NOT leaving AND ends > ${now} AND created_at < ${ago(contracts.LEAK_QUIET_DAYS)}
          AND NOT EXISTS (SELECT 1 FROM sittings v WHERE v.user_id = s.user_id AND v.started_at >= ${ago(contracts.LEAK_QUIET_DAYS)})
          AND NOT EXISTS (SELECT 1 FROM decisions d WHERE d.user_id = s.user_id AND d.created_at >= ${ago(contracts.LEAK_QUIET_DAYS)})
        -- A member who left and opened a checkout again is this one, not the next.
        UNION ALL SELECT 'plus_unpaid', ${plusCents}::int FROM players p WHERE p.opened >= ${ago(contracts.LEAK_CHECKOUT_DAYS)} AND p.opened < ${ago(1)}
          AND NOT EXISTS (SELECT 1 FROM subs s WHERE s.user_id = p.id AND (s.live OR s.created_at >= p.opened))
        UNION ALL SELECT 'plus_ended', e.cents FROM ended e JOIN players p ON p.id = e.user_id WHERE e.ends >= ${ago(contracts.LEAK_ENDED_DAYS)} AND e.ends <= ${now}
          AND (p.opened IS NULL OR NOT (p.opened > e.ends AND p.opened >= ${ago(contracts.LEAK_CHECKOUT_DAYS)} AND p.opened < ${ago(1)}))
        UNION ALL SELECT 'store_unpaid', cents FROM unpaid WHERE NOT back AND created_at >= ${ago(contracts.LEAK_CHECKOUT_DAYS)}
        UNION ALL SELECT 'shop_failing', cents FROM shops WHERE status = 'past_due'
        UNION ALL SELECT 'shop_leaving', cents FROM shops WHERE status = 'active' AND cancel_at_period_end
        UNION ALL SELECT 'shop_unopened', cents FROM shops WHERE status = 'pending' AND created_at < ${ago(contracts.LEAK_UNOPENED_DAYS)}
        UNION ALL SELECT 'shop_overdue', i.amount_cents FROM sponsor_invoices i
          WHERE i.status IN ('open', 'uncollectible') AND i.currency = 'usd' AND i.sent_at + i.due_days * interval '1 day' < ${now} AND (${tenantId}::text IS NULL OR i.tenant_id = ${tenantId})
      ),
      -- What came back before: losses old enough that they are no longer a lead, so each has had its time.
      past (id, back) AS (
        SELECT 'store_unpaid', back FROM unpaid WHERE created_at < ${ago(contracts.LEAK_CHECKOUT_DAYS)}
        UNION ALL SELECT 'plus_ended', EXISTS (SELECT 1 FROM subs n WHERE n.user_id = s.user_id AND n.created_at > s.ends)
          FROM subs s WHERE s.status = 'canceled' AND s.ends >= ${history} AND s.ends < ${ago(contracts.LEAK_ENDED_DAYS)}
        -- These two leave no record of their own once they are over; the save and win back rows do (ADR-0039), message or not.
        UNION ALL SELECT CASE w.kind WHEN 'leaving' THEN 'plus_leaving' ELSE 'plus_unpaid' END,
            EXISTS (SELECT 1 FROM money_events m WHERE m.user_id = w.user_id AND m.source = 'plus' AND m.kind = 'paid' AND m.at >= w.at AND m.at < w.at + ${contracts.LEAK_CHECKOUT_DAYS} * interval '1 day')
          FROM winbacks w JOIN players p ON p.id = w.user_id WHERE w.kind IN ('leaving', 'unpaid') AND w.at >= ${history} AND w.at < ${ago(contracts.LEAK_CHECKOUT_DAYS)}
      )
      SELECT f.id, count(*)::int AS count, coalesce(sum(f.cents), 0)::float8 AS cents, (count(*) FILTER (WHERE f.cents IS NULL))::int AS unpriced,
        CASE WHEN f.id IN ('store_unpaid', 'plus_ended', 'plus_leaving', 'plus_unpaid') THEN (SELECT count(*)::int FROM past p WHERE p.id = f.id) END AS "pastLost",
        CASE WHEN f.id IN ('store_unpaid', 'plus_ended', 'plus_leaving', 'plus_unpaid') THEN (SELECT (count(*) FILTER (WHERE p.back))::int FROM past p WHERE p.id = f.id) END AS "pastBack"
      FROM found f GROUP BY f.id ORDER BY f.id`;
  }

  return { find };
}
