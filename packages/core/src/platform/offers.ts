// @quad/core — offers on the homepage "what next" card (ADR-0023): which of the eligible offers to show,
// by fixed rotation or by a bandit, and the randomized experiment between them (docs/EXPERIMENTS.md O-01).
// Pure: the API passes the day, the seed and the bandit's counts in. No I/O, clock or Math.random.
//
// An offer is only something that already exists and is allowed to sell right now: a live sponsor line,
// Afterclass+ or the store, each behind its money gate (ADR-0020). Offers never outrank territory or play
// Quad (ADR-0021's fixed scores), never carry a price, a count or a deadline, and NO_ACTION stays.
import { fnv1a } from './pulse.js';

/** Every offer the card can make, in rotation order. */
export const OFFER_ACTIONS = ['sponsor_offer', 'plus_offer', 'store_offer'] as const;
export type OfferAction = (typeof OFFER_ACTIONS)[number];
export const isOfferAction = (a: string): a is OfferAction => (OFFER_ACTIONS as readonly string[]).includes(a);

/** The experiment's id: part of the assignment hash, stored on each exposure. */
export const OFFERS_EXPERIMENT = 'offers-1';
/** Share of enrolled players, in percent, who get fixed rotation (the control). */
export const OFFERS_ROTATION_PERCENT = 50;
export type OfferArm = 'bandit' | 'rotation';

/**
 * How offers are chosen for one player. `arm` null: not enrolled in O-01 (not known to be 18 or older),
 * so fixed rotation, never the bandit, and their outcomes never teach it.
 */
export type OfferPolicy =
  | { readonly arm: 'bandit'; readonly seed: number; readonly stats: readonly OfferArmStat[] }
  | { readonly arm: 'rotation' | null; readonly turn: number };

/** The policy name stored on a decision that showed an offer, after the card's baseline policy. */
export const offerPolicyName = (arm: OfferArm | null): string => (arm === null ? 'rotation' : `o01-${arm}`);

/** What the bandit knows about one offer: its closed bandit decisions and how many were followed. */
export interface OfferArmStat {
  readonly action: OfferAction;
  readonly closed: number;
  readonly acted: number;
}

/** Explore at random this share of the time; otherwise show the offer followed most often. */
export const BANDIT_EXPLORATION = 0.1;

/** A player's arm: a hash of the experiment id and their user id, so it never changes and nobody chooses it. */
export function offerArm(userId: string): OfferArm {
  return fnv1a(`${OFFERS_EXPERIMENT}:${userId}`) % 100 < OFFERS_ROTATION_PERCENT ? 'rotation' : 'bandit';
}

/**
 * Who is enrolled. Only a player who attested at checkout that they are 18 or older (`adultAttestedAt`)
 * is; a player under 18 or of unknown age gets fixed rotation and is never profiled by the bandit
 * (ADR-0023 §2.4: profiling minors under New Jersey law is an open attorney question, so we default to safe).
 */
export function enrolledArm(userId: string, adultAttested: boolean): OfferArm | null {
  return adultAttested ? offerArm(userId) : null;
}

/** Fixed rotation: the eligible offers in OFFER_ACTIONS order, one per turn. */
export function rotate(eligible: readonly OfferAction[], turn: number): OfferAction | null {
  const pool = OFFER_ACTIONS.filter((a) => eligible.includes(a));
  if (pool.length === 0) return null;
  return pool[((turn % pool.length) + pool.length) % pool.length] as OfferAction;
}

/** The rotation's turn for a player on a campus day: the day number, offset per player so not everyone sees the same offer. */
export function rotationTurn(day: string, userId: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) + (fnv1a(`rotation:${userId}`) % OFFER_ACTIONS.length);
}

/** mulberry32: a small seeded generator, so the same seed always explores the same way. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The bandit: epsilon-greedy over the offers eligible now, ported from AdaptiveMobs'
 * `ContextualBandit.choose` (div0rce/adaptive-mobs, src/main/java/dev/adaptivemobs/learning/
 * ContextualBandit.java). Kept: callers pass only legal actions; actions are sorted so ties and the
 * random pick never depend on input order; with probability `exploration` a uniformly random action,
 * otherwise the highest mean reward, an unseen action counting as 0; the mean is the running average
 * (reward 1 followed, 0 not), which over all samples is acted / closed. Dropped: the per-individual
 * scope (no per-player model: only one shared mean per campus), the bounded LRU table (the counts are
 * read from stored decisions, which expire after 90 days) and the utility prior (all offers start equal).
 * Generic over the action, so RPS's synthetic players (docs/RPS.md §8) learn with the same rule.
 */
export function banditPick<A extends string = OfferAction>(
  eligible: readonly A[],
  stats: ReadonlyArray<{ readonly action: A; readonly closed: number; readonly acted: number }>,
  seed: number,
  exploration = BANDIT_EXPLORATION,
): A | null {
  const actions = [...new Set(eligible)].sort();
  if (actions.length === 0) return null;
  const random = seeded(seed);
  if (exploration > 0 && random() < exploration) return actions[Math.floor(random() * actions.length)] as A;
  const mean = (a: A): number => {
    const s = stats.find((x) => x.action === a);
    return s && s.closed > 0 ? s.acted / s.closed : 0;
  };
  let best = actions[0] as A;
  for (const a of actions) if (mean(a) > mean(best)) best = a;
  return best;
}

/** The offer a policy picks from the eligible ones. With no policy, the first in rotation order. */
export function chooseOffer(eligible: readonly OfferAction[], policy: OfferPolicy | undefined): OfferAction | null {
  if (policy?.arm === 'bandit') return banditPick(eligible, policy.stats, policy.seed);
  return rotate(eligible, policy?.turn ?? 0);
}

/** One arm of O-01 on the staff Growth report. Real players only. */
export interface OfferArmRead {
  readonly arm: OfferArm;
  /** Enrolled players shown at least one offer in this arm. */
  readonly players: number;
  /** Offer decisions closed (followed within 24 hours, or closed by the sweep), and how many were followed. */
  readonly closed: number;
  readonly acted: number;
  /** Players whose day 7 after their first exposure has ended, and how many played that day. */
  readonly d7Players: number;
  readonly d7Returned: number;
}
