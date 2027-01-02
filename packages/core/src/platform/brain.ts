// @quad/core — the brain (ADR-0045): which move on the homepage card is worth the most, in cents.
//
// The shape is Cherry's decision engine (div0rce/cherry, lib/engine): list the moves, drop every one
// that breaks a hard rule, draw many possible worlds from what the campus's counts allow, run each
// move forward 30 days in each world, and take the best after a charge for not being sure. The same
// inputs always give the same answer, and the answer carries the sums it was chosen by.
//
// Pure: no I/O, clock or Math.random. The API reads the counts and passes them in.
import { NEXT_ACTIONS, NO_ACTION, type Candidate, type NextAction } from './decisions.js';
import { bannedBy, NEXT_HOOKS } from './hooks.js';
import { isOfferAction, seeded } from './offers.js';
import { fnv1a } from './pulse.js';
import { drawBeta } from '../feed/mix.js';

/**
 * Stored with every thought. Any change to what the brain would choose or how it scores takes a new
 * name, so two readings under one name always come from the same rules (held by a frozen-answers test).
 */
export const BRAIN_POLICY = 'brain-2';
/** The policy stored when a live brain picked at random, so the moves it does not favour keep being measured. */
export const BRAIN_EXPLORE_POLICY = `${BRAIN_POLICY}+explore`;

/** What the brain is asked to care about, in cents. These are choices, not measurements. */
export interface BrainDials {
  /** A cent today, and a cent on a later day. */
  readonly now: number;
  readonly later: number;
  /** What a day a player comes back is worth beyond the money spent on it. */
  readonly visit: number;
  /** What one follow of a sponsor's line is worth: shops pay by the month, so no payment follows a tap. */
  readonly shop: number;
}
export const BRAIN_DIALS: BrainDials = { now: 1, later: 1, visit: 5, shop: 10 };

/** Days simulated, the first being today. */
export const BRAIN_DAYS = 30;
/** Possible worlds drawn. */
export const BRAIN_WORLDS = 400;
/** Standard deviations of a move's worth taken off its mean: a sure 5 cents beats an unsure 5. */
export const BRAIN_RISK = 0.1;
/** How much of a nudge to tomorrow's visit is still felt the day after. */
export const BRAIN_CARRY = 0.8;
/** While live, this share of player-days takes a legal move at random. */
export const BRAIN_EXPLORATION = 0.1;
/** Offers shown and not followed on this many earlier days inside `BRAIN_REST_DAYS` rest every offer. */
export const BRAIN_REST_AFTER = 3;
export const BRAIN_REST_DAYS = 7;
/** What the counts are read over, and how long they are held before they are read again. */
export const BRAIN_LEARN_DAYS = 28;
export const BRAIN_LEARN_MS = 60 * 60_000;

/** The starting guesses, and how many player-days each counts as until the campus has its own. */
export const BRAIN_GUESS = {
  days: 40,
  buyDays: 200,
  /** Chance of coming back tomorrow after each move. Close together: only counts should pull them apart. */
  back: { territory: 0.44, play_quad: 0.42, play_game: 0.41, sponsor_offer: 0.397, plus_offer: 0.397, store_offer: 0.397, none: 0.4 } satisfies Record<NextAction, number>,
  follow: 0.03,
  buy: 0.005,
  cents: { territory: 0, play_quad: 0, play_game: 0, sponsor_offer: 0, plus_offer: 499, store_offer: 299, none: 0 } satisfies Record<NextAction, number>,
  /** Payments the guessed price counts as. */
  payments: 3,
  /** What a visit day brings in, and how many visit days that guess counts as. */
  visitCents: 2,
  visitDays: 500,
  /** How often a player is here on a day, and how many days that guess counts as against their own. */
  here: 0.4,
  hereDays: 14,
} as const;

/** `play`: the player has something of their own to go to on Quad. `quiet`: they do not, though another game may be open to them. */
export type BrainSituation = 'play' | 'quiet';

/** What a campus's closed player-days say about one move in one situation. A player-day counts once. */
export interface BrainCount {
  /** A BrainSituation and a NextAction, as storage groups them; any other value is never looked up. */
  readonly situation: string;
  readonly action: string;
  readonly days: number;
  /** Player-days on which the card was followed. */
  readonly followed: number;
  /** Player-days whose player was back the next day. */
  readonly back: number;
  /**
   * Player-days this offer was paid on (the payer was last shown it in the day before, and the payment was
   * not taken back), and every cent of it. Two things bought after one card are one paid day worth both.
   */
  readonly payments: number;
  readonly cents: number;
}

export interface BrainLearned {
  readonly counts: readonly BrainCount[];
  /** Adult player-days on the campus and the cents those players paid in the same weeks. */
  readonly visitDays: number;
  readonly visitCents: number;
}
export const NOTHING_LEARNED: BrainLearned = { counts: [], visitDays: 0, visitCents: 0 };

/** The little the brain knows about the player in front of it. Nothing here says who they are. */
export interface BrainPlayer {
  /** Days here among the `possible` days before today that they could have been. */
  readonly here: number;
  readonly possible: number;
  /** Earlier days inside BRAIN_REST_DAYS on which an offer was shown and none was followed. */
  readonly ignored: number;
  /** They paid for something inside BRAIN_REST_DAYS. */
  readonly paidLately: boolean;
}

export interface BrainInput {
  readonly candidates: readonly Candidate[];
  readonly learned: BrainLearned;
  readonly player: BrainPlayer;
  /** Fixed for a player and a day, so a reload gets the same answer. */
  readonly seed: number;
  /** True only while the brain chooses for real: a share of days then takes a legal move at random. */
  readonly explore: boolean;
  readonly dials?: BrainDials;
}

export interface BrainMove {
  readonly action: NextAction;
  /** Null: the move is allowed. Otherwise the rule that dropped it. */
  readonly dropped: string | null;
  /** Expected cents today, expected cents on later days, the spread, and the score the choice is made on. */
  readonly today: number;
  readonly later: number;
  readonly spread: number;
  readonly score: number;
  /** What it says will happen if this move is shown: back tomorrow, and paid for (offers only). The judge holds it to both. */
  readonly back?: number;
  readonly paid?: number;
}

export interface BrainThought {
  readonly policy: string;
  readonly action: NextAction;
  readonly situation: BrainSituation;
  readonly explored: boolean;
  /** How many moves were allowed: with one, there was nothing to choose. */
  readonly choices: number;
  readonly moves: readonly BrainMove[];
}

/** The seed for one player's day. */
export const brainSeed = (userId: string, day: string): number => fnv1a(`brain:${userId}:${day}`);

export type BrainArm = 'brain' | 'rules';
/**
 * Half of the players it may choose for, by a fixed hash: nobody picks a half and it never changes. The
 * hash is mixed before it is halved. FNV-1a's lowest bit is only the parity of the letters, so two tests
 * that both split on `% 2` split the same players the same way whatever their prefixes (the feed's M-01).
 */
export const brainArm = (userId: string): BrainArm => (seeded(fnv1a(`brain-1:${userId}`))() < 0.5 ? 'brain' : 'rules');

// Exported with the rest of the arithmetic so its policy version hashes it (docs/SENTINEL.md §2).
export const isPlay = (a: NextAction): boolean => a === 'territory' || a === 'play_quad';

/** The hard rules, before any score. A dropped move can never be chosen, whatever it is worth. */
export function brainRule(c: Candidate, situation: BrainSituation, player: BrainPlayer, hooks: typeof NEXT_HOOKS = NEXT_HOOKS): string | null {
  if (c.action === NO_ACTION) return null;
  const banned = bannedBy(hooks[c.action]);
  if (banned) return `never built: ${banned}`;
  if (!c.eligible) return c.why;
  if (!isOfferAction(c.action)) return null;
  if (situation === 'play') return 'offers stay below play';
  if (player.paidLately) return 'paid in the last week';
  if (player.ignored >= BRAIN_REST_AFTER) return 'passed over offers on three days this week';
  return null;
}

export const logit = (p: number): number => Math.log(p / (1 - p));
export const squash = (x: number): number => 1 / (1 + Math.exp(-x));
export const roundCents = (cents: number): number => Math.round(cents * 1000) / 1000;

export interface MoveOdds {
  readonly back: readonly [number, number];
  readonly follow: readonly [number, number];
  readonly buy: readonly [number, number];
  /** Cents a payment brings. */
  readonly price: number;
}

/** The spread each rate could have: the guess as so many player-days, plus what the campus did. */
export function oddsOf(action: NextAction, situation: BrainSituation, learned: BrainLearned): MoveOdds {
  const seen = learned.counts.find((c) => c.action === action && c.situation === situation);
  const days = Math.max(0, seen?.days ?? 0);
  const of = (n: number | undefined): number => Math.min(Math.max(0, n ?? 0), days);
  const beta = (guess: number, weight: number, hits: number): [number, number] => [guess * weight + hits, (1 - guess) * weight + days - hits];
  const guessed = BRAIN_GUESS.cents[action];
  return {
    back: beta(BRAIN_GUESS.back[action], BRAIN_GUESS.days, of(seen?.back)),
    follow: beta(BRAIN_GUESS.follow, BRAIN_GUESS.days, of(seen?.followed)),
    buy: beta(BRAIN_GUESS.buy, BRAIN_GUESS.buyDays, of(seen?.payments)),
    price: (guessed * BRAIN_GUESS.payments + Math.max(0, seen?.cents ?? 0)) / (BRAIN_GUESS.payments + Math.max(0, seen?.payments ?? 0)),
  };
}

/**
 * One world run forward: the visit days still to come after today. Tomorrow's chance of a visit is
 * the drawn one; after that the nudge fades and the player goes back to their usual.
 */
export function visitsAhead(tomorrow: number, usual: number, days: number = BRAIN_DAYS): number {
  let chance = tomorrow;
  let visits = 0;
  for (let day = 1; day < days; day++) {
    visits += chance;
    chance = usual + (chance - usual) * BRAIN_CARRY;
  }
  return visits;
}

/** Every move scored and the one the brain takes. NO_ACTION is always allowed, so there is always one. */
export function think(input: BrainInput): BrainThought {
  const dials = input.dials ?? BRAIN_DIALS;
  // A fixed order, whatever order the candidates came in; ties go to the earlier action, as in the baseline.
  const candidates = NEXT_ACTIONS.map((action): Candidate =>
    input.candidates.find((c) => c.action === action) ?? { action, eligible: action === NO_ACTION, score: 0, why: 'not on this screen' });
  const situation: BrainSituation = candidates.some((c) => isPlay(c.action) && c.eligible) ? 'play' : 'quiet';
  const possible = Math.max(0, input.player.possible);
  const usual = (BRAIN_GUESS.here * BRAIN_GUESS.hereDays + Math.min(Math.max(0, input.player.here), possible)) / (BRAIN_GUESS.hereDays + possible);
  const tilt = logit(usual) - logit(BRAIN_GUESS.here);
  const visitDay = dials.visit + (dials.later * (BRAIN_GUESS.visitCents * BRAIN_GUESS.visitDays + Math.max(0, input.learned.visitCents))) / (BRAIN_GUESS.visitDays + Math.max(0, input.learned.visitDays));

  const moves = candidates.map((c): BrainMove => {
    const dropped = brainRule(c, situation, input.player);
    if (dropped !== null) return { action: c.action, dropped, today: 0, later: 0, spread: 0, score: 0 };
    const odds = oddsOf(c.action, situation, input.learned);
    let today = 0;
    let later = 0;
    let squares = 0;
    let returns = 0;
    let buys = 0;
    for (let world = 0; world < BRAIN_WORLDS; world++) {
      // Every move meets the same worlds: the draws restart from the same place for each of them, so
      // two moves differ by what is known about them and not by luck.
      const draw = (what: string, [a, b]: readonly [number, number]): number => drawBeta(a, b, seeded(fnv1a(`${input.seed}:${world}:${what}`)));
      let money = 0;
      if (isOfferAction(c.action)) {
        const buy = c.action === 'sponsor_offer' ? 0 : draw('buy', odds.buy);
        money = c.action === 'sponsor_offer' ? draw('follow', odds.follow) * dials.shop : buy * odds.price * dials.now;
        buys += buy;
      }
      const back = Math.min(1 - 1e-9, Math.max(1e-9, draw('back', odds.back)));
      const tomorrow = squash(logit(back) + tilt);
      const ahead = visitsAhead(tomorrow, usual) * visitDay;
      returns += tomorrow;
      today += money;
      later += ahead;
      squares += (money + ahead) ** 2;
    }
    today /= BRAIN_WORLDS;
    later /= BRAIN_WORLDS;
    const spread = Math.sqrt(Math.max(0, squares / BRAIN_WORLDS - (today + later) ** 2));
    return { action: c.action, dropped: null, today: roundCents(today), later: roundCents(later), spread: roundCents(spread), score: roundCents(today + later - BRAIN_RISK * spread),
      back: roundCents(returns / BRAIN_WORLDS), ...(c.action === 'plus_offer' || c.action === 'store_offer' ? { paid: roundCents(buys / BRAIN_WORLDS) } : {}) };
  });

  const allowed = moves.filter((m) => m.dropped === null);
  let best = allowed[0] as BrainMove;
  for (const m of allowed) if (m.score > best.score) best = m;
  const random = seeded(fnv1a(`${input.seed}:explore`));
  const explored = input.explore && allowed.length > 1 && random() < BRAIN_EXPLORATION;
  if (explored) best = allowed[Math.floor(random() * allowed.length)] as BrainMove;
  return { policy: explored ? BRAIN_EXPLORE_POLICY : BRAIN_POLICY, action: best.action, situation, explored, choices: allowed.length, moves };
}

/** What is stored beside the decision it was thought about: enough to say why, later, in cents. */
export interface StoredThought extends BrainThought {
  readonly arm: BrainArm;
  /** The brain was choosing for real that day, for the `brain` arm. */
  readonly live: boolean;
}

/** One half of the players the brain thinks about. */
export interface BrainArmRead {
  readonly arm: BrainArm;
  readonly players: number;
  /** Days here on any page, from their first thought on and never before `visitsSince`. */
  readonly visitDays: number;
  /** Cents these players paid, less what was taken back, from their first thought in the window on. */
  readonly cents: number;
}

/** GET /api/v1/staff/brain. Totals only; no player is named. */
export interface StaffBrainResponse {
  readonly since: string;
  /** Where `arms.visitDays` starts: visits are kept 30 days, so a longer window counts its last 28 only. */
  readonly visitsSince: string;
  readonly days: number;
  readonly campus: string | null;
  readonly policy: string;
  /** `watching`: it thinks and the rules choose. `live`: it chooses for its half. `won`, `lost`: C-01 is over, and it chooses for everyone it may think about, or for nobody. */
  readonly mode: 'watching' | 'live' | 'won' | 'lost';
  readonly liveFrom: string | null;
  /** Decisions it thought about that had more than one allowed move, and how often it agreed with what was shown. */
  readonly thoughts: number;
  readonly agreed: number;
  /** Where it would have done something else, most often first. */
  readonly differs: ReadonlyArray<{ readonly shown: string; readonly brain: string; readonly decisions: number }>;
  readonly learned: BrainLearned;
  readonly arms: readonly BrainArmRead[];
}
