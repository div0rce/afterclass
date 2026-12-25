// apps/api — the Workshop marketplace (docs/WORKSHOP.md §8, ADR-0014). Players list Workshop
// cosmetics they own for tickets and buy each other's. Tickets only: no route here takes or pays money.
//
// The client names an item and a most-it-will-pay; the server picks the ask, charges its price, takes
// the house fee and moves the copy, all in one transaction (packages/db market.ts). Every count and
// price the page shows is read from the listings and the ledger.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { art, platform as core, type platform as contracts } from '@quad/core';
import type { MarketItemRow, MarketLimits, MarketListingRow } from '@quad/db';
import { readIdempotencyKey } from '../routes/idempotency.js';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, requireAccount, requireStaff } from './http.js';
import type { RewardsConfig } from './rewards.js';
import { moneyOpen } from './money-gates.js';

const toItem = (row: MarketItemRow): contracts.MarketItemView => ({
  id: row.id,
  kind: row.kind as art.ItemKind,
  name: row.name,
  art: art.oneSide(row.art as art.ItemArt),
  ...(row.creatorHandle ? { creator: row.creatorHandle } : {}),
});

const toListing = (row: MarketListingRow): contracts.MarketListingView => ({
  id: row.id,
  item: toItem(row.item),
  price: row.price,
  fee: row.fee ?? core.marketFee(row.price, row.feeBps),
  status: row.status as contracts.MarketListingStatus,
  at: row.createdAt.toISOString(),
  ...(row.closedAt ? { closedAt: row.closedAt.toISOString() } : {}),
});

export function marketRules(rewards: RewardsConfig): contracts.MarketRules {
  const { feeBps, minPrice, maxPrice, listsPerDay, buysPerDay, coolingDays } = rewards.market;
  return { feeBps, minPrice, maxPrice, listsPerDay, buysPerDay, coolingDays };
}

/** Why a list or a buy was refused, as the player reads it. */
function refuse(reply: FastifyReply, request: FastifyRequest, reason: contracts.MarketRefusal | 'synthetic' | 'not_tradable' | 'not_owned', rules: contracts.MarketRules, until?: Date): FastifyReply {
  switch (reason) {
    case 'synthetic':
      return fail(reply, request, 403, 'FORBIDDEN', 'Test accounts do not trade.');
    case 'cooling':
      return fail(reply, request, 403, 'FORBIDDEN', `New accounts can trade ${rules.coolingDays} days after joining.`, { reason, ...(until ? { until: until.toISOString() } : {}) });
    case 'not_owned':
      return fail(reply, request, 404, 'NOT_FOUND', 'You do not own that item.');
    case 'not_tradable':
      return fail(reply, request, 422, 'VALIDATION_ERROR', 'Only Workshop items made at your school can be listed.');
    case 'cap':
      return fail(reply, request, 429, 'RATE_LIMITED', 'You reached today’s market limit. It resets at midnight UTC.', { reason });
    case 'listed':
      return fail(reply, request, 409, 'CONFLICT', 'That item is already listed.', { reason });
    case 'owned':
      return fail(reply, request, 409, 'CONFLICT', 'You already own that.', { reason });
    case 'self':
      return fail(reply, request, 409, 'CONFLICT', 'That listing is yours.', { reason });
    case 'linked':
      return fail(reply, request, 409, 'CONFLICT', 'Accounts that are linked to each other cannot trade.', { reason });
    case 'none':
    default:
      return fail(reply, request, 409, 'CONFLICT', 'Nothing is listed at that price any more.', { reason: 'none' });
  }
}

export function makeMarketRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const rules = marketRules(rewards);
  const limits: MarketLimits = { ...rewards.market };
  const read = { preHandler: platform.limit('market', 120, 60) };
  const write = { preHandler: platform.limit('market-write', 30, 60) };
  const staff = { preHandler: platform.limit('staff-market', 120, 60) };

  return async (app) => {
    // The switch: closed, no market route exists (404).
    if (rewards.market.open !== 1) return;
    // The money gate (ADR-0020): without an approved gate every player route answers 404 too, as if
    // closed. Listings stay as they are and come back when it reopens. Staff routes stay, to clear up.
    app.addHook('onRequest', async (request, reply) => {
      if (request.url.startsWith('/api/v1/staff/')) return;
      if (!(await moneyOpen(platform, 'market'))) return fail(reply, request, 404, 'NOT_FOUND', 'The market is not open.');
    });

    app.get('/api/v1/market', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const view = await repo.market.view(account.tenantId, account.userId, limits, now);
      const books = new Map<string, { item: contracts.MarketItemView; listed: number; asks: contracts.MarketAsk[] }>();
      for (const row of view.open) {
        const book = books.get(row.item.id) ?? { item: toItem(row.item), listed: view.counts.get(row.item.id) ?? 0, asks: [] };
        book.asks.push({
          id: row.id,
          price: row.price,
          fee: core.marketFee(row.price, row.feeBps),
          seller: row.sellerHandle ?? '',
          at: row.createdAt.toISOString(),
          ...(row.sellerId === account.userId ? { mine: true as const } : {}),
          ...(row.linked ? { linked: true as const } : {}),
        });
        books.set(row.item.id, book);
      }
      noStore(reply);
      return reply.send({
        rules,
        today: view.today,
        coolingUntil: view.coolingUntil?.toISOString() ?? null,
        books: [...books.values()],
        sellable: view.sellable.map(toItem),
        listings: view.mine.map(toListing),
      } satisfies contracts.MarketResponse);
    });

    app.post('/api/v1/market/listings', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const itemId = input['itemId'];
      const price = input['price'];
      if (typeof itemId !== 'string' || !itemId) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say which item: { itemId, price }.');
      if (typeof price !== 'number' || !Number.isInteger(price) || price < rules.minPrice || price > rules.maxPrice) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `A price is a whole number of tickets from ${rules.minPrice} to ${rules.maxPrice}.`);
      }
      const result = await repo.market.list({ tenantId: account.tenantId, userId: account.userId, itemId, price, limits, now: platform.now() });
      noStore(reply);
      if (result.kind === 'ok') return reply.status(201).send({ id: result.id, price, fee: core.marketFee(price, rules.feeBps) });
      return refuse(reply, request, result.kind, rules, result.kind === 'cooling' ? result.until : undefined);
    });

    app.delete('/api/v1/market/listings/:id', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const result = await repo.market.cancel({ userId: account.userId, listingId: param(request, 'id'), now: platform.now() });
      if (result === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such listing.');
      if (result === 'frozen') return fail(reply, request, 409, 'CONFLICT', 'Staff are looking at that listing. It stays up until they are done.', { reason: 'frozen' });
      if (result === 'closed') return fail(reply, request, 409, 'CONFLICT', 'That listing is already closed.', { reason: 'closed' });
      return reply.status(204).send();
    });

    // The body carries the most the buyer will pay, never the price charged: that is the ask's own.
    app.post('/api/v1/market/buy', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const key = readIdempotencyKey(request);
      if (!key.ok) return fail(reply, request, 422, 'VALIDATION_ERROR', key.message);
      const input = body(request);
      const itemId = input['itemId'];
      const maxPrice = input['maxPrice'];
      if (typeof itemId !== 'string' || !itemId || typeof maxPrice !== 'number' || !Number.isInteger(maxPrice) || maxPrice < 1) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'A buy needs { itemId, maxPrice }: the most you will pay, in whole tickets.');
      }
      const result = await repo.market.buy({ tenantId: account.tenantId, userId: account.userId, itemId, maxPrice, key: key.key, limits, now: platform.now() });
      noStore(reply);
      switch (result.kind) {
        case 'ok':
          return reply.status(201).send({ listingId: result.listingId, itemId, price: result.price, balance: result.balance } satisfies contracts.MarketBuyResponse);
        case 'not_found':
          return fail(reply, request, 404, 'NOT_FOUND', 'No such item on the market.');
        case 'key_reused':
          return fail(reply, request, 409, 'CONFLICT', 'Idempotency-Key was already used for a different action.', { reason: 'key_reused' });
        case 'insufficient':
          return fail(reply, request, 409, 'CONFLICT', `Not enough tickets: you need ${result.price - result.balance} more.`, { reason: 'insufficient', balance: result.balance, price: result.price });
        case 'cooling':
          return refuse(reply, request, 'cooling', rules, result.until);
        default:
          return refuse(reply, request, result.kind, rules);
      }
    });

    // ---- Staff: see the market, and hold, release or end a listing. ----

    app.get('/api/v1/staff/market', staff, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const rows = await repo.market.staffList(account.tenantId);
      noStore(reply);
      return reply.send({
        listings: rows.map((row) => ({ ...toListing(row), seller: row.sellerHandle ?? '', ...(row.buyerHandle ? { buyer: row.buyerHandle } : {}) })),
      } satisfies { listings: contracts.StaffMarketListing[] });
    });

    app.post('/api/v1/staff/market/:id/:action', staff, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const action = param(request, 'action');
      if (action !== 'freeze' && action !== 'release' && action !== 'cancel') return fail(reply, request, 404, 'NOT_FOUND', 'Unknown action.');
      const reason = cleanText(body(request)['reason'], 300);
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      const result = await repo.market.staffAct({ tenantId: account.tenantId, listingId: param(request, 'id'), actorId: account.userId, action, reason, now: platform.now() });
      if (result === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such listing.');
      if (result === 'wrong_status') return fail(reply, request, 409, 'CONFLICT', 'That listing is not in a state for that.');
      return reply.send({ status: action === 'freeze' ? 'frozen' : action === 'release' ? 'open' : 'cancelled' });
    });
  };
}
