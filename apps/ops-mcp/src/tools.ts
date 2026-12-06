// apps/ops-mcp — the tools. Every number comes from the ops_* views through @quad/db and the Growth
// report's own arithmetic in @quad/core, so a tool and the staff Growth page always agree. Nothing
// returned names a person: the views have no id, email, handle or invite code to return.
import { readFile } from 'node:fs/promises';
import { platform } from '@quad/core';
import type { PlatformRepository } from '@quad/db';
import { parseExperiments } from './experiments.js';

export interface ToolDeps {
  readonly growth: Pick<PlatformRepository['growth'], 'signups' | 'counters' | 'daily' | 'campuses'>;
  readonly fetch: typeof fetch;
  readonly now: () => Date;
  readonly experimentsPath: string;
  readonly readyzUrl: string;
  readonly statusUrl: string;
}

type Args = Record<string, unknown>;

export interface Tool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: object;
  run(args: Args, deps: ToolDeps): Promise<unknown>;
}

/** A bad argument: reported to the client as a tool error it can correct, not a server fault. */
export class ArgError extends Error {}

function int(args: Args, name: string, fallback: number, min: number, max: number): number {
  const v = args[name] ?? fallback;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new ArgError(`${name} must be a whole number from ${min} to ${max}`);
  return v;
}

/** An optional id or tag: letters, digits, `_`, `.` and `-`. Anything else is refused, never sent to SQL. */
function word(args: Args, name: string): string | null {
  const v = args[name];
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^[\w.-]{1,64}$/.test(v)) throw new ArgError(`${name} must be an id like ten_rutgers`);
  return v;
}

const WINDOW = {
  weeks: { type: 'integer', minimum: 1, maximum: 52, default: 12, description: 'Whole weeks of sign-ups, from a Monday (UTC) through today.' },
  campus: { type: 'string', description: 'A campus id (see the campuses tool). Leave out for every campus.' },
};

/** The staff Growth report for a window and campus, exactly as GET /api/v1/staff/growth computes it. */
async function report(args: Args, deps: ToolDeps) {
  const weeks = int(args, 'weeks', 12, 1, 52);
  const campus = word(args, 'campus');
  const now = deps.now();
  const since = platform.windowStart(now, weeks);
  const [rows, counters] = await Promise.all([deps.growth.signups(since, campus), deps.growth.counters(since, campus)]);
  // Visits are not tied to a campus, so a one-campus report has none (as on the staff page).
  return { campus, weeks, since, ...platform.growthReport({ rows, counters, withVisits: campus === null, now }) };
}

const utcDay = (at: Date): string => at.toISOString().slice(0, 10);

async function probe(url: string, deps: ToolDeps) {
  const started = Date.now();
  try {
    const res = await deps.fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // not JSON: report the status only
    }
    return { url, status: res.status, ok: res.ok, ms: Date.now() - started, body };
  } catch (err) {
    return { url, status: null, ok: false, ms: Date.now() - started, error: err instanceof Error ? err.name : 'error' };
  }
}

export const TOOLS: readonly Tool[] = [
  {
    name: 'campuses',
    description: 'Campus ids and titles, for the campus argument of the other tools.',
    inputSchema: { type: 'object', properties: {} },
    run: (_args, deps) => deps.growth.campuses(),
  },
  {
    name: 'growth_funnel',
    description:
      'The growth funnel (visits, sign-ups, played once, back on day 1/7/30) and weekly sign-up cohorts for a window and campus. ' +
      'Each share is k of n with a 95% Wilson range; n under 30 is flagged small. A return counts only once its day has ended.',
    inputSchema: { type: 'object', properties: WINDOW },
    run: async (args, deps) => {
      const { campus, weeks, since, funnel, cohorts } = await report(args, deps);
      return { campus, weeks, since, funnel, cohorts };
    },
  },
  {
    name: 'growth_sources',
    description: 'Sign-ups by acquisition source (invite, utm_source / campaign, or direct), each with played and day 1/7/30 return.',
    inputSchema: { type: 'object', properties: WINDOW },
    run: async (args, deps) => {
      const { campus, weeks, since, sources } = await report(args, deps);
      return { campus, weeks, since, sources };
    },
  },
  {
    name: 'invite_performance',
    description: 'Invite links: opens, sign-ups through a link, the share who played, and day 7/30 return for invited vs not-invited accounts. Counts only; no codes.',
    inputSchema: { type: 'object', properties: WINDOW },
    run: async (args, deps) => {
      const { campus, weeks, since, invites } = await report(args, deps);
      return { campus, weeks, since, invites };
    },
  },
  {
    name: 'daily_counters',
    description:
      'Day-by-day counters (metric visit: key is the campaign tags; metric invite_open: no key, links is how many invite links the count came from; metric share: key is the surface a link was shared from). Newest first.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 366, default: 14, description: 'Days back from today (UTC), today included.' },
        campus: WINDOW.campus,
        metric: { type: 'string', description: 'visit, invite_open or share. Leave out for all.' },
      },
    },
    run: async (args, deps) => {
      const days = int(args, 'days', 14, 1, 366);
      const since = utcDay(new Date(deps.now().getTime() - (days - 1) * 86_400_000));
      return { since, rows: await deps.growth.daily(since, word(args, 'campus'), word(args, 'metric')) };
    },
  },
  {
    name: 'experiments',
    description: 'The experiment register from docs/EXPERIMENTS.md: hypothesis, metric and threshold, method, read dates, status and evidence grade.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'One experiment, e.g. G-02. Leave out for all.' } } },
    run: async (args, deps) => {
      const id = word(args, 'id');
      const all = parseExperiments(await readFile(deps.experimentsPath, 'utf8'));
      return id ? all.filter((e) => e.id === id) : all;
    },
  },
  {
    name: 'live_health',
    description: "Live health: the API's /readyz (database and Redis) and the public status page's JSON (status.afterclass.lol/json). Five-second timeout each.",
    inputSchema: { type: 'object', properties: {} },
    run: async (_args, deps) => {
      const [readyz, status] = await Promise.all([probe(deps.readyzUrl, deps), probe(deps.statusUrl, deps)]);
      return { checkedAt: deps.now().toISOString(), readyz, status };
    },
  },
];
