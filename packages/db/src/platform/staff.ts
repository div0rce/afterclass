// @quad/db — what staff work from: player reports about content, and the record of what was decided.
import type { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db } from './shared.js';
import { isUniqueViolation } from './shared.js';
import type { LedgerCursor as PageCursor } from './economy.js';

/** Rows older than a cursor, by time then id, so rows sharing a millisecond are never skipped or repeated. */
export const after = (before?: PageCursor) => (before ? { OR: [{ createdAt: { lt: before.at } }, { createdAt: before.at, id: { lt: before.id } }] } : {});

export interface StaffActionInput {
  /** The university it happened at, which is whose staff see it. Absent for platform-wide work. */
  readonly tenantId?: string;
  readonly actorId: string;
  /** What was done, as `thing.verb`: "school.approve". */
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  /** Facts worth keeping about the action. Never an email address or a phone number. */
  readonly details?: Record<string, unknown>;
}

/**
 * Record one staff action. Pass the open transaction so the action and its record commit together.
 * staff_actions is append-only: the database rejects UPDATE and DELETE.
 */
export async function audit(conn: Conn, entry: StaffActionInput): Promise<void> {
  const { details, ...rest } = entry;
  await conn.staffAction.create({ data: { ...rest, ...(details ? { details: details as Prisma.InputJsonObject } : {}) } });
}

export interface ContentReportRow {
  readonly id: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly reason: string;
  readonly note: string | null;
  readonly status: string;
  readonly reporterUserId: string;
  readonly createdAt: Date;
}

export function staff(db: Db) {
  type About = { reporterUserId: string; targetType: string; targetId: string };
  /** This reporter's latest report about one thing. */
  const latest = (input: About) =>
    db.contentReport.findFirst({ where: { reporterUserId: input.reporterUserId, targetType: input.targetType, targetId: input.targetId }, orderBy: { round: 'desc' }, select: { id: true, round: true, status: true } });

  /**
   * File a report. One open report per player per thing: filing again before staff decide changes
   * nothing. Once they have decided, a new report is a new round (the name may have changed since);
   * the decided one stays exactly as it was.
   */
  async function report(input: About & { tenantId: string; reason: string; note: string | null }): Promise<'created' | 'duplicate'> {
    const last = await latest(input);
    if (last?.status === 'open') return 'duplicate';
    try {
      await db.contentReport.create({ data: { ...input, round: (last?.round ?? -1) + 1 } });
      return 'created';
    } catch (e) {
      if (isUniqueViolation(e)) return 'duplicate';
      throw e;
    }
  }

  /**
   * File the automatic pre-screen's report about a newly chosen name. If the last one is still open,
   * it moves to the new name (new note and time): staff will judge the name they see. If staff already
   * decided it, that decision is kept as it was and the new name gets a report of its own, so each
   * name's report and decision time stay readable (U-01, docs/UCOMPUTE.md §2a). Returns the report's id.
   */
  async function flagAutomatic(input: About & { tenantId: string; reason: string; note: string; now: Date }): Promise<string | null> {
    const { now, ...data } = input;
    const last = await latest(input);
    if (last?.status === 'open') {
      await db.contentReport.update({ where: { id: last.id }, data: { reason: input.reason, note: input.note, createdAt: now } });
      return last.id;
    }
    try {
      return (await db.contentReport.create({ data: { ...data, createdAt: now, round: (last?.round ?? -1) + 1 }, select: { id: true } })).id;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e; // a flag filed at the same moment got there first
      return (await latest(input))?.id ?? null;
    }
  }

  async function reports(tenantId: string, status: string, limit: number): Promise<ContentReportRow[]> {
    return db.contentReport.findMany({
      where: { tenantId, status },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true, targetType: true, targetId: true, reason: true, note: true, status: true, reporterUserId: true, createdAt: true },
    });
  }

  /**
   * Close an open report, with its record, together. False (and no record) when it was not open:
   * already handled, or another university's. `details` go on the record: Sentinel's suggestion and the
   * reported thing as staff judged it (docs/SENTINEL.md §4), and `via` when a guild or item action closed it.
   */
  async function resolveReport(input: { tenantId: string; id: string; status: 'resolved' | 'dismissed'; byUserId: string; now: Date; details?: Record<string, unknown> }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const res = await tx.contentReport.updateMany({
        where: { id: input.id, tenantId: input.tenantId, status: 'open' },
        data: { status: input.status, resolvedByUserId: input.byUserId, resolvedAt: input.now },
      });
      if (res.count !== 1) return false;
      await audit(tx, {
        tenantId: input.tenantId, actorId: input.byUserId, action: input.status === 'resolved' ? 'report.resolve' : 'report.dismiss',
        targetType: 'report', targetId: input.id, details: { ...input.details, label: 'a report' },
      });
      return true;
    });
  }

  /** One open report at this university, or null. */
  async function openReport(tenantId: string, id: string): Promise<ContentReportRow | null> {
    return db.contentReport.findFirst({
      where: { id, tenantId, status: 'open' },
      select: { id: true, targetType: true, targetId: true, reason: true, note: true, status: true, reporterUserId: true, createdAt: true },
    });
  }

  /** Every open report about one thing, oldest first: what a guild or item action answers. */
  async function openReportsAbout(tenantId: string, targetType: string, targetId: string): Promise<ContentReportRow[]> {
    return db.contentReport.findMany({
      where: { tenantId, targetType, targetId, status: 'open' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, targetType: true, targetId: true, reason: true, note: true, status: true, reporterUserId: true, createdAt: true },
    });
  }

  /** What staff did at this university, newest first. `before` continues from the last row of the previous page. */
  async function activity(tenantId: string, limit: number, before?: PageCursor): Promise<Array<{ id: string; actorId: string; action: string; targetType: string; targetId: string; details: unknown; createdAt: Date }>> {
    return db.staffAction.findMany({
      where: { tenantId, ...after(before) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: Math.max(1, Math.min(limit, 101)),
      select: { id: true, actorId: true, action: true, targetType: true, targetId: true, details: true, createdAt: true },
    });
  }

  /** Open reports about each of these things, as a count per target id. */
  async function openReportCounts(tenantId: string, targetType: string, targetIds: readonly string[]): Promise<Map<string, number>> {
    if (targetIds.length === 0) return new Map();
    const rows = await db.contentReport.groupBy({ by: ['targetId'], where: { tenantId, targetType, status: 'open', targetId: { in: [...targetIds] } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.targetId, r._count._all]));
  }

  return { report, flagAutomatic, reports, resolveReport, openReport, openReportsAbout, activity, openReportCounts, audit: (entry: StaffActionInput) => audit(db, entry) };
}
