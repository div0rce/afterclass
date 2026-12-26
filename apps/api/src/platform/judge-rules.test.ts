// The judge's arithmetic and rules (ADR-0046, packages/core/src/platform/judge.ts), without a database.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { platform as rules } from '@quad/core';
import { planHash } from './judge.js';
import { mergeRewards } from './rewards.js';

const DAY = 86_400_000;
const START = new Date('2027-03-01T10:00:00Z');
const day = (n: number, extra = 0): Date => new Date(START.getTime() + n * DAY + extra);
const m = (value: number, low: number, high: number, n = 1000): rules.Measure => ({ n, value, low, high });
const arm = (metric: rules.Measure | null, guards: rules.ArmReading['guards'] = {}, players = 1000, units = 1000): rules.ArmReading => ({ players, units, metric, guards });
const O1 = rules.PLANS['O-01'];
const C1 = rules.PLANS['C-01'];
const D7 = 'back on day 7';

describe('the ranges', () => {
  it('collapse when every player is the same, and hold the average and some width when they are not', () => {
    expect(rules.measure(Array.from({ length: 40 }, () => ({ x: 5, n: 1 })), 's')).toMatchObject({ value: 5, low: 5, high: 5 });
    const spread = rules.measure(Array.from({ length: 50 }, (_, i) => ({ x: i % 10, n: 1 })), 's') as rules.Measure;
    expect(spread.value).toBe(4.5);
    expect(spread.low).toBeLessThan(4.5);
    expect(spread.high).toBeGreaterThan(4.5);
    // The textbook width for these numbers: 1.96 × 2.87 / √50 ≈ 0.80 either side.
    expect(spread.high - spread.low).toBeGreaterThan(1.3);
    expect(spread.high - spread.low).toBeLessThan(1.9);
  });

  it('are the same every time for one seed, and never invented from nothing', () => {
    const parts = Array.from({ length: 30 }, (_, i) => ({ x: i % 4, n: 1 }));
    expect(rules.measure(parts, 'a')).toEqual(rules.measure(parts, 'a'));
    expect(rules.measure([], 'a')).toBeNull();
    expect(rules.measure([{ x: 0, n: 0 }], 'a')).toBeNull();
    expect(rules.gap(parts, [], 'a')).toBeNull();
    expect(rules.percentileRange([], 0.95)).toBeNull();
    expect(rules.percentileRange([1], 1)).toBeNull();
  });

  it('count players, not their days: a few players with many days stay uncertain', () => {
    const few = Array.from({ length: 10 }, (_, i) => ({ x: i % 2 ? 100 : 0, n: 100 }));
    const many = Array.from({ length: 1000 }, (_, i) => ({ x: i % 2, n: 1 }));
    const width = (p: rules.PlayerPart[]): number => { const r = rules.measure(p, 's') as rules.Measure; return r.high - r.low; };
    expect(width(few)).toBeGreaterThan(5 * width(many));
  });

  it('find a real difference and do not find one between two halves of the same thing', () => {
    const paid = (share: number) => Array.from({ length: 600 }, (_, i) => ({ x: i % 100 < share ? 499 : 0, n: 1 }));
    expect((rules.gap(paid(20), paid(8), 's') as rules.Measure).low).toBeGreaterThan(0);
    const same = rules.gap(paid(10), paid(10), 's') as rules.Measure;
    expect(same.low).toBeLessThan(0);
    expect(same.high).toBeGreaterThan(0);
  });
});

describe('met or not met', () => {
  it('asks for the threshold and for ranges that do not touch', () => {
    const g = { [D7]: m(0.4, 0.35, 0.45) };
    const read = (test: rules.Measure, control: rules.Measure) => rules.judge(O1, { test: arm(test, g), control: arm(control, g), gap: null });
    expect(read(m(0.12, 0.11, 0.13), m(0.08, 0.07, 0.09)).verdict).toBe('met');
    expect(read(m(0.12, 0.09, 0.15), m(0.08, 0.06, 0.1))).toEqual({ verdict: 'not_met', because: 'the ranges overlap' });
    expect(read(m(0.09, 0.089, 0.091), m(0.08, 0.079, 0.081))).toEqual({ verdict: 'not_met', because: 'the difference is under the threshold' });
    expect(read(m(0.3, 0.299, 0.301), m(0.28, 0.279, 0.281)).verdict).toBe('met'); // exactly 2 points
  });

  it('fails on a guard that fell, however good the metric', () => {
    const read = (test: number) => rules.judge(O1, { test: arm(m(0.5, 0.49, 0.51), { [D7]: m(test, test - 0.05, test + 0.05) }), control: arm(m(0.1, 0.09, 0.11), { [D7]: m(0.4, 0.35, 0.45) }), gap: null });
    expect(read(0.39)).toEqual({ verdict: 'not_met', because: 'back on day 7 fell' }); // O-01: any drop
    expect(read(0.4).verdict).toBe('met');
    const brain = (visits: number) => rules.judge(C1, { test: arm(m(50, 40, 60), { 'visit days': m(visits, visits - 1, visits + 1) }), control: arm(m(30, 25, 35), { 'visit days': m(8, 7, 9) }), gap: m(20, 5, 35) });
    expect(brain(7.2).verdict).toBe('met'); // C-01: inside the rules' range
    expect(brain(6.9)).toEqual({ verdict: 'not_met', because: 'visit days fell' });
  });

  it('judges the brain on the difference, whole range above zero', () => {
    const v = { 'visit days': m(8, 7, 9) };
    const read = (gap: rules.Measure | null) => rules.judge(C1, { test: arm(m(50, 40, 60), v), control: arm(m(30, 25, 45), v), gap });
    expect(read(m(20, 1, 40)).verdict).toBe('met');
    expect(read(m(20, 0, 40)).verdict).toBe('not_met');
    expect(read(null).verdict).toBe('short');
  });

  it('says it cannot tell, rather than no, when a half or a guard has too few players', () => {
    const g = { [D7]: m(0.4, 0.35, 0.45) };
    const good = arm(m(0.5, 0.49, 0.51), g);
    for (const poor of [arm(good.metric, g, 29), arm(good.metric, g, 1000, 299), arm(null, g), arm(good.metric, { [D7]: m(0.4, 0, 1, 29) }), arm(good.metric, { [D7]: null })]) {
      expect(rules.judge(O1, { test: poor, control: good, gap: null }).verdict).toBe('short');
      expect(rules.judge(O1, { test: good, control: poor, gap: null }).verdict).toBe('short');
    }
  });

  it('gives everyone the new way only when it was met; too few at the last read is not met', () => {
    expect(rules.winnerOf(O1, 'met', false)).toBe('bandit');
    expect(rules.winnerOf(O1, 'not_met', false)).toBe('rotation');
    expect(rules.winnerOf(O1, 'short', false)).toBeNull();
    expect(rules.winnerOf(O1, 'short', true)).toBe('rotation');
    expect(rules.winnerOf(C1, 'stopped', false)).toBe('rules');
  });
});

describe('when it looks', () => {
  const read = (n: number, verdict: rules.StoredRead['verdict'], winner: string | null = null): rules.StoredRead => ({ due: day(n), verdict, winner });

  it('reads on the date and not a moment before, once, and once more only if that was short', () => {
    expect(rules.due(O1, START, [], day(56, -1))).toBeNull();
    expect(rules.due(O1, START, [], day(56))).toEqual({ kind: 'read', at: day(56), last: false });
    expect(rules.due(O1, START, [read(56, 'short')], day(83))).toBeNull();
    expect(rules.due(O1, START, [read(56, 'short')], day(84))).toEqual({ kind: 'read', at: day(84), last: true });
    expect(rules.due(O1, START, [read(56, 'short'), read(84, 'short', 'rotation')], day(400))).toBeNull();
    expect(rules.due(O1, START, [read(56, 'met', 'bandit')], day(84))).toBeNull();
  });

  it('looks weekly at C-01 only, at the latest week alone, and stops looking when it is over', () => {
    expect(rules.due(O1, START, [], day(7))).toBeNull();
    expect(rules.due(C1, START, [], day(7, -1))).toBeNull();
    expect(rules.due(C1, START, [], day(7))).toEqual({ kind: 'check', at: day(7), last: false });
    expect(rules.due(C1, START, [read(7, 'fine')], day(9))).toBeNull();
    expect(rules.due(C1, START, [read(7, 'fine')], day(36))).toEqual({ kind: 'check', at: day(35), last: false });
    expect(rules.due(C1, START, [read(7, 'stopped', 'rules')], day(56))).toBeNull();
    expect(rules.due(C1, START, [read(56, 'short')], day(58))).toBeNull();
    expect(rules.due(C1, START, [read(56, 'short')], day(63))?.kind).toBe('check');
  });

  it('counts visits over the 28 days before the read, and only the whole days still stored when it is late', () => {
    const midnight = (n: number): Date => new Date(Math.floor(day(n).getTime() / DAY) * DAY);
    expect(rules.visitsSince(START, day(56), day(56))).toEqual(midnight(28));
    expect(rules.visitsSince(START, day(56), day(57))).toEqual(midnight(28));
    // Two weeks late: visits go after 30 days, so the oldest whole day left is day 41.
    expect(rules.visitsSince(START, day(56), day(70))).toEqual(midnight(41));
    expect(rules.visitsSince(START, day(14), day(14))).toEqual(START);
    // So late that none are left: not measured, never 0.
    expect(rules.visitsSince(START, day(56), day(90))).toBeNull();
  });

  it('says when it reads next', () => {
    expect(rules.nextRead(O1, START, [])).toEqual(day(56));
    expect(rules.nextRead(O1, START, [read(56, 'short')])).toEqual(day(84));
    expect(rules.nextRead(O1, START, [read(56, 'met', 'bandit')])).toBeNull();
  });
});

describe('the plans', () => {
  it('are complete, and read while what they read is still kept', () => {
    for (const id of rules.JUDGED) {
      const p = rules.PLANS[id];
      expect(p.id).toBe(id);
      for (const text of [p.hypothesis, p.metric, p.test, p.control]) expect(text.trim().length).toBeGreaterThan(0);
      expect(Math.min(p.min.players, p.min.units, p.readAfterDays)).toBeGreaterThan(0);
      expect(p.againAfterDays).toBeGreaterThan(p.readAfterDays);
      // Decisions, exposures and the feed's cards go after 90 days.
      expect(p.againAfterDays).toBeLessThan(rules.DECISION_KEEP_DAYS);
      if (p.stopFor !== null) expect(p.guards.map((g) => g.name)).toContain(p.stopFor);
    }
  });

  it('are what the register says, and frozen: a change is a new experiment, not an edit', () => {
    const register = readFileSync(new URL('../../../../docs/EXPERIMENTS.md', import.meta.url), 'utf8');
    const table = register.split('## Read by the judge')[1] ?? '';
    for (const id of rules.JUDGED) {
      const p = rules.PLANS[id];
      const row = table.split('\n').find((l) => l.startsWith(`| \`${id}\` |`)) ?? '';
      const beats = p.beats.kind === 'gap' ? 'difference above 0' : `${Math.round(p.beats.points * 100)} points, ranges apart`;
      const guards = p.guards.map((g) => `${g.name} (${g.drop === 'any' ? 'any drop' : 'below the range'})`).join(', ') || 'none';
      expect(row, id).toBe(`| \`${id}\` | ${p.test} | ${p.control} | ${p.metric} | ${beats} | ${guards} | ${p.min.players} players, ${p.min.units} counted | ${p.readAfterDays} days, then ${p.againAfterDays} |`);
    }
    expect(Object.fromEntries(rules.JUDGED.map((id) => [id, planHash(rules.PLANS[id]).slice(0, 12)]))).toMatchInlineSnapshot(`
      {
        "C-01": "a57d5a1d3f29",
        "M-01": "e31c50b88aa8",
        "O-01": "4de38f0bf136",
        "P-01": "db2cdd81c431",
        "W-01": "2c0a56dcf641",
      }
    `);
  });

  it('may be acted on by default, and can be told only to write down', () => {
    expect(mergeRewards({}).experiments.act).toBe(1);
    expect(mergeRewards({ experiments: { act: 0 } }).experiments.act).toBe(0);
  });
});

describe('when it says 30%, does it happen 30% of the time', () => {
  it('scores a perfect forecaster 0, a coin 0.25, and compares with always saying the average', () => {
    expect(rules.calibration([{ p: 1, days: 3, hits: 3 }, { p: 0, days: 2, hits: 0 }])).toMatchObject({ days: 5, brier: 0 });
    expect(rules.calibration([{ p: 0.5, days: 1, hits: 1 }]).brier).toBe(0.25);
    const c = rules.calibration([{ p: 0.8, days: 1, hits: 1 }, { p: 0.3, days: 1, hits: 0 }]);
    expect(c.brier).toBeCloseTo(0.065, 12);
    expect(c.plain).toBeCloseTo(0.25, 12);
  });

  it('groups what it said with what happened, leaves empty groups out, and has nothing to say about nothing', () => {
    const c = rules.calibration([{ p: 0.3, days: 10, hits: 3 }, { p: 0.35, days: 10, hits: 5 }, { p: 1, days: 1, hits: 1 }]);
    expect(c.bins.map((b) => [b.from, b.days])).toEqual([[0.3, 20], [0.9, 1]]);
    expect(c.bins[0]?.said).toBeCloseTo(0.325, 12);
    expect(c.bins[0]?.happened).toBe(0.4);
    expect(rules.calibration([])).toEqual({ days: 0, brier: null, plain: null, bins: [] });
  });
});
