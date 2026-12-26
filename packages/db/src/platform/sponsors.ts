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
// Deals (§9): a placement may carry an offer; a player takes it once and then uses it as often as the
// shop allows. A use is a row, and a unique index on (shop, player, period) is the limit, so two uses
// racing cannot both win. Deals taken and used are day counts too (coupon_claim / coupon_redeem).
import { randomInt } from 'node:crypto';
import { platform as contracts } from '@quad/core';
import { isUniqueViolation, type Db, type Tx } from './shared.js';
import { audit } from './staff.js';

/** A shop's stored look; each part null until staff set it. */
export interface LookRow {
  readonly artKind: string | null;
  readonly artColor: string | null;
  readonly logoUrl: string | null;
}

export interface SponsorRow extends LookRow {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly notes: string;
  readonly dealEvery: string;
  readonly dealEveryPlus: string;
}

export interface PlacementRow {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string; readonly category: string } & LookRow;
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
  /** The least a student spends to use the offer; null: no minimum. */
  readonly couponMinCents: number | null;
  /** A feed placement's shares in the rotation. */
  readonly weight: number;
  readonly billing: 'free' | 'invoice' | 'plan';
  readonly invoiceId: string | null;
  /** Set only from Stripe's paid event, with the invoice. */
  readonly paidAt: Date | null;
  /** The shop's plan, which decides whether a placement billed by plan is on. */
  readonly plan: contracts.PlanClock | null;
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
  /** The least a student spends to use the offer; null: no minimum. */
  readonly couponMinCents: number | null;
  readonly weight: number;
  readonly billing: 'free' | 'invoice' | 'plan';
}

/** One sponsored card served to one player in one spot of one campus day. */
export interface SponsorShowRow {
  readonly id: string;
  readonly spot: number;
  readonly placementId: string;
  readonly sponsorId: string;
  readonly shownAt: Date | null;
}

export type InvoiceStatus = 'creating' | 'open' | 'paid' | 'void' | 'uncollectible';

/** A shop's plan (docs/SPONSORS.md §14). */
export interface PlanRow extends contracts.PlanClock {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string; readonly stripeCustomerId: string | null } & LookRow;
  readonly tenantId: string;
  readonly interval: contracts.PlanInterval;
  readonly stripeSubscriptionId: string | null;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly periodEnd: Date | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly createdByUserId: string;
}

/** A shop's subscription as Stripe has it now: what a signed event, or our own call, makes us read. */
export interface PlanAtStripe {
  readonly id: string;
  /** Stripe's own status: active, past_due, canceled, incomplete and so on. */
  readonly status: string;
  /** Our plan id, from the subscription's metadata. */
  readonly ref: string | null;
  readonly periodEnd: Date;
  readonly cancelAtPeriodEnd: boolean;
  readonly amountCents: number | null;
  readonly currency: string | null;
  /** How often Stripe charges it (`month` or `year`): what was bought, whatever the plan was opened as. */
  readonly interval: string | null;
  /** The subscription's latest invoice is paid: only then is its current period one that was paid for. */
  readonly latestInvoicePaid: boolean;
  /** Collection is paused until then. */
  readonly pausedUntil: Date | null;
}

export interface InvoiceRow {
  readonly id: string;
  readonly sponsor: { readonly id: string; readonly name: string; readonly stripeCustomerId: string | null };
  readonly tenantId: string | null;
  readonly amountCents: number;
  readonly currency: string;
  readonly memo: string;
  readonly dueDays: number;
  readonly status: InvoiceStatus;
  readonly stripeInvoiceId: string | null;
  readonly hostedUrl: string | null;
  readonly createdAt: Date;
  readonly createdByUserId: string;
  readonly sentAt: Date | null;
  readonly paidAt: Date | null;
  readonly placements: ReadonlyArray<{ readonly id: string }>;
}

/** An invoice as Stripe has it now: what a signed event makes us go and read. */
export interface InvoiceAtStripe {
  readonly id: string;
  /** draft | open | paid | void | uncollectible */
  readonly status: string;
  /** Our invoice id, from the invoice's metadata. */
  readonly ref: string | null;
  readonly paidAt: Date | null;
  readonly hostedUrl: string | null;
}

/** A deal a player took, with what it is for. */
export interface CouponRow {
  readonly id: string;
  readonly userId: string;
  readonly tenantId: string;
  readonly claimedAt: Date;
  readonly placement: PlacementRow;
  readonly every: contracts.DealEvery;
  readonly everyPlus: contracts.MemberDealEvery;
}

/** One time a deal was used, and the screen that may show it. */
export interface DealUseRow extends contracts.DealUse {
  readonly screen: string;
}

export interface SponsorMonthRow {
  readonly month: string;
  readonly sponsorId: string;
  readonly sponsorName: string;
  readonly views: number;
  readonly clicks: number;
  readonly claimed: number;
  readonly redeemed: number;
  readonly visits: number;
  readonly repeats: number;
}

export interface LineTotals {
  views: number;
  clicks: number;
  claimed: number;
  redeemed: number;
}

const SELECT = {
  id: true, tenantId: true, slot: true, eventSlug: true, text: true, imageUrl: true, link: true, startsAt: true, endsAt: true,
  status: true, createdByUserId: true, reviewedByUserId: true, coupon: true, couponMinCents: true, weight: true, billing: true, invoiceId: true, paidAt: true,
  sponsor: { select: { id: true, name: true, category: true, artKind: true, artColor: true, logoUrl: true, plan: { select: { status: true, liveUntil: true, pausedUntil: true } } } },
} as const;

const SPONSOR_SELECT = { id: true, name: true, category: true, notes: true, artKind: true, artColor: true, logoUrl: true, dealEvery: true, dealEveryPlus: true } as const;

const PLAN_SELECT = {
  id: true, tenantId: true, interval: true, status: true, stripeSubscriptionId: true, amountCents: true, currency: true, periodEnd: true, liveUntil: true,
  cancelAtPeriodEnd: true, pausedUntil: true, createdByUserId: true,
  sponsor: { select: { id: true, name: true, stripeCustomerId: true, artKind: true, artColor: true, logoUrl: true } },
} as const;

const INVOICE_SELECT = {
  id: true, tenantId: true, amountCents: true, currency: true, memo: true, dueDays: true, status: true, stripeInvoiceId: true, hostedUrl: true,
  createdAt: true, createdByUserId: true, sentAt: true, paidAt: true,
  sponsor: { select: { id: true, name: true, stripeCustomerId: true } }, placements: { select: { id: true }, orderBy: { id: 'asc' } },
} as const;

const SHOW_SELECT = { id: true, spot: true, placementId: true, sponsorId: true, shownAt: true } as const;

/** A plan that keeps its shop's code on at `now`: the same rule as `planLive` (@quad/core), as a filter. */
const planLiveAt = (now: Date) => ({
  OR: [
    { liveUntil: { gt: now } },
    { status: 'past_due', pausedUntil: null, liveUntil: { gt: new Date(now.getTime() - contracts.PLAN_GRACE_DAYS * 86_400_000) } },
    { status: 'active', pausedUntil: null, liveUntil: { gt: new Date(now.getTime() - contracts.PLAN_SETTLE_HOURS * 3_600_000) } },
  ],
});

/** A billed placement is something a player can see only once its invoice is paid, or while its shop's plan is. */
const paidFor = (now: Date) => ({ OR: [{ billing: 'free' }, { paidAt: { not: null } }, { billing: 'plan', sponsor: { plan: { is: planLiveAt(now) } } }] });

const CODE_SELECT = { id: true, userId: true, tenantId: true, claimedAt: true, placement: { select: { ...SELECT, sponsor: { select: { ...SELECT.sponsor.select, dealEvery: true, dealEveryPlus: true } } } } } as const;
const USE_SELECT = { codeId: true, sponsorId: true, period: true, activeUntil: true, screen: true } as const;

/** One more on a day counter, unless `userId` is a load-test account. One statement, so counts landing together add up. */
async function bump(conn: Db | Tx, input: { day: string; tenantId: string; metric: string; key: string; userId: string | null }): Promise<void> {
  await conn.$executeRaw`
    INSERT INTO daily_counters (day, tenant_id, metric, key, n)
    SELECT ${input.day}::date, ${input.tenantId}, ${input.metric}, ${input.key}, 1
    WHERE ${input.userId}::text IS NULL OR EXISTS (SELECT 1 FROM "User" WHERE id = ${input.userId} AND NOT "isSynthetic")
    ON CONFLICT (day, tenant_id, metric, key) DO UPDATE SET n = daily_counters.n + 1`;
}

/** Thrown inside a transaction to undo it and answer null. */
class Rollback extends Error {}

type RawClock = { status: string; liveUntil: Date | null; pausedUntil: Date | null };
type Raw = Omit<PlacementRow, 'status' | 'billing' | 'plan' | 'sponsor'> & { status: string; billing: string; sponsor: PlacementRow['sponsor'] & { plan: RawClock | null } };
const asClock = (p: RawClock | null): contracts.PlanClock | null => (p ? { status: p.status as contracts.PlanStatus, liveUntil: p.liveUntil, pausedUntil: p.pausedUntil } : null);
function asRow(r: Raw): PlacementRow {
  const { plan, ...sponsor } = r.sponsor;
  return { ...r, sponsor, status: r.status as PlacementRow['status'], billing: r.billing as PlacementRow['billing'], plan: asClock(plan) };
}
type RawCode = Omit<CouponRow, 'placement' | 'every' | 'everyPlus'> & { placement: Raw & { sponsor: Raw['sponsor'] & { dealEvery: string; dealEveryPlus: string } } };
function asCode(r: RawCode): CouponRow {
  const { dealEvery, dealEveryPlus, ...sponsor } = r.placement.sponsor;
  return { ...r, placement: asRow({ ...r.placement, sponsor }), every: contracts.isDealEvery(dealEvery) ? dealEvery : 'week', everyPlus: contracts.isMemberDealEvery(dealEveryPlus) ? dealEveryPlus : 'any' };
}
type RawPlan = Omit<PlanRow, 'status' | 'interval'> & { status: string; interval: string };
const asPlan = (r: RawPlan): PlanRow => ({ ...r, status: r.status as contracts.PlanStatus, interval: r.interval as contracts.PlanInterval });
type RawInvoice = Omit<InvoiceRow, 'status'> & { status: string };
const asInvoice = (r: RawInvoice): InvoiceRow => ({ ...r, status: r.status as InvoiceStatus });

/** Placements a viewer at `tenantId` (null: signed out) may be shown: their campus's and every campus's. */
const seenAt = (tenantId: string | null) => (tenantId ? { OR: [{ tenantId: null }, { tenantId }] } : { tenantId: null });

export function sponsors(db: Db) {
  async function createSponsor(input: { name: string; category: string; notes: string; byUserId: string; tenantId: string }): Promise<SponsorRow> {
    return db.$transaction(async (tx) => {
      const row = await tx.sponsor.create({
        data: { name: input.name, category: input.category, notes: input.notes, createdByUserId: input.byUserId },
        select: SPONSOR_SELECT,
      });
      await audit(tx, { tenantId: input.tenantId, actorId: input.byUserId, action: 'sponsor.create', targetType: 'sponsor', targetId: row.id, details: { label: row.name, category: row.category } });
      return row;
    });
  }

  async function listSponsors(): Promise<SponsorRow[]> {
    return db.sponsor.findMany({ select: SPONSOR_SELECT, orderBy: { name: 'asc' } });
  }

  async function getSponsor(id: string): Promise<SponsorRow | null> {
    return db.sponsor.findUnique({ where: { id }, select: SPONSOR_SELECT });
  }

  /** Staff set how a shop is drawn. Null for a part puts its default back. */
  async function setLook(input: { id: string; artKind: string | null; artColor: string | null; logoUrl: string | null; byUserId: string; tenantId: string }): Promise<SponsorRow | null> {
    return db.$transaction(async (tx) => {
      if ((await tx.sponsor.updateMany({ where: { id: input.id }, data: { artKind: input.artKind, artColor: input.artColor, logoUrl: input.logoUrl } })).count !== 1) return null;
      const row = await tx.sponsor.findUniqueOrThrow({ where: { id: input.id }, select: SPONSOR_SELECT });
      await audit(tx, { tenantId: input.tenantId, actorId: input.byUserId, action: 'sponsor.look', targetType: 'sponsor', targetId: row.id, details: { label: row.name, kind: input.artKind, color: input.artColor, logo: input.logoUrl } });
      return row;
    });
  }

  /** Staff set how often one player may use a shop's deal: what its owner chose. Null: no such shop. */
  async function setDealEvery(input: { id: string; every: contracts.DealEvery; everyPlus: contracts.MemberDealEvery; byUserId: string; tenantId: string }): Promise<SponsorRow | null> {
    return db.$transaction(async (tx) => {
      if ((await tx.sponsor.updateMany({ where: { id: input.id }, data: { dealEvery: input.every, dealEveryPlus: input.everyPlus } })).count !== 1) return null;
      const row = await tx.sponsor.findUniqueOrThrow({ where: { id: input.id }, select: SPONSOR_SELECT });
      await audit(tx, { tenantId: input.tenantId, actorId: input.byUserId, action: 'sponsor.deal', targetType: 'sponsor', targetId: row.id, details: { label: row.name, every: input.every, plus: input.everyPlus } });
      return row;
    });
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
        AND: [seenAt(input.tenantId), paidFor(input.now)],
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
      where: { metric: { in: [contracts.SLOT_VIEW_METRIC, contracts.SLOT_CLICK_METRIC, contracts.COUPON_CLAIM_METRIC, contracts.COUPON_REDEEM_METRIC] }, key: { in: [...keys] } },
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
   * A player's deal from a placement's offer: the one they already hold, or a new one (counted as one
   * claim on `day` at their campus, unless they are a load-test account). The unique indexes decide
   * races: the same player twice gets one code, and a drawn code already taken is drawn again.
   */
  async function claim(input: { placementId: string; userId: string; tenantId: string; day: string; now: Date }): Promise<{ row: CouponRow; created: boolean }> {
    for (let attempt = 0; ; attempt += 1) {
      const held = await db.sponsorCouponCode.findUnique({ where: { placementId_userId: { placementId: input.placementId, userId: input.userId } }, select: CODE_SELECT });
      if (held) return { row: asCode(held), created: false };
      try {
        const row = await db.$transaction(async (tx) => {
          const made = await tx.sponsorCouponCode.create({
            data: { code: contracts.couponCode(randomInt), placementId: input.placementId, userId: input.userId, tenantId: input.tenantId, claimedAt: input.now },
            select: CODE_SELECT,
          });
          await bump(tx, { day: input.day, tenantId: input.tenantId, metric: contracts.COUPON_CLAIM_METRIC, key: input.placementId, userId: input.userId });
          return made;
        });
        return { row: asCode(row), created: true };
      } catch (e) {
        // The player's other request won (the next read finds its code), or the code was taken (draw again).
        if (!isUniqueViolation(e) || attempt >= 4) throw e;
      }
    }
  }

  /** A player's deals, newest first. */
  async function codesOf(userId: string): Promise<CouponRow[]> {
    return (await db.sponsorCouponCode.findMany({ where: { userId }, select: CODE_SELECT, orderBy: [{ claimedAt: 'desc' }, { id: 'asc' }] })).map(asCode);
  }

  /** One of a player's own deals; null when it is not theirs. */
  async function codeOf(id: string, userId: string): Promise<CouponRow | null> {
    const row = await db.sponsorCouponCode.findFirst({ where: { id, userId }, select: CODE_SELECT });
    return row ? asCode(row) : null;
  }

  /** Every time a player used a shop's deal, newest first. */
  async function usesOf(userId: string): Promise<DealUseRow[]> {
    return db.sponsorDealUse.findMany({ where: { userId }, select: USE_SELECT, orderBy: { usedAt: 'desc' } });
  }

  /**
   * The player uses their deal (docs/SPONSORS.md §9.1): live on `screen` until `until`. One row per
   * player, per shop, per period is the database's, so of any number of requests racing exactly one
   * writes it, and only that one counts. While it is live another call moves it to its own screen and
   * keeps the first one's end. `used`: this period was already used, and `busy`: another deal of theirs
   * is live, since a player has one running at a time. Neither changes anything.
   */
  async function activate(input: { id: string; userId: string; tenantId: string; sponsorId: string; placementId: string; period: string; screen: string; now: Date; until: Date; day: string }): Promise<'started' | 'moved' | 'used' | 'busy'> {
    const move = async (tx: Tx): Promise<boolean> =>
      (await tx.sponsorDealUse.updateMany({ where: { codeId: input.id, userId: input.userId, activeUntil: { gt: input.now } }, data: { screen: input.screen } })).count > 0;
    return db.$transaction(async (tx) => {
      // One at a time for a player, so two shops' deals started at once cannot both run.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${input.userId} FOR NO KEY UPDATE`;
      if (await move(tx)) return 'moved';
      if (await tx.sponsorDealUse.findFirst({ where: { userId: input.userId, codeId: { not: input.id }, activeUntil: { gt: input.now } }, select: { id: true } })) return 'busy';
      const made = await tx.sponsorDealUse.createMany({
        data: [{ codeId: input.id, sponsorId: input.sponsorId, userId: input.userId, period: input.period, usedAt: input.now, activeUntil: input.until, screen: input.screen }],
        skipDuplicates: true,
      });
      if (made.count === 0) return 'used';
      await bump(tx, { day: input.day, tenantId: input.tenantId, metric: contracts.COUPON_REDEEM_METRIC, key: input.placementId, userId: input.userId });
      return 'started';
    });
  }

  /** Delete the codes of placements whose window closed before `before` (PRIVACY.md §5). The counts stay. */
  async function purgeCodes(before: Date): Promise<number> {
    return (await db.sponsorCouponCode.deleteMany({ where: { placement: { endsAt: { lt: before } } } })).count;
  }

  /**
   * Per sponsor per month since `since` (a YYYY-MM-01 day): views, clicks, codes claimed and redeemed,
   * and visits and repeat visits to the shop's drops, summed straight from daily_counters. A counter's
   * day is already the campus day it was counted on, so its month is that campus's month. A line count
   * is keyed by its placement and a visit by its drop; each is joined to the sponsor it belongs to.
   * `tenantId`: what a campus's staff see (their own campus's and every campus's); null: all. Newest
   * month first, then sponsor name, then id, so the order never moves.
   */
  async function monthly(since: string, tenantId: string | null): Promise<SponsorMonthRow[]> {
    return db.$queryRaw<SponsorMonthRow[]>`
      SELECT to_char(c.day, 'YYYY-MM') AS month, s.id AS "sponsorId", s.name AS "sponsorName",
        COALESCE(sum(c.n) FILTER (WHERE c.metric = ${contracts.SLOT_VIEW_METRIC}), 0)::int AS views,
        COALESCE(sum(c.n) FILTER (WHERE c.metric = ${contracts.SLOT_CLICK_METRIC}), 0)::int AS clicks,
        COALESCE(sum(c.n) FILTER (WHERE c.metric = ${contracts.COUPON_CLAIM_METRIC}), 0)::int AS claimed,
        COALESCE(sum(c.n) FILTER (WHERE c.metric = ${contracts.COUPON_REDEEM_METRIC}), 0)::int AS redeemed,
        COALESCE(sum(c.n) FILTER (WHERE c.metric = ${contracts.DROP_VISIT_METRIC}), 0)::int AS visits,
        COALESCE(sum(c.n) FILTER (WHERE c.metric = ${contracts.DROP_REPEAT_METRIC}), 0)::int AS repeats
      FROM (
        SELECT d.day, d.metric, d.n, p.sponsor_id, p.tenant_id
        FROM daily_counters d JOIN sponsor_placements p ON p.id = d.key
        WHERE d.metric IN (${contracts.SLOT_VIEW_METRIC}, ${contracts.SLOT_CLICK_METRIC}, ${contracts.COUPON_CLAIM_METRIC}, ${contracts.COUPON_REDEEM_METRIC})
        UNION ALL
        SELECT d.day, d.metric, d.n, r.sponsor_id, r.tenant_id
        FROM daily_counters d JOIN drops r ON r.id = d.key
        WHERE d.metric IN (${contracts.DROP_VISIT_METRIC}, ${contracts.DROP_REPEAT_METRIC}) AND r.sponsor_id IS NOT NULL
      ) c
      JOIN sponsors s ON s.id = c.sponsor_id
      WHERE c.day >= ${since}::date
        AND (${tenantId}::text IS NULL OR c.tenant_id IS NULL OR c.tenant_id = ${tenantId})
      GROUP BY 1, 2, 3
      ORDER BY month DESC, s.name, s.id`;
  }

  /** Times one shop's deals were activated, by month since `since` (a YYYY-MM-01 day), at every campus. */
  async function activated(sponsorId: string, since: string): Promise<Map<string, number>> {
    const rows = await db.$queryRaw<Array<{ month: string; n: number }>>`
      SELECT to_char(d.day, 'YYYY-MM') AS month, sum(d.n)::int AS n
      FROM daily_counters d JOIN sponsor_placements p ON p.id = d.key
      WHERE d.metric = ${contracts.COUPON_REDEEM_METRIC} AND p.sponsor_id = ${sponsorId} AND d.day >= ${since}::date
      GROUP BY 1`;
    return new Map(rows.map((r) => [r.month, r.n]));
  }

  // ---- Sponsored cards in the feed (docs/FEED.md §11) ----

  /** The sponsored cards a player was served on a campus day, every spot. */
  async function served(userId: string, day: string): Promise<SponsorShowRow[]> {
    return db.sponsorShow.findMany({ where: { userId, day }, select: SHOW_SELECT, orderBy: { spot: 'asc' } });
  }

  /**
   * Put a placement in one spot of a player's campus day. The spot is filled once: a second request
   * for it (a reload, two tabs) gets the row already there, so the card never changes under the reader.
   * Null when the sponsor already has `cap` showings to this player that day: the spot stays empty.
   */
  async function serve(input: { userId: string; tenantId: string; day: string; spot: number; placementId: string; sponsorId: string; cap: number; now: Date }): Promise<SponsorShowRow | null> {
    const { now, cap, ...data } = input;
    return db.$transaction(async (tx) => {
      // One player's day is filled one spot at a time, so two requests for different spots cannot both
      // take a sponsor's last showing under the daily cap.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sponsor-show:${input.userId}:${input.day}`}))`;
      const where = { userId_day_spot: { userId: input.userId, day: input.day, spot: input.spot } };
      const had = await tx.sponsorShow.findUnique({ where, select: SHOW_SELECT });
      if (had) return had;
      if ((await tx.sponsorShow.count({ where: { userId: input.userId, day: input.day, sponsorId: input.sponsorId } })) >= cap) return null;
      await tx.sponsorShow.create({ data: { ...data, servedAt: now } });
      return tx.sponsorShow.findUniqueOrThrow({ where, select: SHOW_SELECT });
    });
  }

  /**
   * The card was on screen: mark it shown, once, and count one view for its placement on `day` at the
   * player's campus (a load-test account adds nothing). Null when it is not this player's card; `first`
   * is false when it had been counted before.
   */
  async function seen(input: { id: string; userId: string; day: string; now: Date }): Promise<{ placementId: string; first: boolean } | null> {
    return db.$transaction(async (tx) => {
      const row = await tx.sponsorShow.findFirst({ where: { id: input.id, userId: input.userId }, select: { placementId: true, tenantId: true } });
      if (!row) return null;
      const won = await tx.sponsorShow.updateMany({ where: { id: input.id, shownAt: null }, data: { shownAt: input.now } });
      if (won.count === 1) await bump(tx, { day: input.day, tenantId: row.tenantId, metric: contracts.SLOT_VIEW_METRIC, key: row.placementId, userId: input.userId });
      return { placementId: row.placementId, first: won.count === 1 };
    });
  }

  /** Delete what players were served before `before` (PRIVACY.md §5). The counts stay. */
  async function purgeShows(before: Date): Promise<number> {
    return (await db.sponsorShow.deleteMany({ where: { servedAt: { lt: before } } })).count;
  }

  // ---- Invoices (docs/SPONSORS.md §12) ----

  async function setCustomer(sponsorId: string, stripeCustomerId: string): Promise<void> {
    await db.sponsor.update({ where: { id: sponsorId }, data: { stripeCustomerId } });
  }

  async function customerOf(sponsorId: string): Promise<string | null> {
    return (await db.sponsor.findUnique({ where: { id: sponsorId }, select: { stripeCustomerId: true } }))?.stripeCustomerId ?? null;
  }

  /**
   * Write an invoice and put its placements on it, in one transaction. Each placement must be this
   * sponsor's, billed by invoice, not over, and on no invoice that is still owed or paid; if any is
   * not, nothing is written and the answer is null. The row starts as `creating`: Stripe has not seen it.
   */
  async function createInvoice(input: {
    sponsorId: string; tenantId: string | null; placementIds: readonly string[]; amountCents: number; memo: string; dueDays: number;
    byUserId: string; actorTenantId: string; now: Date;
  }): Promise<InvoiceRow | null> {
    return db.$transaction(async (tx) => {
      const made = await tx.sponsorInvoice.create({
        data: { sponsorId: input.sponsorId, tenantId: input.tenantId, amountCents: input.amountCents, memo: input.memo, dueDays: input.dueDays, createdAt: input.now, createdByUserId: input.byUserId },
        select: { id: true },
      });
      const taken = await tx.sponsorPlacement.updateMany({
        where: {
          id: { in: [...input.placementIds] }, sponsorId: input.sponsorId, billing: 'invoice', status: { in: ['draft', 'approved'] }, endsAt: { gt: input.now }, paidAt: null,
          OR: [{ invoiceId: null }, { invoice: { status: 'void' } }],
        },
        data: { invoiceId: made.id },
      });
      if (taken.count !== input.placementIds.length) throw new Rollback();
      const row = asInvoice(await tx.sponsorInvoice.findUniqueOrThrow({ where: { id: made.id }, select: INVOICE_SELECT }));
      await audit(tx, {
        tenantId: input.tenantId ?? input.actorTenantId, actorId: input.byUserId, action: 'sponsor.invoice.create', targetType: 'sponsor_invoice', targetId: row.id,
        details: { label: row.sponsor.name, amountCents: row.amountCents, placements: input.placementIds.length },
      });
      return row;
    }).catch((e: unknown) => {
      if (e instanceof Rollback) return null;
      throw e;
    });
  }

  async function getInvoice(id: string): Promise<InvoiceRow | null> {
    const row = await db.sponsorInvoice.findUnique({ where: { id }, select: INVOICE_SELECT });
    return row ? asInvoice(row) : null;
  }

  /** Staff: the invoices a campus's staff can see (null: the operator, everything), newest first. */
  async function listInvoices(tenantId: string | null, limit: number): Promise<InvoiceRow[]> {
    const rows = await db.sponsorInvoice.findMany({ where: tenantId ? seenAt(tenantId) : {}, select: INVOICE_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: limit });
    return rows.map(asInvoice);
  }

  /** Stripe holds the invoice and has sent it: `creating` becomes `open`. A row already past `creating` is left as it is. */
  async function invoiceSent(input: { id: string; stripeInvoiceId: string; hostedUrl: string | null; now: Date }): Promise<void> {
    await db.sponsorInvoice.updateMany({ where: { id: input.id, status: 'creating' }, data: { status: 'open', stripeInvoiceId: input.stripeInvoiceId, hostedUrl: input.hostedUrl, sentAt: input.now } });
  }

  /**
   * Stripe sent a signed event about an invoice. The event is a prompt: `fetch` reads the invoice from
   * Stripe as it is now, and that is what is stored, so a late or repeated event cannot roll it back.
   * One invoice at a time (an advisory lock), each event id once, all in one transaction with the
   * change it made. Paid is the only thing that makes its placements servable: the invoice's paid_at
   * and every placement's on it are set together, here and nowhere else. A paid invoice stays paid.
   */
  async function syncInvoice(
    stripeInvoiceId: string,
    fetch: () => Promise<InvoiceAtStripe | null>,
    event: { readonly id: string; readonly type: string },
    now: Date,
    byUserId: string | null = null,
  ): Promise<'paid' | 'stored' | 'unknown' | 'duplicate'> {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sponsor-invoice:${stripeInvoiceId}`}))`;
      if ((await tx.stripeEvent.count({ where: { id: event.id } })) > 0) return 'duplicate';
      const at = await fetch();
      // Matched by Stripe's id, or by our id in its metadata when the event beat the row's own update.
      const row = at
        ? await tx.sponsorInvoice.findFirst({ where: { OR: [{ stripeInvoiceId: at.id }, ...(at.ref ? [{ id: at.ref, stripeInvoiceId: null }] : [])] }, select: { id: true, status: true, tenantId: true, createdByUserId: true, sponsor: { select: { name: true } } } })
        : null;
      let outcome: 'paid' | 'stored' | 'unknown' = 'unknown';
      if (at && row) {
        outcome = 'stored';
        const status = (['open', 'paid', 'void', 'uncollectible'] as const).find((v) => v === at.status);
        if (row.status !== 'paid' && status === 'paid') {
          const paidAt = at.paidAt ?? now;
          await tx.sponsorInvoice.update({ where: { id: row.id }, data: { status: 'paid', paidAt, stripeInvoiceId: at.id, hostedUrl: at.hostedUrl } });
          await tx.sponsorPlacement.updateMany({ where: { invoiceId: row.id, billing: 'invoice', paidAt: null }, data: { paidAt } });
          if (row.tenantId) {
            await audit(tx, { tenantId: row.tenantId, actorId: byUserId ?? row.createdByUserId, action: 'sponsor.invoice.paid', targetType: 'sponsor_invoice', targetId: row.id, details: { label: row.sponsor.name, by: 'stripe' } });
          }
          outcome = 'paid';
        } else if (row.status !== 'paid' && status && status !== row.status && !(row.status === 'creating' && status === 'open')) {
          // Finalized at Stripe is not sent: an invoice stays `creating`, and so can be sent again, until our own send succeeds.
          await tx.sponsorInvoice.update({ where: { id: row.id }, data: { status, stripeInvoiceId: at.id, hostedUrl: at.hostedUrl, ...(row.status === 'creating' ? { sentAt: now } : {}) } });
        }
      }
      await tx.stripeEvent.create({ data: { id: event.id, type: event.type, receivedAt: now } });
      return outcome;
    }, { timeout: 20_000 });
  }

  /**
   * Staff called off an invoice that was never paid. An `open` one becomes `void` and keeps its row;
   * one still `creating` was never sent, so it is deleted and its placements are free to bill again.
   * Null when it is paid, already void, or not there.
   */
  async function voidInvoice(input: { id: string; stripeInvoiceId: string | null; byUserId: string; actorTenantId: string; reason: string }): Promise<'void' | 'dropped' | null> {
    return db.$transaction(async (tx) => {
      let outcome: 'void' | 'dropped' | null = null;
      // Only the row the caller saw. The lock holds it still: one that gained a Stripe draft since is left, so the draft is cancelled first.
      const seen = { id: input.id, status: 'creating', stripeInvoiceId: input.stripeInvoiceId };
      if ((await tx.sponsorInvoice.updateMany({ where: { id: input.id, status: { in: ['open', 'uncollectible'] } }, data: { status: 'void' } })).count === 1) outcome = 'void';
      else if ((await tx.sponsorInvoice.updateMany({ where: seen, data: { status: 'creating' } })).count === 1) {
        await tx.sponsorPlacement.updateMany({ where: { invoiceId: input.id }, data: { invoiceId: null } });
        await tx.sponsorInvoice.deleteMany({ where: seen });
        outcome = 'dropped';
      }
      if (outcome) await audit(tx, { tenantId: input.actorTenantId, actorId: input.byUserId, action: 'sponsor.invoice.void', targetType: 'sponsor_invoice', targetId: input.id, details: { reason: input.reason } });
      return outcome;
    });
  }

  /** Stripe made the invoice (still a draft there): keep its id, so a retry or a discard can find it. */
  async function invoiceAtStripe(id: string, stripeInvoiceId: string): Promise<boolean> {
    const kept = await db.sponsorInvoice.updateMany({ where: { id, status: 'creating', stripeInvoiceId: null }, data: { stripeInvoiceId } });
    // False: the row is gone (staff discarded it while Stripe made the draft) or holds another draft. The caller stops.
    // True for a row that already holds this id, whatever its status: a second send of the same invoice gets the same draft from Stripe.
    return kept.count === 1 || (await db.sponsorInvoice.count({ where: { id, stripeInvoiceId } })) === 1;
  }

  // ---- A shop's plan (docs/SPONSORS.md §14) ----

  /**
   * Open a plan for a shop: a row waiting for its first payment, with the hash of the secret in the
   * shop's manage address. A shop has one plan; one that never got paid, or has ended, is opened
   * again. Null while the shop's plan is running.
   */
  async function openPlan(input: { sponsorId: string; tenantId: string; anyCampus: boolean; interval: contracts.PlanInterval; manageHash: string; byUserId: string; now: Date }): Promise<PlanRow | null> {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sponsor-plan-of:${input.sponsorId}`}))`;
      const had = await tx.sponsorPlan.findUnique({ where: { sponsorId: input.sponsorId }, select: { id: true, status: true, tenantId: true } });
      if (had && had.status !== 'pending' && had.status !== 'ended') return null;
      // Reopening replaces the shop's address, so a plan another campus opened is that campus's (or the operator's) to reopen.
      if (had && had.tenantId !== input.tenantId && !input.anyCampus) return null;
      const fresh = {
        tenantId: input.tenantId, interval: input.interval, status: 'pending', stripeSubscriptionId: null, amountCents: null, currency: null, periodEnd: null, liveUntil: null,
        cancelAtPeriodEnd: false, pausedUntil: null, manageHash: input.manageHash, createdAt: input.now, createdByUserId: input.byUserId, startedAt: null, endedAt: null, updatedAt: input.now,
      };
      // A payment can land between the read above and this write (it binds under another lock). The
      // reset is one statement that only matches a plan still unpaid or ended, so it never wipes a paid one.
      if (had && (await tx.sponsorPlan.updateMany({ where: { id: had.id, status: { in: ['pending', 'ended'] } }, data: fresh })).count !== 1) return null;
      const row = had
        ? await tx.sponsorPlan.findUniqueOrThrow({ where: { id: had.id }, select: PLAN_SELECT })
        : await tx.sponsorPlan.create({ data: { sponsorId: input.sponsorId, ...fresh }, select: PLAN_SELECT });
      await audit(tx, { tenantId: input.tenantId, actorId: input.byUserId, action: 'sponsor.plan.open', targetType: 'sponsor_plan', targetId: row.id, details: { label: row.sponsor.name, interval: input.interval } });
      return asPlan(row);
    });
  }

  async function getPlan(id: string): Promise<PlanRow | null> {
    const row = await db.sponsorPlan.findUnique({ where: { id }, select: PLAN_SELECT });
    return row ? asPlan(row) : null;
  }

  /** The plan a shop's manage address opens, by the hash of its secret. */
  async function planByHash(manageHash: string): Promise<PlanRow | null> {
    const row = await db.sponsorPlan.findUnique({ where: { manageHash }, select: PLAN_SELECT });
    return row ? asPlan(row) : null;
  }

  /** Plans opened at one campus, or every plan (`null`: the operator). */
  async function listPlans(tenantId: string | null, limit: number): Promise<PlanRow[]> {
    return (await db.sponsorPlan.findMany({ where: tenantId ? { tenantId } : {}, select: PLAN_SELECT, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take: limit })).map(asPlan);
  }

  /** A new manage address for a shop: the old one stops working. */
  async function relinkPlan(input: { id: string; manageHash: string; byUserId: string; actorTenantId: string; anyCampus: boolean; now: Date }): Promise<PlanRow | null> {
    return db.$transaction(async (tx) => {
      // The address is the key to a shop's billing: only the campus that opened the plan (or the operator) replaces it.
      if ((await tx.sponsorPlan.updateMany({ where: { id: input.id, ...(input.anyCampus ? {} : { tenantId: input.actorTenantId }) }, data: { manageHash: input.manageHash, updatedAt: input.now } })).count !== 1) return null;
      const row = asPlan(await tx.sponsorPlan.findUniqueOrThrow({ where: { id: input.id }, select: PLAN_SELECT }));
      await audit(tx, { tenantId: input.actorTenantId, actorId: input.byUserId, action: 'sponsor.plan.relink', targetType: 'sponsor_plan', targetId: row.id, details: { label: row.sponsor.name } });
      return row;
    });
  }

  /** A staff member paused a shop's plan or started it again: on the staff record, with why. */
  async function notePlan(input: { id: string; action: 'pause' | 'resume'; byUserId: string; actorTenantId: string; label: string; reason: string; until: Date | null }): Promise<void> {
    await db.$transaction(async (tx) => {
      await audit(tx, { tenantId: input.actorTenantId, actorId: input.byUserId, action: `sponsor.plan.${input.action}`, targetType: 'sponsor_plan', targetId: input.id, details: { label: input.label, reason: input.reason, ...(input.until ? { until: input.until.toISOString() } : {}) } });
    });
  }

  /**
   * Store a shop's subscription as Stripe has it now. `fetch` reads it from Stripe inside the lock, so
   * a late or repeated event cannot roll the plan back, and `event` (a signed webhook event) is
   * recorded with the change it made, so a replay does nothing. `liveUntil` moves forward only to the
   * end of a period Stripe says is paid, and is cut short only when the subscription has ended.
   *
   * A plan takes a subscription once: the first that is running and names the plan. Any other
   * subscription naming the same plan is `stray` (the shop paid twice), for the owner to refund.
   */
  async function syncPlan(
    stripeSubscriptionId: string,
    fetch: () => Promise<PlanAtStripe | null>,
    event: { readonly id: string; readonly type: string } | null,
    now: Date,
    /** The staff member whose own action this is, for the record. Without one the change is Stripe's. */
    actor: { readonly userId: string; readonly tenantId: string; readonly reason: string } | null = null,
  ): Promise<'stored' | 'unknown' | 'stray' | 'duplicate'> {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sponsor-plan:${stripeSubscriptionId}`}))`;
      if (event && (await tx.stripeEvent.count({ where: { id: event.id } })) > 0) return 'duplicate';
      const at = await fetch();
      let outcome: 'stored' | 'unknown' | 'stray' = 'unknown';
      if (at) {
        const status = contracts.planStatusOf(at.status);
        let row = await tx.sponsorPlan.findUnique({ where: { stripeSubscriptionId: at.id }, select: { id: true, tenantId: true, status: true, liveUntil: true, startedAt: true, createdByUserId: true, sponsor: { select: { name: true } } } });
        if (!row && at.ref) {
          // Two subscriptions for one plan arrive under different locks: the plan's own lock makes one of them second.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sponsor-plan-bind:${at.ref}`}))`;
          const named = await tx.sponsorPlan.findUnique({ where: { id: at.ref }, select: { id: true, tenantId: true, status: true, liveUntil: true, startedAt: true, createdByUserId: true, stripeSubscriptionId: true, sponsor: { select: { name: true } } } });
          if (named && named.stripeSubscriptionId === null && named.status === 'pending' && status === 'active') row = named;
          else if (named && status !== 'ended' && status !== null) outcome = 'stray';
        }
        if (row && status) {
          const paid = status === 'active' && at.latestInvoicePaid;
          let liveUntil = row.liveUntil;
          if (paid && (!liveUntil || at.periodEnd > liveUntil)) liveUntil = at.periodEnd;
          if (status === 'ended' && liveUntil && liveUntil > now && !at.cancelAtPeriodEnd) liveUntil = now;
          const interval = contracts.isPlanInterval(at.interval) ? at.interval : null;
          await tx.sponsorPlan.update({
            where: { id: row.id },
            data: {
              // What the shop bought is Stripe's: a plan reopened at another interval is whatever its paid checkout was.
              ...(interval ? { interval } : {}),
              status, stripeSubscriptionId: at.id, amountCents: at.amountCents, currency: at.currency, periodEnd: at.periodEnd, liveUntil,
              cancelAtPeriodEnd: at.cancelAtPeriodEnd, pausedUntil: status === 'ended' || (interval ?? 'month') !== 'month' ? null : at.pausedUntil, updatedAt: now,
              ...(status === 'active' && !row.startedAt ? { startedAt: now } : {}), ...(status === 'ended' ? { endedAt: now } : { endedAt: null }),
            },
          });
          if (status !== row.status) {
            await audit(tx, {
              tenantId: actor?.tenantId ?? row.tenantId, actorId: actor?.userId ?? row.createdByUserId, action: `sponsor.plan.${status}`, targetType: 'sponsor_plan', targetId: row.id,
              details: { label: row.sponsor.name, ...(actor ? { reason: actor.reason } : { by: 'stripe' }) },
            });
          }
          outcome = 'stored';
        }
      }
      if (event) await tx.stripeEvent.create({ data: { id: event.id, type: event.type, receivedAt: now } });
      return outcome;
    }, { timeout: 20_000 });
  }

  /** Whether a subscription is a shop's plan, so its events are not taken for a player's Afterclass+. */
  async function isPlanSubscription(stripeSubscriptionId: string): Promise<boolean> {
    return (await db.sponsorPlan.count({ where: { stripeSubscriptionId } })) > 0;
  }

  return {
    openPlan, getPlan, planByHash, listPlans, relinkPlan, notePlan, syncPlan, isPlanSubscription,
    createSponsor, listSponsors, setLook, getSponsor, createPlacement, getPlacement, listPlacements, live, approve, end, count, totals, claim, setDealEvery, codesOf, codeOf, usesOf, activate, purgeCodes, monthly, activated,
    served, serve, seen, purgeShows, setCustomer, customerOf, createInvoice, getInvoice, listInvoices, invoiceAtStripe, invoiceSent, syncInvoice, voidInvoice,
  };
}
