// @quad/db — drops (docs/DROPS.md): the codes staff make, and one claim per account and drop. Every
// read and write names the campus. A count of claims is a count of people, so load-test accounts are
// left out of it (docs/TESTING.md "Synthetic accounts").
import { Prisma } from '../generated/prisma/client.js';
import { grantItem } from './economy.js';
import { realPlayer, type Db } from './shared.js';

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
}

const SELECT = { id: true, tenantId: true, code: true, name: true, place: true, itemId: true, placementId: true, sponsorId: true, startsAt: true, endsAt: true, endedAt: true } as const;

export function drops(db: Db) {
  /** Store a new drop. Null when the code is already another drop's (the caller draws a new one). */
  async function create(input: NewDrop): Promise<DropRow | null> {
    const { byUserId, ...rest } = input;
    try {
      return await db.drop.create({ data: { ...rest, createdByUserId: byUserId }, select: SELECT });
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

  /** End a drop now. False when it is not this campus's or was already ended. */
  async function end(input: { tenantId: string; id: string; byUserId: string; now: Date }): Promise<boolean> {
    const res = await db.drop.updateMany({ where: { id: input.id, tenantId: input.tenantId, endedAt: null }, data: { endedAt: input.now, endedByUserId: input.byUserId } });
    return res.count === 1;
  }

  /**
   * Claim a drop for an account: the claim row and the item, in one transaction. `created` is false
   * when the account had claimed it before; the item is granted once either way (an inventory holds
   * one of each item).
   */
  async function claim(input: { dropId: string; userId: string; tenantId: string; itemId: string; now: Date }): Promise<{ created: boolean; claimedAt: Date }> {
    return db.$transaction(async (tx) => {
      const made = await tx.dropClaim.createMany({ data: [{ dropId: input.dropId, userId: input.userId, tenantId: input.tenantId, claimedAt: input.now }], skipDuplicates: true });
      await grantItem(tx, input.userId, input.itemId, 'reward', `drop:${input.dropId}`);
      if (made.count === 1) return { created: true, claimedAt: input.now };
      const row = await tx.dropClaim.findUniqueOrThrow({ where: { dropId_userId: { dropId: input.dropId, userId: input.userId } }, select: { claimedAt: true } });
      return { created: false, claimedAt: row.claimedAt };
    });
  }

  /** When this account claimed the drop, or null. */
  async function claimOf(dropId: string, userId: string): Promise<Date | null> {
    const row = await db.dropClaim.findUnique({ where: { dropId_userId: { dropId, userId } }, select: { claimedAt: true } });
    return row?.claimedAt ?? null;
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

  return { create, byCode, byId, list, givable, end, claim, claimOf, claimCounts, visitedBefore, liveOf };
}

export type DropsRepository = ReturnType<typeof drops>;
