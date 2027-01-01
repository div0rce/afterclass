// @quad/core — the household (docs/HOUSEHOLD.md): two to eight people who live together and each said
// yes. Pure: how chores are shared out and come round, when a week is whole, how dusty the room is,
// what is bought often, who owes whom, and the shapes the API sends. Nothing here ever says who is
// behind: a chore nobody did is a little dust in the room and no name.
import type { PlayerCard } from '../platform/index.js';
import type { RoomItem, Standing, Sky, Layout } from '../room/index.js';
import type { PatternArt } from '../art/index.js';
import type { Jar, Payment } from './money.js';

export * from './money.js';
export * from './jpeg.js';

/** Its name in the operator's games file. Off until an operator turns it on. */
export const HOUSEHOLD = 'household';

export const MIN_PEOPLE = 2;
export const MAX_PEOPLE = 8;
/** Days in a household's week: seven from the day its list was made, whatever day that was. */
export const WEEK_DAYS = 7;
export const MAX_CHORES = 30;
/** Fewer chores than this in a week and finishing them is no week's work: nobody earns the buff for it. */
export const WHOLE_MIN = 4;
/** A chore photo is deleted this long after it was taken. */
export const PHOTO_KEEP_DAYS = 7;
/** The longest a chore, a thing to buy or a cost may be called. */
export const NAME_MAX = 40;
export const MAX_GROCERIES = 100;
/** Somebody who said no is not asked again by the same household for this long. */
export const ASK_AGAIN_DAYS = 30;

/** The ledger's names for what a household pays. Neither is a play, so neither is itself raised by the buff. */
export const CHORE_KIND = 'household.chore';
export const BUFF_KIND = 'household.buff';

// ---- The list ---------------------------------------------------------------------------------------

/**
 * The eight common chores one tap sets up, and the day of the household's week each falls on: the first
 * is today's, so a new list has something on it to do now.
 */
export const COMMON = [
  { id: 'dishes', name: 'Dishes', day: 0 },
  { id: 'trash', name: 'Trash', day: 1 },
  { id: 'floors', name: 'Floors', day: 2 },
  { id: 'fridge', name: 'Fridge', day: 3 },
  { id: 'bathroom', name: 'Bathroom', day: 4 },
  { id: 'counters', name: 'Counters', day: 5 },
  { id: 'recycling', name: 'Recycling', day: 5 },
  { id: 'restock', name: 'Soap and paper', day: 6 },
] as const;
export type CommonId = (typeof COMMON)[number]['id'];
export const commonOf = (id: unknown): (typeof COMMON)[number] | null => COMMON.find((c) => c.id === id) ?? null;

const DAY_MS = 86_400_000;
const ms = (day: string): number => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number): string => new Date(ms(day) + n * DAY_MS).toISOString().slice(0, 10);

/** Which of the household's weeks a campus day is in, counted from the day the list was made. */
export const weekOf = (madeOn: string, day: string): number => Math.floor((ms(day) - ms(madeOn)) / (WEEK_DAYS * DAY_MS));
/** The first day of one of its weeks. */
export const weekStart = (madeOn: string, week: number): string => addDays(madeOn, week * WEEK_DAYS);
/** The day a chore falls on in a week that begins on `start`. `weekday` is 0 for Sunday, as a calendar has it. */
export const dueIn = (start: string, weekday: number): string => addDays(start, (weekday - new Date(ms(start)).getUTCDay() + 7) % 7);
export const weekdayOf = (day: string): number => new Date(ms(day)).getUTCDay();
export const isWeekday = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6;

/**
 * Whose turn each chore is, shared out evenly. A turn that already has somebody in the household keeps
 * them; the rest go to whoever has the fewest, and then turns move from the longest list to the
 * shortest until no two differ by more than one. `people` is in the order they moved in, and `offset`
 * (the week) turns that order, so the same chore falls to somebody else next week.
 */
export function deal(turns: readonly { readonly id: string; readonly who: string | null }[], people: readonly string[], offset = 0): Map<string, string> {
  const out = new Map<string, string>();
  if (people.length === 0) return out;
  const shift = ((offset % people.length) + people.length) % people.length;
  const order = [...people.slice(shift), ...people.slice(0, shift)];
  const lists = new Map<string, string[]>(order.map((p) => [p, []]));
  const loose: string[] = [];
  for (const t of turns) (t.who === null ? loose : (lists.get(t.who) ?? loose)).push(t.id);
  const shortest = (): string[] => order.map((p) => lists.get(p)!).reduce((a, b) => (b.length < a.length ? b : a));
  const longest = (): string[] => order.map((p) => lists.get(p)!).reduce((a, b) => (b.length > a.length ? b : a));
  for (const id of loose) shortest().push(id);
  while (longest().length - shortest().length > 1) shortest().push(longest().pop()!);
  for (const [who, list] of lists) for (const id of list) out.set(id, who);
  return out;
}

/** What the rules need of one turn: a chore on the one day it came round. */
export interface TurnState {
  readonly day: string;
  readonly done: boolean;
}

/** A turn can be done from the first day of its week until midnight on its own day, campus time. */
export const isOpen = (turn: TurnState, today: string): boolean => !turn.done && turn.day >= today;
/** Its day went by and nobody did it. */
export const slipped = (turn: TurnState, today: string): boolean => !turn.done && turn.day < today;

/** Whether a week's whole list is done. */
export const isWhole = (week: readonly TurnState[]): boolean => week.length >= WHOLE_MIN && week.every((t) => t.done);

/** How dusty the shared room is, 0 to 3: one for each chore that slipped in the last seven days, and none while the buff runs. */
export type Dust = 0 | 1 | 2 | 3;
export function dustOf(turns: readonly TurnState[], today: string, buffed: boolean): Dust {
  if (buffed) return 0;
  const since = addDays(today, -WEEK_DAYS);
  return Math.min(3, turns.filter((t) => slipped(t, today) && t.day >= since).length) as Dust;
}

/**
 * The buff on one amount earned by playing. Tickets are whole and most plays pay a few, so what is left
 * over (in hundredths of a ticket) is carried to the next: ten plays of 5 pay 5 more, not nothing.
 */
export function buffOn(earned: number, percent: number, rest: number): { readonly tickets: number; readonly rest: number } {
  if (earned <= 0 || percent <= 0) return { tickets: 0, rest };
  const all = earned * percent + rest;
  return { tickets: Math.floor(all / 100), rest: all % 100 };
}

// ---- The shopping list ------------------------------------------------------------------------------

/** Two names are one thing when they differ only in case and spacing. */
export const sameThing = (name: string): string => name.toLowerCase().replace(/\s+/g, ' ').trim();

export const OFTEN_DAYS = 60;
export const OFTEN_TIMES = 2;
export const OFTEN_MAX = 6;

/** What the household buys again and again and does not have on the list now: the most bought first. `bought` is the last 60 days, newest first. */
export function boughtOften(bought: readonly string[], open: readonly string[]): string[] {
  const listed = new Set(open.map(sameThing));
  const seen = new Map<string, { name: string; n: number }>();
  for (const name of bought) {
    const key = sameThing(name);
    if (listed.has(key)) continue;
    const had = seen.get(key);
    if (had) had.n++;
    else seen.set(key, { name, n: 1 });
  }
  return [...seen.values()].filter((t) => t.n >= OFTEN_TIMES).sort((a, b) => b.n - a.n).slice(0, OFTEN_MAX).map((t) => t.name);
}

// ---- What the photo checker says --------------------------------------------------------------------

/** What a chore photo can be told by a model on our own server. Either way the chore counts and pays. */
export type Verdict = 'clean' | 'joke';
export const isVerdict = (value: unknown): value is Verdict => value === 'clean' || value === 'joke';

/** The line for a verdict, in fixed words: nothing a model writes reaches a player. */
export function verdictLine(verdict: Verdict, common: string | null): string {
  if (verdict === 'joke') return 'Is that from October?';
  const clean: Readonly<Record<string, string>> = {
    dishes: 'Those are clean dishes.', trash: 'That’s an empty bin.', floors: 'Those are clean floors.', fridge: 'That’s a clean fridge.',
    bathroom: 'That’s a clean bathroom.', counters: 'Those are clean counters.', recycling: 'That’s sorted.', restock: 'That’s a full shelf.',
  };
  return (common && clean[common]) || 'That’s clean.';
}

// ---- What the API sends -----------------------------------------------------------------------------

export interface PhotoView {
  /** Read at /api/v1/household/photos/:id, by the household only. */
  readonly id: string;
  readonly mine: boolean;
  /** Roommates who gave it a thumbs up, and whether the reader is one. */
  readonly thumbs: number;
  readonly liked: boolean;
  /** What the checker on our own server said, when there is one and it has looked. */
  readonly says: string | null;
}

/** One chore on its day. A turn whose day went by undone is not sent at all: the room's dust is all that is said of it. */
export interface TurnView {
  readonly id: string;
  /** Names its drawing; null for a chore the household typed. */
  readonly common: string | null;
  readonly name: string;
  readonly day: string;
  /** Whose turn it is. Null on a finished one whose player has moved on. */
  readonly who: string | null;
  /** Who did it. Null while it is open. */
  readonly done: readonly string[] | null;
  readonly photo: PhotoView | null;
  /** Somebody asked to trade one of their own turns for this one. Sent to the two of them. */
  readonly swap: { readonly by: string; readonly forId: string; readonly forName: string } | null;
}

export interface ChoreView {
  readonly id: string;
  readonly common: string | null;
  readonly name: string;
  readonly weekday: number;
}

export interface CostView {
  readonly id: string;
  readonly what: string;
  /** Null for a payment back from one roommate to another. */
  readonly jar: Jar | null;
  readonly cents: number;
  readonly day: string;
  readonly paidBy: string;
  readonly for: readonly string[];
  /** Whether the reader may take it off: they paid it or wrote it down. */
  readonly mine: boolean;
}

export interface JarView {
  readonly jar: Jar;
  /** Cents a month. Zero until somebody sets it. */
  readonly budget: number;
  readonly spent: number;
}

export interface HouseholdView {
  /** The reader's own username, as it stands in every `who`. */
  readonly me: string;
  /** Everyone who lives here, in the order they moved in. */
  readonly people: readonly PlayerCard[];
  /** Asked and not answered yet. */
  readonly asked: readonly PlayerCard[];
  /** People who moved out and still owe, or are owed: named in the money and nowhere else. */
  readonly moved: readonly PlayerCard[];
  /** The campus day. */
  readonly today: string;
  readonly list: {
    /** The list as it comes round each week. Empty until somebody makes it. */
    readonly chores: readonly ChoreView[];
    /** This week's turns, soonest first. */
    readonly turns: readonly TurnView[];
    readonly done: number;
    readonly total: number;
    /** False once a chore has slipped: the week cannot be whole any more. */
    readonly canBeWhole: boolean;
    /** The day the next week starts. Null before there is a list. */
    readonly next: string | null;
  };
  /** What a chore pays each helper, and how many pay in a day. */
  readonly pays: { readonly tickets: number; readonly perDay: number };
  /** What a whole week earns everyone, and until when it runs when it does. */
  readonly buff: { readonly percent: number; readonly days: number; readonly until: string | null };
  readonly groceries: {
    readonly open: readonly { readonly id: string; readonly name: string }[];
    /** Ticked off today. */
    readonly got: readonly { readonly id: string; readonly name: string }[];
    readonly often: readonly string[];
  };
  readonly money: {
    readonly costs: readonly CostView[];
    readonly settle: readonly Payment[];
    readonly jars: readonly JarView[];
  };
}

export interface HouseholdResponse {
  readonly home: HouseholdView | null;
  /** Households that asked the reader in, by the people who live there. */
  readonly invites: readonly { readonly id: string; readonly by: PlayerCard; readonly people: readonly PlayerCard[] }[];
}

/** What ticking a chore off brought the reader. */
export interface DoneResponse extends HouseholdResponse {
  readonly tickets: number;
  /** This one finished the week's whole list. */
  readonly whole: boolean;
}

/** The shared room: it has the long floor, so eight people and their things fit. */
export const LAYOUT: Layout = { loft: false, nook: true };

/**
 * The shared room as it is drawn. Two roommates can own the same lamp, so a piece goes by its owner's
 * username and its own id (`pieceKey`).
 */
export interface SharedRoom {
  readonly layout: Layout;
  readonly sky: Sky;
  readonly floor: PatternArt | null;
  readonly wallpaper: PatternArt | null;
  readonly standing: readonly Standing[];
  readonly items: readonly RoomItem[];
  readonly people: readonly PlayerCard[];
  readonly dust: Dust;
  /** The week's list is done and the room shines. */
  readonly shine: boolean;
  readonly me: string;
  /** What the reader owns and can put here or lay, standing here or not. */
  readonly mine: readonly RoomItem[];
  /** The reader's own floor and wallpaper, when one of theirs is down. */
  readonly laid: readonly string[];
}

export const pieceKey = (handle: string, itemId: string): string => `${handle}:${itemId}`;
