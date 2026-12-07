// @quad/core — the Workshop marketplace's order book (docs/WORKSHOP.md §8). Fixed-price asks for one
// item, best first: lowest price, then oldest, then id. A buy names the most it will pay and takes the
// best ask it is allowed to trade with, at that ask's price. Pure: the database hands in the rows.
import type { ItemArt, ItemKind } from '../art/index.js';

export interface Ask {
  readonly id: string;
  readonly sellerId: string;
  readonly price: number;
  /** When it was listed, ms. Earlier wins a tie on price. */
  readonly at: number;
}

/** Price, then time, then id: a total order, so two servers always agree on the best ask. */
export function compareAsks(a: Ask, b: Ask): number {
  return a.price - b.price || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export type AskPick =
  | { readonly kind: 'fill'; readonly ask: Ask }
  /** `self`: the only asks in reach are the buyer's own. `linked`: or an account tied to the buyer. */
  | { readonly kind: 'none' | 'self' | 'linked' };

/**
 * The ask a buy takes: the best one priced at or under `maxPrice` whose seller is neither the buyer
 * nor in `linked`. Asks it had to pass over say why nothing was taken.
 */
export function pickAsk(asks: readonly Ask[], buyerId: string, maxPrice: number, linked: ReadonlySet<string>): AskPick {
  let skipped: 'none' | 'self' | 'linked' = 'none';
  for (const ask of [...asks].sort(compareAsks)) {
    if (ask.price > maxPrice) break;
    if (ask.sellerId === buyerId) skipped = 'self';
    else if (linked.has(ask.sellerId)) skipped = skipped === 'self' ? 'self' : 'linked';
    else return { kind: 'fill', ask };
  }
  return { kind: skipped };
}

/**
 * The house fee on a sale, in tickets: `feeBps` of the price, rounded up, so any fee above zero takes
 * at least one ticket. It leaves circulation (a sink). The seller gets `price - marketFee(...)`.
 */
export const marketFee = (price: number, feeBps: number): number => Math.min(price, Math.ceil((price * feeBps) / 10_000));

// ---- Contracts --------------------------------------------------------------------------------------

export interface MarketRules {
  /** House fee in basis points (1000 = 10%). */
  readonly feeBps: number;
  readonly minPrice: number;
  readonly maxPrice: number;
  readonly listsPerDay: number;
  readonly buysPerDay: number;
  /** Days an account must exist before it can list or buy. */
  readonly coolingDays: number;
}

export interface MarketAsk {
  readonly id: string;
  readonly price: number;
  /** The house fee this sale would take, as stated when it was listed. */
  readonly fee: number;
  readonly seller: string;
  readonly at: string;
  readonly mine?: true;
  /** The seller is linked to you (same person, or a recent invite): you cannot buy this one. */
  readonly linked?: true;
}

export interface MarketItemView {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly art: ItemArt;
  readonly creator?: string;
}

export interface MarketBook {
  readonly item: MarketItemView;
  /** Open listings of this item by real players, all of them (`asks` may be cut short on a busy market). */
  readonly listed: number;
  /** Best first. */
  readonly asks: readonly MarketAsk[];
}

export type MarketListingStatus = 'open' | 'frozen' | 'sold' | 'cancelled';

export interface MarketListingView {
  readonly id: string;
  readonly item: MarketItemView;
  readonly price: number;
  readonly fee: number;
  readonly status: MarketListingStatus;
  readonly at: string;
  readonly closedAt?: string;
}

export interface MarketResponse {
  readonly rules: MarketRules;
  /** Listings and buys started today (UTC), against `rules.listsPerDay` and `rules.buysPerDay`. */
  readonly today: { readonly listed: number; readonly bought: number };
  /** Null when the account can trade; else the moment it can. */
  readonly coolingUntil: string | null;
  readonly books: readonly MarketBook[];
  /** Workshop items this player owns and could list now. */
  readonly sellable: readonly MarketItemView[];
  /** This player's listings, newest first. */
  readonly listings: readonly MarketListingView[];
}

export interface MarketBuyResponse {
  readonly listingId: string;
  readonly itemId: string;
  readonly price: number;
  readonly balance: number;
}

export type MarketRefusal = 'none' | 'self' | 'linked' | 'owned' | 'insufficient' | 'cooling' | 'cap' | 'listed' | 'key_reused';

export interface StaffMarketListing extends MarketListingView {
  readonly seller: string;
  readonly buyer?: string;
}
