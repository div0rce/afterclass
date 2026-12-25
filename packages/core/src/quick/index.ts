// @quad/core — the quick match (docs/FEED.md §7.6): rock paper scissors played in a feed card.
//
// A player locks a hand of three throws. It is judged at once against the hand another player of
// the campus locked earlier, throw against throw. The other side is always a real player's stored
// hand: when no hand is there to meet, the player's own hand waits for the next player, and the
// result reaches them as news. Nothing here is live and nothing is a bot.
import type { PlayerCard } from '../platform/index.js';
import { beats, isMove, type Move } from '../rps/index.js';

/** Throws in one hand. */
export const HAND = 3;
/** Stored hands and matches are deleted after this many days (docs/PRIVACY.md §5). */
export const KEEP_DAYS = 90;

export type Hand = readonly [Move, Move, Move];
export const isHand = (raw: unknown): raw is Hand => Array.isArray(raw) && raw.length === HAND && raw.every(isMove);

const LETTER: Readonly<Record<Move, string>> = { rock: 'r', paper: 'p', scissors: 's' };
const MOVE: Readonly<Record<string, Move>> = { r: 'rock', p: 'paper', s: 'scissors' };
/** A hand as it is stored: one letter a throw, "rps". */
export const packHand = (hand: Hand): string => hand.map((m) => LETTER[m]).join('');
export function unpackHand(text: string): Hand | null {
  const moves = [...text].map((c) => MOVE[c]);
  return isHand(moves) ? moves : null;
}

export type Outcome = 'won' | 'lost' | 'drew';
export interface Score {
  /** Throws `mine` took. */
  readonly mine: number;
  /** Throws `theirs` took. */
  readonly theirs: number;
  readonly outcome: Outcome;
}

/** Throw against throw, in order. The hand that takes more throws wins; the same number is a draw. */
export function judge(mine: Hand, theirs: Hand): Score {
  let a = 0;
  let b = 0;
  for (let i = 0; i < HAND; i++) {
    const [m, t] = [mine[i] as Move, theirs[i] as Move];
    if (beats(m, t)) a++;
    else if (beats(t, m)) b++;
  }
  return { mine: a, theirs: b, outcome: a > b ? 'won' : a < b ? 'lost' : 'drew' };
}

/** The same match from the other side. */
export const flip = (outcome: Outcome): Outcome => (outcome === 'won' ? 'lost' : outcome === 'lost' ? 'won' : 'drew');

/** Hands a player may still lock today. Never below zero. */
export const handsLeft = (perDay: number, playedToday: number): number => Math.max(0, Math.floor(perDay) - playedToday);

/** POST /api/v1/quick */
/** GET /api/v1/quick */
export interface QuickHome {
  /** Quick matches are on. */
  readonly open: boolean;
  /** Hands the player may still lock today. */
  readonly left: number;
}

export interface QuickRequest {
  readonly moves: readonly Move[];
}

/** What came of one locked hand. `waiting`: no hand was there to meet, so this one waits for the next player. */
export type QuickResponse =
  | { readonly state: 'played'; readonly mine: Hand; readonly theirs: Hand; readonly opponent: PlayerCard; readonly score: Score; readonly left: number }
  | { readonly state: 'waiting'; readonly mine: Hand; readonly left: number };
