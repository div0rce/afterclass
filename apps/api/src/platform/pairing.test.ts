import { describe, expect, it } from 'vitest';
import { platform as p } from '@quad/core';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';

describe('affinity', () => {
  it('counts shared days and games, and weighs days three to one', () => {
    const a = { days: ['2026-12-01', '2026-12-02', '2026-12-02'], games: ['quad'] };
    const b = { days: ['2026-12-02', '2026-12-03'], games: ['quad', 'rps'] };
    const fit = p.affinity(a, b);
    expect(fit.sharedDays).toBe(1);
    expect(fit.sharedGames).toBe(1);
    expect(fit.score).toBeCloseTo(0.75 * (1 / 3) + 0.25 * (1 / 2));
    expect(p.affinity({ days: [], games: [] }, { days: [], games: [] })).toEqual({ score: 0, sharedDays: 0, sharedGames: 0 });
  });

  it('ranks best first and breaks ties by key, whatever the input order', () => {
    const items = [
      { id: 'c', fit: { score: 0.5, sharedDays: 2, sharedGames: 1 } },
      { id: 'a', fit: { score: 0.5, sharedDays: 2, sharedGames: 1 } },
      { id: 'b', fit: { score: 0.5, sharedDays: 3, sharedGames: 1 } },
      { id: 'd', fit: { score: 0.9, sharedDays: 1, sharedGames: 0 } },
    ];
    const order = (xs: typeof items) => p.rankByAffinity(xs, (x) => x.fit, (x) => x.id).map((x) => x.id);
    expect(order(items)).toEqual(['d', 'b', 'a', 'c']);
    expect(order([...items].reverse())).toEqual(['d', 'b', 'a', 'c']);
  });
});

describe('pairUp', () => {
  const any = () => true;
  const flat = () => 0;

  it('puts each person in at most one pair, and is the same for any input order', () => {
    const ids = ['f', 'b', 'e', 'a', 'd', 'c', 'g'];
    const pairs = p.pairUp(ids, any, flat);
    expect(pairs).toHaveLength(3);
    const seen = pairs.flat();
    expect(new Set(seen).size).toBe(6);
    expect(p.pairUp([...ids].reverse(), any, flat)).toEqual(pairs);
  });

  it('settles the hardest to place first, so nobody who could be paired is left out', () => {
    // x can meet only a, y only b, and a would rather have b. Going by score alone pairs a with b
    // and strands both x and y; going hardest-first pairs everyone.
    const allowed = new Set(['a,b', 'a,x', 'b,y']);
    const can = (u: string, v: string) => allowed.has([u, v].sort().join());
    const score = (u: string, v: string) => ([u, v].sort().join() === 'a,b' ? 1 : 0);
    expect(p.pairUp(['a', 'b', 'x', 'y'], can, score)).toEqual([['a', 'x'], ['b', 'y']]);
    // With nobody constrained, the best score wins.
    expect(p.pairUp(['a', 'b'], can, score)).toEqual([['a', 'b']]);
  });

  it('takes the best scoring partner and honors who may not meet', () => {
    const score = (u: string, v: string) => ([u, v].sort().join() === 'a,c' ? 1 : 0);
    expect(p.pairUp(['a', 'b', 'c'], any, score)).toEqual([['a', 'c']]);
    expect(p.pairUp(['a', 'b'], () => false, flat)).toEqual([]);
    expect(p.pairUp(['a', 'a'], any, flat)).toEqual([]);
  });
});

describe('pairing settings', () => {
  it('keep the duo queue off by default and clamp what an operator sets', () => {
    expect(DEFAULT_REWARDS.pairing.duo).toBe(0);
    const r = mergeRewards({ pairing: { duo: 1, duoWaitSeconds: 0, suggestions: 500 } });
    expect(r.pairing).toEqual({ duo: 1, duoWaitSeconds: 10, suggestions: 50, duoRepeatHours: 24 });
  });
});
