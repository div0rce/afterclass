// @quad/db — a shop's connected register and what it sold with its Afterclass discount
// (docs/SPONSORS.md §16). Tokens arrive here already encrypted; nothing here can read one.
import type { platform as contracts } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Db } from './shared.js';
import { audit } from './staff.js';

export interface RegisterRow {
  readonly sponsorId: string;
  readonly tenantId: string;
  readonly kind: contracts.RegisterKind;
  readonly merchantId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly tokenExpiresAt: Date;
  readonly discountIds: readonly string[];
  readonly state: 'on' | 'lost';
  readonly connectedAt: Date;
  readonly readTo: Date;
}

/** One sponsor's month of sales with the discount. */
export interface RegisterSalesRow {
  readonly month: string;
  readonly sponsorId: string;
  readonly sponsorName: string;
  readonly orders: number;
  readonly cents: number;
  readonly source: 'register' | 'shop';
}

const SELECT = {
  sponsorId: true, tenantId: true, kind: true, merchantId: true, accessToken: true, refreshToken: true, tokenExpiresAt: true,
  discountIds: true, state: true, connectedAt: true, readTo: true,
} as const;
const asRow = (r: Omit<RegisterRow, 'kind' | 'state'> & { kind: string; state: string }): RegisterRow => ({ ...r, kind: r.kind as contracts.RegisterKind, state: r.state as RegisterRow['state'] });

export function registers(db: Db) {
  async function get(sponsorId: string): Promise<RegisterRow | null> {
    const row = await db.sponsorRegister.findUnique({ where: { sponsorId }, select: SELECT });
    return row && asRow(row);
  }

  /**
   * Keep a shop's sign-in at its register, in place of the one it had. The same account again goes on
   * reading where it stopped, so a gap while it was signed out is filled; another account starts now.
   */
  async function connect(input: { sponsorId: string; tenantId: string; kind: contracts.RegisterKind; merchantId: string; accessToken: string; refreshToken: string; tokenExpiresAt: Date; now: Date }): Promise<void> {
    const { sponsorId, now, ...at } = input;
    await db.$transaction(async (tx) => {
      const same = await tx.sponsorRegister.updateMany({ where: { sponsorId, kind: at.kind, merchantId: at.merchantId }, data: { ...at, state: 'on', nextReadAt: now } });
      if (same.count > 0) return;
      const fresh = { ...at, discountIds: [], state: 'on', connectedAt: now, readTo: now, nextReadAt: now };
      await tx.sponsorRegister.upsert({ where: { sponsorId }, create: { sponsorId, ...fresh }, update: fresh });
    });
  }

  /** Forget the shop's sign-in. The sales already counted stay. */
  async function disconnect(sponsorId: string): Promise<boolean> {
    return (await db.sponsorRegister.deleteMany({ where: { sponsorId } })).count > 0;
  }

  /** Connected registers whose next read is due, longest waiting first. */
  async function due(now: Date, limit: number): Promise<RegisterRow[]> {
    return (await db.sponsorRegister.findMany({ where: { state: 'on', nextReadAt: { lte: now } }, orderBy: { nextReadAt: 'asc' }, take: limit, select: SELECT })).map(asRow);
  }

  /** Registers of shops whose plan is over: nothing of theirs is read or kept any more. */
  async function over(now: Date): Promise<RegisterRow[]> {
    return (await db.sponsorRegister.findMany({ where: { sponsor: { plan: { is: { status: 'ended', OR: [{ liveUntil: null }, { liveUntil: { lte: now } }] } } } }, select: SELECT })).map(asRow);
  }

  /** Whether another shop reads through the same account, so signing one out must not sign out both. */
  async function shared(row: RegisterRow): Promise<boolean> {
    return (await db.sponsorRegister.count({ where: { kind: row.kind, merchantId: row.merchantId, sponsorId: { not: row.sponsorId } } })) > 0;
  }

  /** Every write a read makes names the sign-in it read with, so one that was replaced meanwhile changes nothing. */
  const held = (row: RegisterRow) => ({ sponsorId: row.sponsorId, accessToken: row.accessToken });

  async function renew(row: RegisterRow, to: { accessToken: string; refreshToken: string; tokenExpiresAt: Date }): Promise<boolean> {
    return (await db.sponsorRegister.updateMany({ where: held(row), data: to })).count > 0;
  }

  async function lost(row: RegisterRow): Promise<void> {
    await db.sponsorRegister.updateMany({ where: held(row), data: { state: 'lost' } });
  }

  async function later(row: RegisterRow, nextReadAt: Date): Promise<void> {
    await db.sponsorRegister.updateMany({ where: held(row), data: { nextReadAt } });
  }

  /**
   * What one read found, stored whole or not at all with how far it got. An order read twice is one
   * sale, and a return read twice comes off once. A return of an order that is not ours is left out.
   */
  async function record(row: RegisterRow, found: {
    readonly discountIds: readonly string[];
    readonly sales: ReadonlyArray<{ orderId: string; day: string; cents: number }>;
    readonly returns: ReadonlyArray<{ orderId: string; returnId: string; cents: number }>;
    readonly readTo: Date;
    readonly nextReadAt: Date;
  }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const kept = await tx.sponsorRegister.updateMany({ where: held(row), data: { discountIds: [...found.discountIds], readTo: found.readTo, nextReadAt: found.nextReadAt } });
      if (kept.count === 0) return false;
      if (found.sales.length > 0) {
        await tx.$executeRaw`
          INSERT INTO sponsor_register_sales (sponsor_id, order_id, tenant_id, day, cents)
          VALUES ${Prisma.join(found.sales.map((s) => Prisma.sql`(${row.sponsorId}, ${s.orderId}, ${row.tenantId}, ${s.day}::date, ${s.cents})`))}
          ON CONFLICT (sponsor_id, order_id) DO UPDATE SET day = EXCLUDED.day, cents = EXCLUDED.cents`;
      }
      if (found.returns.length > 0) {
        await tx.$executeRaw`
          INSERT INTO sponsor_register_returns (sponsor_id, order_id, return_id, cents)
          SELECT s.sponsor_id, r.order_id, r.return_id, r.cents
          FROM (VALUES ${Prisma.join(found.returns.map((r) => Prisma.sql`(${r.orderId}, ${r.returnId}, ${r.cents}::int)`))}) AS r (order_id, return_id, cents)
          JOIN sponsor_register_sales s ON s.sponsor_id = ${row.sponsorId} AND s.order_id = r.order_id
          ON CONFLICT (sponsor_id, order_id, return_id) DO UPDATE SET cents = EXCLUDED.cents`;
      }
      return true;
    });
  }

  /** A month's total the shop read off its own register, in place of the last one typed in for it. */
  async function setTotal(input: { sponsorId: string; tenantId: string; month: string; orders: number; cents: number; byUserId: string; now: Date }): Promise<boolean> {
    const { sponsorId, tenantId, month, orders, cents, byUserId, now: at } = input;
    return db.$transaction(async (tx) => {
      const sponsor = await tx.sponsor.findUnique({ where: { id: sponsorId }, select: { name: true } });
      if (!sponsor) return false;
      await tx.sponsorRegisterTotal.upsert({ where: { sponsorId_tenantId_month: { sponsorId, tenantId, month } }, create: { sponsorId, tenantId, month, orders, cents, byUserId, at }, update: { orders, cents, byUserId, at } });
      await audit(tx, { tenantId, actorId: byUserId, action: 'sponsor.register_total', targetType: 'sponsor', targetId: sponsorId, details: { label: sponsor.name, month, orders, cents } });
      return true;
    });
  }

  /**
   * Sales with the discount per sponsor per month since `since` (a YYYY-MM-01 day), less returns. An
   * order whose whole price came back is no sale. A month the register itself was read for counts from
   * the register alone; a typed-in total only fills a month it was not. `tenantId` and `sponsorId`:
   * null is all of them.
   */
  async function sales(input: { since: string; tenantId: string | null; sponsorId: string | null }): Promise<RegisterSalesRow[]> {
    const { since, tenantId, sponsorId } = input;
    return db.$queryRaw<RegisterSalesRow[]>`
      WITH read AS (
        SELECT to_char(s.day, 'YYYY-MM') AS month, s.sponsor_id, s.tenant_id,
          count(*) FILTER (WHERE COALESCE(r.cents, 0) = 0 OR r.cents < s.cents)::int AS orders,
          sum(GREATEST(s.cents - COALESCE(r.cents, 0), 0))::int AS cents
        FROM sponsor_register_sales s
        LEFT JOIN (SELECT sponsor_id, order_id, sum(cents) AS cents FROM sponsor_register_returns GROUP BY 1, 2) r
          ON r.sponsor_id = s.sponsor_id AND r.order_id = s.order_id
        WHERE s.day >= ${since}::date
        GROUP BY 1, 2, 3
      ), both_ways AS (
        SELECT month, sponsor_id, tenant_id, orders, cents, 'register' AS source FROM read
        UNION ALL
        SELECT t.month, t.sponsor_id, t.tenant_id, t.orders, t.cents, 'shop' FROM sponsor_register_totals t
        WHERE t.month >= ${since.slice(0, 7)}
          AND NOT EXISTS (SELECT 1 FROM read WHERE read.sponsor_id = t.sponsor_id AND read.month = t.month)
      )
      SELECT b.month, b.sponsor_id AS "sponsorId", p.name AS "sponsorName", sum(b.orders)::int AS orders, sum(b.cents)::int AS cents, b.source
      FROM both_ways b JOIN sponsors p ON p.id = b.sponsor_id
      WHERE (${tenantId}::text IS NULL OR b.tenant_id = ${tenantId}) AND (${sponsorId}::text IS NULL OR b.sponsor_id = ${sponsorId})
      GROUP BY 1, 2, 3, 6
      ORDER BY b.month DESC, p.name, b.sponsor_id`;
  }

  return { get, connect, disconnect, due, over, shared, renew, lost, later, record, setTotal, sales };
}
