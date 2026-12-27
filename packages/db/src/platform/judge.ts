// @quad/db — what the judge keeps (ADR-0046): the plan each experiment started under, and every read of
// it. Both tables are append-only (a trigger refuses UPDATE, DELETE and TRUNCATE), so a plan cannot be
// changed after its numbers were seen, and a read cannot be taken back. Also M-01's read of the feed.
import { Prisma } from '../generated/prisma/client.js';
import { realPlayer, type Db } from './shared.js';

export interface ExperimentRunRow {
  readonly id: string;
  readonly planHash: string;
  readonly startedAt: Date;
}
export interface ExperimentReadRow {
  readonly experiment: string;
  readonly kind: 'read' | 'check';
  readonly due: Date;
  readonly at: Date;
  readonly verdict: string;
  readonly because: string;
  /** The arm everyone gets from here on. Null: it goes on. */
  readonly winner: string | null;
  readonly numbers: unknown;
}
/** One player of M-01: what they were shown and did, and the days that says something about. */
export interface FeedArmRow {
  readonly arm: string;
  readonly shown: number;
  readonly done: number;
  readonly days: number;
  /** Of `days`, the ones whose next day's visits are still stored; `back` is out of these. */
  readonly backDays: number;
  readonly back: number;
  readonly finished: number;
}

export function judge(db: Db) {
  async function runs(): Promise<ExperimentRunRow[]> {
    return db.experimentRun.findMany({ select: { id: true, planHash: true, startedAt: true }, orderBy: { id: 'asc' } });
  }

  /** Started once, by whichever server gets there first; the plan it wrote is the one that counts. */
  async function start(input: { id: string; plan: unknown; planHash: string; startedAt: Date; now: Date }): Promise<void> {
    await db.experimentRun.createMany({ data: [{ id: input.id, plan: input.plan as Prisma.InputJsonValue, planHash: input.planHash, startedAt: input.startedAt, createdAt: input.now }], skipDuplicates: true });
  }

  async function reads(): Promise<ExperimentReadRow[]> {
    const rows = await db.experimentRead.findMany({ orderBy: [{ experiment: 'asc' }, { due: 'asc' }] });
    return rows.map((r) => ({ experiment: r.experiment, kind: r.kind as ExperimentReadRow['kind'], due: r.due, at: r.at, verdict: r.verdict, because: r.because, winner: r.winner, numbers: r.numbers }));
  }

  /** One read per date: the second server's is dropped, never merged. */
  async function record(row: ExperimentReadRow): Promise<boolean> {
    const done = await db.experimentRead.createMany({ data: [{ ...row, numbers: row.numbers as Prisma.InputJsonValue }], skipDuplicates: true });
    return done.count === 1;
  }

  /** A real player's first exposure still stored: when an experiment that starts by itself did start. */
  async function firstExposure(experiment: string): Promise<Date | null> {
    return (await db.experimentExposure.aggregate({ where: { experiment, user: { isSynthetic: false } }, _min: { createdAt: true } }))._min.createdAt;
  }

  /**
   * M-01, one row per player and arm: cards on screen that were not a random draw, and how many were done;
   * and of their days with one, on how many they were back the next day (any page) and had finished the
   * daily game. Days are campus days, as the feed stores them; the caller leaves out the last two, not being
   * over. Nothing after `at`, the read's own date, counts. `backFrom`: the first day asked whether they came
   * back, because visits are deleted long before what the feed showed is.
   */
  async function feedArms(input: { from: string; until: string; backFrom: string; at: Date; zones: ReadonlyMap<string, string> }): Promise<FeedArmRow[]> {
    return db.$queryRaw<FeedArmRow[]>`
      WITH zones AS (SELECT * FROM unnest(${[...input.zones.keys()]}::text[], ${[...input.zones.values()]}::text[]) AS t(id, zone)),
      cards AS (
        SELECT f.arm, f.user_id, f.tenant_id, f.day, count(*) AS shown, count(*) FILTER (WHERE f.done_at <= ${input.at}) AS done
        FROM feed_shows f
        WHERE f.day >= ${input.from} AND f.day < ${input.until} AND f.shown_at <= ${input.at} AND NOT f.random AND ${realPlayer('f.user_id')}
        GROUP BY f.arm, f.user_id, f.tenant_id, f.day
      )
      SELECT c.arm, sum(c.shown)::int AS shown, sum(c.done)::int AS done, count(*)::int AS days,
        (count(*) FILTER (WHERE c.day >= ${input.backFrom}))::int AS "backDays",
        (count(*) FILTER (WHERE c.day >= ${input.backFrom} AND (
          EXISTS (SELECT 1 FROM feed_shows n WHERE n.user_id = c.user_id AND n.day = (c.day::date + 1)::text AND n.shown_at <= ${input.at})
          OR EXISTS (SELECT 1 FROM sittings x WHERE x.user_id = c.user_id AND x.started_at >= c.day::date + 1 AND x.started_at < c.day::date + 3 AND x.started_at <= ${input.at} AND (x.started_at AT TIME ZONE 'UTC' AT TIME ZONE coalesce(z.zone, 'UTC'))::date = c.day::date + 1)
          OR EXISTS (SELECT 1 FROM decisions x WHERE x.user_id = c.user_id AND x.created_at >= c.day::date + 1 AND x.created_at < c.day::date + 3 AND x.created_at <= ${input.at} AND (x.created_at AT TIME ZONE 'UTC' AT TIME ZONE coalesce(z.zone, 'UTC'))::date = c.day::date + 1))))::int AS back,
        (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM daily_runs r WHERE r.user_id = c.user_id AND r.tenant_id = c.tenant_id AND r.day = c.day::date AND r.finished_at <= ${input.at})))::int AS finished
      FROM cards c LEFT JOIN zones z ON z.id = c.tenant_id GROUP BY c.arm, c.user_id ORDER BY c.arm, c.user_id`;
  }

  return { runs, start, reads, record, firstExposure, feedArms };
}

export type JudgeRepository = ReturnType<typeof judge>;
