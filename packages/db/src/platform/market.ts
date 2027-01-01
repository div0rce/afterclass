// @quad/db — the Workshop marketplace (docs/WORKSHOP.md §8, ADR-0014): players list their Workshop
// cosmetics for tickets and buy each other's.
//
// A listing row is the escrow. While it is open or frozen the seller's copy is locked: it is taken off
// every slot and cannot be worn or listed again. A sale is one transaction:
//   buyer lock -> replay check (the key's first buy, or refused if that was another item) -> gates (account age, synthetic, daily cap) -> item row lock ->
//   pick the best ask (@quad/core; your own and linked accounts' are passed over) -> already owned? -> wallets in id order -> buyer pays the price -> seller is paid the
//   price less the house fee -> the copy moves seller -> buyer -> the listing closes as sold
// so tickets in (the price) always equal tickets out (the seller's share) plus the fee, which leaves
// circulation. Every listing change takes the item row lock first, the same lock a shop purchase and
// a staff take-down take, so a sale, a cancel, a freeze and a take-down never interleave.
// ponytail: one lock per item serializes all trades of that item; per-listing locks if one item gets hot.
import { art, platform as core } from '@quad/core';
import type { Db, Tx } from './shared.js';
import { utcDayStart } from './shared.js';
import { applyLedger, lockWallets } from './economy.js';
import { notify } from './progress.js';
import { audit } from './staff.js';

const DAY_MS = 86_400_000;
/** Item statuses that can change hands: in the shop, or off the shelf with owners keeping it. */
const TRADABLE = ['active', 'retired'];
/** Kinds that are put away do not trade: none is shown, listed or bought. A listing already up can be taken down. */
const NOT_SHELVED = { notIn: [...art.SHELVED_KINDS] };
/** Listing statuses that hold the seller's copy. */
const HELD = ['open', 'frozen'];
/** How a copy can have been acquired and still be sold: bought, drawn, or bought here. Rewards, prizes and gifts stay account-bound. */
const SELLABLE_COPIES = ['purchase', 'creator', 'market'];

export interface MarketLimits {
  readonly feeBps: number;
  readonly listsPerDay: number;
  readonly buysPerDay: number;
  readonly coolingDays: number;
  /** An invite between two accounts within this many days ties them: they cannot trade. */
  readonly linkDays: number;
}

type Gate = { readonly kind: 'synthetic' } | { readonly kind: 'cooling'; readonly until: Date };

export type ListResult = { readonly kind: 'ok'; readonly id: string } | { readonly kind: 'not_owned' | 'not_tradable' | 'listed' | 'cap' } | Gate;

export type BuyResult =
  | { readonly kind: 'ok'; readonly listingId: string; readonly price: number; readonly balance: number; readonly replayed: boolean }
  | { readonly kind: 'not_found' | 'none' | 'self' | 'linked' | 'owned' | 'cap' | 'key_reused' }
  | { readonly kind: 'insufficient'; readonly balance: number; readonly price: number }
  | Gate;

export interface MarketItemRow {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly art: unknown;
  readonly creatorHandle: string | null;
}

export interface MarketListingRow {
  readonly id: string;
  readonly item: MarketItemRow;
  readonly sellerId: string;
  /** The seller is tied to the viewer (see `linkedTo`): the viewer cannot buy this ask. Set by `view` only. */
  readonly linked?: true;
  readonly sellerHandle: string | null;
  readonly buyerHandle: string | null;
  readonly price: number;
  readonly feeBps: number;
  readonly fee: number | null;
  readonly status: string;
  readonly createdAt: Date;
  readonly closedAt: Date | null;
}

const ITEM = { select: { id: true, kind: true, name: true, art: true, creator: { select: { publicHandle: true } } } } as const;
const LISTING = {
  id: true, sellerId: true, price: true, feeBps: true, fee: true, status: true, createdAt: true, closedAt: true,
  item: ITEM, seller: { select: { publicHandle: true } }, buyer: { select: { publicHandle: true } },
} as const;

type SelectedItem = { id: string; kind: string; name: string; art: unknown; creator: { publicHandle: string | null } | null };
const toItem = ({ creator, ...rest }: SelectedItem): MarketItemRow => ({ ...rest, creatorHandle: creator?.publicHandle ?? null });

type SelectedListing = Omit<MarketListingRow, 'item' | 'sellerHandle' | 'buyerHandle'> & {
  item: SelectedItem; seller: { publicHandle: string | null }; buyer: { publicHandle: string | null } | null;
};
const toListing = ({ item, seller, buyer, ...rest }: SelectedListing): MarketListingRow => ({
  ...rest, item: toItem(item), sellerHandle: seller.publicHandle, buyerHandle: buyer?.publicHandle ?? null,
});

/** Serialize one account's market actions, so its daily caps hold under parallel requests. */
const lockTrader = (tx: Tx, userId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`market:${userId}`}, 0))`;
const lockItem = (tx: Tx, itemId: string) => tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM items WHERE id = ${itemId} FOR UPDATE`;

/** A load-test account never trades; a new account waits out the cooling period. Null: may trade. */
async function gate(tx: Tx, userId: string, limits: MarketLimits, now: Date): Promise<Gate | null> {
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true, isSynthetic: true } });
  if (user.isSynthetic) return { kind: 'synthetic' };
  const until = new Date(user.createdAt.getTime() + limits.coolingDays * DAY_MS);
  return limits.coolingDays > 0 && until > now ? { kind: 'cooling', until } : null;
}

/**
 * Sellers tied to the buyer, who may not trade with them: the same person under another address
 * (equal `identityKey`, INVITES.md) or an invite between the two in the last `linkDays` days. There is
 * no device or network signal stored, so these are the signals there are.
 */
async function linkedTo(tx: Db | Tx, buyerId: string, sellerIds: readonly string[], linkDays: number, now: Date): Promise<Set<string>> {
  if (sellerIds.length === 0) return new Set();
  const buyer = await tx.user.findUniqueOrThrow({ where: { id: buyerId }, select: { identityKey: true } });
  const [same, invited] = await Promise.all([
    buyer.identityKey ? tx.user.findMany({ where: { id: { in: [...sellerIds] }, identityKey: buyer.identityKey }, select: { id: true } }) : [],
    tx.platformReferral.findMany({
      where: {
        createdAt: { gte: new Date(now.getTime() - linkDays * DAY_MS) },
        OR: [{ referrerUserId: buyerId, referredUserId: { in: [...sellerIds] } }, { referredUserId: buyerId, referrerUserId: { in: [...sellerIds] } }],
      },
      select: { referrerUserId: true, referredUserId: true },
    }),
  ]);
  return new Set([...same.map((u) => u.id), ...invited.map((r) => (r.referrerUserId === buyerId ? r.referredUserId : r.referrerUserId))]);
}

/** Close every listing holding a copy of this item (or one player's copy). Used when the copy leaves. */
export function cancelListings(tx: Tx, itemId: string, now: Date, sellerId?: string): Promise<{ count: number }> {
  return tx.marketListing.updateMany({ where: { itemId, status: { in: HELD }, ...(sellerId ? { sellerId } : {}) }, data: { status: 'cancelled', closedAt: now } });
}

/** True when this player's copy of the item is in an open or frozen listing. */
export async function isListed(conn: Db | Tx, userId: string, itemId: string): Promise<boolean> {
  return (await conn.marketListing.count({ where: { sellerId: userId, itemId, status: { in: HELD } } })) > 0;
}

export function market(db: Db) {
  /** Offer a Workshop item this player owns, at a fixed price. The fee is fixed on the listing. */
  function list(input: {
    readonly tenantId: string; readonly userId: string; readonly itemId: string; readonly price: number; readonly limits: MarketLimits; readonly now: Date;
  }): Promise<ListResult> {
    return db.$transaction(async (tx): Promise<ListResult> => {
      await lockTrader(tx, input.userId);
      const blocked = await gate(tx, input.userId, input.limits, input.now);
      if (blocked) return blocked;
      const listedToday = await tx.marketListing.count({ where: { sellerId: input.userId, createdAt: { gte: utcDayStart(input.now) } } });
      if (listedToday >= input.limits.listsPerDay) return { kind: 'cap' };
      if ((await lockItem(tx, input.itemId)).length === 0) return { kind: 'not_owned' };
      const item = await tx.item.findUniqueOrThrow({ where: { id: input.itemId }, select: { kind: true, source: true, status: true, tenantId: true } });
      const owned = await tx.inventoryItem.findUnique({ where: { userId_itemId: { userId: input.userId, itemId: input.itemId } }, select: { source: true } });
      if (!owned) return { kind: 'not_owned' };
      // Workshop items of this university only: first-party items stay account-bound, and so does a
      // Workshop copy won as a prize or reward, or given.
      if (item.source !== 'community' || item.tenantId !== input.tenantId || !TRADABLE.includes(item.status) || !SELLABLE_COPIES.includes(owned.source) || art.isShelved(item.kind)) {
        return { kind: 'not_tradable' };
      }
      if (await isListed(tx, input.userId, input.itemId)) return { kind: 'listed' };
      await tx.equippedItem.deleteMany({ where: { userId: input.userId, itemId: input.itemId } });
      await tx.roomPlacement.deleteMany({ where: { userId: input.userId, itemId: input.itemId } }); // a listed copy is not on show in the room either
      await tx.householdPiece.deleteMany({ where: { userId: input.userId, itemId: input.itemId } }); // nor in the one shared with roommates
      const row = await tx.marketListing.create({
        data: { tenantId: input.tenantId, itemId: input.itemId, sellerId: input.userId, price: input.price, feeBps: input.limits.feeBps, createdAt: input.now },
        select: { id: true },
      });
      return { kind: 'ok', id: row.id };
    });
  }

  /** The seller takes their listing down; the copy is theirs to wear again. A frozen one stays with staff. */
  function cancel(input: { readonly userId: string; readonly listingId: string; readonly now: Date }): Promise<'ok' | 'not_found' | 'frozen' | 'closed'> {
    return db.$transaction(async (tx) => {
      const found = await tx.marketListing.findUnique({ where: { id: input.listingId }, select: { itemId: true } });
      if (!found) return 'not_found';
      await lockItem(tx, found.itemId);
      const row = await tx.marketListing.findUniqueOrThrow({ where: { id: input.listingId }, select: { sellerId: true, status: true } });
      if (row.sellerId !== input.userId) return 'not_found';
      if (row.status === 'frozen') return 'frozen';
      if (row.status !== 'open') return 'closed';
      await tx.marketListing.update({ where: { id: input.listingId }, data: { status: 'cancelled', closedAt: input.now } });
      return 'ok';
    });
  }

  /**
   * Buy the best ask for an item at or under `maxPrice`. `key` names this buy (the request's
   * Idempotency-Key): sending it again answers with the first result and charges nothing.
   */
  function buy(input: {
    readonly tenantId: string; readonly userId: string; readonly itemId: string; readonly maxPrice: number; readonly key: string; readonly limits: MarketLimits; readonly now: Date;
  }): Promise<BuyResult> {
    const buyKey = `market:buy:${input.key}`;
    return db.$transaction(async (tx): Promise<BuyResult> => {
      await lockTrader(tx, input.userId);
      const first = await tx.ledgerEntry.findUnique({
        where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey: buyKey } },
        select: { delta: true, balanceAfter: true, refId: true },
      });
      // The same key for another item is a different buy: refused, never answered with the first one.
      if (first && (await tx.marketListing.findUnique({ where: { id: first.refId ?? '' }, select: { itemId: true } }))?.itemId !== input.itemId) return { kind: 'key_reused' };
      if (first) return { kind: 'ok', replayed: true, listingId: first.refId ?? '', price: -first.delta, balance: first.balanceAfter };

      const blocked = await gate(tx, input.userId, input.limits, input.now);
      if (blocked) return blocked;
      const boughtToday = await tx.marketListing.count({ where: { buyerId: input.userId, closedAt: { gte: utcDayStart(input.now) } } });
      if (boughtToday >= input.limits.buysPerDay) return { kind: 'cap' };

      if ((await lockItem(tx, input.itemId)).length === 0) return { kind: 'not_found' };
      const item = await tx.item.findUniqueOrThrow({ where: { id: input.itemId }, select: { kind: true, name: true, source: true, status: true, tenantId: true } });
      if (item.source !== 'community' || item.tenantId !== input.tenantId || !TRADABLE.includes(item.status) || art.isShelved(item.kind)) return { kind: 'not_found' };
      const asks = await tx.marketListing.findMany({
        // The same asks `view` shows: a load-test account's listing is never bought either.
        where: { itemId: input.itemId, tenantId: input.tenantId, status: 'open', price: { lte: input.maxPrice }, seller: { isSynthetic: false } },
        select: { id: true, sellerId: true, price: true, feeBps: true, createdAt: true },
      });
      const linked = await linkedTo(tx, input.userId, [...new Set(asks.map((a) => a.sellerId))], input.limits.linkDays, input.now);
      const pick = core.pickAsk(asks.map((a) => ({ id: a.id, sellerId: a.sellerId, price: a.price, at: a.createdAt.getTime() })), input.userId, input.maxPrice, linked);
      if (pick.kind !== 'fill') return { kind: pick.kind };
      if (await tx.inventoryItem.findUnique({ where: { userId_itemId: { userId: input.userId, itemId: input.itemId } }, select: { id: true } })) return { kind: 'owned' };
      const ask = asks.find((a) => a.id === pick.ask.id);
      if (!ask) throw new Error('picked ask is not among the asks');

      await lockWallets(tx, [input.userId, ask.sellerId]);
      const paid = await applyLedger(tx, {
        userId: input.userId, delta: -ask.price, kind: 'market.buy', idempotencyKey: buyKey, refType: 'listing', refId: ask.id, memo: item.name,
      }, undefined, input.now);
      if (paid.kind === 'insufficient') return { kind: 'insufficient', balance: paid.balance, price: ask.price };
      const fee = core.marketFee(ask.price, ask.feeBps);
      if (ask.price - fee > 0) {
        await applyLedger(tx, {
          userId: ask.sellerId, delta: ask.price - fee, kind: 'market.sale', idempotencyKey: `market:sale:${ask.id}`, refType: 'listing', refId: ask.id, memo: item.name,
        }, undefined, input.now);
      }
      // The copy changes hands: off the seller's slots, into the buyer's inventory.
      await tx.equippedItem.deleteMany({ where: { userId: ask.sellerId, itemId: input.itemId } });
      await tx.inventoryItem.update({
        where: { userId_itemId: { userId: ask.sellerId, itemId: input.itemId } },
        data: { userId: input.userId, source: 'market', refId: ask.id, acquiredAt: input.now },
      });
      await tx.marketListing.update({ where: { id: ask.id }, data: { status: 'sold', buyerId: input.userId, fee, closedAt: input.now } });
      await notify(tx, ask.sellerId, 'market.sold', { name: item.name, price: ask.price, fee, earned: ask.price - fee });
      return { kind: 'ok', replayed: false, listingId: ask.id, price: ask.price, balance: paid.balance };
    });
  }

  /**
   * What the market page shows one player: every open ask of their university by a real player (a
   * load-test account's listing is never shown or counted; one by an account linked to this player is
   * marked `linked`), what they could list, their own listings (every held one, and the latest closed
   * ones), and today's counts against the caps.
   */
  async function view(tenantId: string, userId: string, limits: MarketLimits, now: Date) {
    const shown = { tenantId, status: 'open', item: { status: { in: TRADABLE }, kind: NOT_SHELVED }, seller: { isSynthetic: false } } as const;
    const [open, counts, owned, held, closed, listed, bought, user] = await Promise.all([
      db.marketListing.findMany({
        where: shown,
        orderBy: [{ price: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: 500,
        select: LISTING,
      }),
      // The page says how many listings each item has: counted in full, not from the capped rows above.
      db.marketListing.groupBy({ by: ['itemId'], where: shown, _count: { _all: true } }),
      db.inventoryItem.findMany({
        where: { userId, source: { in: SELLABLE_COPIES }, item: { source: 'community', tenantId, status: { in: TRADABLE }, kind: NOT_SHELVED } },
        orderBy: { acquiredAt: 'desc' },
        select: { item: ITEM },
      }),
      // Held listings are never cut off: each one is a copy in escrow the page must show and let go of.
      db.marketListing.findMany({ where: { sellerId: userId, status: { in: HELD } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: LISTING }),
      db.marketListing.findMany({ where: { sellerId: userId, status: { notIn: HELD } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50, select: LISTING }),
      db.marketListing.count({ where: { sellerId: userId, createdAt: { gte: utcDayStart(now) } } }),
      db.marketListing.count({ where: { buyerId: userId, closedAt: { gte: utcDayStart(now) } } }),
      db.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true } }),
    ]);
    const escrowed = new Set(held.map((l) => l.item.id));
    const linked = await linkedTo(db, userId, [...new Set(open.map((l) => l.sellerId).filter((id) => id !== userId))], limits.linkDays, now);
    const mine = [...held, ...closed].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
    const until = new Date(user.createdAt.getTime() + limits.coolingDays * DAY_MS);
    return {
      open: open.map((l) => ({ ...toListing(l), ...(linked.has(l.sellerId) ? { linked: true as const } : {}) })),
      /** Real open listings per item, in full. */
      counts: new Map(counts.map((c) => [c.itemId, c._count._all])),
      sellable: owned.map((o) => toItem(o.item)).filter((i) => !escrowed.has(i.id)),
      mine: mine.map(toListing),
      today: { listed, bought },
      coolingUntil: limits.coolingDays > 0 && until > now ? until : null,
    };
  }

  /** Staff: a university's open and frozen listings, and the latest sales. */
  async function staffList(tenantId: string): Promise<MarketListingRow[]> {
    const rows = await db.marketListing.findMany({
      where: { tenantId, status: { in: ['open', 'frozen', 'sold'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
      select: LISTING,
    });
    return rows.map(toListing);
  }

  /**
   * Staff hold a listing (`freeze`: nobody can buy it, the seller cannot take it back), let it go
   * (`release`) or end it (`cancel`: the copy is the seller's again). Recorded in staff_actions.
   */
  function staffAct(input: {
    readonly tenantId: string; readonly listingId: string; readonly actorId: string; readonly action: 'freeze' | 'release' | 'cancel'; readonly reason: string; readonly now: Date;
  }): Promise<'ok' | 'not_found' | 'wrong_status'> {
    const from = { freeze: ['open'], release: ['frozen'], cancel: HELD }[input.action];
    const to = { freeze: 'frozen', release: 'open', cancel: 'cancelled' }[input.action];
    return db.$transaction(async (tx) => {
      const found = await tx.marketListing.findUnique({ where: { id: input.listingId }, select: { itemId: true, tenantId: true } });
      if (!found || found.tenantId !== input.tenantId) return 'not_found';
      await lockItem(tx, found.itemId);
      const row = await tx.marketListing.findUniqueOrThrow({ where: { id: input.listingId }, select: { status: true, price: true, item: { select: { name: true } } } });
      if (!from.includes(row.status)) return 'wrong_status';
      await tx.marketListing.update({ where: { id: input.listingId }, data: { status: to, ...(to === 'cancelled' ? { closedAt: input.now } : {}) } });
      await audit(tx, {
        tenantId: input.tenantId, actorId: input.actorId, action: `market.${input.action}`, targetType: 'listing', targetId: input.listingId,
        details: { label: row.item.name, from: row.status, to, price: row.price, reason: input.reason },
      });
      return 'ok';
    });
  }

  return { list, cancel, buy, view, staffList, staffAct };
}
