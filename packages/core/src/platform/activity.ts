// @quad/core — active players, return across release weeks, and MRR (docs/ANALYTICS.md §13.5-§13.7).
// Pure: rows in, numbers out. The staff Growth report computes them; every one carries an evidence
// grade (`EVIDENCE`), shown next to the number.
import type { Rate } from './growth.js';
import { wilson } from './growth-report.js';
import { addDays, localDay } from './streaks.js';

/**
 * How much a number can be trusted, in the FIRST evidence-register format:
 * A: counted from records the server wrote as it happened; B: derived from such records by a stated
 * rule (a ratio, a boundary, a mirrored price); C: estimated (an assumption fills a gap).
 */
export type EvidenceGrade = 'A' | 'B' | 'C';

export const EVIDENCE = {
  dau: 'A',
  wau: 'A',
  mau: 'A',
  stickiness: 'B',
  releaseReturn: 'B',
  mrr: 'B',
} as const satisfies Record<string, EvidenceGrade>;

/** Trailing window for MAU: four whole weeks, so every weekday counts the same number of times. */
export const MAU_DAYS = 28;

/** One player's plays on one campus-local day (the `active_days` table). `player` never leaves the API. */
export interface ActiveDayRow {
  readonly player: string;
  /** Campus-local calendar day, YYYY-MM-DD. */
  readonly day: string;
  readonly firstAt: Date;
  readonly lastAt: Date;
}

export interface ActiveCounts {
  /** The last campus day that has ended: DAU is for it, WAU and MAU end on it. */
  readonly day: string;
  readonly dau: number;
  readonly wau: number;
  readonly mau: number;
  /** DAU of MAU. */
  readonly stickiness: Rate;
}

/**
 * The last calendar day that has ended on every campus clock given: the day before the earliest
 * "today" among them. A day is counted only once it is over (ADR-0015, as day N returns).
 */
export function lastEndedDay(now: Date, timeZones: readonly string[]): string {
  const todays = (timeZones.length ? timeZones : ['UTC']).map((z) => localDay(now, z)).sort();
  return addDays(todays[0] as string, -1);
}

const distinct = (rows: readonly ActiveDayRow[], from: string, to: string): number =>
  new Set(rows.filter((r) => r.day >= from && r.day <= to).map((r) => r.player)).size;

/** DAU, WAU (7 days) and MAU (28 days) ending on `day`, and DAU/MAU. */
export function activeCounts(rows: readonly ActiveDayRow[], day: string): ActiveCounts {
  const dau = distinct(rows, day, day);
  const mau = distinct(rows, addDays(day, -(MAU_DAYS - 1)), day);
  return { day, dau, wau: distinct(rows, addDays(day, -6), day), mau, stickiness: wilson(dau, mau) };
}

/** One release week: from a game's release to the next one's (or a week later for the last). */
export interface ReleaseWeek {
  readonly week: number;
  readonly start: Date;
  readonly end: Date;
}

/** Release weeks from release instants in registry order. A week ends when the next release starts. */
export function releaseWeeks(releases: ReadonlyArray<{ readonly week: number; readonly releaseAt: Date }>): ReleaseWeek[] {
  const sorted = [...releases].sort((a, b) => a.releaseAt.getTime() - b.releaseAt.getTime());
  return sorted.map((r, i) => ({ week: r.week, start: r.releaseAt, end: sorted[i + 1]?.releaseAt ?? new Date(r.releaseAt.getTime() + 7 * 86_400_000) }));
}

export interface ReleaseReturn {
  readonly week: number;
  /** Release instant, ISO. */
  readonly start: string;
  /** Players who played in this release week. */
  readonly active: number;
  /** Of them, the share who played again in the next release week; null until that week has ended. */
  readonly back: Rate | null;
}

/**
 * Players active in release week N who are active again in week N+1. A day row puts its player in
 * a week when its first or last play falls inside it: a campus day is shorter than a week, so a day
 * spanning a release puts the player in both weeks only if they played on both sides of it.
 */
export function releaseReturns(rows: readonly ActiveDayRow[], weeks: readonly ReleaseWeek[], now: Date): ReleaseReturn[] {
  const inWeek = (w: ReleaseWeek): Set<string> => {
    const within = (at: Date): boolean => at >= w.start && at < w.end;
    return new Set(rows.filter((r) => within(r.firstAt) || within(r.lastAt)).map((r) => r.player));
  };
  const started = weeks.filter((w) => w.start <= now);
  const sets = started.map(inWeek);
  return started.map((w, i) => {
    const next = started[i + 1];
    const these = sets[i] as Set<string>;
    const back = next && next.end <= now ? wilson([...these].filter((p) => (sets[i + 1] as Set<string>).has(p)).length, these.size) : null;
    return { week: w.week, start: w.start.toISOString(), active: these.size, back };
  });
}

/**
 * A revenue line. Only a subscription is recurring; a sponsor payment or a catalogue purchase is a
 * one-off and never part of MRR (docs/ANALYTICS.md §13.7).
 */
export type RevenueLine =
  | {
      readonly kind: 'subscription';
      /** Stripe's status, as stored in `plus_subscriptions`. */
      readonly status: string;
      /** What it renews at each month; null when Stripe gave no amount. */
      readonly amountCents: number | null;
      readonly currency: string | null;
      readonly currentPeriodEnd: Date;
    }
  | { readonly kind: 'one_off'; readonly source: 'sponsor' | 'catalogue'; readonly amountCents: number; readonly currency: string };

export interface Mrr {
  /** Monthly recurring revenue in minor units, per currency (lowercase ISO code). */
  readonly cents: Readonly<Record<string, number>>;
  /** Subscriptions counted. */
  readonly subscriptions: number;
  /** Subscriptions that would count but have no stored amount: left out of `cents`, never guessed. */
  readonly unpriced: number;
}

/**
 * Contracted monthly recurring revenue now: every subscription Stripe has `active` whose paid period
 * has not ended, at the amount it renews at. A cancelling one counts until its period ends; a
 * trialing, past-due, unpaid, paused or cancelled one does not. One-off payments never count.
 * ponytail: Plus is monthly only; divide by 12 when the annual plan (M10) stores an interval.
 */
export function mrr(lines: readonly RevenueLine[], now: Date): Mrr {
  const cents: Record<string, number> = {};
  let subscriptions = 0;
  let unpriced = 0;
  for (const l of lines) {
    if (l.kind !== 'subscription' || l.status !== 'active' || l.currentPeriodEnd <= now) continue;
    if (l.amountCents === null || !l.currency) {
      unpriced += 1;
      continue;
    }
    subscriptions += 1;
    const currency = l.currency.toLowerCase();
    cents[currency] = (cents[currency] ?? 0) + l.amountCents;
  }
  return { cents, subscriptions, unpriced };
}
