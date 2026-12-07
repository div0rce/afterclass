// @quad/core — Avalanche, Afterclass's mancala (docs/AVALANCHE.md). A clean-room TypeScript port of the
// rules and the one-turn solver in the owner's Mancala-Solver (Java). Pure and deterministic: the web
// page, the practice bot and the API's replay of a Daily Chain all run this same code, so the score the
// server stores is the score the board showed.
//
// The board is 14 cups, numbered as in the source:
//
//        13 12 11 10  9  8          side 1 (top), its store is cup 0
//     0                     7
//         1  2  3  4  5  6          side 0 (bottom), its store is cup 7
//
// Stones travel up the numbers (1 → 6 → 7 → 8 → 13 → 0 → 1), skipping the other side's store.
// A player names a pit by its number on their own side, 1 to 6 (cups 1–6 for side 0, 8–13 for side 1).
import type { PlayerCard } from '../platform/index.js';

export type Side = 0 | 1;
export type Board = readonly number[];

export const CUPS = 14;
export const PITS = 6;
/** Each side's store: side 0 banks in cup 7, side 1 in cup 0. */
export const STORE: readonly [number, number] = [7, 0];

/** The cup a side's pit (1–6) is. */
export const cupOf = (side: Side, pit: number): number => (side === 0 ? pit : pit + 7);

/** The standard opening: four stones in every pit, stores empty. */
export function openingBoard(): number[] {
  return [0, 4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4];
}

/** Stones left in a side's pits. */
export function sideStones(board: Board, side: Side): number {
  let n = 0;
  for (let pit = 1; pit <= PITS; pit += 1) n += board[cupOf(side, pit)] ?? 0;
  return n;
}

/** The pits (1–6) a side may pick: any with stones in it. */
export function legalPits(board: Board, side: Side): number[] {
  const out: number[] = [];
  for (let pit = 1; pit <= PITS; pit += 1) if ((board[cupOf(side, pit)] ?? 0) > 0) out.push(pit);
  return out;
}

export interface Sowing {
  readonly board: number[];
  /** The last stone fell in the player's own store: they pick again. */
  readonly again: boolean;
  /** Every cup a stone was dropped in, in order (for the page's animation). */
  readonly path: readonly number[];
}

/**
 * One pick: lift every stone in the pit and drop one in each cup after it, skipping the other side's
 * store. Where the last stone lands decides what happens next (the avalanche rule):
 * - the player's own store: the turn goes on (`again`);
 * - a pit that already had stones: lift them all and keep sowing from there;
 * - an empty pit: the turn is over.
 * It always ends: the sowing only moves forward, and each lap drops a stone in the player's store.
 */
export function sow(board: Board, side: Side, pit: number): Sowing {
  const b = [...board];
  const path: number[] = [];
  const skip = STORE[side === 0 ? 1 : 0];
  let at = cupOf(side, pit);
  for (;;) {
    let hand = b[at] ?? 0;
    b[at] = 0;
    while (hand > 0) {
      at = (at + 1) % CUPS;
      if (at === skip) continue;
      b[at] = (b[at] ?? 0) + 1;
      path.push(at);
      hand -= 1;
    }
    if (at === STORE[side]) return { board: b, again: true, path };
    if (b[at] === 1) return { board: b, again: false, path };
  }
}

// ---- The two-player game (practice against the bot) ----

export interface Game {
  readonly board: readonly number[];
  readonly toMove: Side;
  readonly over: boolean;
}

export function newGame(): Game {
  return { board: openingBoard(), toMove: 0, over: false };
}

/**
 * A move in the two-player game. The source's game ends the moment either side's pits are empty; here
 * each side then banks what is left on its own side (standard mancala scoring), so every stone is
 * counted and the totals always add up to 48.
 */
export function move(game: Game, pit: number): Game & { readonly path: readonly number[]; readonly again: boolean } {
  if (game.over) throw new RangeError('The game is over.');
  if (!legalPits(game.board, game.toMove).includes(pit)) throw new RangeError(`Pit ${pit} is empty or not a pit.`);
  const s = sow(game.board, game.toMove, pit);
  if (sideStones(s.board, 0) === 0 || sideStones(s.board, 1) === 0) {
    const b = s.board;
    for (const side of [0, 1] as const) {
      for (let p = 1; p <= PITS; p += 1) {
        const cup = cupOf(side, p);
        b[STORE[side]] = (b[STORE[side]] ?? 0) + (b[cup] ?? 0);
        b[cup] = 0;
      }
    }
    return { board: b, toMove: game.toMove, over: true, path: s.path, again: false };
  }
  return { board: s.board, toMove: s.again ? game.toMove : game.toMove === 0 ? 1 : 0, over: false, path: s.path, again: s.again };
}

export type Level = 'easy' | 'medium' | 'hard';
/** How many picks ahead the bot reads at each level. A free turn is a pick of its own. */
export const LEVEL_DEPTH: Readonly<Record<Level, number>> = { easy: 1, medium: 3, hard: 6 };

/** Store lead for `side`; a finished game counts far more than any lead on the way. */
function evaluate(game: Game, side: Side): number {
  const lead = (game.board[STORE[side]] ?? 0) - (game.board[STORE[side === 0 ? 1 : 0]] ?? 0);
  return game.over ? lead * 1000 : lead;
}

function search(game: Game, side: Side, depth: number, alpha: number, beta: number): number {
  if (depth === 0 || game.over) return evaluate(game, side);
  const mine = game.toMove === side;
  let best = mine ? -Infinity : Infinity;
  for (const pit of legalPits(game.board, game.toMove)) {
    const v = search(move(game, pit), side, depth - 1, alpha, beta);
    if (mine) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * The bot's pick for whoever is to move: minimax with alpha-beta over `LEVEL_DEPTH[level]` picks.
 * Deterministic: equal picks go to the lowest pit, so the same position always gets the same answer.
 */
export function botPick(game: Game, level: Level): number {
  const side = game.toMove;
  const depth = LEVEL_DEPTH[level];
  let bestPit = 0;
  let best = -Infinity;
  for (const pit of legalPits(game.board, side)) {
    const v = search(move(game, pit), side, depth - 1, best, Infinity);
    if (v > best) {
      best = v;
      bestPit = pit;
    }
  }
  if (bestPit === 0) throw new RangeError('No pit to pick.');
  return bestPit;
}

// ---- One turn: the source's solver, and the Daily Chain ----

export interface Turn {
  /** Stones in side 0's store when the turn ends. */
  readonly score: number;
  readonly picks: readonly number[];
}

/**
 * The best single turn for side 0 from this board: the picks that leave the most stones in its store
 * when the turn ends (the Mancala-Solver's search). Exhaustive, so the answer is the true optimum.
 * Among equal scores it keeps the first found, picking pits from 1 up, as the source does. A board
 * seen twice is solved once (the same stones reached by two orders of picks).
 */
const OVER_BUDGET = new RangeError('The search went past its budget.');

/**
 * As above; `budget` caps the positions searched and throws a RangeError past it, so a caller on a
 * request path can pass over a board that would take seconds.
 */
export function solveTurn(board: Board, budget = Infinity): Turn {
  const memo = new Map<string, Turn>();
  const go = (b: Board): Turn => {
    const key = b.join(',');
    const hit = memo.get(key);
    if (hit) return hit;
    if (memo.size >= budget) throw OVER_BUDGET;
    let best: Turn | null = null;
    for (const pit of legalPits(b, 0)) {
      const s = sow(b, 0, pit);
      const rest = s.again ? go(s.board) : { score: s.board[STORE[0]] ?? 0, picks: [] };
      if (!best || rest.score > best.score) best = { score: rest.score, picks: [pit, ...rest.picks] };
    }
    const out = best ?? { score: b[STORE[0]] ?? 0, picks: [] };
    memo.set(key, out);
    return out;
  };
  return go(board);
}

/** The fewest stones any complete turn from this board can bank. */
export function worstTurn(board: Board, budget = Infinity): number {
  const memo = new Map<string, number>();
  const go = (b: Board): number => {
    const key = b.join(',');
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    if (memo.size >= budget) throw OVER_BUDGET;
    let worst = Infinity;
    for (const pit of legalPits(b, 0)) {
      const s = sow(b, 0, pit);
      worst = Math.min(worst, s.again ? go(s.board) : (s.board[STORE[0]] ?? 0));
    }
    const out = worst === Infinity ? (b[STORE[0]] ?? 0) : worst;
    memo.set(key, out);
    return out;
  };
  return go(board);
}

/** FNV-1a: a stable 32-bit hash of a string. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** mulberry32: a small seeded generator, the same numbers on every machine. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ChainPuzzle {
  /** The campus day it belongs to, `YYYY-MM-DD`. */
  readonly day: string;
  readonly board: readonly number[];
  /** The most stones any turn can bank: the solver's optimum, the day's target. */
  readonly best: number;
  /** One line of picks that reaches `best`. */
  readonly solution: readonly number[];
}

/** A puzzle must need at least this many picks to solve, so the best line is a chain. */
export const CHAIN_MIN_PICKS = 3;
const CHAIN_TRIES = 64;
/** Positions one draw may search before it is passed over: the slowest kept draw stays in milliseconds. */
export const CHAIN_BUDGET = 20_000;

/**
 * The Daily Chain for a day: the same board for everyone, from a hash of the date. Each pit gets 1 to
 * 7 stones; a draw is kept when its best line takes at least `CHAIN_MIN_PICKS` picks and every
 * complete turn banks at least one stone (so every finished attempt counts as a play). A draw whose
 * search passes `CHAIN_BUDGET` is passed over too: the API builds the day on a request.
 */
export function chainPuzzle(day: string): ChainPuzzle {
  let last: ChainPuzzle | null = null;
  for (let k = 0; k < CHAIN_TRIES; k += 1) {
    const rnd = seeded(hash(`avalanche:${day}:${k}`));
    const board = Array.from({ length: CUPS }, (_, cup) => (cup === STORE[0] || cup === STORE[1] ? 0 : 1 + Math.floor(rnd() * 7)));
    let turn: Turn;
    try {
      turn = solveTurn(board, CHAIN_BUDGET);
      last = { day, board, best: turn.score, solution: turn.picks };
      if (turn.picks.length >= CHAIN_MIN_PICKS && worstTurn(board, CHAIN_BUDGET) >= 1) return last;
    } catch (err) {
      if (err !== OVER_BUDGET) throw err;
    }
  }
  // ponytail: never reached for any day the tests sweep; kept so a freak date still has a puzzle.
  if (last) return last;
  const board = openingBoard();
  const turn = solveTurn(board);
  return { day, board, best: turn.score, solution: turn.picks };
}

export interface ChainReplay {
  readonly board: readonly number[];
  readonly score: number;
  /** The turn has ended: the last pick fell in an empty pit, or side 0 has nothing left to pick. */
  readonly done: boolean;
}

/**
 * Replay picks on a Daily Chain board. Null when any pick is not allowed: not a whole number from 1
 * to 6, an empty pit, or a pick after the turn ended. This is how the server scores an attempt; it
 * never takes a score from the player.
 */
export function replayChain(start: Board, picks: readonly unknown[]): ChainReplay | null {
  let board: readonly number[] = start;
  let done = legalPits(board, 0).length === 0;
  for (const pit of picks) {
    if (done || typeof pit !== 'number' || !Number.isInteger(pit) || pit < 1 || pit > PITS || (board[cupOf(0, pit)] ?? 0) === 0) return null;
    const s = sow(board, 0, pit);
    board = s.board;
    done = !s.again || legalPits(board, 0).length === 0;
  }
  return { board, score: board[STORE[0]] ?? 0, done };
}

/**
 * The share text for a finished Daily Chain: no board and no picks, so it gives nothing away. One
 * square per pick (blue: it banked and went again; white: the last), then how close to the best.
 */
export function chainShareText(day: string, score: number, best: number, picks: number): string {
  const squares = picks > 0 ? `${'🟦'.repeat(Math.max(0, picks - 1))}⬜` : '';
  const filled = best > 0 ? Math.round((Math.min(score, best) / best) * 10) : 0;
  const bar = `${'🟩'.repeat(filled)}${'⬛'.repeat(10 - filled)}`;
  return `Avalanche Daily Chain ${day}\n${score}/${best} stones in ${picks} ${picks === 1 ? 'pick' : 'picks'}\n${squares}\n${bar}`;
}

// ---- What the API sends (GET /api/v1/avalanche/chain, POST /api/v1/avalanche/chain/picks) ----

export interface ChainAttempt {
  readonly picks: readonly number[];
  readonly score: number;
  readonly done: boolean;
}

export interface ChainRow {
  readonly rank: number;
  readonly score: number;
  readonly picks: number;
  readonly card: PlayerCard;
}

export interface ChainResponse {
  readonly day: string;
  /** When this puzzle is replaced: the next campus midnight. */
  readonly endsAt: string;
  readonly board: readonly number[];
  readonly best: number;
  /** Null until the player's first pick. */
  readonly attempt: ChainAttempt | null;
  /** The best line, only once the player's own attempt is done. */
  readonly solution?: readonly number[];
  /** Today's finished attempts on this campus, best first (ties share a rank). */
  readonly top: readonly ChainRow[];
  /** The player's own row once their attempt is done, wherever it ranks. */
  readonly you: ChainRow | null;
  /** How many players on this campus have finished today's puzzle. */
  readonly players: number;
}
