import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

const costs = (over: Partial<platform.ShopCosts> = {}): platform.ShopCosts => ({ monthly: { server: 4_000, services: 2_000, tags: 3_000, help: 0, dues: 1_000 }, feeBps: 290, feeCents: 30, marginBps: 2_000, ...over });

describe('what a plan has to cost', () => {
  it('covers its share, the margin and Stripe, by the month and by the year', () => {
    // $100 a month over 5 shops is $20; $24 with a fifth kept; ($24 + 30 cents) / 0.971.
    expect(platform.priceFloor(costs(), 5, 'month')).toBe(2_503);
    // Twelve months of it, not eight: ($288 + 30 cents) / 0.971.
    expect(platform.priceFloor(costs(), 5, 'year')).toBe(29_692);
  });

  it('is the least that does: one cent under falls short, and exactly enough is not rounded up', () => {
    for (const marginBps of [0, 1_234, 5_000]) {
      for (const feeBps of [0, 290, 360]) {
        for (let shops = 1; shops <= 40; shops += 1) {
          for (const interval of ['month', 'year'] as const) {
            const c = costs({ marginBps, feeBps });
            const floor = platform.priceFloor(c, shops, interval) ?? 0;
            const needs = BigInt(platform.monthlyCost(c) * (interval === 'year' ? 12 : 1)) * BigInt(10_000 + marginBps);
            const keeps = (cents: number): bigint => (BigInt(cents) * BigInt(10_000 - feeBps) - BigInt(c.feeCents * 10_000)) * BigInt(shops);
            expect(keeps(floor) >= needs, `${shops} ${interval}`).toBe(true);
            expect(keeps(floor - 1) < needs, `${shops} ${interval}`).toBe(true);
          }
        }
      }
    }
    expect(platform.priceFloor(costs({ feeBps: 0, feeCents: 0, marginBps: 0 }), 4, 'month')).toBe(2_500);
  });

  it('is not known for no shops', () => {
    expect(platform.priceFloor(costs(), 0, 'month')).toBeNull();
    expect(platform.priceFloor(costs(), 1.5, 'month')).toBeNull();
  });

  it('says how many shops pay for everything, and that no number does when Stripe keeps it all', () => {
    // $49 keeps $47.28; $100 needs three of them.
    expect(platform.shopsToCover(costs(), 4_900, 'month')).toBe(3);
    // $399 a year keeps $387.13 of the $1,200 a year costs.
    expect(platform.shopsToCover(costs(), 39_900, 'year')).toBe(4);
    expect(platform.shopsToCover(costs(), 30, 'month')).toBeNull();
  });

  it('puts the shops paying now in the list once, and marks them', () => {
    expect(platform.floorRows(costs(), 4).map((r) => [r.shops, r.now])).toEqual([[1, false], [3, false], [4, true], [5, false], [10, false], [20, false]]);
    expect(platform.floorRows(costs(), 3).filter((r) => r.now).map((r) => r.shops)).toEqual([3]);
    expect(platform.floorRows(costs(), 0).some((r) => r.now)).toBe(false);
  });

  it('holds today’s price against the floor, and says nothing it cannot know', () => {
    const month = { amountCents: 4_900, currency: 'usd' };
    expect(platform.floorPrice(costs(), 'month', month, 2)).toEqual({ interval: 'month', cents: 4_900, covers: 3, under: true });
    expect(platform.floorPrice(costs(), 'month', month, 3)?.under).toBe(false);
    expect(platform.floorPrice(costs(), 'month', month, 0)?.under).toBeNull();
    expect(platform.floorPrice(costs(), 'month', { ...month, currency: 'eur' }, 3)).toBeNull();
    expect(platform.floorPrice(costs(), 'month', null, 3)).toBeNull();
  });
});

describe('the costs as typed', () => {
  it('takes them whole', () => {
    expect(platform.readShopCosts(costs())).toEqual(costs());
  });

  it('refuses a line that is missing, and never reads it as nothing', () => {
    for (const { key, label } of platform.COST_LINES) {
      const rest = Object.fromEntries(Object.entries(costs().monthly).filter(([k]) => k !== key));
      expect(platform.readShopCosts({ ...costs(), monthly: rest })).toBe(`${label}: give what it costs a month, 0 if nothing.`);
    }
    for (const bad of [null, {}, [], 'x', { ...costs(), feeBps: undefined }, { ...costs(), feeBps: 2_001 }, { ...costs(), marginBps: -1 }, { ...costs(), monthly: { ...costs().monthly, tags: 1.5 } }]) {
      expect(typeof platform.readShopCosts(bad)).toBe('string');
    }
  });
});
