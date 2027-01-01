// @quad/core — clubs, what's on and the hall race (docs/CLUBS.md, ADR-0056). Pure: the shapes the API
// sends and the rules both sides check. A club is a crew that staff have checked is real; a house is the
// same, and may also switch on its door in Not on the List (docs/HOUSE.md).
import type { GuildSummary } from '../platform/index.js';
import { addDays } from '../platform/streaks.js';

export type ClubKind = 'club' | 'house';
export const isClubKind = (raw: unknown): raw is ClubKind => raw === 'club' || raw === 'house';

/** The pictures an event can carry: our own drawings, never an upload. */
export const PICTURES = ['music', 'food', 'games', 'talk', 'sport', 'art', 'film', 'help'] as const;
export type Picture = (typeof PICTURES)[number];
export const isPicture = (raw: unknown): raw is Picture => typeof raw === 'string' && (PICTURES as readonly string[]).includes(raw);

export const TITLE_MAX = 60;
export const PLACE_MAX = 60;
/** Events one club may put in one campus week. One that staff took down still counts. */
export const EVENTS_A_WEEK = 5;
/** How far ahead an event may be posted. */
export const AHEAD_DAYS = 90;
/** Who said Going is kept until this long after the event, then deleted. */
export const REPLY_KEEP_DAYS = 30;
/** An event stays on the page this long after it starts. */
export const ON_FOR_MS = 3 * 3_600_000;

export type ClubMark = Pick<GuildSummary, 'slug' | 'name' | 'emblem'> & { readonly kind: ClubKind };

/** What a crew's own page says about its mark. Absent while clubs are switched off. */
export interface ClubStanding {
  readonly kind: 'crew' | ClubKind;
  /** The mark its officers asked for and staff have not decided yet. Officers and staff only. */
  readonly asked?: ClubKind;
  /** The reader is one of its officers, so may ask, post and work the door. */
  readonly officer: boolean;
  /** Its door is on in Not on the List. Null where a door is not its to have: it is no house, or the game is off. */
  readonly door: boolean | null;
  readonly events: readonly ClubEvent[];
  readonly today: string;
  readonly zone: string;
  /** Events it may still post this week. */
  readonly left: number;
}

/** A crew waiting for staff to check it is what it says. GET /api/v1/staff/clubs */
export interface ClubAsk {
  readonly slug: string;
  readonly name: string;
  readonly description?: string;
  readonly kind: ClubKind;
  readonly members: number;
  readonly at: string;
}

export interface ClubEvent {
  readonly id: string;
  readonly title: string;
  readonly place: string;
  readonly at: string;
  readonly picture: Picture;
  readonly club: ClubMark;
  /** How many said Going. Never who. */
  readonly going: number;
  /** The reader did. */
  readonly mine: boolean;
  /** The reader may take it down: an officer of the club. */
  readonly yours: boolean;
}

const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The days of what's on, today first. `day` is a campus date. */
export function byDay<T extends { readonly at: string }>(events: readonly T[], dayOf: (at: Date) => string, today: string): Array<{ day: string; events: T[] }> {
  const days = new Map<string, T[]>([[today, []]]);
  for (const e of [...events].sort((a, b) => order(a.at, b.at))) {
    // One that began last night and is still on is today's.
    const day = dayOf(new Date(e.at));
    const key = day < today ? today : day;
    days.set(key, [...(days.get(key) ?? []), e]);
  }
  return [...days].map(([day, list]) => ({ day, events: list })).sort((a, b) => order(a.day, b.day));
}

/** A member is told of an event the day before it and on its day. */
export const remindOn = (eventDay: string, today: string): 'tomorrow' | 'today' | null => (eventDay === today ? 'today' : eventDay === addDays(today, 1) ? 'tomorrow' : null);

// ---- The hall race ---------------------------------------------------------------------------------

/** It runs the first week of a semester. */
export const RACE_DAYS = 7;
/** Counting can be switched on from this many days before it. */
export const RACE_SIGNUP_DAYS = 14;
/** The result stays up this many days. */
export const RACE_RESULT_DAYS = 7;
/** A hall is on the board once this many people there chose to count. */
export const HALL_MIN = 10;

/** What counts: tickets earned by playing and turning up. Nothing bought, traded, given or refunded. */
export const RACE_KINDS = ['quad.place', 'quad.first_of_day', 'daily.play', 'daily.score', 'streak.daily'] as const;

export type RaceState = 'soon' | 'on' | 'over';
/** The race around a day, by the first day of the semester it falls in. Null outside its weeks. */
export function raceOn(firstDay: string, today: string): { readonly state: RaceState; readonly firstDay: string; readonly lastDay: string } | null {
  const lastDay = addDays(firstDay, RACE_DAYS - 1);
  if (today < addDays(firstDay, -RACE_SIGNUP_DAYS) || today > addDays(lastDay, RACE_RESULT_DAYS)) return null;
  return { state: today < firstDay ? 'soon' : today > lastDay ? 'over' : 'on', firstDay, lastDay };
}

export interface HallRow {
  readonly id: string;
  readonly name: string;
  readonly total: number;
  /** People there who chose to count. */
  readonly players: number;
}
/** Halls in order, the small ones left out. Level halls share a place, and read by name. */
export function hallBoard(rows: readonly HallRow[]): Array<HallRow & { readonly rank: number }> {
  const shown = rows.filter((r) => r.players >= HALL_MIN).sort((a, b) => b.total - a.total || order(a.name, b.name));
  return shown.map((r) => ({ ...r, rank: 1 + shown.filter((o) => o.total > r.total).length }));
}

export interface HallRace {
  readonly state: RaceState;
  readonly firstDay: string;
  readonly lastDay: string;
  readonly halls: ReadonlyArray<HallRow & { readonly rank: number }>;
  /** The reader alone is sent this. */
  readonly mine: {
    readonly counting: boolean;
    /** Their hall, when they have said one. */
    readonly hall: { readonly id: string; readonly name: string } | null;
    /** Their place in their hall, once the hall is on the board. */
    readonly place: number | null;
    readonly tickets: number;
  } | null;
}

/** GET /api/v1/whats-on. A part that is switched off is null. */
export interface WhatsOnResponse {
  readonly today: string;
  /** The campus's own clock: every time on the page is read on it. */
  readonly zone: string;
  readonly days: ReadonlyArray<{ readonly day: string; readonly events: readonly ClubEvent[] }> | null;
  readonly race: HallRace | null;
  /** The club the reader can post for. */
  readonly post: { readonly slug: string; readonly name: string } | null;
  /** The crew the reader is an officer of, and what is theirs to do about its mark and its door. */
  readonly crew: ({ readonly slug: string; readonly name: string } & Pick<ClubStanding, 'kind' | 'asked' | 'door'>) | null;
}

// ---- Top played this week --------------------------------------------------------------------------

/** The row shows once this many games have been played by this many different people each. */
export const TOP_GAMES_MIN = 3;
export const TOP_PLAYERS_MIN = 20;
/** GET /api/v1/arcade/top */
export interface TopPlayedResponse {
  readonly games: readonly Played[];
  /** What's on has a page to go to: the app reads it here, where the site reads its own switches. */
  readonly whatsOn: boolean;
}
export interface Played {
  readonly id: string;
  readonly players: number;
}
/** The campus's games by how many different people played them this week. Empty until enough have. */
export function topPlayed(counts: readonly Played[], offered: readonly string[]): Played[] {
  const shown = counts.filter((c) => c.players >= TOP_PLAYERS_MIN && offered.includes(c.id)).sort((a, b) => b.players - a.players || offered.indexOf(a.id) - offered.indexOf(b.id));
  return shown.length >= TOP_GAMES_MIN ? shown : [];
}
