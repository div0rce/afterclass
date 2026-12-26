import { describe, expect, it } from 'vitest';
import { platform as p } from '@quad/core';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';
import { streakView } from './streaks.js';

const NY = 'America/New_York';
const R = DEFAULT_REWARDS.retention;
const none: ReturnType<typeof p.dailiesFor> = [];

/** Play once on each day in `days`, from an empty streak. */
function run(days: readonly string[], rules = R): p.StreakState {
  let s = p.EMPTY_STREAK;
  for (const d of days) s = p.onPlay(s, d, 1, rules, none)?.next ?? s;
  return s;
}

const span = (from: string, n: number): string[] => Array.from({ length: n }, (_, i) => p.addDays(from, i));

describe('campus days', () => {
  it('reads the day on the campus clock, not UTC', () => {
    // 11:30 pm in New Brunswick is already the next day in UTC.
    expect(p.localDay(new Date('2026-12-07T04:30:00Z'), NY)).toBe('2026-12-06');
    expect(p.localDay(new Date('2026-12-07T05:00:00Z'), NY)).toBe('2026-12-07');
    expect(p.localDay(new Date('2026-12-07T04:30:00Z'), 'UTC')).toBe('2026-12-07');
  });

  it('finds the next campus midnight, across both DST changes', () => {
    expect(p.nextMidnight(new Date('2026-12-06T17:00:00Z'), NY).toISOString()).toBe('2026-12-07T05:00:00.000Z');
    // Spring forward (Mar 8 2026, 2 am): the day after is on EDT.
    expect(p.nextMidnight(new Date('2026-03-08T12:00:00Z'), NY).toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(p.nextMidnight(new Date('2026-03-07T12:00:00Z'), NY).toISOString()).toBe('2026-03-08T05:00:00.000Z');
    // Fall back (Nov 1 2026, 2 am): a 25-hour day.
    expect(p.nextMidnight(new Date('2026-11-01T12:00:00Z'), NY).toISOString()).toBe('2026-11-02T05:00:00.000Z');
    expect(p.nextMidnight(new Date('2026-10-31T12:00:00Z'), NY).toISOString()).toBe('2026-11-01T04:00:00.000Z');
    // Just after midnight on a change day, before the 2 am change: the clock's offset now is not the
    // one at the coming midnight, so it has to be read at midnight itself.
    expect(p.nextMidnight(new Date('2026-11-01T04:30:00Z'), NY).toISOString()).toBe('2026-11-02T05:00:00.000Z'); // 12:30 am EDT
    expect(p.nextMidnight(new Date('2026-03-08T05:30:00Z'), NY).toISOString()).toBe('2026-03-09T04:00:00.000Z'); // 12:30 am EST
    // A moment before midnight still counts down to that midnight, not the next.
    expect(p.nextMidnight(new Date('2026-12-07T04:59:59Z'), NY).toISOString()).toBe('2026-12-07T05:00:00.000Z');
    expect(p.nextMidnight(new Date('2026-12-07T05:00:00Z'), NY).toISOString()).toBe('2026-12-08T05:00:00.000Z');
  });

  it('counts calendar days, whatever the clock did', () => {
    expect(p.daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(p.daysBetween('2026-10-31', '2026-11-02')).toBe(2);
    expect(p.daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(p.daysBetween('2026-12-08', '2026-12-07')).toBe(-1);
  });
});

describe('streaks', () => {
  it('grows one a day and counts a day once', () => {
    const s = run(['2026-12-01', '2026-12-01', '2026-12-02', '2026-12-03']);
    expect(s).toMatchObject({ current: 3, best: 3, lastDay: '2026-12-03' });
  });

  it('earns a freeze every 7 days, holding at most 2', () => {
    expect(run(span('2026-11-01', 6)).freezes).toBe(0);
    expect(run(span('2026-11-01', 7)).freezes).toBe(1);
    expect(run(span('2026-11-01', 14)).freezes).toBe(2);
    expect(run(span('2026-11-01', 21)).freezes).toBe(2);
  });

  it('spends a held freeze on a missed day, and the streak carries on', () => {
    const s = run(span('2026-11-01', 7)); // 7 days, one freeze
    const o = p.onPlay(s, '2026-11-09', 1, R, none); // missed Nov 8
    expect(o).toMatchObject({ froze: 1, next: { current: 8, freezes: 0 } });
  });

  it('restarts when more days were missed than freezes held, and keeps the freezes', () => {
    const s = run(span('2026-11-01', 7));
    const o = p.onPlay(s, '2026-11-10', 1, R, none); // missed Nov 8 and 9, holds 1
    expect(o).toMatchObject({ froze: 0, next: { current: 1, best: 7, freezes: 1 } });
  });

  it('ignores a late report from an earlier day', () => {
    expect(p.onPlay(run(['2026-12-05']), '2026-12-04', 1, R, none)).toBeNull();
  });

  it('pays a comeback once per absence of 7 days or more, at most every 30 days', () => {
    const s = run(['2026-11-01']);
    expect(p.onPlay(s, '2026-11-07', 1, R, none)?.comebackFrom).toBeNull(); // 6 days: not an absence
    const back = p.onPlay(s, '2026-11-08', 1, R, none);
    expect(back?.comebackFrom).toBe('2026-11-01');
    const again = p.onPlay(back!.next, '2026-11-08', 1, R, none); // a second play that day
    expect(again?.comebackFrom).toBeNull();
    const soon = p.onPlay(back!.next, '2026-11-20', 1, R, none); // away 12 days, but only 12 since the last bonus
    expect(soon?.comebackFrom).toBeNull();
    const later = p.onPlay(soon!.next, '2026-12-10', 1, R, none); // 20 days away, 32 since the last bonus
    expect(later?.comebackFrom).toBe('2026-11-20');
  });

  it('reads a streak honestly before today is played', () => {
    const s = run(span('2026-11-01', 7)); // through Nov 7, one freeze
    expect(p.viewStreak(s, '2026-11-07', R)).toMatchObject({ current: 7, playedToday: true, freezesNeeded: 0 });
    expect(p.viewStreak(s, '2026-11-08', R)).toMatchObject({ current: 7, playedToday: false, freezesNeeded: 0 });
    expect(p.viewStreak(s, '2026-11-09', R)).toMatchObject({ current: 7, freezesNeeded: 1 });
    expect(p.viewStreak(s, '2026-11-10', R)).toMatchObject({ current: 0, freezesNeeded: 0 });
    expect(p.viewStreak(p.EMPTY_STREAK, '2026-11-10', R)).toMatchObject({ current: 0, comebackDue: false });
  });
});

describe('dailies', () => {
  it('draws the same three for everyone on a campus that day, and others the next', () => {
    const a = p.dailiesFor(R, 'rutgers', '2026-12-06');
    expect(a).toHaveLength(3);
    expect(p.dailiesFor(R, 'rutgers', '2026-12-06')).toEqual(a);
    expect([...a].sort((x, y) => x.count - y.count)).toEqual(a);
    const week = new Set(span('2026-12-01', 14).map((d) => JSON.stringify(p.dailiesFor(R, 'rutgers', d))));
    expect(week.size).toBeGreaterThan(1);
  });

  it('completes a daily once, on the play that reaches it', () => {
    const todays = [{ count: 1, tickets: 15 }, { count: 5, tickets: 20 }];
    const first = p.onPlay(p.EMPTY_STREAK, '2026-12-06', 1, R, todays)!;
    expect(first.completed).toEqual([{ count: 1, tickets: 15 }]);
    let s = first.next;
    const done: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const o = p.onPlay(s, '2026-12-06', 1, R, todays)!;
      done.push(...o.completed.map((d) => d.count));
      s = o.next;
    }
    expect(done).toEqual([5]);
    // A new day starts from zero.
    expect(p.onPlay(s, '2026-12-07', 1, R, todays)!.completed).toEqual([{ count: 1, tickets: 15 }]);
  });

  it('shows progress against the true score and the true deadline', () => {
    const s = { ...run(['2026-12-06']), dayScore: 7 };
    const v = streakView(s, 'ten_rutgers', new Date('2026-12-06T20:00:00Z'), R);
    expect(v.day).toBe('2026-12-06');
    expect(v.endsAt).toBe('2026-12-07T05:00:00.000Z');
    for (const d of v.dailies) expect(d).toMatchObject({ progress: Math.min(7, d.goal), done: d.goal <= 7 });
    expect(v.rules.join(' ')).toContain('uses one freeze automatically');
    expect(v.standing).toBe(p.streakStanding(v));
  });

  it('says where a streak stands in one line, for the site and the app alike', () => {
    const at = { current: 4, best: 9, playedToday: false, freezesNeeded: 0 };
    expect(p.streakStanding({ ...at, playedToday: true })).toBe('Today counts. Come back tomorrow to make it 5.');
    expect(p.streakStanding(at)).toBe('Play any game before campus midnight to make it 5.');
    expect(p.streakStanding({ ...at, freezesNeeded: 1 })).toBe('You missed a day. Play today and a freeze covers it.');
    expect(p.streakStanding({ ...at, freezesNeeded: 2 })).toBe('You missed 2 days. Play today and 2 freezes cover them.');
    expect(p.streakStanding({ ...at, current: 0 })).toBe('Your streak ended. Play today to start a new one.');
    expect(p.streakStanding({ ...at, current: 0, best: 0 })).toBe('Play any game today to start a streak.');
  });

  it('gives every number its rules name as a number, for a picture to draw from', () => {
    const v = streakView(run(['2026-12-06']), 'ten_rutgers', new Date('2026-12-06T20:00:00Z'), R);
    expect(v).toMatchObject({
      maxFreezes: R.maxFreezes,
      freezePrice: R.freezePrice,
      freezeEvery: R.freezeEvery,
      comebackTickets: R.comeback,
      comebackAfterDays: R.comebackAfterDays,
      comebackCooldownDays: R.comebackCooldownDays,
    });
    // The sentences and the numbers are the same rules: no number in a sentence that is not also sent bare.
    const said = v.rules.join(' ');
    for (const n of [v.maxFreezes, v.freezeEvery, v.freezePrice, v.comebackAfterDays, v.comebackTickets, v.comebackCooldownDays]) expect(said).toContain(String(n));
  });
});

describe('reward table', () => {
  it('keeps the retention numbers sane', () => {
    const r = mergeRewards({ retention: { freezeEvery: 0, freezePrice: 0, dailiesPerDay: 9, comebackAfterDays: 0 } }).retention;
    expect(r).toMatchObject({ freezeEvery: 1, freezePrice: 1, dailiesPerDay: 3, comebackAfterDays: 2 });
  });
});
