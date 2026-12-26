// @quad/db — Prisma client factory (T6 skeleton). The ONLY place a PrismaClient is created
// (no direct DB access outside @quad/db). Prisma 7 uses a driver adapter (PrismaPg). There are
// NO env reads here and NO production connection string — the caller passes an explicit
// connection string, wired from validated config/env at the composition root (e.g. apps/api).
// Instantiation does not open a connection.
import { PrismaClient } from './generated/prisma/client.js';
import { PrismaPg } from '@prisma/adapter-pg';

export interface CreatePrismaClientOptions {
  /** Postgres connection string, supplied by the caller (never read from process.env here). */
  readonly connectionString: string;
}

/**
 * Create a PrismaClient backed by the Postgres driver adapter. Every session runs in UTC: the time columns
 * carry no zone and are read as UTC, so a time the database fills in itself (a column default, now()) must
 * be UTC too, whatever zone the server was installed with. A connection string with its own `options` wins.
 */
export function createPrismaClient(options: CreatePrismaClientOptions): PrismaClient {
  const adapter = new PrismaPg({ connectionString: options.connectionString, options: '-c TimeZone=UTC' });
  return new PrismaClient({ adapter });
}

export { PrismaClient };
export type { Tenant, User, Membership, Canvas } from './generated/prisma/client.js';
