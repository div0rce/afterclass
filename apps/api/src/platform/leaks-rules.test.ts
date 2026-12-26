// How leaks are ranked (ADR-0038, packages/core/src/platform/leaks.ts), without a database.
import { describe, expect, it } from 'vitest';
import { platform as rules } from '@quad/core';

const row = (id: rules.LeakId, over: Partial<rules.LeakRow> = {}): rules.LeakRow => ({ id, count: 10, cents: 5000, unpriced: 0, pastLost: null, pastBack: null, ...over });

describe('the leak ranking', () => {
  it('ranks by what can be expected back, at the low end of what came back before', () => {
    const [a, b] = rules.rankLeaks([row('store_unpaid', { cents: 10_000, pastLost: 100, pastBack: 5 }), row('plus_ended', { cents: 5000, pastLost: 100, pastBack: 50 })]);
    expect([a?.id, b?.id]).toEqual(['plus_ended', 'store_unpaid']);
    expect(a?.comesBack).toMatchObject({ k: 50, n: 100, rate: 0.5 });
    expect(a?.worth).toBe(Math.floor(5000 * rules.wilson(50, 100).low!));
    expect(a?.worth).toBeLessThan(2500);
  });

  it('never makes up a share: unmeasured or thin history is held, below everything measured, by what is at stake', () => {
    const ranked = rules.rankLeaks([
      row('plus_quiet', { cents: 90_000 }),
      row('plus_failing', { cents: 99_000 }),
      row('plus_ended', { cents: 95_000, pastLost: 29, pastBack: 29 }),
      row('store_unpaid', { cents: 100, pastLost: 30, pastBack: 10 }),
    ]);
    expect(ranked.map((l) => [l.id, l.worth === null])).toEqual([['store_unpaid', false], ['plus_failing', true], ['plus_ended', true], ['plus_quiet', true]]);
    expect(ranked[2]?.comesBack).toBeNull();
  });

  it('lists nothing with nothing at stake and nothing it does not know, and orders ties the same way every time', () => {
    expect(rules.rankLeaks([row('plus_quiet', { count: 0 }), { ...row('plus_quiet'), id: 'made_up' }])).toEqual([]);
    const tied = rules.LEAKS.map((id) => row(id));
    expect(rules.rankLeaks([...tied].reverse()).map((l) => l.id)).toEqual([...rules.LEAKS]);
  });
});
