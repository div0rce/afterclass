// @quad/core — Valentine (docs/VALENTINE.md): one dating sim in the two weeks before February 14, and
// one match for each player who joins. Pure rules, the card bank and the pairing engine; no clock of
// its own, no database.
//
// There is no questionnaire. The game is a story with one person (`story.ts`), a scene a day, and
// what a player does in a moment of it is an answer the engine can compare. The first moment of every
// scene is its key one: the fourteen of them are the short version, so a player who joins late, or
// never comes back, plays those in one go and is matched on the same footing as everyone else. The
// other moments only sharpen a match.
import { dayStarts } from '../platform/ambassadors.js';
import { cleanInstagram } from '../platform/details.js';
import { addDays, daysBetween, localDay } from '../platform/streaks.js';
import { GENDERS, GOALS, type CardSizes, type Gender, type Goal, type Unmatched } from './matching.js';
import { STORY, type Seat } from './story.js';

export * from './matching.js';
export * from './story.js';

export const VALENTINE_GAME = 'valentine';

// ---- The bank ----

/** One moment of the story as the engine and a match see it: the same words from either side. */
export interface Card {
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly string[];
}

export interface Round {
  /** 1 to 14: the day of the season it is played on. */
  readonly day: number;
  readonly name: string;
  /** The first card is the round's anchor. */
  readonly cards: readonly Card[];
}

/** Bump when a card's meaning changes: answers given to an older bank are not compared with a newer one. */
export const BANK_VERSION = 3;

/** The fourteen scenes as cards, in the order they are played. */
export const ROUNDS: readonly Round[] = STORY.map((s) => ({ day: s.day, name: s.name, cards: s.moments.map((m) => ({ id: m.card, prompt: m.told, options: m.choices.map((c) => c.told) })) }));
export const GAME_DAYS = ROUNDS.length;

/** The short version: the key moment of every scene. Answering all of them is what makes a player matchable. */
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

/** The anchors a player has not answered yet, in order: what the short version still has to play. */
export function missingAnchors(answers: Answers): readonly Card[] {
  return ANCHORS.filter((c) => !isOption(c.id, answers[c.id]));
}

/** Matchable: every anchor answered. */
export const ready = (answers: Answers): boolean => missingAnchors(answers).length === 0;

/** The rounds a player finished, every card of them: the pieces of their heart. */
export function roundsDone(answers: Answers): readonly number[] {
  return ROUNDS.filter((r) => r.cards.every((c) => isOption(c.id, answers[c.id]))).map((r) => r.day);
}

/** The days a player has at least started: the key moment of the day, which is also the short version's, is answered. */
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
 * Whether a card can be answered on its own on a day of the season (`round` is 1 to 14): a key moment,
 * on any of them, since the short version can be played in one sitting. The other moments are never
 * answered one by one: a scene is stored whole or not at all (`mayPlay`).
 */
export const mayAnswer = (cardId: string, round: number): boolean => CARDS.get(cardId)?.anchor === true && round >= 1 && round <= GAME_DAYS;

/** Whether a day's scene has opened. It stays open until the games end, so a missed day can be caught up. */
export const mayPlay = (day: number, round: number): boolean => day >= 1 && day <= round && round <= GAME_DAYS;

/** The scene a player is up to: the first that has opened and they have not finished. Null when they are caught up. */
export function nextScene(answers: Answers, round: number): number | null {
  const done = roundsDone(answers);
  for (let day = 1; day <= Math.min(round, GAME_DAYS); day++) if (!done.includes(day)) return day;
  return null;
}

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
    .map(({ found, picked }) => ({ prompt: found.card.prompt, answer: found.card.options[picked] as string }));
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
  /** Not in the pool: never joined, or joined without playing every key moment. */
  | { readonly state: 'out' };

export interface ValentineView {
  readonly phase: Exclude<Phase, 'away'>;
  readonly season: Season;
  /** Today's round, 1 to 14 while the games are open, otherwise 0. */
  readonly round: number;
  readonly standing: Standing;
  /** When the campus's next day begins, while a new day can change the room (`soon` and `open`): an open page asks again then. */
  readonly turnsAt?: string;
  /** A player only, from here down. The side their story is told from, and the campus's route for the bus's sign, if it has buses. */
  readonly seat?: Seat;
  readonly route?: string | null;
  /** Their own answers, by card. */
  readonly answers?: Answers;
  /** What they joined with. Null: they have not joined. */
  readonly entry?: Entry | null;
  /** Once matches are out: theirs. Absent while the pairing has not run yet. */
  readonly match?: MatchView;
}

/** The moment the campus day after `today` begins. */
export const turnsAt = (today: string, zone: string): string => dayStarts(addDays(today, 1), zone).toISOString();

/** How much a player has given a season: each card answered, who their story is with, and what they joined with. */
export const givenOf = (answers: Answers, entry: Entry | null): number => Object.keys(answers).length + (entry ? 1 : 0);

/**
 * `had`, sent with every answer, scene and join: `givenOf` as the page knew it. The server holding less means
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

/** POST /api/v1/valentine/who. */
export interface WhoResponse {
  readonly answers: Answers;
}

/** POST /api/v1/valentine/scene. */
export interface SceneResponse {
  readonly answers: Answers;
  /** False when the day was already played: this one changed nothing. */
  readonly counted: boolean;
  /** How the campus answered the day's key moment, once enough players have. */
  readonly split: readonly number[] | null;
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
