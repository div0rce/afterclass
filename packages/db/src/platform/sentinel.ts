// @quad/db — Sentinel's storage (docs/SENTINEL.md, ADR-0034): immutable policy versions, moderation
// suggestions with their version and evidence pointers, admins' blind second looks, and S-01's read.
// policy_versions and moderation_suggestions refuse UPDATE, DELETE and TRUNCATE.
import type { Prisma } from '../generated/prisma/client.js';
import { audit, type ContentReportRow } from './staff.js';
import { realPlayer, type Db } from './shared.js';

export interface NewSuggestion {
  readonly tenantId: string;
  readonly source: 'ucompute' | 'sentinel';
  readonly verdict: string;
  readonly subject: { readonly type: string; readonly id: string } | null;
  readonly reportId: string | null;
  readonly policyVersion: string;
  /** Ids and fixed names only: never a name, note or other player text. */
  readonly evidence: Record<string, unknown>;
  readonly shown?: boolean;
  readonly now: Date;
}

export interface SuggestionRow {
  readonly id: string;
  readonly reportId: string | null;
  readonly subjectType: string | null;
  readonly subjectId: string | null;
  readonly verdict: string;
  readonly policyVersion: string;
  readonly evidence: unknown;
  readonly shown: boolean | null;
}

/** S-01 per arm: decided reports with a second look, and how many of them staff decided the same way. */
export interface SentinelArmRow {
  readonly arm: 'shown' | 'held';
  readonly adjudicated: number;
  readonly agree: number;
  /** Of those, reports Sentinel cleared, and agreement on them (the guardrail). */
  readonly cleared: number;
  readonly agreeCleared: number;
  /** Of those, reports Sentinel flagged, and how many the second look found broke the rules. */
  readonly flagged: number;
  readonly flagRight: number;
}

const SUGGESTION = { id: true, reportId: true, subjectType: true, subjectId: true, verdict: true, policyVersion: true, evidence: true, shown: true } as const;

export function sentinel(db: Db) {
  /** Write each version unless it is already there. An existing version is never touched. */
  async function ensure(rows: ReadonlyArray<{ id: string; name: string; hash: string; content: unknown }>, now: Date): Promise<void> {
    await db.policyVersion.createMany({
      data: rows.map((r) => ({ id: r.id, name: r.name, hash: r.hash, content: r.content as Prisma.InputJsonValue, effectiveFrom: now })),
      skipDuplicates: true,
    });
  }

  /** Which of these ids are stored versions. */
  async function exist(ids: readonly string[]): Promise<Set<string>> {
    const rows = await db.policyVersion.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  }

  async function suggest(input: NewSuggestion): Promise<string> {
    const row = await db.moderationSuggestion.create({
      data: {
        tenantId: input.tenantId, source: input.source, verdict: input.verdict, subjectType: input.subject?.type ?? null, subjectId: input.subject?.id ?? null,
        reportId: input.reportId, policyVersion: input.policyVersion, evidence: input.evidence as Prisma.InputJsonObject, shown: input.shown ?? null, createdAt: input.now,
      },
      select: { id: true },
    });
    return row.id;
  }

  /** The latest Sentinel suggestion on each of these reports. */
  async function latestOnReports(tenantId: string, reportIds: readonly string[]): Promise<Map<string, SuggestionRow>> {
    if (reportIds.length === 0) return new Map();
    const rows = await db.moderationSuggestion.findMany({
      where: { tenantId, source: 'sentinel', reportId: { in: [...reportIds] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: SUGGESTION,
    });
    const out = new Map<string, SuggestionRow>();
    for (const r of rows) if (r.reportId && !out.has(r.reportId)) out.set(r.reportId, r);
    return out;
  }

  /** The latest automatic pre-screen flag on each of these things, keyed `type:id`. */
  async function latestFlags(tenantId: string, subjects: ReadonlyArray<{ type: string; id: string }>): Promise<Map<string, SuggestionRow>> {
    if (subjects.length === 0) return new Map();
    const rows = await db.moderationSuggestion.findMany({
      where: { tenantId, source: 'ucompute', verdict: 'flag', OR: subjects.map((s) => ({ subjectType: s.type, subjectId: s.id })) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: SUGGESTION,
    });
    const out = new Map<string, SuggestionRow>();
    for (const r of rows) if (!out.has(`${r.subjectType}:${r.subjectId}`)) out.set(`${r.subjectType}:${r.subjectId}`, r);
    return out;
  }

  /** Every open or upheld report about these things, oldest first. */
  async function reportsAbout(tenantId: string, subjects: ReadonlyArray<{ type: string; id: string }>): Promise<Array<{ id: string; targetType: string; targetId: string; status: string }>> {
    if (subjects.length === 0) return [];
    return db.contentReport.findMany({
      where: { tenantId, status: { in: ['open', 'resolved'] }, OR: subjects.map((s) => ({ targetType: s.type, targetId: s.id })) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, targetType: true, targetId: true, status: true },
    });
  }

  /** Note that this staff member saw these open reports on the desk. Only the first time counts. */
  async function viewed(tenantId: string, userId: string, reportIds: readonly string[], now: Date): Promise<void> {
    if (reportIds.length === 0) return;
    await db.reportView.createMany({ data: reportIds.map((reportId) => ({ reportId, userId, tenantId, createdAt: now })), skipDuplicates: true });
  }

  /** Whether this staff member saw this report on the open desk. */
  async function hasViewed(reportId: string, userId: string): Promise<boolean> {
    return (await db.reportView.findUnique({ where: { reportId_userId: { reportId, userId } }, select: { reportId: true } })) !== null;
  }

  /**
   * Decided reports at this campus waiting for a second look this admin may give: decided with a record of
   * the thing as staff judged it, not by this admin, not seen by them while open, no second look yet. Each
   * row carries that record (`judged`), so the admin sees what staff saw, not what the thing became. In a
   * fixed order nobody picks (a hash of the id), so the sample is not chosen.
   */
  async function secondLookQueue(tenantId: string, adminId: string, limit: number): Promise<Array<ContentReportRow & { judged: unknown }>> {
    return db.$queryRaw<Array<ContentReportRow & { judged: unknown }>>`
      SELECT r.id, r.target_type AS "targetType", r.target_id AS "targetId", r.reason, r.note, r.status, r.reporter_user_id AS "reporterUserId", r.created_at AS "createdAt",
        d.details->'judged' AS judged
      FROM content_reports r
      JOIN LATERAL (
        SELECT a.details FROM staff_actions a
        WHERE a.action IN ('report.resolve', 'report.dismiss') AND a.target_type = 'report' AND a.target_id = r.id AND a.details ? 'judged'
        ORDER BY a.created_at DESC, a.id DESC LIMIT 1
      ) d ON true
      WHERE r.tenant_id = ${tenantId} AND r.status IN ('resolved', 'dismissed') AND r.resolved_by_user_id IS DISTINCT FROM ${adminId}
        AND NOT EXISTS (SELECT 1 FROM report_views v WHERE v.report_id = r.id AND v.user_id = ${adminId})
        AND NOT EXISTS (SELECT 1 FROM staff_actions a WHERE a.action = 'report.second_look' AND a.target_type = 'report' AND a.target_id = r.id)
      ORDER BY md5(r.id), r.id
      LIMIT ${limit}`;
  }

  /** Record a second look, once per report, never by the admin who decided it or one who saw it while open. */
  async function secondLook(input: { tenantId: string; reportId: string; adminId: string; label: 'breaks' | 'fine' }): Promise<'ok' | 'not_found' | 'own' | 'seen' | 'done'> {
    return db.$transaction(async (tx) => {
      // One second look per report: two admins at the same moment wait for each other here, and the second finds the first.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`second-look:${input.reportId}`}))`;
      const report = await tx.contentReport.findFirst({ where: { id: input.reportId, tenantId: input.tenantId, status: { in: ['resolved', 'dismissed'] } }, select: { resolvedByUserId: true } });
      if (!report) return 'not_found';
      if (report.resolvedByUserId === input.adminId) return 'own';
      if (await tx.reportView.findUnique({ where: { reportId_userId: { reportId: input.reportId, userId: input.adminId } }, select: { reportId: true } })) return 'seen';
      if (await tx.staffAction.findFirst({ where: { action: 'report.second_look', targetType: 'report', targetId: input.reportId }, select: { id: true } })) return 'done';
      await audit(tx, { tenantId: input.tenantId, actorId: input.adminId, action: 'report.second_look', targetType: 'report', targetId: input.reportId, details: { label: 'a report', look: input.label } });
      return 'ok';
    });
  }

  /**
   * S-01's read (docs/EXPERIMENTS.md): decided reports with a second look, per arm. A report's arm is its
   * latest Sentinel suggestion made before staff decided it (a report decided without the desk ever
   * showing it has none and is left out). Agreement: staff upheld it and the second look says it breaks
   * the rules, or staff dismissed it and the second look says it is fine. Reports filed by load-test
   * accounts are left out.
   */
  async function read(tenantId: string | null): Promise<SentinelArmRow[]> {
    return db.$queryRaw<SentinelArmRow[]>`
      WITH decided AS (
        SELECT r.id, r.status, r.resolved_at FROM content_reports r
        WHERE r.status IN ('resolved', 'dismissed') AND r.resolved_at IS NOT NULL AND (${tenantId}::text IS NULL OR r.tenant_id = ${tenantId}) AND ${realPlayer('r.reporter_user_id')}
      ), arm AS (
        SELECT DISTINCT ON (s.report_id) s.report_id, s.shown, s.verdict
        FROM moderation_suggestions s JOIN decided d ON d.id = s.report_id
        WHERE s.source = 'sentinel' AND s.created_at <= d.resolved_at
        ORDER BY s.report_id, s.created_at DESC, s.id DESC
      ), look AS (
        SELECT DISTINCT ON (a.target_id) a.target_id AS report_id, a.details->>'look' AS label
        FROM staff_actions a WHERE a.action = 'report.second_look' AND a.target_type = 'report'
        ORDER BY a.target_id, a.created_at, a.id
      )
      SELECT CASE WHEN arm.shown THEN 'shown' ELSE 'held' END AS arm,
        count(*)::int AS adjudicated,
        count(*) FILTER (WHERE (d.status = 'resolved') = (look.label = 'breaks'))::int AS agree,
        count(*) FILTER (WHERE arm.verdict = 'clear')::int AS cleared,
        count(*) FILTER (WHERE arm.verdict = 'clear' AND (d.status = 'resolved') = (look.label = 'breaks'))::int AS "agreeCleared",
        count(*) FILTER (WHERE arm.verdict = 'flag')::int AS flagged,
        count(*) FILTER (WHERE arm.verdict = 'flag' AND look.label = 'breaks')::int AS "flagRight"
      FROM decided d JOIN arm ON arm.report_id = d.id JOIN look ON look.report_id = d.id
      GROUP BY 1 ORDER BY 1`;
  }

  return { ensure, exist, suggest, latestOnReports, latestFlags, reportsAbout, viewed, hasViewed, secondLookQueue, secondLook, read };
}
