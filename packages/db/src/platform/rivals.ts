// @quad/db — rival pushes and the weekly campus standing (docs/NOTIFICATIONS.md §12). Every number
// here is counted from stored play: `game_days` for points, `pixel_events` for painted-over pixels.
// Load-test accounts are left out of every count and never receive anything.
import type { Db } from './shared.js';
import { notify } from './progress.js';
import { realPlayer, rolledBackPlacementIds } from './shared.js';

/** One player whose pixels other players painted over in a window. */
export interface PaintedOver {
  readonly userId: string;
  /** Their pixels painted over by someone else. */
  readonly painted: number;
  /** How many different players did it. */
  readonly painters: number;
}

/** Someone who may be sent a rival notice, with their switches. The address never leaves the API. */
export interface RivalRecipient {
  readonly userId: string;
  readonly email: string;
  readonly rivalEmail: boolean;
  readonly rivalInbox: boolean;
  readonly weeklyEmail: boolean;
}

/** One campus's week: points from every game and the real players who scored them. */
export interface CampusWeek {
  readonly tenantId: string;
  readonly slug: string;
  readonly title: string;
  readonly points: number;
  readonly players: number;
}

const day = (at: Date): string => at.toISOString().slice(0, 10);

export function rivals(db: Db) {
  async function finished(kind: string, scope: string, period: Date): Promise<boolean> {
    const rows = await db.$queryRaw<unknown[]>`SELECT 1 FROM rival_runs WHERE kind = ${kind} AND scope = ${scope} AND period = ${day(period)}::date`;
    return rows.length > 0;
  }

  async function finish(kind: string, scope: string, period: Date): Promise<void> {
    await db.$executeRaw`INSERT INTO rival_runs (kind, scope, period) VALUES (${kind}, ${scope}, ${day(period)}::date) ON CONFLICT DO NOTHING`;
  }

  /** Campuses with any points on this UTC day. */
  async function campusesOn(at: Date): Promise<string[]> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`SELECT DISTINCT tenant_id AS id FROM game_days WHERE day = ${day(at)}::date`;
    return rows.map((r) => r.id);
  }

  /**
   * Per player, their Quad pixels that another real player painted over in [from, to). A cell counts
   * when the event just before the placement on it was a placement by someone else; a moderator's
   * rollback in between breaks the chain, and a placement a rollback later took off paints over no one.
   */
  async function paintedOver(tenantId: string, from: Date, to: Date): Promise<PaintedOver[]> {
    const rolledBack = await rolledBackPlacementIds(db, { tenantId });
    return db.$queryRaw<PaintedOver[]>`
      SELECT prev.user_id AS "userId", count(*)::int AS painted, count(DISTINCT t.user_id)::int AS painters
      FROM pixel_events t
      CROSS JOIN LATERAL (
        SELECT p.user_id, p.type FROM pixel_events p
        WHERE p.canvas_id = t.canvas_id AND p.x = t.x AND p.y = t.y AND p.seq < t.seq
        ORDER BY p.seq DESC LIMIT 1) prev
      WHERE t.canvas_id IN (SELECT c.id FROM "Canvas" c WHERE c."tenantId" = ${tenantId})
        AND t.type = 'PixelPlaced' AND t.created_at >= ${from} AND t.created_at < ${to}
        AND prev.type = 'PixelPlaced' AND prev.user_id <> t.user_id AND NOT (t.id = ANY(${rolledBack}::text[]))
        AND ${realPlayer('t.user_id')} AND ${realPlayer('prev.user_id')}
      GROUP BY prev.user_id`;
  }

  /** Of these players, active real members of the campus, with their address and switches. */
  async function recipients(tenantId: string, userIds: readonly string[]): Promise<RivalRecipient[]> {
    if (userIds.length === 0) return [];
    const rows = await db.user.findMany({
      where: { id: { in: [...userIds] }, isSynthetic: false, memberships: { some: { tenantId, status: 'active' } } },
      select: { id: true, email: true, rivalEmailOffAt: true, rivalInboxOffAt: true, weeklyEmailOffAt: true },
    });
    return rows.map((u) => ({ userId: u.id, email: u.email, rivalEmail: u.rivalEmailOffAt === null, rivalInbox: u.rivalInboxOffAt === null, weeklyEmail: u.weeklyEmailOffAt === null }));
  }

  /**
   * Take a player's one notice for this kind and period. False when it was already taken, so a pass
   * that runs again (or on another server) sends nothing twice. The inbox line, when there is one, is
   * written in the same transaction.
   */
  async function claim(input: {
    userId: string; tenantId: string; kind: string; period: Date; data: Record<string, unknown>;
    inbox: { type: string; data: Record<string, unknown> } | null;
  }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const taken = await tx.$executeRaw`
        INSERT INTO rival_notices (user_id, kind, period, tenant_id, data)
        VALUES (${input.userId}, ${input.kind}, ${day(input.period)}::date, ${input.tenantId}, ${JSON.stringify(input.data)}::jsonb)
        ON CONFLICT DO NOTHING`;
      if (taken === 0) return false;
      if (input.inbox) await notify(tx, input.userId, input.inbox.type, input.inbox.data);
      return true;
    });
  }

  async function emailed(userId: string, kind: string, period: Date, at: Date): Promise<void> {
    await db.$executeRaw`UPDATE rival_notices SET emailed_at = ${at} WHERE user_id = ${userId} AND kind = ${kind} AND period = ${day(period)}::date`;
  }

  /** Every active campus's points and players over the UTC days [since, until]. Campuses with none are left out. */
  async function campusWeeks(since: Date, until: Date): Promise<CampusWeek[]> {
    return db.$queryRaw<CampusWeek[]>`
      SELECT t.id AS "tenantId", t.slug, t."publicTitle" AS title, sum(d.score)::int AS points, count(DISTINCT d.user_id)::int AS players
      FROM game_days d JOIN "Tenant" t ON t.id = d.tenant_id AND t.status = 'active'
      WHERE d.day >= ${day(since)}::date AND d.day <= ${day(until)}::date AND d.score > 0 AND ${realPlayer('d.user_id')}
      GROUP BY t.id, t.slug, t."publicTitle"
      HAVING sum(d.score) > 0`;
  }

  /** Real players who scored at a campus over [since, until], with their points. */
  async function weekPlayers(tenantId: string, since: Date, until: Date): Promise<Array<{ userId: string; points: number }>> {
    return db.$queryRaw<Array<{ userId: string; points: number }>>`
      SELECT d.user_id AS "userId", sum(d.score)::int AS points FROM game_days d
      WHERE d.tenant_id = ${tenantId} AND d.day >= ${day(since)}::date AND d.day <= ${day(until)}::date AND ${realPlayer('d.user_id')}
      GROUP BY d.user_id HAVING sum(d.score) > 0`;
  }

  return { finished, finish, campusesOn, paintedOver, recipients, claim, emailed, campusWeeks, weekPlayers };
}
