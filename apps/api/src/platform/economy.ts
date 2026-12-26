// apps/api — tickets, the shop and the locker: what a player earns, buys, owns and wears, and the
// two things staff can do to a balance. Every amount and every decision is the server's: a client
// names an item and never sends a price, a balance or an owner.
//
// Tickets have no cash value and nothing here takes a payment: there is no such code path (ADR-0011).
// The rules that must hold under any race (one charge per purchase, no negative balance, supply,
// one refund per purchase) live in the repository's transactions; see docs/ECONOMY.md.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { art } from '@quad/core';
import type { domain, platform as contracts } from '@quad/core';
import type { ItemRow, LedgerCursor, LedgerRow, ShopItemRow } from '@quad/db';
import { readIdempotencyKey } from '../routes/idempotency.js';
import { checkAchievements } from './achievements.js';
import { DROPS } from './catalog.js';
import type { Platform } from './platform.js';
import { body, cleanText, fail, intParam, noStore, param, query, requireAccount, requireStaff, toCard } from './http.js';
import { earnByPlaying } from './play.js';
import type { RewardsConfig } from './rewards.js';
import { grantFor } from './store.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long an item counts as new on the shelves. */
const NEW_FOR_MS = 14 * DAY_MS;
const PROFILE_KINDS: readonly string[] = ['frame', 'banner', 'title'];
/** Every slot something can be worn in: the three on a player card, and one per game cosmetic. */
const SLOTS = new Set(art.ITEM_KINDS.filter((kind) => !art.isShelved(kind)).map((kind) => art.SLOT_FOR_KIND[kind]).filter((slot): slot is string => slot !== null));
/** The most one staff adjustment may move. A larger correction takes several, each with its reason. */
const MAX_ADJUSTMENT = 100_000;

/** The shelves an item sits on. Decided here so every client shows the same shop. */
export function shelvesOf(
  item: Pick<ItemRow, 'kind' | 'featured' | 'createdAt' | 'maxSupply' | 'availableUntil' | 'source' | 'gameId'>,
  now: Date,
): contracts.ShopShelf[] {
  const on: ReadonlyArray<readonly [contracts.ShopShelf, boolean]> = [
    ['featured', item.featured],
    ['new', now.getTime() - item.createdAt.getTime() < NEW_FOR_MS],
    ['limited', item.maxSupply !== null || item.availableUntil !== null],
    ['community', item.source === 'community'],
    ['game', item.gameId !== null],
    ['profile', PROFILE_KINDS.includes(item.kind)],
    ['guild', item.kind === 'emblem'],
    ['collectibles', item.kind === 'collectible'],
  ];
  return on.filter(([, yes]) => yes).map(([shelf]) => shelf);
}

/** A page cursor is "<time>|<entry id>" of the last line already shown. Null when it is not one. */
/** The cursor after a page read with one extra row (`found`), or null when there is no next page. */
export function nextCursor(found: ReadonlyArray<{ readonly createdAt: Date; readonly id: string }>, limit: number): string | null {
  const last = found[limit - 1];
  return found.length > limit && last ? `${last.createdAt.toISOString()}|${last.id}` : null;
}

export function readCursor(raw: string): LedgerCursor | null {
  const [iso = '', id = '', ...rest] = raw.split('|');
  const at = new Date(iso);
  return id && rest.length === 0 && !Number.isNaN(at.getTime()) ? { at, id } : null;
}

/** How each earned-only item is earned, for the ones the reward table knows about. */
function earnedBy(rewards: RewardsConfig): ReadonlyMap<string, string> {
  const { season } = rewards;
  return new Map([
    ...rewards.referral.milestones.flatMap((m) => (m.itemId ? [[m.itemId, `Invite ${m.count} ${m.count === 1 ? 'friend' : 'friends'} who play`] as const] : [])),
    ...season.free.flatMap((t) => (t.itemId ? [[t.itemId, `Reach ${t.count} points on the ${season.name} free track`] as const] : [])),
    ...season.paid.flatMap((t) => (t.itemId ? [[t.itemId, `Reach ${t.count} points on the ${season.name} pass track`] as const] : [])),
  ]);
}

/** Where an item of this kind is worn, as a field to spread into a response. */
const slotOf = (kind: string): { slot?: string } => {
  const slot = art.SLOT_FOR_KIND[kind as art.ItemKind];
  return slot ? { slot } : {};
};

function toShopItem(row: ShopItemRow, now: Date, signedIn: boolean, how: string | undefined): contracts.ShopItem {
  return {
    id: row.id,
    kind: row.kind as art.ItemKind,
    name: row.name,
    ...(row.description ? { description: row.description } : {}),
    rarity: row.rarity,
    price: row.price,
    art: art.onShelf(row.art as art.ItemArt),
    ...(row.gameId ? { gameId: row.gameId } : {}),
    ...(row.source === 'community' && row.creatorHandle ? { creator: row.creatorHandle } : {}),
    ...(signedIn ? { owned: row.owned } : {}),
    ...(row.maxSupply !== null ? { left: Math.max(0, row.maxSupply - row.sold) } : {}),
    ...(row.availableUntil ? { until: row.availableUntil.toISOString() } : {}),
    ...(row.price === null && how ? { earnedBy: how } : {}),
    ...slotOf(row.kind),
    shelves: shelvesOf(row, now),
  };
}

const toLine = (row: LedgerRow): contracts.LedgerLine => ({
  id: row.id,
  amount: row.delta,
  balance: row.balanceAfter,
  kind: row.kind,
  ...(row.memo ? { memo: row.memo } : {}),
  at: row.createdAt.toISOString(),
});

/** Why a purchase that reached the shelf was still refused, and what the player is told. */
const REFUSED: Readonly<Record<'already_owned' | 'sold_out' | 'earned_only' | 'refunded', readonly [contracts.BuyRefusal, string]>> = {
  already_owned: ['owned', 'You already own that.'],
  sold_out: ['sold_out', 'That one is sold out.'],
  earned_only: ['earned_only', 'That one is earned, not sold.'],
  refunded: ['refunded', 'That purchase was refunded. Buy it again to own it.'],
};

export function makeEconomyRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('shop', 240, 60) };
  const buy = { preHandler: platform.limit('shop-buy', 30, 60) };
  const wear = { preHandler: platform.limit('locker', 60, 60) };
  const staff = { preHandler: platform.limit('staff-tickets', 60, 60) };

  /** One page of a player's ledger, newest first, or null when `before` is not a cursor we issued. */
  async function ledgerPage(userId: string, request: FastifyRequest): Promise<{ rows: readonly LedgerRow[]; page: contracts.WalletHistoryResponse['page'] } | null> {
    const q = query(request);
    const limit = intParam(q['limit'], 20, 1, 50);
    const before = q['before'] ? readCursor(q['before']) : undefined;
    if (before === null) return null;
    // One more than asked for says whether there is a next page without a second query.
    const found = await repo.economy.history(userId, limit + 1, before);
    return { rows: found.slice(0, limit), page: { nextCursor: nextCursor(found, limit), limit } };
  }

  /** Everything a player owns and what they wear. Null only for an account with no username yet. */
  async function locker(account: domain.Account): Promise<contracts.LockerResponse | null> {
    const [rows, cards] = await Promise.all([repo.economy.inventory(account.userId), repo.accounts.cards([account.userId])]);
    const card = cards.get(account.userId);
    if (!card) return null;
    const items = Object.fromEntries(art.ITEM_KINDS.map((kind) => [kind, [] as contracts.LockerItem[]])) as Record<art.ItemKind, contracts.LockerItem[]>;
    const equipped: Record<string, string> = {};
    for (const row of rows) {
      // An item taken down by moderation is out of sight everywhere, its owner's locker included. So is a kind that is put away.
      if (row.status === 'removed' || !art.ITEM_KINDS.includes(row.kind as art.ItemKind) || art.isShelved(row.kind)) continue;
      const kind = row.kind as art.ItemKind;
      items[kind].push({
        id: row.id,
        kind,
        name: row.name,
        ...(row.description ? { description: row.description } : {}),
        rarity: row.rarity,
        art: art.onShelf(row.art as art.ItemArt),
        ...(row.gameId ? { gameId: row.gameId } : {}),
        source: row.acquiredBy,
        at: row.acquiredAt.toISOString(),
        ...slotOf(kind),
        ...(row.equippedSlot ? { equipped: row.equippedSlot } : {}),
      });
      if (row.equippedSlot) equipped[row.equippedSlot] = row.id;
    }
    const banner = card.banner && typeof card.banner === 'object' ? (card.banner as art.ItemArt) : undefined;
    return { card: toCard(card), ...(banner ? { banner } : {}), items, equipped };
  }

  return async (app) => {
    // ---- Wallet: always the caller's own. ----

    app.get('/api/v1/wallet', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      const play = earnByPlaying(platform.rewards);
      const [wallet, earned] = await Promise.all([repo.economy.wallet(account.userId), repo.economy.earned(account.userId, play.kinds, new Date(midnight))]);
      const response: contracts.WalletResponse = {
        balance: wallet.balance,
        lifetimeEarned: wallet.lifetimeEarned,
        today: { earned, cap: play.cap, resetsAt: new Date(midnight + DAY_MS).toISOString() },
        earn: play.ways,
      };
      noStore(reply);
      return reply.send(response);
    });

    app.get('/api/v1/wallet/history', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const page = await ledgerPage(account.userId, request);
      if (!page) return fail(reply, request, 422, 'VALIDATION_ERROR', '`before` must be a cursor from an earlier page.');
      noStore(reply);
      return reply.send({ data: page.rows.map(toLine), page: page.page } satisfies contracts.WalletHistoryResponse);
    });

    // ---- The shop. Browsing needs no account; a visitor sees the first-party catalog. ----

    app.get('/api/v1/shop', read, async (request, reply) => {
      const account = request.account;
      const now = platform.now();
      const rows = await repo.economy.listShop(account?.tenantId ?? request.tenant?.id ?? null, account?.userId ?? null, now);
      const how = earnedBy(platform.rewards);
      noStore(reply);
      // A store drop is sold for money in the store, never for tickets: it is not on these shelves.
      const items = rows.filter((row) => !DROPS.includes(row.id)).map((row) => toShopItem(row, now, account !== null, how.get(row.id)));
      return reply.send({ items } satisfies contracts.ShopResponse);
    });

    // The body carries no price: the charge is the price on the item when the purchase runs.
    // `expectedPrice` only lets a player refuse a price they were not shown.
    app.post('/api/v1/shop/:itemId/buy', buy, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const key = readIdempotencyKey(request);
      if (!key.ok) return fail(reply, request, 422, 'VALIDATION_ERROR', key.message);
      const expected = body(request)['expectedPrice'];
      if (expected !== undefined && !(typeof expected === 'number' && Number.isInteger(expected) && expected >= 0)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'expectedPrice must be a whole number of tickets.');
      }
      const itemId = param(request, 'itemId');
      // A store checkout of theirs that brings this item is still open: buying it here first would
      // leave that payment granting less than it said (docs/PAYMENTS.md §11).
      // ponytail: checked before the purchase transaction, not inside it; the starter route's own
      // owned-check covers the other order, leaving only two requests in the same instant.
      for (const row of (await repo.catalogue.mine(account.userId)).values()) {
        if (row.status === 'pending' && grantFor(platform.rewards, row)?.itemId === itemId) {
          return fail(reply, request, 409, 'CONFLICT', 'You have a store checkout open that includes this item. Finish it on the store page, or buy it here once that checkout lapses (31 minutes after it opened).', {
            reason: 'checkout_open' satisfies contracts.BuyRefusal,
          });
        }
      }
      const result = await repo.economy.purchase({
        userId: account.userId,
        tenantId: account.tenantId,
        itemId,
        key: key.key,
        ...(expected !== undefined ? { expectedPrice: expected } : {}),
        creatorShareBps: platform.rewards.creator.shareBps,
        now: platform.now(),
      });
      noStore(reply);
      switch (result.kind) {
        case 'ok': // the same answer whether this request made the purchase or repeated it
          if (!result.replayed) await checkAchievements(platform, account.tenantId, account.userId);
          return reply.status(201).send({ itemId, price: result.price, balance: result.balance } satisfies contracts.BuyItemResponse);
        case 'not_found':
          return fail(reply, request, 404, 'NOT_FOUND', 'No such item.');
        case 'unavailable':
          return fail(reply, request, 410, 'NOT_FOUND', 'That item is not on sale.');
        case 'price_changed':
          return fail(reply, request, 409, 'CONFLICT', `The price changed. It is ${result.price} tickets now.`, { reason: 'price_changed' satisfies contracts.BuyRefusal, price: result.price });
        case 'insufficient':
          return fail(reply, request, 409, 'CONFLICT', `Not enough tickets: you need ${result.price - result.balance} more.`, {
            reason: 'insufficient' satisfies contracts.BuyRefusal,
            balance: result.balance,
            price: result.price,
          });
        default: {
          const [reason, message] = REFUSED[result.kind];
          return fail(reply, request, 409, 'CONFLICT', message, { reason });
        }
      }
    });

    // ---- The locker: what you own and what you wear. ----

    app.get('/api/v1/locker', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const response = await locker(account);
      noStore(reply);
      return response ? reply.send(response) : fail(reply, request, 404, 'NOT_FOUND', 'No locker yet.');
    });

    app.put('/api/v1/locker/equipped/:slot', wear, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const slot = param(request, 'slot');
      const itemId = body(request)['itemId'];
      if (!SLOTS.has(slot)) return fail(reply, request, 404, 'NOT_FOUND', 'No such slot.');
      if (typeof itemId !== 'string' || !itemId) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say which item: { itemId }.');
      // Not yours, and taken down by moderation, read the same: there is nothing of yours to wear.
      const kind = await repo.economy.ownedKind(account.userId, itemId);
      if (!kind) return fail(reply, request, 404, 'NOT_FOUND', 'You do not own that item.');
      if (art.SLOT_FOR_KIND[kind as art.ItemKind] !== slot) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That item does not go in that slot.');
      const worn = await repo.economy.equip(account.userId, itemId, slot);
      if (worn === 'listed') return fail(reply, request, 409, 'CONFLICT', 'That item is listed on the market. Take the listing down to wear it.', { reason: 'listed' });
      if (worn !== 'ok') return fail(reply, request, 404, 'NOT_FOUND', 'You do not own that item.');
      const response = await locker(account);
      noStore(reply);
      return response ? reply.send(response) : fail(reply, request, 404, 'NOT_FOUND', 'No locker yet.');
    });

    app.delete('/api/v1/locker/equipped/:slot', wear, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const slot = param(request, 'slot');
      if (!SLOTS.has(slot)) return fail(reply, request, 404, 'NOT_FOUND', 'No such slot.');
      await repo.economy.unequip(account.userId, slot);
      const response = await locker(account);
      noStore(reply);
      return response ? reply.send(response) : fail(reply, request, 404, 'NOT_FOUND', 'No locker yet.');
    });

    // ---- Staff: admins of the player's own university. Each action is one ledger entry that names
    // the staff member (ref) and carries the reason (memo), which the player sees in their history. ----

    app.post('/api/v1/staff/tickets', staff, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const key = readIdempotencyKey(request);
      if (!key.ok) return fail(reply, request, 422, 'VALIDATION_ERROR', key.message);
      const input = body(request);
      const handle = input['handle'];
      const delta = input['delta'];
      const reason = cleanText(input['reason'], 200);
      if (typeof handle !== 'string' || typeof delta !== 'number' || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_ADJUSTMENT || !reason) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `An adjustment needs { handle, delta, reason }: a whole number of tickets, not zero, at most ${MAX_ADJUSTMENT} either way.`);
      }
      const target = await repo.accounts.findByHandle(account.tenantId, handle);
      if (!target) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      const result = await repo.economy.apply(
        { userId: target.userId, delta, kind: 'adjustment', idempotencyKey: `adjust:${account.userId}:${key.key}`, refType: 'staff', refId: account.userId, memo: reason },
        undefined,
        platform.now(),
        { tenantId: account.tenantId, actorId: account.userId, action: 'tickets.adjust', targetType: 'player', targetId: target.userId, details: { label: `@${target.handle}`, delta, reason } },
      );
      if (result.kind === 'insufficient') {
        return fail(reply, request, 409, 'CONFLICT', 'That would take the balance below zero.', { balance: result.balance });
      }
      noStore(reply);
      // A repeat of the same key reports the adjustment that was made the first time.
      return reply.send({ handle: target.handle, delta: result.delta, balance: result.balance } satisfies contracts.AdjustTicketsResponse);
    });

    app.post('/api/v1/staff/refunds', staff, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const handle = input['handle'];
      const itemId = input['itemId'];
      const reason = cleanText(input['reason'], 200);
      if (typeof handle !== 'string' || typeof itemId !== 'string' || !itemId || !reason) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'A refund needs { handle, itemId, reason }.');
      }
      const target = await repo.accounts.findByHandle(account.tenantId, handle);
      if (!target) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      const result = await repo.economy.refund(
        { userId: target.userId, itemId, staffUserId: account.userId, reason, now: platform.now() },
        { tenantId: account.tenantId, actorId: account.userId, action: 'tickets.refund', targetType: 'player', targetId: target.userId, details: { label: `@${target.handle}`, item: itemId, reason } },
      );
      noStore(reply);
      if (result.kind === 'ok') {
        return reply.send({ handle: target.handle, itemId, refunded: result.refunded, balance: result.balance } satisfies contracts.RefundItemResponse);
      }
      if (result.kind === 'not_owned') return fail(reply, request, 404, 'NOT_FOUND', 'That player does not own that item.');
      const message = result.kind === 'not_bought' ? 'That item was earned or granted, not bought: there is nothing to refund.' : 'That item was free: there is nothing to refund.';
      return fail(reply, request, 409, 'CONFLICT', message, { reason: result.kind });
    });

    app.get('/api/v1/staff/ledger', staff, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const target = await repo.accounts.findByHandle(account.tenantId, query(request)['handle'] ?? '');
      if (!target) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      const page = await ledgerPage(target.userId, request);
      if (!page) return fail(reply, request, 422, 'VALIDATION_ERROR', '`before` must be a cursor from an earlier page.');
      const actor = (row: LedgerRow): string | null => (row.refType === 'staff' ? row.refId : null);
      const [wallet, cards] = await Promise.all([
        repo.economy.wallet(target.userId),
        repo.accounts.cards(page.rows.flatMap((row) => actor(row) ?? [])),
      ]);
      const response: contracts.StaffLedgerResponse = {
        handle: target.handle,
        balance: wallet.balance,
        lifetimeEarned: wallet.lifetimeEarned,
        data: page.rows.map((row) => {
          const by = cards.get(actor(row) ?? '')?.handle;
          return { ...toLine(row), ...(by ? { by } : {}), ...(row.kind === 'shop.purchase' && row.refId ? { itemId: row.refId } : {}) };
        }),
        page: page.page,
      };
      noStore(reply);
      return reply.send(response);
    });
  };
}
