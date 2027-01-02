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
  readonly kind: 'plain' | 'kit' | 'round';
  /** What the player brought, as it was when the run was dealt. */
  readonly kit: unknown;
  readonly rung: number | null;
  /** The other player's round it is played against. */
  readonly momentId: string | null;
}

/** What a player has earned in a game with a shop, and holds. */
export interface SoloGear {
  readonly earned: number;
  readonly kit: unknown;
  readonly reach: number;
}

export function runs(db: Db) {
  /**
   * Deal a run. A player has one run of a game out at a time: dealing another ends the last one unscored. A
   * round in the feed is counted apart, so that playing one never ends the run they have open on the game's page.
   */
  async function deal(input: { tenantId: string; userId: string; game: string; seed: number; version: number; rung: number | null; now: Date; kit?: Readonly<Record<string, number>> | null; round?: { momentId: string | null } }): Promise<string> {
    const { tenantId, userId, game, seed, version, rung, now, kit = null, round } = input;
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`solo:${userId}`}))`;
      await tx.soloRun.deleteMany({ where: { userId, game, endedAt: null, kind: round ? 'round' : { not: 'round' } } });
      return (await tx.soloRun.create({ data: { tenantId, userId, game, seed: BigInt(seed), version, rung, beganAt: now, ...(round ? { kind: 'round', momentId: round.momentId } : kit ? { kind: 'kit', kit } : {}) }, select: { id: true } })).id;
    });
  }

  /** A player's own run, or null. */
  async function get(id: string, userId: string): Promise<SoloDeal | null> {
    const r = await db.soloRun.findFirst({ where: { id, userId }, select: { id: true, tenantId: true, game: true, seed: true, version: true, beganAt: true, endedAt: true, kind: true, kit: true, rung: true, momentId: true } });
    return r ? { id: r.id, tenantId: r.tenantId, game: r.game, seed: Number(r.seed), version: r.version, beganAt: r.beganAt, finished: r.endedAt !== null, kind: r.kind === 'kit' || r.kind === 'round' ? r.kind : 'plain', kit: r.kit, rung: r.rung, momentId: r.momentId } : null;
  }

  /** Keep a run's score, and what a kit run brought in with it. False when it was already finished: two sends of one run are one run. */
  async function finish(input: { id: string; userId: string; score: number; ticks: number; log: unknown; cleared: boolean | null; day: string; now: Date; credit?: { game: string; earned: number; reach: number } }): Promise<boolean> {
    const { id, userId, score, ticks, log, cleared, day, now, credit } = input;
    return db.$transaction(async (tx) => {
      if ((await tx.soloRun.updateMany({ where: { id, userId, endedAt: null }, data: { score, ticks, log: log as Prisma.InputJsonValue, cleared, day, endedAt: now } })).count !== 1) return false;
      if (credit) {
        const { game, earned, reach } = credit;
        await tx.$executeRaw`
          INSERT INTO solo_progress (user_id, game, earned, reach) VALUES (${userId}, ${game}, ${earned}, ${reach})
          ON CONFLICT (user_id, game) DO UPDATE SET earned = solo_progress.earned + excluded.earned, reach = greatest(solo_progress.reach, excluded.reach)`;
      }
      return true;
    });
  }

  /** What a player has in a game with a shop. Nothing, before their first kit run. */
  async function gear(userId: string, game: string): Promise<SoloGear> {
    const r = await db.soloProgress.findUnique({ where: { userId_game: { userId, game } }, select: { earned: true, kit: true, reach: true } });
    return r ?? { earned: 0, kit: {}, reach: 0 };
  }

  /** Change what a player holds, one change at a time: `next` is asked under the row's lock, and null leaves it as it is. */
  async function setKit(userId: string, game: string, next: (now: SoloGear) => Readonly<Record<string, number>> | null): Promise<void> {
    await db.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<SoloGear[]>`SELECT earned, kit, reach FROM solo_progress WHERE user_id = ${userId} AND game = ${game} FOR UPDATE`;
      const kit = next(r ?? { earned: 0, kit: {}, reach: 0 });
      if (r && kit) await tx.soloProgress.update({ where: { userId_game: { userId, game } }, data: { kit } });
    });
  }

  /** A player's best plain run by these rules, ever and on one day, leaving out one run. Null before they have one. A score made by older rules says nothing about one made now. */
  async function best(userId: string, game: string, version: number, day: string, but = ''): Promise<{ readonly ever: number | null; readonly today: number | null }> {
    const max = async (on: string | undefined): Promise<number | null> => (await db.soloRun.aggregate({ where: { userId, game, version, kind: 'plain', score: { not: null }, id: { not: but }, ...(on ? { day: on } : {}) }, _max: { score: true } }))._max.score;
    const [ever, today] = await Promise.all([max(undefined), max(day)]);
    return { ever, today };
  }

  /** A player's best round of a game in the feed by these rules, leaving out one. Null before they have one. */
  async function bestRound(userId: string, game: string, version: number, but = ''): Promise<number | null> {
    return (await db.soloRun.aggregate({ where: { userId, game, version, kind: 'round', score: { not: null }, id: { not: but } }, _max: { score: true } }))._max.score;
  }

  /** The highest rung of a ladder a player has beaten since a day, or null for none. */
  async function climbed(userId: string, game: string, since: string): Promise<number | null> {
    return (await db.soloRun.aggregate({ where: { userId, game, kind: { not: 'round' }, cleared: true, day: { gte: since } }, _max: { rung: true } }))._max.rung;
  }

  /** Every player's best plain run of a campus: on some days, by today's rules, or null for all time and any rules. A score of nothing is on no board. */
  function bests(tenantId: string, game: string, on: { readonly version: number; readonly from: string; readonly to?: string } | null): Promise<ScoreRow[]> {
    return db.$queryRaw<ScoreRow[]>`
      SELECT user_id AS id, max(score)::int AS score FROM solo_runs
      WHERE tenant_id = ${tenantId} AND game = ${game} AND kind = 'plain' AND score > 0 ${on === null ? Prisma.empty : Prisma.sql`AND version = ${on.version} AND day >= ${on.from}`} ${on?.to === undefined ? Prisma.empty : Prisma.sql`AND day <= ${on.to}`}
      GROUP BY user_id`;
  }

  /** Which kinds of night (`seed % nights`) a player has scored on since a day, under these rules. */
  async function nightsBeaten(userId: string, game: string, version: number, nights: number, since: string): Promise<number[]> {
    const rows = await db.$queryRaw<{ night: number }[]>`
      SELECT DISTINCT (seed % ${nights}::int)::int AS night FROM solo_runs
      WHERE user_id = ${userId} AND game = ${game} AND version = ${version} AND kind <> 'round' AND score > 0 AND day >= ${since}
      ORDER BY night`;
    return rows.map((r) => r.night);
  }

  /** The timed pass: runs nobody finished are deleted, and the touches of old ones are dropped. Scores stay. */
  async function sweep(input: { dealtBefore: Date; logsBefore: Date }): Promise<number> {
    const left = await db.soloRun.deleteMany({ where: { endedAt: null, beganAt: { lt: input.dealtBefore } } });
    const old = await db.$executeRaw`UPDATE solo_runs SET log = NULL WHERE log IS NOT NULL AND ended_at < ${input.logsBefore}`;
    return left.count + old;
  }

  return { deal, get, finish, gear, setKit, best, bestRound, climbed, bests, nightsBeaten, sweep };
}

export type RunsRepository = ReturnType<typeof runs>;
