// @quad/db — tickets, the shop and inventories.
//
// Tickets are a soft currency with no cash value (ADR-0011). Every change to a balance goes through
// `applyLedger`, inside a transaction that holds a row lock on the player's wallet:
//   lock wallet -> replay check on (user, idempotency key) -> balance check -> update -> append entry
// so a grant or a spend is atomic, happens at most once per key, and can never race another one on
// the same wallet. The ledger is append-only (a database trigger rejects UPDATE and DELETE) and the
// wallet has CHECK (balance >= 0) as a last line of defense. Each entry is stamped strictly after the
// player's previous one, so a ledger reads back in the order it happened.
import { art, room } from '@quad/core';
import { payBuff } from './household.js';
import { payLoan } from './rooms.js';
import type { Conn, Db, Tx } from './shared.js';
import { utcDayStart } from './shared.js';
import { audit, type StaffActionInput } from './staff.js';

export interface LedgerInput {
  readonly userId: string;
  /** Positive to grant, negative to spend. Never zero. */
  readonly delta: number;
  /** What this is: 'quad.place', 'shop.purchase', 'achievement', 'referral.platform', ... */
  readonly kind: string;
  readonly idempotencyKey: string;
  readonly refType?: string;
  readonly refId?: string;
  readonly memo?: string;
}

export type LedgerResult =
  | { readonly kind: 'applied'; readonly balance: number; readonly delta: number }
  | { readonly kind: 'replayed'; readonly balance: number; readonly delta: number }
  | { readonly kind: 'insufficient'; readonly balance: number };

export interface DailyCap {
  /** Ledger kinds that share the cap. */
  readonly kinds: readonly string[];
  readonly limit: number;
}

/** Make sure each wallet row exists, then lock them in id order (a fixed order cannot deadlock). */
export async function lockWallets(tx: Tx, userIds: readonly string[]): Promise<void> {
  for (const id of [...new Set(userIds)].sort()) {
    await tx.$executeRaw`INSERT INTO wallets (user_id, balance, lifetime_earned, updated_at) VALUES (${id}, 0, 0, now()) ON CONFLICT (user_id) DO NOTHING`;
    await tx.$queryRaw`SELECT 1 FROM wallets WHERE user_id = ${id} FOR UPDATE`;
  }
}

/** Tickets a player was paid through these kinds of entry since a moment: what a daily cap counts. */
export async function earnedSince(conn: Conn, userId: string, kinds: readonly string[], since: Date): Promise<number> {
  const paid = await conn.ledgerEntry.aggregate({
    where: { userId, kind: { in: [...kinds] }, delta: { gt: 0 }, createdAt: { gte: since } },
    _sum: { delta: true },
  });
  return paid._sum.delta ?? 0;
}

/**
 * The one write path for a balance. Must run inside a transaction. Tickets earned by playing also pay
 * down an open room loan, in the same transaction (docs/ROOM.md §6), and earn a little more while the
 * player's household has its buff (docs/HOUSEHOLD.md §3): the result's balance is what both leave.
 */
export async function applyLedger(tx: Tx, input: LedgerInput, cap?: DailyCap, now: Date = new Date()): Promise<LedgerResult> {
  const result = await applyLedgerRaw(tx, input, now, cap);
  if (result.kind !== 'applied' || result.delta <= 0 || !room.PLAY_KINDS.includes(input.kind)) return result;
  const paid = await payLoan(tx, { userId: input.userId, earned: result.delta, key: input.idempotencyKey, now });
  const more = await payBuff(tx, { userId: input.userId, earned: result.delta, key: input.idempotencyKey, now });
  return paid > 0 || more > 0 ? { ...result, balance: result.balance - paid + more } : result;
}

/** One entry and nothing after it. Everything but a loan payment goes through `applyLedger`. */
export async function applyLedgerRaw(tx: Tx, input: LedgerInput, now: Date = new Date(), cap?: DailyCap): Promise<LedgerResult> {
  if (!Number.isInteger(input.delta) || input.delta === 0) throw new RangeError('ledger delta must be a non-zero integer');
  await lockWallets(tx, [input.userId]);
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: input.userId }, select: { balance: true, updatedAt: true } });
  const prior = await tx.ledgerEntry.findUnique({
    where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: input.idempotencyKey } },
    select: { delta: true },
  });
  if (prior) return { kind: 'replayed', balance: wallet.balance, delta: prior.delta };

  let delta = input.delta;
  if (cap && delta > 0) {
    delta = Math.min(delta, Math.max(0, cap.limit - (await earnedSince(tx, input.userId, cap.kinds, utcDayStart(now)))));
    if (delta === 0) return { kind: 'applied', balance: wallet.balance, delta: 0 }; // capped out: nothing to record
  }

  const balance = wallet.balance + delta;
  if (balance < 0) return { kind: 'insufficient', balance: wallet.balance };
  // The lock means one wallet's entries are written one at a time. Stamping each strictly after the
  // last keeps the ledger in the order it happened, whatever clock each caller read.
  const at = new Date(Math.max(now.getTime(), wallet.updatedAt.getTime() + 1));
  await tx.wallet.update({
    where: { userId: input.userId },
    data: { balance, updatedAt: at, ...(delta > 0 ? { lifetimeEarned: { increment: delta } } : {}) },
  });
  await tx.ledgerEntry.create({
    data: {
      userId: input.userId,
      delta,
      balanceAfter: balance,
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      refType: input.refType ?? null,
      refId: input.refId ?? null,
      memo: input.memo ?? null,
      createdAt: at,
    },
  });
  return { kind: 'applied', balance, delta };
}

/** Add an item to an inventory once. True when it was newly granted. */
export async function grantItem(conn: Conn, userId: string, itemId: string, source: string, refId?: string): Promise<boolean> {
  const res = await conn.inventoryItem.createMany({
    data: [{ userId, itemId, source, refId: refId ?? null }],
    skipDuplicates: true,
  });
  return res.count === 1;
}

export interface RefundInput { readonly userId: string; readonly itemId: string; readonly staffUserId: string; readonly reason: string; readonly now: Date }

/**
 * Take a bought item back and return what was paid for it, by a staff member, inside `tx`.
 * The refund entry is keyed by the purchase it reverses, so a purchase is refunded at most once;
 * the item leaves the inventory (and so every slot it was worn in) and goes back into the supply.
 * A creator keeps the share already paid: taking it back is a separate, deliberate adjustment.
 */
export async function refundPurchase(tx: Tx, input: RefundInput): Promise<RefundResult> {
  // Same lock order as a purchase: the item, then the wallet.
  const locked = await tx.$queryRaw<Array<{ name: string }>>`SELECT name FROM items WHERE id = ${input.itemId} FOR UPDATE`;
  const owned = await tx.inventoryItem.findUnique({
    where: { userId_itemId: { userId: input.userId, itemId: input.itemId } },
    select: { id: true, source: true, refId: true },
  });
  if (!locked[0] || !owned) return { kind: 'not_owned' };
  if (owned.source !== 'purchase') return { kind: 'not_bought' };
  const paid = owned.refId
    ? await tx.ledgerEntry.findUnique({
        where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: `buy:${input.itemId}:${owned.refId}` } },
        select: { delta: true },
      })
    : null;
  if (!paid) return { kind: 'nothing_paid' };
  const back = await applyLedger(tx, {
    userId: input.userId,
    delta: -paid.delta,
    kind: 'shop.refund',
    idempotencyKey: `refund:${input.itemId}:${owned.refId}`,
    refType: 'staff',
    refId: input.staffUserId,
    memo: `${locked[0].name}: ${input.reason}`,
  }, undefined, input.now);
  await tx.inventoryItem.delete({ where: { id: owned.id } }); // equipped rows go with it (cascade)
  // A copy on the marketplace leaves it with the copy (WORKSHOP.md §8).
  await tx.marketListing.updateMany({ where: { sellerId: input.userId, itemId: input.itemId, status: { in: ['open', 'frozen'] } }, data: { status: 'cancelled', closedAt: input.now } });
  await tx.item.update({ where: { id: input.itemId }, data: { sold: { decrement: 1 } } });
  return { kind: 'ok', balance: back.balance, refunded: -paid.delta };
}

export interface CatalogItem {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly description?: string;
  readonly rarity: string;
  /** Tickets. null = cannot be bought (earned only). 0 = free. */
  readonly price: number | null;
  readonly gameId?: string;
  readonly art: unknown;
  readonly featured?: boolean;
  /** ISO instants. Sold only from the first until the second; either may be left out. */
  readonly availableFrom?: string;
  readonly availableUntil?: string;
  readonly maxSupply?: number;
}

export interface ItemRow {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly description: string | null;
  readonly rarity: string;
  readonly price: number | null;
  readonly gameId: string | null;
  readonly source: string;
  readonly art: unknown;
  readonly status: string;
  readonly featured: boolean;
  readonly availableUntil: Date | null;
  readonly maxSupply: number | null;
  readonly sold: number;
  readonly createdAt: Date;
  readonly creatorHandle: string | null;
}

export interface ShopItemRow extends ItemRow {
  readonly owned: boolean;
}

export interface InventoryRow extends ItemRow {
  readonly acquiredAt: Date;
  readonly acquiredBy: string;
  readonly equippedSlot: string | null;
}

export type PurchaseResult =
  /** `replayed`: this key already bought the item, and `balance` and `price` are that purchase's. */
  | { readonly kind: 'ok'; readonly balance: number; readonly price: number; readonly replayed: boolean }
  /** `unavailable`: retired, taken down or past its closing time. `earned_only`: never for sale. */
  | { readonly kind: 'not_found' | 'unavailable' | 'earned_only' | 'sold_out' | 'already_owned' | 'refunded' }
  | { readonly kind: 'price_changed'; readonly price: number }
  | { readonly kind: 'insufficient'; readonly balance: number; readonly price: number };

export type RefundResult =
  | { readonly kind: 'ok'; readonly balance: number; readonly refunded: number }
  /** `not_bought`: it was a reward or a grant. `nothing_paid`: it was free. */
  | { readonly kind: 'not_owned' | 'not_bought' | 'nothing_paid' };

/** Where a page of a ledger starts: just before this entry. */
export interface LedgerCursor {
  readonly at: Date;
  readonly id: string;
}

export interface LedgerRow {
  readonly id: string;
  readonly delta: number;
  readonly balanceAfter: number;
  readonly kind: string;
  readonly refType: string | null;
  readonly refId: string | null;
  readonly memo: string | null;
  readonly createdAt: Date;
}

const ITEM_SELECT = {
  id: true, kind: true, name: true, description: true, rarity: true, price: true, gameId: true, source: true,
  art: true, status: true, featured: true, availableUntil: true, maxSupply: true, sold: true, createdAt: true,
  creator: { select: { publicHandle: true } },
} as const;

type SelectedItem = {
  id: string; kind: string; name: string; description: string | null; rarity: string; price: number | null;
  gameId: string | null; source: string; art: unknown; status: string; featured: boolean; availableUntil: Date | null;
  maxSupply: number | null; sold: number; createdAt: Date; creator: { publicHandle: string | null } | null;
};

function toItemRow(i: SelectedItem): ItemRow {
  const { creator, ...rest } = i;
  return { ...rest, creatorHandle: creator?.publicHandle ?? null };
}

export function economy(db: Db) {
  async function wallet(userId: string): Promise<{ balance: number; lifetimeEarned: number }> {
    const w = await db.wallet.findUnique({ where: { userId }, select: { balance: true, lifetimeEarned: true } });
    return w ?? { balance: 0, lifetimeEarned: 0 };
  }

  /** Grant or spend in its own transaction. `record` is a staff record written with it, only when it applied. */
  function apply(input: LedgerInput, cap?: DailyCap, now?: Date, record?: StaffActionInput): Promise<LedgerResult> {
    return db.$transaction(async (tx) => {
      const result = await applyLedger(tx, input, cap, now);
      if (record && result.kind === 'applied' && result.delta !== 0) await audit(tx, record);
      return result;
    });
  }

  /** A player's ledger, newest first. `before` continues from the last entry of the previous page. */
  async function history(userId: string, limit: number, before?: LedgerCursor): Promise<readonly LedgerRow[]> {
    return db.ledgerEntry.findMany({
      // Time and id together, so entries that share a millisecond are never skipped or repeated.
      where: { userId, ...(before ? { OR: [{ createdAt: { lt: before.at } }, { createdAt: before.at, id: { lt: before.id } }] } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: Math.max(1, Math.min(limit, 100)),
      select: { id: true, delta: true, balanceAfter: true, kind: true, refType: true, refId: true, memo: true, createdAt: true },
    });
  }

  /**
   * Bring the first-party catalog in the database in line with the code. Items that left the catalog
   * are retired, never deleted: players keep what they own.
   */
  async function syncCatalog(items: readonly CatalogItem[]): Promise<void> {
    for (const item of items) {
      const data = {
        kind: item.kind,
        name: item.name,
        description: item.description ?? null,
        rarity: item.rarity,
        price: item.price,
        gameId: item.gameId ?? null,
        art: item.art as object,
        featured: item.featured ?? false,
        availableFrom: item.availableFrom ? new Date(item.availableFrom) : null,
        availableUntil: item.availableUntil ? new Date(item.availableUntil) : null,
        maxSupply: item.maxSupply ?? null,
        source: 'catalog',
        status: 'active',
      };
      await db.item.upsert({ where: { id: item.id }, create: { id: item.id, ...data }, update: data });
    }
    await db.item.updateMany({
      where: { source: 'catalog', status: 'active', id: { notIn: items.map((i) => i.id) } },
      data: { status: 'retired' },
    });
  }

  /**
   * Everything on the shelves for a player of this university right now, with what they already own
   * marked. Items that are earned and never sold (no price) are listed too: the shop shows them as
   * trophies. With no university known (a visitor), only the first-party catalog.
   */
  async function listShop(tenantId: string | null, userId: string | null, now: Date): Promise<readonly ShopItemRow[]> {
    const items = await db.item.findMany({
      where: {
        status: 'active',
        kind: { notIn: [...art.SHELVED_KINDS] },
        AND: [
          { OR: [{ availableFrom: null }, { availableFrom: { lte: now } }] },
          { OR: [{ availableUntil: null }, { availableUntil: { gt: now } }] },
          tenantId ? { OR: [{ source: 'catalog' }, { tenantId }] } : { source: 'catalog' }, // community items stay inside their university
        ],
      },
      orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
      select: ITEM_SELECT,
    });
    const owned = userId
      ? new Set((await db.inventoryItem.findMany({ where: { userId }, select: { itemId: true } })).map((o) => o.itemId))
      : new Set<string>();
    return items.map((i) => ({ ...toItemRow(i), owned: owned.has(i.id) }));
  }

  async function getItem(itemId: string): Promise<(ItemRow & { tenantId: string | null; creatorUserId: string | null }) | null> {
    const i = await db.item.findUnique({ where: { id: itemId }, select: { ...ITEM_SELECT, tenantId: true, creatorUserId: true } });
    if (!i) return null;
    const { tenantId, creatorUserId, ...rest } = i;
    return { ...toItemRow(rest), tenantId, creatorUserId };
  }

  /**
   * Buy an item with tickets. One transaction: lock the item (supply), lock both wallets in id
   * order, charge the buyer, add the item, pay the creator their share. The price is the one on the
   * locked row, never one a client sent.
   *
   * `key` names this purchase (the request's Idempotency-Key). It is kept on the inventory row and in
   * the ledger key, so sending it again answers with the first result, and a second key for an item
   * already owned is refused: either way a player is charged once.
   */
  async function purchase(input: {
    readonly userId: string;
    readonly tenantId: string;
    readonly itemId: string;
    readonly key: string;
    /** The price the buyer was shown. A different price now is refused, not charged. */
    readonly expectedPrice?: number;
    /** Creator's share of a community sale in basis points (7000 = 70%). */
    readonly creatorShareBps: number;
    readonly now: Date;
  }): Promise<PurchaseResult> {
    const buyKey = `buy:${input.itemId}:${input.key}`;
    return db.$transaction(async (tx): Promise<PurchaseResult> => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM items WHERE id = ${input.itemId} FOR UPDATE`;
      if (locked.length === 0) return { kind: 'not_found' };
      const item = await tx.item.findUniqueOrThrow({
        where: { id: input.itemId },
        select: { kind: true, price: true, status: true, source: true, tenantId: true, availableFrom: true, availableUntil: true, maxSupply: true, sold: true, creatorUserId: true, name: true },
      });
      // Another university's item, or one that was never published, does not exist for this player.
      if (item.source !== 'catalog' && item.tenantId !== input.tenantId) return { kind: 'not_found' };
      if (item.status === 'pending' || item.status === 'rejected') return { kind: 'not_found' };
      const owned = await tx.inventoryItem.findUnique({
        where: { userId_itemId: { userId: input.userId, itemId: input.itemId } },
        select: { source: true, refId: true },
      });
      if (owned) {
        if (owned.source !== 'purchase' || owned.refId !== input.key) return { kind: 'already_owned' };
        const first = await tx.ledgerEntry.findUnique({
          where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: buyKey } },
          select: { delta: true, balanceAfter: true },
        });
        if (first) return { kind: 'ok', replayed: true, price: -first.delta, balance: first.balanceAfter };
        // A free item left no ledger entry, so its replay can only report the balance as it is now.
        const current = await tx.wallet.findUnique({ where: { userId: input.userId }, select: { balance: true } });
        return { kind: 'ok', replayed: true, price: 0, balance: current?.balance ?? 0 };
      }
      if (item.status !== 'active' || art.isShelved(item.kind)) return { kind: 'unavailable' };
      if (item.price === null) return { kind: 'earned_only' };
      if (item.availableFrom && item.availableFrom > input.now) return { kind: 'unavailable' };
      if (item.availableUntil && item.availableUntil <= input.now) return { kind: 'unavailable' };
      if (input.expectedPrice !== undefined && input.expectedPrice !== item.price) return { kind: 'price_changed', price: item.price };
      if (item.maxSupply !== null && item.sold >= item.maxSupply) return { kind: 'sold_out' };

      const creatorId = item.source === 'community' && item.creatorUserId !== input.userId ? item.creatorUserId : null;
      await lockWallets(tx, creatorId ? [input.userId, creatorId] : [input.userId]);
      let balance = (await tx.wallet.findUniqueOrThrow({ where: { userId: input.userId }, select: { balance: true } })).balance;
      if (item.price > 0) {
        const charged = await applyLedger(tx, {
          userId: input.userId,
          delta: -item.price,
          kind: 'shop.purchase',
          idempotencyKey: buyKey,
          refType: 'item',
          refId: input.itemId,
          memo: item.name,
        }, undefined, input.now);
        if (charged.kind === 'insufficient') return { kind: 'insufficient', balance: charged.balance, price: item.price };
        // This key already paid for a purchase that was later refunded. It charged nothing just now,
        // so it must grant nothing: buying again takes a new key and pays again.
        if (charged.kind === 'replayed') return { kind: 'refunded' };
        balance = charged.balance;
      }
      await tx.inventoryItem.create({ data: { userId: input.userId, itemId: input.itemId, source: 'purchase', refId: input.key } });
      await tx.item.update({ where: { id: input.itemId }, data: { sold: { increment: 1 } } });
      const cut = creatorId ? Math.floor((item.price * input.creatorShareBps) / 10_000) : 0;
      if (creatorId && cut > 0) {
        // One share per item and buyer, ever: buying again after a refund does not pay the creator twice.
        await applyLedger(tx, {
          userId: creatorId,
          delta: cut,
          kind: 'creator.sale',
          idempotencyKey: `sale:${input.itemId}:${input.userId}`,
          refType: 'item',
          refId: input.itemId,
          memo: item.name,
        }, undefined, input.now);
      }
      return { kind: 'ok', replayed: false, balance, price: item.price };
    });
  }

  /** A staff refund in its own transaction; `record` is written with it, with `refunded` added, only when it refunded. */
  function refund(input: RefundInput, record?: StaffActionInput): Promise<RefundResult> {
    return db.$transaction(async (tx) => {
      const result = await refundPurchase(tx, input);
      if (record && result.kind === 'ok') await audit(tx, { ...record, details: { ...record.details, refunded: result.refunded } });
      return result;
    });
  }

  async function inventory(userId: string): Promise<readonly InventoryRow[]> {
    const rows = await db.inventoryItem.findMany({
      where: { userId },
      orderBy: [{ acquiredAt: 'desc' }, { id: 'desc' }],
      select: { acquiredAt: true, source: true, item: { select: ITEM_SELECT }, equipped: { select: { slot: true } } },
    });
    return rows.map((r) => ({
      ...toItemRow(r.item),
      acquiredAt: r.acquiredAt,
      acquiredBy: r.source,
      equippedSlot: r.equipped[0]?.slot ?? null,
    }));
  }

  /** The kind of an item this player owns and may show, or null: a kind that is put away is not shown. */
  async function ownedKind(userId: string, itemId: string): Promise<string | null> {
    const owned = await db.inventoryItem.findUnique({
      where: { userId_itemId: { userId, itemId } },
      select: { item: { select: { kind: true, status: true } } },
    });
    return owned && owned.item.status !== 'removed' && !art.isShelved(owned.item.kind) ? owned.item.kind : null;
  }

  /**
   * Put an owned item into its slot (replacing whatever was there). A copy listed on the marketplace is
   * held there. The item row is share-locked first, so a listing or a sale of this copy (which lock it
   * for update) cannot interleave between the check and the write.
   */
  function equip(userId: string, itemId: string, slot: string): Promise<'ok' | 'not_owned' | 'listed'> {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM items WHERE id = ${itemId} FOR SHARE`;
      const owned = await tx.inventoryItem.findUnique({
        where: { userId_itemId: { userId, itemId } },
        select: { item: { select: { status: true } } },
      });
      if (!owned || owned.item.status === 'removed') return 'not_owned';
      if ((await tx.marketListing.count({ where: { sellerId: userId, itemId, status: { in: ['open', 'frozen'] } } })) > 0) return 'listed';
      await tx.equippedItem.upsert({ where: { userId_slot: { userId, slot } }, create: { userId, slot, itemId }, update: { itemId } });
      return 'ok';
    });
  }

  async function unequip(userId: string, slot: string): Promise<void> {
    await db.equippedItem.deleteMany({ where: { userId, slot } });
  }

  /** The art a player has equipped in a slot (e.g. a game skin), or null. */
  async function equippedArt(userId: string, slot: string): Promise<unknown> {
    const e = await db.equippedItem.findUnique({
      where: { userId_slot: { userId, slot } },
      select: { owned: { select: { item: { select: { art: true, status: true } } } } },
    });
    return e && e.owned.item.status !== 'removed' ? e.owned.item.art : null;
  }

  return {
    wallet, apply, history, syncCatalog, listShop, getItem, purchase, refund, inventory, ownedKind, equip, unequip, equippedArt,
    earned: (userId: string, kinds: readonly string[], since: Date) => earnedSince(db, userId, kinds, since),
    grant: (userId: string, itemId: string, source: string, refId?: string) => grantItem(db, userId, itemId, source, refId),
  };
}
