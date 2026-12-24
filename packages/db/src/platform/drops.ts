// @quad/db — drops (docs/DROPS.md): the codes and tags staff make, one claim per account and drop, the
// taps held for a claim, and the seasons that group spots into a set. Every
// read and write names the campus. A count of claims is a count of people, so load-test accounts are
// left out of it (docs/TESTING.md "Synthetic accounts").
import { Prisma } from '../generated/prisma/client.js';
import { grantItem } from './economy.js';
import { realPlayer, type Db, type Tx } from './shared.js';

export interface DropRow {
  readonly id: string;
  readonly tenantId: string;
  readonly code: string;
  readonly name: string;
  readonly place: string;
  readonly itemId: string;
  readonly placementId: string | null;
  /** The shop whose counter it sits on, when it sits on one. */
  readonly sponsorId: string | null;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly endedAt: Date | null;
  readonly kind: string;
  readonly seasonId: string | null;
  readonly rareItemId: string | null;
  readonly rareOneIn: number | null;
  /** The highest tap counter taken from this drop's tag. 0 before its first tap. */
  readonly tagCounter: number;
  readonly hint: string | null;
}

export interface SeasonRow {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  readonly bonusItemId: string;
  readonly hunt: boolean;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly settledAt: Date | null;
  readonly result: unknown;
}

export interface NewSeason {
  readonly tenantId: string;
  readonly name: string;
  readonly bonusItemId: string;
  readonly hunt: boolean;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly byUserId: string;
}

export interface CrewFinds {
  readonly id: string;
  readonly name: string;
  readonly tag: string | null;
  readonly finds: number;
}

export interface NewDrop {
  readonly tenantId: string;
  readonly code: string;
  readonly name: string;
  readonly place: string;
  readonly itemId: string;
  readonly placementId: string | null;
  readonly sponsorId: string | null;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly byUserId: string;
  readonly kind?: string;
  readonly seasonId?: string | null;
  readonly rareItemId?: string | null;
  readonly rareOneIn?: number | null;
  readonly hint?: string | null;
}

const SELECT = { id: true, tenantId: true, code: true, name: true, place: true, itemId: true, placementId: true, sponsorId: true, startsAt: true, endsAt: true, endedAt: true, kind: true, seasonId: true, rareItemId: true, rareOneIn: true, tagCounter: true, hint: true } as const;
const SEASON = { id: true, tenantId: true, name: true, bonusItemId: true, hunt: true, startsAt: true, endsAt: true, settledAt: true, result: true } as const;

/**
 * Give the season's bonus to every account (or just `userId`) that now holds the whole set: a claim on
 * each spot staff have not ended. One row per account and season, so the bonus is given once. Returns
 * the accounts it was just given to.
 */
async function completeSets(tx: Tx, season: { id: string; bonusItemId: string }, now: Date, userId?: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ user_id: string }[]>`
    INSERT INTO drop_set_claims (season_id, user_id, tenant_id, completed_at)
    SELECT ${season.id}, c.user_id, MIN(c.tenant_id), ${now}
    FROM drop_claims c JOIN drops d ON d.id = c.drop_id
    WHERE d.season_id = ${season.id} AND d.ended_by_user_id IS NULL ${userId ? Prisma.sql`AND c.user_id = ${userId}` : Prisma.empty}
    GROUP BY c.user_id
    HAVING COUNT(*) = (SELECT COUNT(*) FROM drops o WHERE o.season_id = ${season.id} AND o.ended_by_user_id IS NULL)
    ON CONFLICT DO NOTHING
    RETURNING user_id`;
  for (const r of rows) await grantItem(tx, r.user_id, season.bonusItemId, 'reward', `drop-set:${season.id}`);
  return rows.map((r) => r.user_id);
}

/**
 * One at a time per season: a claim and the end of a spot each read the whole set before paying its
 * bonus, and two at once would each miss the other's row. Held to the end of the transaction.
 */
const lockSeason = (tx: Tx, seasonId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`drop-season:${seasonId}`}, 0))`;

/** Holds that ran out a day ago are cleared, whichever drop they were for (docs/PRIVACY.md §5). */
const purgeHolds = (db: Db | Tx, now: Date) => db.dropHold.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86_400_000) } } });

export function drops(db: Db) {
  /**
   * Store a new drop. Null when the code is already another drop's (the caller draws a new one).
   *
   * A spot of a season is checked and stored under the season's lock, so two requests cannot both take
   * the last place and a set nobody could see being earned is never widened: 'over' when the season is
   * settled, 'full' when it has `maxSpots`, 'held' when an account already holds the set.
   */
  async function create(input: NewDrop, maxSpots = Number.POSITIVE_INFINITY): Promise<DropRow | null | 'over' | 'full' | 'held'> {
    const { byUserId, ...rest } = input;
    try {
      const seasonId = rest.seasonId;
      if (!seasonId) return await db.drop.create({ data: { ...rest, createdByUserId: byUserId }, select: SELECT });
      return await db.$transaction(async (tx) => {
        await lockSeason(tx, seasonId);
        const season = await tx.dropSeason.findUnique({ where: { id: seasonId }, select: { settledAt: true } });
        if (!season || season.settledAt) return 'over';
        if ((await tx.drop.count({ where: { seasonId } })) >= maxSpots) return 'full';
        if ((await tx.dropSetClaim.count({ where: { seasonId } })) > 0) return 'held';
        return tx.drop.create({ data: { ...rest, createdByUserId: byUserId }, select: SELECT });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
      throw err;
    }
  }

  const byCode = (code: string): Promise<DropRow | null> => db.drop.findUnique({ where: { code }, select: SELECT });

  const byId = (tenantId: string, id: string): Promise<DropRow | null> => db.drop.findFirst({ where: { id, tenantId }, select: SELECT });

  /** A campus's drops, newest window first. */
  const list = (tenantId: string, limit: number): Promise<DropRow[]> => db.drop.findMany({ where: { tenantId }, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], take: limit, select: SELECT });

  /**
   * The items a drop at this campus may give: live collectibles that are only ever earned (no price),
   * from the first-party catalog or the campus's own. Name order, so a picker reads the same each time.
   */
  const givable = (tenantId: string): Promise<{ id: string; kind: string; name: string; rarity: string; art: unknown }[]> =>
    db.item.findMany({
      where: { status: 'active', kind: 'collectible', price: null, OR: [{ tenantId: null }, { tenantId }] },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 200,
      select: { id: true, kind: true, name: true, rarity: true, art: true },
    });

  /**
   * End a drop now. Null when it is not this campus's, was already ended, or its season is over; otherwise the accounts
   * that were paid their set's bonus because this spot left the set (none for a drop in no season).
   */
  async function end(input: { tenantId: string; id: string; byUserId: string; now: Date }): Promise<string[] | null> {
    const done = await db.$transaction(async (tx) => {
      const row = await tx.drop.findFirst({ where: { id: input.id, tenantId: input.tenantId }, select: { season: { select: { id: true, bonusItemId: true } } } });
      if (row?.season) {
        await lockSeason(tx, row.season.id);
        // A season that is over keeps its set as it closed: ending a spot now would pay a bonus the
        // stored totals never counted. Read under the lock, so a settle in flight is seen.
        const closing = await tx.dropSeason.findUnique({ where: { id: row.season.id }, select: { settledAt: true, endsAt: true } });
        if (!closing || closing.settledAt || closing.endsAt.getTime() <= input.now.getTime()) return null;
      }
      const res = await tx.drop.updateMany({ where: { id: input.id, tenantId: input.tenantId, endedAt: null }, data: { endedAt: input.now, endedByUserId: input.byUserId } });
      if (res.count !== 1) return null;
      // A spot staff ended leaves its season's set, so whoever holds the rest now holds all of it.
      return row?.season ? completeSets(tx, row.season, input.now) : [];
    });
    await purgeHolds(db, input.now);
    return done;
  }

  /**
   * Claim a drop for an account: the claim row and the item, in one transaction. `created` is false
   * when the account had claimed it before; the item is granted once either way (an inventory holds
   * one of each item).
   *
   * `holdHash` names the tap or rotating code the claim spends: it must be this drop's, unused and
   * not run out, and it is spent with the claim. Null back means it was not, and nothing was written.
   * `rare` is the roll, used only when this call makes the claim. `setDone` is true when this claim
   * finished the season's set and the bonus was given.
   */
  async function claim(input: { dropId: string; userId: string; tenantId: string; itemId: string; rareItemId?: string | null; rare?: boolean; holdHash?: string | null; now: Date }): Promise<{ created: boolean; claimedAt: Date; rare: boolean; setDone: boolean } | null> {
    return db.$transaction(async (tx) => {
      const drop = await tx.drop.findUnique({ where: { id: input.dropId }, select: { season: { select: { id: true, bonusItemId: true } } } });
      if (drop?.season) await lockSeason(tx, drop.season.id);
      const where = { dropId_userId: { dropId: input.dropId, userId: input.userId } };
      let had = await tx.dropClaim.findUnique({ where, select: { claimedAt: true, rare: true } });
      if (!had && input.holdHash !== undefined && input.holdHash !== null) {
        const spent = await tx.dropHold.updateMany({ where: { tokenHash: input.holdHash, dropId: input.dropId, usedAt: null, expiresAt: { gt: input.now } }, data: { usedAt: input.now, usedByUserId: input.userId } });
        if (spent.count !== 1) {
          // The same account sent its claim twice at once: the other request spent the hold and made the
          // claim while this one waited, so this one answers with that claim instead of "ran out".
          had = await tx.dropClaim.findUnique({ where, select: { claimedAt: true, rare: true } });
          if (!had) return null;
        }
      }
      const rare = had ? had.rare : input.rare === true && !!input.rareItemId;
      const made = had ? { count: 0 } : await tx.dropClaim.createMany({ data: [{ dropId: input.dropId, userId: input.userId, tenantId: input.tenantId, claimedAt: input.now, rare }], skipDuplicates: true });
      // Two requests at once: the other one's row is the claim, and its roll stands.
      const row = made.count === 1 ? { claimedAt: input.now, rare } : await tx.dropClaim.findUniqueOrThrow({ where, select: { claimedAt: true, rare: true } });
      await grantItem(tx, input.userId, row.rare && input.rareItemId ? input.rareItemId : input.itemId, 'reward', `drop:${input.dropId}`);
      const setDone = drop?.season ? (await completeSets(tx, drop.season, input.now, input.userId)).length === 1 : false;
      return { created: made.count === 1, claimedAt: row.claimedAt, rare: row.rare, setDone };
    });
  }

  /** This account's claim of the drop, or null. */
  const claimOf = (dropId: string, userId: string): Promise<{ claimedAt: Date; rare: boolean } | null> =>
    db.dropClaim.findUnique({ where: { dropId_userId: { dropId, userId } }, select: { claimedAt: true, rare: true } });

  /**
   * Take a tag's signed tap: true once per counter value, and only for a counter above every one taken
   * before, so a link that was already opened (or an older one) is refused. The tag's own id is kept
   * from the first tap and must match after.
   */
  async function takeTap(input: { id: string; uid: string; counter: number }): Promise<boolean> {
    const res = await db.drop.updateMany({ where: { id: input.id, kind: 'tag', tagCounter: { lt: input.counter }, OR: [{ tagUid: null }, { tagUid: input.uid }] }, data: { tagCounter: input.counter, tagUid: input.uid } });
    return res.count === 1;
  }

  /** Hold a verified tap or rotating code for a claim. Holds that ran out a day ago are cleared, any drop's. */
  async function hold(input: { dropId: string; tokenHash: string; now: Date; expiresAt: Date }): Promise<void> {
    await purgeHolds(db, input.now);
    await db.dropHold.create({ data: { dropId: input.dropId, tokenHash: input.tokenHash, createdAt: input.now, expiresAt: input.expiresAt } });
  }

  /** Whether a hold of this drop can still be spent. */
  async function holdOpen(dropId: string, tokenHash: string, now: Date): Promise<boolean> {
    return (await db.dropHold.count({ where: { dropId, tokenHash, usedAt: null, expiresAt: { gt: now } } })) === 1;
  }

  /** Real accounts whose claim of each drop rolled the rare colour. */
  async function rareCounts(dropIds: readonly string[]): Promise<Map<string, number>> {
    if (dropIds.length === 0) return new Map();
    const rows = await db.$queryRaw<{ drop_id: string; n: number }[]>`
      SELECT c.drop_id, COUNT(*)::int AS n FROM drop_claims c
      WHERE c.drop_id IN (${Prisma.join(dropIds)}) AND c.rare AND ${realPlayer('c.user_id')}
      GROUP BY c.drop_id`;
    return new Map(rows.map((r) => [r.drop_id, r.n]));
  }

  /**
   * The hints of a campus's drops that can be found now: open, not ended, and with a hint staff wrote.
   * With `exceptUserId`, the ones that account has not claimed. For the feed's hint card (docs/FEED.md);
   * a hint says what to look for and never where.
   */
  async function liveHints(tenantId: string, now: Date, exceptUserId?: string): Promise<{ dropId: string; name: string; hint: string }[]> {
    const rows = await db.drop.findMany({
      where: { tenantId, hint: { not: null }, endedAt: null, startsAt: { lte: now }, endsAt: { gt: now }, ...(exceptUserId ? { claims: { none: { userId: exceptUserId } } } : {}) },
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      take: 50,
      select: { id: true, name: true, hint: true },
    });
    return rows.map((r) => ({ dropId: r.id, name: r.name, hint: r.hint as string }));
  }

  // ---- Seasons (docs/DROPS.md §9) ----

  /**
   * Store a season. A hunt is checked against the campus's other hunts and stored under one lock, so
   * two requests cannot both open a hunt for the same days: null when another hunt overlaps it.
   */
  async function createSeason(input: NewSeason): Promise<SeasonRow | null> {
    const { byUserId, ...rest } = input;
    if (!rest.hunt) return db.dropSeason.create({ data: { ...rest, createdByUserId: byUserId }, select: SEASON });
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`drop-hunts:${rest.tenantId}`}, 0))`;
      if ((await tx.dropSeason.count({ where: { tenantId: rest.tenantId, hunt: true, startsAt: { lt: rest.endsAt }, endsAt: { gt: rest.startsAt } } })) > 0) return null;
      return tx.dropSeason.create({ data: { ...rest, createdByUserId: byUserId }, select: SEASON });
    });
  }

  const seasonById = (tenantId: string, id: string): Promise<SeasonRow | null> => db.dropSeason.findFirst({ where: { id, tenantId }, select: SEASON });

  const listSeasons = (tenantId: string, limit: number): Promise<SeasonRow[]> => db.dropSeason.findMany({ where: { tenantId }, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], take: limit, select: SEASON });

  /** Whether a hunt of this campus overlaps the window: a campus has one hunt at a time. */
  async function huntOverlaps(tenantId: string, startsAt: Date, endsAt: Date): Promise<boolean> {
    return (await db.dropSeason.count({ where: { tenantId, hunt: true, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } })) > 0;
  }

  /**
   * The season a campus's page shows: the one open now, else the next to open, else the last that
   * ended. `hunt` picks among hunts only, or among the other seasons only.
   */
  async function seasonNow(tenantId: string, hunt: boolean, now: Date): Promise<SeasonRow | null> {
    const live = await db.dropSeason.findFirst({ where: { tenantId, hunt, startsAt: { lte: now }, endsAt: { gt: now } }, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], select: SEASON });
    if (live) return live;
    const next = await db.dropSeason.findFirst({ where: { tenantId, hunt, startsAt: { gt: now } }, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], select: SEASON });
    return next ?? db.dropSeason.findFirst({ where: { tenantId, hunt, endsAt: { lte: now } }, orderBy: [{ endsAt: 'desc' }, { id: 'asc' }], select: SEASON });
  }

  /** A season's spots, in the order staff made them. A spot staff ended is not part of the set. */
  const spots = (seasonId: string): Promise<DropRow[]> => db.drop.findMany({ where: { seasonId, endedByUserId: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: SELECT });

  /** How many spots each season has, ended ones included: what staff may still add to. */
  async function spotCounts(seasonIds: readonly string[]): Promise<Map<string, number>> {
    if (seasonIds.length === 0) return new Map();
    const rows = await db.drop.groupBy({ by: ['seasonId'], where: { seasonId: { in: [...seasonIds] } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.seasonId as string, r._count._all]));
  }

  /** The drops of a season this account has claimed. */
  async function foundIn(seasonId: string, userId: string): Promise<Set<string>> {
    const rows = await db.dropClaim.findMany({ where: { userId, drop: { seasonId } }, select: { dropId: true } });
    return new Set(rows.map((r) => r.dropId));
  }

  const hasSet = async (seasonId: string, userId: string): Promise<boolean> => (await db.dropSetClaim.count({ where: { seasonId, userId } })) === 1;

  /** Real accounts holding each season's whole set. */
  async function fullSets(seasonIds: readonly string[]): Promise<Map<string, number>> {
    if (seasonIds.length === 0) return new Map();
    const rows = await db.$queryRaw<{ season_id: string; n: number }[]>`
      SELECT s.season_id, COUNT(*)::int AS n FROM drop_set_claims s
      WHERE s.season_id IN (${Prisma.join(seasonIds)}) AND ${realPlayer('s.user_id')}
      GROUP BY s.season_id`;
    return new Map(rows.map((r) => [r.season_id, r.n]));
  }

  /** A season's claims by real accounts: how many accounts found a spot, and how many finds in all. */
  async function seasonFinds(seasonId: string): Promise<{ finders: number; finds: number }> {
    const [row] = await db.$queryRaw<{ finders: number; finds: number }[]>`
      SELECT COUNT(DISTINCT c.user_id)::int AS finders, COUNT(*)::int AS finds
      FROM drop_claims c JOIN drops d ON d.id = c.drop_id
      WHERE d.season_id = ${seasonId} AND ${realPlayer('c.user_id')}`;
    return row ?? { finders: 0, finds: 0 };
  }

  /**
   * Crews by the finds of their members in a season, most first; between equals, the crew whose last
   * find came first. A find counts for the crew its finder is in when this is read, so it is read once
   * at the settle and stored.
   */
  async function crewFinds(seasonId: string, limit: number): Promise<CrewFinds[]> {
    return db.$queryRaw<CrewFinds[]>`
      SELECT g.id, g.name, g.tag, COUNT(*)::int AS finds
      FROM drop_claims c
      JOIN drops d ON d.id = c.drop_id AND d.season_id = ${seasonId}
      JOIN guild_members gm ON gm.user_id = c.user_id AND gm.tenant_id = c.tenant_id
      JOIN guilds g ON g.id = gm.guild_id AND g.status = 'active'
      WHERE ${realPlayer('c.user_id')}
      GROUP BY g.id, g.name, g.tag
      ORDER BY finds DESC, MAX(c.claimed_at) ASC, g.id ASC
      LIMIT ${limit}`;
  }

  /** Store a season's result. False when it was already settled: the first result stands. */
  async function settle(seasonId: string, result: Prisma.InputJsonValue, now: Date): Promise<boolean> {
    const res = await db.dropSeason.updateMany({ where: { id: seasonId, settledAt: null }, data: { settledAt: now, result } });
    return res.count === 1;
  }

  /**
   * Settle every hunt of the campus whose week is over and has no result yet: its counts are read once
   * and stored, so a Friday result never changes after. It does not depend on which season a page
   * shows, so a hunt is settled even when the next one was staged before it ended. Safe to call from
   * many requests at once; the first result stands. Old holds are cleared on the same pass.
   */
  async function settleHunts(tenantId: string, now: Date): Promise<void> {
    const due = await db.dropSeason.findMany({ where: { tenantId, hunt: true, settledAt: null, endsAt: { lte: now } }, orderBy: [{ endsAt: 'asc' }, { id: 'asc' }], take: 20, select: { id: true } });
    for (const { id } of due) {
      // A claim made in the week's last moment may still be saving. Claims hold the season's lock, so
      // taking it once waits for them, and the counts below include every claim the week accepted.
      await db.$transaction((tx) => lockSeason(tx, id));
      const { finders, finds } = await seasonFinds(id);
      const [top] = await crewFinds(id, 1);
      const sets = (await fullSets([id])).get(id) ?? 0;
      await settle(id, { finders, finds, fullSets: sets, topCrew: top ? { id: top.id, name: top.name, tag: top.tag, finds: top.finds } : null }, now);
    }
    await purgeHolds(db, now);
  }

  /** The campus's most recently ended hunt that has a result, for the Friday result. Hunts that are due are settled first. */
  async function huntResult(tenantId: string, now: Date = new Date()): Promise<SeasonRow | null> {
    await settleHunts(tenantId, now);
    return db.dropSeason.findFirst({ where: { tenantId, hunt: true, settledAt: { not: null } }, orderBy: [{ endsAt: 'desc' }, { id: 'asc' }], select: SEASON });
  }

  /** Real accounts that have claimed each of these drops. A drop nobody claimed is absent. */
  async function claimCounts(dropIds: readonly string[]): Promise<Map<string, number>> {
    if (dropIds.length === 0) return new Map();
    const rows = await db.$queryRaw<{ drop_id: string; n: number }[]>`
      SELECT c.drop_id, COUNT(*)::int AS n FROM drop_claims c
      WHERE c.drop_id IN (${Prisma.join(dropIds)}) AND ${realPlayer('c.user_id')}
      GROUP BY c.drop_id`;
    return new Map(rows.map((r) => [r.drop_id, r.n]));
  }

  /**
   * Had this account claimed another drop of the same shop before its claim of this one at `at`? That
   * makes this claim a repeat visit. Claims are put in one fixed order (the time, then the drop's id),
   * so of two made at once exactly one is the first, and a later claim never makes an earlier one a repeat.
   */
  async function visitedBefore(sponsorId: string, userId: string, dropId: string, at: Date): Promise<boolean> {
    return (await db.dropClaim.count({
      where: { userId, drop: { sponsorId }, OR: [{ claimedAt: { lt: at }, dropId: { not: dropId } }, { claimedAt: at, dropId: { lt: dropId } }] },
    })) > 0;
  }

  /**
   * The drop a feed card can hint at, at the reader's campus and open now: one attached to this
   * placement, or one of the same shop attached to none. The one that opened last when there are two.
   */
  const liveOf = (placementId: string, sponsorId: string, tenantId: string, now: Date): Promise<DropRow | null> =>
    db.drop.findFirst({ where: { OR: [{ placementId }, { placementId: null, sponsorId }], tenantId, endedAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], select: SELECT });

  return { create, byCode, byId, list, givable, end, claim, claimOf, claimCounts, visitedBefore, liveOf, liveHints, takeTap, hold, holdOpen, rareCounts, createSeason, seasonById, listSeasons, huntOverlaps, seasonNow, spots, spotCounts, foundIn, hasSet, fullSets, seasonFinds, crewFinds, settle, settleHunts, huntResult };
}

export type DropsRepository = ReturnType<typeof drops>;
