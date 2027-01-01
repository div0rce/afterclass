// apps/api — Sentinel on the staff desk (docs/SENTINEL.md §4, ADR-0034). For each report the desk lists,
// Sentinel gathers the evidence that already exists, triages it with the pure policy in @quad/core, and
// stores the suggestion with its policy version and evidence pointers before the desk shows it. A report in
// S-01's held-back arm, and every closed report, shows the version only. Sentinel never decides: staff close
// every report, and every way of closing one records the suggestion and the thing as staff judged it.
import { platform as contracts, type art } from '@quad/core';
import { rejectName } from '@quad/config';
import type { ContentReportRow, SuggestionRow } from '@quad/db';
import type { Platform } from './platform.js';
import { toCard } from './http.js';
import { LEGACY_REPORTS, canonical, policyVersions } from './policies.js';

/** A report as the desk shows it, with the stored row and the reported thing's current name (null when it is gone). */
export interface Shown {
  readonly row: ContentReportRow;
  readonly name: string | null;
  readonly report: contracts.StaffReport;
}

/** Reports as the desk shows them: the reported thing itself goes along, so staff judge what they can see and not a name. */
export async function presentReports(platform: Platform, rows: readonly ContentReportRow[]): Promise<Shown[]> {
  const { repo } = platform;
  const [cards, guilds] = await Promise.all([
    repo.accounts.cards([...rows.map((r) => r.reporterUserId), ...rows.filter((r) => r.targetType === 'player').map((r) => r.targetId)]),
    repo.guilds.byIds(rows.filter((r) => r.targetType === 'guild').map((r) => r.targetId)),
  ]);
  const out: Shown[] = [];
  for (const r of rows) {
    let target = r.targetId;
    let label = r.targetId;
    let name: string | null = null;
    let shown: Pick<contracts.StaffReport, 'card' | 'guild' | 'item' | 'event'> = {};
    if (r.targetType === 'guild') {
      const g = guilds.find((x) => x.id === r.targetId);
      if (g) {
        [target, label, name] = [g.slug, g.name, g.name];
        shown = { guild: { name: g.name, ...(g.tag ? { tag: g.tag } : {}), ...(g.description ? { description: g.description } : {}), status: g.status } };
      }
    } else if (r.targetType === 'player') {
      const card = cards.get(r.targetId);
      if (card) {
        [target, label, name] = [card.handle, `@${card.handle}`, card.handle];
        shown = { card: toCard(card) };
      }
    } else if (r.targetType === 'club_event') {
      const e = await repo.clubs.event(r.targetId);
      if (e) {
        [label, name] = [e.title, e.title];
        shown = { event: { title: e.title, place: e.place, startsAt: e.startsAt.toISOString(), club: e.club.name, status: e.status } };
      }
    } else {
      const item = await repo.economy.getItem(r.targetId);
      if (item) {
        [label, name] = [item.name, item.name];
        shown = {
          item: {
            kind: item.kind as art.ItemKind, name: item.name, ...(item.description ? { description: item.description } : {}), art: item.art as art.ItemArt,
            status: item.status, source: item.source, ...(item.creatorHandle ? { creator: item.creatorHandle } : {}),
          },
        };
      }
    }
    const reporter = cards.get(r.reporterUserId)?.handle;
    out.push({
      row: r, name,
      report: {
        id: r.id, targetType: r.targetType as contracts.ReportTarget, target, label, reason: r.reason as contracts.ReportReason,
        ...(r.note ? { note: r.note } : {}), ...(reporter ? { reporter } : {}), at: r.createdAt.toISOString(), ...shown,
      },
    });
  }
  return out;
}

/** The reported thing as staff judged it, without its status (which would say how they decided). */
export type Judged = Pick<contracts.StaffReport, 'target' | 'label' | 'card' | 'guild' | 'item' | 'event'>;

export function judgedOf(report: contracts.StaffReport): Judged {
  const { target, label, card, guild, item, event } = report;
  const strip = <T extends { status?: string }>(x: T): Omit<T, 'status'> => Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'status')) as Omit<T, 'status'>;
  return { target, label, ...(card ? { card } : {}), ...(guild ? { guild: strip(guild) } : {}), ...(item ? { item: strip(item) } : {}), ...(event ? { event: strip(event) } : {}) };
}

const view = (s: SuggestionRow): contracts.SentinelView =>
  s.shown
    ? { id: s.id, policy: s.policyVersion, shown: true, verdict: s.verdict as contracts.SentinelVerdict, why: contracts.triage(s.evidence as contracts.SentinelEvidence).why, evidence: s.evidence as contracts.SentinelEvidence }
    : { id: s.id, policy: s.policyVersion, shown: false };

/** Triage these reports now, storing a suggestion for each whose version or evidence differs from its last one. Returns each one's latest. */
export async function triageNow(platform: Platform, tenantId: string, shown: readonly Shown[]): Promise<Map<string, SuggestionRow>> {
  const { sentinel } = platform.repo;
  const latest = await sentinel.latestOnReports(tenantId, shown.map((s) => s.row.id));
  if (shown.length === 0) return latest;
  const versions = await policyVersions(platform);
  const subjects = shown.map((s) => ({ type: s.row.targetType, id: s.row.targetId }));
  const [about, flags] = await Promise.all([sentinel.reportsAbout(tenantId, subjects), sentinel.latestFlags(tenantId, subjects)]);
  const out = new Map<string, SuggestionRow>();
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
      out.set(row.id, last);
      continue;
    }
    const isShown = contracts.sentinelArm(row.id) === 'shown';
    const id = await sentinel.suggest({
      tenantId, source: 'sentinel', verdict, subject: { type: row.targetType, id: row.targetId }, reportId: row.id, policyVersion: policy,
      evidence: evidence as unknown as Record<string, unknown>, shown: isShown, now: platform.now(),
    });
    out.set(row.id, { id, reportId: row.id, subjectType: row.targetType, subjectId: row.targetId, verdict, policyVersion: policy, evidence, shown: isShown });
  }
  return out;
}

/**
 * Sentinel's view of each report the desk lists to `viewerId`, by report id. Open reports are triaged now
 * and the viewer is noted as having seen them (S-01's second look is never theirs). A closed report shows
 * the version of its suggestion only, or the legacy version when staff decided it without one, so every
 * report on every list resolves to a stored version and no list shows a decided report's verdict.
 */
export async function sentinelViews(platform: Platform, tenantId: string, viewerId: string, shown: readonly Shown[], open: boolean): Promise<Map<string, contracts.SentinelView>> {
  if (!open) {
    const latest = await platform.repo.sentinel.latestOnReports(tenantId, shown.map((s) => s.row.id));
    return new Map(shown.map(({ row }) => {
      const s = latest.get(row.id);
      return [row.id, s ? { id: s.id, policy: s.policyVersion, shown: false } : { policy: LEGACY_REPORTS.id, shown: false }];
    }));
  }
  const latest = await triageNow(platform, tenantId, shown);
  await platform.repo.sentinel.viewed(tenantId, viewerId, shown.map((s) => s.row.id), platform.now());
  return new Map([...latest].map(([id, s]) => [id, view(s)]));
}

/**
 * Close these open reports as one staff member's decision. Each gets its record: the Sentinel suggestion it
 * had (one is made now if the desk never triaged it), its S-01 arm, whether this decider saw it on the desk,
 * and the thing as they judged it, taken before any guild or item action changes it. Call `prepare` before
 * that action and `close` after it. `via` names the action, when one closed the reports.
 */
export async function prepareClose(platform: Platform, tenantId: string, deciderId: string, rows: readonly ContentReportRow[], via?: string) {
  const { sentinel, staff } = platform.repo;
  const shown = await presentReports(platform, rows);
  const known = await sentinel.latestOnReports(tenantId, rows.map((r) => r.id));
  const fresh = await triageNow(platform, tenantId, shown.filter((s) => !known.has(s.row.id)));
  const records = await Promise.all(shown.map(async ({ row, report }) => {
    const s = known.get(row.id) ?? fresh.get(row.id);
    const seen = await sentinel.hasViewed(row.id, deciderId);
    const details = {
      ...(s ? { sentinel: { suggestion: s.id, policy: s.policyVersion, verdict: s.verdict, shown: s.shown, seen } } : {}),
      judged: judgedOf(report),
      ...(via ? { via } : {}),
    };
    return { id: row.id, details };
  }));
  return {
    /** Close every prepared report still open. The number closed. */
    async close(status: 'resolved' | 'dismissed'): Promise<number> {
      let n = 0;
      for (const r of records) {
        if (await staff.resolveReport({ tenantId, id: r.id, status, byUserId: deciderId, now: platform.now(), details: r.details })) n += 1;
      }
      return n;
    },
  };
}
