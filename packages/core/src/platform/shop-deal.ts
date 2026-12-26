// @quad/core — the shop deal calculator (docs/SPONSORS.md §8.3). Percent off alone costs a shop money on
// everyone who was coming anyway. A minimum order fixes that: past a certain size, an order with the
// discount leaves the shop at least what a usual order at full price does. This file finds that size.
// Every amount is in cents and every rate is a whole percent. It is an estimate from the shop's own
// numbers: it counts food and nothing else (no wages, rent or card fees).

/** What the three controls allow. Amounts in cents, rates in whole percent. */
export const SHOP_DEAL_INPUTS = {
  usualCents: { min: 400, max: 4000, step: 100, start: 1200 },
  foodPct: { min: 10, max: 60, step: 5, start: 30 },
  offPct: { min: 5, max: 30, step: 5, start: 20 },
} as const;

/** Past this many times a usual order, the minimum asks too much of a student and the page says to take less off. */
export const SHOP_DEAL_STEEP = 2;

export interface ShopDealInput {
  /** What one student usually spends there, before any discount. */
  readonly usualCents: number;
  /** What the food costs the shop, as a share of its menu price. */
  readonly foodPct: number;
  /** What the deal takes off the menu price. */
  readonly offPct: number;
}

/** One order: `menu` splits into what is taken off, what the food costs and what the shop keeps. */
export interface ShopDealOrder {
  readonly menuCents: number;
  readonly offCents: number;
  readonly foodCents: number;
  readonly keepCents: number;
  readonly paysCents: number;
}

export interface ShopDeal {
  /** The smallest whole-dollar order at which the shop keeps at least what it keeps today. */
  readonly minimumCents: number;
  readonly today: ShopDealOrder;
  readonly withDeal: ShopDealOrder;
  readonly steep: boolean;
}

function order(menuCents: number, foodPct: number, offPct: number): ShopDealOrder {
  const offCents = Math.round((menuCents * offPct) / 100);
  const foodCents = Math.round((menuCents * foodPct) / 100);
  const paysCents = menuCents - offCents;
  return { menuCents, offCents, foodCents, paysCents, keepCents: paysCents - foodCents };
}

/** The deal for a shop's numbers, or null when the food and the discount together leave nothing to keep. */
export function shopDeal({ usualCents, foodPct, offPct }: ShopDealInput): ShopDeal | null {
  const left = 100 - foodPct - offPct;
  if (!(usualCents > 0) || foodPct < 0 || offPct < 0 || !(left > 0)) return null;
  const minimumCents = Math.ceil((usualCents * (100 - foodPct)) / left / 100) * 100;
  return {
    minimumCents,
    today: order(usualCents, foodPct, 0),
    withDeal: order(minimumCents, foodPct, offPct),
    steep: minimumCents > usualCents * SHOP_DEAL_STEEP,
  };
}

/** How many orders at the minimum, from people who were not coming before, cover a month of the plan. */
export function ordersToCover(deal: ShopDeal, monthCents: number): number | null {
  if (!(monthCents > 0) || deal.withDeal.keepCents <= 0) return null;
  return Math.ceil(monthCents / deal.withDeal.keepCents);
}
