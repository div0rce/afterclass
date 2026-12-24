import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { loadWeeks } from '@quad/config/games';
import { playDay } from './play.js';

// Active players, return across release weeks and MRR (docs/ANALYTICS.md §13.5-§13.7). The
// arithmetic lives in @quad/core; its tests stay here, beside the route, as for the Growth report.
const { activeCounts, lastEndedDay, mrr, releaseReturns, releaseWeeks } = platform;
type Row = platform.ActiveDayRow;

const NY = 'America/New_York';
const TENANT = 'ten_rutgers'; // runs on America/New_York (@quad/config TENANTS)

/** A day row for a play at `at`, filed under its campus day exactly as the API files it. */
const play = (player: string, at: string): Row => ({ player, day: playDay({ tenantId: TENANT, at: new Date(at) }), firstAt: new Date(at), lastAt: new Date(at) });

describe('DAU, WAU and MAU', () => {
  it('counts distinct players over 1, 7 and 28 campus days ending on the day given', () => {
    const rows = [play('a', '2026-12-10T15:00:00Z'), play('a', '2026-12-10T16:00:00Z'), play('b', '2026-12-05T15:00:00Z'), play('c', '2026-11-14T15:00:00Z'), play('d', '2026-11-12T15:00:00Z')];
    const c = activeCounts(rows, '2026-12-10');
    expect([c.dau, c.wau, c.mau]).toEqual([1, 2, 3]); // d is 29 days back: outside the 28
    expect([c.stickiness.k, c.stickiness.n]).toEqual([1, 3]);
  });

  it('puts a play on the campus day across the spring daylight-saving change', () => {
    // 2027-03-14 is the spring change in New York: midnight starting Mar 15 is 04:00Z, not 05:00Z.
    const before = play('late', '2027-03-15T03:59:00Z');
    const after = play('early', '2027-03-15T04:00:00Z');
    expect([before.day, after.day]).toEqual(['2027-03-14', '2027-03-15']);
    expect(activeCounts([before, after], '2027-03-14').dau).toBe(1);
    expect(activeCounts([before, after], '2027-03-15').dau).toBe(1);
  });

  it('puts a play on the campus day across the autumn change', () => {
    // 2027-11-07 is the autumn change: midnight starting Nov 7 is 04:00Z, starting Nov 8 is 05:00Z.
    const rows = [play('a', '2027-11-07T03:59:00Z'), play('b', '2027-11-07T04:00:00Z'), play('c', '2027-11-08T04:59:00Z'), play('d', '2027-11-08T05:00:00Z')];
    expect(rows.map((r) => r.day)).toEqual(['2027-11-06', '2027-11-07', '2027-11-07', '2027-11-08']);
    expect(activeCounts(rows, '2027-11-07').dau).toBe(2);
  });

  it('counts a day only once it has ended on the campus clock', () => {
    expect(lastEndedDay(new Date('2027-03-15T03:59:00Z'), [NY])).toBe('2027-03-13');
    expect(lastEndedDay(new Date('2027-03-15T04:00:00Z'), [NY])).toBe('2027-03-14');
    // Every campus shown: the day that has ended on all of them.
    expect(lastEndedDay(new Date('2027-03-15T04:00:00Z'), [NY, 'America/Los_Angeles'])).toBe('2027-03-13');
  });
});

describe('return across release weeks', () => {
  // The schedule the arcade shows and the Growth route reads (@quad/config/games): Week 01 opens at
  // launch, every later week at campus midnight on a Monday (ADR-0031).
  const schedule = (week1At: string) => loadWeeks({ AFTERCLASS_WEEK1_AT: week1At }).map((w) => ({ week: w.week, releaseAt: new Date(w.startsAt!) }));
  const weeks = releaseWeeks(schedule('2026-12-01T22:00:00Z'));
  const AFTER_WEEK_2 = new Date('2026-12-14T05:00:00Z');

  it('follows the schedule: week 1 starts at launch, each later week on a Monday at campus midnight', () => {
    expect(weeks.slice(0, 3).map((w) => [w.week, w.start.toISOString(), w.end.toISOString()])).toEqual([
      [1, '2026-12-01T22:00:00.000Z', '2026-12-07T05:00:00.000Z'],
      [2, '2026-12-07T05:00:00.000Z', '2026-12-14T05:00:00.000Z'],
      [3, '2026-12-14T05:00:00.000Z', '2026-12-21T05:00:00.000Z'],
    ]);
  });

  it('counts a player active in weeks 1 and 2 as back, and one active only in week 1 as not', () => {
    const rows = [play('both', '2026-12-02T15:00:00Z'), play('both', '2026-12-10T15:00:00Z'), play('once', '2026-12-03T15:00:00Z')];
    const [w1, w2] = releaseReturns(rows, weeks, AFTER_WEEK_2);
    expect(w1?.week).toBe(1);
    expect(w1?.active).toBe(2);
    expect([w1?.back?.k, w1?.back?.n]).toEqual([1, 2]);
    // Week 3 has not ended, so week 2's return is not due yet.
    expect(w2?.back).toBeNull();
  });

  it('uses the week boundary itself: a play a minute before Monday starts is the week before', () => {
    // Sunday night on campus, a minute before week 2 opens at 05:00Z: still week 1, so not a return.
    const rows = [play('x', '2026-12-02T15:00:00Z'), play('x', '2026-12-07T04:59:00Z')];
    expect(releaseReturns(rows, weeks, AFTER_WEEK_2)[0]?.back?.k).toBe(0);
    // A minute later: week 2.
    const later = [play('x', '2026-12-02T15:00:00Z'), play('x', '2026-12-07T05:00:00Z')];
    expect(releaseReturns(later, weeks, AFTER_WEEK_2)[0]?.back?.k).toBe(1);
  });

  it('puts a day in both weeks only when it has plays on both sides of the boundary', () => {
    // A stored day whose first and last play sit either side of week 2's opening.
    const spans: Row = { player: 'y', day: '2026-12-06', firstAt: new Date('2026-12-06T15:00:00Z'), lastAt: new Date('2026-12-07T06:00:00Z') };
    expect(releaseReturns([spans], weeks, AFTER_WEEK_2)[0]?.back?.k).toBe(1);
  });

  it('follows the break-aware schedule: week 4 runs over winter break to week 5 on Jan 25', () => {
    // Counted straight, week 5 would start Dec 28, inside winter break (ADR-0018). Jan 18 is still
    // before spring classes, so the first Monday back is Jan 25.
    expect(weeks.slice(3).map((w) => [w.week, w.start.toISOString(), w.end.toISOString()])).toEqual([
      [4, '2026-12-21T05:00:00.000Z', '2027-01-25T05:00:00.000Z'],
      [5, '2027-01-25T05:00:00.000Z', '2027-02-01T05:00:00.000Z'],
    ]);
    // A player who plays before the break and again after week 5 opens came back.
    const rows = [play('z', '2026-12-23T01:00:00Z'), play('z', '2027-01-26T15:00:00Z')];
    const w4 = releaseReturns(rows, weeks, new Date('2027-02-01T05:00:00Z')).find((w) => w.week === 4);
    expect([w4?.active, w4?.back?.k]).toEqual([1, 1]);
  });

  it('shows no week that has not started', () => {
    expect(releaseReturns([], weeks, new Date('2026-12-05T00:00:00Z')).map((w) => w.week)).toEqual([1]);
  });
});

describe('MRR', () => {
  const NOW = new Date('2026-12-10T12:00:00Z');
  const sub = (over: Partial<Extract<platform.RevenueLine, { kind: 'subscription' }>> = {}): platform.RevenueLine => ({
    kind: 'subscription', status: 'active', amountCents: 499, currency: 'usd', currentPeriodEnd: new Date('2027-01-01T00:00:00Z'), ...over,
  });

  it('includes an active Afterclass+ subscription and excludes a one-off sponsor payment', () => {
    const m = mrr([sub(), { kind: 'one_off', source: 'sponsor', amountCents: 24_900, currency: 'usd' }, { kind: 'one_off', source: 'catalogue', amountCents: 999, currency: 'usd' }], NOW);
    expect(m).toEqual({ cents: { usd: 499 }, subscriptions: 1, unpriced: 0 });
  });

  it('counts a cancelling one until its period ends, and nothing that is not active', () => {
    const lines = [
      sub(),
      sub({ status: 'trialing' }),
      sub({ status: 'past_due' }),
      sub({ status: 'canceled' }),
      sub({ currentPeriodEnd: NOW }), // period over
      sub({ amountCents: null }), // no amount stored: counted apart, never guessed
    ];
    expect(mrr(lines, NOW)).toEqual({ cents: { usd: 499 }, subscriptions: 1, unpriced: 1 });
  });
});
