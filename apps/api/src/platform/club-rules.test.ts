// The rules of clubs, what's on, the hall race and the top played row (docs/CLUBS.md), and reading a
// time an officer typed as the campus's own clock.
import { describe, expect, it } from 'vitest';
import { clubs, platform } from '@quad/core';
import { onCampusClock } from './clubs.js';

const NY = 'America/New_York';

describe("what's on", () => {
  const event = (id: string, at: string) => ({ id, at });
  const dayOf = (at: Date): string => platform.localDay(at, NY);

  it('puts today first, even when it is empty, and last night\'s that is still on under it', () => {
    const days = clubs.byDay([event('late', '2027-01-23T04:30:00.000Z'), event('sat', '2027-01-24T00:00:00.000Z'), event('fri', '2027-01-23T01:00:00.000Z')], dayOf, '2027-01-23');
    expect(days.map((d) => [d.day, d.events.map((e) => e.id)])).toEqual([['2027-01-23', ['fri', 'late', 'sat']]]);
    expect(clubs.byDay([event('sun', '2027-01-25T00:00:00.000Z')], dayOf, '2027-01-22').map((d) => [d.day, d.events.length])).toEqual([['2027-01-22', 0], ['2027-01-24', 1]]);
  });

  it('tells members the day before and on the day, no other time', () => {
    expect(['2027-01-20', '2027-01-21', '2027-01-22', '2027-01-23'].map((today) => clubs.remindOn('2027-01-22', today))).toEqual([null, 'tomorrow', 'today', null]);
  });

  it('has the numbers the page promises', () => {
    expect([clubs.EVENTS_A_WEEK, clubs.REPLY_KEEP_DAYS, clubs.HALL_MIN, clubs.TOP_GAMES_MIN, clubs.TOP_PLAYERS_MIN, clubs.RACE_DAYS]).toEqual([5, 30, 10, 3, 20, 7]);
    for (const bad of ['', 'crew', 'House', null, 1]) expect(clubs.isClubKind(bad)).toBe(false);
    for (const bad of ['', 'https://x.test/a.png', null, 'constructor']) expect(clubs.isPicture(bad)).toBe(false);
  });
});

describe('a time typed by an officer', () => {
  it('is the campus clock, in winter, in summer and on the nights the clocks change', () => {
    const read = (raw: unknown) => onCampusClock(raw, NY)?.toISOString() ?? null;
    expect(read('2027-01-22T19:00')).toBe('2027-01-23T00:00:00.000Z');
    expect(read('2027-07-02T19:00')).toBe('2027-07-02T23:00:00.000Z');
    expect(read('2027-03-14T19:00')).toBe('2027-03-14T23:00:00.000Z');
    expect(read('2027-11-07T19:30')).toBe('2027-11-08T00:30:00.000Z');
    expect(read('2027-11-07T00:00')).toBe('2027-11-07T04:00:00.000Z');
    // The last hour of each of those days, when counting from midnight lands on another day.
    expect(read('2027-03-14T23:30')).toBe('2027-03-15T03:30:00.000Z');
    expect(read('2027-11-07T23:30')).toBe('2027-11-08T04:30:00.000Z');
    for (const bad of ['', '2027-02-30T10:00', '2027-01-22', '2027-01-22T25:00', '2027-01-22T19:00Z', 5, null]) expect(read(bad), String(bad)).toBeNull();
  });
});

describe('the hall race', () => {
  const row = (id: string, total: number, players = 10) => ({ id, name: id, total, players });

  it('runs the first seven days of a semester, opens two weeks before and keeps its result a week', () => {
    const at = (today: string) => clubs.raceOn('2027-01-19', today)?.state ?? null;
    expect([at('2027-01-04'), at('2027-01-05'), at('2027-01-18'), at('2027-01-19'), at('2027-01-25'), at('2027-01-26'), at('2027-02-01'), at('2027-02-02')]).toEqual([null, 'soon', 'soon', 'on', 'on', 'over', 'over', null]);
  });

  it('leaves a hall out until ten people there count, and level halls share a place', () => {
    expect(clubs.hallBoard([row('a', 900, 9), row('b', 50), row('d', 80, 12), row('c', 80)]).map((h) => [h.id, h.rank])).toEqual([['c', 1], ['d', 1], ['b', 3]]);
    expect(clubs.hallBoard([row('a', 900, 9)])).toEqual([]);
  });

  it('counts nothing that was bought, traded or given', () => {
    for (const kind of clubs.RACE_KINDS) expect(kind).not.toMatch(/purchase|market|trade|gift|grant|refund|refer|plus|sponsor|drop/);
  });
});

describe('top played this week', () => {
  const played = (id: string, players: number) => ({ id, players });
  const offered = ['quad', 'daily', 'rps', 'squirrels'];

  it('waits for three games with twenty players each, then orders them by different people', () => {
    expect(clubs.topPlayed([played('quad', 90), played('daily', 30), played('rps', 19)], offered)).toEqual([]);
    expect(clubs.topPlayed([played('quad', 20), played('daily', 30), played('rps', 20), played('squirrels', 3)], offered).map((g) => g.id)).toEqual(['daily', 'quad', 'rps']);
  });

  it('leaves out a game the campus does not offer, which also does not count to the three', () => {
    expect(clubs.topPlayed([played('quad', 20), played('daily', 30), played('elsewhere', 99)], offered)).toEqual([]);
  });
});
