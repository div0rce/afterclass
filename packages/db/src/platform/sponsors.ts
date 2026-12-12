// @quad/db — sponsors, their placements and the slot counts (docs/SPONSORS.md). The pipeline:
//
//   draft      made by one staff member; nobody sees it
//   approved   a second staff member looked at it (never the one who made it: a CHECK holds that).
//              Live while now is inside [starts_at, ends_at), scheduled before, ended after.
//   ended      pulled by staff before its window closed, or a draft thrown away
//
// Views and clicks are aggregate day counts in daily_counters (metric sponsor_view / sponsor_click, key
// the placement id). Who saw or clicked is never stored, and a load-test account adds nothing.
//
// Coupons (§9): a placement may carry an offer; a player claims one code for it, unique everywhere.
// A code is redeemed once, by one conditional UPDATE (`redeemed_at IS NULL`), so two redemptions racing
// cannot both win. Claims and redemptions are day counts too (coupon_claim / coupon_redeem).
import { randomInt } from 'node:crypto';
import { platform as contracts } from '@quad/core';
import { isUniqueViolation, type Db, type Tx } from './shared.js';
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
  readonly coupon: string | null;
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
  readonly coupon: string | null;
}

/** A claimed code with what it is for. */
export interface CouponRow {
  readonly id: string;
  readonly code: string;
  readonly userId: string;
  readonly tenantId: string;
  readonly claimedAt: Date;
  readonly redeemedAt: Date | null;
  readonly redeemKey: string | null;
  readonly placement: { readonly id: string; readonly tenantId: string | null; readonly endsAt: Date; readonly coupon: string | null; readonly sponsor: { readonly name: string } };
}

export interface SponsorMonthRow {
  readonly month: string;
  readonly sponsorId: string;
  readonly sponsorName: string;
  readonly views: number;
  readonly clicks: number;
  readonly claimed: number;
  readonly redeemed: number;
}

export interface LineTotals {
  views: number;
  clicks: number;
  claimed: number;
  redeemed: number;
}

const SELECT = {
  id: true, tenantId: true, slot: true, eventSlug: true, text: true, imageUrl: true, link: true, startsAt: true, endsAt: true,
  status: true, createdByUserId: true, reviewedByUserId: true, coupon: true, sponsor: { select: { id: true, name: true, category: true } },
} as const;

const CODE_SELECT = {
  id: true, code: true, userId: true, tenantId: true, claimedAt: true, redeemedAt: true, redeemKey: true,
  placement: { select: { id: true, tenantId: true, endsAt: true, coupon: true, sponsor: { select: { name: true } } } },
} as const;

/** One more on a day counter, unless `userId` is a load-test account. One statement, so counts landing together add up. */
async function bump(conn: Db | Tx, input: { day: string; tenantId: string; metric: string; key: string; userId: string | null }): Promise<void> {
  await conn.$executeRaw`
    INSERT INTO daily_counters (day, tenant_id, metric, key, n)
    SELECT ${input.day}::date, ${input.tenantId}, ${input.metric}, ${input.key}, 1
    WHERE ${input.userId}::text IS NULL OR EXISTS (SELECT 1 FROM "User" WHERE id = ${input.userId} AND NOT "isSynthetic")
    ON CONFLICT (day, tenant_id, metric, key) DO UPDATE SET n = daily_counters.n + 1`;
}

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
    await bump(db, input);
  }

  /** Total views, clicks, codes claimed and codes redeemed per key, over every campus and day. */
  async function totals(keys: readonly string[]): Promise<Map<string, LineTotals>> {
    const out = new Map<string, LineTotals>(keys.map((k) => [k, { views: 0, clicks: 0, claimed: 0, redeemed: 0 }]));
    if (keys.length === 0) return out;
    const rows = await db.dailyCounter.groupBy({
      by: ['metric', 'key'],
      where: { metric: { in: [...contracts.SPONSOR_REPORT_METRICS] }, key: { in: [...keys] } },
      _sum: { n: true },
    });
    const field: Record<string, keyof LineTotals> = {
      [contracts.SLOT_VIEW_METRIC]: 'views', [contracts.SLOT_CLICK_METRIC]: 'clicks', [contracts.COUPON_CLAIM_METRIC]: 'claimed', [contracts.COUPON_REDEEM_METRIC]: 'redeemed',
    };
    for (const r of rows) {
      const t = out.get(r.key);
      const f = field[r.metric];
      if (t && f) t[f] = r._sum.n ?? 0;
    }
    return out;
  }

  /**
   * A player's code for a placement's offer: the one they already hold, or a new one (counted as one
   * claim on `day` at their campus, unless they are a load-test account). The unique indexes decide
   * races: the same player twice gets one code, and a drawn code already taken is drawn again.
   */
  async function claim(input: { placementId: string; userId: string; tenantId: string; day: string; now: Date }): Promise<{ row: CouponRow; created: boolean }> {
    for (let attempt = 0; ; attempt += 1) {
      const held = await db.sponsorCouponCode.findUnique({ where: { placementId_userId: { placementId: input.placementId, userId: input.userId } }, select: CODE_SELECT });
      if (held) return { row: held, created: false };
      try {
        const row = await db.$transaction(async (tx) => {
          const made = await tx.sponsorCouponCode.create({
            data: { code: contracts.couponCode(randomInt), placementId: input.placementId, userId: input.userId, tenantId: input.tenantId, claimedAt: input.now },
            select: CODE_SELECT,
          });
          await bump(tx, { day: input.day, tenantId: input.tenantId, metric: contracts.COUPON_CLAIM_METRIC, key: input.placementId, userId: input.userId });
          return made;
        });
        return { row, created: true };
      } catch (e) {
        // The player's other request won (the next read finds its code), or the code was taken (draw again).
        if (!isUniqueViolation(e) || attempt >= 4) throw e;
      }
    }
  }

  async function findCode(code: string): Promise<CouponRow | null> {
    return db.sponsorCouponCode.findUnique({ where: { code }, select: CODE_SELECT });
  }

  /** A player's codes, newest first. */
  async function codesOf(userId: string): Promise<CouponRow[]> {
    return db.sponsorCouponCode.findMany({ where: { userId }, select: CODE_SELECT, orderBy: [{ claimedAt: 'desc' }, { id: 'asc' }] });
  }

  /**
   * Redeem a code once. The UPDATE only matches while redeemed_at is null, so of any number of
   * attempts racing, the database lets exactly one through; only that one counts. A later attempt
   * with the winner's Idempotency-Key is a replay of it; any other is `taken`.
   */
  async function redeem(input: { id: string; key: string; byUserId: string; now: Date; day: string }): Promise<{ outcome: 'redeemed' | 'replay' | 'taken'; redeemedAt: Date }> {
    return db.$transaction(async (tx) => {
      const won = await tx.sponsorCouponCode.updateMany({
        where: { id: input.id, redeemedAt: null },
        data: { redeemedAt: input.now, redeemKey: input.key, redeemedByUserId: input.byUserId },
      });
      const row = await tx.sponsorCouponCode.findUniqueOrThrow({ where: { id: input.id }, select: { tenantId: true, placementId: true, userId: true, redeemKey: true, redeemedAt: true } });
      if (won.count === 1) {
        await bump(tx, { day: input.day, tenantId: row.tenantId, metric: contracts.COUPON_REDEEM_METRIC, key: row.placementId, userId: row.userId });
        return { outcome: 'redeemed' as const, redeemedAt: input.now };
      }
      return { outcome: row.redeemKey === input.key ? ('replay' as const) : ('taken' as const), redeemedAt: row.redeemedAt ?? input.now };
    });
  }

  /** Delete the codes of placements whose window closed before `before` (PRIVACY.md §5). The counts stay. */
  async function purgeCodes(before: Date): Promise<number> {
    return (await db.sponsorCouponCode.deleteMany({ where: { placement: { endsAt: { lt: before } } } })).count;
  }

  /**
   * Per sponsor per month since `since` (a YYYY-MM-01 day): views, clicks, codes claimed and redeemed,
   * summed straight from daily_counters. A counter's day is already the campus day it was counted on,
   * so its month is that campus's month. `tenantId`: the placements a campus's staff see (their own and
   * every campus's); null: all. Newest month first, then sponsor name, then id, so the order never moves.
   */
  async function monthly(since: string, tenantId: string | null): Promise<SponsorMonthRow[]> {
    return db.$queryRaw<SponsorMonthRow[]>`
      SELECT to_char(d.day, 'YYYY-MM') AS month, s.id AS "sponsorId", s.name AS "sponsorName",
        COALESCE(sum(d.n) FILTER (WHERE d.metric = ${contracts.SLOT_VIEW_METRIC}), 0)::int AS views,
        COALESCE(sum(d.n) FILTER (WHERE d.metric = ${contracts.SLOT_CLICK_METRIC}), 0)::int AS clicks,
        COALESCE(sum(d.n) FILTER (WHERE d.metric = ${contracts.COUPON_CLAIM_METRIC}), 0)::int AS claimed,
        COALESCE(sum(d.n) FILTER (WHERE d.metric = ${contracts.COUPON_REDEEM_METRIC}), 0)::int AS redeemed
      FROM daily_counters d
      JOIN sponsor_placements p ON p.id = d.key
      JOIN sponsors s ON s.id = p.sponsor_id
      WHERE d.metric IN (${contracts.SLOT_VIEW_METRIC}, ${contracts.SLOT_CLICK_METRIC}, ${contracts.COUPON_CLAIM_METRIC}, ${contracts.COUPON_REDEEM_METRIC})
        AND d.day >= ${since}::date
        AND (${tenantId}::text IS NULL OR p.tenant_id IS NULL OR p.tenant_id = ${tenantId})
      GROUP BY 1, 2, 3
      ORDER BY month DESC, s.name, s.id`;
  }

  return { createSponsor, listSponsors, getSponsor, createPlacement, getPlacement, listPlacements, live, approve, end, count, totals, claim, findCode, codesOf, redeem, purgeCodes, monthly };
}
