// @quad/db — shared plumbing for the Afterclass platform repositories.
import { randomBytes } from 'node:crypto';
import { gameplay } from '@quad/core';
import type { PrismaClient } from '../client.js';
import { Prisma } from '../generated/prisma/client.js';

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;
/** Anything that can run a query: the client itself or an open transaction. */
export type Conn = Db | Tx;

/**
 * One player's room and building, taken in turn: every write to a room, and every floor given or
 * taken back in its owner's building, waits here until the transaction that holds it ends.
 */
export const lockRoom = (tx: Tx, userId: string): Promise<number> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`room:${userId}`}))`;

/**
 * Who each guild entry puts in its event, as rows (entry_id, user_id): the roster stored when
 * registration closed, or, until that is stored, the guild's members who had joined by the close.
 * Both sides compare database columns, so the session's time zone never moves the line.
 */
export const ROSTERS = Prisma.sql`(
  SELECT em.entry_id, em.user_id FROM event_entry_members em
  UNION ALL
  SELECT e.id, gm.user_id FROM event_entries e
  JOIN events ev ON ev.id = e.event_id AND ev.rostered_at IS NULL
  JOIN guild_members gm ON gm.guild_id = e.guild_id AND gm.joined_at <= ev.registration_closes_at)`;

/**
 * A SQL condition true when the user id in `column` is a real player, not a load-test account
 * (docs/TESTING.md "Synthetic accounts"). Every count of people (boards, players, growth and funnel
 * reports, cohorts) adds it. `column` is a column name written in code, never input.
 */
export const realPlayer = (column: string): Prisma.Sql =>
  Prisma.sql`NOT EXISTS (SELECT 1 FROM "User" syn WHERE syn.id = ${Prisma.raw(column)} AND syn."isSynthetic")`;

/**
 * A SQL condition true when the user id in `column` is one the machine may learn from (ADR-0041): not
 * staff, not banned, and not a later account of a person who already has one. `column` as above.
 */
export const honestPlayer = (column: string): Prisma.Sql => {
  const id = Prisma.raw(column);
  return Prisma.sql`NOT EXISTS (SELECT 1 FROM "Membership" hm WHERE hm."userId" = ${id} AND (hm.role IN ('moderator', 'admin', 'operator') OR hm.status = 'banned'))
    AND NOT EXISTS (SELECT 1 FROM "User" me JOIN "User" first ON first."identityKey" = me."identityKey" AND first.id <> me.id AND first.status <> 'deleted' AND (first."createdAt", first.id) < (me."createdAt", me.id) WHERE me.id = ${id})`;
};

/**
 * Ids of the placements a moderator's rollback has taken off the canvas, in one canvas or across a
 * university. It is the canvas's own fold (`gameplay.cellSurvivors`, docs/REPLAY.md): a placement is
 * rolled back when it is not among its cell's survivors. Every feed and notice that shows placements
 * to players leaves these out (docs/MODERATION.md §9). Only cells that ever saw a rollback are read.
 * ponytail: folds those cells on every read; record the popped id on the rollback event if they grow large.
 */
export async function rolledBackPlacementIds(conn: Conn, scope: { canvasId: string } | { tenantId: string }): Promise<string[]> {
  // By canvas either way, so the (canvas_id, type, created_at) index finds the rollbacks; tenant_id alone would scan the campus's whole log.
  const inScope = 'canvasId' in scope
    ? Prisma.sql`r.canvas_id = ${scope.canvasId}`
    : Prisma.sql`r.canvas_id IN (SELECT c.id FROM "Canvas" c WHERE c."tenantId" = ${scope.tenantId})`;
  const events = await conn.$queryRaw<Array<{ id: string; cell: string; type: string; newColor: number | null }>>`
    SELECT e.id, e.canvas_id || ':' || e.x || ',' || e.y AS cell, e.type, e.new_color AS "newColor"
    FROM pixel_events e
    WHERE (e.canvas_id, e.x, e.y) IN (SELECT r.canvas_id, r.x, r.y FROM pixel_events r WHERE r.type = 'PixelRolledBack' AND ${inScope})
    ORDER BY e.canvas_id, e.x, e.y, e.seq`;
  const byCell = new Map<string, typeof events>();
  for (const e of events) {
    const group = byCell.get(e.cell);
    if (group) group.push(e);
    else byCell.set(e.cell, [e]);
  }
  const out: string[] = [];
  for (const cell of byCell.values()) {
    const kept = new Set(gameplay.cellSurvivors(cell).map((e) => e.id));
    for (const e of cell) if (e.type === 'PixelPlaced' && !kept.has(e.id)) out.push(e.id);
  }
  return out;
}

export function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: string }).code === 'P2002';
}

/** Invite codes are 10 uppercase hex characters, the same shape the platform migration backfilled. */
export function newReferralCode(): string {
  return randomBytes(5).toString('hex').toUpperCase();
}

export function placeholderHandle(): string {
  return `user_${randomBytes(5).toString('hex')}`;
}

/**
 * A SQL condition true when the "User" row under `alias` still carries the name it was created
 * with (`platform.PLACEHOLDER_HANDLE`, the same pattern). Nobody picked that name, so no list, board,
 * card or search shows it (docs/API.md "A name first"). It is the name alone that decides: an account
 * that finished first run under that name is hidden too, and a picked name that only starts like one
 * is not. A Prisma filter has no patterns, so a query that hides these rows is written in SQL with
 * this, or checks each row's name with `platform.isPlaceholderHandle`. `alias` is written in code,
 * never input.
 */
export const namelessRow = (alias: string): Prisma.Sql => Prisma.sql`${Prisma.raw(alias)}."handleKey" ~ '^user_[0-9a-f]{6,10}$'`;

/** Start of the current UTC day: the boundary for daily reward caps. */
export function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Flag stored guild weeks for the timed pass to recount after a score correction (a staff removal or
 * its lift, a recount of plays, a change to an account's standing). With a player, only the weeks they
 * played in; with no university, every one (LEADERBOARDS.md §13).
 */
export function markGuildWeeks(conn: Conn, tenantId: string | null, userId: string | null = null): Promise<number> {
  return conn.$executeRaw`
    UPDATE guild_weeks w SET recount = true
    WHERE NOT w.recount AND (${tenantId}::text IS NULL OR w.tenant_id = ${tenantId})
      AND (${userId}::text IS NULL OR EXISTS (
        SELECT 1 FROM campus_days d
        WHERE d.user_id = ${userId} AND d.tenant_id = w.tenant_id AND d.day >= w.week_start AND d.day < w.week_start + 7))`;
}
