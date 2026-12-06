// @quad/db — shared plumbing for the Afterclass platform repositories.
import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../client.js';
import { Prisma } from '../generated/prisma/client.js';

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;
/** Anything that can run a query: the client itself or an open transaction. */
export type Conn = Db | Tx;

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
        SELECT 1 FROM game_days d
        WHERE d.user_id = ${userId} AND d.tenant_id = w.tenant_id AND d.day >= w.week_start AND d.day < w.week_start + 7))`;
}
