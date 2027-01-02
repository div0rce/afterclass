// @quad/core — the decision contract (ADR-0021). One loop, five steps:
//
//   observe(request)                    apps/api: read the facts into a DecisionContext (the only I/O before the choice)
//   generateCandidates(context)         here: every action this surface could recommend, each eligible or not, NO_ACTION always
//   evaluate(context, candidates)       here: the policy picks one action; NO_ACTION when nothing else is eligible
//   present(decision)                   apps/api: store the decision and deliver it with its id
//   attributeOutcome(decision.id, ...)  apps/api: an act within 24 hours, or an explicit no-outcome from the sweep
//
// Pure: no I/O, no clock, no randomness. The same context always gives the same candidates and choice
// (an offer chosen by the bandit is chosen from the seed observe() passes in, ADR-0023).
import { PULSE_SHOWN, type PulseRegion } from './pulse.js';
import { wordsOf, type GameTurn, type TurnWords } from '../turns/index.js';
import { chooseOffer, isOfferAction, offerPolicyName, type OfferAction, type OfferPolicy } from './offers.js';

/** The action that recommends nothing. It is always a candidate and always eligible; it renders as nothing. */
export const NO_ACTION = 'none' as const;

/** Every action the homepage "what next" card can recommend, in the order that breaks a tie. */
export const NEXT_ACTIONS = ['territory', 'play_quad', 'play_game', 'sponsor_offer', 'plus_offer', 'store_offer', NO_ACTION] as const;
export type NextAction = (typeof NEXT_ACTIONS)[number];

/** The deterministic baseline every later policy is compared with. Stored on each decision. */
export const BASELINE_POLICY = 'baseline-1';
/**
 * What a decision that sent the player to a game other than Quad is stored under. It stands below every
 * offer, so it only fills what was NO_ACTION before: nothing O-01 or P-01 measures has changed
 * (docs/EXPERIMENTS.md), and the rows from before and after it can be told apart.
 */
export const GAMES_POLICY = `${BASELINE_POLICY}+games-1`;

/** An outcome counts only inside this window from delivery; after it the sweep writes `none`. */
export const ATTRIBUTION_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Decisions are deleted this many days after delivery (docs/PRIVACY.md §5). */
export const DECISION_KEEP_DAYS = 90;

/** A terminal outcome: the player acted on the recommendation, or the window closed without that. */
export type DecisionOutcome = 'acted' | 'none';

/** A live sponsor line the card may offer. Present only when the sponsors money gate is open. */
export interface SponsorOffer {
  readonly id: string;
  readonly sponsor: string;
  readonly text: string;
  /** Through the slot counter (`/api/v1/slots/go/:id`), never a link a client sent. */
  readonly href: string;
}

/** What observe() read for one signed-in player. Facts only; the policy decides from these alone. */
export interface DecisionContext {
  /** Quad is playable now (live, ended or early access) and offered at the player's campus. */
  readonly quadPlayable: boolean;
  /** The player placed a pixel on Quad this campus day (the campus clock, not UTC). */
  readonly playedToday: boolean;
  /** Cells the player painted that someone else painted over since the player last looked. */
  readonly territoryChanged: number;
  /**
   * Those cells as Quad Pulse regions, ranked (ADR-0022). Present only for a player in Pulse's arm of
   * the holdout (`EXPERIMENTS.md` P-01); the policy never reads it, only the territory card shows it.
   */
  readonly pulse?: readonly PulseRegion[];
  readonly sponsor: SponsorOffer | null;
  /** Afterclass+ can be offered: its money gate is open, its price reads from Stripe (as /plus needs to show itself open), and the player is not a member or mid-billing. */
  readonly plus?: boolean;
  /** The store can be offered: its money gate is open and /store has something this player can buy or resume right now. */
  readonly store?: boolean;
  /** The player's first next step in a game that is open to them (docs/FEED.md §7.15). Absent: none, or the page cannot show one. */
  readonly game?: GameTurn | null;
  /** How to pick among eligible offers (ADR-0023): rotation, or O-01's bandit. Absent: the first in rotation order. */
  readonly offers?: OfferPolicy;
}

export interface Candidate {
  readonly action: NextAction;
  readonly eligible: boolean;
  /** Higher wins among the eligible. Fixed per action in the baseline. */
  readonly score: number;
  /** Why it is or is not eligible, in plain words. Stored with the decision. */
  readonly why: string;
}

/** What the policy chose, with every candidate it weighed. `id` is given when it is stored. */
export interface Decision {
  readonly id: string;
  readonly policy: string;
  readonly action: NextAction;
  readonly candidates: readonly Candidate[];
}

/** Exported only so its policy version hashes it (docs/SENTINEL.md §2). */
export const NO_ACTION_CANDIDATE: Candidate = { action: NO_ACTION, eligible: true, score: 0, why: 'always available' };

/** Every action the card could show, each eligible or not, NO_ACTION last and always eligible. */
export function generateCandidates(ctx: DecisionContext): Candidate[] {
  return [
    {
      action: 'territory', score: 3,
      eligible: ctx.quadPlayable && ctx.territoryChanged > 0,
      why: !ctx.quadPlayable ? 'Quad is not playable' : ctx.territoryChanged > 0 ? `${ctx.territoryChanged} of your cells changed` : 'none of your cells changed',
    },
    {
      action: 'play_quad', score: 2,
      eligible: ctx.quadPlayable && !ctx.playedToday,
      why: !ctx.quadPlayable ? 'Quad is not playable' : ctx.playedToday ? 'already played today' : 'not played today',
    },
    {
      action: 'play_game', score: 0.5,
      eligible: ctx.game != null,
      why: ctx.game ? `${ctx.game.game}: ${ctx.game.turn.kind}` : 'no game has a next step for them, or the page cannot show one',
    },
    {
      action: 'sponsor_offer', score: 1,
      eligible: ctx.sponsor !== null,
      why: ctx.sponsor ? `live placement ${ctx.sponsor.id}` : 'no live sponsor line, or the sponsors gate is closed',
    },
    {
      action: 'plus_offer', score: 1,
      eligible: ctx.plus === true,
      why: ctx.plus ? 'Afterclass+ is open and the player is not a member' : 'the plus gate is closed, checkout is not configured, or the player is a member or said they are under 18',
    },
    {
      action: 'store_offer', score: 1,
      eligible: ctx.store === true,
      why: ctx.store ? 'the store is open' : 'the store gate is closed, nothing has a price, or the player said they are under 18',
    },
    NO_ACTION_CANDIDATE,
  ];
}

export const nextActionRank = (a: NextAction): number => NEXT_ACTIONS.indexOf(a);

/**
 * The baseline policy: the eligible candidate with the highest score, ties to the earlier action in
 * NEXT_ACTIONS. NO_ACTION is added if a policy left it out and can never be ineligible, so when every
 * other candidate is ineligible the choice is NO_ACTION.
 */
export function evaluate(ctx: DecisionContext, candidates: readonly Candidate[]): NextAction {
  const eligible = candidates.filter((c) => c.eligible && c.action !== NO_ACTION);
  // At most one offer stands, picked by the offer policy (rotation or O-01's bandit, ADR-0023); it then
  // competes on its fixed score like any other candidate, so an offer never outranks territory or play.
  const offer = chooseOffer(eligible.map((c) => c.action).filter(isOfferAction), ctx.offers);
  const pool = eligible.filter((c) => !isOfferAction(c.action) || c.action === offer);
  pool.push(NO_ACTION_CANDIDATE);
  pool.sort((a, b) => b.score - a.score || nextActionRank(a.action) - nextActionRank(b.action));
  return (pool[0] as Candidate).action;
}

/** The candidates and choice for a context, with NO_ACTION always among the candidates. */
export function decide(ctx: DecisionContext): Omit<Decision, 'id'> {
  const generated = generateCandidates(ctx);
  const candidates = generated.some((c) => c.action === NO_ACTION) ? generated : [...generated, NO_ACTION_CANDIDATE];
  const action = evaluate(ctx, candidates);
  // A decision that shows an offer also names the offer policy that picked it; O-01 reads arms by it.
  const policy = isOfferAction(action) ? `${BASELINE_POLICY}+${offerPolicyName(ctx.offers?.arm ?? null)}` : action === 'play_game' ? GAMES_POLICY : BASELINE_POLICY;
  return { policy, action, candidates };
}

/** The card a decision shows. NO_ACTION is `null`: nothing is rendered, no card and no placeholder. */
export type NextCard =
  | { readonly kind: 'play_quad' }
  | { readonly kind: 'territory'; readonly cells: number; readonly pulse?: PulseCard }
  | ({ readonly kind: 'play_game'; readonly game: string; readonly name: string } & TurnWords)
  | ({ readonly kind: 'sponsor_offer' } & SponsorOffer)
  /** Links to the Afterclass+ page or the store, which show the price and ask for 18+ themselves. */
  | { readonly kind: Exclude<OfferAction, 'sponsor_offer'> };

/** One Pulse region on the card: where to jump to and the plain why. Counts only; no painter is named. */
export interface PulseSpot {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Of your cells painted over here. */
  readonly cells: number;
  /** How many different players painted them. */
  readonly painters: number;
  /** The latest of those changes, ms since the epoch. */
  readonly latestAt: number;
}

/** Quad Pulse on the territory card (ADR-0022): the first PULSE_SHOWN regions, and the cells in the rest. */
export interface PulseCard {
  readonly regions: readonly PulseSpot[];
  /** Changed cells in regions not listed. */
  readonly more: number;
}

/** The card's Pulse from ranked regions. The canvas is the current one; its id stays on the server. */
export function pulseCard(regions: readonly PulseRegion[]): PulseCard {
  const shown = regions.slice(0, PULSE_SHOWN);
  return {
    regions: shown.map(({ x, y, w, h, cells, painters, latestAt }) => ({ x, y, w, h, cells, painters, latestAt })),
    more: regions.slice(PULSE_SHOWN).reduce((n, r) => n + r.cells, 0),
  };
}

/** POST /api/v1/next: every delivery carries its decision id, NO_ACTION included. */
export interface NextResponse {
  readonly decisionId: string;
  readonly card: NextCard | null;
}

/** The card for a chosen action, from the context it was chosen in. `zone`: the campus's clock, for a date it names. */
export function cardFor(action: NextAction, ctx: DecisionContext, zone = 'UTC'): NextCard | null {
  if (action === 'play_game' && ctx.game) return { kind: 'play_game', game: ctx.game.game, name: ctx.game.name, ...wordsOf(ctx.game, zone) };
  if (action === 'play_quad') return { kind: 'play_quad' };
  if (action === 'territory') return { kind: 'territory', cells: ctx.territoryChanged, ...(ctx.pulse ? { pulse: pulseCard(ctx.pulse) } : {}) };
  if (action === 'sponsor_offer' && ctx.sponsor) return { kind: 'sponsor_offer', ...ctx.sponsor };
  if (action === 'plus_offer' || action === 'store_offer') return { kind: action };
  return null;
}

/** One row of the staff Growth report's "What next card" panel: real players only. */
export interface NextCardStat {
  readonly action: NextAction;
  readonly delivered: number;
  readonly acted: number;
  /** Closed with no act: the window passed (written by the sweep). */
  readonly none: number;
  /** Still inside its 24-hour window. */
  readonly open: number;
  /** The policy versions that produced these decisions (docs/SENTINEL.md §2), each a stored, immutable record. */
  readonly policies: readonly string[];
}
