// @quad/db — the money board's own counts (ADR-0040): players and what they paid, by window, by feature and
// by homepage offer, and what the brain picked. Reads only, totals only. Load-test accounts are left out.
import { platform as contracts, type platform } from '@quad/core';
import { realPlayer, type Db } from './shared.js';

export interface BoardRepository {
  players(input: { since: Date; now: Date; tenantId: string | null }): Promise<platform.BoardPlayers>;
  /** `since` must be inside the 30 days a visit is kept. */
  features(input: { since: Date; now: Date; tenantId: string | null }): Promise<platform.BoardFeatureRow[]>;
  offers(input: { since: Date; now: Date; tenantId: string | null }): Promise<platform.BoardOfferRow[]>;
  offerMoney(input: { since: Date; now: Date; tenantId: string | null }): Promise<platform.BoardOfferMoneyRow[]>;
  picks(input: { since: Date; now: Date; tenantId: string | null }): Promise<platform.BoardPickRow[]>;
}

export function board(db: Db): BoardRepository {
  /** Who played, and what players paid net in US dollars. A payer need not have played: a renewal is still their money. */
  async function players({ since, now, tenantId }: Parameters<BoardRepository['players']>[0]): Promise<platform.BoardPlayers> {
    const [row] = await db.$queryRaw<platform.BoardPlayers[]>`
      SELECT
        (SELECT count(DISTINCT a.user_id) FROM active_days a WHERE a.day >= ${since}::date AND a.day <= ${now}::date AND (${tenantId}::text IS NULL OR a.tenant_id = ${tenantId}) AND ${realPlayer('a.user_id')})::int AS players,
        count(DISTINCT m.user_id) FILTER (WHERE m.kind = 'paid')::int AS payers,
        coalesce(sum(m.amount_cents), 0)::float8 AS cents
      FROM money_events m
      WHERE m.at >= ${since} AND m.at <= ${now} AND m.source IN ('plus', 'store') AND m.currency = 'usd' AND (${tenantId}::text IS NULL OR m.tenant_id = ${tenantId})`;
    return row ?? { players: 0, payers: 0, cents: 0 };
  }

  /** Each feature: the players who opened one of its pages, and everything those players paid in the same days. */
  async function features({ since, now, tenantId }: Parameters<BoardRepository['features']>[0]): Promise<platform.BoardFeatureRow[]> {
    const pages = Object.entries(contracts.BOARD_FEATURES).flatMap(([feature, f]) => f.surfaces.map((surface) => [feature, surface] as const));
    return db.$queryRaw<platform.BoardFeatureRow[]>`
      WITH pages AS (SELECT * FROM unnest(${pages.map((p) => p[0])}::text[], ${pages.map((p) => p[1] as string)}::text[]) AS t(feature, surface)),
      opened AS (
        SELECT DISTINCT p.feature, s.user_id
        FROM sittings s CROSS JOIN LATERAL unnest(s.reached) AS r(surface) JOIN pages p ON p.surface = r.surface
        WHERE s.started_at >= ${since} AND s.started_at <= ${now} AND s.user_id IS NOT NULL AND (${tenantId}::text IS NULL OR s.tenant_id = ${tenantId}) AND ${realPlayer('s.user_id')}
      ),
      paid AS (
        SELECT m.user_id, sum(m.amount_cents) AS cents, bool_or(m.kind = 'paid') AS payer FROM money_events m
        WHERE m.at >= ${since} AND m.at <= ${now} AND m.user_id IS NOT NULL AND m.currency = 'usd' AND (${tenantId}::text IS NULL OR m.tenant_id = ${tenantId})
        GROUP BY m.user_id
      )
      SELECT o.feature, count(*)::int AS players, (count(*) FILTER (WHERE p.payer))::int AS payers, coalesce(sum(p.cents), 0)::float8 AS cents
      FROM opened o LEFT JOIN paid p ON p.user_id = o.user_id GROUP BY o.feature ORDER BY o.feature`;
  }

  /** Each homepage offer in player-days, so reloading the page is not a second showing. */
  async function offers({ since, now, tenantId }: Parameters<BoardRepository['offers']>[0]): Promise<platform.BoardOfferRow[]> {
    return db.$queryRaw<platform.BoardOfferRow[]>`
      SELECT action, count(*)::int AS shown, (count(*) FILTER (WHERE followed))::int AS followed FROM (
        SELECT d.action, coalesce(bool_or(d.outcome = 'acted'), false) AS followed FROM decisions d
        WHERE d.created_at >= ${since} AND d.created_at <= ${now} AND d.action = ANY(${[...contracts.OFFER_ACTIONS]}::text[])
          AND (${tenantId}::text IS NULL OR d.tenant_id = ${tenantId}) AND ${realPlayer('d.user_id')}
        GROUP BY d.action, d.user_id, d.created_at::date
      ) days GROUP BY action ORDER BY action`;
  }

  async function offerMoney({ since, now, tenantId }: Parameters<BoardRepository['offerMoney']>[0]): Promise<platform.BoardOfferMoneyRow[]> {
    return db.$queryRaw<platform.BoardOfferMoneyRow[]>`
      SELECT decision_action AS action, (count(*) FILTER (WHERE kind = 'paid'))::int AS payments, sum(amount_cents)::float8 AS cents
      FROM money_events
      WHERE at >= ${since} AND at <= ${now} AND decision_action IS NOT NULL AND currency = 'usd' AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId})
      GROUP BY decision_action ORDER BY decision_action`;
  }

  /** The brain's own pick on every card where it had a choice, whoever chose what was shown. */
  async function picks({ since, now, tenantId }: Parameters<BoardRepository['picks']>[0]): Promise<platform.BoardPickRow[]> {
    return db.$queryRaw<platform.BoardPickRow[]>`
      WITH thought AS (
        SELECT d.action AS shown, d.outcome, d.thought->>'action' AS pick, coalesce((d.thought->>'explored')::boolean, false) AS random, d.thought->'moves' AS moves
        FROM decisions d
        WHERE d.created_at >= ${since} AND d.created_at <= ${now} AND d.thought IS NOT NULL AND (d.thought->>'choices')::int > 1
          AND (${tenantId}::text IS NULL OR d.tenant_id = ${tenantId}) AND ${realPlayer('d.user_id')}
      )
      SELECT t.pick AS action, count(*)::int AS cards, (count(*) FILTER (WHERE t.random))::int AS random,
        (count(*) FILTER (WHERE t.shown = t.pick))::int AS shown, (count(*) FILTER (WHERE t.shown = t.pick AND t.outcome = 'acted'))::int AS followed,
        (avg((mine.m->>'today')::float8) FILTER (WHERE NOT t.random))::float8 AS today,
        (avg((mine.m->>'later')::float8) FILTER (WHERE NOT t.random))::float8 AS later,
        (avg((other.m->>'today')::float8 + (other.m->>'later')::float8) FILTER (WHERE NOT t.random))::float8 AS next
      FROM thought t
        LEFT JOIN LATERAL (SELECT e.m FROM jsonb_array_elements(t.moves) AS e(m) WHERE e.m->>'action' = t.pick LIMIT 1) mine ON true
        LEFT JOIN LATERAL (SELECT e.m FROM jsonb_array_elements(t.moves) AS e(m) WHERE e.m->>'action' <> t.pick AND e.m->>'dropped' IS NULL ORDER BY (e.m->>'score')::float8 DESC LIMIT 1) other ON true
      GROUP BY t.pick ORDER BY cards DESC, t.pick`;
  }

  return { players, features, offers, offerMoney, picks };
}
