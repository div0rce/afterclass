// @quad/core — RPS: one match as a pure, deterministic state machine (docs/RPS.md §2-§3).
//
// A match is its command log. `apply` takes a state and one command (each carries the server time it
// arrived) and returns the next state and a verdict; `replay` folds a log from the start. Nothing here
// reads a clock, a random source or the network, so the same log always gives the same match, on any
// server, at any later time. Deadlines are part of the state and fall due when a later command's time
// passes them: a timeout is decided by the clock in the log, never by when a sweep happened to run.
//
// Commit-reveal: a player first sends only a hash of their move (`commitText` below, hashed with
// SHA-256 by the caller), and sends the move itself once both hashes are in. Until both are in, the
// server holds nothing that names a move, so no client can be shown the other's move first, and no
// player can change theirs after seeing anything. The hash binds the match, the round and the seat,
// so copying the other player's hash is useless: it can never be revealed from the other seat.
//
// The hash function is passed in (`Digest`), so this stays pure and runs in the browser too.
import { report, settle, type BracketMatch } from '../platform/bracket.js';

export type Move = 'rock' | 'paper' | 'scissors';
export const MOVES: readonly Move[] = ['rock', 'paper', 'scissors'];
export type Seat = 0 | 1;

export const isMove = (raw: unknown): raw is Move => raw === 'rock' || raw === 'paper' || raw === 'scissors';
/** True when `a` beats `b`. */
export const beats = (a: Move, b: Move): boolean => (a === 'rock' && b === 'scissors') || (a === 'paper' && b === 'rock') || (a === 'scissors' && b === 'paper');

export interface MatchConfig {
  /** Rounds to win the match: first to `ceil(bestOf / 2)`. Odd. */
  readonly bestOf: number;
  /** Time to send a commitment, from the moment the round opens. */
  readonly commitMs: number;
  /** Time to reveal, from the moment both commitments are in. */
  readonly revealMs: number;
  /** Rounds played (draws and void rounds included) before the match is decided on what stands. */
  readonly maxRounds: number;
  /** Missed deadlines that forfeit the match. */
  readonly strikeLimit: number;
}

export const DEFAULT_MATCH: MatchConfig = { bestOf: 3, commitMs: 20_000, revealMs: 10_000, maxRounds: 9, strikeLimit: 2 };

/** SHA-256 of a string, as 64 lowercase hex characters. The API passes node:crypto, the browser crypto.subtle. */
export type Digest = (text: string) => string;

/** A salt is 16-128 URL-safe characters the client picked at random. */
export const isSalt = (raw: unknown): raw is string => typeof raw === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(raw);
export const isCommit = (raw: unknown): raw is string => typeof raw === 'string' && /^[0-9a-f]{64}$/.test(raw);

/** What is hashed to commit to a move. Round counts from 1. */
export const commitText = (matchId: string, round: number, seat: Seat, move: Move, salt: string): string => `rps:${matchId}:${round}:${seat}:${move}:${salt}`;

export type MatchCmd =
  | { readonly t: 'commit'; readonly seat: Seat; readonly round: number; readonly commit: string; readonly at: number }
  | { readonly t: 'reveal'; readonly seat: Seat; readonly round: number; readonly move: Move; readonly salt: string; readonly at: number }
  | { readonly t: 'forfeit'; readonly seat: Seat; readonly at: number }
  | { readonly t: 'tick'; readonly at: number };

/**
 * `ok`: applied. `idle`: a tick with nothing due. The rest are refusals that change nothing but the
 * deadlines that fell due before the command's time: `done` (the match is over), `phase` (not the
 * time for that), `stale` (for a round that is not the current one), `already` (sent once already),
 * `bad_commit` (not a hash), `bad_reveal` (the move and salt do not hash to the commitment).
 */
export type Verdict = 'ok' | 'idle' | 'done' | 'phase' | 'stale' | 'already' | 'bad_commit' | 'bad_reveal';

/** `play`: both revealed and one won. `draw`: same move. `timeout`: one seat missed the deadline. `void`: both did. */
export interface RoundRecord {
  readonly moves: readonly [Move | null, Move | null];
  readonly winner: Seat | null;
  readonly by: 'play' | 'draw' | 'timeout' | 'void';
  readonly at: number;
}

/** `won`: first to the rounds needed. `forfeit`: a player gave up. `strikes`: too many missed deadlines. `cap`: out of rounds. */
export type EndReason = 'won' | 'forfeit' | 'strikes' | 'cap';

export type Pair<T> = readonly [T, T];

export interface MatchState {
  readonly id: string;
  readonly config: MatchConfig;
  readonly startedAt: number;
  readonly phase: 'commit' | 'reveal' | 'done';
  /** When the current phase times out; null once the match is done. */
  readonly deadline: number | null;
  /** The latest time any command carried: time never runs backwards inside a match. */
  readonly clock: number;
  readonly commits: Pair<string | null>;
  readonly reveals: Pair<Move | null>;
  readonly wins: Pair<number>;
  readonly strikes: Pair<number>;
  readonly rounds: readonly RoundRecord[];
  /** Null while playing, and when both players went out (strikes on both sides). */
  readonly winner: Seat | null;
  readonly reason: EndReason | null;
  readonly endedAt: number | null;
}

const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);
const set = <T>(pair: Pair<T>, seat: Seat, value: T): Pair<T> => (seat === 0 ? [value, pair[1]] : [pair[0], value]);
export const needed = (config: MatchConfig): number => Math.ceil(config.bestOf / 2);

/** A config a match may be started with: odd best-of up to 9, positive times, room for the rounds. */
export function validConfig(c: MatchConfig): boolean {
  return (
    Number.isInteger(c.bestOf) && c.bestOf >= 1 && c.bestOf <= 9 && c.bestOf % 2 === 1 &&
    Number.isInteger(c.commitMs) && c.commitMs >= 1_000 && Number.isInteger(c.revealMs) && c.revealMs >= 1_000 &&
    Number.isInteger(c.maxRounds) && c.maxRounds >= c.bestOf && c.maxRounds <= 50 &&
    Number.isInteger(c.strikeLimit) && c.strikeLimit >= 1
  );
}

export function startMatch(id: string, config: MatchConfig, at: number): MatchState {
  return {
    id, config, startedAt: at, phase: 'commit', deadline: at + config.commitMs, clock: at,
    commits: [null, null], reveals: [null, null], wins: [0, 0], strikes: [0, 0], rounds: [], winner: null, reason: null, endedAt: null,
  };
}

/** The round being played now, counted from 1. */
export const roundOf = (s: MatchState): number => s.rounds.length + 1;

function finish(s: MatchState, winner: Seat | null, reason: EndReason, at: number): MatchState {
  return { ...s, phase: 'done', deadline: null, winner, reason, endedAt: at };
}

/** Close the current round, then decide whether the match is over or the next round opens. */
function closeRound(s: MatchState, record: RoundRecord): MatchState {
  const rounds = [...s.rounds, record];
  let wins = s.wins;
  if (record.winner !== null) wins = set(wins, record.winner, wins[record.winner] + 1);
  let strikes = s.strikes;
  if (record.by === 'timeout' && record.winner !== null) strikes = set(strikes, other(record.winner), strikes[other(record.winner)] + 1);
  if (record.by === 'void') strikes = [strikes[0] + 1, strikes[1] + 1];
  const next: MatchState = { ...s, rounds, wins, strikes, commits: [null, null], reveals: [null, null] };
  const need = needed(s.config);
  if (wins[0] >= need) return finish(next, 0, 'won', record.at);
  if (wins[1] >= need) return finish(next, 1, 'won', record.at);
  const [outA, outB] = [strikes[0] >= s.config.strikeLimit, strikes[1] >= s.config.strikeLimit];
  if (outA || outB) return finish(next, outA && outB ? null : outA ? 1 : 0, 'strikes', record.at);
  if (rounds.length >= s.config.maxRounds) {
    // Out of rounds: more rounds won, then fewer strikes, then the higher seed (seat 0).
    const lead: Seat = wins[0] !== wins[1] ? (wins[0] > wins[1] ? 0 : 1) : strikes[0] !== strikes[1] ? (strikes[0] < strikes[1] ? 0 : 1) : 0;
    return finish(next, lead, 'cap', record.at);
  }
  return { ...next, phase: 'commit', deadline: record.at + s.config.commitMs };
}

/** Every deadline at or before `at`, in order. A deadline that is reached has passed: a command at that instant is late. */
function due(s: MatchState, at: number): MatchState {
  let cur = s;
  while (cur.phase !== 'done' && cur.deadline !== null && cur.deadline <= at) {
    const when = cur.deadline;
    const missed: Pair<boolean> = cur.phase === 'commit' ? [cur.commits[0] === null, cur.commits[1] === null] : [cur.reveals[0] === null, cur.reveals[1] === null];
    const moves: Pair<Move | null> = [cur.reveals[0], cur.reveals[1]];
    cur = missed[0] && missed[1]
      ? closeRound(cur, { moves, winner: null, by: 'void', at: when })
      : closeRound(cur, { moves, winner: missed[0] ? 1 : 0, by: 'timeout', at: when });
  }
  return cur;
}

export interface Applied {
  readonly state: MatchState;
  readonly verdict: Verdict;
  /** What to append to the stored log: the command when applied, a tick when only deadlines moved, else nothing. */
  readonly log: MatchCmd | null;
}

/** One command. Pure: the input state is never changed. */
export function apply(state: MatchState, cmd: MatchCmd, digest: Digest): Applied {
  const at = Math.max(cmd.at, state.clock);
  const settled = { ...due(state, at), clock: at };
  const moved = settled.rounds.length !== state.rounds.length || settled.phase !== state.phase;
  const refuse = (verdict: Verdict): Applied => ({ state: settled, verdict, log: moved ? { t: 'tick', at } : null });
  const ok = (next: MatchState): Applied => ({ state: next, verdict: 'ok', log: cmd.at === at ? cmd : { ...cmd, at } });
  if (cmd.t === 'tick') return moved ? ok(settled) : { state: settled, verdict: 'idle', log: null };
  if (settled.phase === 'done') return refuse('done');
  if (cmd.t === 'forfeit') return ok(finish(settled, other(cmd.seat), 'forfeit', at));
  if (cmd.round !== roundOf(settled)) return refuse('stale');
  if (cmd.t === 'commit') {
    if (settled.phase !== 'commit') return refuse('phase');
    if (settled.commits[cmd.seat] !== null) return refuse('already');
    if (!isCommit(cmd.commit)) return refuse('bad_commit');
    const commits = set(settled.commits, cmd.seat, cmd.commit);
    const both = commits[0] !== null && commits[1] !== null;
    return ok({ ...settled, commits, ...(both ? { phase: 'reveal' as const, deadline: at + settled.config.revealMs } : {}) });
  }
  if (settled.phase !== 'reveal') return refuse('phase');
  if (settled.reveals[cmd.seat] !== null) return refuse('already');
  if (!isMove(cmd.move) || !isSalt(cmd.salt) || digest(commitText(settled.id, roundOf(settled), cmd.seat, cmd.move, cmd.salt)) !== settled.commits[cmd.seat]) return refuse('bad_reveal');
  const reveals = set(settled.reveals, cmd.seat, cmd.move);
  const [a, b] = reveals;
  if (a === null || b === null) return ok({ ...settled, reveals });
  const winner: Seat | null = a === b ? null : beats(a, b) ? 0 : 1;
  return ok(closeRound({ ...settled, reveals }, { moves: [a, b], winner, by: winner === null ? 'draw' : 'play', at }));
}

/** A match from its start and its stored log. The same log gives the same match, every time. */
export function replay(id: string, config: MatchConfig, startedAt: number, log: readonly MatchCmd[], digest: Digest): MatchState {
  let s = startMatch(id, config, startedAt);
  for (const cmd of log) s = apply(s, cmd, digest).state;
  return s;
}

/** The match as of `now`: deadlines already past are applied, as the next command would apply them. */
export const asOf = (s: MatchState, now: number, digest: Digest): MatchState => apply(s, { t: 'tick', at: now }, digest).state;

// ---- The bracket -----------------------------------------------------------------------------------

/**
 * A finished match moves its bracket on. A winner goes through as a reported result (by `rps`); a match
 * nobody won (both players struck out) puts both out, and whoever they would have met walks over.
 */
export function advance(bracket: readonly BracketMatch[], out: readonly string[], r: { readonly round: number; readonly slot: number; readonly winner: string | null; readonly at: Date }): { bracket: BracketMatch[]; out: string[] } {
  const match = bracket.find((m) => m.round === r.round && m.slot === r.slot);
  if (!match || match.status !== 'ready') throw new Error(`rps: match ${r.round}:${r.slot} is not ready`);
  if (r.winner === null) {
    const gone = [...new Set([...out, ...[match.entryAId, match.entryBId].filter((e): e is string => e !== null)])];
    return { bracket: settle(bracket, new Set(gone)), out: gone };
  }
  const next = report(bracket, new Set(out), { round: r.round, slot: r.slot, winner: r.winner, by: 'rps', at: r.at });
  if (typeof next === 'string') throw new Error(`rps: result for ${r.round}:${r.slot} refused (${next})`);
  return { bracket: next, out: [...out] };
}

/** Entrants who can no longer win: they lost a match, or are out. */
export function eliminated(bracket: readonly BracketMatch[], out: readonly string[]): Set<string> {
  const gone = new Set(out);
  for (const m of bracket) {
    if (m.status !== 'decided') continue;
    for (const e of [m.entryAId, m.entryBId]) if (e !== null && e !== m.winnerEntryId) gone.add(e);
  }
  return gone;
}

/** The bracket's champion, once the final is decided. */
export function champion(bracket: readonly BracketMatch[]): string | null {
  const last = Math.max(0, ...bracket.map((m) => m.round));
  const final = bracket.find((m) => m.round === last);
  return final?.status === 'decided' ? final.winnerEntryId : null;
}

// ---- What players see ------------------------------------------------------------------------------

/**
 * A match as anyone may see it. Commitments are shown only as "in"; a move is shown once its round is
 * closed, except a seat's own reveal to that seat. Nothing here tells anyone what the other side picked
 * before the round ends.
 */
export interface MatchView {
  readonly id: string;
  readonly round: number;
  readonly bestOf: number;
  readonly phase: MatchState['phase'];
  readonly deadline: string | null;
  readonly committed: Pair<boolean>;
  readonly revealed: Pair<boolean>;
  readonly wins: Pair<number>;
  readonly strikes: Pair<number>;
  readonly rounds: readonly RoundRecord[];
  readonly winner: Seat | null;
  readonly reason: EndReason | null;
  /** Your own move this round, when you have revealed it (seated viewers only). */
  readonly yourMove?: Move;
}

export function view(s: MatchState, seat: Seat | null): MatchView {
  const mine = seat === null ? null : s.reveals[seat];
  return {
    id: s.id,
    round: roundOf(s),
    bestOf: s.config.bestOf,
    phase: s.phase,
    deadline: s.deadline === null ? null : new Date(s.deadline).toISOString(),
    committed: [s.commits[0] !== null, s.commits[1] !== null],
    revealed: [s.reveals[0] !== null, s.reveals[1] !== null],
    wins: s.wins,
    strikes: s.strikes,
    rounds: s.rounds,
    winner: s.winner,
    reason: s.reason,
    ...(mine ? { yourMove: mine } : {}),
  };
}

// ---- REST shapes -----------------------------------------------------------------------------------

export type TournamentStatus = 'open' | 'live' | 'done';

export interface RpsSide {
  readonly userId: string;
  readonly handle: string;
  readonly seed: number;
}

/** One bracket slot. `match` is the played match, once it has started. */
export interface RpsBracketSlot {
  readonly round: number;
  readonly slot: number;
  readonly a: RpsSide | null;
  readonly b: RpsSide | null;
  readonly status: string;
  readonly winner: string | null;
  readonly matchId: string | null;
}

export interface RpsTournamentSummary {
  readonly id: string;
  readonly status: TournamentStatus;
  readonly bestOf: number;
  readonly entrants: number;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly joined: boolean;
}

/** Where the signed-in player stands in a tournament. `spectating`: out, or never in; watching. */
export type RpsStanding = 'entered' | 'playing' | 'waiting' | 'spectating' | 'champion';

export interface RpsLiveMatch {
  readonly match: MatchView;
  readonly a: RpsSide;
  readonly b: RpsSide;
  readonly round: number;
  readonly slot: number;
  /** Whether predictions are still taken: until the first round is closed. */
  readonly predictable: boolean;
}

export interface RpsTournamentView extends RpsTournamentSummary {
  readonly rounds: number;
  readonly bracket: readonly RpsBracketSlot[];
  readonly standing: RpsStanding;
  /** Your seat and match, while you are in one. */
  readonly mine: { readonly seat: Seat; readonly live: RpsLiveMatch } | null;
  /** Every match being played now. */
  readonly live: readonly RpsLiveMatch[];
  /** Your predictions in this tournament: match id → the seat you picked. */
  readonly predictions: Readonly<Record<string, Seat>>;
}

/**
 * Prediction points have no value (ADR-0027): one per correct prediction, counted from the predictions
 * themselves. They cannot be spent, sent, bought or cashed, and nothing reads them but this display.
 */
export interface PredictionRecord {
  readonly points: number;
  readonly correct: number;
  /** Predictions whose match has a winner. */
  readonly settled: number;
  /** Per tournament, newest first. */
  readonly history: ReadonlyArray<{ readonly tournamentId: string; readonly at: string; readonly correct: number; readonly settled: number }>;
}

export interface RpsHome {
  /** False until RPS is released on this campus (its game registry entry is enabled). */
  readonly open: boolean;
  readonly tournaments: readonly RpsTournamentSummary[];
  readonly predictions: PredictionRecord;
}

/** One frame of the live stream (docs/RPS.md §5). */
export type RpsFrame =
  | { readonly type: 'hello'; readonly standing: RpsStanding }
  | { readonly type: 'match'; readonly live: RpsLiveMatch }
  | { readonly type: 'bracket'; readonly bracket: readonly RpsBracketSlot[]; readonly status: TournamentStatus }
  /** Sent to a player the moment they are knocked out: every match still being played. */
  | { readonly type: 'spectate'; readonly live: readonly RpsLiveMatch[] };
