// @quad/core — the campus bracket (docs/BRACKET.md): a field of campus things voted down to one.
// Pure rules and the contracts of its API. The bracket itself is the shared single-elimination math
// (platform/bracket.ts); this file adds the one thing a vote needs: which round a day opens, and who
// a round's votes send through.
//
// One round a campus day. A round's matchups are open from that day's midnight to the next; when the
// day ends, the side with more votes goes through, and a tie goes to the better seed. A vote is a
// call and nothing else: it has no value, cannot be changed, and the page counts the ones that
// turned out right.
import { addDays, daysBetween } from '../platform/streaks.js';
import { report, type BracketMatch } from '../platform/bracket.js';

/** Field sizes a bracket may have: a power of two, so every round is full and nobody gets a bye. */
export const FIELD_SIZES: readonly number[] = [4, 8, 16, 32];
export const MAX_FIELD = 32;
export const NAME_MAX = 32;
export const TITLE_MAX = 40;
/** Entry colours, used in turn when staff give none: the Afterclass room colours, without the bracket's own gold. */
export const PALETTE: readonly string[] = ['#51e9f4', '#ff5c5c', '#7cf29a', '#8fa8ff', '#ff99aa', '#b6f03c', '#c77dff', '#ff9d4d'];
export const COLOR_RE = /^#[0-9a-f]{6}$/;
/** The reporter recorded on a match the votes decided. */
export const BY_VOTE = 'vote';

export type BracketStatus = 'draft' | 'live' | 'done';

/** How many rounds a field needs; 0 when the size is not one a bracket may have. */
export function roundsOf(field: number): number {
  return FIELD_SIZES.includes(field) ? Math.log2(field) : 0;
}

/** The campus day a round is open on. Round 1 is the bracket's first day. */
export function roundDay(startDay: string, round: number): string {
  return addDays(startDay, round - 1);
}

/** The round open on `today`: 0 before the first day, `rounds + 1` once the last day is over. */
export function roundOn(startDay: string, rounds: number, today: string): number {
  const round = daysBetween(startDay, today) + 1;
  return round < 1 ? 0 : round > rounds ? rounds + 1 : round;
}

/** Monday is 1, Sunday is 7. */
export function weekday(day: string): number {
  return ((((daysBetween('1970-01-01', day) + 3) % 7) + 7) % 7) + 1; // 1970-01-01 was a Thursday
}

/** True when every round falls on a weekday of one week: it starts Monday or later and ends by Friday. */
export function fitsWeek(startDay: string, rounds: number): boolean {
  return rounds > 0 && weekday(startDay) + rounds - 1 <= 5;
}

/** Votes on one matchup, by entry. */
export type Tally = ReadonlyMap<string, number>;

/** Who goes through: more votes, and on a tie (or no votes at all) the better seed. */
export function decide(a: { readonly id: string; readonly seed: number; readonly votes: number }, b: { readonly id: string; readonly seed: number; readonly votes: number }): string {
  if (a.votes !== b.votes) return a.votes > b.votes ? a.id : b.id;
  return a.seed <= b.seed ? a.id : b.id;
}

/**
 * Close one round: every matchup of it that is still open is decided by its votes. `tallies` is
 * keyed by slot. Returns the bracket after it; a round that is not ready (an earlier one is still
 * open) is left as it is.
 */
export function closeRound(matches: readonly BracketMatch[], round: number, tallies: ReadonlyMap<number, Tally>, seeds: ReadonlyMap<string, number>, at: Date): BracketMatch[] {
  let next = [...matches];
  for (const m of matches.filter((x) => x.round === round && x.status === 'ready')) {
    if (m.entryAId === null || m.entryBId === null) continue;
    const tally = tallies.get(m.slot);
    const side = (id: string) => ({ id, seed: seeds.get(id) ?? Number.MAX_SAFE_INTEGER, votes: tally?.get(id) ?? 0 });
    const [a, b] = [side(m.entryAId), side(m.entryBId)];
    const after = report(next, new Set(), { round, slot: m.slot, winner: decide(a, b), scoreA: a.votes, scoreB: b.votes, by: BY_VOTE, at });
    if (Array.isArray(after)) next = after;
  }
  return next;
}

/** How a player's calls went, over the matchups that are decided. */
export function called(picks: ReadonlyMap<string, string>, matches: readonly BracketMatch[]): { right: number; of: number } {
  let right = 0;
  let of = 0;
  for (const m of matches) {
    const pick = picks.get(`${m.round}:${m.slot}`);
    if (pick === undefined || m.status !== 'decided') continue;
    of += 1;
    if (m.winnerEntryId === pick) right += 1;
  }
  return { right, of };
}

// ---- What the API sends ----------------------------------------------------------------------------

export interface BracketEntry {
  readonly id: string;
  readonly seed: number;
  readonly name: string;
  /** The entry's own colour, `#rrggbb`. */
  readonly color: string;
}

export interface BracketMatchup {
  readonly round: number;
  readonly slot: number;
  readonly a: string | null;
  readonly b: string | null;
  readonly winner: string | null;
  /** Shown once the round is closed, or once this player has voted on it. */
  readonly votesA?: number;
  readonly votesB?: number;
  /** The entry this player voted for. */
  readonly pick?: string;
}

/**
 * GET /api/v1/bracket. `state`: `none` there is no bracket here, `soon` it is published and has
 * not started, `voting` a round is open today, `done` the winner is in.
 */
export interface BracketView {
  readonly state: 'none' | 'soon' | 'voting' | 'done';
  readonly id?: string;
  readonly title?: string;
  readonly campus?: string;
  readonly startDay?: string;
  readonly rounds?: number;
  /** The round open today (1 is the first). */
  readonly round?: number;
  /** When today's round closes, or when the first one opens (`soon`). */
  readonly at?: string;
  readonly entries?: readonly BracketEntry[];
  readonly matchups?: readonly BracketMatchup[];
  /** This player's calls on decided matchups. Absent for a visitor. */
  readonly called?: { readonly right: number; readonly of: number };
  readonly winner?: string;
  /** Every counted vote cast, and how many players cast them. Set when the bracket is done. */
  readonly votes?: number;
  readonly voters?: number;
}

/** POST /api/v1/bracket/vote answers with the matchup as the voter now sees it. */
export interface BracketVoteResponse {
  readonly matchup: BracketMatchup;
  /** Matchups of today's round this player has not voted on yet. */
  readonly left: number;
}

/** One bracket on the staff desk. */
export interface StaffBracket {
  readonly id: string;
  readonly title: string;
  readonly status: BracketStatus;
  readonly startDay: string;
  readonly entries: readonly BracketEntry[];
  readonly winner: string | null;
  readonly votes: number | null;
  readonly voters: number | null;
}

/** Round names by how many rounds are left: the last is the final. */
export function roundName(round: number, rounds: number): string {
  const left = rounds - round;
  if (left === 0) return 'Final';
  if (left === 1) return 'Final four';
  return `Round of ${2 ** (left + 1)}`;
}
