// @quad/core — the leak finder (ADR-0038): where money that nearly came in did not, in cents, ranked.
// What is at stake is counted from the payment records. How much of it comes back is counted from what
// came back before; where that was never recorded it is null and never guessed (FIRST's
// first-opportunity: an unknown part means the row is held, not ranked on an invented number). Pure.
import { wilson } from './growth-report.js';
import type { Rate } from './growth.js';

/** Every leak looked for, in the order they are listed when nothing tells them apart. */
export const LEAKS = ['plus_failing', 'plus_leaving', 'plus_quiet', 'plus_unpaid', 'plus_ended', 'store_unpaid', 'shop_failing', 'shop_leaving', 'shop_overdue', 'shop_unopened'] as const;
export type LeakId = (typeof LEAKS)[number];

/** A member who has not been here for this many days is quiet. Sittings are kept 30. */
export const LEAK_QUIET_DAYS = 14;
/** A checkout left unpaid is still a lead for this many days. */
export const LEAK_CHECKOUT_DAYS = 28;
/** A member who left is a lead for this many days. */
export const LEAK_ENDED_DAYS = 90;
/** A shop's plan opened and not paid for this many days is stuck. */
export const LEAK_UNOPENED_DAYS = 3;
/** What came back is read over losses at least as old as their lead, and no older than this. */
export const LEAK_HISTORY_DAYS = 365;
/** Under this many past losses, what comes back is not known. */
export const LEAK_MIN_HISTORY = 30;

export interface LeakRow {
  readonly id: string;
  /** Payments at stake now: the next one that will not come, or the one that did not. */
  readonly count: number;
  readonly cents: number;
  /** Of `count`, those whose price no record holds. They are not in `cents`. */
  readonly unpriced: number;
  /** Of `pastLost` earlier losses of this kind, how many came back. Null: nothing records it. */
  readonly pastLost: number | null;
  readonly pastBack: number | null;
}

export interface Leak {
  readonly id: LeakId;
  readonly count: number;
  readonly cents: number;
  readonly unpriced: number;
  /** The share that came back before, with its range. Null: not measured, or too few to say. */
  readonly comesBack: Rate | null;
  /** Cents that can be expected back: `cents` at the low end of that range. Null: held, not guessed. */
  readonly worth: number | null;
}

/** GET /api/v1/staff/leaks. Totals only; nobody is named. US dollars only. */
export interface StaffLeaksResponse {
  readonly at: string;
  readonly campus: string | null;
  readonly leaks: readonly Leak[];
}

const isLeak = (id: string): id is LeakId => (LEAKS as readonly string[]).includes(id);

/**
 * Leaks with something at stake: the ones whose worth is known first, most first; then the held ones by
 * what is at stake. A held one is never placed above a measured one on the size of a hope.
 */
export function rankLeaks(rows: readonly LeakRow[]): Leak[] {
  const leaks = rows.flatMap((r): Leak[] => {
    if (!isLeak(r.id) || r.count <= 0) return [];
    const known = r.pastLost !== null && r.pastBack !== null && r.pastLost >= LEAK_MIN_HISTORY ? wilson(r.pastBack, r.pastLost) : null;
    return [{ id: r.id, count: r.count, cents: r.cents, unpriced: r.unpriced, comesBack: known, worth: known?.low == null ? null : Math.floor(r.cents * known.low) }];
  });
  return leaks.sort((a, b) =>
    Number(a.worth === null) - Number(b.worth === null) || (b.worth ?? b.cents) - (a.worth ?? a.cents) || b.cents - a.cents || LEAKS.indexOf(a.id) - LEAKS.indexOf(b.id));
}
