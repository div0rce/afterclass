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
