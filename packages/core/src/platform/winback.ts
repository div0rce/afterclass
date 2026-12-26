// @quad/core — save and win back (ADR-0039, docs/NOTIFICATIONS.md §15): one message to a player who is
// about to stop paying, stopped, or left a checkout open. Half of those it could go to get nothing, by
// a fixed draw per player, so what a message brings in is measured and never assumed. Pure.
import { fnv1a } from './pulse.js';
import { seeded } from './offers.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * `leaving`: a membership set to end, within days of ending. `unpaid`: an Afterclass+ checkout nobody
 * finished. `store_unpaid`: the same in the store. `ended`: a membership that is over. In the order one
 * is picked when several fit: what is about to be lost first.
 */
export const WINBACK_KINDS = ['leaving', 'unpaid', 'store_unpaid', 'ended'] as const;
export type WinbackKind = (typeof WINBACK_KINDS)[number];

export const WINBACK_EXPERIMENT = 'W-01';
export type WinbackArm = 'sent' | 'held';
/** The player's half, for good. Mixed first: the low bit of a plain hash is the same draw as every other experiment's. */
export const winbackArm = (userId: string): WinbackArm => (seeded(fnv1a(`winback-1:${userId}`))() < 0.5 ? 'sent' : 'held');

/** How long before the end of a membership the message goes. Never in the last half day: too late to act on. */
export const WINBACK_LEAVING_MS = { from: 3 * DAY_MS, to: 12 * HOUR_MS } as const;
/** How long after the loss. A Stripe checkout can be paid for 24 hours; before that "nothing was charged" could turn out untrue. */
export const WINBACK_UNPAID_MS = { from: 25 * HOUR_MS, to: 4 * DAY_MS } as const;
export const WINBACK_ENDED_MS = { from: 14 * DAY_MS, to: 21 * DAY_MS } as const;
/** One message of any kind per player in this long. */
export const WINBACK_REST_MS = 30 * DAY_MS;
/** Nobody who paid for anything in this long is sold to. */
export const WINBACK_PAID_MS = 7 * DAY_MS;
/** What a player pays, and whether they are back, is read over this long after. */
export const WINBACK_READ_MS = 14 * DAY_MS;
/** Local hours, on the campus clock, in which one may go out: from 11 AM until 8 PM. */
export const WINBACK_HOURS = { from: 11, to: 20 } as const;
/** Rows are kept this long: what the leak finder reads back. */
export const WINBACK_KEEP_DAYS = 365;

/** May one go out now, on this campus's clock? */
export function winbackHour(now: Date, timeZone: string): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour >= WINBACK_HOURS.from && hour < WINBACK_HOURS.to;
}
