// @quad/core — the paid catalogue (docs/PAYMENTS.md §11) and the prestige ladder (docs/ECONOMY.md §9).
// Pure: no clock, no money moves here. Every number these produce is computed from stored data the
// API passes in; nothing is typed into a page.
import type { ItemArt } from '../art/index.js';

/** One rung of a season track: reach `count` season points to unlock its tickets and item. */
export interface SeasonTier {
  readonly count: number;
  readonly tickets: number;
  readonly itemId?: string;
}

/** How many tiers of a track `points` has reached (tiers in ascending `count`). */
export const tiersReached = (points: number, tiers: readonly Pick<SeasonTier, 'count'>[]): number => tiers.filter((t) => points >= t.count).length;

/** The next tier to reach, or null when every tier is reached. */
export function nextTier<T extends Pick<SeasonTier, 'count'>>(points: number, tiers: readonly T[]): T | null {
  return tiers.find((t) => points < t.count) ?? null;
}

/**
 * The prestige ladder: ranks for tickets spent, net of refunds. Cosmetic only: a rank name on the
 * profile and nothing else. No rank is sold: only tickets spent in Afterclass count, bought ones included.
 */
export const PRESTIGE_RANKS: ReadonlyArray<{ readonly name: string; readonly spent: number }> = [
  { name: 'Regular', spent: 1_000 },
  { name: 'Patron', spent: 5_000 },
  { name: 'Benefactor', spent: 15_000 },
  { name: 'Headliner', spent: 40_000 },
  { name: 'Legend', spent: 100_000 },
];

export interface Prestige {
  /** 0 before the first rank, then 1, 2, ... */
  readonly level: number;
  readonly rank: string | null;
  readonly spent: number;
  readonly next: { readonly name: string; readonly spent: number } | null;
}

export function prestigeOf(spent: number): Prestige {
  const level = tiersReached(spent, PRESTIGE_RANKS.map((r) => ({ count: r.spent })));
  const next = PRESTIGE_RANKS[level] ?? null;
  return { level, rank: level > 0 ? (PRESTIGE_RANKS[level - 1]?.name ?? null) : null, spent: Math.max(0, spent), next };
}

export interface Money {
  readonly amountCents: number;
  readonly currency: string;
}

export interface StoreItem {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly rarity: string;
  readonly art: ItemArt;
}

export interface SeasonTierView {
  readonly count: number;
  readonly tickets: number;
  readonly item?: StoreItem;
  readonly reached: boolean;
  readonly claimed: boolean;
}

export interface SeasonView {
  readonly id: string;
  readonly name: string;
  readonly startsAt: string;
  readonly endsAt: string;
  /** Rewards reached can be claimed until here (the end plus a grace week). */
  readonly claimBy: string;
  /** Season points: the points every game counted for this player between the start and the end. */
  readonly points: number;
  readonly free: readonly SeasonTierView[];
  /** Present while the pass is on sale or when the player holds one. */
  readonly paid?: readonly SeasonTierView[];
  /**
   * The pass: its price when it is on sale (null when not), whether this player holds it (paid), and
   * whether a checkout of theirs for it is open and unpaid (`pending`: resume it, it is not theirs yet).
   */
  readonly pass: { readonly price: Money | null; readonly owned: boolean; readonly pending: boolean };
}

/** GET /api/v1/store. Prices are read from Stripe; counts and stock from Postgres. */
export interface StoreResponse {
  /** The current season, free track for everyone. Null when no season is running or claimable. */
  readonly season: SeasonView | null;
  /** Null when not on sale (no price configured) and not bought. */
  readonly starter: {
    readonly price: Money | null;
    readonly tickets: number;
    readonly item: StoreItem;
    /** What the item costs in the ticket shop right now. */
    readonly shopPrice: number;
    /** `tickets + shopPrice`: what the pack is worth in tickets. */
    readonly worth: number;
    /** Paid (or paid and later refunded): never offered again. */
    readonly bought: boolean;
    /** A checkout of theirs is open and unpaid: offer to resume it, not a second one. */
    readonly pending: boolean;
  } | null;
  readonly drops: ReadonlyArray<{
    readonly item: StoreItem;
    readonly price: Money;
    /** `max_supply - sold` in Postgres, with units held by an open checkout counted as sold. */
    readonly left: number;
    readonly of: number;
    readonly owned: boolean;
    /** A checkout of theirs for this drop is open and unpaid (its unit is held for them). */
    readonly pending: boolean;
  }>;
}

export type StoreProduct = 'starter' | 'season' | 'drop';

/** POST /api/v1/store/claim: what a claim granted just now. */
export interface SeasonClaimResponse {
  readonly tickets: number;
  readonly items: readonly string[];
}

/** One line of the staff count: purchases paid and kept, by real players of the campus. */
export interface StaffCatalogueCounts {
  readonly starterPacks: number;
  readonly seasonPasses: number;
  readonly drops: number;
  /** Refunded or disputed, so what they granted was taken back. */
  readonly revoked: number;
}
