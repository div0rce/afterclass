// @quad/db — what the brain reads (ADR-0045): what a campus's adult players did after each homepage
// card, the little it knows about the player in front of it, and the staff read. It learns only from
// players who had confirmed they are 18 or older by the time the card was chosen (ADR-0023 §2.4), never
// from load-test accounts, and every count is a player-day, so nobody counts twice by reloading.
//
// "By the time the card was chosen" is read from the decision: only a known adult is ever thought about,
// so a stored thought says so. `adultAttestedAt` cannot: every checkout writes it again.
import { honestPlayer, realPlayer, type Db } from './shared.js';

/** The counts and facts as `@quad/core` takes them (platform/brain.ts says what each one means). */
export interface BrainCountRow {
  readonly situation: string;
  readonly action: string;
  readonly days: number;
  readonly followed: number;
  readonly back: number;
  readonly payments: number;
  readonly cents: number;
}
export interface BrainLearnedRow {
  readonly counts: readonly BrainCountRow[];
  readonly visitDays: number;
  readonly visitCents: number;
}
export interface BrainPlayerRow {
  readonly here: number;
  readonly possible: number;
  readonly ignored: number;
  readonly paidLately: boolean;
}
export interface BrainArmRow {
  readonly arm: 'brain' | 'rules';
  readonly players: number;
  readonly visitDays: number;
  readonly cents: number;
}

const DAY_MS = 86_400_000;
const startOfDay = (at: Date): Date => new Date(Math.floor(at.getTime() / DAY_MS) * DAY_MS);
const daysFrom = (at: Date, days: number): Date => new Date(at.getTime() + days * DAY_MS);

export function brain(db: Db) {
  /**
   * Per move and situation, the closed player-days at a campus (null: every campus). A day counts once
   * the day after it has ended, so "came back" is never read early, and only when there was more than
   * one eligible option: a card nothing else could have replaced says nothing about choosing it. A
   * payment belongs to the last matching offer in the 24 hours before it, and one taken back is not counted. Payments
   * are counted in player-days too: several after one card are one paid day, worth all their cents.
   */
  async function learned(input: { tenantId: string | null; now: Date; days: number }): Promise<BrainLearnedRow> {
    const today = startOfDay(input.now);
    const since = daysFrom(today, -input.days);
    const until = daysFrom(today, -1);
    const rows = await db.$queryRaw<BrainCountRow[]>`
      WITH shown AS (
        SELECT d.id, d.user_id, d.action, d.outcome, d.created_at, d.created_at::date AS day,
          CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(d.candidates) c WHERE c->>'action' IN ('territory', 'play_quad') AND (c->>'eligible')::boolean)
            THEN 'play' ELSE 'quiet' END AS situation
        FROM decisions d JOIN "User" u ON u.id = d.user_id
        WHERE d.created_at >= ${since} AND d.created_at < ${until} AND d.surface = 'home'
          AND (${input.tenantId}::text IS NULL OR d.tenant_id = ${input.tenantId})
          AND d.thought IS NOT NULL AND u."adultAttestedAt" IS NOT NULL AND u."minorSaidAt" IS NULL AND NOT u."isSynthetic" AND ${honestPlayer('u.id')}
          AND (SELECT count(*) FROM jsonb_array_elements(d.candidates) c WHERE (c->>'eligible')::boolean) > 1
          -- When the brain chose, its own rules may have left one move of several eligible ones.
          AND (d.policy NOT LIKE 'brain-%' OR (d.thought->>'choices')::int > 1)
      ),
      player_days AS (
        SELECT situation, action, user_id, day, coalesce(bool_or(outcome = 'acted'), false) AS followed,
          EXISTS (SELECT 1 FROM decisions n WHERE n.user_id = shown.user_id AND n.created_at >= shown.day + 1 AND n.created_at < shown.day + 2)
          OR EXISTS (SELECT 1 FROM sittings s WHERE s.user_id = shown.user_id AND s.started_at >= shown.day + 1 AND s.started_at < shown.day + 2) AS back
        FROM shown GROUP BY situation, action, user_id, day
      ),
      paid AS (
        SELECT offer.situation, offer.action, count(DISTINCT (m.user_id, offer.day))::int AS payments, sum(m.amount_cents)::int AS cents
        FROM money_events m
        -- The last matching card of all, and only then whether it is one learned from: a payment after
        -- yesterday's card must not be credited to the card of the day before.
        CROSS JOIN LATERAL (
          SELECT d.id FROM decisions d
          WHERE d.user_id = m.user_id AND d.surface = 'home' AND d.action = m.decision_action AND d.created_at <= m.at AND d.created_at >= m.at - interval '24 hours'
          ORDER BY d.created_at DESC, d.id DESC LIMIT 1
        ) last
        JOIN shown offer ON offer.id = last.id
        WHERE m.kind = 'paid' AND m.currency = 'usd' AND m.at >= ${since}
          AND NOT EXISTS (SELECT 1 FROM money_events r WHERE r.source = m.source AND r.ref = m.ref AND r.kind = 'reversed')
        GROUP BY offer.situation, offer.action
      )
      SELECT p.situation, p.action, count(*)::int AS days, (count(*) FILTER (WHERE p.followed))::int AS followed, (count(*) FILTER (WHERE p.back))::int AS back,
        coalesce(max(paid.payments), 0)::int AS payments, coalesce(max(paid.cents), 0)::int AS cents
      FROM player_days p LEFT JOIN paid ON paid.situation = p.situation AND paid.action = p.action
      GROUP BY p.situation, p.action ORDER BY p.situation, p.action`;
    const [whole] = await db.$queryRaw<Array<{ days: number; cents: number }>>`
      WITH known AS (
        SELECT d.user_id, min(d.created_at) AS first_at
        FROM decisions d JOIN "User" u ON u.id = d.user_id
        WHERE d.created_at >= ${since} AND d.created_at < ${until} AND (${input.tenantId}::text IS NULL OR d.tenant_id = ${input.tenantId})
          AND d.thought IS NOT NULL AND u."adultAttestedAt" IS NOT NULL AND u."minorSaidAt" IS NULL AND NOT u."isSynthetic" AND ${honestPlayer('u.id')}
        GROUP BY d.user_id
      ),
      here AS (
        SELECT k.user_id, d.created_at::date AS day FROM known k JOIN decisions d ON d.user_id = k.user_id AND d.created_at >= k.first_at
        WHERE d.created_at < ${until} AND (${input.tenantId}::text IS NULL OR d.tenant_id = ${input.tenantId})
        UNION
        SELECT k.user_id, s.started_at::date FROM known k JOIN sittings s ON s.user_id = k.user_id AND s.started_at >= k.first_at
        WHERE s.started_at < ${until} AND (${input.tenantId}::text IS NULL OR s.tenant_id = ${input.tenantId})
      )
      SELECT (SELECT count(*) FROM here)::int AS days,
        (SELECT coalesce(sum(m.amount_cents), 0) FROM known k JOIN money_events m ON m.user_id = k.user_id AND m.at >= k.first_at
         WHERE m.kind = 'paid' AND m.currency = 'usd' AND m.at < ${until} AND (${input.tenantId}::text IS NULL OR m.tenant_id = ${input.tenantId})
           AND NOT EXISTS (SELECT 1 FROM money_events r WHERE r.source = m.source AND r.ref = m.ref AND r.kind = 'reversed'))::int AS cents`;
    return { counts: rows, visitDays: whole?.days ?? 0, visitCents: whole?.cents ?? 0 };
  }

  /** The player in front of it, over the days before today (UTC): how often they were here, offers passed over, a payment this week. */
  async function player(input: { userId: string; now: Date; days: number; restDays: number }): Promise<BrainPlayerRow> {
    const today = startOfDay(input.now);
    const since = daysFrom(today, -input.days);
    const rest = daysFrom(today, -input.restDays);
    const [row] = await db.$queryRaw<Array<{ here: number; joined: Date; ignored: number; paid: boolean }>>`
      SELECT u."createdAt" AS joined,
        (SELECT count(*) FROM (
          SELECT d.created_at::date AS day FROM decisions d WHERE d.user_id = u.id AND d.created_at >= ${since} AND d.created_at < ${today}
          UNION SELECT s.started_at::date FROM sittings s WHERE s.user_id = u.id AND s.started_at >= ${since} AND s.started_at < ${today}
        ) x)::int AS here,
        (SELECT count(*) FROM (
          SELECT d.created_at::date FROM decisions d
          WHERE d.user_id = u.id AND d.created_at >= ${rest} AND d.created_at < ${today} AND d.action IN ('sponsor_offer', 'plus_offer', 'store_offer')
          GROUP BY d.created_at::date HAVING NOT coalesce(bool_or(d.outcome = 'acted'), false)
        ) y)::int AS ignored,
        EXISTS (SELECT 1 FROM money_events m WHERE m.user_id = u.id AND m.kind = 'paid' AND m.at >= ${rest}) AS paid
      FROM "User" u WHERE u.id = ${input.userId}`;
    if (!row) return { here: 0, possible: 0, ignored: 0, paidLately: false };
    const possible = Math.min(input.days, Math.max(0, Math.round((today.getTime() - startOfDay(row.joined).getTime()) / DAY_MS)));
    return { here: Math.min(row.here, possible), possible, ignored: row.ignored, paidLately: row.paid };
  }

  /**
   * The staff read. Agreement is over the cards the rules chose while the brain only thought, and only
   * where it had a choice. The two halves are read over thoughts of one mode, so a watching week (where
   * the halves were treated alike) is never mixed with a live one. From a player's first such thought on,
   * a visit is any day here, on any page: a half that sends players straight to a game has not lost them.
   * Visits are counted from `visitsSince`, which must be inside the 30 days a sitting is kept: beyond them
   * only homepage visits would be left, and a half would be judged by which page its players open.
   * Only thoughts under `policies` count: the read names one set of rules, so an older set's are left out.
   */
  async function read(input: { tenantId: string | null; since: Date; visitsSince: Date; live: boolean; policies: readonly string[] }): Promise<{ differs: Array<{ shown: string; brain: string; decisions: number }>; arms: BrainArmRow[] }> {
    const [differs, arms] = await Promise.all([
      db.$queryRaw<Array<{ shown: string; brain: string; decisions: number }>>`
        SELECT d.action AS shown, d.thought->>'action' AS brain, count(*)::int AS decisions
        FROM decisions d
        WHERE d.created_at >= ${input.since} AND d.thought IS NOT NULL AND d.thought->>'policy' = ANY(${[...input.policies]}::text[]) AND (d.thought->>'choices')::int > 1 AND d.policy NOT LIKE 'brain-%'
          AND (${input.tenantId}::text IS NULL OR d.tenant_id = ${input.tenantId}) AND ${realPlayer('d.user_id')}
        GROUP BY 1, 2 ORDER BY 3 DESC, 1, 2`,
      db.$queryRaw<BrainArmRow[]>`
        WITH mine AS (
          SELECT d.thought->>'arm' AS arm, d.user_id, min(d.created_at) AS first_at
          FROM decisions d
          WHERE d.created_at >= ${input.since} AND d.thought IS NOT NULL AND d.thought->>'policy' = ANY(${[...input.policies]}::text[]) AND (d.thought->>'live')::boolean = ${input.live}
            AND (${input.tenantId}::text IS NULL OR d.tenant_id = ${input.tenantId}) AND ${realPlayer('d.user_id')}
          GROUP BY 1, 2
        )
        SELECT arm, count(*)::int AS players,
          sum((SELECT count(*) FROM (
            SELECT d.created_at::date FROM decisions d
            WHERE d.user_id = mine.user_id AND d.created_at >= greatest(mine.first_at, ${input.visitsSince}) AND (${input.tenantId}::text IS NULL OR d.tenant_id = ${input.tenantId})
            UNION SELECT s.started_at::date FROM sittings s
            WHERE s.user_id = mine.user_id AND s.started_at >= greatest(mine.first_at, ${input.visitsSince}) AND (${input.tenantId}::text IS NULL OR s.tenant_id = ${input.tenantId})
          ) x))::int AS "visitDays",
          coalesce(sum((SELECT sum(m.amount_cents) FROM money_events m
            WHERE m.user_id = mine.user_id AND m.currency = 'usd' AND m.at >= mine.first_at AND (${input.tenantId}::text IS NULL OR m.tenant_id = ${input.tenantId}))), 0)::int AS cents
        FROM mine GROUP BY arm ORDER BY arm`,
    ]);
    return { differs, arms };
  }

  /**
   * C-01, one row per player from their first thought while it was choosing (never before `since`): what
   * they paid less what was taken back, and their days here on any page from `visitsSince` on. Nothing after
   * `until`, the read's own date, counts, however late it is taken.
   */
  async function halves(input: { since: Date; visitsSince: Date; until: Date }): Promise<Array<{ arm: 'brain' | 'rules'; cents: number; visits: number }>> {
    return db.$queryRaw`
      WITH mine AS (
        SELECT d.user_id, min(d.thought->>'arm') AS arm, min(d.created_at) AS first_at
        FROM decisions d
        WHERE d.created_at >= ${input.since} AND d.created_at <= ${input.until} AND d.thought IS NOT NULL AND (d.thought->>'live')::boolean AND ${realPlayer('d.user_id')}
        GROUP BY d.user_id
      )
      SELECT arm,
        coalesce((SELECT sum(m.amount_cents) FROM money_events m WHERE m.user_id = mine.user_id AND m.currency = 'usd' AND m.at >= mine.first_at AND m.at <= ${input.until}), 0)::int AS cents,
        (SELECT count(*) FROM (
          SELECT d.created_at::date FROM decisions d WHERE d.user_id = mine.user_id AND d.created_at >= greatest(mine.first_at, ${input.visitsSince}) AND d.created_at <= ${input.until}
          UNION SELECT s.started_at::date FROM sittings s WHERE s.user_id = mine.user_id AND s.started_at >= greatest(mine.first_at, ${input.visitsSince}) AND s.started_at <= ${input.until}
        ) x)::int AS visits
      FROM mine ORDER BY mine.user_id`;
  }

  /**
   * What it said would happen and what did, over closed days: for each player-day, the last card shown,
   * if its thought carries a forecast for that move. Paid means a payment tied to that card in the ledger's way.
   */
  async function forecasts(input: { now: Date; days: number }): Promise<Array<{ what: 'back' | 'paid'; p: number; days: number; hits: number }>> {
    const today = startOfDay(input.now);
    return db.$queryRaw`
      WITH last AS (
        SELECT DISTINCT ON (d.user_id, d.created_at::date) d.id, d.user_id, d.action, d.created_at, d.created_at::date AS day, d.thought
        FROM decisions d
        WHERE d.created_at >= ${daysFrom(today, -input.days)} AND d.created_at < ${daysFrom(today, -1)} AND d.surface = 'home' AND d.thought IS NOT NULL AND ${realPlayer('d.user_id')}
        ORDER BY d.user_id, d.created_at::date, d.created_at DESC, d.id DESC
      ),
      said AS (SELECT l.*, (m->>'back')::float8 AS back, (m->>'paid')::float8 AS paid FROM last l CROSS JOIN LATERAL jsonb_array_elements(l.thought->'moves') m WHERE m->>'action' = l.action),
      met AS (
        SELECT 'back' AS what, round(s.back::numeric, 2)::float8 AS p,
          EXISTS (SELECT 1 FROM decisions n WHERE n.user_id = s.user_id AND n.created_at >= s.day + 1 AND n.created_at < s.day + 2)
          OR EXISTS (SELECT 1 FROM sittings v WHERE v.user_id = s.user_id AND v.started_at >= s.day + 1 AND v.started_at < s.day + 2) AS hit
        FROM said s WHERE s.back IS NOT NULL
        UNION ALL
        SELECT 'paid', round(s.paid::numeric, 3)::float8,
          EXISTS (SELECT 1 FROM money_events m WHERE m.user_id = s.user_id AND m.kind = 'paid' AND m.decision_action = s.action AND m.at >= s.created_at AND m.at <= s.created_at + interval '24 hours'
            AND NOT EXISTS (SELECT 1 FROM money_events r WHERE r.source = m.source AND r.ref = m.ref AND r.kind = 'reversed')
            AND NOT EXISTS (SELECT 1 FROM decisions n WHERE n.user_id = s.user_id AND n.action = s.action AND n.created_at > s.created_at AND n.created_at <= m.at))
        FROM said s WHERE s.paid IS NOT NULL
      )
      SELECT what, p, count(*)::int AS days, (count(*) FILTER (WHERE hit))::int AS hits FROM met GROUP BY what, p ORDER BY what, p`;
  }

  return { learned, player, read, halves, forecasts };
}

export type BrainRepository = ReturnType<typeof brain>;
