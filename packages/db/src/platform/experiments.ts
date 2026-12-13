// @quad/db — randomized holdouts (docs/EXPERIMENTS.md): the exposures each arm had, and the registered
// read. First used by Quad Pulse (P-01, ADR-0022); offers bandit against rotation is O-01 (ADR-0023). Every write names the player's campus; every count
// leaves load-test accounts out.
import { realPlayer, type Db } from './shared.js';

export interface NewExposure {
  readonly experiment: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly arm: string;
  readonly zeroCharges: boolean;
  readonly now: Date;
}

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
      data: { experiment: input.experiment, tenantId: input.tenantId, userId: input.userId, arm: input.arm, zeroCharges: input.zeroCharges, createdAt: input.now },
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
   * `game_days` row exists exactly 7 days later, only once that day has ended (as G-01 counts D7).
   */
  async function offerRead(input: { experiment: string; since: Date; now: Date; tenantId: string | null; policies: Readonly<Record<string, string>> }): Promise<OfferArmRow[]> {
    const arms = Object.keys(input.policies);
    const policies = arms.map((a) => input.policies[a] as string);
    return db.$queryRaw<OfferArmRow[]>`
      WITH arms AS (SELECT * FROM unnest(${arms}::text[], ${policies}::text[]) AS t(arm, policy)),
      firsts AS (
        SELECT x.arm, x.tenant_id, x.user_id, min(x.created_at)::date AS first_day
        FROM experiment_exposures x
        WHERE x.experiment = ${input.experiment}
          AND (${input.tenantId}::text IS NULL OR x.tenant_id = ${input.tenantId}) AND ${realPlayer('x.user_id')}
        GROUP BY x.arm, x.tenant_id, x.user_id
        -- The cohort is players first exposed in the window; their first day is never rebased onto it.
        HAVING min(x.created_at) >= ${input.since}
      ),
      player_days AS (
        SELECT a.arm, d.tenant_id, d.user_id, d.created_at::date AS day, bool_or(d.outcome = 'acted') AS acted
        FROM arms a JOIN decisions d ON d.policy = a.policy AND d.outcome IS NOT NULL AND d.created_at >= ${input.since}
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

  /** Exposures are deleted `keepBefore` (90 days after they were written, docs/PRIVACY.md). */
  async function purge(keepBefore: Date): Promise<number> {
    return (await db.experimentExposure.deleteMany({ where: { createdAt: { lt: keepBefore } } })).count;
  }

  return { expose, returns, offerRead, purge };
}
