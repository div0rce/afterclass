// Party rooms, the rules alone (docs/PARTY.md): codes, who may do what, what a leaving player does to
// a room and its game, and that one player's picture of a game never holds another player's secret.
import { describe, expect, it } from 'vitest';
import { getGame } from '@quad/config';
import { openGameEnabled } from '@quad/config/games';
import { character, party } from '@quad/core';
import { LOCK_MS, TEST_GAMES, type HighView } from '../__tests__/party-game.js';

const T0 = 1_800_000_000_000;
const run = (state: party.RoomState, ...cmds: party.RoomCmd[]): party.Applied => {
  let out: party.Applied = { state, verdict: 'idle', closed: false };
  for (const c of cmds) out = party.apply(out.state, c, TEST_GAMES);
  return out;
};
const join = (userId: string, at = T0): party.RoomCmd => ({ t: 'join', userId, at });
const trio = (): party.RoomState => run(party.open('ana', T0), join('ben', T0 + 1), join('cat', T0 + 2)).state;
const started = (): party.RoomState => run(trio(), { t: 'start', by: 'ana', gameId: 'high', seed: 'room', at: T0 + 10 }).state;
const lock = (userId: string, n: unknown, at = T0 + 100): party.RoomCmd => ({ t: 'move', userId, move: { n }, at });
const pictureOf = (state: party.RoomState, viewer: string): party.RoomView =>
  party.view({ code: 'BCDF', seq: 1, now: T0, state, viewer, handles: new Map(state.members.map((m) => [m.userId, `@${m.userId}`])), here: new Set(['ana']), games: TEST_GAMES });

describe('a room code', () => {
  it('is four letters from an alphabet with no vowels, so it never spells a word', () => {
    expect(party.CODE_ALPHABET).not.toMatch(/[AEIOUY]/);
    let seed = 7;
    const random = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 500; i += 1) {
      const code = party.makeCode(random);
      expect(code).toHaveLength(party.CODE_LENGTH);
      expect(party.readCode(code)).toBe(code);
    }
    // The top of the range still lands inside the alphabet.
    expect(party.makeCode(() => 0.999999999)).toBe('ZZZZ');
  });

  it('is read however it was typed, and anything else is not a code', () => {
    expect(party.readCode('bcdf')).toBe('BCDF');
    expect(party.readCode(' bc-df ')).toBe('BCDF');
    for (const bad of ['', 'BCD', 'BCDFG', 'BCDA', 'B1DF', null, undefined, 42, ['BCDF']]) expect(party.readCode(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('coming and going', () => {
  it('opens with its host in it and takes players in the order they come', () => {
    const state = trio();
    expect(state.hostId).toBe('ana');
    expect(state.members.map((m) => m.userId)).toEqual(['ana', 'ben', 'cat']);
    // Joining a room you are in changes nothing.
    const again = party.apply(state, join('ben'), TEST_GAMES);
    expect(again.verdict).toBe('idle');
    expect(again.state).toBe(state);
  });

  it('holds twelve and no more', () => {
    let state = party.open('p0', T0);
    for (let i = 1; i < party.MAX_MEMBERS; i += 1) state = run(state, join(`p${i}`)).state;
    expect(state.members).toHaveLength(party.MAX_MEMBERS);
    expect(party.apply(state, join('late'), TEST_GAMES).verdict).toBe('full');
  });

  it('passes the host chair to whoever has been there longest, and closes when the last one goes', () => {
    const afterHost = run(trio(), { t: 'leave', userId: 'ana', at: T0 + 5 });
    expect(afterHost.state.hostId).toBe('ben');
    expect(afterHost.closed).toBe(false);
    const empty = run(afterHost.state, { t: 'leave', userId: 'ben', at: T0 + 6 }, { t: 'leave', userId: 'cat', at: T0 + 7 });
    expect(empty.closed).toBe(true);
    expect(party.apply(trio(), { t: 'leave', userId: 'zed', at: T0 }, TEST_GAMES).verdict).toBe('not_in');
  });

  it('lets only the host remove a player, and a removed player cannot come back', () => {
    expect(party.apply(trio(), { t: 'remove', by: 'ben', userId: 'cat', at: T0 }, TEST_GAMES).verdict).toBe('not_host');
    expect(party.apply(trio(), { t: 'remove', by: 'ana', userId: 'ana', at: T0 }, TEST_GAMES).verdict).toBe('not_in');
    const out = party.apply(trio(), { t: 'remove', by: 'ana', userId: 'cat', at: T0 }, TEST_GAMES);
    expect(out.state.members.map((m) => m.userId)).toEqual(['ana', 'ben']);
    expect(party.apply(out.state, join('cat'), TEST_GAMES).verdict).toBe('barred');
  });
});

describe('a phone that goes dark during a game', () => {
  const here = (at: number, ...ids: string[]): party.RoomCmd => ({ t: 'here', here: ids, at });
  const T = T0 + 1_000;

  it('keeps its seat for twenty seconds, and coming back in time changes nothing', () => {
    expect(party.BACK_MS).toBe(20_000);
    const dark = run(started(), here(T, 'ana', 'ben'));
    expect(dark.state.game?.away).toEqual({ cat: T });
    // Hearing it again does not start the count over, and writes nothing.
    expect(party.apply(dark.state, here(T + 5_000, 'ana', 'ben'), TEST_GAMES)).toMatchObject({ verdict: 'idle', state: dark.state });
    expect(run(dark.state, { t: 'tick', at: T + 19_000 }).state.game?.players).toContain('cat');
    const back = run(dark.state, here(T + 19_000, 'ana', 'ben', 'cat'));
    expect(back.state.game?.away).toEqual({});
    expect(back.state.game?.players).toEqual(['ana', 'ben', 'cat']);
  });

  it('is never left behind in a night game, which is played with phones in pockets', () => {
    const table = { high: { ...TEST_GAMES['high'], night: true } } as party.GameTable;
    const dark = party.apply(started(), here(T, 'ana'), table);
    expect(dark).toMatchObject({ verdict: 'idle', state: { game: { players: ['ana', 'ben', 'cat'] } } });
    expect(dark.state.game?.away ?? {}).toEqual({});
    // Leaving the room still is leaving.
    expect(party.apply(dark.state, { t: 'leave', userId: 'cat', at: T + 1 }, table).state.game?.players ?? []).not.toContain('cat');
    expect(Object.values(party.GAMES).filter((g) => g.night).map((g) => g.id)).toEqual(['snitch']);
  });

  it('is left behind after that: out of this game, still in the room, in the next one', () => {
    const dark = run(started(), here(T, 'ana', 'ben')).state;
    expect(party.deadlineOf(dark, TEST_GAMES)).toBe(Math.min(T0 + 10 + LOCK_MS, T + party.BACK_MS));
    const on = run({ ...dark, game: { ...dark.game!, state: { ...(dark.game!.state as object), endsAt: T + 60_000 } } }, { t: 'tick', at: T + party.BACK_MS }).state;
    expect(on.game?.players).toEqual(['ana', 'ben']);
    expect(on.members.map((m) => m.userId)).toContain('cat');
    const next = run(on, { t: 'stop', by: 'ana', at: T + 30_000 }, { t: 'start', by: 'ana', gameId: 'high', seed: 's', at: T + 31_000 }).state;
    expect(next.game?.players).toContain('cat');
  });

  it('ends the game when too few are left, and counts for nothing in the lobby', () => {
    const dark = run(started(), here(T, 'ana')).state;
    expect(run(dark, { t: 'tick', at: T + party.BACK_MS }).state.game).toBeNull();
    expect(party.apply(trio(), here(T, 'ana'), TEST_GAMES).verdict).toBe('idle');
  });
});

describe('the games a room offers', () => {
  it('are only the ones switched on where it is', () => {
    const seen = (on: (id: string) => boolean): string[] => party.view({ code: 'BCDF', seq: 1, now: T0, state: trio(), viewer: 'ana', handles: new Map(), here: new Set(), games: TEST_GAMES, on }).games.map((g) => g.id);
    expect(seen(() => true)).toEqual(['high']);
    expect(seen(() => false)).toEqual([]);
  });

  it('all have a place in the registry, off until an operator switches them on, and no address of their own', () => {
    for (const id of Object.keys(party.GAMES)) {
      const seed = getGame(id);
      expect(seed, id).toMatchObject({ cadence: 'open' });
      expect(seed?.path).toBeUndefined();
      expect(openGameEnabled(id, {})).toBe(false);
    }
    expect(openGameEnabled('party', {})).toBe(false);
  });
});

describe('a game in a room', () => {
  it('is started by the host only, with enough players and not too many', () => {
    expect(party.apply(trio(), { t: 'start', by: 'ben', gameId: 'high', seed: 's', at: T0 }, TEST_GAMES).verdict).toBe('not_host');
    expect(party.apply(trio(), { t: 'start', by: 'ana', gameId: 'nope', seed: 's', at: T0 }, TEST_GAMES).verdict).toBe('unknown_game');
    expect(party.apply(party.open('ana', T0), { t: 'start', by: 'ana', gameId: 'high', seed: 's', at: T0 }, TEST_GAMES).verdict).toBe('too_few');
    const five = run(trio(), join('dan'), join('eve')).state;
    expect(party.apply(five, { t: 'start', by: 'ana', gameId: 'high', seed: 's', at: T0 }, TEST_GAMES).verdict).toBe('too_many');
    const on = started();
    expect(on.game).toMatchObject({ id: 'high', n: 1, players: ['ana', 'ben', 'cat'] });
    expect(party.apply(on, { t: 'start', by: 'ana', gameId: 'high', seed: 's', at: T0 }, TEST_GAMES).verdict).toBe('playing');
    expect(party.deadlineOf(on, TEST_GAMES)).toBe(T0 + 10 + LOCK_MS);
  });

  it('takes a move from a player in it and refuses every other one, changing nothing', () => {
    const on = started();
    expect(party.apply(trio(), lock('ana', 5), TEST_GAMES).verdict).toBe('no_game');
    for (const bad of [0, 10, 2.5, '5', null]) {
      const out = party.apply(on, lock('ana', bad), TEST_GAMES);
      expect(out.verdict, JSON.stringify(bad)).toBe('bad_move');
      expect(out.state).toBe(on);
    }
    const once = party.apply(on, lock('ana', 5), TEST_GAMES);
    expect(once.verdict).toBe('ok');
    expect(party.apply(once.state, lock('ana', 6), TEST_GAMES).verdict).toBe('bad_move');
  });

  it("never puts one player's secret in another player's picture", () => {
    const on = run(started(), lock('ana', 7), lock('ben', 3)).state;
    const mine = pictureOf(on, 'ana').game?.view as HighView;
    const theirs = pictureOf(on, 'cat').game?.view as HighView;
    expect(mine).toEqual({ mine: 7, locked: ['@ana', '@ben'], waiting: ['@cat'], shown: null });
    expect(theirs).toEqual({ mine: null, locked: ['@ana', '@ben'], waiting: ['@cat'], shown: null });
    expect(JSON.stringify(theirs)).not.toContain('7');
  });

  it('draws each member from their card, or from their handle when there is none', () => {
    const state = trio();
    const look = character.STARTERS[1] as string;
    const seen = party.view({ code: 'BCDF', seq: 1, now: T0, state, viewer: 'ana', handles: new Map([['ana', 'a'], ['ben', 'b'], ['cat', 'c']]), cards: new Map([['ben', { handle: 'b', look, displayName: 'Ben Real' } as never]]), here: new Set(), games: TEST_GAMES });
    expect(seen.members.map((m) => m.card)).toEqual([{ handle: 'a', look: character.called('a') }, { handle: 'b', look }, { handle: 'c', look: character.called('c') }]);
    expect(JSON.stringify(seen)).not.toContain('Ben Real');
  });

  it('names players by handle only: no user id reaches a picture', () => {
    const on = run(started(), lock('ana', 7)).state;
    const text = JSON.stringify(pictureOf(on, 'ben'));
    for (const id of ['ana', 'ben', 'cat']) expect(text.replaceAll(`@${id}`, '')).not.toContain(id);
  });

  it('goes back to the lobby with results when the last move lands', () => {
    const out = run(started(), lock('ana', 7), lock('ben', 3), lock('cat', 7));
    expect(out.state.game).toBeNull();
    expect(out.state.played).toBe(1);
    expect(out.state.last).toEqual({ gameId: 'high', n: 1, results: [{ userId: 'ana', score: 7, place: 1 }, { userId: 'cat', score: 7, place: 1 }, { userId: 'ben', score: 3, place: 3 }] });
    expect(pictureOf(out.state, 'ben').last?.results.map((r) => [r.handle, r.place])).toEqual([['@ana', 1], ['@cat', 1], ['@ben', 3]]);
    // The next game is the room's second, and it clears the old results.
    const again = party.apply(out.state, { t: 'start', by: 'ana', gameId: 'high', seed: 's', at: T0 + 500 }, TEST_GAMES);
    expect(again.state.game?.n).toBe(2);
    expect(again.state.last).toBeNull();
  });

  it('ends at its deadline whoever has not moved, and a tick before it changes nothing', () => {
    const on = run(started(), lock('ana', 4)).state;
    const early = party.apply(on, { t: 'tick', at: T0 + 10 + LOCK_MS - 1 }, TEST_GAMES);
    expect(early.verdict).toBe('idle');
    expect(early.state).toBe(on);
    const late = party.apply(on, { t: 'tick', at: T0 + 10 + LOCK_MS }, TEST_GAMES);
    expect(late.state.game).toBeNull();
    expect(late.state.last?.results[0]).toEqual({ userId: 'ana', score: 4, place: 1 });
  });

  it('judges a move that arrives after the deadline as late, and the game still ends', () => {
    const out = party.apply(started(), lock('ana', 9, T0 + 10 + LOCK_MS + 1), TEST_GAMES);
    expect(out.verdict).toBe('bad_move');
    expect(out.state.game).toBeNull();
    expect(out.state.last?.results.every((r) => r.score === 0)).toBe(true);
  });

  it('goes on without a player who leaves, and ends when too few are left', () => {
    const two = run(started(), lock('ana', 2), { t: 'leave', userId: 'cat', at: T0 + 50 });
    expect(two.state.game?.players).toEqual(['ana', 'ben']);
    const finished = party.apply(two.state, lock('ben', 8), TEST_GAMES);
    expect(finished.state.last?.results.map((r) => r.userId)).toEqual(['ben', 'ana']);
    // Two is the game's minimum: with one left there is no game, and no results either.
    const one = run(started(), { t: 'leave', userId: 'cat', at: T0 + 50 }, { t: 'leave', userId: 'ben', at: T0 + 51 });
    expect(one.state.game).toBeNull();
    expect(one.state.last).toBeNull();
    expect(one.state.played).toBe(1);
  });

  it('lets someone who joins mid-game watch it and play the next', () => {
    const on = run(started(), join('dan', T0 + 40)).state;
    expect(on.game?.players).not.toContain('dan');
    expect(party.apply(on, lock('dan', 5), TEST_GAMES).verdict).toBe('not_in');
    const seen = pictureOf(on, 'dan');
    expect(seen.you.playing).toBe(false);
    expect((seen.game?.view as HighView).mine).toBeNull();
  });

  it('is stopped by the host only', () => {
    expect(party.apply(started(), { t: 'stop', by: 'ben', at: T0 }, TEST_GAMES).verdict).toBe('not_host');
    expect(party.apply(trio(), { t: 'stop', by: 'ana', at: T0 }, TEST_GAMES).verdict).toBe('no_game');
    const out = party.apply(started(), { t: 'stop', by: 'ana', at: T0 }, TEST_GAMES);
    expect(out.state.game).toBeNull();
    expect(out.state.last).toBeNull();
  });
});

describe('a room whose rows changed underneath it', () => {
  it('drops a deleted account from the game and replaces a host who is gone', () => {
    const on = started();
    const gone: party.RoomState = { ...on, members: on.members.filter((m) => m.userId !== 'ana') };
    const out = party.settle(gone, T0 + 60, TEST_GAMES);
    expect(out.state.hostId).toBe('ben');
    expect(out.state.game?.players).toEqual(['ben', 'cat']);
    expect(out.state.members.map((m) => m.userId)).toEqual(['ben', 'cat']);
    expect(party.settle({ ...on, members: [] }, T0, TEST_GAMES).closed).toBe(true);
    expect(party.settle(on, T0, TEST_GAMES)).toMatchObject({ verdict: 'idle', closed: false });
  });
});

describe('the shipped games', () => {
  it('each keep the promises a room relies on', () => {
    for (const [id, def] of Object.entries(party.GAMES)) {
      expect(def.id, id).toBe(id);
      expect(def.minPlayers, id).toBeGreaterThanOrEqual(2);
      expect(def.maxPlayers, id).toBeLessThanOrEqual(party.MAX_MEMBERS);
      expect(def.maxPlayers, id).toBeGreaterThanOrEqual(def.minPlayers);
    }
  });
});
