// @quad/core — the shop price floor (ADR-0042, docs/SPONSORS.md §17): what a shop's plan has to cost to
// cover what running Afterclass costs. Every cost is typed in by the operator from a real bill, and one
// that was never given leaves the floor unknown. Pure: no I/O, no clock.
import type { PlanInterval, PlanPrice } from './sponsors.js';

/** Every monthly cost there is a line for. A closed list: a line left blank is refused, never read as nothing. */
export const COST_LINES = [
  { key: 'server', label: 'Server, power and internet' },
  { key: 'services', label: 'Domain, email and other services' },
  { key: 'tags', label: 'Tags, stickers and printing' },
  { key: 'help', label: 'Paid help' },
  { key: 'dues', label: 'Taxes, insurance and legal' },
] as const;
export type CostLine = (typeof COST_LINES)[number]['key'];

export interface ShopCosts {
  /** Cents a month, one per line. */
  readonly monthly: Readonly<Record<CostLine, number>>;
  /** What Stripe keeps of one payment: hundredths of a percent, and cents on top. */
  readonly feeBps: number;
  readonly feeCents: number;
  /** What to keep over cost, in hundredths of a percent of the cost. */
  readonly marginBps: number;
}

export const COST_CENTS_MAX = 100_000_00;
const FEE_BPS_MAX = 2_000;
const FEE_CENTS_MAX = 1_000;
const MARGIN_BPS_MAX = 50_000;

const whole = (raw: unknown, max: number): number | null => (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= max ? raw : null);
const fields = (raw: unknown): Record<string, unknown> => (typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {});

/** The costs as sent, or the sentence that says what is missing. A cost of nothing has to be sent as 0. */
export function readShopCosts(raw: unknown): ShopCosts | string {
  const top = fields(raw);
  const lines = fields(top['monthly']);
  const monthly: Partial<Record<CostLine, number>> = {};
  for (const { key, label } of COST_LINES) {
    const cents = whole(lines[key], COST_CENTS_MAX);
    if (cents === null) return `${label}: give what it costs a month, 0 if nothing.`;
    monthly[key] = cents;
  }
  const feeBps = whole(top['feeBps'], FEE_BPS_MAX);
  const feeCents = whole(top['feeCents'], FEE_CENTS_MAX);
  if (feeBps === null || feeCents === null) return "Give Stripe's part of a payment: a percent up to 20, and cents up to 1,000.";
  const marginBps = whole(top['marginBps'], MARGIN_BPS_MAX);
  if (marginBps === null) return 'Give what to keep over cost: a percent from 0 to 500.';
  return { monthly: monthly as Record<CostLine, number>, feeBps, feeCents, marginBps };
}

export const monthlyCost = (costs: ShopCosts): number => COST_LINES.reduce((sum, { key }) => sum + costs.monthly[key], 0);

const MONTHS: Readonly<Record<PlanInterval, number>> = { month: 1, year: 12 };
const BPS = 10_000;

/**
 * The least one plan can cost, in cents, for `shops` shops to pay for everything between them with the
 * margin on top, after Stripe's part. A year carries twelve months of cost: Afterclass runs in the summer too.
 */
export function priceFloor(costs: ShopCosts, shops: number, interval: PlanInterval): number | null {
  if (!Number.isInteger(shops) || shops < 1) return null;
  // One division, of whole numbers: a price that is exactly enough must not round up to a cent more.
  return Math.ceil((monthlyCost(costs) * MONTHS[interval] * (BPS + costs.marginBps) + costs.feeCents * BPS * shops) / (shops * (BPS - costs.feeBps)));
}

/** How many shops on this plan pay for everything, before any margin. Null when no number of them does. */
export function shopsToCover(costs: ShopCosts, cents: number, interval: PlanInterval): number | null {
  // What is left of one payment after Stripe's part, in hundredths of a percent of a cent.
  const kept = cents * (BPS - costs.feeBps) - costs.feeCents * BPS;
  return kept > 0 ? Math.max(1, Math.ceil((monthlyCost(costs) * MONTHS[interval] * BPS) / kept)) : null;
}

/** The shop counts the floor is worked out for, besides the number paying now. */
export const FLOOR_SHOPS = [1, 3, 5, 10, 20] as const;

export interface FloorRow { readonly shops: number; readonly now: boolean; readonly month: number; readonly year: number }

export function floorRows(costs: ShopCosts, paying: number): FloorRow[] {
  const counts = [...new Set([...FLOOR_SHOPS, ...(paying > 0 ? [paying] : [])])].sort((a, b) => a - b);
  return counts.map((shops) => ({ shops, now: shops === paying, month: priceFloor(costs, shops, 'month') ?? 0, year: priceFloor(costs, shops, 'year') ?? 0 }));
}

/** Today's price beside the floor. `under` is null when it cannot be said: no shop pays yet. */
export interface FloorPrice { readonly interval: PlanInterval; readonly cents: number; readonly covers: number | null; readonly under: boolean | null }

/** Costs are in dollars, so a price in anything else is left out rather than compared. */
export function floorPrice(costs: ShopCosts, interval: PlanInterval, price: PlanPrice | null, paying: number): FloorPrice | null {
  if (!price || price.currency !== 'usd') return null;
  const floor = priceFloor(costs, paying, interval);
  return { interval, cents: price.amountCents, covers: shopsToCover(costs, price.amountCents, interval), under: floor === null ? null : price.amountCents < floor };
}

/** GET and PUT /api/v1/staff/shop-floor. The operator only. */
export interface ShopFloorResponse {
  readonly costs: ShopCosts | null;
  readonly setAt: string | null;
  /** Shops whose plan is paid now, at every campus. */
  readonly paying: number;
  /** Empty until the costs are given. */
  readonly floors: readonly FloorRow[];
  readonly prices: readonly FloorPrice[];
}
