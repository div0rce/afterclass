// @quad/core — the Growth report's arithmetic (docs/ANALYTICS.md §13), shared by the staff Growth
// report (apps/api) and the Ops MCP (apps/ops-mcp). Pure: rows in, numbers out. Every share carries
// its count and a 95% Wilson interval, and nothing here compares two groups and calls the difference real.
import type * as contracts from './growth.js';

/** One account in a growth report: no id, email, handle or code, only what the arithmetic reads. */
export interface SignupRow {
  readonly createdAt: Date;
  readonly source: string | null;
  readonly campaign: string | null;
  /** Created through an invite link and credited to an inviter. */
  readonly referred: boolean;
  readonly firstPlayAt: Date | null;
  /** Which of days 1, 7 and 30 after the sign-up day (UTC) the account played on. */
  readonly returned: readonly number[];
}

export interface CounterRow {
  readonly metric: string;
  /** A visit's tags, or the surface a share came from; null for an invite open (the code is left out). */
  readonly key: string | null;
  readonly n: number;
}

const Z = 1.96;
/** Below this many, a share is flagged as too few to read anything into. */
export const SMALL_N = 30;

/** k of n with its 95% Wilson score interval. */
export function wilson(k: number, n: number): contracts.Rate {
  if (n <= 0) return { k, n, rate: null, low: null, high: null, small: true };
  const p = k / n;
  const z2 = Z * Z;
  const scale = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / scale;
  const half = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / scale;
  return { k, n, rate: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half), small: n < SMALL_N };
}

const DAY_MS = 86_400_000;
/** Days since 1970-01-01, UTC. */
const dayIndex = (at: Date): number => Math.floor(at.getTime() / DAY_MS);
const isoDay = (index: number): string => new Date(index * DAY_MS).toISOString().slice(0, 10);
/** 1970-01-01 was a Thursday: three days after a Monday. */
const mondayOf = (index: number): number => index - ((index + 3) % 7);

/** First UTC day of a `weeks`-week window ending this week: a Monday, so the oldest cohort is a whole week. */
export const windowStart = (now: Date, weeks: number): string => isoDay(mondayOf(dayIndex(now)) - (weeks - 1) * 7);

/** Return on day N: of the accounts whose day N (UTC) has ended, the share that played on it. */
export function returns(rows: readonly SignupRow[], today: number): contracts.Returns {
  const on = (n: number): contracts.Rate => {
    const due = rows.filter((r) => dayIndex(r.createdAt) + n < today);
    return wilson(due.filter((r) => r.returned.includes(n)).length, due.length);
  };
  return { d1: on(1), d7: on(7), d30: on(30) };
}

const played = (rows: readonly SignupRow[]): contracts.Rate => wilson(rows.filter((r) => r.firstPlayAt !== null).length, rows.length);

/**
 * Arrived through an invite link: credited to an inviter, or tagged `invite` by the link's landing.
 * The tag counts on its own because the reward cap (INVITES_PER_DAY) stops writing referral rows,
 * and an account past the cap still came by invite.
 */
export const invited = (row: SignupRow): boolean => row.referred || row.source === 'invite';

/** How an account arrived: an invite link first, then its campaign tags, else `direct`. */
export function sourceOf(row: SignupRow): string {
  if (invited(row)) return 'invite';
  if (!row.source) return 'direct';
  return row.campaign ? `${row.source} / ${row.campaign}` : row.source;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

export interface GrowthReportInput {
  readonly rows: readonly SignupRow[];
  readonly counters: readonly CounterRow[];
  /** Visits are not split by campus: false when one campus is shown. */
  readonly withVisits: boolean;
  readonly now: Date;
}

export type GrowthReport = Pick<contracts.StaffGrowthResponse, 'funnel' | 'cohorts' | 'sources' | 'invites'>;

export function growthReport({ rows, counters, withVisits, now }: GrowthReportInput): GrowthReport {
  const today = dayIndex(now);
  const sum = (metric: string): number => counters.filter((c) => c.metric === metric).reduce((total, c) => total + c.n, 0);
  const visits = withVisits ? sum('visit') : null;

  const cohorts = [...groupBy(rows, (r) => isoDay(mondayOf(dayIndex(r.createdAt))))]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([week, members]) => ({ week, signups: members.length, played: played(members), ...returns(members, today) }));

  const sources = [...groupBy(rows, sourceOf)]
    .map(([source, members]) => ({ source, signups: members.length, played: played(members), ...returns(members, today) }))
    .sort((a, b) => b.signups - a.signups || a.source.localeCompare(b.source));

  const referred = rows.filter(invited);
  const organic = rows.filter((r) => !invited(r));

  return {
    funnel: {
      visits,
      signedUp: visits !== null && visits >= rows.length ? wilson(rows.length, visits) : null,
      signups: rows.length,
      played: played(rows),
      ...returns(rows, today),
    },
    cohorts,
    sources,
    invites: {
      opens: sum('invite_open'),
      shares: Object.fromEntries(counters.filter((c) => c.metric === 'share').map((c) => [c.key ?? '', c.n])),
      signups: referred.length,
      played: played(referred),
      referred: returns(referred, today),
      organic: returns(organic, today),
    },
  };
}
