// @quad/db — what staff work from: player reports about content, and the record of what was decided.
import type { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db } from './shared.js';
import { isUniqueViolation } from './shared.js';

export interface StaffActionInput {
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
  /** File a report. One per player per thing: filing again changes nothing. */
  async function report(input: { tenantId: string; reporterUserId: string; targetType: string; targetId: string; reason: string; note: string | null }): Promise<'created' | 'duplicate'> {
    try {
      await db.contentReport.create({ data: input });
      return 'created';
    } catch (e) {
      if (isUniqueViolation(e)) return 'duplicate';
      throw e;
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

  /** Close an open report. False when it was not open (already handled, or another university's). */
  async function resolveReport(input: { tenantId: string; id: string; status: 'resolved' | 'dismissed'; byUserId: string; now: Date }): Promise<boolean> {
    const res = await db.contentReport.updateMany({
      where: { id: input.id, tenantId: input.tenantId, status: 'open' },
      data: { status: input.status, resolvedByUserId: input.byUserId, resolvedAt: input.now },
    });
    return res.count === 1;
  }

  /** Close every open report about one thing at once (it was taken down, or cleared). */
  async function resolveReportsAbout(input: { tenantId: string; targetType: string; targetId: string; status: 'resolved' | 'dismissed'; byUserId: string; now: Date }): Promise<number> {
    const res = await db.contentReport.updateMany({
      where: { tenantId: input.tenantId, targetType: input.targetType, targetId: input.targetId, status: 'open' },
      data: { status: input.status, resolvedByUserId: input.byUserId, resolvedAt: input.now },
    });
    return res.count;
  }

  return { report, reports, resolveReport, resolveReportsAbout, audit: (entry: StaffActionInput) => audit(db, entry) };
}
