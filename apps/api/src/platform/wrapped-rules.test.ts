// @quad/core wrapped — the rules behind Semester Wrapped (docs/WRAPPED.md): which term, the day it
// opens, the span it counts, and the number on every card. The stored rows behind those numbers are
// checked against Postgres in __tests__/platform-wrapped.integration.test.ts.
import { describe, expect, it } from 'vitest';
import { wrapped, type platform } from '@quad/core';
import { RUTGERS_NB_2026_27 as NB, WRAPPED_SINCE } from '@quad/config';

const ms = (iso: string): number => Date.parse(iso);
const at = (iso: string) => wrapped.wrappedAt(NB, ms(iso));
const NOTHING: wrapped.WrappedStats = { days: [], dailies: 0, pixels: 0, matchesWon: 0, drops: 0, items: 0, tickets: 0 };

describe('the term and the day it opens', () => {
  it('opens on the last day of classes: the day before reading days, else before finals, else the term\'s last day', () => {
    expect(wrapped.lastClassDay({ endsOn: '2027-05-12', readingDays: { name: 'r', startsOn: '2027-05-04', endsOn: '2027-05-05' }, finals: { name: 'f', startsOn: '2027-05-06', endsOn: '2027-05-12' } })).toBe('2027-05-03');
    expect(wrapped.lastClassDay({ endsOn: '2027-05-12', finals: { name: 'f', startsOn: '2027-05-06', endsOn: '2027-05-12' } })).toBe('2027-05-05');
    expect(wrapped.lastClassDay({ endsOn: '2027-05-12' })).toBe('2027-05-12');
    // Across a month's edge.
    expect(wrapped.lastClassDay({ endsOn: '2027-05-12', readingDays: { name: 'r', startsOn: '2027-05-01', endsOn: '2027-05-02' } })).toBe('2027-04-30');
  });

  it('is early from the first day of classes and opens at campus midnight on May 3, 2027', () => {
    // Jan 19 00:00 in New Brunswick is 05:00 UTC (EST); May 3 00:00 is 04:00 UTC (EDT).
    const early = at('2027-01-19T05:00:00Z');
    expect(early.state).toBe('early');
    expect(early.state !== 'none' && early.term).toEqual({ code: '2027SP', title: 'Spring 2027', startsOn: '2027-01-19', opensOn: '2027-05-03', from: ms('2027-01-19T05:00:00Z'), to: ms('2027-05-03T04:00:00Z') });
    expect(at('2027-05-03T03:59:59Z').state).toBe('early');
    expect(at('2027-05-03T04:00:00Z').state).toBe('open');
  });

  it('stays open through finals and the summer, and its span never moves', () => {
    const first = at('2027-05-03T04:00:00Z');
    for (const iso of ['2027-05-10T12:00:00Z', '2027-06-15T12:00:00Z', '2027-08-19T12:00:00Z']) {
      expect(at(iso), iso).toEqual(first);
    }
  });

  it('gives the fall its own Wrapped, open through winter break until spring classes start', () => {
    expect(at('2026-12-09T12:00:00Z').state).toBe('early');
    const open = at('2026-12-23T12:00:00Z');
    expect(open.state).toBe('open');
    expect(open.state !== 'none' && [open.term.code, open.term.title, open.term.startsOn, open.term.opensOn]).toEqual(['2026FA', 'Fall 2026', '2026-09-01', '2026-12-10']);
    expect(at('2027-01-19T04:59:59Z').state).toBe('open');
    expect(at('2027-01-19T05:00:00Z').state !== 'none' && (at('2027-01-19T05:00:00Z') as { term: wrapped.WrappedTerm }).term.code).toBe('2027SP');
  });

  it('gives a term that began before the campus joined no Wrapped, and every later term one', () => {
    const since = '2027-01-01';
    expect(wrapped.wrappedAt(NB, ms('2026-12-23T12:00:00Z'), since)).toEqual({ state: 'none' });
    expect(wrapped.wrappedAt(NB, ms('2026-10-01T12:00:00Z'), since)).toEqual({ state: 'none' });
    expect(wrapped.wrappedAt(NB, ms('2027-02-01T12:00:00Z'), since).state).toBe('early');
    expect(wrapped.wrappedAt(NB, ms('2027-05-03T04:00:00Z'), since)).toEqual(at('2027-05-03T04:00:00Z'));
    // A term that begins on the day itself counts.
    expect(wrapped.wrappedAt(NB, ms('2027-02-01T12:00:00Z'), '2027-01-19').state).toBe('early');
    expect(wrapped.wrappedAt(NB, ms('2027-02-01T12:00:00Z'), '2027-01-20')).toEqual({ state: 'none' });
    // Rutgers starts with spring 2027.
    expect(WRAPPED_SINCE['ten_rutgers']).toBe('2027-01-01');
  });

  it('is nothing without a calendar, before its first term and after its last day', () => {
    expect(wrapped.wrappedAt(undefined, ms('2027-05-03T12:00:00Z'))).toEqual({ state: 'none' });
    expect(wrapped.wrappedAt({ ...NB, terms: [] }, ms('2027-05-03T12:00:00Z'))).toEqual({ state: 'none' });
    expect(at('2026-08-31T12:00:00Z')).toEqual({ state: 'none' });
    expect(at('2027-08-20T04:00:00Z')).toEqual({ state: 'none' });
  });

  it('reads a campus on another clock by that clock', () => {
    const west: platform.CampusCalendar = { ...NB, timeZone: 'America/Los_Angeles' };
    expect(wrapped.wrappedAt(west, ms('2027-05-03T06:59:59Z')).state).toBe('early');
    expect(wrapped.wrappedAt(west, ms('2027-05-03T07:00:00Z')).state).toBe('open');
  });
});

describe('the number on each card', () => {
  it('counts days played once each, whatever order they come in', () => {
    expect(wrapped.numbers({ ...NOTHING, days: ['2027-02-02', '2027-01-20', '2027-02-02'] }).days).toBe(2);
  });

  it('finds the longest run of days in a row', () => {
    expect(wrapped.longestRun([])).toBe(0);
    expect(wrapped.longestRun(['2027-02-01'])).toBe(1);
    expect(wrapped.longestRun(['2027-02-01', '2027-02-03', '2027-02-05'])).toBe(1);
    expect(wrapped.longestRun(['2027-02-03', '2027-02-01', '2027-02-02', '2027-02-02', '2027-02-07', '2027-02-08'])).toBe(3);
    // Across a month's end, a leap day that is not there, and the night the clocks change.
    expect(wrapped.longestRun(['2027-02-27', '2027-02-28', '2027-03-01', '2027-03-02'])).toBe(4);
    expect(wrapped.longestRun(['2027-03-13', '2027-03-14', '2027-03-15'])).toBe(3);
    // A later, longer run wins; an equal one does not shorten it.
    expect(wrapped.longestRun(['2027-01-19', '2027-01-20', '2027-04-01', '2027-04-02', '2027-04-03', '2027-04-10', '2027-04-11', '2027-04-12'])).toBe(3);
  });

  it('passes each stored count through as it is, and never shows less than nothing', () => {
    expect(wrapped.numbers({ days: ['2027-02-01', '2027-02-02'], dailies: 31, pixels: 1204, matchesWon: 7, drops: 3, items: 12, tickets: 2460 }))
      .toEqual({ days: 2, streak: 2, daily: 31, pixels: 1204, matches: 7, drops: 3, items: 12, tickets: 2460 });
    expect(wrapped.numbers({ ...NOTHING, dailies: -4, pixels: Number.NaN, tickets: 9.9 })).toMatchObject({ daily: 0, pixels: 0, tickets: 9 });
  });
});

describe('the cards', () => {
  it('gives a player who did nothing no cards', () => {
    expect(wrapped.cardsOf(NOTHING)).toEqual([]);
  });

  it('shows one card for each number above zero, in the fixed order', () => {
    const cards = wrapped.cardsOf({ days: ['2027-02-01', '2027-02-02', '2027-02-09'], dailies: 3, pixels: 0, matchesWon: 1, drops: 0, items: 2, tickets: 150 });
    expect(cards).toEqual([{ kind: 'days', n: 3 }, { kind: 'streak', n: 2 }, { kind: 'daily', n: 3 }, { kind: 'matches', n: 1 }, { kind: 'items', n: 2 }, { kind: 'tickets', n: 150 }]);
    expect(cards.map((c) => wrapped.CARD_KINDS.indexOf(c.kind))).toEqual([...cards.keys()].map((i) => wrapped.CARD_KINDS.indexOf((cards[i] as wrapped.WrappedCard).kind)).sort((a, b) => a - b));
  });

  it('does not call one day a run', () => {
    expect(wrapped.cardsOf({ ...NOTHING, days: ['2027-02-01', '2027-02-05'] })).toEqual([{ kind: 'days', n: 2 }]);
  });

  it('has every kind, each with a line that reads on from one and from many', () => {
    for (const kind of wrapped.CARD_KINDS) {
      expect(wrapped.isCardKind(kind)).toBe(true);
      expect(wrapped.cardLine(kind, 1), kind).not.toBe(wrapped.cardLine(kind, 2));
      expect(wrapped.cardLine(kind, 2), kind).toBe(wrapped.cardLine(kind, 2000));
    }
    expect(wrapped.isCardKind('rank')).toBe(false);
    expect(wrapped.cardLine('days', 1)).toBe('day you showed up');
    expect(wrapped.cardLine('pixels', 1204)).toBe('pixels on the Quad');
  });

  it('draws the number whole, grouped by thousands, and says the card in one sentence', () => {
    expect(wrapped.cardNumber(7)).toBe('7');
    expect(wrapped.cardNumber(12460)).toBe('12,460');
    expect(wrapped.cardText({ kind: 'tickets', n: 2460 }, { title: 'Spring 2027' })).toBe('2,460 tickets earned, Spring 2027');
    expect(wrapped.cardText({ kind: 'drops', n: 1 }, { title: 'Fall 2026' })).toBe('1 drop found, Fall 2026');
  });
});
