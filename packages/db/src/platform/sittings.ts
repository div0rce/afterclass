// @quad/db — sittings (docs/ANALYTICS.md §13.9, ADR-0032): a player's unbroken time on Afterclass,
// stored once it is over. The API closes sittings in memory and hands them here many at a time, so a
// minute of play by a whole campus is one insert, not a row a tap.
import type { platform } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Db } from './shared.js';

export interface NewSitting extends platform.ClosedSitting {
  readonly tenantId: string;
  readonly userId: string;
}

export interface SittingsRepository {
  store(rows: readonly NewSitting[]): Promise<number>;
  sweep(before: Date): Promise<number>;
  counts(since: Date, tenantId: string | null): Promise<platform.SittingCounts>;
}

export function sittings(db: Db): SittingsRepository {
  /**
   * Store sittings that are over, in one insert. A load-test account's are dropped; an account that
   * said it is under 18 has its sittings stored with no account on them, counted and nobody's.
   * Returns how many rows were written.
   */
  async function store(rows: readonly NewSitting[]): Promise<number> {
    if (rows.length === 0) return 0;
    const users = await db.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
      select: { id: true, isSynthetic: true, minorSaidAt: true },
    });
    const known = new Map(users.map((u) => [u.id, u]));
    const data = rows.flatMap((r) => {
      const user = known.get(r.userId);
      // An account deleted while its sitting was open leaves nothing behind.
      if (!user || user.isSynthetic) return [];
      return [{
        tenantId: r.tenantId, userId: user.minorSaidAt ? null : r.userId,
        startedAt: new Date(r.startedAt), endedAt: new Date(r.endedAt), activeMs: r.activeMs, views: r.views, did: r.did,
        reached: [...r.reached], didOn: [...r.didOn], firstSurface: r.firstSurface, lastSurface: r.lastSurface, lastDid: r.lastDid,
      }];
    });
    if (data.length === 0) return 0;
    return (await db.sitting.createMany({ data })).count;
  }

  /** Delete sittings that began before `before`. */
  async function sweep(before: Date): Promise<number> {
    return (await db.sitting.deleteMany({ where: { startedAt: { lt: before } } })).count;
  }

  /** The counts the staff report is built from: sittings that began at or after `since`, one campus or (null) all. */
  async function counts(since: Date, tenantId: string | null): Promise<platform.SittingCounts> {
    const campus = tenantId === null ? Prisma.empty : Prisma.sql`AND tenant_id = ${tenantId}`;
    const [totals] = await db.$queryRaw<Array<{ sittings: number; idle: number; timed: number; active_ms: number; under1: number; b1to5: number; b5to15: number; over15: number }>>`
      SELECT count(*)::int AS sittings,
             (count(*) FILTER (WHERE did = 0))::int AS idle,
             (count(*) FILTER (WHERE active_ms > 0))::int AS timed,
             coalesce(sum(active_ms), 0)::float8 AS active_ms,
             (count(*) FILTER (WHERE ended_at - started_at < interval '1 minute'))::int AS under1,
             (count(*) FILTER (WHERE ended_at - started_at >= interval '1 minute' AND ended_at - started_at < interval '5 minutes'))::int AS b1to5,
             (count(*) FILTER (WHERE ended_at - started_at >= interval '5 minutes' AND ended_at - started_at < interval '15 minutes'))::int AS b5to15,
             (count(*) FILTER (WHERE ended_at - started_at >= interval '15 minutes'))::int AS over15
      FROM sittings WHERE started_at >= ${since} ${campus}`;
    const surfaces = await db.$queryRaw<Array<{ surface: string; reached: number; did: number; ended: number }>>`
      WITH s AS (SELECT reached, did_on, last_surface FROM sittings WHERE started_at >= ${since} ${campus}),
      r AS (SELECT surface, count(*)::int AS n FROM s, unnest(s.reached) AS surface GROUP BY surface),
      d AS (SELECT surface, count(*)::int AS n FROM s, unnest(s.did_on) AS surface WHERE surface = ANY(s.reached) GROUP BY surface),
      e AS (SELECT last_surface AS surface, count(*)::int AS n FROM s GROUP BY last_surface)
      SELECT coalesce(r.surface, d.surface, e.surface) AS surface, coalesce(r.n, 0) AS reached, coalesce(d.n, 0) AS did, coalesce(e.n, 0) AS ended
      FROM r FULL JOIN d USING (surface) FULL JOIN e USING (surface)`;
    return {
      sittings: totals?.sittings ?? 0, idle: totals?.idle ?? 0, timed: totals?.timed ?? 0, activeMs: totals?.active_ms ?? 0,
      lengths: { under1: totals?.under1 ?? 0, '1to5': totals?.b1to5 ?? 0, '5to15': totals?.b5to15 ?? 0, over15: totals?.over15 ?? 0 },
      surfaces,
    };
  }

  return { store, sweep, counts };
}
