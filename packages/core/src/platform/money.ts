// @quad/core — the money ledger's contract (ADR-0033, docs/PAYMENTS.md §15). One event per payment
// received or taken back, posted from the records the Stripe webhook keeps. Pure: no I/O, no clock.

/** Where a payment came from. */
export const MONEY_SOURCES = ['plus', 'store', 'shop_invoice', 'shop_plan'] as const;
export type MoneySource = (typeof MONEY_SOURCES)[number];

/** A payment received, or one taken back (a refund or a lost dispute). */
export const MONEY_KINDS = ['paid', 'reversed'] as const;
export type MoneyKind = (typeof MONEY_KINDS)[number];

/** A payment is tied to the offer its payer was last shown inside this window before it. */
export const MONEY_ATTRIBUTION_MS = 24 * 60 * 60 * 1000;

/**
 * A subscription's period is posted once it began this long ago and the subscription is still active.
 * At a renewal Stripe moves the period on about an hour before it takes the payment.
 */
export const MONEY_SETTLE_MS = 2 * 60 * 60 * 1000;

/** Which homepage offer could have led to a payment from each source. A shop's payment has none. */
export const MONEY_OFFER: Readonly<Record<MoneySource, string | null>> = {
  plus: 'plus_offer',
  store: 'store_offer',
  shop_invoice: null,
  shop_plan: null,
};

/** One line of the ledger's totals as the database groups it. */
export interface MoneyTotalRow {
  readonly source: string;
  readonly currency: string;
  readonly kind: string;
  readonly cents: number;
  readonly events: number;
  /** The part of `cents` whose payer was shown the matching offer in the window before. */
  readonly offeredCents: number;
  readonly offeredEvents: number;
}

export interface MoneyLine {
  readonly source: MoneySource;
  readonly currency: string;
  /** Payments received, in cents. */
  readonly paid: number;
  /** Payments taken back, in cents, as a positive number. */
  readonly reversed: number;
  readonly net: number;
  readonly payments: number;
  /** Net cents and payments whose payer was shown the matching offer in the 24 hours before. */
  readonly afterOffer: { readonly net: number; readonly payments: number };
}

/** Whether the ledger says what the records say: payments on record with no event, and events with no record. */
export interface MoneyAudit {
  readonly missing: number;
  readonly extra: number;
}

/** GET /api/v1/staff/money. Totals only; no payer is named. */
export interface StaffMoneyResponse {
  readonly since: string;
  readonly days: number;
  readonly campus: string | null;
  readonly lines: readonly MoneyLine[];
  readonly audit: MoneyAudit;
}

const isSource = (raw: string): raw is MoneySource => (MONEY_SOURCES as readonly string[]).includes(raw);

/** The totals as lines: one per source and currency, in MONEY_SOURCES order, then by currency. */
export function moneyLines(rows: readonly MoneyTotalRow[]): MoneyLine[] {
  const lines = new Map<string, { source: MoneySource; currency: string; paid: number; reversed: number; payments: number; offeredNet: number; offeredPayments: number }>();
  for (const row of rows) {
    if (!isSource(row.source)) continue;
    const key = `${row.source}:${row.currency}`;
    const line = lines.get(key) ?? { source: row.source, currency: row.currency, paid: 0, reversed: 0, payments: 0, offeredNet: 0, offeredPayments: 0 };
    if (row.kind === 'paid') {
      line.paid += row.cents;
      line.payments += row.events;
      line.offeredPayments += row.offeredEvents;
    } else if (row.kind === 'reversed') {
      line.reversed += -row.cents;
    } else continue;
    line.offeredNet += row.offeredCents;
    lines.set(key, line);
  }
  return [...lines.values()]
    .sort((a, b) => MONEY_SOURCES.indexOf(a.source) - MONEY_SOURCES.indexOf(b.source) || a.currency.localeCompare(b.currency))
    .map((l) => ({ source: l.source, currency: l.currency, paid: l.paid, reversed: l.reversed, net: l.paid - l.reversed, payments: l.payments, afterOffer: { net: l.offeredNet, payments: l.offeredPayments } }));
}
