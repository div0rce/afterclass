// @quad/db — growth measurement (docs/ANALYTICS.md §13): counts that name nobody, the campaign tags
// an account arrived with, and the per-account facts the staff Growth report is computed from.
import type { Db } from './shared.js';

/** One account in a growth report: when it signed up, how it arrived, and whether it played. */
export interface SignupRow {
  readonly tenantId: string;
  readonly createdAt: Date;
  readonly source: string | null;
  readonly campaign: string | null;
  /** The inviter, when the account was created through an invite link. */
  readonly referrerId: string | null;
  readonly firstPlayAt: Date | null;
  /** Which of days 1, 7 and 30 after the sign-up day (UTC) the account played on. */
  readonly returned: readonly number[];
}

export interface CounterRow {
  readonly metric: string;
  readonly key: string;
  readonly n: number;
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
      SELECT metric, key, sum(n)::int AS n FROM daily_counters
      WHERE day >= ${since}::date AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId})
      GROUP BY metric, key`;
  }

  /**
   * Every account created since `since`, for one campus or (null) every campus. An account belongs
   * to the campus of its first membership. "User"."createdAt" holds UTC without a zone, so its
   * ::date is the UTC day; game_days.day is a UTC day too.
   * ponytail: one row per account, fine to ~100k sign-ups in a window; aggregate in SQL past that.
   */
  async function signups(since: string, tenantId: string | null): Promise<SignupRow[]> {
    return db.$queryRaw<SignupRow[]>`
      SELECT m."tenantId" AS "tenantId", u."createdAt" AS "createdAt", u."signupSource" AS source, u."signupCampaign" AS campaign,
        (SELECT r.referrer_user_id FROM platform_referrals r WHERE r.referred_user_id = u.id) AS "referrerId",
        (SELECT min(p.first_at) FROM game_participation p WHERE p.user_id = u.id) AS "firstPlayAt",
        ARRAY(SELECT DISTINCT (d.day - u."createdAt"::date)::int FROM game_days d
              WHERE d.user_id = u.id AND d.day IN (u."createdAt"::date + 1, u."createdAt"::date + 7, u."createdAt"::date + 30)) AS returned
      FROM "User" u
      JOIN LATERAL (SELECT "tenantId" FROM "Membership" WHERE "userId" = u.id ORDER BY "createdAt" LIMIT 1) m ON true
      WHERE u."createdAt" >= ${since}::date AND NOT u."isSynthetic" AND (${tenantId}::text IS NULL OR m."tenantId" = ${tenantId})`;
  }

  async function campuses(): Promise<Array<{ id: string; title: string }>> {
    const rows = await db.tenant.findMany({ select: { id: true, publicTitle: true }, orderBy: { publicTitle: 'asc' } });
    return rows.map((r) => ({ id: r.id, title: r.publicTitle }));
  }

  return { count, countShare, campusOfCode, setSource, counters, signups, campuses };
}
