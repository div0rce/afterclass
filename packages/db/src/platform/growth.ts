// @quad/db — growth measurement (docs/ANALYTICS.md §13): counts that name nobody, the campaign tags
// an account arrived with, and the per-account facts the staff Growth report is computed from. Every
// funnel read goes through the ops_* views, the same ones the read-only Ops MCP's login role can see.
// Active days read their table: counting distinct players needs a player key, which no view carries.
import { platform } from '@quad/core';
import { realPlayer, type Db } from './shared.js';

/** One account in a growth report: when it signed up, how it arrived, and whether it played. */
export interface SignupRow {
  readonly tenantId: string;
  readonly createdAt: Date;
  readonly source: string | null;
  readonly campaign: string | null;
  /** Created through an invite link and credited to an inviter. */
  readonly referred: boolean;
  readonly firstPlayAt: Date | null;
  /** Which of days 1, 7 and 30 after the sign-up day (UTC) the account played on. */
  readonly returned: readonly number[];
}

export interface CounterRow {
  readonly metric: string;
  /** A visit's tags; null for an invite open, whose key (a code) the view leaves out. */
  readonly key: string | null;
  readonly n: number;
}

/** One day's counter, from the `ops_daily_counters` view: no invite code, only how many links. */
export interface DailyCounterRow extends CounterRow {
  readonly day: string;
  readonly tenantId: string;
  readonly links: number;
}

/** The media kit's raw counts (`platform.MediaKitCounts` in @quad/core), before the small-number floor. */
export interface MediaKitCounts {
  readonly players: number;
  readonly weeklyActives: number;
  readonly playDays: number;
  readonly slotViews: number;
  readonly slotClicks: number;
}

export function growth(db: Db) {
  /** Add one to a counter. One statement, so counts landing together add up. */
  async function count(day: string, tenantId: string, metric: string, key: string): Promise<void> {
    await db.$executeRaw`
      INSERT INTO daily_counters (day, tenant_id, metric, key, n) VALUES (${day}::date, ${tenantId}, ${metric}, ${key}, 1)
      ON CONFLICT (day, tenant_id, metric, key) DO UPDATE SET n = daily_counters.n + 1`;
  }

  /** A player shared their invite link: one more for the surface, at their campus. Who shared is not
   *  kept, and a synthetic load-test account adds nothing. */
  async function countShare(day: string, userId: string, tenantId: string, surface: string): Promise<void> {
    await db.$executeRaw`
      INSERT INTO daily_counters (day, tenant_id, metric, key, n)
      SELECT ${day}::date, ${tenantId}, 'share', ${surface}, 1 WHERE EXISTS (SELECT 1 FROM "User" WHERE id = ${userId} AND NOT "isSynthetic")
      ON CONFLICT (day, tenant_id, metric, key) DO UPDATE SET n = daily_counters.n + 1`;
  }

  /**
   * One more view of a page or card (ANALYTICS.md §13.1). Signed out: no campus. Signed in: the
   * player's campus, and nothing for a synthetic load-test account. The player is never stored.
   */
  async function countView(day: string, userId: string | null, tenantId: string, surface: string): Promise<void> {
    if (userId === null) return count(day, '', platform.SURFACE_VIEW_METRIC, surface);
    await db.$executeRaw`
      INSERT INTO daily_counters (day, tenant_id, metric, key, n)
      SELECT ${day}::date, ${tenantId}, ${platform.SURFACE_VIEW_METRIC}, ${surface}, 1 WHERE EXISTS (SELECT 1 FROM "User" WHERE id = ${userId} AND NOT "isSynthetic")
      ON CONFLICT (day, tenant_id, metric, key) DO UPDATE SET n = daily_counters.n + 1`;
  }

  /** The campus of the account an invite code belongs to; null for an unknown code. */
  async function campusOfCode(code: string): Promise<string | null> {
    const owner = await db.user.findUnique({ where: { referralCode: code }, select: { memberships: { select: { tenantId: true }, orderBy: { createdAt: 'asc' }, take: 1 } } });
    return owner?.memberships[0]?.tenantId ?? null;
  }

  /** Saved once, on the account the sign-in created; an account that has tags keeps them. */
  async function setSource(userId: string, tags: { source: string; medium?: string; campaign?: string }): Promise<void> {
    await db.user.updateMany({
      where: { id: userId, signupSource: null },
      data: { signupSource: tags.source, signupMedium: tags.medium ?? null, signupCampaign: tags.campaign ?? null },
    });
  }

  /** Counters summed from `since` (a UTC day), for one campus or (null) every campus. */
  async function counters(since: string, tenantId: string | null): Promise<CounterRow[]> {
    return db.$queryRaw<CounterRow[]>`
      SELECT metric, key, sum(n)::int AS n FROM ops_daily_counters
      WHERE day >= ${since}::date AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId})
      GROUP BY metric, key`;
  }

  /** Each day's counters from `since`, newest first, optionally one campus and one metric. */
  async function daily(since: string, tenantId: string | null, metric: string | null): Promise<DailyCounterRow[]> {
    return db.$queryRaw<DailyCounterRow[]>`
      SELECT to_char(day, 'YYYY-MM-DD') AS day, tenant_id AS "tenantId", metric, key, n, links FROM ops_daily_counters
      WHERE day >= ${since}::date AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId}) AND (${metric}::text IS NULL OR metric = ${metric})
      ORDER BY day DESC, tenant_id, metric, key NULLS FIRST`;
  }

  /**
   * Every account created since `since`, for one campus or (null) every campus, from the
   * `ops_signups` view (its migration says how each column is made). "User"."createdAt" holds UTC
   * without a zone, so its ::date is the UTC day; game_days.day is a UTC day too.
   * ponytail: one row per account, fine to ~100k sign-ups in a window; aggregate in SQL past that.
   */
  async function signups(since: string, tenantId: string | null): Promise<SignupRow[]> {
    return db.$queryRaw<SignupRow[]>`
      SELECT tenant_id AS "tenantId", created_at AS "createdAt", source, campaign, referred, first_play_at AS "firstPlayAt", returned
      FROM ops_signups
      WHERE created_at >= ${since}::date AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId})`;
  }

  /**
   * Days with a play from `since` (a campus day), for one campus or (null) every campus, load-test
   * accounts left out (docs/ANALYTICS.md §13.5). `player` is an account id: it stays in the API, which
   * only counts distinct ones, and never reaches the report.
   * ponytail: one row per player-day in the window, fine to ~100k; count in SQL past that.
   */
  async function activeDays(since: string, tenantId: string | null): Promise<Array<{ player: string; day: string; firstAt: Date; lastAt: Date }>> {
    return db.$queryRaw`
      SELECT user_id AS player, to_char(day, 'YYYY-MM-DD') AS day, first_at AS "firstAt", last_at AS "lastAt"
      FROM active_days
      WHERE day >= ${since}::date AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId}) AND ${realPlayer('user_id')}`;
  }

  async function campuses(): Promise<Array<{ id: string; title: string }>> {
    return db.$queryRaw<Array<{ id: string; title: string }>>`SELECT id, title FROM ops_campuses ORDER BY title`;
  }

  /**
   * The public media kit's raw counts (docs/SPONSORS.md §8), every campus together, load-test
   * accounts left out. `weekSince` and `since` are UTC days. The caller applies the small-number floor.
   */
  async function mediaKit(weekSince: string, since: string): Promise<MediaKitCounts> {
    const [row] = await db.$queryRaw<MediaKitCounts[]>`
      SELECT
        (SELECT count(DISTINCT gp.user_id)::int FROM game_participation gp WHERE ${realPlayer('gp.user_id')}) AS players,
        (SELECT count(DISTINCT gd.user_id)::int FROM game_days gd WHERE gd.day >= ${weekSince}::date AND ${realPlayer('gd.user_id')}) AS "weeklyActives",
        (SELECT count(*)::int FROM game_days gd WHERE gd.day >= ${since}::date AND ${realPlayer('gd.user_id')}) AS "playDays",
        (SELECT coalesce(sum(n), 0)::int FROM ops_daily_counters WHERE day >= ${since}::date AND metric = 'sponsor_view') AS "slotViews",
        (SELECT coalesce(sum(n), 0)::int FROM ops_daily_counters WHERE day >= ${since}::date AND metric = 'sponsor_click') AS "slotClicks"`;
    return row!;
  }

  /**
   * When each real player of a campus first played any game (docs/HIT_BAR.md "Players"): one instant
   * per player and no player key, so the caller can only count them.
   * ponytail: one row per player, fine to ~100k; count in SQL past that.
   */
  async function firstPlays(tenantId: string): Promise<Date[]> {
    const rows = await db.$queryRaw<Array<{ at: Date }>>`
      SELECT min(gp.first_at) AS at FROM game_participation gp
      WHERE gp.tenant_id = ${tenantId} AND ${realPlayer('gp.user_id')}
      GROUP BY gp.user_id`;
    return rows.map((r) => r.at);
  }

  /**
   * Real players' claims in [from, to) at each place with a drop open in that window, most claimed
   * first (docs/HIT_BAR.md "Drop visits"). A claim is one per player per drop, so this counts people.
   */
  async function shopClaims(tenantId: string, from: Date, to: Date): Promise<Array<{ name: string; claims: number }>> {
    return db.$queryRaw<Array<{ name: string; claims: number }>>`
      SELECT d.place AS name, (count(c.user_id) FILTER (WHERE c.claimed_at >= ${from} AND c.claimed_at < ${to} AND ${realPlayer('c.user_id')}))::int AS claims
      FROM drops d LEFT JOIN drop_claims c ON c.drop_id = d.id
      WHERE d.tenant_id = ${tenantId} AND d.starts_at < ${to} AND d.ends_at > ${from}
      GROUP BY d.place ORDER BY claims DESC, d.place`;
  }

  return { count, countShare, countView, campusOfCode, setSource, counters, daily, signups, activeDays, campuses, mediaKit, firstPlays, shopClaims };
}
