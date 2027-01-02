// @quad/core — the list of hooks (ADR-0044, docs/HOOKS.md): everything built to bring a player back or get
// somebody to pay, what each one is, and the patterns that are never built (ADR-0015). A machine that picks
// what a player sees can pick only from this list, and `bannedBy` is asked again at the moment it picks. Pure.
import type { MixKind } from '../feed/mix.js';
import type { NextAction } from './decisions.js';
import type { JudgedId } from './judge.js';
import type { WinbackKind } from './winback.js';

/** What a hook is, in the terms the bans are written in. The bad answers exist so that they can be refused. */
export interface Hook {
  readonly does: string;
  /** It asks a player for money. */
  readonly sells: boolean;
  /** What a random reward costs to open. */
  readonly chance: 'none' | 'tickets' | 'money';
  /** Any count, deadline, stock or price it shows. */
  readonly numbers: 'none' | 'stored' | 'made_up';
  /** Somebody paid for it to be there. */
  readonly ad: 'no' | 'labelled' | 'passed_off';
  /** Who gets it is worked out from what that player did. */
  readonly personal: boolean;
  /**
   * A player who said they are under 18, or whose age nobody knows. `unaimed`: it comes round to them in a
   * fixed turn, never for what they did. `out`: the same, and never at all to one who said they are under 18.
   */
  readonly under18: 'same' | 'unaimed' | 'out';
  /** The most that following it can bring. */
  readonly prize: 'none' | 'cosmetic' | 'power' | 'cash';
  /** How a player makes it stop. */
  readonly stop: 'pass' | 'setting' | 'cancel' | 'nothing';
  /** The test that holds the hook to the above. */
  readonly proof: string;
}

/** What is never built. Each is ADR-0015's or NON_GOALS.md's own rule, asked of a hook. */
export const BANNED = [
  { id: 'paid-chance', says: 'A random reward paid for with money', from: 'ADR-0015 rule 7', is: (h: Hook) => h.chance === 'money' },
  { id: 'made-up-number', says: 'A count, deadline, stock or price that is not read from stored data', from: 'ADR-0015 rule 1', is: (h: Hook) => h.numbers === 'made_up' },
  { id: 'hidden-ad', says: 'A paid placement that does not say so', from: 'ADR-0015 rule 6', is: (h: Hook) => h.ad === 'passed_off' },
  { id: 'aimed-at-minors', says: 'Something for sale, aimed by behaviour at a player under 18 or of unknown age', from: 'ADR-0023 §2.4', is: (h: Hook) => (h.sells || h.ad !== 'no') && h.personal && h.under18 === 'same' },
  { id: 'bought-power', says: 'Money that changes how well a player plays', from: 'NG-PURCHASE-POWER', is: (h: Hook) => h.sells && h.prize === 'power' },
  { id: 'cash-prize', says: 'A prize worth money', from: 'NG-PAYMENTS', is: (h: Hook) => h.prize === 'cash' },
  { id: 'no-way-out', says: 'Something a player cannot make stop', from: 'ADR-0015 rules 3 and 4', is: (h: Hook) => h.stop === 'nothing' },
] as const;
export type BannedId = (typeof BANNED)[number]['id'];

/** The first ban a hook breaks, or null. */
export const bannedBy = (hook: Hook): BannedId | null => BANNED.find((b) => b.is(hook))?.id ?? null;

const API = 'apps/api/src/__tests__/platform-';
const PLAY = { sells: false, chance: 'none', numbers: 'stored', ad: 'no', personal: true, under18: 'same', prize: 'none', stop: 'pass' } as const;
const mix = (does: string): Hook => ({ ...PLAY, does, proof: `${API}feed-mix.integration.test.ts` });

/** What the brain, the bandit and the fixed rules pick from for the homepage card (ADR-0021, ADR-0023, ADR-0045). */
export const NEXT_HOOKS: Readonly<Record<NextAction, Hook>> = {
  territory: { ...PLAY, does: 'Says how many of your cells were painted over', proof: `${API}next.integration.test.ts` },
  play_quad: { ...PLAY, does: 'Says you have not played Quad today', numbers: 'none', proof: `${API}next.integration.test.ts` },
  play_game: { ...PLAY, does: 'Your own next step in a game, when there is nothing of yours on Quad and nothing on offer', proof: `${API}turns.integration.test.ts` },
  sponsor_offer: { ...PLAY, does: 'Shows a shop’s line', numbers: 'none', ad: 'labelled', under18: 'unaimed', proof: `${API}offers.integration.test.ts` },
  plus_offer: { ...PLAY, does: 'Says Afterclass+ is open', sells: true, numbers: 'none', under18: 'out', prize: 'cosmetic', proof: `${API}offers.integration.test.ts` },
  store_offer: { ...PLAY, does: 'Says the store is open', sells: true, numbers: 'none', under18: 'out', prize: 'cosmetic', proof: `${API}offers.integration.test.ts` },
  none: { ...PLAY, does: 'Shows nothing', numbers: 'none', personal: false, proof: `${API}next.integration.test.ts` },
};

/** What the feed's mix picks from (docs/FEED.md §7). */
export const MIX_HOOKS: Readonly<Record<MixKind, Hook>> = {
  round: { ...mix('Ten to thirty seconds of a game, in the card. There is always another'), proof: `${API}rounds.integration.test.ts` },
  said: mix('How the campus answered a day’s question, to vote on'),
  call: mix('Two answers to a day’s question: which did more players give'),
  match: mix('A quick match'),
  moment: mix('A game another player finished, to try yourself'),
  game: { ...mix('Your own next step in a game: today’s run, the next cook, an upgrade in reach, your turn in a camp'), proof: `${API}turns.integration.test.ts` },
  pixel: mix('One pixel to place'),
  room: mix('A friend’s room to visit'),
  board: mix('Where you stand on a board'),
  earlier: mix('Older news, up to two weeks back'),
  crew: mix('A crew with a free seat, or an event coming up'),
  hint: mix('Where a drop may be'),
};

const back = (does: string): Hook => ({ does, sells: true, chance: 'none', numbers: 'stored', ad: 'no', personal: true, under18: 'out', prize: 'cosmetic', stop: 'setting', proof: `${API}winback.integration.test.ts` });
/** The one message sent as a payment is about to be lost (ADR-0039). */
export const WINBACK_HOOKS: Readonly<Record<WinbackKind, Hook>> = {
  leaving: back('One message to a member who cancelled, before it ends'),
  unpaid: back('One message about a membership left at checkout'),
  store_unpaid: back('One message about a store item left at checkout'),
  ended: back('One message after a membership ended'),
};

/** Which hooks each test the judge settles by itself can turn on for everyone (ADR-0046). */
export const JUDGED_HOOKS: Readonly<Record<JudgedId, readonly Hook[]>> = {
  'P-01': [NEXT_HOOKS.territory],
  'O-01': [NEXT_HOOKS.sponsor_offer, NEXT_HOOKS.plus_offer, NEXT_HOOKS.store_offer],
  'M-01': Object.values(MIX_HOOKS),
  'C-01': Object.values(NEXT_HOOKS),
  'W-01': Object.values(WINBACK_HOOKS),
};

/** The rest: always the same for everyone, or set off by a rule and not by a machine that learns. */
export const FIXED_HOOKS = {
  streak: { ...PLAY, does: 'Counts days played in a row, with freezes to protect it', prize: 'cosmetic', proof: `${API}streaks.integration.test.ts` },
  daily: { ...PLAY, does: 'One game a day that ends at midnight, and a push when it settles', personal: false, stop: 'setting', proof: `${API}daily.integration.test.ts` },
  rival: { ...PLAY, does: 'Tells you somebody passed you', stop: 'setting', proof: `${API}rivals.integration.test.ts` },
  chase: { ...PLAY, does: 'After a round of Deadline, how many points behind the next player of today you are', proof: `${API}deadline.integration.test.ts` },
  night: { ...PLAY, does: 'One thing wrong at the desk in Deadline each night, the same for the whole campus, and what is wrong tomorrow', personal: false, proof: `${API}deadline.integration.test.ts` },
  nights: { ...PLAY, does: 'Which of Deadline’s five nights you have handed one in on this month', proof: `${API}deadline.integration.test.ts` },
  crew: { ...PLAY, does: 'A crew’s weekly challenge', personal: false, prize: 'cosmetic', proof: `${API}guild-weeks.integration.test.ts` },
  gear: { ...PLAY, does: 'Upgrades for a solo game, earned by playing it and never sold', prize: 'power', proof: `${API}gear.integration.test.ts` },
  today: { ...PLAY, does: 'One run a day of a solo game, the same for the whole campus', personal: false, proof: `${API}gear.integration.test.ts` },
  invite: { ...PLAY, does: 'Tickets for a friend who joins and plays', personal: false, prize: 'cosmetic', proof: `${API}invites.integration.test.ts` },
  drop: { ...PLAY, does: 'A limited item to scan at a place, with the stock that is left', personal: false, prize: 'cosmetic', proof: `${API}drops.integration.test.ts` },
  ladder: { ...PLAY, does: 'Fat Sandwich’s cooks: beat one to meet the next, and start over each month', proof: `${API}runs.integration.test.ts` },
  special: { ...PLAY, does: 'Fat Sandwich’s special: one rule that is different each day, for everybody', personal: false, proof: `${API}runs.integration.test.ts` },
  chain: { ...PLAY, does: 'After a round, your next step in another game. Never anything for sale', proof: `${API}turns.integration.test.ts` },
  text: { ...PLAY, does: 'A text, only to a player who asked for texts', stop: 'setting', proof: `${API}texts.integration.test.ts` },
  release: { ...PLAY, does: 'An email when a new game is out', personal: false, stop: 'setting', proof: `${API}releases.integration.test.ts` },
  school: { ...PLAY, does: 'One email when a school somebody asked for opens', personal: false, stop: 'setting', proof: `${API}schools.integration.test.ts` },
  rematch: { ...PLAY, does: 'Squirrels: the same two again, best of three, for twenty seconds after a match', proof: 'apps/api/src/platform/duel-hub.test.ts' },
  twist: { ...PLAY, does: 'Squirrels: one rule is different each day, the same for everyone', numbers: 'none', personal: false, proof: 'apps/api/src/platform/squirrels-rules.test.ts' },
  cards: { ...PLAY, does: 'Squirrels: four more cards to choose from, each after a number of finished matches, won or lost', proof: 'apps/api/src/platform/squirrels-rules.test.ts' },
  season: { ...PLAY, does: 'Squirrels: a rank that is climbed again each month, with a badge for a lobby reached', prize: 'cosmetic', proof: `${API}duels.integration.test.ts` },
  plus: { ...PLAY, does: 'Afterclass+, which renews until it is cancelled, and a notice when a card fails', sells: true, personal: false, prize: 'cosmetic', stop: 'cancel', proof: `${API}plus.integration.test.ts` },
  camp: { ...PLAY, does: 'One bell line when the other player in your camp has taken their turn and the night fell, never two unread', proof: `${API}ground.integration.test.ts` },
  store: { ...PLAY, does: 'The starter pack, the season pass and limited items', sells: true, personal: false, prize: 'cosmetic', proof: `${API}store.integration.test.ts` },
  sponsor: { ...PLAY, does: 'A shop’s card in the feed or line on a page, drawn by the shares it bought', numbers: 'none', ad: 'labelled', personal: false, proof: `${API}sponsor-feed.integration.test.ts` },
} as const satisfies Readonly<Record<string, Hook>>;

/** Every hook, by where it is picked and its name there. */
export const HOOKS: ReadonlyArray<{ readonly id: string; readonly hook: Hook }> = Object.entries({ next: NEXT_HOOKS, feed: MIX_HOOKS, winback: WINBACK_HOOKS, fixed: FIXED_HOOKS })
  .flatMap(([where, hooks]) => Object.entries(hooks).map(([name, hook]) => ({ id: `${where}.${name}`, hook })));
