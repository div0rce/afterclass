// @quad/db — a shop's connected register and what it sold with its Afterclass discount
// (docs/SPONSORS.md §19). Tokens arrive here already encrypted; nothing here can read one.
import type { platform as contracts } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import { isUniqueViolation, type Db } from './shared.js';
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
  /** When the shop's plan stopped being paid for, or null while it runs. Nothing sold after it is counted. */
  readonly endsAt: Date | null;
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
  sponsor: { select: { plan: { select: { status: true, liveUntil: true, endedAt: true, updatedAt: true } } } },
} as const;
type Found = Omit<RegisterRow, 'kind' | 'state' | 'endsAt'> & { kind: string; state: string; sponsor: { plan: { status: string; liveUntil: Date | null; endedAt: Date | null; updatedAt: Date } | null } };
const asRow = ({ sponsor: { plan }, ...r }: Found): RegisterRow => ({
  ...r, kind: r.kind as contracts.RegisterKind, state: r.state as RegisterRow['state'],
  endsAt: plan?.status === 'ended' ? (plan.liveUntil ?? plan.endedAt ?? plan.updatedAt) : null,
});

export function registers(db: Db) {
  async function get(sponsorId: string): Promise<RegisterRow | null> {
    const row = await db.sponsorRegister.findUnique({ where: { sponsorId }, select: SELECT });
    return row && asRow(row);
  }

  /**
   * Keep a shop's sign-in at its register, in place of the one it had. The same account again goes on
   * reading where it stopped, so a gap while it was signed out is filled; another account starts now.
   * False when another shop connected that account in the same moment.
   */
  async function connect(input: { sponsorId: string; tenantId: string; kind: contracts.RegisterKind; merchantId: string; accessToken: string; refreshToken: string; tokenExpiresAt: Date; now: Date }): Promise<boolean> {
    const { sponsorId, now, ...at } = input;
    const saved = db.$transaction(async (tx) => {
      const same = await tx.sponsorRegister.updateMany({ where: { sponsorId, kind: at.kind, merchantId: at.merchantId }, data: { ...at, state: 'on', nextReadAt: now } });
      if (same.count > 0) return;
      const fresh = { ...at, discountIds: [], state: 'on', connectedAt: now, readTo: now, nextReadAt: now };
      await tx.sponsorRegister.upsert({ where: { sponsorId }, create: { sponsorId, ...fresh }, update: fresh });
    });
    return saved.then(() => true, (err: unknown) => {
      if (isUniqueViolation(err)) return false;
      throw err;
    });
  }

  /** Returns whose order never turned out to be one of ours. */
  async function forgetStrays(tx: Prisma.TransactionClient, sponsorId: string): Promise<void> {
    await tx.$executeRaw`
      DELETE FROM sponsor_register_returns r WHERE r.sponsor_id = ${sponsorId}
        AND NOT EXISTS (SELECT 1 FROM sponsor_register_sales s WHERE s.sponsor_id = r.sponsor_id AND s.order_id = r.order_id)`;
  }

  /** Forget the shop's sign-in. The sales already counted stay. */
  async function disconnect(sponsorId: string): Promise<boolean> {
    return db.$transaction(async (tx) => {
      await forgetStrays(tx, sponsorId);
      return (await tx.sponsorRegister.deleteMany({ where: { sponsorId } })).count > 0;
    });
  }

  /** Connected registers whose next read is due, longest waiting first. */
  async function due(now: Date, limit: number): Promise<RegisterRow[]> {
    return (await db.sponsorRegister.findMany({ where: { state: 'on', nextReadAt: { lte: now } }, orderBy: { nextReadAt: 'asc' }, take: limit, select: SELECT })).map(asRow);
  }

  /** Registers of shops whose plan is over: read up to its end, then forgotten. */
  async function over(now: Date): Promise<RegisterRow[]> {
    return (await db.sponsorRegister.findMany({ where: { sponsor: { plan: { is: { status: 'ended', OR: [{ liveUntil: null }, { liveUntil: { lte: now } }] } } } }, select: SELECT })).map(asRow);
  }

  /** Whether that account already counts for another shop. Two on one would each count the other's sales. */
  async function taken(kind: contracts.RegisterKind, merchantId: string, sponsorId: string): Promise<boolean> {
    return (await db.sponsorRegister.count({ where: { kind, merchantId, sponsorId: { not: sponsorId } } })) > 0;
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
   * sale, and a return read twice comes off once. While reads are catching up a return can be seen before
   * the order it belongs to, so it waits; once `caughtUp`, one with no order of ours is forgotten. With
   * the discount known, each month the read covered is noted, so one with no sales is a counted nought.
   */
  async function record(row: RegisterRow, found: {
    readonly discountIds: readonly string[];
    readonly sales: ReadonlyArray<{ orderId: string; day: string; cents: number }>;
    readonly returns: ReadonlyArray<{ orderId: string; returnId: string; cents: number }>;
    readonly readTo: Date;
    readonly nextReadAt: Date;
    readonly months: readonly string[];
    readonly caughtUp: boolean;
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
          VALUES ${Prisma.join(found.returns.map((r) => Prisma.sql`(${row.sponsorId}, ${r.orderId}, ${r.returnId}, ${r.cents})`))}
          ON CONFLICT (sponsor_id, order_id, return_id) DO UPDATE SET cents = EXCLUDED.cents`;
      }
      if (found.caughtUp) await forgetStrays(tx, row.sponsorId);
      if (found.discountIds.length > 0) await tx.sponsorRegisterMonth.createMany({ data: found.months.map((month) => ({ sponsorId: row.sponsorId, tenantId: row.tenantId, month })), skipDuplicates: true });
      return true;
    });
  }

  /** Whether the shop's own register was read for that month, connected still or not. */
  async function counted(sponsorId: string, month: string): Promise<boolean> {
    return (await db.sponsorRegisterMonth.count({ where: { sponsorId, month } })) > 0;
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
   * the register alone, a nought too; a typed-in total only fills a month it was not. `tenantId` and `sponsorId`:
   * null is all of them.
   */
  async function sales(input: { since: string; tenantId: string | null; sponsorId: string | null }): Promise<RegisterSalesRow[]> {
    const { since, tenantId, sponsorId } = input;
    return db.$queryRaw<RegisterSalesRow[]>`
      WITH sold AS (
        SELECT to_char(s.day, 'YYYY-MM') AS month, s.sponsor_id, s.tenant_id,
          count(*) FILTER (WHERE COALESCE(r.cents, 0) = 0 OR r.cents < s.cents)::int AS orders,
          sum(GREATEST(s.cents - COALESCE(r.cents, 0), 0))::int AS cents
        FROM sponsor_register_sales s
        LEFT JOIN (SELECT sponsor_id, order_id, sum(cents) AS cents FROM sponsor_register_returns GROUP BY 1, 2) r
          ON r.sponsor_id = s.sponsor_id AND r.order_id = s.order_id
        WHERE s.day >= ${since}::date
        GROUP BY 1, 2, 3
      ), read AS (
        SELECT month, sponsor_id, tenant_id, orders, cents FROM sold
        UNION ALL
        SELECT m.month, m.sponsor_id, m.tenant_id, 0, 0 FROM sponsor_register_months m
        WHERE m.month >= ${since.slice(0, 7)}
          AND NOT EXISTS (SELECT 1 FROM sold WHERE sold.sponsor_id = m.sponsor_id AND sold.tenant_id = m.tenant_id AND sold.month = m.month)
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

  return { get, connect, disconnect, due, over, taken, renew, lost, later, record, counted, setTotal, sales };
}
