// @quad/core — what a shop's own register sold with its Afterclass discount (docs/SPONSORS.md §19).
// Two numbers that are never mixed: `activated` counts deals students started (§9.1, nobody proved
// they paid), and `sales` counts finished orders at the register (nobody knows which student).

/** The registers a shop can connect. Another kind is another reader behind the same interface. */
export const REGISTER_KINDS = ['square'] as const;
export type RegisterKind = (typeof REGISTER_KINDS)[number];
export const REGISTER_LABEL: Readonly<Record<RegisterKind, string>> = { square: 'Square' };

/** The one discount a shop keeps in its register for these deals. An order carrying it is one of ours. */
export const REGISTER_DISCOUNT = 'Afterclass';
export const isRegisterDiscount = (name: unknown): boolean => typeof name === 'string' && name.trim().toLowerCase() === REGISTER_DISCOUNT.toLowerCase();

/** What the register sold in a month. `register`: read from it. `shop`: the shop's own count, typed in by staff. */
export interface RegisterSales {
  readonly orders: number;
  /** After the discount, before tax and tip, less what was returned. */
  readonly cents: number;
  readonly source: 'register' | 'shop';
}

/** A shop's month as its owner sees it. */
export interface ShopMonth {
  /** YYYY-MM, on the campus calendar. */
  readonly month: string;
  readonly activated: number;
  readonly sales: RegisterSales | null;
}

/**
 * Where a shop stands with its register. `off`: not connected. `no_discount`: connected, and it has no
 * discount named Afterclass yet. `lost`: the register no longer lets us read; the owner connects again.
 */
export type RegisterState = 'off' | 'no_discount' | 'on' | 'lost';
export interface ShopRegister {
  readonly kind: RegisterKind;
  readonly state: RegisterState;
}

export const isReportMonth = (v: unknown): v is string => typeof v === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);

/** The month before a YYYY-MM. */
export function monthBefore(month: string): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}

/** The most a typed-in month may say: past this it is a slip of the finger. */
export const REGISTER_TOTAL_MAX = { orders: 100_000, cents: 100_000_000 } as const;
const whole = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= most;

/** A typed-in month's total, or null when it cannot be one. No orders means no dollars. */
export function readRegisterTotal(raw: { readonly orders?: unknown; readonly cents?: unknown }): { orders: number; cents: number } | null {
  const { orders, cents } = raw;
  if (!whole(orders, REGISTER_TOTAL_MAX.orders) || !whole(cents, REGISTER_TOTAL_MAX.cents)) return null;
  return orders === 0 && cents > 0 ? null : { orders, cents };
}

/** "$1,204": what a shop is told its sales came to, to the dollar and never rounded up. */
export const salesDollars = (cents: number): string => `$${Math.floor(cents / 100).toLocaleString('en-US')}`;
