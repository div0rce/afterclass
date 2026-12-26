// The stored cards' words (docs/FEED.md §3a): each line is worked out from the card's own numbers.
import { describe, expect, it } from 'vitest';
import { readerZone, archiveHref, huntLine, huntSub, dayWord, eventPage, eventWhen, paintFrame, resultLine, roomWeekLine, sharedLine, stampedLine, stampedSub, standingLine, standingShort, territoryLine, territorySub } from './feed-stored';
import { noteState } from './desk-notes';

const who = (handle: string) => ({ handle });

describe('territory', () => {
  it('names the part of the canvas, then the counts', () => {
    expect(territoryLine({ where: 'top-left' })).toBe('You lost the top-left of Quad');
    expect(territoryLine({ where: 'right' })).toBe('You lost the right side of Quad');
    expect(territorySub({ cells: 12, painters: 3 })).toBe('12 pixels, 3 painters');
    expect(territorySub({ cells: 1, painters: 1 })).toBe('1 pixel, 1 painter');
  });
});

describe('a shared moment', () => {
  it('names up to two and counts the rest', () => {
    expect(sharedLine({ people: [who('sam')], count: 1, answer: 'Livi' })).toBe('You and @sam both said Livi');
    expect(sharedLine({ people: [who('sam'), who('jo')], count: 2, answer: 'Livi' })).toBe('You, @sam and @jo said Livi');
    expect(sharedLine({ people: [who('sam'), who('jo'), who('al')], count: 9, answer: 'Livi' })).toBe('You, @sam and 8 more said Livi');
    // One may be named, three more are counted.
    expect(sharedLine({ people: [who('sam')], count: 4, answer: 'Livi' })).toBe('You, @sam and 3 more said Livi');
    expect(sharedLine({ people: [], count: 0, answer: 'Livi' })).toBe('');
  });
});

describe('stamps on your wall', () => {
  it('counts the people, and names them under the line', () => {
    expect(stampedLine({ people: [who('sam'), who('jo'), who('al')], count: 3 })).toBe('3 people stamped your wall');
    expect(stampedSub({ people: [who('sam'), who('jo'), who('al')], count: 3 })).toBe('@sam, @jo and @al');
    expect(stampedSub({ people: [who('sam'), who('jo'), who('al')], count: 7 })).toBe('@sam, @jo, @al and 4 more');
    expect(stampedSub({ people: [who('sam'), who('jo')], count: 2 })).toBe('@sam and @jo');
  });

  it('names the one who came, and only counts a visitor who may not be named', () => {
    expect(stampedLine({ people: [who('sam')], count: 1 })).toBe('@sam stamped your wall');
    expect(stampedSub({ people: [who('sam')], count: 1 })).toBe('');
    expect(stampedLine({ people: [], count: 1 })).toBe('1 person stamped your wall');
    expect(stampedLine({ people: [], count: 2 })).toBe('2 people stamped your wall');
    expect(stampedSub({ people: [], count: 2 })).toBe('');
    // One of three may be named: the other two are counted.
    expect(stampedSub({ people: [who('sam')], count: 3 })).toBe('@sam and 2 more');
  });
});

describe('The Hunt, settled', () => {
  const result = (finders: number, fullSets: number, topCrew: { name: string; finds: number } | null) => ({ result: { settledAt: '', finders, finds: 0, fullSets, topCrew: topCrew ? { id: 'g', tag: null, ...topCrew } : null } });
  it('counts the finders, then the full sets and the crew that found the most', () => {
    expect(huntLine(result(41, 9, null))).toBe('41 players found a spot');
    expect(huntLine(result(1, 0, null))).toBe('1 player found a spot');
    expect(huntSub(result(41, 9, { name: 'Night Owls', finds: 31 }))).toBe('9 found them all. Night Owls found the most: 31');
    expect(huntSub(result(41, 0, { name: 'Night Owls', finds: 1200 }))).toBe('Night Owls found the most: 1,200');
    expect(huntSub(result(41, 2, null))).toBe('2 found them all.');
    expect(huntSub(result(41, 0, null))).toBe('');
  });
});

describe('a card about an older day', () => {
  it('carries its date, and yesterday carries none', () => {
    expect(dayWord({ day: '2027-01-18', yesterday: true })).toEqual({});
    expect(dayWord({ day: '2027-01-15', yesterday: false })).toEqual({ word: 'Jan 15' });
  });
});

describe('a finished week', () => {
  it('says how many played and placed', () => {
    expect(resultLine({ players: 86, placements: 4210 })).toBe('86 players placed 4,210 pixels');
    expect(resultLine({ players: 1, placements: 1 })).toBe('1 player placed 1 pixel');
  });
  it('links to the archive on the game host, and nowhere without one', () => {
    expect(archiveHref('https://quad.example', 'S27 W1')).toBe('https://quad.example/archives/S27%20W1');
    expect(archiveHref(null, 'S27')).toBeNull();
  });
});

describe('an event', () => {
  it('reads its time on the given clock', () => {
    expect(eventWhen('2027-01-23T00:00:00.000Z', 'America/New_York')).toBe('Fri, Jan 22, 7 PM');
    expect(eventWhen('2027-01-23T00:30:00.000Z', 'America/New_York')).toBe('Fri, Jan 22, 7:30 PM');
    expect(eventPage('2027-01-23T00:00:00.000Z', 'America/New_York')).toEqual({ month: 'JAN', day: '22' });
  });

  it.each([['America/New_York', 'Fri, Jan 22, 7 PM'], ['Asia/Tokyo', 'Sat, Jan 23, 9 AM']])('and the site asks for the reader\'s own: %s', (zone, words) => {
    const before = process.env['TZ'];
    process.env['TZ'] = zone;
    try {
      expect(eventWhen('2027-01-23T00:00:00.000Z', readerZone())).toBe(words);
    } finally {
      if (before === undefined) delete process.env['TZ'];
      else process.env['TZ'] = before;
    }
  });
});

describe('a crew', () => {
  const guild = { name: 'Night Owls' };
  it('says where it stands', () => {
    expect(standingLine({ guild, rank: 2, of: 7 })).toBe('Night Owls is #2 of 7 crews this week');
    expect(standingLine({ guild, rank: 1, of: 7 })).toBe('Night Owls leads 7 crews this week');
    expect(standingLine({ guild, rank: 1, of: 1 })).toBe('Night Owls is the only crew on the board this week');
    expect(standingShort({ guild, rank: 2, of: 7 })).toBe('Night Owls #2 of 7');
  });
});

describe('a film frame', () => {
  it('paints a byte a cell from the palette, and empty cells in the board color', () => {
    const into = new Uint8ClampedArray(12);
    paintFrame({ palette: ['', '#ff0000', '#0000ff'] }, btoa(String.fromCharCode(1, 0, 2)), into, [1, 2, 3]);
    expect([...into]).toEqual([255, 0, 0, 255, 1, 2, 3, 255, 0, 0, 255, 255]);
  });
  it('never writes past the picture', () => {
    const into = new Uint8ClampedArray(4);
    paintFrame({ palette: ['', '#ffffff'] }, btoa(String.fromCharCode(1, 1, 1)), into);
    expect([...into]).toEqual([255, 255, 255, 255]);
  });
});

describe('a staff note on the desk', () => {
  const note = { startsAt: '2027-01-20T10:00:00.000Z', endsAt: '2027-01-21T10:00:00.000Z', endedAt: null };
  it('waits, shows, then is over', () => {
    expect(noteState(note, Date.parse('2027-01-20T09:00:00.000Z'))).toBe('soon');
    expect(noteState(note, Date.parse('2027-01-20T11:00:00.000Z'))).toBe('on');
    expect(noteState(note, Date.parse('2027-01-21T10:00:00.000Z'))).toBe('over');
    expect(noteState({ ...note, endedAt: '2027-01-20T10:30:00.000Z' }, Date.parse('2027-01-20T11:00:00.000Z'))).toBe('over');
  });
});

describe('the room of the week', () => {
  it('names the owner by handle, or says it is the reader\'s own', () => {
    expect(roomWeekLine({ owner: who('ana'), mine: false })).toBe('@ana has the room of the week');
    expect(roomWeekLine({ owner: who('sam'), mine: true })).toBe('Your room is the room of the week');
  });
});
