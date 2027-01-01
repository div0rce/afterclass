// @quad/db — solo games (docs/RUNS.md): runs as they are dealt and finished, and what their boards read.
import type { Db } from './shared.js';
import { Prisma } from '../generated/prisma/client.js';
import type { ScoreRow } from './scores.js';

export interface SoloDeal {
  readonly id: string;
  readonly tenantId: string;
  readonly game: string;
  readonly seed: number;
  readonly version: number;
  readonly beganAt: Date;
  readonly finished: boolean;
}

export function runs(db: Db) {
  /** Deal a run. A player has one run of a game out at a time: dealing another ends the last one unscored. */
  async function deal(input: { tenantId: string; userId: string; game: string; seed: number; version: number; now: Date }): Promise<string> {
    const { tenantId, userId, game, seed, version, now } = input;
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`solo:${userId}`}))`;
      await tx.soloRun.deleteMany({ where: { userId, game, endedAt: null } });
      return (await tx.soloRun.create({ data: { tenantId, userId, game, seed: BigInt(seed), version, beganAt: now }, select: { id: true } })).id;
    });
  }

  /** A player's own run, or null. */
  async function get(id: string, userId: string): Promise<SoloDeal | null> {
    const r = await db.soloRun.findFirst({ where: { id, userId }, select: { id: true, tenantId: true, game: true, seed: true, version: true, beganAt: true, endedAt: true } });
    return r ? { id: r.id, tenantId: r.tenantId, game: r.game, seed: Number(r.seed), version: r.version, beganAt: r.beganAt, finished: r.endedAt !== null } : null;
  }

  /** Keep a run's score. False when it was already finished: two sends of one run are one run. */
  async function finish(input: { id: string; userId: string; score: number; ticks: number; log: unknown; day: string; now: Date }): Promise<boolean> {
    const { id, userId, score, ticks, log, day, now } = input;
    return (await db.soloRun.updateMany({ where: { id, userId, endedAt: null }, data: { score, ticks, log: log as Prisma.InputJsonValue, day, endedAt: now } })).count === 1;
  }

  /** A player's best, ever and on one day, leaving out one run. Null before they have one. */
  async function best(userId: string, game: string, day: string, but = ''): Promise<{ readonly ever: number | null; readonly today: number | null }> {
    const max = async (on: string | undefined): Promise<number | null> => (await db.soloRun.aggregate({ where: { userId, game, score: { not: null }, id: { not: but }, ...(on ? { day: on } : {}) }, _max: { score: true } }))._max.score;
    const [ever, today] = await Promise.all([max(undefined), max(day)]);
    return { ever, today };
  }

  /** Every player's best of a campus, from a day on. `since` null: all time. A score of nothing is on no board. */
  function bests(tenantId: string, game: string, since: string | null): Promise<ScoreRow[]> {
    return db.$queryRaw<ScoreRow[]>`
      SELECT user_id AS id, max(score)::int AS score FROM solo_runs
      WHERE tenant_id = ${tenantId} AND game = ${game} AND score > 0 ${since === null ? Prisma.empty : Prisma.sql`AND day >= ${since}`}
      GROUP BY user_id`;
  }

  /** Which kinds of night (`seed % nights`) a player has scored on since a day, under these rules. */
  async function nightsBeaten(userId: string, game: string, version: number, nights: number, since: string): Promise<number[]> {
    const rows = await db.$queryRaw<{ night: number }[]>`
      SELECT DISTINCT (seed % ${nights}::int)::int AS night FROM solo_runs
      WHERE user_id = ${userId} AND game = ${game} AND version = ${version} AND score > 0 AND day >= ${since}
      ORDER BY night`;
    return rows.map((r) => r.night);
  }

  /** The timed pass: runs nobody finished are deleted, and the touches of old ones are dropped. Scores stay. */
  async function sweep(input: { dealtBefore: Date; logsBefore: Date }): Promise<number> {
    const left = await db.soloRun.deleteMany({ where: { endedAt: null, beganAt: { lt: input.dealtBefore } } });
    const old = await db.$executeRaw`UPDATE solo_runs SET log = NULL WHERE log IS NOT NULL AND ended_at < ${input.logsBefore}`;
    return left.count + old;
  }

  return { deal, get, finish, best, bests, nightsBeaten, sweep };
}

export type RunsRepository = ReturnType<typeof runs>;
