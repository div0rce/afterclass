// The stored cards' own rules (docs/FEED.md §3a): which answer is "you were right", where a crew
// stands, what a staff note may be, how many cards fit, and how a canvas is packed into a frame.
import { describe, expect, it } from 'vitest';
import { feed, type daily } from '@quad/core';
import { addedCard, fitStored, noteDraft, packFrame, standingOf } from './feed-stored.js';

const NOW = new Date('2027-01-20T18:00:00.000Z');
const later = (hours: number): string => new Date(NOW.getTime() + hours * 3_600_000).toISOString();
const answer = (over: Partial<daily.DailyAnswerView>): daily.DailyAnswerView => ({ position: 1, prompt: 'Name a dining hall', kind: 'fact', answer: 'Annex', unlisted: false, addedLate: false, points: 10, count: 2, players: 9, ...over } as daily.DailyAnswerView);

describe('you were right', () => {
  it('is the first late-added answer that scored', () => {
    expect(addedCard('2027-01-19', true, [answer({}), answer({ addedLate: true, answer: 'Annex', points: 40 }), answer({ addedLate: true, answer: 'Other', points: 80 })])).toEqual({ id: 'added:2027-01-19', kind: 'added', day: '2027-01-19', yesterday: true, prompt: 'Name a dining hall', answer: 'Annex', points: 40 });
  });
  it('is nothing when no answer was added, or the added one scored nothing', () => {
    expect(addedCard('2027-01-19', true, [answer({}), answer({ addedLate: true, points: 0 }), answer({ addedLate: true, answer: null })])).toBeNull();
  });
});

describe('a crew on the board', () => {
  const scores = new Map([['a', { score: 40 }], ['b', { score: 40 }], ['c', { score: 10 }], ['d', { score: 0 }]]);
  it('ranks among the crews that scored, sharing a place on a tie', () => {
    expect(standingOf('a', scores)).toEqual({ rank: 1, of: 3 });
    expect(standingOf('b', scores)).toEqual({ rank: 1, of: 3 });
    expect(standingOf('c', scores)).toEqual({ rank: 3, of: 3 });
  });
  it('has no place without a score', () => {
    expect(standingOf('d', scores)).toBeNull();
    expect(standingOf('zz', scores)).toBeNull();
  });
});

describe('a staff note', () => {
  it('is one cleaned line, a page of this site, and a window that ends within two weeks', () => {
    expect(noteDraft({ line: '  Quad ends Friday  ', href: '/events/pixel-rush', endsAt: later(24) }, NOW)).toEqual({ line: 'Quad ends Friday', href: '/events/pixel-rush', startsAt: NOW, endsAt: new Date(later(24)) });
    expect(noteDraft({ line: 'Hi', endsAt: later(24), href: '' }, NOW)).toMatchObject({ href: null });
  });
  it.each([
    [{ endsAt: later(1) }],
    [{ line: '   ', endsAt: later(1) }],
    [{ line: 'x'.repeat(feed.NOTE_MAX + 1), endsAt: later(1) }],
    [{ line: 'Hi', endsAt: 'soon' }],
    [{ line: 'Hi', endsAt: later(-1) }],
    [{ line: 'Hi', startsAt: later(5), endsAt: later(4) }],
    [{ line: 'Hi', endsAt: later(24 * 14 + 1) }],
    [{ line: 'Hi', endsAt: later(1), href: 'https://example.com' }],
    [{ line: 'Hi', endsAt: later(1), href: '//example.com' }],
    [{ line: 'Hi', endsAt: later(1), href: '/a?b=c' }],
    [{ line: 'Hi', endsAt: later(1), href: 'javascript:alert(1)' }],
    [{ line: 'Hi', endsAt: later(1), href: 7 }],
  ])('refuses %j', (input) => {
    expect(noteDraft(input, NOW)).toHaveProperty('error');
  });
});

describe('how many stored cards fit', () => {
  it('keeps room for Today and the news floor, yours before the campus', () => {
    const yours = Array.from({ length: 6 }, (_, i) => ({ id: `y${i}`, kind: 'territory' }) as unknown as feed.YoursCard);
    const campus = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, kind: 'note' }) as unknown as feed.CampusCard);
    const kept = fitStored(yours, campus);
    expect(kept).toHaveLength(feed.CATCH_UP_MAX - 1 - feed.NEWS_FLOOR);
    expect(kept.every((c) => c.id.startsWith('y'))).toBe(true);
    // Somebody with one thing of their own still hears from the campus.
    expect(fitStored(yours.slice(0, 1), campus).map((c) => c.id)).toEqual(['y0', 'c0', 'c1'].slice(0, kept.length));
  });
});

describe('a timelapse frame', () => {
  const hex = (c: number): string => `#00000${c}`;
  it('is a byte a cell, numbering colors as they are met, with 0 for empty', () => {
    const palette = [''];
    const frame = [...Buffer.from(packFrame(3, 2, 1, [{ x: 0, y: 0, color: 5 }, { x: 2, y: 1, color: 7 }, { x: 1, y: 1, color: 5 }], palette, hex), 'base64')];
    expect(frame).toEqual([1, 0, 0, 0, 1, 2]);
    expect(palette).toEqual(['', '#000005', '#000007']);
  });
  it('samples a big canvas by a whole step and ignores cells off it', () => {
    const palette = [''];
    const frame = [...Buffer.from(packFrame(4, 4, 2, [{ x: 0, y: 0, color: 1 }, { x: 1, y: 1, color: 2 }, { x: 2, y: 2, color: 3 }, { x: 9, y: 9, color: 4 }], palette, hex), 'base64')];
    expect(frame).toEqual([1, 0, 0, 2]);
  });
});
