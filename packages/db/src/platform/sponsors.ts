// @quad/db — sponsors, their placements and the slot counts (docs/SPONSORS.md). The pipeline:
//
//   draft      made by one staff member; nobody sees it
//   approved   a second staff member looked at it (never the one who made it: a CHECK holds that).
//              Live while now is inside [starts_at, ends_at), scheduled before, ended after.
//   ended      pulled by staff before its window closed, or a draft thrown away
//
// Views and clicks are aggregate day counts in daily_counters (metric sponsor_view / sponsor_click, key
// the placement id). Who saw or clicked is never stored, and a load-test account adds nothing.
import type { Db } from './shared.js';
import { audit } from './staff.js';

export interface SponsorRow {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly notes: string;
}

export interface PlacementRow {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string; readonly category: string };
  readonly tenantId: string | null;
  readonly slot: string;
  readonly eventSlug: string | null;
  readonly text: string;
  readonly imageUrl: string | null;
  readonly link: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly status: 'draft' | 'approved' | 'ended';
  readonly createdByUserId: string;
  readonly reviewedByUserId: string | null;
}

export interface PlacementInput {
  readonly sponsorId: string;
  readonly tenantId: string | null;
  readonly slot: string;
  readonly eventSlug: string | null;
  readonly text: string;
  readonly imageUrl: string | null;
  readonly link: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

const SELECT = {
  id: true, tenantId: true, slot: true, eventSlug: true, text: true, imageUrl: true, link: true, startsAt: true, endsAt: true,
  status: true, createdByUserId: true, reviewedByUserId: true, sponsor: { select: { id: true, name: true, category: true } },
} as const;

type Raw = Omit<PlacementRow, 'status'> & { status: string };
const asRow = (r: Raw): PlacementRow => ({ ...r, status: r.status as PlacementRow['status'] });

/** Placements a viewer at `tenantId` (null: signed out) may be shown: their campus's and every campus's. */
const seenAt = (tenantId: string | null) => (tenantId ? { OR: [{ tenantId: null }, { tenantId }] } : { tenantId: null });

export function sponsors(db: Db) {
  async function createSponsor(input: { name: string; category: string; notes: string; byUserId: string; tenantId: string }): Promise<SponsorRow> {
    return db.$transaction(async (tx) => {
      const row = await tx.sponsor.create({
        data: { name: input.name, category: input.category, notes: input.notes, createdByUserId: input.byUserId },
        select: { id: true, name: true, category: true, notes: true },
      });
      await audit(tx, { tenantId: input.tenantId, actorId: input.byUserId, action: 'sponsor.create', targetType: 'sponsor', targetId: row.id, details: { label: row.name, category: row.category } });
      return row;
    });
  }

  async function listSponsors(): Promise<SponsorRow[]> {
    return db.sponsor.findMany({ select: { id: true, name: true, category: true, notes: true }, orderBy: { name: 'asc' } });
  }

  async function getSponsor(id: string): Promise<SponsorRow | null> {
    return db.sponsor.findUnique({ where: { id }, select: { id: true, name: true, category: true, notes: true } });
  }

  async function createPlacement(input: PlacementInput & { byUserId: string; actorTenantId: string }): Promise<PlacementRow> {
    const { byUserId, actorTenantId, ...data } = input;
    return db.$transaction(async (tx) => {
      const row = asRow(await tx.sponsorPlacement.create({ data: { ...data, createdByUserId: byUserId }, select: SELECT }));
      await audit(tx, {
        tenantId: row.tenantId ?? actorTenantId, actorId: byUserId, action: 'sponsor.placement.create', targetType: 'sponsor_placement', targetId: row.id,
        details: { label: `${row.sponsor.name} · ${row.slot}` },
      });
      return row;
    });
  }

  async function getPlacement(id: string): Promise<PlacementRow | null> {
    const row = await db.sponsorPlacement.findUnique({ where: { id }, select: SELECT });
    return row ? asRow(row) : null;
  }

  /** Staff: every placement a campus's staff can see (null: the operator, everything), newest window first. */
  async function listPlacements(tenantId: string | null, limit: number): Promise<PlacementRow[]> {
    const rows = await db.sponsorPlacement.findMany({ where: tenantId ? seenAt(tenantId) : {}, select: SELECT, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], take: limit });
    return rows.map(asRow);
  }

  /** The approved placements live in a slot at `now` for a viewer at a campus (null: signed out). */
  async function live(input: { slot: string; eventSlug: string | null; tenantId: string | null; now: Date }): Promise<PlacementRow[]> {
    const rows = await db.sponsorPlacement.findMany({
      where: {
        slot: input.slot, status: 'approved', startsAt: { lte: input.now }, endsAt: { gt: input.now },
        ...(input.slot === 'event' ? { eventSlug: input.eventSlug ?? '' } : {}),
        ...seenAt(input.tenantId),
      },
      select: SELECT,
      orderBy: { id: 'asc' },
    });
    return rows.map(asRow);
  }

  /**
   * The second staff member approves a draft. Null when it is not a draft, its window is over, or
   * the approver made it (the two-person rule; the database refuses that too).
   */
  async function approve(input: { id: string; byUserId: string; actorTenantId: string; now: Date }): Promise<PlacementRow | null> {
    return db.$transaction(async (tx) => {
      const changed = await tx.sponsorPlacement.updateMany({
        where: { id: input.id, status: 'draft', endsAt: { gt: input.now }, createdByUserId: { not: input.byUserId } },
        data: { status: 'approved', reviewedAt: input.now, reviewedByUserId: input.byUserId },
      });
      if (changed.count === 0) return null;
      const row = asRow(await tx.sponsorPlacement.findUniqueOrThrow({ where: { id: input.id }, select: SELECT }));
      await audit(tx, {
        tenantId: row.tenantId ?? input.actorTenantId, actorId: input.byUserId, action: 'sponsor.placement.approve', targetType: 'sponsor_placement', targetId: row.id,
        details: { label: `${row.sponsor.name} · ${row.slot}`, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString() },
      });
      return row;
    });
  }

  /** Pull a draft or an approved placement. Null when it already ended. */
  async function end(input: { id: string; byUserId: string; actorTenantId: string; reason: string; now: Date }): Promise<PlacementRow | null> {
    return db.$transaction(async (tx) => {
      const changed = await tx.sponsorPlacement.updateMany({
        where: { id: input.id, status: { in: ['draft', 'approved'] }, endsAt: { gt: input.now } },
        data: { status: 'ended', endedAt: input.now, endedByUserId: input.byUserId },
      });
      if (changed.count === 0) return null;
      const row = asRow(await tx.sponsorPlacement.findUniqueOrThrow({ where: { id: input.id }, select: SELECT }));
      await audit(tx, {
        tenantId: row.tenantId ?? input.actorTenantId, actorId: input.byUserId, action: 'sponsor.placement.end', targetType: 'sponsor_placement', targetId: row.id,
        details: { label: `${row.sponsor.name} · ${row.slot}`, reason: input.reason },
      });
      return row;
    });
  }

  /**
   * One more view or click on a slot line, at the viewer's campus ('' signed out). A signed-in
   * load-test account adds nothing. One statement, so counts landing together add up.
   */
  async function count(input: { day: string; tenantId: string; metric: string; key: string; userId: string | null }): Promise<void> {
    await db.$executeRaw`
      INSERT INTO daily_counters (day, tenant_id, metric, key, n)
      SELECT ${input.day}::date, ${input.tenantId}, ${input.metric}, ${input.key}, 1
      WHERE ${input.userId}::text IS NULL OR EXISTS (SELECT 1 FROM "User" WHERE id = ${input.userId} AND NOT "isSynthetic")
      ON CONFLICT (day, tenant_id, metric, key) DO UPDATE SET n = daily_counters.n + 1`;
  }

  /** Total views and clicks per key, over every campus and day. */
  async function totals(keys: readonly string[]): Promise<Map<string, { views: number; clicks: number }>> {
    const out = new Map<string, { views: number; clicks: number }>(keys.map((k) => [k, { views: 0, clicks: 0 }]));
    if (keys.length === 0) return out;
    const rows = await db.dailyCounter.groupBy({
      by: ['metric', 'key'],
      where: { metric: { in: ['sponsor_view', 'sponsor_click'] }, key: { in: [...keys] } },
      _sum: { n: true },
    });
    for (const r of rows) {
      const t = out.get(r.key);
      if (!t) continue;
      if (r.metric === 'sponsor_view') t.views = r._sum.n ?? 0;
      else t.clicks = r._sum.n ?? 0;
    }
    return out;
  }

  return { createSponsor, listSponsors, getSponsor, createPlacement, getPlacement, listPlacements, live, approve, end, count, totals };
}
