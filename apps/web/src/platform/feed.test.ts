// The words on a feed card (docs/FEED.md §3): who it names, how many it does not, and how long ago.
import { describe, expect, it } from 'vitest';
import type { feed, platform, quick } from '@quad/core';
import { ROOM_OF, ago, endsLine, friendsLine, lineOf, namesLine, placeLine, placeTag, rareLine, saidLine, settledLine, settledSub } from './feed';
import { backedLine, upLabel } from './feed-said';
import { leftLine, matchLine } from './feed-match';
import { MIX_ROOM, boardLine, drawn, seatsLine, until } from './feed-mix';
import { ROOMS, roomOfPath } from './rooms';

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
      // A card played in the feed leads nowhere.
      if (href !== null) expect(href.startsWith('/')).toBe(true);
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

describe('the quick match card', () => {
  const ben = { handle: 'ben', displayName: null, avatar: null, frame: null } as unknown as platform.PlayerCard;
  const played = (mine: number, theirs: number, outcome: quick.Outcome): Extract<quick.QuickResponse, { state: 'played' }> =>
    ({ state: 'played', mine: ['rock', 'rock', 'rock'], theirs: ['paper', 'rock', 'scissors'], opponent: ben, score: { mine, theirs, outcome }, left: 3 });

  it('says who won and by how many throws, winner first', () => {
    expect(matchLine(played(2, 1, 'won'))).toBe('You beat @ben, 2 to 1');
    expect(matchLine(played(0, 3, 'lost'))).toBe('@ben beat you, 3 to 0');
    expect(matchLine(played(1, 1, 'drew'))).toBe('Level with @ben, 1 to 1');
  });

  it('counts the hands left in the singular and says when there are none', () => {
    expect(leftLine(20)).toBe('20 hands left today');
    expect(leftLine(1)).toBe('1 hand left today');
    expect(leftLine(0)).toBe("That's every hand for today");
  });

  it("folds a day's quick matches into one line", () => {
    const base = { id: 'q', at: '2027-01-20T12:00:00.000Z', kind: 'quick.won' as const, day: '2027-01-20' };
    const people = [ben, { ...ben, handle: 'ana' }];
    expect(lineOf({ ...base, closeness: 'campus', people, count: 4, matches: 6, you: null })).toBe('@ben, @ana and 2 more won quick matches');
    expect(lineOf({ ...base, closeness: 'campus', people: [ben], count: 1, matches: 1, you: null })).toBe('@ben won a quick match');
    expect(lineOf({ ...base, closeness: 'you', people, count: 2, matches: 3, you: { won: 2, lost: 1 } })).toBe('You won 2 of 3 quick matches');
    expect(lineOf({ ...base, closeness: 'you', people: [ben], count: 1, matches: 1, you: { won: 0, lost: 1 } })).toBe('You lost a quick match');
    expect(lineOf({ ...base, closeness: 'you', people, count: 2, matches: 2, you: { won: 2, lost: 0 } })).toBe('You won 2 quick matches');
  });
});

describe('feed: the settled day', () => {
  it('leads with the best true thing the stored result can say', () => {
    const y = { day: '2027-01-19', yesterday: true, players: 40 };
    expect(settledLine({ ...y, rank: 1, topPercent: 1 })).toBe('You topped the campus yesterday');
    expect(settledLine({ ...y, rank: 7, topPercent: 18 })).toBe('Top 18% on campus yesterday');
    expect(settledLine({ ...y, rank: null, topPercent: null })).toBe("Yesterday's five are settled");
    // A campus that skipped days: the card names the day it is about.
    const old = { day: '2027-01-16', yesterday: false, players: 40 };
    expect(settledLine({ ...old, rank: 1, topPercent: 1 })).toBe('You topped the campus on Jan 16');
    expect(settledLine({ ...old, rank: null, topPercent: null })).toBe('The five on Jan 16 are settled');
  });
  it('gives the place out of the real count, or nothing when no rank was stored', () => {
    expect(placeLine({ rank: 4, players: 1231 })).toBe('#4 of 1,231 players');
    expect(placeLine({ rank: 1, players: 1 })).toBe('#1 of 1 player');
    expect(placeLine({ rank: null, players: 31 })).toBe('');
  });
});

describe("feed: this week's game", () => {
  const now = Date.parse('2027-01-20T18:00:00Z');
  it('counts down to the stored end and says nothing without one', () => {
    expect(endsLine('2027-01-23T18:00:00Z', now)).toBe('Ends in 3 days');
    expect(endsLine('2027-01-21T19:00:00Z', now)).toBe('Ends in 1 day');
    expect(endsLine('2027-01-20T23:30:00Z', now)).toBe('Ends in 5h');
    expect(endsLine('2027-01-20T18:20:00Z', now)).toBe('Ends within the hour');
    expect(endsLine('2027-01-20T17:00:00Z', now)).toBe('');
    expect(endsLine(null, now)).toBe('');
  });
});

describe('feed mix: one open match at a time', () => {
  const match = (id: string, slot: number): feed.MixCard => ({ id, slot, kind: 'match', left: 5 });
  const pixel: feed.MixCard = { id: 'p', slot: 2, kind: 'pixel' };
  it('holds a match that would follow one not thrown yet, and shows it once that one is', () => {
    const cards = [match('a', 0), match('b', 1), pixel, match('c', 3)];
    expect(drawn(cards, new Set()).map((c) => c.id)).toEqual(['a', 'p', 'c']);
    expect(drawn(cards, new Set(['a'])).map((c) => c.id)).toEqual(['a', 'b', 'p', 'c']);
  });
});

describe('feed: what the campus said, and the upvote', () => {
  const split: feed.SaidRow[] = [{ id: 'a1', answer: 'Hansel n Griddle', count: 12, votes: 3 }, { id: 'a2', answer: 'RU Hungry', count: 9, votes: 1 }];
  const card: feed.SaidCard = { id: 'said:2027-01-18', kind: 'said', day: '2027-01-18', yesterday: true, prompt: 'Best late-night food', players: 31, split, more: 2, mine: null };

  it('says who a split counts, from the numbers it was sent', () => {
    expect(saidLine(card)).toBe('31 players yesterday, 2 more answers');
    expect(saidLine({ ...card, players: 1, more: 1, yesterday: false })).toBe('1 player on Jan 18, 1 more answer');
    expect(saidLine({ ...card, more: 0 })).toBe('31 players yesterday');
  });

  it('names each key for what a press will do, with its real upvotes', () => {
    expect(upLabel(split[0] as feed.SaidRow, null)).toBe('Upvote Hansel n Griddle. 3 upvotes');
    expect(upLabel(split[1] as feed.SaidRow, null)).toBe('Upvote RU Hungry. 1 upvote');
    expect(upLabel(split[0] as feed.SaidRow, 'a1')).toBe('You upvoted Hansel n Griddle. 3 upvotes');
    expect(upLabel(split[1] as feed.SaidRow, 'a1')).toBe('RU Hungry: 1 upvote');
  });

  it('says what the reader backed only once they have', () => {
    expect(backedLine(split, null)).toBeNull();
    expect(backedLine(split, 'a2')).toBe('You backed RU Hungry');
    expect(backedLine(split, 'gone')).toBeNull();
  });
});

describe('feed: where the tabs point', () => {
  it('lights the Arcade tab at the front door and at the arcade, and the Feed tab on the feed', () => {
    expect(ROOMS.games.href).toBe('/arcade');
    expect(roomOfPath('/')).toBe('games');
    expect(roomOfPath('/arcade')).toBe('games');
    expect(roomOfPath('/feed')).toBe('feed');
  });
});

describe("the settled card's own facts", () => {
  it('says how rare the rarest answer was', () => {
    expect(rareLine({ rare: { answer: 'Annex', count: 3 } })).toBe('You were 1 of 3 who said Annex');
    expect(rareLine({ rare: { answer: 'Annex', count: 1 } })).toBe('Only you said Annex');
    expect(rareLine({ rare: null })).toBe('');
  });
  it('says how many friends were beaten', () => {
    expect(friendsLine({ friends: { beat: 4, of: 6 } })).toBe('You beat 4 of 6 friends');
    expect(friendsLine({ friends: { beat: 0, of: 1 } })).toBe('You beat 0 of 1 friend');
    expect(friendsLine({ friends: null })).toBe('');
  });
  it('keeps the day on an older result when the small line is about friends', () => {
    const card = { id: 's', kind: 'settled', day: '2027-01-15', yesterday: false, score: 300, points: [60, 60, 60, 60, 60], players: 31, rank: 4, topPercent: 13, rare: { answer: 'Annex', count: 3 }, friends: { beat: 4, of: 6 } } as const;
    expect(settledSub(card, true)).toBe('You beat 4 of 6 friends on Jan 15');
    expect(settledSub({ ...card, yesterday: true }, true)).toBe('You beat 4 of 6 friends');
    expect(settledSub({ ...card, friends: null }, true)).toBe(settledLine(card));
    expect(settledSub({ ...card, friends: null }, false)).toBe(placeLine(card));
  });
  it('puts the place on a tag', () => {
    expect(placeTag({ rank: 1, topPercent: 1 })).toBe('#1');
    expect(placeTag({ rank: 19, topPercent: 9 })).toBe('Top 9%');
    expect(placeTag({ rank: 19, topPercent: null })).toBe('#19');
    expect(placeTag({ rank: null, topPercent: null })).toBe('');
  });
});
