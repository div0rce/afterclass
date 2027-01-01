// @quad/core — Valentine (docs/VALENTINE.md): fourteen small games in the two weeks before
// February 14, and one match for each player who joins. Pure rules, the card bank and the pairing
// engine; no clock of its own, no database.
//
// There is no questionnaire. Each day's game is a few cards, and the option a player picks on a card
// is an answer the engine can compare. The first card of every round is its anchor: the fourteen
// anchors are the short survey, so a player who joins late, or never comes back, answers those once
// and is matched on the same footing as everyone else. Cards past the anchors only sharpen a match.
import { dayStarts } from '../platform/ambassadors.js';
import { cleanInstagram } from '../platform/details.js';
import { addDays, daysBetween, localDay } from '../platform/streaks.js';
import { GENDERS, GOALS, type CardSizes, type Gender, type Goal, type Unmatched } from './matching.js';
import { RIDE_CARDS, RIDE_ONLY, type Seat } from './ride.js';

export * from './matching.js';
export * from './ride.js';

export const VALENTINE_GAME = 'valentine';

// ---- The bank ----

/** The five games. Each is a way of asking: a flag to call, one of two, a reply to send, a night to plan, and one ride on the bus (`ride.ts`). */
export type GameKind = 'flag' | 'either' | 'text' | 'date' | 'ride';

export interface Card {
  readonly id: string;
  /** The situation, the incoming text or the step of the date. Empty for `either`: its two options are the card. */
  readonly prompt: string;
  readonly options: readonly string[];
}

export interface Round {
  /** 1 to 14: the day of the season it is played on. */
  readonly day: number;
  readonly kind: GameKind;
  readonly name: string;
  /** The first card is the round's anchor. */
  readonly cards: readonly Card[];
}

export const FLAG_OPTIONS: readonly string[] = ['Green flag', 'Red flag'];

const flag = (id: string, prompt: string): Card => ({ id, prompt, options: FLAG_OPTIONS });
const either = (id: string, a: string, b: string): Card => ({ id, prompt: '', options: [a, b] });
const card = (id: string, prompt: string, ...options: string[]): Card => ({ id, prompt, options });

/** Bump when a card's meaning changes: answers given to an older bank are not compared with a newer one. */
export const BANK_VERSION = 2;

const BANK: readonly Omit<Round, 'day'>[] = [
  {
    kind: 'flag',
    name: 'First week',
    cards: [
      flag('fast-reply', 'Texts back in under a minute, every time.'),
      flag('read-then-like', 'Leaves you on read, then likes your story.'),
      flag('early-love', 'Says "I love you" in week two.'),
      flag('group-chat', 'Asks the group chat before replying to you.'),
      flag('plans-it-all', 'Plans the whole first date and just tells you when to show up.'),
    ],
  },
  {
    kind: 'either',
    name: 'Friday night',
    cards: [
      either('night', 'Night in', 'Night out'),
      either('crowd', 'Big group', 'Just us'),
      either('planning', 'Plan it Monday', 'Decide at 9 PM'),
      either('leaving', 'Leave early', 'Close it down'),
      either('bill', 'Split the bill', 'Take turns paying'),
    ],
  },
  {
    kind: 'text',
    name: 'Finish the text',
    cards: [
      card('need-to-talk', 'we need to talk', 'Call me right now.', 'About what? Tell me here.', 'Ok. Tonight, in person.'),
      card('cancel-again', 'sorry, have to cancel again', 'All good, next time.', "That's twice. What's going on?", 'k'),
      card('my-friends', 'be honest, do you like my friends?', 'Love them.', 'Most of them.', 'We should talk about one of them.'),
    ],
  },
  {
    kind: 'date',
    name: 'Twenty dollars',
    cards: [
      card('twenty', 'Twenty dollars. One night. Where to?', 'Diner at 2 AM', 'Cook at home, badly', 'Long walk, gas station snacks', 'Cheapest tickets to anything'),
      card('music', 'Who picks the music?', 'Me', 'Them', 'We trade songs', 'No music, we talk'),
      card('midnight', "It's going well. It's midnight.", 'Call it while it is good', 'One more stop', 'Stay up till sunrise', 'Already planning the next one'),
    ],
  },
  {
    kind: 'flag',
    name: 'Space',
    cards: [
      flag('share-location', 'Wants to share locations.'),
      flag('night-alone', 'Needs one night a week alone, no questions.'),
      flag('close-with-ex', 'Still close with an ex.'),
      flag('tells-roommate', 'Tells their roommate everything about you.'),
      flag('posts-early', 'Posts you by the second date.'),
    ],
  },
  {
    kind: 'either',
    name: 'The fight',
    cards: [
      either('after-fight', 'Talk it out tonight', 'Sleep on it'),
      either('honesty', 'Say it straight', 'Say it nicely'),
      either('sorry', 'Apologize first', 'Wait it out'),
      either('bring-up', 'Bring it up now', 'See if it happens again'),
      either('later', 'Laugh about it later', 'Never speak of it'),
    ],
  },
  {
    kind: 'text',
    name: 'Finish the text',
    cards: [
      card('rough-day', 'rough day.', 'Want to talk about it?', 'On my way with food.', 'Sending you something dumb.'),
      card('like-me', 'do you even like me lol', 'Obviously. Come here.', 'Where is this coming from?', 'lol'),
      card('you-up', 'you up?', "Always. What's up?", 'Asleep. Morning?', 'Depends who is asking.'),
    ],
  },
  {
    kind: 'date',
    name: 'No budget',
    cards: [
      card('no-budget', 'Money is no problem. One day.', 'Road trip, no map', 'Best dinner in the city', 'Front row at a show', 'Stay in, order everything'),
      card('phones', 'Phones?', 'Away the whole time', 'Photos only', 'Out on the table', 'We are both posting this'),
      card('late', 'They are 25 minutes late.', 'Does not matter', 'A text would have fixed it', 'They owe me dessert', 'I already left'),
    ],
  },
  {
    kind: 'flag',
    name: 'The plan',
    cards: [
      flag('five-year-plan', 'Has a five-year plan and a spreadsheet for it.'),
      flag('would-move', 'Would move across the country for a job without asking you.'),
      flag('four-dollars', 'Sends you a payment request for four dollars.'),
      flag('never-decides', 'Never knows what they want to eat.'),
      flag('saturday-study', 'Studies on a Saturday night and means it.'),
    ],
  },
  {
    // The cards of this round are the ride's moments, and its anchor is the card this day always opened on.
    kind: 'ride',
    name: 'Date on the bus',
    cards: RIDE_CARDS,
  },
  {
    kind: 'text',
    name: 'Finish the text',
    cards: [
      card('ex-texted', 'my ex just texted me', 'What did they say?', 'Ok. Thanks for telling me.', 'Block them.'),
      card('meme', 'i know this is serious but look at this meme', 'Ok, that was funny.', 'Not now.', 'Wait, I have a better one.'),
      card('told-mom', 'i told my mom about you', 'What did she say?!', 'Already? Wow.', 'I told mine last week.'),
    ],
  },
  {
    kind: 'date',
    name: 'The fourteenth',
    cards: [
      card('the-night', 'February 14. What is it?', 'Dinner, dressed up', 'Takeout and a movie', 'Something neither of us has done', 'Skip it, go next week'),
      card('gift', 'The gift?', 'A handwritten note', 'Something they mentioned once', 'Flowers, classic', 'No gifts, split dessert'),
      card('ending', 'How does it end?', 'Walk them home', 'Sunrise somewhere', 'Asleep by eleven', 'Planning the next one'),
    ],
  },
  {
    kind: 'flag',
    name: 'Trust',
    cards: [
      flag('hard-truth', 'Tells you the truth even when it stings.'),
      flag('remembers-all', 'Remembers every little thing you said.'),
      flag('everyones-friend', 'Friends with everyone, close with no one.'),
      flag('goes-quiet', 'Goes quiet when they are upset.'),
      flag('always-early', 'Would rather be early than on time.'),
    ],
  },
  {
    kind: 'either',
    name: 'Last call',
    cards: [
      either('pace', 'Slow burn', 'All in'),
      either('love-language', 'Say it with words', 'Show it with time'),
      either('surprise', 'Surprise me', 'Ask me first'),
      either('volume', 'Loud love', 'Quiet love'),
      either('after', 'Stay friends after', 'Clean break'),
    ],
  },
];

/** The fourteen rounds, in the order they are played. */
export const ROUNDS: readonly Round[] = BANK.map((r, i) => ({ ...r, day: i + 1 }));
export const GAME_DAYS = ROUNDS.length;
/** The day of the season the ride is played on. */
export const RIDE_DAY = ROUNDS.findIndex((r) => r.kind === 'ride') + 1;

/** The short survey: the first card of every round. Answering all of them is what makes a player matchable. */
export const ANCHORS: readonly Card[] = ROUNDS.map((r) => r.cards[0] as Card);

const CARDS = new Map<string, { readonly card: Card; readonly round: Round; readonly anchor: boolean }>(ROUNDS.flatMap((round) => round.cards.map((c, i) => [c.id, { card: c, round, anchor: i === 0 }] as const)));

/** How many options each card has, in bank order: all the engine needs to know about the bank. */
export const CARD_SIZES: CardSizes = new Map([...CARDS].map(([id, { card: c }]) => [id, c.options.length]));

export const cardOf = (id: string): { readonly card: Card; readonly round: Round; readonly anchor: boolean } | undefined => CARDS.get(id);

/** How a card is asked on its own. The ride's first card is also in the short survey, and there it is one of two. */
export const kindOf = (id: string): GameKind => {
  const kind = CARDS.get(id)?.round.kind ?? 'flag';
  return kind === 'ride' && !RIDE_ONLY.includes(id) ? 'either' : kind;
};

/** Whether `option` is one of the card's options. */
export function isOption(cardId: string, option: unknown): option is number {
  const size = CARD_SIZES.get(cardId);
  return size !== undefined && typeof option === 'number' && Number.isInteger(option) && option >= 0 && option < size;
}

export type Answers = Readonly<Record<string, number>>;

/** The anchors a player has not answered yet, in order: what the short survey still has to ask. */
export function missingAnchors(answers: Answers): readonly Card[] {
  return ANCHORS.filter((c) => !isOption(c.id, answers[c.id]));
}

/** Matchable: every anchor answered. */
export const ready = (answers: Answers): boolean => missingAnchors(answers).length === 0;

/** The rounds a player finished, every card of them: the pieces of their heart. */
export function roundsDone(answers: Answers): readonly number[] {
  return ROUNDS.filter((r) => r.cards.every((c) => isOption(c.id, answers[c.id]))).map((r) => r.day);
}

/** The days a player has at least started: the first card of the day's game, which is also the survey's, is answered. */
export function roundsBegun(answers: Answers): readonly number[] {
  return ROUNDS.filter((r) => isOption(r.cards[0]?.id ?? '', answers[r.cards[0]?.id ?? ''])).map((r) => r.day);
}

/** A card's split is shown once this many players have answered it, so a share never points at a person. */
export const SPLIT_MIN = 10;

// ---- The season ----

/** What an operator may pin in the games file: the first game day, and the moment matches come out. */
export interface SeasonPins {
  readonly firstDay?: string;
  readonly revealAt?: string;
}

export interface Season {
  /** The season's name in storage: its first game day as a number, 20270131. Two seasons never share one. */
  readonly id: number;
  /** The first and last game days, on the campus clock. */
  readonly firstDay: string;
  readonly lastDay: string;
  /** When matches come out. */
  readonly revealAt: string;
  /** The last day a match can be opened. The day after, everything a player gave is deleted. */
  readonly endsDay: string;
}

/** The hour of the campus day matches come out at, unless an operator pins another moment. */
export const REVEAL_HOUR = 10;
/** How many days a match stays open after it comes out. */
export const SHOWN_DAYS = 14;
/** How many days before its first game a season is announced: December 1 for one that starts on January 31. */
export const SOON_DAYS = 61;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (raw: unknown): raw is string => typeof raw === 'string' && DAY_RE.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) && new Date(`${raw}T00:00:00Z`).toISOString().slice(0, 10) === raw;

/**
 * The season that starts on `firstDay`: fourteen game days, matches at ten the morning after the
 * last one, open for two weeks. A pinned reveal is kept only when it falls after the last game day,
 * since a match cannot come out while the games are still being played.
 */
export function seasonFrom(firstDay: string, zone: string, revealAt?: string): Season {
  const lastDay = addDays(firstDay, GAME_DAYS - 1);
  const closes = dayStarts(addDays(lastDay, 1), zone).getTime();
  const pinned = typeof revealAt === 'string' ? Date.parse(revealAt) : Number.NaN;
  const reveal = Number.isNaN(pinned) || pinned < closes ? closes + REVEAL_HOUR * 3_600_000 : pinned;
  return { id: Number(firstDay.replaceAll('-', '')), firstDay, lastDay, revealAt: new Date(reveal).toISOString(), endsDay: addDays(localDay(new Date(reveal), zone), SHOWN_DAYS) };
}

/** The year whose calendar season a campus day belongs to: from December on, next February's. */
export const seasonYear = (today: string): number => Number(today.slice(0, 4)) + (today.slice(5, 7) === '12' ? 1 : 0);

/**
 * The season a campus day belongs to. Unpinned it is the calendar's, the same on every campus: games
 * from January 31 to February 13, matches on February 14 at ten in the morning, open through the end
 * of the month. A pinned first day moves the whole season to any dates, so a test site can play it in
 * December; once that season has ended the pin is spent and the calendar's season is back.
 */
export function seasonOn(today: string, zone: string, pins: SeasonPins = {}): Season {
  if (isDay(pins.firstDay)) {
    const pinned = seasonFrom(pins.firstDay, zone, pins.revealAt);
    if (today <= pinned.endsDay) return pinned;
  }
  return seasonFrom(`${seasonYear(today)}-01-31`, zone, pins.revealAt);
}

/**
 * `away`: nothing to show. `soon`: announced, not open. `open`: a game a day, joining allowed.
 * `matching`: the games are over and the pool is closed. `revealed`: matches are out.
 */
export type Phase = 'away' | 'soon' | 'open' | 'matching' | 'revealed';

export function phaseOf(season: Season, today: string, now: number): Phase {
  if (today < season.firstDay) return today < addDays(season.firstDay, -SOON_DAYS) ? 'away' : 'soon';
  if (today <= season.lastDay) return 'open';
  if (now < Date.parse(season.revealAt)) return 'matching';
  return today <= season.endsDay ? 'revealed' : 'away';
}

/**
 * Whether what a stored season holds is due to be deleted on a campus day. The season a campus is in
 * goes the day after its last day. Any other stored season (last year's, or one an operator moved
 * away from) is judged by its own days: the calendar from its first day, or two weeks from the day it
 * was paired if that is later. A changed pin never deletes a season that is still inside its own days.
 */
export function expired(id: number, current: Season, today: string, zone: string, ranAt: Date | null = null): boolean {
  if (id === current.id) return today > current.endsDay;
  const digits = String(id);
  const firstDay = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  if (digits.length !== 8 || !isDay(firstDay)) return true;
  const own = seasonFrom(firstDay, zone).endsDay;
  const shown = ranAt ? addDays(localDay(ranAt, zone), SHOWN_DAYS) : own;
  return today > (shown > own ? shown : own);
}

/** The round played on a campus day: 1 to 14 while the season is open, otherwise 0. */
export function roundOn(season: Season, today: string): number {
  const day = daysBetween(season.firstDay, today) + 1;
  return day >= 1 && day <= GAME_DAYS ? day : 0;
}

// ---- What a match is given ----

/** The one way to reach them that a player chooses to hand their match. */
export type ContactKind = 'instagram' | 'snapchat' | 'phone';
export const CONTACT_KINDS: readonly ContactKind[] = ['instagram', 'snapchat', 'phone'];

export interface Contact {
  readonly kind: ContactKind;
  readonly value: string;
}

// Snapchat's own rule: 3 to 15 characters, a letter first, then letters, digits, dots, dashes and underscores, not ending on a mark.
const SNAPCHAT = /^[a-z][a-z0-9._-]{1,13}[a-z0-9]$/;

/**
 * A contact as stored, or null for anything that is not one. A handle is kept lowercase without its
 * @; a phone number is kept as digits with a leading +, and a ten-digit number is read as a US one.
 */
export function cleanContact(kind: unknown, raw: unknown): Contact | null {
  if (typeof raw !== 'string') return null;
  if (kind === 'instagram') {
    const handle = cleanInstagram(raw);
    return handle ? { kind, value: handle } : null;
  }
  if (kind === 'snapchat') {
    const handle = raw.trim().replace(/^@/, '').toLowerCase();
    return SNAPCHAT.test(handle) ? { kind, value: handle } : null;
  }
  if (kind === 'phone') {
    if (/[^\d\s()+.-]/.test(raw)) return null;
    const digits = raw.replace(/\D/g, '');
    const full = raw.trim().startsWith('+') ? digits : digits.length === 10 ? `1${digits}` : digits.length === 11 && digits.startsWith('1') ? digits : '';
    return full.length >= 8 && full.length <= 15 ? { kind, value: `+${full}` } : null;
  }
  return null;
}

// ---- Playing ----

/**
 * Whether a card can be answered on a day of the season (`round` is 1 to 14). A day's game opens on
 * its day and stays open, so a missed day can be caught up. An anchor is open from the first day:
 * the short survey can be done in one sitting on any day. The ride's own cards are never answered one
 * by one: a ride is stored whole or not at all (`mayRide`).
 */
export function mayAnswer(cardId: string, round: number): boolean {
  const found = CARDS.get(cardId);
  return found !== undefined && !RIDE_ONLY.includes(cardId) && round >= 1 && round <= GAME_DAYS && (found.anchor || found.round.day <= round);
}

/** Whether the ride has opened on a day of the season. Like any day's game it stays open until the games end. */
export const mayRide = (round: number): boolean => round >= RIDE_DAY && round <= GAME_DAYS;

/**
 * How a campus answered a card, as whole percents that add to 100, one for each option. Null until
 * `SPLIT_MIN` players have answered it.
 */
export function splitOf(counts: readonly number[]): readonly number[] | null {
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total < SPLIT_MIN) return null;
  const exact = counts.map((n) => (100 * n) / total);
  const whole = exact.map(Math.floor);
  // The percents left over go to the options that lost the most to rounding down, the earlier first.
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let left = 100 - whole.reduce((sum, n) => sum + n, 0), k = 0; left > 0; left--, k++) whole[(order[k % order.length] as readonly [number, number])[1]]! += 1;
  return whole;
}

// ---- Joining ----

/** What a player gives when they join: who they are, who they are into, what they want, and the one way to reach them. */
export interface Entry {
  readonly gender: Gender;
  readonly into: readonly Gender[];
  readonly goal: Goal;
  readonly contact: Contact;
}

/** An entry as it is stored, or a sentence that says what is wrong with it. */
export function readEntry(input: Readonly<Record<string, unknown>>): Entry | string {
  const gender = input['gender'];
  if (!GENDERS.includes(gender as Gender)) return 'Say who you are: man, woman or nonbinary.';
  const raw = input['into'];
  const into = Array.isArray(raw) ? GENDERS.filter((g) => raw.includes(g)) : [];
  if (into.length === 0 || !Array.isArray(raw) || raw.some((g) => !GENDERS.includes(g as Gender))) return 'Say who you are into: at least one of men, women and nonbinary people.';
  const goal = input['goal'];
  if (!GOALS.includes(goal as Goal)) return 'Say what you are looking for: casual, serious or open to either.';
  const given = input['contact'] && typeof input['contact'] === 'object' ? (input['contact'] as Record<string, unknown>) : {};
  const contact = cleanContact(given['kind'], given['value']);
  if (!contact) return 'Give one way to reach you: an Instagram, a Snapchat or a phone number.';
  return { gender: gender as Gender, into, goal: goal as Goal, contact };
}

// ---- The match ----

/** One thing two matched players both picked: the card and the answer they share. */
export interface BothLine {
  readonly kind: GameKind;
  readonly prompt: string;
  readonly answer: string;
}

/** How many shared picks a match is shown. */
export const BOTH_MAX = 3;

/**
 * The shared picks a match is shown, from the cards both answered the same way. Cards with more
 * options come first, since agreeing on one of four says more than agreeing on one of two; then bank
 * order. Every line is true: it is read from the two players' stored answers, never written.
 */
export function bothLines(alike: readonly string[], answers: Answers): readonly BothLine[] {
  const order = [...CARDS.keys()];
  return alike
    .flatMap((id) => {
      const found = CARDS.get(id);
      const picked = answers[id];
      return found && isOption(id, picked) ? [{ id, found, picked }] : [];
    })
    .sort((a, b) => b.found.card.options.length - a.found.card.options.length || order.indexOf(a.id) - order.indexOf(b.id))
    .slice(0, BOTH_MAX)
    .map(({ found, picked }) => ({ kind: kindOf(found.card.id), prompt: found.card.prompt, answer: found.card.options[picked] as string }));
}

// ---- What the room is sent (GET /api/v1/valentine) ----

/** Who is looking: nobody signed in, a player who never said their age, one under 18, or one who can play. */
export type Standing = 'visitor' | 'age' | 'minor' | 'player';

export type MatchView =
  /** Paired: who they are (handle and character), the one way to reach them that they chose, and what the two share. */
  | { readonly state: 'matched'; readonly handle: string; readonly look: string; readonly contact: Contact; readonly shared: number; readonly agreed: number; readonly both: readonly BothLine[] }
  /** Paired, and the other player has since left, blocked or been blocked, or is gone. Nothing of theirs is shown. */
  | { readonly state: 'gone' }
  /** In the pool, and no pair was made. The reason is the engine's. */
  | { readonly state: 'none'; readonly reason: Unmatched }
  /** Not in the pool: never joined, or joined without finishing the short survey. */
  | { readonly state: 'out' };

export interface RideView {
  readonly seat: Seat;
  readonly route: string | null;
}

export interface ValentineView {
  readonly phase: Exclude<Phase, 'away'>;
  readonly season: Season;
  /** Today's round, 1 to 14 while the games are open, otherwise 0. */
  readonly round: number;
  readonly standing: Standing;
  /** When the campus's next day begins, while a new day can change the room (`soon` and `open`): an open page asks again then. */
  readonly turnsAt?: string;
  /** A player only, from here down. The rounds that have opened, each with its cards. */
  readonly rounds?: readonly Round[];
  /** The bus, from the day it runs: the seat their first ride is in, and the campus's route for the sign, if it has buses. */
  readonly ride?: RideView;
  /** The short survey: every anchor. */
  readonly survey?: readonly Card[];
  /** Their own answers, by card. */
  readonly answers?: Answers;
  /** What they joined with. Null: they have not joined. */
  readonly entry?: Entry | null;
  /** Once matches are out: theirs. Absent while the pairing has not run yet. */
  readonly match?: MatchView;
}

/** The moment the campus day after `today` begins. */
export const turnsAt = (today: string, zone: string): string => dayStarts(addDays(today, 1), zone).toISOString();

/** How much a player has given a season: each card answered, and what they joined with. */
export const givenOf = (answers: Answers, entry: Entry | null): number => Object.keys(answers).length + (entry ? 1 : 0);

/**
 * `had`, sent with every answer and join: `givenOf` as the page knew it. The server holding less means
 * the player left after that page loaded, and nothing more is stored from it. Anything unreadable is
 * nothing known.
 */
export const readHad = (raw: unknown): number => (typeof raw === 'number' && Number.isInteger(raw) && raw > 0 ? raw : 0);

/** POST /api/v1/valentine/answer. */
export interface AnswerResponse {
  readonly answers: Answers;
  /** How the campus answered that card, once enough players have. */
  readonly split: readonly number[] | null;
}

/** POST /api/v1/valentine/ride. */
export interface RideResponse {
  readonly answers: Answers;
  /** False when an earlier ride already stands: this one changed nothing. */
  readonly counted: boolean;
}

/** The staff desk: counts only. No name, answer or pair is ever on it. */
export interface ValentineDesk {
  readonly enabled: boolean;
  readonly phase: Phase;
  readonly season: Season;
  /** Players who answered at least one card, players who joined, and joined players who can be matched. */
  readonly played: number;
  readonly joined: number;
  readonly ready: number;
  readonly run: { readonly at: string; readonly engine: string; readonly pool: number; readonly pairs: number; readonly nobody: number; readonly low: number; readonly taken: number } | null;
}
