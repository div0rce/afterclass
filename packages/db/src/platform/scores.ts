// @quad/db — what the scoreboards read. Every number is a sum or a count of stored activity:
// nothing is seeded, padded or estimated. One grouped query per board, never one per row.
import { Prisma } from '../generated/prisma/client.js';
import { markGuildWeeks, namelessRow, realPlayer, type Conn, type Db } from './shared.js';
import type { LedgerCursor as PageCursor } from './economy.js';
import { after, audit, type StaffActionInput } from './staff.js';

/** One scorer (a player id) and their points. */
export interface ScoreRow {
  readonly id: string;
  readonly score: number;
}

/**
 * Since a day and, optionally, up to and including another (the day tally), one season, or every
 * season (null). Days are UTC days unless `campus` is set: then they are days on the campus clock,
 * which is what a weekly board counts (docs/LEADERBOARDS.md "Windows").
 */
export type GameWindow = { readonly since: Date; readonly until?: Date; readonly campus?: boolean } | { readonly instanceId: string } | null;

/** The day tally a window reads: UTC days, or the same points on the campus clock. Never input. */
export const dayTally = (campus: boolean | undefined): Prisma.Sql => Prisma.raw(campus ? 'campus_days' : 'game_days');

/** The calendar day a window's edge names: its edges are days, carried as that day's 00:00 UTC. */
const utcDay = (at: Date): string => at.toISOString().slice(0, 10);

/** Removals from these boards change a guild's score. */
const GUILD_BOARDS = ['*', 'guilds'];

export function scores(db: Db) {
  /** Each player's points in one game at one university, over a window. */
  async function game(tenantId: string, gameId: string, window: GameWindow, conn: Conn = db): Promise<ScoreRow[]> {
    if (window && 'since' in window) {
      const until = window.until ? utcDay(window.until) : null;
      return conn.$queryRaw<ScoreRow[]>`
        SELECT user_id AS id, sum(score)::int AS score FROM ${dayTally(window.campus)}
        WHERE tenant_id = ${tenantId} AND game_id = ${gameId} AND day >= ${utcDay(window.since)}::date
          AND (${until}::date IS NULL OR day <= ${until}::date)
        GROUP BY user_id HAVING sum(score) > 0`;
    }
    if (window) {
      return conn.$queryRaw<ScoreRow[]>`
        SELECT user_id AS id, score FROM game_participation
        WHERE tenant_id = ${tenantId} AND game_id = ${gameId} AND instance_id = ${window.instanceId} AND score > 0`;
    }
    return conn.$queryRaw<ScoreRow[]>`
      SELECT user_id AS id, sum(score)::int AS score FROM game_participation
      WHERE tenant_id = ${tenantId} AND game_id = ${gameId}
      GROUP BY user_id HAVING sum(score) > 0`;
  }

  /** Achievement points per player: the sum of what each unlocked achievement is `worth`. */
  async function points(tenantId: string, worth: ReadonlyMap<string, number>): Promise<ScoreRow[]> {
    return db.$queryRaw<ScoreRow[]>`
      SELECT ua.user_id AS id, sum(w.points)::int AS score
      FROM user_achievements ua
      JOIN unnest(${[...worth.keys()]}::text[], ${[...worth.values()]}::int[]) AS w(id, points) ON w.id = ua.achievement_id
      JOIN "Membership" m ON m."userId" = ua.user_id AND m."tenantId" = ${tenantId}
      GROUP BY ua.user_id HAVING sum(w.points) > 0`;
  }

  /** Qualified invites per inviter: people who joined on their code and became real players. */
  async function invites(tenantId: string): Promise<ScoreRow[]> {
    return db.$queryRaw<ScoreRow[]>`
      SELECT r.referrer_user_id AS id, count(*)::int AS score
      FROM platform_referrals r
      JOIN "Membership" m ON m."userId" = r.referrer_user_id AND m."tenantId" = ${tenantId}
      WHERE r.status = 'qualified'
      GROUP BY r.referrer_user_id`;
  }

  /**
   * Of these players, the ones a board may show: active members of the university who have a
   * username, are real players (not load-test accounts) and are not removed from this board (or
   * from any of these boards). Maps each to their
   * sort key (the lowercased username), which breaks ties the same way on every request.
   */
  async function eligible(tenantId: string, boardId: string | readonly string[], userIds: readonly string[], conn: Conn = db): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    const boards = ['*', ...(typeof boardId === 'string' ? [boardId] : boardId)];
    const rows = await conn.$queryRaw<Array<{ id: string; key: string }>>`
      SELECT u.id, u."handleKey" AS key
      FROM "Membership" m JOIN "User" u ON u.id = m."userId"
      WHERE m."tenantId" = ${tenantId} AND m.status = 'active' AND u."handleKey" IS NOT NULL AND NOT u."isSynthetic"
        AND NOT ${namelessRow('u')}
        AND m."userId" = ANY(${[...userIds]}::text[])
        AND NOT EXISTS (
          SELECT 1 FROM leaderboard_exclusions x
          WHERE x.tenant_id = m."tenantId" AND x.user_id = m."userId" AND x.lifted_at IS NULL AND x.board_id = ANY(${boards}::text[]))`;
    return new Map(rows.map((r) => [r.id, r.key]));
  }

  /**
   * Remove a player from one board, or from all of them ('*'). False when they already were. The
   * staff record (`record`) is written with the change, and only when there was one.
   * ponytail: no unique index on open removals; two moderators at the same instant can write two
   * rows, which read the same as one and are lifted together.
   */
  async function exclude(input: { tenantId: string; userId: string; boardId: string; reason: string; byUserId: string }, record?: StaffActionInput): Promise<boolean> {
    const { tenantId, userId, boardId } = input;
    return db.$transaction(async (tx) => {
      if (await tx.leaderboardExclusion.findFirst({ where: { tenantId, userId, boardId, liftedAt: null }, select: { id: true } })) return false;
      await tx.leaderboardExclusion.create({ data: { tenantId, userId, boardId, reason: input.reason, createdByUserId: input.byUserId } });
      if (GUILD_BOARDS.includes(boardId)) await markGuildWeeks(tx, tenantId, userId);
      if (record) await audit(tx, record);
      return true;
    });
  }

  /** Put a player back. Their numbers were never touched, so they return with their real scores. */
  async function lift(input: { tenantId: string; userId: string; boardId: string; reason: string; byUserId: string; now: Date }, record?: StaffActionInput): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const res = await tx.leaderboardExclusion.updateMany({
        where: { tenantId: input.tenantId, userId: input.userId, boardId: input.boardId, liftedAt: null },
        data: { liftedAt: input.now, liftedByUserId: input.byUserId, liftReason: input.reason },
      });
      if (res.count === 0) return false;
      if (GUILD_BOARDS.includes(input.boardId)) await markGuildWeeks(tx, input.tenantId, input.userId);
      if (record) await audit(tx, record);
      return true;
    });
  }

  /**
   * Rebuild Quad's tallies from its event log, the source of truth: one point per pixel placed, on
   * the UTC day it was placed (the rule migration 20261203090000 backfilled with) and in the season
   * (canvas) it was placed on. A play is a command: the other cells a Burst painted are events of
   * their own in the log and are not counted, exactly as the live tally counts one play per command.
   * A load-test account's plays are not counted either, as the live tally never counts them.
   * Returns how many rows were wrong. The campus-day tally the weekly boards read is rebuilt the same
   * way on each campus's clock (`zones`, tenant id to IANA zone; a campus not listed runs on UTC), and
   * its wrong rows are counted in `days` too.
   * ponytail: a placement that commits while this runs can leave its day one off until the next
   * run, because a tally is written after its event; run it again, or at a quiet hour.
   */
  async function recountQuad(zones: ReadonlyMap<string, string>): Promise<{ days: number; seasons: number }> {
    const campus = await db.$queryRaw<Array<{ n: number }>>`
        WITH zone AS (SELECT * FROM unnest(${[...zones.keys()]}::text[], ${[...zones.values()]}::text[]) AS z(tenant_id, name)),
        truth AS (
          SELECT e.user_id, (e.created_at AT TIME ZONE 'UTC' AT TIME ZONE coalesce(z.name, 'UTC'))::date AS day, min(e.tenant_id) AS tenant_id, count(*)::int AS score
          FROM pixel_events e LEFT JOIN zone z ON z.tenant_id = e.tenant_id
          WHERE e.type = 'PixelPlaced' AND e.burst_of IS NULL AND ${realPlayer('e.user_id')} GROUP BY 1, 2
        ), fixed AS (
          INSERT INTO campus_days (user_id, game_id, day, tenant_id, score)
          SELECT user_id, 'quad', day, tenant_id, score FROM truth
          ON CONFLICT (user_id, game_id, day) DO UPDATE SET score = EXCLUDED.score
          WHERE campus_days.score <> EXCLUDED.score
          RETURNING 1
        ), gone AS (
          DELETE FROM campus_days d
          WHERE d.game_id = 'quad' AND NOT EXISTS (SELECT 1 FROM truth t WHERE t.user_id = d.user_id AND t.day = d.day)
          RETURNING 1
        )
        SELECT ((SELECT count(*) FROM fixed) + (SELECT count(*) FROM gone))::int AS n`;
    const [days, seasons] = await db.$transaction([
      db.$queryRaw<Array<{ n: number }>>`
        WITH truth AS (
          SELECT user_id, (created_at AT TIME ZONE 'UTC')::date AS day, min(tenant_id) AS tenant_id, count(*)::int AS score
          FROM pixel_events WHERE type = 'PixelPlaced' AND burst_of IS NULL AND ${realPlayer('user_id')} GROUP BY 1, 2
        ), fixed AS (
          INSERT INTO game_days (user_id, game_id, day, tenant_id, score)
          SELECT user_id, 'quad', day, tenant_id, score FROM truth
          ON CONFLICT (user_id, game_id, day) DO UPDATE SET score = EXCLUDED.score
          WHERE game_days.score <> EXCLUDED.score
          RETURNING 1
        ), gone AS (
          DELETE FROM game_days d
          WHERE d.game_id = 'quad' AND NOT EXISTS (SELECT 1 FROM truth t WHERE t.user_id = d.user_id AND t.day = d.day)
          RETURNING 1
        )
        SELECT ((SELECT count(*) FROM fixed) + (SELECT count(*) FROM gone))::int AS n`,
      db.$queryRaw<Array<{ n: number }>>`
        WITH truth AS (
          SELECT user_id, canvas_id, min(tenant_id) AS tenant_id, min(created_at) AS first_at, max(created_at) AS last_at, count(*)::int AS score
          FROM pixel_events WHERE type = 'PixelPlaced' AND burst_of IS NULL AND ${realPlayer('user_id')} GROUP BY 1, 2
        ), fixed AS (
          INSERT INTO game_participation (user_id, game_id, instance_id, tenant_id, first_at, last_at, score)
          SELECT user_id, 'quad', canvas_id, tenant_id, first_at, last_at, score FROM truth
          ON CONFLICT (user_id, game_id, instance_id) DO UPDATE SET score = EXCLUDED.score
          WHERE game_participation.score <> EXCLUDED.score
          RETURNING 1
        ), zeroed AS (
          UPDATE game_participation p SET score = 0
          WHERE p.game_id = 'quad' AND p.score <> 0
            AND NOT EXISTS (SELECT 1 FROM truth t WHERE t.user_id = p.user_id AND t.canvas_id = p.instance_id)
          RETURNING 1
        )
        SELECT ((SELECT count(*) FROM fixed) + (SELECT count(*) FROM zeroed))::int AS n`,
    ]);
    const fixed = Number(days[0]?.n ?? 0) + Number(campus[0]?.n ?? 0);
    // ponytail: every stored guild week of every university is recounted after a repair; rare enough.
    if (fixed > 0) await markGuildWeeks(db, null);
    return { days: fixed, seasons: Number(seasons[0]?.n ?? 0) };
  }

  /** Everyone currently removed from a board at this university, newest first. */
  async function exclusions(tenantId: string, limit: number, before?: PageCursor): Promise<Array<{ id: string; userId: string; boardId: string; reason: string; createdByUserId: string; createdAt: Date }>> {
    return db.leaderboardExclusion.findMany({
      where: { tenantId, liftedAt: null, ...after(before) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: Math.max(1, Math.min(limit, 201)),
      select: { id: true, userId: true, boardId: true, reason: true, createdByUserId: true, createdAt: true },
    });
  }

  return { game, points, invites, eligible, exclude, lift, exclusions, recountQuad };
}
