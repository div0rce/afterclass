// @quad/db — randomized holdouts (docs/EXPERIMENTS.md): the exposures each arm had, and the registered
// read. First used by Quad Pulse (P-01, ADR-0022); offers bandit against rotation is O-01 (ADR-0023); the name
// pre-screen against the human-only queue is U-01 (docs/UCOMPUTE.md §2a). Every write names the player's campus; every count
// leaves load-test accounts out.
import { realPlayer, type Db } from './shared.js';

export interface NewExposure {
  readonly experiment: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly arm: string;
  readonly zeroCharges: boolean;
  /** U-01: the name's report target ("player" or "guild" and its id); a null id means the name was refused. */
  readonly target?: { readonly type: string; readonly id: string | null };
  /** U-01: the pre-screen gave no usable answer (null in the human-only arm, which asks nothing). */
  readonly fellBack?: boolean | null;
  readonly now: Date;
}

/**
 * One arm of U-01's read. Only reports about the name count: the automatic flag, and players' reports
 * with reason `name` (a report about what a player did is not about their name). "Upheld" is a report
 * staff resolved; a dismissal is a decision that the name was fine.
 */
export interface PrescreenArmRow {
  readonly arm: string;
  /** Names saved (passed the rules, and the pre-screen if the arm had it), each change of name once. */
  readonly saved: number;
  /** Names the pre-screen refused (prescreen arm only). Never saved, so never in `saved`. Guardrail. */
  readonly refused: number;
  /** Saved names the pre-screen gave no usable answer on (timeout, error): the rules decided alone. */
  readonly fellBack: number;
  /** Saved names with any report about the name (automatic or a player's) inside their window. */
  readonly queued: number;
  /** Saved names staff upheld a report about: the names the metric is read over. */
  readonly upheld: number;
  /** Median hours from the name being saved to the first upheld report about it. Null with none. */
  readonly medianHours: number | null;
  /** Saved names the pre-screen flagged (prescreen arm only). */
  readonly flagged: number;
  /** Of those, how many staff dismissed: names flagged for nothing. Guardrail. */
  readonly dismissedFlags: number;
  /** Saved names a player reported for their name, when staff had not already upheld the automatic flag before that report. */
  readonly wrongApprovals: number;
  /** Of the wrong approvals, how many had a player's name report staff upheld. Read beside. */
  readonly wrongUpheld: number;
}

/** How long after a name is saved a report about it still counts against it (U-01). */
const PRESCREEN_WINDOW_DAYS = 30;

/** One arm's read: players exposed, and how many came back within 24 hours. `zero`: only those exposed with no charge. */
export interface ArmReturn {
  readonly arm: string;
  readonly players: number;
  readonly returned: number;
  readonly zeroPlayers: number;
  readonly zeroReturned: number;
}

/** One arm of O-01's read. */
export interface OfferArmRow {
  readonly arm: string;
  readonly players: number;
  readonly closed: number;
  readonly acted: number;
  readonly d7Players: number;
  readonly d7Returned: number;
}

export function experiments(db: Db) {
  async function expose(input: NewExposure): Promise<void> {
    await db.experimentExposure.create({
      data: {
        experiment: input.experiment, tenantId: input.tenantId, userId: input.userId, arm: input.arm, zeroCharges: input.zeroCharges, createdAt: input.now,
        ...(input.target ? { targetType: input.target.type, targetId: input.target.id } : {}),
        ...(input.fellBack !== undefined ? { fellBack: input.fellBack } : {}),
      },
    });
  }

  /**
   * The registered read (P-01): per arm, each real player counts once, from their first exposure in the
   * window (their first exposure with no charge, for the `zero` columns). They returned when they came
   * back between `gapMs` and 24 hours after it: a signed-in homepage visit (a stored decision) or a
   * placement, at the same campus. Only exposures at least 24 hours old count, so every window is whole.
   */
  async function returns(input: { experiment: string; since: Date; now: Date; tenantId: string | null; gapMs: number; windowMs: number }): Promise<ArmReturn[]> {
    const until = new Date(input.now.getTime() - input.windowMs);
    const gap = `${input.gapMs} milliseconds`;
    const window = `${input.windowMs} milliseconds`;
    return db.$queryRaw<ArmReturn[]>`
      WITH firsts AS (
        SELECT x.arm, x.tenant_id, x.user_id, bool_or(x.zero_charges) AS zero,
          min(x.created_at) AS first_at, min(x.created_at) FILTER (WHERE x.zero_charges) AS zero_at
        FROM experiment_exposures x
        WHERE x.experiment = ${input.experiment} AND x.created_at <= ${until}
          AND (${input.tenantId}::text IS NULL OR x.tenant_id = ${input.tenantId}) AND ${realPlayer('x.user_id')}
        GROUP BY x.arm, x.tenant_id, x.user_id
        -- Each population is anchored on its own first exposure, never rebased onto the window: all players
        -- on their first exposure, the registered no-charge population on their first no-charge exposure.
        HAVING min(x.created_at) >= ${input.since} OR min(x.created_at) FILTER (WHERE x.zero_charges) >= ${input.since}
      ),
      came AS (
        SELECT f.*, f.first_at >= ${input.since} AS in_all, f.zero_at >= ${input.since} AS in_zero,
          EXISTS (SELECT 1 FROM decisions d WHERE d.user_id = f.user_id AND d.tenant_id = f.tenant_id
                    AND d.created_at > f.first_at + ${gap}::interval AND d.created_at <= f.first_at + ${window}::interval)
          OR EXISTS (SELECT 1 FROM pixel_events e WHERE e.user_id = f.user_id AND e.tenant_id = f.tenant_id AND e.type = 'PixelPlaced'
                    AND e.created_at > f.first_at + ${gap}::interval AND e.created_at <= f.first_at + ${window}::interval) AS back,
          f.zero_at IS NOT NULL AND (
            EXISTS (SELECT 1 FROM decisions d WHERE d.user_id = f.user_id AND d.tenant_id = f.tenant_id
                      AND d.created_at > f.zero_at + ${gap}::interval AND d.created_at <= f.zero_at + ${window}::interval)
            OR EXISTS (SELECT 1 FROM pixel_events e WHERE e.user_id = f.user_id AND e.tenant_id = f.tenant_id AND e.type = 'PixelPlaced'
                      AND e.created_at > f.zero_at + ${gap}::interval AND e.created_at <= f.zero_at + ${window}::interval)) AS zero_back
        FROM firsts f
      )
      SELECT arm, count(*) FILTER (WHERE in_all)::int AS players, count(*) FILTER (WHERE in_all AND back)::int AS returned,
        count(*) FILTER (WHERE in_zero)::int AS "zeroPlayers", count(*) FILTER (WHERE in_zero AND zero_back)::int AS "zeroReturned"
      FROM came GROUP BY arm ORDER BY arm`;
  }

  /**
   * O-01's read (ADR-0023, docs/EXPERIMENTS.md): per arm, real players shown an offer while enrolled; the
   * player-days with an offer decision made under that arm's policy and closed, and how many had one
   * followed (the registered metric; a player-day, not a decision, so reloads are not independent trials); and day 7 return: each player first exposed in the window once, from the UTC day of their first exposure (over all their exposures, never rebased onto the window), counted when a
   * `game_days` row exists exactly 7 days later, only once that day has ended (as G-01 counts D7). Nothing after `now` counts: the judge gives a read's own date, however late it runs.
   */
  async function offerRead(input: { experiment: string; since: Date; now: Date; tenantId: string | null; policies: Readonly<Record<string, string>> }): Promise<OfferArmRow[]> {
    const arms = Object.keys(input.policies);
    const policies = arms.map((a) => input.policies[a] as string);
    return db.$queryRaw<OfferArmRow[]>`
      WITH arms AS (SELECT * FROM unnest(${arms}::text[], ${policies}::text[]) AS t(arm, policy)),
      firsts AS (
        SELECT x.arm, x.tenant_id, x.user_id, min(x.created_at)::date AS first_day
        FROM experiment_exposures x
        WHERE x.experiment = ${input.experiment} AND x.created_at <= ${input.now}
          AND (${input.tenantId}::text IS NULL OR x.tenant_id = ${input.tenantId}) AND ${realPlayer('x.user_id')}
        GROUP BY x.arm, x.tenant_id, x.user_id
        -- The cohort is players first exposed in the window; their first day is never rebased onto it.
        HAVING min(x.created_at) >= ${input.since}
      ),
      player_days AS (
        SELECT a.arm, d.tenant_id, d.user_id, d.created_at::date AS day, bool_or(d.outcome = 'acted') AS acted
        FROM arms a JOIN decisions d ON d.policy = a.policy AND d.outcome IS NOT NULL AND d.outcome_at <= ${input.now} AND d.created_at >= ${input.since} AND d.created_at <= ${input.now}
          AND (${input.tenantId}::text IS NULL OR d.tenant_id = ${input.tenantId}) AND ${realPlayer('d.user_id')}
        GROUP BY a.arm, d.tenant_id, d.user_id, day
      ),
      decided AS (
        SELECT arm, count(*)::int AS closed, count(*) FILTER (WHERE acted)::int AS acted FROM player_days GROUP BY arm
      ),
      d7 AS (
        SELECT f.arm, count(*)::int AS players,
          count(*) FILTER (WHERE f.first_day + 7 < ${input.now}::date)::int AS d7_players,
          count(*) FILTER (WHERE f.first_day + 7 < ${input.now}::date AND EXISTS (
            SELECT 1 FROM game_days g WHERE g.user_id = f.user_id AND g.tenant_id = f.tenant_id AND g.day = f.first_day + 7))::int AS d7_returned
        FROM firsts f GROUP BY f.arm
      )
      SELECT a.arm, coalesce(d7.players, 0) AS players, coalesce(decided.closed, 0) AS closed, coalesce(decided.acted, 0) AS acted,
        coalesce(d7.d7_players, 0) AS "d7Players", coalesce(d7.d7_returned, 0) AS "d7Returned"
      FROM arms a LEFT JOIN decided ON decided.arm = a.arm LEFT JOIN d7 ON d7.arm = a.arm
      WHERE coalesce(d7.players, 0) > 0 OR coalesce(decided.closed, 0) > 0
      ORDER BY a.arm`;
  }

  /**
   * U-01's read (docs/EXPERIMENTS.md, docs/UCOMPUTE.md §2a). Each exposure is one name chosen by a real
   * player; its window runs 30 days from when it was saved, or until the same player or guild changed
   * name again, whichever is first. Only names saved at least 30 days before `now` count, so every window
   * is whole. Reports are matched by target and campus, and only reports about the name count: the
   * automatic one the pre-screen filed (its note starts "Automatic pre-screen") and players' reports
   * with reason `name`. A decided report is never rewritten (report rounds, `staff.ts`), so each name's
   * report and decision times are its own. Decision times are `content_reports.resolved_at`.
   */
  async function prescreenRead(input: { experiment: string; since: Date; now: Date; tenantId: string | null }): Promise<PrescreenArmRow[]> {
    const until = new Date(input.now.getTime() - PRESCREEN_WINDOW_DAYS * 86_400_000);
    const window = `${PRESCREEN_WINDOW_DAYS} days`;
    const auto = 'Automatic pre-screen%';
    return db.$queryRaw<PrescreenArmRow[]>`
      WITH seq AS (
        SELECT x.*, lead(x.created_at) OVER (PARTITION BY x.target_type, x.target_id ORDER BY x.created_at, x.id) AS next_at
        FROM experiment_exposures x
        WHERE x.experiment = ${input.experiment} AND (${input.tenantId}::text IS NULL OR x.tenant_id = ${input.tenantId})
      ),
      names AS (
        SELECT s.id, s.arm, s.tenant_id, s.target_type, s.target_id, s.created_at AS at, coalesce(s.fell_back, false) AS fell_back,
          least(s.created_at + ${window}::interval, CASE WHEN s.target_id IS NULL THEN 'infinity'::timestamp ELSE coalesce(s.next_at, 'infinity'::timestamp) END) AS until
        FROM seq s
        WHERE s.created_at >= ${input.since} AND s.created_at <= ${until} AND ${realPlayer('s.user_id')}
      ),
      about AS (
        SELECT n.id AS name_id, r.status, r.created_at, r.resolved_at, coalesce(r.note LIKE ${auto}, false) AS auto
        FROM names n JOIN content_reports r ON r.tenant_id = n.tenant_id AND r.target_type = n.target_type AND r.target_id = n.target_id
          AND r.created_at >= n.at AND r.created_at < n.until AND (r.note LIKE ${auto} OR r.reason = 'name')
      ),
      judged AS (
        SELECT n.arm, n.at, n.fell_back,
          EXISTS (SELECT 1 FROM about a WHERE a.name_id = n.id) AS queued,
          (SELECT min(a.resolved_at) FROM about a WHERE a.name_id = n.id AND a.status = 'resolved') AS upheld_at,
          EXISTS (SELECT 1 FROM about a WHERE a.name_id = n.id AND a.auto) AS flagged,
          EXISTS (SELECT 1 FROM about a WHERE a.name_id = n.id AND a.auto AND a.status = 'dismissed') AS dismissed_flag,
          -- A player's name report counts against the arm unless staff had upheld the automatic flag before it was filed.
          EXISTS (SELECT 1 FROM about p WHERE p.name_id = n.id AND NOT p.auto
                    AND NOT EXISTS (SELECT 1 FROM about a WHERE a.name_id = n.id AND a.auto AND a.status = 'resolved' AND a.resolved_at <= p.created_at)) AS wrong,
          EXISTS (SELECT 1 FROM about p WHERE p.name_id = n.id AND NOT p.auto AND p.status = 'resolved'
                    AND NOT EXISTS (SELECT 1 FROM about a WHERE a.name_id = n.id AND a.auto AND a.status = 'resolved' AND a.resolved_at <= p.created_at)) AS wrong_upheld
        FROM names n WHERE n.target_id IS NOT NULL
      ),
      refusals AS (SELECT arm, count(*)::int AS refused FROM names WHERE target_id IS NULL GROUP BY arm),
      saved AS (
        SELECT arm, count(*)::int AS saved, count(*) FILTER (WHERE fell_back)::int AS "fellBack", count(*) FILTER (WHERE queued)::int AS queued,
          count(upheld_at)::int AS upheld,
          (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM upheld_at - at) / 3600))::float8 AS "medianHours",
          count(*) FILTER (WHERE flagged)::int AS flagged, count(*) FILTER (WHERE dismissed_flag)::int AS "dismissedFlags",
          count(*) FILTER (WHERE wrong)::int AS "wrongApprovals", count(*) FILTER (WHERE wrong_upheld)::int AS "wrongUpheld"
        FROM judged GROUP BY arm
      )
      SELECT coalesce(s.arm, f.arm) AS arm, coalesce(s.saved, 0) AS saved, coalesce(f.refused, 0) AS refused, coalesce(s."fellBack", 0) AS "fellBack",
        coalesce(s.queued, 0) AS queued, coalesce(s.upheld, 0) AS upheld, s."medianHours", coalesce(s.flagged, 0) AS flagged,
        coalesce(s."dismissedFlags", 0) AS "dismissedFlags", coalesce(s."wrongApprovals", 0) AS "wrongApprovals", coalesce(s."wrongUpheld", 0) AS "wrongUpheld"
      FROM saved s FULL JOIN refusals f ON f.arm = s.arm
      ORDER BY 1`;
  }

  /** Exposures are deleted `keepBefore` (90 days after they were written, docs/PRIVACY.md). */
  async function purge(keepBefore: Date): Promise<number> {
    return (await db.experimentExposure.deleteMany({ where: { createdAt: { lt: keepBefore } } })).count;
  }

  return { expose, returns, offerRead, prescreenRead, purge };
}
