// @quad/core — the feed (docs/FEED.md): what happened on campus since a player last looked.
// Pure: the order of the catch-up, how like events fold into one card, and the types the API sends.
//
// The feed is public to a campus (ADR-0030): a card names players by handle. Every card is built from
// a stored event, so every count on it is a count of rows (ADR-0015).
import type { GameTurn, TurnWords } from '../turns/index.js';
import type { ItemArt } from '../art/index.js';
import type { DailySplitRow } from '../daily/index.js';
import type { Side } from '../blackout/index.js';
import type { HuntResult } from '../drops/index.js';
import type { GuildSummary, PlayerCard } from '../platform/index.js';
import type { StampId } from '../room/index.js';
import type { CardKind as WrappedKind } from '../wrapped/index.js';
import type { HeldCard, MomentCard, TriedCard } from '../moments/index.js';
import type { RoundOffer } from '../rounds/index.js';
import { seeded } from '../platform/offers.js';
import { fnv1a } from '../platform/pulse.js';
import type { SponsoredCard, SponsorMixCard } from './sponsor.js';

/** The kinds of thing the feed records. A new kind is a new entry here and one writer. */
export const KINDS = ['daily.finished', 'drop.claimed', 'knockout.rps', 'quick.won'] as const;
export type FeedKind = (typeof KINDS)[number];
export const isKind = (value: string): value is FeedKind => (KINDS as readonly string[]).includes(value);

/** How near an event is to the reader: about them, a friend, someone in their guild, or anyone on campus. */
export const CLOSENESS = { you: 4, friend: 3, crew: 2, campus: 1 } as const;
export type Closeness = keyof typeof CLOSENESS;

/** How much a kind of news counts against another of the same age and closeness. */
export const KIND_WEIGHT: Readonly<Record<FeedKind, number>> = { 'knockout.rps': 1, 'drop.claimed': 0.7, 'daily.finished': 0.5, 'quick.won': 0.5 };

/** News loses half its weight every this many hours. */
export const HALF_LIFE_HOURS = 12;
/** The catch-up reaches back to the last visit, and never further than this. */
export const WINDOW_DAYS = 7;
/** Cards before "You're caught up", the Today card included and the rounds between them not. Few: the feed is played, not read. */
export const CATCH_UP_MAX = 6;
/**
 * A claimed drop is shown this long after the claim. The card then says someone was there, never that
 * they are there now.
 */
export const DROP_DELAY_MS = 60 * 60 * 1000;
/** Handles a folded card names before it says "and N more". */
export const NAMED_MAX = 3;

/** One stored event, as the ranking reads it. */
export interface FeedEvent {
  readonly id: string;
  readonly kind: FeedKind;
  readonly at: Date;
  /** Who did it. */
  readonly actorId: string;
  /** Who it was done to, when the kind has one (the player knocked out). */
  readonly subjectId: string | null;
  /** What it was about: the campus day, the drop, the match. Events of one kind and ref fold together. */
  readonly ref: string;
}

/** Who the reader is, for closeness. A signed-out reader is close to nobody. */
export interface Reader {
  readonly userId: string | null;
  readonly friends: ReadonlySet<string>;
  readonly crew: ReadonlySet<string>;
}

export const STRANGER: Reader = { userId: null, friends: new Set(), crew: new Set() };

/** How close one event is to the reader: the nearest of the people in it. */
export function closenessOf(event: Pick<FeedEvent, 'actorId' | 'subjectId'>, reader: Reader): Closeness {
  const people = event.subjectId ? [event.actorId, event.subjectId] : [event.actorId];
  if (reader.userId !== null && people.includes(reader.userId)) return 'you';
  if (people.some((p) => reader.friends.has(p))) return 'friend';
  if (people.some((p) => reader.crew.has(p))) return 'crew';
  return 'campus';
}

/** A card's place in the catch-up: closeness × freshness × kind. Higher is earlier. */
export function score(kind: FeedKind, closeness: Closeness, at: Date, now: Date): number {
  const hours = Math.max(0, now.getTime() - at.getTime()) / 3_600_000;
  return CLOSENESS[closeness] * 0.5 ** (hours / HALF_LIFE_HOURS) * KIND_WEIGHT[kind];
}

/** The earliest moment the catch-up covers: the last visit, or the window's edge when that is older or unknown. */
export function since(lastSeen: Date | null, now: Date): Date {
  const edge = now.getTime() - WINDOW_DAYS * 86_400_000;
  return new Date(Math.max(edge, lastSeen?.getTime() ?? edge));
}

/** Whether an event may be shown yet. Only a drop waits. */
export const shownBy = (event: Pick<FeedEvent, 'kind' | 'at'>, now: Date): boolean =>
  event.kind !== 'drop.claimed' || now.getTime() - event.at.getTime() >= DROP_DELAY_MS;

/** Events that became one card: same kind, same thing, same closeness. Newest first. */
export interface Fold {
  readonly kind: FeedKind;
  readonly ref: string;
  readonly closeness: Closeness;
  readonly events: readonly FeedEvent[];
  readonly at: Date;
  readonly score: number;
}

/** A quick match's ref is its campus day and its id, "2027-01-19:<id>". */
export const quickRef = (day: string, matchId: string): string => `${day}:${matchId}`;
export const quickDay = (ref: string): string => ref.slice(0, 10);

/**
 * A knockout is one match and stands alone; a day's quick matches are one card; the other kinds fold
 * by what they were about.
 */
function foldKey(e: FeedEvent, closeness: Closeness): string {
  if (e.kind === 'knockout.rps') return `${e.kind}|${e.id}`;
  return `${e.kind}|${e.kind === 'quick.won' ? quickDay(e.ref) : e.ref}|${closeness}`;
}

/**
 * The catch-up: the events a reader may see, folded and ordered, `limit` cards at most. What happened
 * to the reader comes first whatever its age; the rest go by score. A folded card takes the score of
 * its freshest event. `silent` holds players who are counted and never named: a fold with nobody else in it is dropped before the cap. Ties go to the newer card, then to the id, so the same
 * events always give the same order.
 */
export function catchUp(events: readonly FeedEvent[], reader: Reader, now: Date, limit: number = CATCH_UP_MAX - 1, silent: ReadonlySet<string> = new Set()): Fold[] {
  const groups = new Map<string, { kind: FeedKind; ref: string; closeness: Closeness; events: FeedEvent[] }>();
  for (const e of events) {
    if (!shownBy(e, now)) continue;
    const closeness = closenessOf(e, reader);
    const key = foldKey(e, closeness);
    const group = groups.get(key);
    if (group) group.events.push(e);
    else groups.set(key, { kind: e.kind, ref: e.kind === 'quick.won' ? quickDay(e.ref) : e.ref, closeness, events: [e] });
  }
  const folds: Fold[] = [];
  for (const g of groups.values()) {
    g.events.sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? -1 : 1));
    const newest = g.events[0] as FeedEvent;
    folds.push({ ...g, at: newest.at, score: score(g.kind, g.closeness, newest.at, now) });
  }
  const mine = (f: Fold): number => (f.closeness === 'you' ? 1 : 0);
  folds.sort((a, b) => mine(b) - mine(a) || b.score - a.score || b.at.getTime() - a.at.getTime() || ((a.events[0] as FeedEvent).id < (b.events[0] as FeedEvent).id ? -1 : 1));
  // A fold that could name nobody makes no card, so it must not take a place from one that can.
  return folds.filter((f) => foldPeople(f, reader.userId).some((id) => !silent.has(id))).slice(0, Math.max(0, limit));
}

/**
 * The players a fold's card may name, newest first, each once: who did it, or for the reader's own
 * quick matches the players they met. Players counted but never named (`silent`) are taken out by the caller.
 */
export function foldPeople(fold: Pick<Fold, 'kind' | 'closeness' | 'events'>, readerId: string | null): string[] {
  const met = fold.kind === 'quick.won' && fold.closeness === 'you' && readerId !== null;
  const ids = fold.events.map((e) => (met && e.actorId === readerId ? e.subjectId : e.actorId)).filter((id): id is string => id !== null);
  return [...new Set(ids)];
}

// ---- What the API sends ----

interface CardBase {
  /** Stable for the same card on a reload. */
  readonly id: string;
  readonly at: string;
  readonly closeness: Closeness;
}

/** Always first: today's game and the reader's streak. */
export interface TodayCard {
  readonly id: 'today';
  readonly kind: 'today';
  /** The daily game: none today (not offered here, or no prompts to ask), waiting to be played, or done for the day. */
  readonly daily: 'off' | 'open' | 'done';
  /** Days in a row, from the stored streak. Zero when signed out or none. */
  readonly streak: number;
  /** The reader's own game today once it is done: the score so far and the points of each prompt, in order. */
  readonly result: { readonly score: number; readonly points: readonly number[] } | null;
}

/** "Yesterday, settled": the reader's own game on the latest settled day, on the full count. */
export interface SettledCard {
  readonly id: string;
  readonly kind: 'settled';
  readonly day: string;
  /** The day is the campus day before today. A campus can skip days, so the latest settled day may be older. */
  readonly yesterday: boolean;
  readonly score: number;
  /** The points of each prompt, in order. */
  readonly points: readonly number[];
  /** Counted players that day, the reader's place among them and the "top N%" it makes. */
  readonly players: number;
  readonly rank: number | null;
  readonly topPercent: number | null;
  /** The reader's scored answer the fewest counted players gave, and how many gave it (the reader among them). */
  readonly rare: { readonly answer: string; readonly count: number } | null;
  /** Friends who played that day, and how many of them the reader outscored. Null when none played. */
  readonly friends: { readonly beat: number; readonly of: number } | null;
}

/** The rarest of a settled game's scored answers: the fewest players, then the earliest prompt. */
export function rarestAnswer(answers: ReadonlyArray<{ readonly answer: string | null; readonly points: number; readonly count?: number }>): { answer: string; count: number } | null {
  let best: { answer: string; count: number } | null = null;
  for (const a of answers) {
    if (a.answer === null || a.points <= 0 || a.count === undefined || a.count < 1) continue;
    if (best === null || a.count < best.count) best = { answer: a.answer, count: a.count };
  }
  return best;
}

/** How many of some friends' scores a score beats. Null when no friend played. */
export function friendsBeaten(score: number, friends: readonly number[]): { beat: number; of: number } | null {
  return friends.length === 0 ? null : { beat: friends.filter((f) => f < score).length, of: friends.length };
}

/** Answers a "what the campus said" card shows before it says how many more there were. */
export const SAID_MAX = 4;

/** One answer on a "what the campus said" card: how many gave it, and how many upvoted it since. */
export interface SaidRow extends DailySplitRow {
  /** Names the answer for an upvote. */
  readonly id: string;
  /** Upvotes from counted players. */
  readonly votes: number;
}

/** "What the campus said": how a settled day's opinion prompt split. Counts, never names. */
export interface SaidCard {
  readonly id: string;
  readonly kind: 'said';
  readonly day: string;
  readonly yesterday: boolean;
  readonly prompt: string;
  /** Counted players who were sent the prompt. */
  readonly players: number;
  /** The most given answers, most first, SAID_MAX at most. */
  readonly split: readonly SaidRow[];
  /** Listed answers somebody gave that `split` leaves out. */
  readonly more: number;
  /** The answer the reader upvoted. Null: not yet, or signed out. One upvote for each split, and it stands. */
  readonly mine: string | null;
}

/** POST /api/v1/feed/said: `{ day, answer }`. The answer is the split as it now stands. */
export interface SaidVote {
  readonly day: string;
  readonly mine: string;
  readonly split: readonly SaidRow[];
}

/** "@ana, @sam and 4 more finished today's five." `count` is every player in the fold. */
export interface DailyCard extends CardBase {
  readonly kind: 'daily.finished';
  readonly day: string;
  readonly people: readonly PlayerCard[];
  readonly count: number;
}

/** "@sam found the George St drop." The drop's name, never its address or the hour. */
export interface DropCard extends CardBase {
  readonly kind: 'drop.claimed';
  readonly drop: { readonly name: string; readonly item: { readonly name: string; readonly art: ItemArt } | null };
  readonly people: readonly PlayerCard[];
  readonly count: number;
}

/** "@jay knocked @mo out in round 2." */
export interface KnockoutCard extends CardBase {
  readonly kind: 'knockout.rps';
  readonly winner: PlayerCard;
  readonly loser: PlayerCard;
  readonly round: number;
}

/**
 * "@ana, @sam and 2 more won quick matches." One card for a campus day. `count` is every player the
 * card is about and `matches` the matches in it. For the reader's own matches the players are the
 * ones they met and `you` is how those went.
 */
export interface QuickCard extends CardBase {
  readonly kind: 'quick.won';
  readonly day: string;
  readonly people: readonly PlayerCard[];
  readonly count: number;
  readonly matches: number;
  readonly you: { readonly won: number; readonly lost: number } | null;
}

/** "12 of your pixels were painted over." Counts only: nobody who painted is named or sent. */
export interface TerritoryCard {
  readonly id: string;
  readonly kind: 'territory';
  /** The reader's cells on the current canvas another player has painted over since they last caught up. */
  readonly cells: number;
  /** Different players who painted them. */
  readonly painters: number;
  /** The part of the canvas most of them are in. */
  readonly where: CanvasPart;
}

export const CANVAS_PARTS = ['top-left', 'top', 'top-right', 'left', 'middle', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
export type CanvasPart = (typeof CANVAS_PARTS)[number];

/** The ninth of a canvas the middle of some cells falls in. */
export function canvasPart(cells: ReadonlyArray<{ readonly x: number; readonly y: number }>, width: number, height: number): CanvasPart {
  if (cells.length === 0 || width <= 0 || height <= 0) return 'middle';
  const third = (sum: number, size: number): number => Math.min(2, Math.max(0, Math.floor(((sum / cells.length + 0.5) / size) * 3)));
  return CANVAS_PARTS[third(cells.reduce((a, c) => a + c.y, 0), height) * 3 + third(cells.reduce((a, c) => a + c.x, 0), width)] ?? 'middle';
}

/** How many frames a result's timelapse has, start to finish. */
export const TIMELAPSE_FRAMES = 12;
/** A timelapse frame is at most this many cells a side; a bigger canvas is sampled down by a whole step. */
export const TIMELAPSE_SIDE = 128;

/**
 * A finished week of Quad as a short film: the canvas at evenly spaced moments of its own event log.
 * A frame is base64 of one byte for each cell, row by row: an index into `palette`, where 0 is empty.
 */
export interface TimelapseResponse {
  readonly term: string;
  readonly width: number;
  readonly height: number;
  readonly palette: readonly string[];
  readonly frames: readonly string[];
}

/** The moments of a log from `from` to `to` a timelapse shows: `n` of them, evenly spaced, ending on the last. */
export function timelapseSeqs(from: number, to: number, n: number = TIMELAPSE_FRAMES): number[] {
  if (to <= from || n <= 1) return [to];
  // A short log is shown whole, one placement a frame.
  if (to - from + 1 <= n) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return Array.from({ length: n }, (_, i) => Math.round(from + ((to - from) * (i + 1)) / n));
}

/** "You were right. We added it." An answer the reader typed that was not on the list and was added before the day settled. */
export interface AddedCard {
  readonly id: string;
  readonly kind: 'added';
  readonly day: string;
  readonly yesterday: boolean;
  readonly prompt: string;
  readonly answer: string;
  readonly points: number;
}

/** "You and @sam both said Livi." Players who gave the reader's answer to a settled day's opinion prompt. */
export interface SharedCard {
  readonly id: string;
  readonly kind: 'shared';
  readonly day: string;
  readonly yesterday: boolean;
  readonly answer: string;
  /** Up to three of them who may be named, the nearest to the reader first. */
  readonly people: readonly PlayerCard[];
  /** Every counted player who gave it, the reader left out. */
  readonly count: number;
}

/** Stamps left on the reader's wall since they last caught up (docs/ROOM.md): "3 people stamped your wall". */
export interface StampedCard {
  readonly id: string;
  readonly kind: 'stamped';
  /** Every stamp left in the window that the reader may see. */
  readonly count: number;
  /** Up to three of the visitors who may be named, the newest first. */
  readonly people: readonly PlayerCard[];
  /** The newest stamps themselves, to draw: at most STAMPS_DRAWN. */
  readonly stamps: readonly StampId[];
}
/** The stamps a card draws on its wall. */
export const STAMPS_DRAWN = 4;

/** The Friday result: a week of Quad that has been archived, with its real totals. */
export interface ResultCard {
  readonly id: string;
  readonly kind: 'result';
  readonly game: 'quad';
  readonly term: string;
  readonly placements: number;
  readonly players: number;
  /** The player who placed the most, when they may be named. */
  readonly top: { readonly player: PlayerCard; readonly placed: number } | null;
  readonly at: string;
}

/** The Friday result of The Hunt (docs/DROPS.md): a settled week of drops, with its stored counts. */
export interface HuntCard {
  readonly id: string;
  readonly kind: 'hunt';
  readonly result: HuntResult;
}

/** Blackout (docs/BLACKOUT.md): tonight's halls while it is on, then once who was brightest on the last night. */
export interface BlackoutCard {
  readonly id: string;
  readonly kind: 'blackout';
  readonly over: boolean;
  readonly night: number;
  readonly day: string;
  readonly sides: readonly Side[];
  /** The brightest sides, by zone. Empty until it is over. */
  readonly winners: readonly string[];
}

/** A campus bracket that has finished (docs/BRACKET.md): what won, with the stored count of votes and of the players who cast them. */
export interface BracketCard {
  readonly id: string;
  readonly kind: 'bracket';
  readonly title: string;
  /** The entry that won, as staff wrote it. */
  readonly winner: string;
  readonly votes: number;
  readonly voters: number;
}

/** The reader's Semester Wrapped has opened (docs/WRAPPED.md): the term and the first of their own cards. */
export interface WrappedOpenCard {
  readonly id: string;
  readonly kind: 'wrapped';
  /** "Spring 2027". */
  readonly term: string;
  /** The first of the reader's cards: its kind, and the one number on it. */
  readonly first: { readonly kind: WrappedKind; readonly n: number };
}

/** The campus's room of the week (docs/ROOM.md §8): whose room it is, told once as the week begins. */
export interface RoomWeekCard {
  readonly id: string;
  readonly kind: 'roomweek';
  /** The Monday the week began, a campus date. */
  readonly week: string;
  /** Whose room it is, by handle. */
  readonly owner: PlayerCard;
  /** The reader's own room is the one. */
  readonly mine: boolean;
}

/** An event at the campus that starts inside the next week. */
export interface EventCard {
  readonly id: string;
  readonly kind: 'event';
  readonly slug: string;
  readonly title: string;
  readonly startsAt: string;
  /** Entering is open now. */
  readonly open: boolean;
}

/** "Your crew is 2nd this week." The reader's guild on this week's real scores. */
export interface StandingCard {
  readonly id: string;
  readonly kind: 'standing';
  /** The game whose scores rank the guilds this week. */
  readonly gameId: string;
  readonly guild: GuildSummary;
  readonly rank: number;
  /** Guilds with a score this week. */
  readonly of: number;
}

/** A line from the staff desk, shown to the whole campus while its window is open. */
export interface NoteCard {
  readonly id: string;
  readonly kind: 'note';
  readonly line: string;
  /** A page of the site to open, or null. */
  readonly href: string | null;
  readonly at: string;
}

/** Something the reader's own club or house has on, told its members the day before and on the day (docs/CLUBS.md). */
export interface ClubCard {
  readonly id: string;
  readonly kind: 'club';
  readonly title: string;
  readonly place: string;
  readonly startsAt: string;
  readonly club: string;
  readonly day: 'today' | 'tomorrow';
  /** The campus's clock, which `day` was read on: the page and the time are too, wherever the reader is. */
  readonly zone: string;
}

/** The longest line a staff note may be, and the notes one catch-up shows. */
export const NOTE_MAX = 80;
export const NOTES_SHOWN = 1;

/** A staff note as the desk sees it. */
export interface NoteRow {
  readonly id: string;
  readonly line: string;
  readonly href: string | null;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly endedAt: string | null;
}

/** POST /api/v1/staff/feed/notes */
export interface NoteDraft {
  readonly line: string;
  readonly href?: string | null;
  readonly startsAt?: string;
  readonly endsAt: string;
}

/** A card of news: something that happened, by handle. */
export type NewsCard = DailyCard | DropCard | KnockoutCard | QuickCard;
/** The reader's own game and the campus's answers: drawn from the daily game's settled rows, not from events. */
export type DailyNewsCard = SettledCard | SaidCard;
/** What happened to the reader, drawn from stored rows: it comes straight after Today. */
export type YoursCard = SettledCard | AddedCard | HeldCard | TriedCard | TerritoryCard | StampedCard | SharedCard | StandingCard | WrappedOpenCard;
/** What the whole campus is told, drawn from stored rows: it comes before the news. */
export type CampusCard = BlackoutCard | SaidCard | ResultCard | HuntCard | BracketCard | RoomWeekCard | EventCard | NoteCard | ClubCard;
export type StoredCard = YoursCard | CampusCard;
export const YOURS_KINDS: ReadonlyArray<YoursCard['kind']> = ['settled', 'added', 'held', 'tried', 'territory', 'stamped', 'shared', 'standing', 'wrapped'];
export const CAMPUS_KINDS: ReadonlyArray<CampusCard['kind']> = ['blackout', 'said', 'result', 'hunt', 'bracket', 'roomweek', 'event', 'note', 'club'];
export const isStoredCard = (card: FeedCard): card is StoredCard => (YOURS_KINDS as readonly string[]).includes(card.kind) || (CAMPUS_KINDS as readonly string[]).includes(card.kind);
/** The news the catch-up always keeps room for, however many stored cards there are. */
export const NEWS_FLOOR = 2;
export type FeedCard = TodayCard | StoredCard | NewsCard;

/** GET /api/v1/feed */
export interface FeedResponse {
  readonly cards: readonly FeedCard[];
  /** The start of what the cards cover. */
  readonly since: string;
  /** The end of what the cards cover. Sent back with "caught up", so news that came later is not marked read. */
  readonly until: string;
  /** The reader has asked not to be named on anyone's feed. Null when signed out. */
  readonly hidden: boolean | null;
  /** The mix below the line may learn from what this reader does. Null when signed out. */
  readonly tailor: boolean | null;
  /** The catch-up's sponsored card (§8), drawn as its fourth card. It is outside `cards` and their cap. */
  readonly sponsored?: SponsoredCard;
  /** The games with a round this reader may play here (§7.17), in the order theirs come up. Empty: there are none, and the cards stand one after another. */
  readonly rounds: readonly RoundOffer[];
}

/** The order one reader meets the rounds in on one day. A new player meets them as they are listed: the easiest to follow first. */
export function roundOrder<T>(games: readonly T[], reader: string | null, day: string): T[] {
  if (reader === null) return [...games];
  const random = seeded(fnv1a(`feed-rounds:${reader}:${day}`));
  return games.map((game) => ({ game, at: random() })).sort((a, b) => a.at - b.at).map((x) => x.game);
}

/** One place in the catch-up as it is scrolled: something to play, or a card. `nth` counts the rounds, from 0. */
export type Stop<T> = { readonly round: RoundOffer; readonly nth: number } | { readonly card: T };
/** The catch-up with a round before every card: the first thing in the feed is a game, and so is every other thing. */
export function withRounds<T>(cards: readonly T[], rounds: readonly RoundOffer[]): Stop<T>[] {
  return cards.flatMap((card, nth): Stop<T>[] => (rounds.length === 0 ? [{ card }] : [{ round: rounds[nth % rounds.length] as RoundOffer, nth }, { card }]));
}

/** PUT /api/v1/feed/me: either switch, or both. The answer is both as they now stand. */
export interface FeedPrefs {
  readonly hidden: boolean;
  readonly tailor: boolean;
}

interface MixBase {
  /** Names this showing: what the reader did with the card is reported against it. */
  readonly id: string;
  readonly slot: number;
}

/** "Your pixel is ready": Quad is open and the reader's cooldown is over. */
export interface PixelMixCard extends MixBase {
  readonly kind: 'pixel';
}

/** "2 behind @sam": the reader's place on a real board and the player next to them. */
export interface BoardMixCard extends MixBase {
  readonly kind: 'board';
  readonly board: { readonly id: string; readonly name: string; readonly unit: string };
  readonly rank: number;
  readonly score: number;
  /** Points between the reader and `other`. */
  readonly gap: number;
  /** True: the reader is ahead of `other` (they lead the board). False: `other` is the next one up. */
  readonly ahead: boolean;
  readonly other: PlayerCard;
}

/** A friend's room whose door is open to the reader. `lit`: they played today. */
export interface RoomMixCard extends MixBase {
  readonly kind: 'room';
  readonly owner: PlayerCard;
  readonly lit: boolean;
}

/** News from before the catch-up's window. */
export interface EarlierMixCard extends MixBase {
  readonly kind: 'earlier';
  readonly news: NewsCard;
}

/** A guild with an open seat, for a reader who is in none. */
export interface CrewMixCard extends MixBase {
  readonly kind: 'crew';
  readonly guild: GuildSummary;
}

/** A quick match to play in place. `left` is the hands the reader may still lock today. */
export interface MatchMixCard extends MixBase {
  readonly kind: 'match';
  readonly left: number;
}

/** A settled split the reader has not upvoted on yet, voted on in the card. */
export interface SaidMixCard extends MixBase {
  readonly kind: 'said';
  readonly said: SaidCard;
}

/** An event coming up. It shares the crew card's place in the mix ("crew or event"): its counts, its worth and its once in three days. */
export interface EventMixCard extends MixBase {
  readonly kind: 'event';
  readonly event: EventCard;
}

/**
 * A drop that can be found now, by the one line staff wrote about it: what to look for, never where.
 * Only for a drop the reader has not claimed.
 */
export interface HintMixCard extends MixBase {
  readonly kind: 'hint';
  readonly drop: { readonly name: string; readonly hint: string };
}

/** One of the two answers of a call, with how many counted players gave it. */
export interface CallSide {
  readonly id: string;
  readonly answer: string;
  readonly count: number;
}

/**
 * "Call it": two answers of one settled prompt that different numbers of players gave. The reader
 * says which more of the campus gave. Nothing is staked and nothing is paid, so both counts come
 * with the card and it answers at once.
 */
export interface CallMixCard extends MixBase {
  readonly kind: 'call';
  readonly day: string;
  readonly prompt: string;
  /** Counted players who were sent the prompt. */
  readonly players: number;
  /** In the order the card shows them. */
  readonly sides: readonly [CallSide, CallSide];
}

/** A playable moment (docs/MOMENTS.md): what another player's finished game left to be played. */
export interface MomentMixCard extends MixBase, MomentCard {
  readonly kind: 'moment';
}

/** The reader's own next step in a game (docs/FEED.md §7.15), on the game's cover. `words` is what it says (`turns.wordsOf`). */
export interface GameMixCard extends MixBase, GameTurn {
  readonly kind: 'game';
  readonly words: TurnWords;
}

/** One short go at a game, played in the card (docs/FEED.md §7.17). Its seed comes when it is played. */
export interface RoundMixCard extends MixBase, RoundOffer {
  readonly kind: 'round';
}

export type MixCard = RoundMixCard | GameMixCard | MomentMixCard | PixelMixCard | BoardMixCard | EarlierMixCard | CrewMixCard | EventMixCard | MatchMixCard | SaidMixCard | CallMixCard | HintMixCard | RoomMixCard | SponsorMixCard;

/** GET /api/v1/feed/mix */
export interface MixResponse {
  readonly cards: readonly MixCard[];
  /** The slot to ask for next. Null when there is nothing more to show today. */
  readonly next: number | null;
  /** Set with `next: null`: when the campus day turns over and there is more. */
  readonly opensAt: string | null;
}

/** POST /api/v1/feed/mix/:id: what the reader did with one card. */
export interface MixMark {
  /** Time on screen so far, in ms. */
  readonly ms?: number;
  readonly done?: boolean;
  readonly less?: boolean;
}
export * from './mix.js';
export * from './sponsor.js';
export * from './words.js';
export * from './reel.js';
export * from './slot-book.js';
