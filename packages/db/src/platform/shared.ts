// @quad/db — shared plumbing for the Afterclass platform repositories.
import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../client.js';
import type { Prisma } from '../generated/prisma/client.js';

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;
/** Anything that can run a query: the client itself or an open transaction. */
export type Conn = Db | Tx;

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
