// apps/api — Sentinel on the staff desk (docs/SENTINEL.md §4, ADR-0029). For each report the desk lists,
// Sentinel gathers the evidence that already exists, triages it with the pure policy in @quad/core, and
// stores the suggestion with its policy version and evidence pointers before the desk shows it. A report in
// S-01's held-back arm shows the version only. Sentinel never decides: staff close every report.
import { platform as contracts } from '@quad/core';
import { rejectName } from '@quad/config';
import type { ContentReportRow, SuggestionRow } from '@quad/db';
import type { Platform } from './platform.js';
import { canonical, policyVersions } from './policies.js';

/** A report as the desk shows it, with the stored row and the reported thing's current name (null when it is gone). */
export interface Shown {
  readonly row: ContentReportRow;
  readonly name: string | null;
  readonly report: contracts.StaffReport;
}

const view = (s: SuggestionRow): contracts.SentinelView =>
  s.shown
    ? { id: s.id, policy: s.policyVersion, shown: true, verdict: s.verdict as contracts.SentinelVerdict, why: contracts.triage(s.evidence as contracts.SentinelEvidence).why, evidence: s.evidence as contracts.SentinelEvidence }
    : { id: s.id, policy: s.policyVersion, shown: false };

/**
 * Sentinel's view of each report, by report id. `triageOpen`: triage the open reports now, storing a new
 * suggestion when the version or the evidence differs from the last one; otherwise only stored suggestions
 * are read (a closed report keeps the one staff saw).
 */
export async function sentinelViews(platform: Platform, tenantId: string, shown: readonly Shown[], triageOpen: boolean): Promise<Map<string, contracts.SentinelView>> {
  const { sentinel } = platform.repo;
  const ids = shown.map((s) => s.row.id);
  const latest = await sentinel.latestOnReports(tenantId, ids);
  if (!triageOpen) return new Map([...latest].map(([id, s]) => [id, view(s)]));

  const versions = await policyVersions(platform);
  const subjects = shown.map((s) => ({ type: s.row.targetType, id: s.row.targetId }));
  const [about, flags] = await Promise.all([sentinel.reportsAbout(tenantId, subjects), sentinel.latestFlags(tenantId, subjects)]);
  const out = new Map<string, contracts.SentinelView>();
  for (const { row, name } of shown) {
    const same = about.filter((r) => r.targetType === row.targetType && r.targetId === row.targetId);
    const flag = flags.get(`${row.targetType}:${row.targetId}`);
    const rule = name === null ? null : rejectName(name);
    const evidence: contracts.SentinelEvidence = {
      rule: rule ? { id: rule, version: versions.names as string } : null,
      ucompute: flag ? { suggestion: flag.id, category: String((flag.evidence as { category?: unknown }).category ?? 'other'), version: flag.policyVersion } : null,
      reports: same.filter((r) => r.status === 'open').map((r) => r.id),
      upheld: same.filter((r) => r.status === 'resolved').map((r) => r.id),
    };
    const policy = versions.sentinel as string;
    const { verdict } = contracts.triage(evidence);
    const last = latest.get(row.id);
    if (last && last.policyVersion === policy && last.verdict === verdict && canonical(last.evidence) === canonical(evidence)) {
      out.set(row.id, view(last));
      continue;
    }
    const isShown = contracts.sentinelArm(row.id) === 'shown';
    const id = await sentinel.suggest({
      tenantId, source: 'sentinel', verdict, subject: { type: row.targetType, id: row.targetId }, reportId: row.id, policyVersion: policy,
      evidence: evidence as unknown as Record<string, unknown>, shown: isShown, now: platform.now(),
    });
    out.set(row.id, view({ id, reportId: row.id, subjectType: row.targetType, subjectId: row.targetId, verdict, policyVersion: policy, evidence, shown: isShown }));
  }
  return out;
}
