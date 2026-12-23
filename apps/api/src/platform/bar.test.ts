import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

// The arithmetic lives in @quad/core; its tests stay here, beside the route that reads it.
const { hitBar, barSeason, BAR_COUNTERS } = platform;

const ZONE = 'America/New_York';
const LAUNCH = { day: '2027-01-19', readDay: '2027-02-15', players: [{ by: '2027-01-31', hit: 150, worry: 75 }, { by: '2027-03-13', hit: 500 }] };
const at = (day: string, hour = 17): Date => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00Z`); // noon on campus
const play = (player: string, day: string): platform.ActiveDayRow => ({ player, day, firstAt: at(day), lastAt: at(day) });
const signup = (day: string, over: Partial<platform.SignupRow> = {}): platform.SignupRow => ({ createdAt: at(day), source: null, campaign: null, referred: false, firstPlayAt: null, returned: [], ...over });
const counter = ([metric, key]: readonly [string, string], day: string, n: number): platform.BarCounterRow => ({ day, metric, key, n });

const read = (over: Partial<platform.BarInput> = {}): Record<platform.BarId, platform.BarMeasure> => {
  const measures = hitBar({ now: at('2027-01-25'), zone: ZONE, launch: LAUNCH, active: [], releases: [], counters: [], signups: [], firstPlays: [], shops: [], ...over });
  return Object.fromEntries(measures.map((m) => [m.id, m])) as Record<platform.BarId, platform.BarMeasure>;
};

describe('the hit bar', () => {
  it('lists the eleven measures in the plan’s order, and waits where there is nothing to read', () => {
    const measures = hitBar({ now: at('2027-01-10'), zone: ZONE, launch: LAUNCH, active: [], releases: [], counters: [], signups: [], firstPlays: [], shops: [] });
    expect(measures.map((m) => m.id)).toEqual([...platform.BAR_IDS]);
    for (const m of measures.filter((x) => x.id !== 'players')) expect([m.id, m.value, m.status]).toEqual([m.id, null, 'wait']);
    // A player from before launch does not make the invite number a worry before there is a launch.
    const early = hitBar({ now: at('2027-01-10'), zone: ZONE, launch: LAUNCH, active: [], releases: [], counters: [], signups: [], firstPlays: [at('2027-01-05')], shops: [] });
    expect(early.find((m) => m.id === 'invite')).toMatchObject({ value: null, status: 'wait', note: 'Starts Jan 19' });
    // Zero players before launch is a count, not a worry: the target has not come due.
    expect([measures.at(-1)?.value, measures.at(-1)?.status, measures.at(-1)?.note]).toEqual([0, 'watch', '150 by Jan 31']);
  });

  it('next-day return: of first days whose next day is over, the share who came back', () => {
    const active = [
      play('a', '2027-01-19'), play('a', '2027-01-20'), // back
      play('b', '2027-01-19'), play('b', '2027-01-21'), // skipped the next day
      play('c', '2027-01-24'), // the next day (the 25th) is not over yet
      play('d', '2027-01-10'), play('d', '2027-01-19'), play('d', '2027-01-20'), // first played before launch: not a launch first day
    ];
    const m = read({ active }).next_day;
    expect([m.rate?.k, m.rate?.n, m.value, m.status]).toEqual([1, 2, 0.5, 'hit']);
  });

  it('week-4 retention waits for the fourth week, then reads launch-week players against it', () => {
    const active = [play('a', '2027-01-19'), play('a', '2027-02-09'), play('b', '2027-01-25'), play('c', '2027-01-26'), play('c', '2027-02-10')];
    expect(read({ active, now: at('2027-02-14') }).week4).toMatchObject({ value: null, status: 'wait', note: 'Read after Feb 14' });
    const m = read({ active, now: at('2027-02-15') }).week4;
    // c first played after launch week (Jan 19 to 25), so only a and b are in it.
    expect([m.rate?.k, m.rate?.n, m.status]).toEqual([1, 2, 'hit']);
  });

  it('stickiness averages daily over weekly players, so far and then over the fourth week', () => {
    // Two players in the week; one plays every day and one only on the 19th.
    const active = [play('b', '2027-01-19'), ...['19', '20', '21', '22', '23', '24'].map((d) => play('a', `2027-01-${d}`))];
    const m = read({ active }).sticky;
    // Jan 19: 2 of 2. Jan 20 to 24: 1 of 2. Five days at a half and one at one.
    expect(m.value).toBeCloseTo((1 + 5 * 0.5) / 6, 10);
    expect([m.status, m.note]).toEqual(['hit', 'So far: the last 6 days']);
    expect(read({ active: [play('a', '2027-02-08'), play('b', '2027-02-08'), play('a', '2027-02-14')], now: at('2027-02-20') }).sticky.note).toBe('Feb 8 to Feb 14');
  });

  it('reads the newest pair of weekly games that has closed', () => {
    const back = platform.wilson(3, 10);
    const releases = [{ week: 1, start: '', active: 10, back }, { week: 2, start: '', active: 4, back: null }];
    expect(read({ releases }).weekly).toMatchObject({ value: 0.3, status: 'watch', note: 'Week 1 into the next' });
  });

  it('counter measures divide one day count by another, and worry below their floor', () => {
    const counters = [
      counter(BAR_COUNTERS.feedOpened, '2027-01-19', 60), counter(BAR_COUNTERS.feedOpened, '2027-01-20', 40), counter(BAR_COUNTERS.caughtUp, '2027-01-20', 20),
      counter(BAR_COUNTERS.dailyFinished, '2027-01-19', 200), counter(BAR_COUNTERS.shared, '2027-01-19', 20),
    ];
    const bar = read({ counters });
    expect([bar.caught_up.value, bar.caught_up.status]).toEqual([0.2, 'worry']);
    expect([bar.share.value, bar.share.status]).toEqual([0.1, 'hit']);
  });

  it('the room is not read until it counts, then setup is of players whose first week is over', () => {
    const signups = [signup('2027-01-19'), signup('2027-01-19'), signup('2027-01-27')];
    expect(read({ signups, now: at('2027-01-28') }).room_setup).toMatchObject({ value: null, status: 'wait', note: 'The room is not counting yet' });
    const counters = [counter(BAR_COUNTERS.itemPlaced, '2027-01-20', 9), counter(BAR_COUNTERS.roomSetup, '2027-01-19', 1), counter(BAR_COUNTERS.roomSetup, '2027-01-27', 1), counter(BAR_COUNTERS.roomVisited, '2027-01-26', 6)];
    const active = [play('a', '2027-01-26'), play('b', '2027-01-27'), play('c', '2027-01-22')];
    const bar = read({ signups, counters, active, now: at('2027-01-28') });
    // The player who joined yesterday and already set up is in neither side: their week is not over.
    expect([bar.room_setup.rate?.k, bar.room_setup.rate?.n, bar.room_setup.status]).toEqual([1, 2, 'watch']);
    // Six visits in the last seven days that are over (Jan 21 to 27), three players active in them.
    expect([bar.room_visits.value, bar.room_visits.status]).toEqual([2, 'hit']);
  });

  it('invite factor: players brought in by an invite, per other player, in the first four weeks', () => {
    const signups = [
      signup('2027-01-20', { referred: true, firstPlayAt: at('2027-01-20') }),
      signup('2027-01-21', { source: 'invite', firstPlayAt: at('2027-01-22') }),
      signup('2027-01-21', { referred: true }), // never played
      signup('2027-02-20', { referred: true, firstPlayAt: at('2027-02-20') }), // after the window
    ];
    // Twelve players in the window (two of them brought in), one from before launch who never came
    // back, and one who played only after it: neither of those two is an "other player".
    const active = [...Array.from({ length: 10 }, (_, i) => play(`p${i}`, '2027-01-19')), play('in1', '2027-01-20'), play('in2', '2027-01-22'), play('gone', '2027-01-05'), play('late', '2027-02-20')];
    const m = read({ signups, active, now: at('2027-02-25') }).invite;
    expect([m.value, m.status]).toEqual([0.2, 'watch']);
  });

  it('drops average the season’s claims over shops', () => {
    expect(read({ shops: [{ name: 'A', claims: 70 }, { name: 'B', claims: 40 }] }).drops).toMatchObject({ value: 55, status: 'hit', note: '2 shops, Jan 19 to Feb 15' });
    expect(barSeason('2027-01-19', '2027-02-16')).toEqual({ from: '2027-02-16', to: '2027-03-15' });
    expect(barSeason('2027-01-19', '2027-01-02')).toEqual({ from: '2027-01-19', to: '2027-02-15' });
  });

  it('players: judged against the next target, and as of its day once that has passed', () => {
    const early = Array.from({ length: 70 }, () => at('2027-01-20'));
    const firstPlays = [...early, ...Array.from({ length: 100 }, () => at('2027-02-05'))];
    // Late on Jan 31 the first target is still open: 70 is short of the worry level but not judged a worry yet.
    expect(read({ firstPlays: early, now: at('2027-01-31') }).players).toMatchObject({ value: 70, hit: 150, worry: 75, status: 'watch' });
    // After it, the next target takes over and has no worry level.
    expect(read({ firstPlays, now: at('2027-02-06') }).players).toMatchObject({ value: 170, hit: 500, worry: null, status: 'watch', note: '500 by Mar 13' });
    // Past the last target: counted as of that day.
    expect(read({ firstPlays: [...firstPlays, at('2027-03-20')], now: at('2027-03-25') }).players).toMatchObject({ value: 170, status: 'watch' });
  });
});
