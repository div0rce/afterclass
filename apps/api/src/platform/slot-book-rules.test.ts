// The slot book against Quant Systems Lab's own C++ order book (div0rce/quant-systems-lab at 0324437):
// slot-book.vectors.json is 200 random weeks and what that engine did with each, every bid a resting buy
// order, a change its `modify`, and the week's shares one sell order swept through them at the least price.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { feed } from '@quad/core';

type Triple = readonly [shop: number, shares: number, cents: number];
interface Vector { readonly shares: number; readonly least: number; readonly log: readonly Triple[]; readonly fills: readonly Triple[] }
const vectors = JSON.parse(readFileSync(new URL('./slot-book.vectors.json', import.meta.url), 'utf8')) as Vector[];
const bid = ([shop, shares, cents]: Triple): feed.SlotBid => ({ sponsorId: String(shop), shares, cents });

describe('the slot book', () => {
  it('fills every week as the C++ engine does', () => {
    expect(vectors.length).toBe(200);
    expect(vectors.filter((v) => v.fills.length > 1).length).toBeGreaterThan(100);
    for (const v of vectors) expect(feed.fillSlots(feed.slotBook(v.log.map(bid)), v.shares, v.least)).toEqual(v.fills.map(bid));
  });

  it('puts the best price first, then the earliest, and asking for less keeps a place', () => {
    const log = [bid([1, 4, 500]), bid([2, 4, 500]), bid([3, 1, 600])];
    const names = (l: readonly feed.SlotBid[]): string => feed.slotBook(l).map((b) => b.sponsorId).join('');
    expect(names(log)).toBe('312');
    expect(names([...log, bid([1, 2, 500])])).toBe('312');
    expect(names([...log, bid([1, 5, 500])])).toBe('321');
    expect(names([...log, bid([3, 0, 600])])).toBe('12');
  });

  it('never sells more than there is, or a share under the least', () => {
    for (const v of vectors) {
      const fills = feed.fillSlots(feed.slotBook(v.log.map(bid)), v.shares, v.least);
      expect(fills.reduce((n, f) => n + f.shares, 0)).toBeLessThanOrEqual(v.shares);
      expect(fills.every((f) => f.cents >= v.least && f.shares > 0)).toBe(true);
    }
  });
});
