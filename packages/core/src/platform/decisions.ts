// @quad/core — the decision contract (ADR-0021). One loop, five steps:
//
//   observe(request)                    apps/api: read the facts into a DecisionContext (the only I/O before the choice)
//   generateCandidates(context)         here: every action this surface could recommend, each eligible or not, NO_ACTION always
//   evaluate(context, candidates)       here: the policy picks one action; NO_ACTION when nothing else is eligible
//   present(decision)                   apps/api: store the decision and deliver it with its id
//   attributeOutcome(decision.id, ...)  apps/api: an act within 24 hours, or an explicit no-outcome from the sweep
//
// Pure: no I/O, no clock, no randomness. The same context always gives the same candidates and choice.

/** The action that recommends nothing. It is always a candidate and always eligible; it renders as nothing. */
export const NO_ACTION = 'none' as const;

/** Every action the homepage "what next" card can recommend, in the order that breaks a tie. */
export const NEXT_ACTIONS = ['territory', 'play_quad', 'sponsor_offer', NO_ACTION] as const;
export type NextAction = (typeof NEXT_ACTIONS)[number];

/** The deterministic baseline every later policy is compared with. Stored on each decision. */
export const BASELINE_POLICY = 'baseline-1';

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
  readonly sponsor: SponsorOffer | null;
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

const noAction: Candidate = { action: NO_ACTION, eligible: true, score: 0, why: 'always available' };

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
      action: 'sponsor_offer', score: 1,
      eligible: ctx.sponsor !== null,
      why: ctx.sponsor ? `live placement ${ctx.sponsor.id}` : 'no live sponsor line, or the sponsors gate is closed',
    },
    noAction,
  ];
}

const rank = (a: NextAction): number => NEXT_ACTIONS.indexOf(a);

/**
 * The baseline policy: the eligible candidate with the highest score, ties to the earlier action in
 * NEXT_ACTIONS. NO_ACTION is added if a policy left it out and can never be ineligible, so when every
 * other candidate is ineligible the choice is NO_ACTION.
 */
export function evaluate(_ctx: DecisionContext, candidates: readonly Candidate[]): NextAction {
  const pool = candidates.filter((c) => c.eligible && c.action !== NO_ACTION);
  pool.push(noAction);
  pool.sort((a, b) => b.score - a.score || rank(a.action) - rank(b.action));
  return (pool[0] as Candidate).action;
}

/** The candidates and choice for a context, with NO_ACTION always among the candidates. */
export function decide(ctx: DecisionContext): Omit<Decision, 'id'> {
  const generated = generateCandidates(ctx);
  const candidates = generated.some((c) => c.action === NO_ACTION) ? generated : [...generated, noAction];
  return { policy: BASELINE_POLICY, action: evaluate(ctx, candidates), candidates };
}

/** The card a decision shows. NO_ACTION is `null`: nothing is rendered, no card and no placeholder. */
export type NextCard =
  | { readonly kind: 'play_quad' }
  | { readonly kind: 'territory'; readonly cells: number }
  | ({ readonly kind: 'sponsor_offer' } & SponsorOffer);

/** POST /api/v1/next: every delivery carries its decision id, NO_ACTION included. */
export interface NextResponse {
  readonly decisionId: string;
  readonly card: NextCard | null;
}

/** The card for a chosen action, from the context it was chosen in. */
export function cardFor(action: NextAction, ctx: DecisionContext): NextCard | null {
  if (action === 'play_quad') return { kind: 'play_quad' };
  if (action === 'territory') return { kind: 'territory', cells: ctx.territoryChanged };
  if (action === 'sponsor_offer' && ctx.sponsor) return { kind: 'sponsor_offer', ...ctx.sponsor };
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
}
