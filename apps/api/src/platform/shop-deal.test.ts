import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

const { shopDeal, ordersToCover, SHOP_DEAL_INPUTS } = platform;
const steps = ({ min, max, step }: { readonly min: number; readonly max: number; readonly step: number }): number[] =>
  Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step);

describe('the shop deal calculator (SPONSORS.md §8.3)', () => {
  it('finds the order at which 20% off leaves a shop what a usual order does', () => {
    expect(shopDeal({ usualCents: 1200, foodPct: 30, offPct: 20 })).toEqual({
      minimumCents: 1700,
      today: { menuCents: 1200, offCents: 0, foodCents: 360, paysCents: 1200, keepCents: 840 },
      withDeal: { menuCents: 1700, offCents: 340, foodCents: 510, paysCents: 1360, keepCents: 850 },
      steep: false,
    });
  });

  it('never leaves the shop with less, and never asks for a dollar more than it needs, over every setting of the controls', () => {
    for (const usualCents of steps(SHOP_DEAL_INPUTS.usualCents))
      for (const foodPct of steps(SHOP_DEAL_INPUTS.foodPct))
        for (const offPct of steps(SHOP_DEAL_INPUTS.offPct)) {
          const at = JSON.stringify({ usualCents, foodPct, offPct });
          const deal = shopDeal({ usualCents, foodPct, offPct });
          expect(deal, at).not.toBeNull();
          if (!deal) continue;
          expect(deal.withDeal.keepCents, at).toBeGreaterThanOrEqual(deal.today.keepCents);
          expect(deal.minimumCents % 100, at).toBe(0);
          const less = deal.minimumCents - 100;
          expect((less * (100 - foodPct - offPct)) / 100, at).toBeLessThan((usualCents * (100 - foodPct)) / 100);
          const { menuCents, offCents, foodCents, keepCents } = deal.withDeal;
          expect(offCents + foodCents + keepCents, at).toBe(menuCents);
        }
  });

  it('says when the minimum is too much to ask, and has no answer when nothing is left to keep', () => {
    expect(shopDeal({ usualCents: 1200, foodPct: 60, offPct: 30 })).toMatchObject({ minimumCents: 4800, steep: true });
    expect(shopDeal({ usualCents: 1000, foodPct: 60, offPct: 20 })).toMatchObject({ minimumCents: 2000, steep: false });
    expect(shopDeal({ usualCents: 1200, foodPct: 70, offPct: 30 })).toBeNull();
    expect(shopDeal({ usualCents: 0, foodPct: 30, offPct: 20 })).toBeNull();
    expect(shopDeal({ usualCents: Number.NaN, foodPct: 30, offPct: 20 })).toBeNull();
  });

  it('counts the new orders that cover a month, from a real price only', () => {
    const deal = shopDeal({ usualCents: 1200, foodPct: 30, offPct: 20 })!;
    expect(ordersToCover(deal, 4900)).toBe(6);
    expect(ordersToCover(deal, 850)).toBe(1);
    expect(ordersToCover(deal, 851)).toBe(2);
    expect(ordersToCover(deal, 0)).toBeNull();
  });
});
