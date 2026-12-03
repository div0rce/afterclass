// @quad/db — the creator workshop: cosmetics players made, from submission to the shop.
//
// A submission is a row in `items` with source 'community' and status 'pending'. It is validated
// pixel data, never a file. Staff move it: pending -> active (on the Community shelf) or rejected;
// active -> retired (off the shelf, owners keep it) or removed (taken down everywhere). Selling it
// is the ordinary purchase in economy.ts, which also pays the creator's share.
import type { Db } from './shared.js';
import { grantItem } from './economy.js';
import { notify } from './progress.js';
import { audit } from './staff.js';

export interface WorkshopItemRow {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly description: string | null;
  readonly price: number | null;
  readonly art: unknown;
  readonly status: string;
  readonly reviewNote: string | null;
  readonly reviewedAt: Date | null;
  readonly createdAt: Date;
  readonly creatorUserId: string | null;
  readonly creatorHandle: string | null;
  readonly owners: number;
}

export type WorkshopResult =
  | { readonly kind: 'ok'; readonly creatorUserId: string | null; readonly name: string }
  /** `own_item`: nobody reviews their own submission. */
  | { readonly kind: 'not_found' | 'wrong_status' | 'own_item' };

const SELECT = {
  id: true, kind: true, name: true, description: true, price: true, art: true, status: true, reviewNote: true, reviewedAt: true, createdAt: true,
  creatorUserId: true, creator: { select: { publicHandle: true } }, _count: { select: { owners: true } },
} as const;

type Selected = Omit<WorkshopItemRow, 'creatorHandle' | 'owners'> & { creator: { publicHandle: string | null } | null; _count: { owners: number } };

function toRow({ creator, _count, ...rest }: Selected): WorkshopItemRow {
  return { ...rest, creatorHandle: creator?.publicHandle ?? null, owners: _count.owners };
}

export function workshop(db: Db) {
  /**
   * Put a drawing in the review queue. The count of what a creator already has waiting is taken
   * under a lock on that creator, so parallel submissions cannot slip past the limit.
   */
  async function submit(input: {
    readonly id: string; readonly tenantId: string; readonly userId: string; readonly kind: string; readonly name: string;
    readonly description: string | null; readonly price: number; readonly art: object; readonly maxPending: number;
  }): Promise<'ok' | 'too_many'> {
    const { maxPending, userId, ...item } = input;
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`workshop:${userId}`}, 0))`;
      const waiting = await tx.item.count({ where: { creatorUserId: userId, source: 'community', status: 'pending' } });
      if (waiting >= maxPending) return 'too_many';
      await tx.item.create({ data: { ...item, creatorUserId: userId, source: 'community', status: 'pending', rarity: 'common' } });
      return 'ok';
    });
  }

  /** Everything a creator ever submitted, newest first. */
  async function mine(userId: string): Promise<WorkshopItemRow[]> {
    const rows = await db.item.findMany({ where: { creatorUserId: userId, source: 'community' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100, select: SELECT });
    return rows.map(toRow);
  }

  /**
   * What each of a creator's items sold and earned, read from the ledger: one `creator.sale` line
   * per paid sale, naming the item. There is no counter to drift from it.
   */
  async function sales(of: { readonly userId: string } | { readonly itemIds: readonly string[] }): Promise<Map<string, { sold: number; earned: number }>> {
    const where = 'userId' in of ? { userId: of.userId } : { refId: { in: [...of.itemIds] } };
    const rows = await db.ledgerEntry.groupBy({ by: ['refId'], where: { ...where, kind: 'creator.sale' }, _count: { _all: true }, _sum: { delta: true } });
    return new Map(rows.flatMap((r) => (r.refId ? [[r.refId, { sold: r._count._all, earned: r._sum.delta ?? 0 }] as const] : [])));
  }

  /** One university's community items in a status, oldest first: the review queue and what came of it. */
  async function queue(tenantId: string, status: string, limit: number): Promise<WorkshopItemRow[]> {
    const rows = await db.item.findMany({ where: { tenantId, source: 'community', status }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit, select: SELECT });
    return rows.map(toRow);
  }

  /**
   * A staff decision, with its record and the creator's notification, all or nothing. The item row
   * is locked first, the same order a purchase takes, so a sale and a removal cannot interleave.
   */
  async function decide(input: {
    readonly tenantId: string; readonly itemId: string; readonly actorId: string;
    readonly from: readonly string[]; readonly to: string;
    /** `workshop.approve`, `workshop.reject`, `workshop.remove`: the staff record and the inbox line. */
    readonly action: string; readonly note: string | null; readonly now: Date;
  }): Promise<WorkshopResult> {
    return db.$transaction(async (tx): Promise<WorkshopResult> => {
      await tx.$queryRaw`SELECT id FROM items WHERE id = ${input.itemId} FOR UPDATE`;
      const item = await tx.item.findUnique({ where: { id: input.itemId }, select: { name: true, status: true, source: true, tenantId: true, creatorUserId: true } });
      if (!item || item.source !== 'community' || item.tenantId !== input.tenantId) return { kind: 'not_found' };
      if (!input.from.includes(item.status)) return { kind: 'wrong_status' };
      if (item.creatorUserId === input.actorId) return { kind: 'own_item' };
      await tx.item.update({ where: { id: input.itemId }, data: { status: input.to, reviewedByUserId: input.actorId, reviewedAt: input.now, reviewNote: input.note } });
      if (item.creatorUserId) {
        // A creator owns a copy of what they made the moment it is published.
        if (input.to === 'active') await grantItem(tx, item.creatorUserId, input.itemId, 'creator');
        await notify(tx, item.creatorUserId, input.action, { name: item.name, ...(input.note ? { note: input.note } : {}) });
      }
      await audit(tx, {
        actorId: input.actorId, action: input.action, targetType: 'item', targetId: input.itemId,
        details: { label: item.name, from: item.status, to: input.to, ...(input.note ? { reason: input.note } : {}) },
      });
      return { kind: 'ok', creatorUserId: item.creatorUserId, name: item.name };
    });
  }

  /** Players who bought an item (not the ones who were given it): who a refund would reach. */
  async function buyers(itemId: string): Promise<string[]> {
    return (await db.inventoryItem.findMany({ where: { itemId, source: 'purchase' }, select: { userId: true } })).map((r) => r.userId);
  }

  return { submit, mine, sales, queue, decide, buyers };
}
