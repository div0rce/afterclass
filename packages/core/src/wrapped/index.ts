// @quad/core — Semester Wrapped (docs/WRAPPED.md): what one player did in one term, told one number
// at a time. It opens on the last day of classes and counts from the first day of classes up to the
// midnight that starts that day, so every number is settled before anyone sees it and never moves.
// Pure: which term, when it opens, and the rule behind each number. The API reads the stored rows.
import { zonedInstant } from '../gameplay/time.js';
import type { AcademicTerm, CampusCalendar, LocalDate } from '../platform/liveops.js';
import { addDays, daysBetween } from '../platform/streaks.js';

/** The cards, in the order they are shown. Each carries one number. */
export const CARD_KINDS = ['days', 'streak', 'daily', 'pixels', 'matches', 'drops', 'items', 'tickets'] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export const isCardKind = (raw: unknown): raw is CardKind => (CARD_KINDS as readonly unknown[]).includes(raw);

/** The term a Wrapped is about, and the span its numbers are counted over. */
export interface WrappedTerm {
  /** The calendar's term code, e.g. "2027SP". */
  readonly code: string;
  /** "Spring 2027". */
  readonly title: string;
  /** The first day of classes: the first day counted. */
  readonly startsOn: LocalDate;
  /** The last day of classes: the day Wrapped opens, and the first day NOT counted. */
  readonly opensOn: LocalDate;
  /** Campus midnight that starts `startsOn` (inclusive), in ms. */
  readonly from: number;
  /** Campus midnight that starts `opensOn` (exclusive), in ms. */
  readonly to: number;
}

export type WrappedState =
  /** The campus has no calendar, or the moment is outside it. */
  | { readonly state: 'none' }
  /** A term is running and its last day of classes has not come. */
  | { readonly state: 'early'; readonly term: WrappedTerm }
  | { readonly state: 'open'; readonly term: WrappedTerm };

const SEASON: Readonly<Record<'FALL' | 'SPRING', string>> = { FALL: 'Fall', SPRING: 'Spring' };

/**
 * The last day of classes: the day before reading days (or, with none, before finals). A term that
 * lists neither ends on its last day.
 */
export function lastClassDay(term: Pick<AcademicTerm, 'endsOn' | 'readingDays' | 'finals'>): LocalDate {
  const after = term.readingDays?.startsOn ?? term.finals?.startsOn;
  return after ? addDays(after, -1) : term.endsOn;
}

function midnight(day: LocalDate, timeZone: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return zonedInstant(y, m, d, 0, timeZone);
}

/**
 * Wrapped at `now`. Only fall and spring have one. A term's Wrapped is early from its first day of
 * classes, opens at campus midnight on its last day of classes, and stays open through the break
 * after it, until the next fall or spring term starts. A term that began before `since` has none:
 * the campus was not on Afterclass for all of it.
 */
export function wrappedAt(calendar: CampusCalendar | undefined, now: number, since?: LocalDate): WrappedState {
  if (!calendar) return { state: 'none' };
  const main = calendar.terms.filter((t): t is AcademicTerm & { season: 'FALL' | 'SPRING' } => t.season === 'FALL' || t.season === 'SPRING');
  const last = calendar.terms[calendar.terms.length - 1];
  if (!last) return { state: 'none' };
  for (let i = 0; i < main.length; i += 1) {
    const t = main[i] as (typeof main)[number];
    const from = midnight(t.startsOn, calendar.timeZone);
    const until = midnight(main[i + 1]?.startsOn ?? addDays(last.endsOn, 1), calendar.timeZone);
    if (now < from || now >= until) continue;
    if (since !== undefined && t.startsOn < since) return { state: 'none' };
    const opensOn = lastClassDay(t);
    const to = midnight(opensOn, calendar.timeZone);
    const term: WrappedTerm = { code: t.code, title: `${SEASON[t.season]} ${t.year}`, startsOn: t.startsOn, opensOn, from, to };
    return { state: now >= to ? 'open' : 'early', term };
  }
  return { state: 'none' };
}

/** What the stored rows say about one player in one term. Every field is a plain count or list. */
export interface WrappedStats {
  /** The campus days the player played anything, as dates. Order and repeats do not matter. */
  readonly days: readonly LocalDate[];
  /** Daily games played to the end. */
  readonly dailies: number;
  /** Pixels placed on Quad. One Burst is one. */
  readonly pixels: number;
  /** Quick matches won, whichever side locked their hand first. */
  readonly matchesWon: number;
  /** Drops claimed. */
  readonly drops: number;
  /** Items that came into the locker. */
  readonly items: number;
  /** Tickets that came in, refunds left out. */
  readonly tickets: number;
}

/** The longest run of days in a row among `days`. Repeats count once; an empty list is 0. */
export function longestRun(days: readonly LocalDate[]): number {
  const sorted = [...new Set(days)].sort();
  let best = 0;
  let run = 0;
  let prev: LocalDate | null = null;
  for (const day of sorted) {
    run = prev !== null && daysBetween(prev, day) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    prev = day;
  }
  return best;
}

export interface WrappedCard {
  readonly kind: CardKind;
  /** The one number on the card. Always at least 1: a card with nothing to say is not shown. */
  readonly n: number;
}

const whole = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/** The number behind each card. */
export function numbers(stats: WrappedStats): Readonly<Record<CardKind, number>> {
  const days = new Set(stats.days).size;
  return {
    days,
    streak: longestRun(stats.days),
    daily: whole(stats.dailies),
    pixels: whole(stats.pixels),
    matches: whole(stats.matchesWon),
    drops: whole(stats.drops),
    items: whole(stats.items),
    tickets: whole(stats.tickets),
  };
}

/**
 * The cards a player gets, in order: one for each number above zero. A run of one day is not a run,
 * so the streak card needs two. A player who did nothing in the term gets no cards.
 */
export function cardsOf(stats: WrappedStats): WrappedCard[] {
  const n = numbers(stats);
  return CARD_KINDS.filter((kind) => n[kind] >= (kind === 'streak' ? 2 : 1)).map((kind) => ({ kind, n: n[kind] }));
}

const LINES: Readonly<Record<CardKind, readonly [one: string, many: string]>> = {
  days: ['day you showed up', 'days you showed up'],
  streak: ['day in a row', 'days in a row'],
  daily: ['Daily finished', 'Dailies finished'],
  pixels: ['pixel on the Quad', 'pixels on the Quad'],
  matches: ['quick match won', 'quick matches won'],
  drops: ['drop found', 'drops found'],
  items: ['thing for your locker', 'things for your locker'],
  tickets: ['ticket earned', 'tickets earned'],
};

/** The one line under a card's number. It reads on with the number: "41 days you showed up". */
export function cardLine(kind: CardKind, n: number): string {
  return LINES[kind][n === 1 ? 0 : 1];
}

/** A card's number as it is drawn: grouped by thousands, never rounded. */
export const cardNumber = (n: number): string => n.toLocaleString('en-US');

/** The card as one sentence, for alt text and a share sheet: "41 days you showed up, Spring 2027". */
export function cardText(card: WrappedCard, term: Pick<WrappedTerm, 'title'>): string {
  return `${cardNumber(card.n)} ${cardLine(card.kind, card.n)}, ${term.title}`;
}

/** The name a card's picture is saved under: "afterclass-2027sp-days.png". */
export const fileName = (termCode: string, kind: CardKind): string => `afterclass-${termCode.toLowerCase().replace(/[^a-z0-9]/g, '')}-${kind}.png`;

/** What the page loads. `cards` is empty unless the state is `open`. */
export interface WrappedResponse {
  readonly state: WrappedState['state'];
  readonly campus: string;
  readonly term: { readonly code: string; readonly title: string; readonly opensOn: LocalDate } | null;
  readonly cards: readonly WrappedCard[];
}
