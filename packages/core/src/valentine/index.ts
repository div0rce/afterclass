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
import type { CardSizes } from './matching.js';

export * from './matching.js';

export const VALENTINE_GAME = 'valentine';

// ---- The bank ----

/** The four games. Each is a way of asking: a flag to call, one of two, a reply to send, a night to plan. */
export type GameKind = 'flag' | 'either' | 'text' | 'date';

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
export const BANK_VERSION = 1;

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
    kind: 'either',
    name: 'The long run',
    cards: [
      either('tempo', 'Calm and steady', 'Wild and loud'),
      either('hobbies', 'Same hobbies', 'Our own hobbies'),
      either('texting', 'Text all day', 'Catch up at night'),
      either('start', 'Best friends first', 'Sparks first'),
      either('wedding', 'Big wedding', 'Courthouse and pizza'),
    ],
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

/** The short survey: the first card of every round. Answering all of them is what makes a player matchable. */
export const ANCHORS: readonly Card[] = ROUNDS.map((r) => r.cards[0] as Card);

const CARDS = new Map<string, { readonly card: Card; readonly round: Round; readonly anchor: boolean }>(ROUNDS.flatMap((round) => round.cards.map((c, i) => [c.id, { card: c, round, anchor: i === 0 }] as const)));

/** How many options each card has, in bank order: all the engine needs to know about the bank. */
export const CARD_SIZES: CardSizes = new Map([...CARDS].map(([id, { card: c }]) => [id, c.options.length]));

export const cardOf = (id: string): { readonly card: Card; readonly round: Round; readonly anchor: boolean } | undefined => CARDS.get(id);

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

/** A card's split is shown once this many players have answered it, so a share never points at a person. */
export const SPLIT_MIN = 10;

// ---- The season ----

/** What an operator may pin in the games file: the first game day, and the moment matches come out. */
export interface SeasonPins {
  readonly firstDay?: string;
  readonly revealAt?: string;
}

export interface Season {
  /** The year of its February: the season's name in storage. */
  readonly year: number;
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

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (raw: unknown): raw is string => typeof raw === 'string' && DAY_RE.test(raw) && !Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) && new Date(`${raw}T00:00:00Z`).toISOString().slice(0, 10) === raw;

/**
 * The season of a year. Unpinned it is the same on every campus: games from January 31 to
 * February 13, matches on February 14 at ten in the morning, open through the end of the month. A
 * pinned first day moves the fourteen game days; a pinned reveal is kept only when it falls after
 * the last game day, since a match cannot come out while the games are still being played.
 */
export function seasonFor(year: number, zone: string, pins: SeasonPins = {}): Season {
  const firstDay = isDay(pins.firstDay) && pins.firstDay.startsWith(`${year}-`) ? pins.firstDay : `${year}-01-31`;
  const lastDay = addDays(firstDay, GAME_DAYS - 1);
  const closes = dayStarts(addDays(lastDay, 1), zone).getTime();
  const pinned = typeof pins.revealAt === 'string' ? Date.parse(pins.revealAt) : Number.NaN;
  const reveal = Number.isNaN(pinned) || pinned < closes ? closes + REVEAL_HOUR * 3_600_000 : pinned;
  return { year, firstDay, lastDay, revealAt: new Date(reveal).toISOString(), endsDay: addDays(localDay(new Date(reveal), zone), SHOWN_DAYS) };
}

/** The year whose season a campus day belongs to: from December on, next February's. */
export const seasonYear = (today: string): number => Number(today.slice(0, 4)) + (today.slice(5, 7) === '12' ? 1 : 0);

/**
 * `away`: nothing to show (March to November). `soon`: announced, not open. `open`: a game a day,
 * joining allowed. `matching`: the games are over and the pool is closed. `revealed`: matches are out.
 */
export type Phase = 'away' | 'soon' | 'open' | 'matching' | 'revealed';

export function phaseOf(season: Season, today: string, now: number): Phase {
  if (today < season.firstDay) return today < `${season.year - 1}-12-01` ? 'away' : 'soon';
  if (today <= season.lastDay) return 'open';
  if (now < Date.parse(season.revealAt)) return 'matching';
  return today <= season.endsDay ? 'revealed' : 'away';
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
