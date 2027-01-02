// @quad/core — duels (docs/DUELS.md): what every head-to-head game shares. Two seats, one timed
// command log, a rating, who meets whom, and how strong the computer plays when nobody is around.
//
// A game is a pure machine over its log (`Rules`). Nothing here reads a clock, a random source or
// the network: the server and both pages fold the same log through the same machine and get the same
// match, which is how a page can show a tap the moment it lands and the server can still decide.
import type { PlayerCard } from '../platform/index.js';

export type Seat = 0 | 1;
export const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

/** Every command names its seat and the match time it happened at, in milliseconds from the start. */
export interface Timed {
  readonly seat: Seat;
  readonly at: number;
}

export interface Outcome {
  /** Null: nobody won. */
  readonly winner: Seat | null;
  /** The game's own word for how it ended. `forfeit`, in every game: one side gave the match up. */
  readonly reason: string;
  /** Match time it ended at. */
  readonly at: number;
}

/**
 * A head-to-head game. `S` is mutable: `advance` and `apply` change it in place, so a page can step
 * one state forward every frame. `replay` below starts a fresh one whenever history changes.
 */
export interface Rules<S, C extends Timed, L> {
  readonly id: string;
  /** What a player brings when none was sent. */
  readonly defaultLoadout: L;
  /** A loadout as a page sent it, or null when it is not one a player with `played` finished matches can bring. */
  readonly loadout: (raw: unknown, played: number) => L | null;
  /** What the computer brings to the match with this seed, against a player with `played` finished matches. */
  readonly computerLoadout: (seed: number, played: number) => L;
  /**
   * The seed of a match from a random one, for a game whose rules differ by the day: `day` counts whole
   * days on the campus's calendar, and `played` is the fewest matches either player has finished.
   */
  readonly seed?: (random: number, day: number, played: number) => number;
  /** What is different on that day, in the game's own word. */
  readonly today?: (day: number) => string;
  readonly start: (seed: number, loadouts: readonly [L, L]) => S;
  /** A command as a page sent it, for `seat` at `at`, or null when it is not one. */
  readonly command: (raw: unknown, seat: Seat, at: number) => C | null;
  /** Settle everything that falls due up to `at`. */
  readonly advance: (state: S, at: number) => void;
  /** Apply one command at its own time. False: refused, and only the clock moved. */
  readonly apply: (state: S, cmd: C) => boolean;
  readonly outcome: (state: S) => Outcome | null;
  /** What a player has left of whatever the game takes away: after a win, the number for somebody else to beat (docs/MOMENTS.md). */
  readonly left: (state: S, seat: Seat) => number;
  /** The command that gives the match up, for a player who left and did not come back. */
  readonly forfeit: (seat: Seat, at: number) => C;
  /** What the computer does in the seat during `(from, to]`, at a skill from 0 to 1. */
  readonly bot: (state: S, seat: Seat, skill: number, from: number, to: number) => C[];
  /** The longest a match can run. A match with no outcome by then is a draw. */
  readonly capMs: number;
}

/** Where a command belongs in a log sorted by time: after every command at or before its own. */
export function slot(log: readonly Timed[], at: number): number {
  let i = log.length;
  while (i > 0 && (log[i - 1] as Timed).at > at) i -= 1;
  return i;
}

/** The match as of `at`: the log folded from the start. A refused command changes nothing. */
export function replay<S, C extends Timed, L>(rules: Rules<S, C, L>, seed: number, loadouts: readonly [L, L], log: readonly C[], at: number): S {
  const state = rules.start(seed, loadouts);
  for (const cmd of log) {
    if (cmd.at > at) break;
    rules.apply(state, cmd);
  }
  rules.advance(state, at);
  return state;
}

// ---- Timing a live match ---------------------------------------------------------------------------

/** From "found" to the first frame of play: the count-in. */
export const COUNT_IN_MS = 3_500;
/**
 * Nothing is played during the count-in, but a player may give the match up in it. That is filed at the
 * match's first moment, so the key that gives up is never a key that does nothing.
 */
export const WALK_OFF_AT = 1;
/**
 * How far behind the server's clock a command may say it happened. A tap is stamped by the page that
 * made it, so a slow connection does not turn a hit into a miss; a command older than this is moved
 * up to it. ponytail: this is also how much reaction time a tampered page can claim. Tighten it, or
 * measure each connection's delay, if that ever shows up in results.
 */
export const MAX_LAG_MS = 400;
/** The server calls a result this long after it happened, so a command still on its way is counted. */
export const VERDICT_GRACE_MS = MAX_LAG_MS + 150;
/**
 * A player whose page is gone this long gives the match up. It is for what a page cannot stop: a call, the
 * home bar, a lost signal. The page counts it down while it gets its connection back, so both sides read it here.
 */
export const AWAY_MS = 10_000;
/** A page asks the server the time this often while its socket is open, which is also how each side knows the other is there. */
export const PING_MS = 2_000;
/**
 * Nothing said, or nothing answered, for this long: the other side is gone without having hung up (a phone
 * put away, a signal lost), and is treated as gone since its last word. Two pings and a second over.
 */
export const SILENT_MS = 2 * PING_MS + 1_000;

/** The time a command is filed at: its own, held inside what the server can vouch for. */
export function fileAt(claimed: number, now: number, last: number): number {
  return Math.max(last, Math.min(now, Math.max(now - MAX_LAG_MS, Math.round(claimed))));
}

// ---- Ratings and lobbies ---------------------------------------------------------------------------

export const START_RATING = 1000;
export const MIN_RATING = 100;
/** How far one match between two students moves a rating at most. Against the computer, half. */
export const K_PLAYER = 32;
export const K_COMPUTER = 16;

/** `mine` after a match against `theirs`: 1 a win, 0.5 a draw, 0 a loss (Elo). */
export function rated(mine: number, theirs: number, score: 0 | 0.5 | 1, k: number): number {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400));
  return Math.max(MIN_RATING, Math.round(mine + k * (score - expected)));
}

export const scoreFor = (winner: Seat | null, seat: Seat): 0 | 0.5 | 1 => (winner === null ? 0.5 : winner === seat ? 1 : 0);

/** One player's standing in one game. */
export interface Standing {
  readonly rating: number;
  readonly played: number;
  readonly won: number;
  readonly lost: number;
  /** Wins in a row now, against anyone. */
  readonly streak: number;
  /** Results in a row against the computer: 3 is three wins, -2 is two losses. A draw ends either run. */
  readonly computerStreak: number;
  /** The month the rating belongs to, as `2027-02`. Null: from before there were seasons. */
  readonly season: string | null;
  /** The best rating of that month. */
  readonly peak: number;
  /** The best rating of the last month they played in before it. Null: there was none. */
  readonly lastPeak: number | null;
}

export const NEW_STANDING: Standing = { rating: START_RATING, played: 0, won: 0, lost: 0, streak: 0, computerStreak: 0, season: null, peak: START_RATING, lastPeak: null };

/** A standing after one more match against an opponent rated `theirs`. A casual match leaves the rating alone. */
export function standingAfter(before: Standing, theirs: number, score: 0 | 0.5 | 1, computer: boolean, casual = false): Standing {
  const run = before.computerStreak;
  const rating = casual ? before.rating : rated(before.rating, theirs, score, computer ? K_COMPUTER : K_PLAYER);
  return {
    ...before,
    rating,
    peak: Math.max(before.peak, rating),
    played: before.played + 1,
    won: before.won + (score === 1 ? 1 : 0),
    lost: before.lost + (score === 0 ? 1 : 0),
    streak: score === 1 ? before.streak + 1 : 0,
    computerStreak: !computer ? run : score === 1 ? Math.max(0, run) + 1 : score === 0 ? Math.min(0, run) - 1 : 0,
  };
}

// ---- Seasons ---------------------------------------------------------------------------------------
// A season is a calendar month on the campus's clock. A new one takes half of whatever a rating has over
// the start, so the top is climbed again and nobody begins at nothing.

/** The season a campus day (`2027-02-14`) is in. */
export const seasonOf = (day: string): string => day.slice(0, 7);

/** A standing as it is in `season`: one from an earlier month is brought forward, once, however long ago it was. */
export function inSeason(s: Standing, season: string): Standing {
  if (s.season === season) return s;
  if (s.season === null) return { ...s, season, peak: Math.max(s.peak, s.rating) };
  const rating = s.rating > START_RATING ? START_RATING + Math.round((s.rating - START_RATING) / 2) : s.rating;
  return { ...s, rating, season, peak: rating, lastPeak: s.peak };
}

export interface Tier {
  readonly id: string;
  readonly name: string;
  /** The lowest rating in it. */
  readonly from: number;
}

/** The lobbies, lowest first. A player is in the highest one their rating has reached. */
export const TIERS: readonly Tier[] = [
  { id: 'freshman', name: 'Freshman', from: 0 },
  { id: 'sophomore', name: 'Sophomore', from: 1100 },
  { id: 'junior', name: 'Junior', from: 1250 },
  { id: 'senior', name: 'Senior', from: 1400 },
  { id: 'super', name: 'Super Senior', from: 1600 },
];

export function tierOf(rating: number): Tier {
  return TIERS.findLast((t) => rating >= t.from) ?? (TIERS[0] as Tier);
}

/** The next lobby up and how far away it is, or null at the top. */
export function nextTier(rating: number): { readonly tier: Tier; readonly away: number } | null {
  const tier = TIERS.find((t) => t.from > rating);
  return tier ? { tier, away: tier.from - rating } : null;
}

// ---- Who meets whom --------------------------------------------------------------------------------

export interface Waiting {
  readonly id: string;
  readonly rating: number;
  /** When they started waiting, on the server's clock. */
  readonly since: number;
}

/** The computer takes the other seat after this long with nobody to meet. */
export const COMPUTER_AFTER_MS = 6_000;
/** Casual and ranked players meet their own kind first, and each other once both have waited this long. */
export const MIX_AFTER_MS = 3_000;
/** The rating gap two players may meet across: close at first, wider the longer one has waited. */
export const reach = (waitedMs: number): number => 80 + Math.floor(Math.max(0, waitedMs) / 1000) * 60;

/**
 * Who `me` meets now: the waiting player nearest in rating that both would accept (each one's reach
 * grows with their own wait), the longest-waiting first on a tie. Null: keep waiting.
 */
export function meet<W extends Waiting>(me: W, others: readonly W[], now: number): W | null {
  let best: W | null = null;
  for (const them of others) {
    if (them.id === me.id) continue;
    const gap = Math.abs(them.rating - me.rating);
    if (gap > reach(now - me.since) || gap > reach(now - them.since)) continue;
    const bestGap = best === null ? Infinity : Math.abs(best.rating - me.rating);
    if (gap < bestGap || (gap === bestGap && best !== null && them.since < best.since)) best = them;
  }
  return best;
}

// ---- Again -----------------------------------------------------------------------------------------

/** A set is the same two again until one has won this many. */
export const SET_WINS = 2;
/** How long "Rematch" stands after a result. */
export const REMATCH_MS = 20_000;
export type SetWins = readonly [number, number];
export const NO_WINS: SetWins = [0, 0];
export const setAfter = (wins: SetWins, winner: Seat | null): SetWins => [wins[0] + (winner === 0 ? 1 : 0), wins[1] + (winner === 1 ? 1 : 0)];
/** Who has taken the set, or null while it is open. */
export const setWinner = (wins: SetWins): Seat | null => (wins[0] >= SET_WINS ? 0 : wins[1] >= SET_WINS ? 1 : null);

// ---- The computer ----------------------------------------------------------------------------------
//
// The computer is always shown as the computer (ADR-0047). It plays at about the player's own level,
// a little under it after losses in a row, and it eases off or bears down during a match so the end is
// close. None of this touches a match between two students.

export const MIN_SKILL = 0.06;
export const MAX_SKILL = 0.97;
const clampSkill = (s: number): number => Math.max(MIN_SKILL, Math.min(MAX_SKILL, s));

/** A rating as a skill from 0 to 1, and back: the computer at skill `s` plays like a `ratingOf(s)` player. */
export const skillOf = (rating: number): number => clampSkill((rating - 600) / 1200);
export const ratingOf = (skill: number): number => Math.round(600 + 1200 * skill);

/** A first match is against this: slow enough that the rules can be learned by playing. */
export const FIRST_MATCH_SKILL = 0.12;

/** How strong the computer starts a match against this player. */
export function computerSkill(record: Pick<Standing, 'rating' | 'played' | 'computerStreak'>): number {
  if (record.played === 0) return FIRST_MATCH_SKILL;
  const base = skillOf(record.rating);
  const s = record.computerStreak;
  // Two losses in a row: a step easier, and another for each loss after, to a floor.
  if (s <= -2) return clampSkill(base - Math.min(0.25, 0.1 + 0.05 * (-s - 2)));
  // Three wins in a row: a step harder.
  if (s >= 3) return clampSkill(base + Math.min(0.12, 0.06 + 0.02 * (s - 3)));
  return base;
}

/**
 * The computer's skill at one moment of a match. `lead` is how far ahead it is, from -1 to 1: ahead,
 * it eases off; behind, it bears down. Half the lead comes off, so a match stays a match.
 */
export const leaned = (skill: number, lead: number): number => clampSkill(skill - 0.5 * Math.max(-1, Math.min(1, lead)));

// ---- The wire --------------------------------------------------------------------------------------

/** One side of a match as both pages show it. */
export interface DuelSide {
  /** Null for the computer. */
  readonly card: PlayerCard | null;
  /** True for the computer. A page always says so. */
  readonly computer: boolean;
  readonly rating: number;
  readonly tier: string;
  /** This side plays for no rank. */
  readonly casual: boolean;
}

/** How a match ended, for one player. */
export interface DuelEnd {
  readonly outcome: Outcome;
  /** The player's rating before and after, when the match was rated. */
  readonly rating: { readonly before: number; readonly after: number } | null;
}
export interface DuelResult extends DuelEnd {
  /** The set with this match in it. */
  readonly wins: SetWins;
  /** Until when the same two can go again, on the server's clock. Null: the set is over, or somebody left. */
  readonly rematchUntil: number | null;
}

/** Page to server. `c` is the game's own command without its seat and time. */
export type ClientMsg =
  | { readonly t: 'ping'; readonly c: number }
  | { readonly t: 'queue'; readonly loadout?: unknown; readonly computer?: boolean; readonly casual?: boolean }
  | { readonly t: 'rematch' }
  | { readonly t: 'leave' }
  | { readonly t: 'cmd'; readonly n: number; readonly at: number; readonly c: unknown };

/** Server to page. `C` is the game's command, `L` its loadout. */
export type ServerMsg<C = unknown, L = unknown> =
  | { readonly t: 'pong'; readonly c: number; readonly s: number }
  | { readonly t: 'idle' }
  | { readonly t: 'queued'; readonly since: number; readonly computerAt: number }
  | {
      readonly t: 'match';
      readonly id: string;
      readonly seat: Seat;
      readonly seed: number;
      readonly loadouts: readonly [L, L];
      readonly sides: readonly [DuelSide, DuelSide];
      /** The set as it stood before this match. */
      readonly wins: SetWins;
      /** When play starts, on the server's clock. */
      readonly startsAt: number;
      /** The server's clock as this was sent: a page that has just opened has no other way to know the time yet. */
      readonly now: number;
      /** Everything accepted so far (a page that joins late or comes back). */
      readonly log: readonly C[];
    }
  /** The other seat's command, accepted. */
  | { readonly t: 'cmd'; readonly c: C }
  /** Your command `n`: filed as `c`, or refused (null). */
  | { readonly t: 'ack'; readonly n: number; readonly c: C | null }
  | ({ readonly t: 'over' } & DuelResult)
  /**
   * A match that ended with no page of this player's there to hear it: what became of it, said once, to the
   * next page that opens. `away`: it was given up for this seat because its page stayed gone `AWAY_MS`, which
   * a page says in other words than a match the player gave up by their own key.
   */
  | ({ readonly t: 'missed'; readonly seat: Seat; readonly away: boolean } & DuelEnd)
  /** About going again: the other player asked for it, or there is nobody to go again with. */
  | { readonly t: 'rematch'; readonly is: 'asked' | 'gone' }
  | { readonly t: 'error'; readonly code: 'closed' | 'busy' | 'bad' | 'slow' };

/** What `GET /api/v1/duels/:game` answers. */
export interface DuelHome {
  /** False: the game is not open on this campus. */
  readonly open: boolean;
  /** The campus's own color, for whatever in the game wears it. Null: the campus has none on file. */
  readonly color: string | null;
  readonly rating: number;
  readonly tier: string;
  readonly next: { readonly tier: string; readonly away: number } | null;
  readonly played: number;
  readonly won: number;
  readonly lost: number;
  /** Wins in a row now, against anyone. */
  readonly streak: number;
  /** The lobby they reached in the last month they played before this one, or null. */
  readonly lastTier: string | null;
  /** When this month's season ends. */
  readonly seasonEnds: string;
  /** What is different today, in the game's own word, or null: a first match is always the plain game. */
  readonly today: string | null;
}
