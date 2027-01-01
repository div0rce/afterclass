// A game for tests of party rooms (docs/PARTY.md §6): every player locks a number from 1 to 9 before a
// deadline, and the highest number wins. It has what a real game has: a secret (nobody sees another
// player's number until the end), a deadline, a refused move, a dropped player, and results.
import { party } from '@quad/core';

export const LOCK_MS = 20_000;

export interface HighState {
  readonly players: readonly string[];
  readonly locked: Readonly<Record<string, number>>;
  readonly endsAt: number;
  readonly over: boolean;
}

export interface HighView {
  readonly mine: number | null;
  readonly locked: readonly string[];
  readonly waiting: readonly string[];
  /** Everyone's number, once the game is over. */
  readonly shown: Readonly<Record<string, number>> | null;
}

const done = (s: HighState): HighState => (s.over || s.players.every((p) => s.locked[p] !== undefined) ? { ...s, over: true } : s);

export const high: party.PartyGame<HighState> = {
  id: 'high',
  minPlayers: 2,
  maxPlayers: 4,
  start: ({ players, at }) => ({ players, locked: {}, endsAt: at + LOCK_MS, over: false }),
  move(state, userId, move, at) {
    const n = (move as { n?: unknown } | null)?.n;
    if (state.over || at > state.endsAt || typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 9 || state.locked[userId] !== undefined) return null;
    return done({ ...state, locked: { ...state.locked, [userId]: n } });
  },
  tick: (state, at) => (!state.over && at >= state.endsAt ? { ...state, over: true } : state),
  drop: (state, userId) => done({ ...state, players: state.players.filter((p) => p !== userId) }),
  deadline: (state) => (state.over ? null : state.endsAt),
  view(state, viewer, name): HighView {
    const has = (p: string): boolean => state.locked[p] !== undefined;
    return {
      mine: viewer ? state.locked[viewer] ?? null : null,
      locked: state.players.filter(has).map(name),
      waiting: state.players.filter((p) => !has(p)).map(name),
      shown: state.over ? Object.fromEntries(state.players.map((p) => [name(p), state.locked[p] ?? 0])) : null,
    };
  },
  results: (state) => (state.over ? party.placed(state.players.map((userId) => ({ userId, score: state.locked[userId] ?? 0 }))) : null),
};

export const TEST_GAMES: party.GameTable = { high: high as party.PartyGame };
