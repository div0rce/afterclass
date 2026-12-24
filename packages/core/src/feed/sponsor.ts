// @quad/core — sponsored cards in the feed (docs/FEED.md §11, docs/SPONSORS.md §11).
//
// A sponsored card never takes part in the ranking, above the line or below it. It has fixed slots:
// slot 4 of the catch-up, and below the line the card after every seven of the mix, so one card in
// eight at most, never two together and never the first after the line. Which shop fills a slot is a
// draw in proportion to the shares each bought, from a generator fixed by the player, the campus day
// and the slot: nothing a player did, and nothing a sponsor paid, moves any other card. Pure.
import type { ItemArt } from '../art/index.js';
import { fnv1a } from '../platform/pulse.js';
import type { ShopLook } from '../platform/sponsors.js';
import { seeded } from '../platform/offers.js';

/** The catch-up's sponsor slot: the fourth card. A catch-up with fewer than three cards before it has none. */
export const SPONSOR_CATCH_UP_SLOT = 4;
/** Below the line a sponsored card takes at most one slot in this many. */
export const SPONSOR_EVERY = 8;
/** One sponsor is shown to one player at most this many times in a campus day, every slot counted. */
export const SPONSOR_DAILY_CAP = 2;
/** Rows of which sponsored card a player was served are deleted after this many days (docs/PRIVACY.md §5). */
export const SPONSOR_SHOW_KEEP_DAYS = 7;
/** A sponsored card counts as shown once half of it was on screen this long: the same bar as a mix card. */
export const SPONSOR_SHOWN_MS = 1000;

/** The catch-up's sponsor slot is spot 0. Below the line the spots are 1, 2, 3 and so on. */
export const CATCH_UP_SPOT = 0;

/**
 * Where the catch-up's sponsored card is drawn among `cards` other cards, counted from 0, or null when
 * the catch-up is too short to have a fourth slot. It is never first and never beside another one.
 */
export function catchUpPlace(cards: number): number | null {
  return cards >= SPONSOR_CATCH_UP_SLOT - 1 ? SPONSOR_CATCH_UP_SLOT - 1 : null;
}

/**
 * The sponsor spot that follows mix slot `slot` (counted from 0), or null. Seven cards of the mix,
 * then a spot: slots 6, 13, 20 and so on are followed by spots 1, 2, 3.
 */
export function spotAfter(slot: number): number | null {
  if (!Number.isInteger(slot) || slot < 0) return null;
  return (slot + 1) % (SPONSOR_EVERY - 1) === 0 ? (slot + 1) / (SPONSOR_EVERY - 1) : null;
}

/** The generator for one spot: fixed by the player, the campus day and the spot. */
export const spotSeed = (userId: string, day: string, spot: number): number => fnv1a(`feed-sponsor:${userId}:${day}:${spot}`);

/** A placement that could fill a spot: live, paid for, shown at the player's campus. */
export interface SponsorCandidate {
  readonly placementId: string;
  readonly sponsorId: string;
  /** The shares this placement bought. */
  readonly weight: number;
}

/**
 * The placement for one spot, or null when none may be shown. A sponsor already served to this
 * player SPONSOR_DAILY_CAP times today is left out. Among the rest the draw is in proportion to
 * weight. Candidates are put in id order first, so the answer never depends on the order they came in.
 */
export function pickSponsor(candidates: readonly SponsorCandidate[], servedToday: ReadonlyMap<string, number>, seed: number): SponsorCandidate | null {
  const pool = candidates
    .filter((c) => c.weight > 0 && (servedToday.get(c.sponsorId) ?? 0) < SPONSOR_DAILY_CAP)
    .sort((a, b) => (a.placementId < b.placementId ? -1 : a.placementId > b.placementId ? 1 : 0));
  const total = pool.reduce((sum, c) => sum + c.weight, 0);
  if (total <= 0) return null;
  let at = seeded(seed)() * total;
  for (const c of pool) {
    at -= c.weight;
    if (at < 0) return c;
  }
  return pool[pool.length - 1] ?? null;
}

/**
 * A sponsored card. It always says "Sponsored" and who presents it (SPONSOR-INV-1). `drop` makes it
 * playable: the shop's drop, live now, as a hint of what is waiting at its counter.
 */
export interface SponsoredCard {
  /** Names this showing: "seen" is reported against it. */
  readonly id: string;
  readonly kind: 'sponsor';
  readonly spot: number;
  readonly sponsor: string;
  /** The shop's own look: its food, its color, its logo. */
  readonly look: ShopLook;
  readonly text: string;
  /** A file of ours under /sponsors/, or null. */
  readonly image: string | null;
  /** The counted way out to the sponsor's page: never the sponsor's own address. */
  readonly href: string;
  /** The offer the reader can take a code for, while the placement is live. */
  readonly coupon: { readonly placementId: string; readonly offer: string } | null;
  readonly drop: { readonly name: string; readonly place: string; readonly item: { readonly name: string; readonly art: ItemArt } | null } | null;
}

/** A sponsored card below the line, after mix slot `slot`. */
export interface SponsorMixCard extends SponsoredCard {
  readonly slot: number;
}
