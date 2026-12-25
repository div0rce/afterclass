// The rules of Blackout (docs/BLACKOUT.md §2, §3): which night it is, how a side's halls fill, where a
// player's window is, who wins, and an order of windows that never puts a lit one out.
import { describe, expect, it } from 'vitest';
import { blackout as rules } from '@quad/core';

const halls = [{ art: 'a', windows: 3 }, { art: 'b', windows: 2 }, { art: 'c', windows: 4 }];

describe('the nights', () => {
  it('waits, runs four nights, and is over', () => {
    const on = (day: string) => rules.phaseOn('2027-01-19', day);
    expect(on('2027-01-18')).toEqual({ state: 'soon', day: '2027-01-19', night: 1 });
    expect(on('2027-01-19')).toEqual({ state: 'on', day: '2027-01-19', night: 1 });
    expect(on('2027-01-22')).toEqual({ state: 'on', day: '2027-01-22', night: 4 });
    expect(on('2027-01-23')).toEqual({ state: 'over', day: '2027-01-22', night: 4 });
  });
});

describe('the halls', () => {
  it('shows a dark first hall, and the next one only once the one before is full', () => {
    expect(rules.fill(halls, 0)).toEqual([{ art: 'a', windows: 3, lit: 0 }]);
    expect(rules.fill(halls, 2)).toEqual([{ art: 'a', windows: 3, lit: 2 }]);
    expect(rules.fill(halls, 3).map((h) => h.lit)).toEqual([3, 0]);
    expect(rules.fill(halls, 4).map((h) => h.lit)).toEqual([3, 1]);
    expect(rules.fill(halls, 100).map((h) => h.lit)).toEqual([3, 2, 4]);
  });

  it('gives each player that night the next window, and none once every window is lit', () => {
    expect([0, 2, 3, 5, 8, 9].map((rank) => rules.spotOf(halls, rank))).toEqual([
      { hall: 0, window: 0 }, { hall: 0, window: 2 }, { hall: 1, window: 0 }, { hall: 2, window: 0 }, { hall: 2, window: 3 }, null,
    ]);
  });
});

describe('the winner', () => {
  it('is the side with the most players, shared on a tie, and nobody when nobody came', () => {
    expect(rules.winnersOf({ a: 3, b: 9, c: 2 })).toEqual(['b']);
    expect(rules.winnersOf({ a: 9, b: 9, c: 2 })).toEqual(['a', 'b']);
    expect(rules.winnersOf({ a: 0, b: 0 })).toEqual([]);
  });
});

describe('the order windows light in', () => {
  it('uses every window once, is the same for everyone that night, and changes the next', () => {
    const tonight = rules.lightOrder(30, 'busch:2027-01-19');
    expect([...tonight].sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, i) => i));
    expect(rules.lightOrder(30, 'busch:2027-01-19')).toEqual(tonight);
    expect(rules.lightOrder(30, 'busch:2027-01-20')).not.toEqual(tonight);
    // Scattered, so ten people light ten windows across the hall and not the first ten in a row.
    expect(tonight.slice(0, 10)).not.toEqual(Array.from({ length: 10 }, (_, i) => i));
  });
});
