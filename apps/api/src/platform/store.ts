// apps/api — the store: the paid catalogue (docs/PAYMENTS.md §11). A starter pack (once per account),
// a season pass (once a season) and limited drops (true stock in Postgres), each sold through Stripe
// Checkout in payment mode, settled by the same webhook as Afterclass+. The season's free track is for
// everyone and needs no Stripe. Every price shown is read from Stripe; every count and stock from
// Postgres. A product with no configured price is not shown for sale and cannot be bought.
import type { FastifyPluginAsync } from 'fastify';
import { platformOrigin } from '@quad/config';
import { art, platform as contracts } from '@quad/core';
import type { ItemRow, PurchaseGrant, PurchaseRow } from '@quad/db';
import { DROPS } from './catalog.js';
import type { Platform } from './platform.js';
import type { RewardsConfig } from './rewards.js';
import { StripeError } from './stripe.js';
import { body, fail, noStore, requireAccount } from './http.js';
import { moneyOpen } from './money-gates.js';
import { endCheckouts } from './plus.js';

const PRICE_TTL_MS = 10 * 60_000;
/** Checkout and its hold last 31 minutes: Stripe's shortest session expiry is 30 minutes after creation. */
export const HOLD_MS = 31 * 60_000;
/** Rewards reached in a season can be claimed for a week after it ends. */
export const CLAIM_GRACE_MS = 7 * 24 * 3600_000;
/** The timed pass settles a pending purchase this long after its hold ended, asking Stripe. */
const SWEEP_GRACE_MS = 10 * 60_000;
const NOT_OPEN = 'This is not on sale. Nothing was charged.';

type Season = RewardsConfig['season'];

/** The season's dates, or null when the configured dates do not read as a season. */
export function seasonWindow(season: Season): { start: Date; end: Date; claimBy: Date } | null {
  const start = new Date(season.startsAt);
  const end = new Date(season.endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  return { start, end, claimBy: new Date(end.getTime() + CLAIM_GRACE_MS) };
}

const seasonProduct = (season: Season): string => `season:${season.id}`;

/** What a paid purchase brings at once, by its product. A pass brings its track, claimed tier by tier. */
export function grantFor(rewards: RewardsConfig, row: Pick<PurchaseRow, 'product'>): PurchaseGrant | null {
  if (row.product === 'starter') return { tickets: rewards.starter.tickets, kind: 'catalogue.starter', itemId: rewards.starter.itemId, label: 'Starter pack' };
  if (row.product.startsWith('season:')) return { tickets: 0, kind: 'season.paid', label: row.product === seasonProduct(rewards.season) ? `${rewards.season.name} pass` : 'Season pass' };
  if (row.product.startsWith('drop:')) return { tickets: 0, kind: 'catalogue.drop', itemId: row.product.slice('drop:'.length), label: 'Limited drop' };
  return null;
}

const storeItem = (i: ItemRow): contracts.StoreItem => ({
  id: i.id, name: i.name, rarity: i.rarity, art: art.oneSide(i.art as art.ItemArt), ...(i.description ? { description: i.description } : {}),
});

/** The store's reads, kept per platform so the Stripe price cache is shared by the route and the homepage offer. */
function makeReader(platform: Platform) {
  const { repo, rewards, payments } = platform;
  // Prices are Stripe's, read from Stripe and kept ten minutes each.
  const cache = new Map<string, { price: contracts.Money | null; at: number }>();
  async function priceOf(key: string): Promise<contracts.Money | null> {
    const id = payments?.prices?.[key];
    if (!payments || !id) return null;
    const now = platform.now().getTime();
    const hit = cache.get(id);
    if (hit && now - hit.at < PRICE_TTL_MS) return hit.price;
    try {
      const read = await payments.stripe.getPrice(id);
      // A recurring price here would be a setup mistake: the store sells one-time prices only.
      const price = read && read.interval === null ? { amountCents: read.amountCents, currency: read.currency } : null;
      cache.set(id, { price, at: now });
      return price;
    } catch (err) {
      platform.warn(`store: could not read the price for ${key} from Stripe`, err);
      return null;
    }
  }

  /** The starter item, when it is a shop item with a ticket price (so the comparison is real). */
  async function starterItem(): Promise<ItemRow | null> {
    const item = await repo.economy.getItem(rewards.starter.itemId);
    return item && item.status === 'active' && item.source === 'catalog' && item.price !== null && item.price > 0 ? item : null;
  }

  async function seasonView(userId: string, mine: ReadonlyMap<string, PurchaseRow>, selling: boolean): Promise<contracts.SeasonView | null> {
    const season = rewards.season;
    const window = seasonWindow(season);
    const now = platform.now();
    if (!window || now >= window.claimBy) return null;
    const pass = mine.get(seasonProduct(season));
    const owned = pass?.status === 'paid';
    const pending = pass?.status === 'pending';
    const onSale = selling && now >= window.start && now < window.end && (!pass || pending) ? await priceOf('season') : null;
    const [points, claimed, items] = await Promise.all([
      repo.catalogue.seasonPoints(userId, window.start, window.end),
      repo.catalogue.claimed(userId, season.id),
      Promise.all([...season.free, ...season.paid].map((t) => (t.itemId ? repo.economy.getItem(t.itemId) : null))),
    ]);
    const byId = new Map(items.flatMap((i) => (i ? [[i.id, i] as const] : [])));
    const tiers = (track: 'free' | 'paid', list: Season['free']): contracts.SeasonTierView[] =>
      list.map((t, tier) => {
        const item = t.itemId ? byId.get(t.itemId) : undefined;
        return { count: t.count, tickets: t.tickets, ...(item ? { item: storeItem(item) } : {}), reached: points >= t.count, claimed: claimed.has(`${track}:${tier}`) };
      });
    return {
      id: season.id,
      name: season.name,
      startsAt: window.start.toISOString(),
      endsAt: window.end.toISOString(),
      claimBy: window.claimBy.toISOString(),
      points,
      free: tiers('free', season.free),
      ...(owned || onSale ? { paid: tiers('paid', season.paid) } : {}),
      pass: { price: onSale, owned, pending },
    };
  }

  /** What this player sees on `/store`: every price from Stripe, every count and stock from Postgres. */
  async function view(userId: string): Promise<contracts.StoreResponse> {
    const mine = await repo.catalogue.mine(userId);
    // A pending purchase is not bought: the player can still resume (or let lapse) its checkout.
    const bought = mine.has('starter') && mine.get('starter')?.status !== 'pending';
    const starterPending = mine.get('starter')?.status === 'pending';
    // A closed money gate (ADR-0020): nothing shows a price, so nothing shows a Buy button. What was
    // bought, and the free track, are unchanged.
    const selling = await moneyOpen(platform, 'store');
    const [season, starterPrice, item, owned] = await Promise.all([
      seasonView(userId, mine, selling),
      bought || !selling ? null : priceOf('starter'),
      starterItem(),
      repo.economy.inventory(userId),
    ]);
    const has = new Set(owned.map((o) => o.id));
    const drops: Array<contracts.StoreResponse['drops'][number]> = [];
    for (const id of selling ? DROPS : []) {
      const [row, price] = await Promise.all([repo.economy.getItem(id), priceOf(`drop:${id}`)]);
      if (!row || !price || row.status !== 'active' || row.maxSupply === null) continue;
      drops.push({
        item: storeItem(row), price, left: Math.max(0, row.maxSupply - row.sold), of: row.maxSupply, owned: has.has(id), pending: mine.get(`drop:${id}`)?.status === 'pending',
      });
    }
    return {
      season,
      starter: item && (starterPrice || bought)
        ? { price: starterPrice, tickets: rewards.starter.tickets, item: storeItem(item), shopPrice: item.price ?? 0, worth: rewards.starter.tickets + (item.price ?? 0), bought, pending: starterPending }
        : null,
      drops,
    };
  }

  return { priceOf, starterItem, view };
}

const readers = new WeakMap<Platform, ReturnType<typeof makeReader>>();
function readerFor(platform: Platform): ReturnType<typeof makeReader> {
  let r = readers.get(platform);
  if (!r) readers.set(platform, (r = makeReader(platform)));
  return r;
}

/** `/store` as this player would see it. */
export const storeView = (platform: Platform, userId: string): Promise<contracts.StoreResponse> => readerFor(platform).view(userId);

/** Something on `/store` this player can buy (or resume) right now: what the homepage store offer promises (ADR-0023). */
export function storeOnSale(v: contracts.StoreResponse): boolean {
  return !!v.starter?.price || !!v.season?.pass.price || v.drops.some((d) => !d.owned && (d.pending || d.left > 0));
}

export function makeStoreRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards, payments } = platform;
  const read = { preHandler: platform.limit('store', 60, 60) };
  const go = { preHandler: platform.limit('store-go', 10, 600) };
  const { priceOf, starterItem, view } = readerFor(platform);

  return async (app) => {
    app.get('/api/v1/store', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const response = await view(account.userId);
      noStore(reply);
      return reply.send(response);
    });

    app.post('/api/v1/store/checkout', go, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!payments || !(await moneyOpen(platform, 'store'))) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
      const input = body(request);
      const what = input['product'];
      const itemId = typeof input['itemId'] === 'string' ? input['itemId'] : '';
      if (what !== 'starter' && what !== 'season' && what !== 'drop') return fail(reply, request, 422, 'VALIDATION_ERROR', 'product must be starter, season or drop.');
      // The 18+ attestation (ADR-0013 §2 item 10), the same box as Afterclass+, on every checkout.
      if (input['adult'] === false) return fail(reply, request, 403, 'FORBIDDEN', 'The store is for players 18 or older. Everything free on Afterclass stays free.');
      if (input['adult'] !== true) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Confirm you are 18 or older: { adult: true }.');
      if (await repo.accounts.isSynthetic(account.userId)) return fail(reply, request, 403, 'FORBIDDEN', 'This account cannot buy.');
      const now = platform.now();
      let product: string;
      let priceKey: string;
      if (what === 'starter') {
        const item = await starterItem();
        if (!item) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);
        if (await repo.economy.ownedKind(account.userId, item.id)) {
          return fail(reply, request, 409, 'CONFLICT', `You already own ${item.name}, so the pack would give you less than it says. It stays off for you.`, { reason: 'owned' });
        }
        product = 'starter';
        priceKey = 'starter';
      } else if (what === 'season') {
        const window = seasonWindow(rewards.season);
        if (!window || now < window.start || now >= window.end) return fail(reply, request, 409, 'CONFLICT', 'The pass is sold only while its season runs.', { reason: 'closed' });
        product = seasonProduct(rewards.season);
        priceKey = 'season';
      } else {
        if (!DROPS.includes(itemId)) return fail(reply, request, 404, 'NOT_FOUND', 'No such drop.');
        product = `drop:${itemId}`;
        priceKey = product;
      }
      const priceId = payments.prices?.[priceKey];
      if (!priceId || !(await priceOf(priceKey))) return fail(reply, request, 503, 'INTERNAL', NOT_OPEN);

      await repo.plus.attestAdult(account.userId, now);
      const holdUntil = new Date(now.getTime() + HOLD_MS);
      const held = await repo.catalogue.reserve({ userId: account.userId, product, holdUntil, now });
      if (held.kind === 'taken') {
        // A checkout of theirs that is still open: send them back to it rather than open a second.
        const open = (await repo.catalogue.mine(account.userId)).get(product);
        if (open?.status === 'pending' && open.sessionId) {
          const session = await payments.stripe.getCheckoutSession(open.sessionId).catch(() => null);
          if (session?.status === 'open' && session.url) {
            noStore(reply);
            return reply.send({ url: session.url } satisfies contracts.PlusRedirect);
          }
        }
        const message = open?.status === 'pending'
          ? 'Your last checkout for this is still being settled. Try again in a few minutes.'
          : open?.status === 'revoked' ? 'Your purchase of this was refunded or disputed, so it cannot be bought again.'
          : what === 'starter' ? 'The starter pack is one per account, and you have had yours.' : what === 'season' ? 'You already have this season’s pass.' : 'You already have this drop.';
        return fail(reply, request, 409, 'CONFLICT', message, { reason: 'taken' });
      }
      if (held.kind === 'sold_out') return fail(reply, request, 409, 'CONFLICT', 'Sold out. Every one has been bought.', { reason: 'sold_out' });
      if (held.kind === 'owned') return fail(reply, request, 409, 'CONFLICT', 'You already have this drop.', { reason: 'owned' });
      if (held.kind !== 'ok') return fail(reply, request, 404, 'NOT_FOUND', 'No such drop.');

      const origin = platformOrigin(request.headers.host);
      try {
        const session = await payments.stripe.createPaymentCheckout({
          userId: account.userId, purchaseId: held.id, priceId, expiresAt: holdUntil, successUrl: `${origin}/store?checkout=done`, cancelUrl: `${origin}/store`,
        });
        const kept = await repo.catalogue.attachSession(held.id, session.id).catch((err: unknown) => {
          platform.warn('store: a checkout could not be recorded', err);
          return false;
        });
        // One that could not be recorded (the account was deleted meanwhile) is closed, never handed out.
        if (!kept) {
          await endCheckouts(platform, [session.id]);
          await repo.catalogue.release(held.id);
          return fail(reply, request, 409, 'CONFLICT', 'That checkout was closed. Nothing was charged.');
        }
        noStore(reply);
        return reply.send({ url: session.url } satisfies contracts.PlusRedirect);
      } catch (err) {
        platform.warn('store: checkout session failed', err);
        await repo.catalogue.release(held.id);
        return fail(reply, request, 502, 'INTERNAL', 'Stripe did not answer. Nothing was charged. Try again.');
      }
    });

    app.post('/api/v1/store/claim', go, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const season = rewards.season;
      const window = seasonWindow(season);
      const now = platform.now();
      if (!window || now < window.start || now >= window.claimBy) return fail(reply, request, 409, 'CONFLICT', 'There is no season to claim from right now.');
      const pass = (await repo.catalogue.mine(account.userId)).get(seasonProduct(season));
      const points = await repo.catalogue.seasonPoints(account.userId, window.start, window.end);
      const got = await repo.catalogue.claim({
        userId: account.userId, seasonId: season.id, points, free: season.free, paid: season.paid, passId: pass?.status === 'paid' ? pass.id : null, now,
      });
      noStore(reply);
      return reply.send(got satisfies contracts.SeasonClaimResponse);
    });
  };
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown): string | null => (typeof v === 'string' && v ? v : isRecord(v) && typeof v['id'] === 'string' ? v['id'] : null);

/** Events the store handles: its own Checkout Sessions (payment mode), refunds and disputes. */
export const isStoreEvent = (type: string, object: Json): boolean =>
  (type.startsWith('checkout.session.') && object['mode'] === 'payment') || type === 'charge.refunded' || type === 'charge.dispute.created';

/**
 * One store event from the webhook, already signature-checked. A Checkout Session event is a prompt:
 * the session is read fresh from Stripe and the purchase settled from that. A full refund or any
 * dispute takes back what the purchase granted. Throws StripeError when Stripe does not answer (the
 * webhook then answers 503 and Stripe retries); nothing is recorded in that case.
 */
export async function handleStoreEvent(platform: Platform, event: { id: string; type: string; object: Json }, now: Date): Promise<void> {
  const { repo, rewards, payments } = platform;
  if (!payments) return;
  const ref = { id: event.id, type: event.type };
  if (event.type.startsWith('checkout.session.')) {
    const metadata = isRecord(event.object['metadata']) ? event.object['metadata'] : {};
    const purchaseId = typeof metadata['purchase_id'] === 'string' ? metadata['purchase_id'] : null;
    const sessionId = idOf(event.object['id']);
    if (!purchaseId || !sessionId) {
      await repo.plus.recordEvent(event.id, event.type, now);
      return;
    }
    const outcome = await repo.catalogue.settle(purchaseId, () => payments.stripe.getCheckoutSession(sessionId), (row) => grantFor(rewards, row), now, ref);
    if (outcome === 'late') platform.warn(`store: purchase ${purchaseId} was paid after its hold ended; refund it in Stripe`, null);
    if (outcome === 'not_found') platform.warn(`store: ${event.type} names no purchase here`, null);
    return;
  }
  const paymentIntent = idOf(event.object['payment_intent']);
  // A partial refund takes nothing back (docs/PAYMENTS.md §11); a full one, or any dispute, does.
  const full = event.type === 'charge.dispute.created' || event.object['refunded'] === true;
  if (!paymentIntent || !full) {
    await repo.plus.recordEvent(event.id, event.type, now);
    return;
  }
  await repo.catalogue.revoke(paymentIntent, event.type === 'charge.refunded' ? 'refund' : 'dispute', now, ref);
}

/** The timed pass: settle pending purchases whose hold has ended, asking Stripe how their session ended. */
export async function runStoreSweep(platform: Platform): Promise<void> {
  const { repo, rewards, payments } = platform;
  if (!payments) return;
  for (const row of await repo.catalogue.stale(platform.now(), SWEEP_GRACE_MS)) {
    try {
      const outcome = await repo.catalogue.settle(row.id, (r) => (r.sessionId ? payments.stripe.getCheckoutSession(r.sessionId) : Promise.resolve(null)), (r) => grantFor(rewards, r), platform.now());
      if (outcome === 'late') platform.warn(`store: purchase ${row.id} was paid after its hold ended; refund it in Stripe`, null);
    } catch (err) {
      if (!(err instanceof StripeError)) throw err;
      platform.warn('store: could not settle a held purchase; will retry', err);
    }
  }
}
