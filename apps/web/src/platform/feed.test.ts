// The words on a feed card (docs/FEED.md §3): who it names, how many it does not, and how long ago.
import { describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { ROOM_OF, ago, lineOf, namesLine } from './feed';
import { MIX_ROOM, boardLine, seatsLine, until } from './feed-mix';
import { ROOMS } from './rooms';

const who = (...handles: string[]) => handles.map((handle) => ({ handle }));

describe('feed: the names on a card', () => {
  it('lists the handles it has and counts the rest from the real total', () => {
    expect(namesLine(who('ana'), 1)).toBe('@ana');
    expect(namesLine(who('ana', 'ben'), 2)).toBe('@ana and @ben');
    expect(namesLine(who('ana', 'ben', 'cat'), 3)).toBe('@ana, @ben and @cat');
    expect(namesLine(who('ana', 'ben', 'cat'), 7)).toBe('@ana, @ben, @cat and 4 more');
    expect(namesLine(who('ana'), 1201)).toBe('@ana and 1,200 more');
  });
});

describe('feed: how long ago', () => {
  const now = Date.parse('2027-01-20T18:00:00Z');
  it('uses the largest unit that fits, and never goes negative', () => {
    expect(ago('2027-01-20T17:59:40Z', now)).toBe('now');
    expect(ago('2027-01-20T17:55:00Z', now)).toBe('5m');
    expect(ago('2027-01-20T15:00:00Z', now)).toBe('3h');
    expect(ago('2027-01-18T15:00:00Z', now)).toBe('2d');
    expect(ago('2027-01-20T19:00:00Z', now)).toBe('now');
  });
});

describe('feed: the line under a card', () => {
  const base = { id: 'x', at: '2027-01-20T15:00:00Z', closeness: 'campus' as const };
  it('says what happened in one line', () => {
    const knockout: feed.KnockoutCard = { ...base, kind: 'knockout.rps', winner: { handle: 'jay' }, loser: { handle: 'mo' }, round: 2 };
    expect(lineOf(knockout)).toBe('@jay knocked out @mo in round 2');
    const drop: feed.DropCard = { ...base, kind: 'drop.claimed', drop: { name: 'the George St drop', item: null }, people: who('sam'), count: 14 };
    expect(lineOf(drop)).toBe('@sam and 13 more found the George St drop');
    const daily: feed.DailyCard = { ...base, kind: 'daily.finished', day: '2027-01-20', people: who('ana', 'ben'), count: 2 };
    expect(lineOf(daily)).toBe('@ana and @ben finished the daily five');
  });

  it('gives every kind of card a room that exists', () => {
    for (const { room, href } of Object.values(ROOM_OF)) {
      expect(ROOMS[room]).toBeDefined();
      expect(href.startsWith('/')).toBe(true);
    }
  });
});

describe('feed mix: the words on a card', () => {
  const board = { id: 'quad.placed', name: 'Pixels placed', unit: 'pixels' };
  const other = { handle: 'ben' } as feed.BoardMixCard['other'];

  it('says how far the next player is, with the unit in the singular for one', () => {
    expect(boardLine({ gap: 3, ahead: false, other, board })).toBe('3 pixels behind @ben');
    expect(boardLine({ gap: 1, ahead: false, other, board })).toBe('1 pixel behind @ben');
    expect(boardLine({ gap: 1250, ahead: true, other, board })).toBe('1,250 pixels ahead of @ben');
    expect(boardLine({ gap: 0, ahead: false, other, board })).toBe('Level with @ben');
  });

  it('counts open seats from the guild\'s real size', () => {
    expect(seatsLine({ members: 4, capacity: 8 })).toBe('4 open seats');
    expect(seatsLine({ members: 7, capacity: 8 })).toBe('1 open seat');
  });

  it('says when the campus day turns over in hours, then minutes', () => {
    const now = Date.parse('2027-01-20T18:00:00Z');
    expect(until('2027-01-21T05:00:00Z', now)).toBe('in 11h');
    expect(until('2027-01-20T18:20:00Z', now)).toBe('in 20m');
    expect(until('2027-01-20T17:00:00Z', now)).toBe('in 1m');
  });

  it('gives every kind of card a room that exists', () => {
    for (const room of Object.values(MIX_ROOM)) expect(ROOMS[room]).toBeDefined();
  });
});
