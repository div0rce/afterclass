// @quad/core — party rooms (docs/PARTY.md): several phones in one place join one room and play together.
//
// Pure. A room is its members, its host and, while a game is on, that game's state. Every change is
// one command through `apply`, so the API, the tests and a replay all agree on what a room allows.
// A game plugs in through `PartyGame`: the room knows nothing about any game's rules, only that a
// game takes moves, has deadlines, shows each player their own view and ends with results.
//
// Nothing a player types is ever shown to the room (NON_GOALS.md NG-CHAT): a move is data a game
// defines, and a room shows handles, never names.
import * as character from '../character/index.js';
import type { PlayerCard } from '../platform/index.js';

import { due1159 } from './due.js';
import { firealarm } from './firealarm.js';
import { kitchen } from './kitchen.js';
import { noise } from './noise.js';
import { ontrial } from './ontrial.js';
import { passback } from './passback.js';
import { readroom } from './readroom.js';
import { snitch } from './snitch.js';
import { spacebus } from './spacebus.js';
import { wrongstop } from './wrongstop.js';

export * from './table.js';
export * as orderUp from './kitchen.js';
export * as exam from './passback.js';
export * as space from './spacebus.js';
export * as read from './readroom.js';
export * as project from './due.js';
export * as secret from './snitch.js';
export * as fire from './firealarm.js';
export * as trial from './ontrial.js';
export * as stops from './wrongstop.js';
export * as beat from './noise.js';

/** No vowels, so a code never spells a word; no letters that read as each other out loud. */
export const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 4;
/** The most players one room holds. */
export const MAX_MEMBERS = 12;
/** A room nobody has touched for this long is closed. */
export const IDLE_MS = 2 * 60 * 60 * 1000;
/** A closed room and who sat in it are deleted this long after it closed (docs/PARTY.md §3). */
export const KEEP_MS = 24 * 60 * 60 * 1000;
/** How long a player's phone may be locked or lost during a game before the game goes on without it. */
export const BACK_MS = 20 * 1000;

/** A fresh code. `random` gives numbers in [0, 1). */
export function makeCode(random: () => number): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  return code;
}

/** A code as a person typed or scanned it: any case, spaces and dashes ignored. Null when it is not one. */
export function readCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

export interface Member {
  readonly userId: string;
  readonly joinedAt: number;
}

/** How one player finished a game. Places start at 1; equal scores share a place. */
export interface Result {
  readonly userId: string;
  readonly score: number;
  readonly place: number;
}

/** Places for scores, highest first: 1, 2, 2, 4. */
export function placed(scores: ReadonlyArray<{ readonly userId: string; readonly score: number }>): Result[] {
  const sorted = [...scores].sort((a, b) => b.score - a.score);
  return sorted.map((s) => ({ ...s, place: 1 + sorted.findIndex((x) => x.score === s.score) }));
}

/**
 * A game a room can play. `S` is the game's own state, stored as JSON between commands, so it holds
 * only plain data. Every method is pure.
 */
export interface PartyGame<S = unknown> {
  readonly id: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  /** A new game for these players. `seed` decides anything random, so a game can be replayed. */
  start(input: { readonly players: readonly string[]; readonly seed: string; readonly at: number }): S;
  /** One player's move. Null when the game refuses it; a refused move changes nothing. */
  move(state: S, userId: string, move: unknown, at: number): S | null;
  /** Settle every deadline at or before `at`. Returns the same state when none was due. */
  tick(state: S, at: number): S;
  /** A player left the room. The game goes on without them, or ends. */
  drop(state: S, userId: string, at: number): S;
  /** Whose phones are locked or lost right now: told each time that changes. They are still in the game (BACK_MS). */
  dark?(state: S, userIds: readonly string[], at: number): S;
  /** The next moment `tick` would change something, or null when the game only waits on moves. */
  deadline(state: S): number | null;
  /** What one player may see; `viewer` null is someone watching. `name` turns a player into a handle. */
  view(state: S, viewer: string | null, name: (userId: string) => string): unknown;
  /** Null while the game is on; the final results once it is over. */
  results(state: S): readonly Result[] | null;
  /** Everyone wins or loses together: every player has the same score, and nobody has a place. */
  readonly together?: boolean;
  /**
   * It runs for hours under everything else, with phones in pockets: a locked phone is not a lost player,
   * so nobody is dropped for it (docs/PARTY.md §4). Leaving the room still is leaving.
   */
  readonly night?: boolean;
  /** What the lobby shows of how it ended, until the next game starts: who it was, or what got you. Everyone in the room sees it. */
  ending?(state: S, name: (userId: string) => string): unknown;
}

export type GameTable = Readonly<Record<string, PartyGame>>;

export interface RoomGame {
  readonly id: string;
  /** Which game of the room this is, from 1. */
  readonly n: number;
  readonly players: readonly string[];
  readonly state: unknown;
  /** Players whose phone is locked or lost, and since when. */
  readonly away?: Readonly<Record<string, number>>;
}

export interface RoomState {
  readonly hostId: string;
  /** In the order they joined. */
  readonly members: readonly Member[];
  /** Removed by the host: they cannot come back to this room. */
  readonly barred: readonly string[];
  readonly game: RoomGame | null;
  /** How the last game ended, shown in the lobby until the next one starts. */
  readonly last: { readonly gameId: string; readonly n: number; readonly results: readonly Result[]; readonly state?: unknown } | null;
  readonly played: number;
}

export type RoomCmd =
  | { readonly t: 'join'; readonly userId: string; readonly at: number }
  | { readonly t: 'leave'; readonly userId: string; readonly at: number }
  | { readonly t: 'remove'; readonly by: string; readonly userId: string; readonly at: number }
  | { readonly t: 'start'; readonly by: string; readonly gameId: string; readonly seed: string; readonly at: number }
  | { readonly t: 'stop'; readonly by: string; readonly at: number }
  | { readonly t: 'move'; readonly userId: string; readonly move: unknown; readonly at: number }
  /** Who has the room open right now. Only the players of a game are looked at. */
  | { readonly t: 'here'; readonly here: readonly string[]; readonly at: number }
  | { readonly t: 'tick'; readonly at: number };

export type Verdict =
  | 'ok'
  /** Nothing changed and nothing was wrong: joining a room you are in, a tick with nothing due. */
  | 'idle'
  | 'full'
  | 'barred'
  | 'not_in'
  | 'not_host'
  | 'playing'
  | 'no_game'
  | 'unknown_game'
  | 'too_few'
  | 'too_many'
  | 'bad_move';

export interface Applied {
  readonly state: RoomState;
  readonly verdict: Verdict;
  /** The last member left: the room is over. */
  readonly closed: boolean;
}

export function open(hostId: string, at: number): RoomState {
  return { hostId, members: [{ userId: hostId, joinedAt: at }], barred: [], game: null, last: null, played: 0 };
}

const has = (state: RoomState, userId: string): boolean => state.members.some((m) => m.userId === userId);

/** A game that has produced results goes back to the lobby with them. */
function land(state: RoomState, games: GameTable): RoomState {
  const g = state.game;
  if (!g) return state;
  const def = games[g.id];
  const results = def?.results(g.state) ?? null;
  return results ? { ...state, game: null, last: { gameId: g.id, n: g.n, results, ...(def?.ending ? { state: g.state } : {}) }, played: g.n } : state;
}

/** The game goes on without one of its players, or ends when too few are left. */
function dropPlayer(state: RoomState, userId: string, at: number, games: GameTable): RoomState {
  const g = state.game;
  if (!g || !g.players.includes(userId)) return state;
  const def = games[g.id];
  const players = g.players.filter((p) => p !== userId);
  // Below the game's minimum there is no game left to play: back to the lobby, with no results.
  if (!def || players.length < def.minPlayers) return { ...state, game: null, played: g.n };
  const away = Object.fromEntries(Object.entries(g.away ?? {}).filter(([p]) => p !== userId));
  // What ran out before they left is settled first, as it is for a move: leaving can't finish something already too late.
  const now = def.tick(g.state, at);
  return land({ ...state, game: { ...g, players, away, state: def.results(now) ? now : def.drop(now, userId, at) } }, games);
}

/** Players who have been away for longer than `BACK_MS` are dropped. They stay in the room and play the next game. */
function overdue(state: RoomState, at: number, games: GameTable): RoomState {
  let next = state;
  for (const [userId, since] of Object.entries(state.game?.away ?? {})) if (at - since >= BACK_MS) next = dropPlayer(next, userId, at, games);
  return next;
}

/** Take one member out: the game drops them, the host's chair passes on, an empty room closes. */
function without(state: RoomState, userId: string, at: number, games: GameTable): Applied {
  const members = state.members.filter((m) => m.userId !== userId);
  if (members.length === 0) return { state: { ...state, members, game: null }, verdict: 'ok', closed: true };
  const next: RoomState = { ...state, members, hostId: state.hostId === userId ? (members[0] as Member).userId : state.hostId };
  return { state: dropPlayer(next, userId, at, games), verdict: 'ok', closed: false };
}

/**
 * A stored room whose rows changed underneath it (an account was deleted): members the game still
 * counts are dropped from it, and a host who is gone is replaced by the longest-standing member.
 */
export function settle(state: RoomState, at: number, games: GameTable): Applied {
  let out: Applied = { state, verdict: 'idle', closed: state.members.length === 0 };
  if (out.closed) return out;
  for (const p of state.game?.players ?? []) {
    if (!has(out.state, p)) out = without({ ...out.state, members: [...out.state.members, { userId: p, joinedAt: at }] }, p, at, games);
  }
  if (!has(out.state, out.state.hostId)) out = { ...out, state: { ...out.state, hostId: (out.state.members[0] as Member).userId }, verdict: 'ok' };
  return out;
}

export function apply(state: RoomState, cmd: RoomCmd, games: GameTable): Applied {
  const same = (verdict: Verdict): Applied => ({ state, verdict, closed: false });
  switch (cmd.t) {
    case 'join': {
      if (state.barred.includes(cmd.userId)) return same('barred');
      if (has(state, cmd.userId)) return same('idle');
      if (state.members.length >= MAX_MEMBERS) return same('full');
      // Someone who joins mid-game watches it and plays the next one.
      return { state: { ...state, members: [...state.members, { userId: cmd.userId, joinedAt: cmd.at }] }, verdict: 'ok', closed: false };
    }
    case 'leave':
      return has(state, cmd.userId) ? without(state, cmd.userId, cmd.at, games) : same('not_in');
    case 'remove': {
      if (cmd.by !== state.hostId) return same('not_host');
      if (cmd.userId === cmd.by || !has(state, cmd.userId)) return same('not_in');
      const out = without(state, cmd.userId, cmd.at, games);
      return { ...out, state: { ...out.state, barred: [...out.state.barred, cmd.userId] } };
    }
    case 'start': {
      if (cmd.by !== state.hostId) return same('not_host');
      if (state.game) return same('playing');
      const def = games[cmd.gameId];
      if (!def) return same('unknown_game');
      const players = state.members.map((m) => m.userId);
      if (players.length < def.minPlayers) return same('too_few');
      if (players.length > def.maxPlayers) return same('too_many');
      const n = state.played + 1;
      const game: RoomGame = { id: def.id, n, players, state: def.start({ players, seed: `${cmd.seed}:${n}`, at: cmd.at }) };
      return { state: land({ ...state, game, last: null }, games), verdict: 'ok', closed: false };
    }
    case 'stop': {
      if (cmd.by !== state.hostId) return same('not_host');
      if (!state.game) return same('no_game');
      return { state: { ...state, game: null, played: state.game.n }, verdict: 'ok', closed: false };
    }
    case 'move': {
      const g = state.game;
      if (!g) return same('no_game');
      if (!g.players.includes(cmd.userId)) return same('not_in');
      const def = games[g.id];
      if (!def) return same('unknown_game');
      // Deadlines that have passed are settled first, so a late move is judged against what is true now.
      const now = def.tick(g.state, cmd.at);
      if (def.results(now)) return { state: land({ ...state, game: { ...g, state: now } }, games), verdict: 'bad_move', closed: false };
      const moved = def.move(now, cmd.userId, cmd.move, cmd.at);
      if (moved === null) return now === g.state ? same('bad_move') : { state: { ...state, game: { ...g, state: now } }, verdict: 'bad_move', closed: false };
      return { state: land({ ...state, game: { ...g, state: moved } }, games), verdict: 'ok', closed: false };
    }
    case 'here': {
      const g = state.game;
      const def = g ? games[g.id] : undefined;
      if (!g || !def || def.night) return same('idle');
      const was = g.away ?? {};
      const away = Object.fromEntries(g.players.filter((p) => !cmd.here.includes(p)).map((p) => [p, was[p] ?? cmd.at]));
      const ids = Object.keys(away);
      if (ids.length === Object.keys(was).length && ids.every((p) => was[p] !== undefined)) return same('idle');
      // Settled first here too: a phone that goes dark after a deadline can't make what missed it count.
      const now = def.tick(g.state, cmd.at);
      return { state: land({ ...state, game: { ...g, away, state: def.dark && !def.results(now) ? def.dark(now, ids, cmd.at) : now } }, games), verdict: 'ok', closed: false };
    }
    case 'tick': {
      const late = overdue(state, cmd.at, games);
      if (late !== state) return { state: late, verdict: 'ok', closed: false };
      const g = state.game;
      const def = g ? games[g.id] : undefined;
      if (!g || !def) return same('idle');
      const now = def.tick(g.state, cmd.at);
      if (now === g.state) return same('idle');
      return { state: land({ ...state, game: { ...g, state: now } }, games), verdict: 'ok', closed: false };
    }
  }
}

/** The next moment a tick would change the room, or null: the game's own, or a player whose time to come back runs out. */
export function deadlineOf(state: RoomState, games: GameTable): number | null {
  const g = state.game;
  if (!g) return null;
  const due = [games[g.id]?.deadline(g.state) ?? null, ...Object.values(g.away ?? {}).map((since) => since + BACK_MS)].filter((t) => t !== null);
  return due.length ? Math.min(...due) : null;
}

// ---- What a page is sent ---------------------------------------------------------------------------

/** What a room draws a player from: their character and its frame, never a name. */
export type MemberCard = Pick<PlayerCard, 'handle' | 'look' | 'frame'>;

export interface MemberView {
  readonly handle: string;
  /** The player's character and frame, for drawing them. Never a name. */
  readonly card: MemberCard;
  readonly host: boolean;
  /** Has the room open right now. */
  readonly here: boolean;
  /** In the game being played. */
  readonly playing: boolean;
}

export interface ResultView {
  readonly handle: string;
  readonly score: number;
  readonly place: number;
}

/** One player's picture of the room. It names players by handle only. */
export interface RoomView {
  readonly code: string;
  /** Rises with every change, so a page can drop an older picture that arrives late. */
  readonly seq: number;
  /** The server's clock when this was made, for counting down to `deadline`. */
  readonly now: number;
  readonly you: { readonly handle: string; readonly host: boolean; readonly playing: boolean };
  readonly members: readonly MemberView[];
  readonly room: number;
  /** Games this room can start now, and how many players each takes. */
  readonly games: ReadonlyArray<{ readonly id: string; readonly minPlayers: number; readonly maxPlayers: number }>;
  readonly game: { readonly id: string; readonly n: number; readonly deadline: number | null; readonly view: unknown } | null;
  readonly last: { readonly gameId: string; readonly n: number; readonly results: readonly ResultView[]; readonly together?: true; readonly ending?: unknown } | null;
}

function cardOf(card: MemberCard | undefined, handle: string): MemberCard {
  return { handle, look: card?.look ?? character.called(handle), ...(card?.frame ? { frame: card.frame } : {}) };
}

export function view(input: {
  readonly code: string;
  readonly seq: number;
  readonly now: number;
  readonly state: RoomState;
  readonly viewer: string;
  readonly handles: ReadonlyMap<string, string>;
  /** Each member's card, where one was read; a member without one is drawn from their handle. */
  readonly cards?: ReadonlyMap<string, MemberCard>;
  readonly here: ReadonlySet<string>;
  readonly games: GameTable;
  /** The games that may be started here. Left out, all of them. */
  readonly on?: (gameId: string) => boolean;
}): RoomView {
  const { state, viewer, games } = input;
  const name = (userId: string): string => input.handles.get(userId) ?? '';
  const g = state.game;
  const def = g ? games[g.id] : undefined;
  const playing = (userId: string): boolean => !!g && g.players.includes(userId);
  return {
    code: input.code,
    seq: input.seq,
    now: input.now,
    you: { handle: name(viewer), host: state.hostId === viewer, playing: playing(viewer) },
    members: state.members.map((m) => ({ handle: name(m.userId), card: cardOf(input.cards?.get(m.userId), name(m.userId)), host: m.userId === state.hostId, here: input.here.has(m.userId), playing: playing(m.userId) })),
    room: MAX_MEMBERS,
    games: Object.values(games).filter((d) => input.on?.(d.id) ?? true).map((d) => ({ id: d.id, minPlayers: d.minPlayers, maxPlayers: d.maxPlayers })),
    game: g && def ? { id: g.id, n: g.n, deadline: def.deadline(g.state), view: def.view(g.state, playing(viewer) ? viewer : null, name) } : null,
    last: state.last ? { gameId: state.last.gameId, n: state.last.n, results: state.last.results.map((r) => ({ handle: name(r.userId), score: r.score, place: r.place })), ...(games[state.last.gameId]?.together ? { together: true as const } : {}), ...(state.last.state !== undefined ? { ending: games[state.last.gameId]?.ending?.(state.last.state, name) } : {}) } : null,
  };
}

/** What a signed-in player who is not in the room is told before joining it. */
export interface RoomDoor {
  readonly code: string;
  readonly host: string;
  readonly members: number;
  readonly room: number;
  readonly playing: boolean;
}

/** GET /api/v1/party */
export interface PartyHome {
  readonly open: boolean;
  /** Rooms the player is in, newest first. */
  readonly rooms: ReadonlyArray<{ readonly code: string; readonly host: string; readonly members: number }>;
}

/** A frame of a room's live stream. */
export type RoomFrame =
  | { readonly type: 'room'; readonly room: RoomView }
  /** A player tapped themselves in the lobby: a hello that is shown and never stored. */
  | { readonly type: 'wave'; readonly handle: string }
  /** The room closed, or this player was removed from it. */
  | { readonly type: 'gone'; readonly reason: 'closed' | 'removed' };

/** The games rooms can play, each behind a switch of its own (docs/PARTY.md §6). A new one is one line here. */
export const GAMES: GameTable = {
  kitchen: kitchen as PartyGame,
  passback: passback as PartyGame,
  spacebus: spacebus as PartyGame,
  readroom: readroom as PartyGame,
  due: due1159 as PartyGame,
  snitch: snitch as PartyGame,
  firealarm: firealarm as PartyGame,
  ontrial: ontrial as PartyGame,
  wrongstop: wrongstop as PartyGame,
  noise: noise as PartyGame,
};
