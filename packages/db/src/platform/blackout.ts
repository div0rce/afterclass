// @quad/db — Blackout (docs/BLACKOUT.md): which part of campus a player lights, and each night's count.
//
// A night's lights are read from rows that are already there: accounts on the first night, the active
// day (`active_days`) on the others. Only a pick and the final result are stored here.
import type { blackout as rules } from '@quad/core';
import type { Db } from './shared.js';
import { Prisma } from '../generated/prisma/client.js';
import { realPlayer } from './shared.js';

/** One night of one campus. `firstNight` counts everyone with an account by `endsAt`; the others, whoever played on `day`. */
export interface NightInput {
  readonly tenantId: string;
  /** The event's own key: its first campus day. */
  readonly firstDay: string;
  readonly day: string;
  readonly firstNight: boolean;
  readonly endsAt: Date;
  /** The parts of campus, in a fixed order: a player who has not picked is given one by their id. */
  readonly zones: readonly string[];
}

export interface KeptBlackout {
  readonly result: rules.BlackoutResult;
  readonly settledAt: Date;
}

export interface BlackoutRepository {
  night(input: NightInput): Promise<Record<string, number>>;
  player(input: NightInput, userId: string): Promise<{ zone: string; picked: boolean; rank: number | null }>;
  pick(input: { tenantId: string; firstDay: string; userId: string; zone: string; now: Date }): Promise<boolean>;
  result(tenantId: string, firstDay: string): Promise<KeptBlackout | null>;
  settle(tenantId: string, firstDay: string, result: rules.BlackoutResult, now: Date): Promise<KeptBlackout>;
}

export function blackout(db: Db): BlackoutRepository {
  /** Everyone who counts on a night, with the side they light and when they first did. Load-test and closed accounts are left out. */
  const present = ({ tenantId, firstDay, day, firstNight, endsAt, zones }: NightInput): Prisma.Sql => Prisma.sql`
    SELECT who.user_id, who.at, coalesce(s.zone, (${[...zones]}::text[])[1 + ('x' || substr(md5(who.user_id), 1, 7))::bit(28)::int % ${zones.length}::int]) AS zone
    FROM (${
      firstNight
        ? Prisma.sql`SELECT m."userId" AS user_id, m."createdAt" AS at FROM "Membership" m WHERE m."tenantId" = ${tenantId} AND m."createdAt" < ${endsAt}`
        : Prisma.sql`SELECT a.user_id, a.first_at AS at FROM active_days a WHERE a.tenant_id = ${tenantId} AND a.day = ${day}::date`
    }) who
    JOIN "Membership" mine ON mine."tenantId" = ${tenantId} AND mine."userId" = who.user_id AND mine.status = 'active'
    LEFT JOIN blackout_sides s ON s.tenant_id = ${tenantId} AND s.first_day = ${firstDay} AND s.user_id = who.user_id AND s.zone = ANY(${[...zones]}::text[])
    WHERE ${realPlayer('who.user_id')}`;

  /** How many players light each side on a night. Every side is there, at 0 when nobody has come. */
  async function night(input: NightInput): Promise<Record<string, number>> {
    const rows = await db.$queryRaw<Array<{ zone: string; n: number }>>`SELECT zone, count(*)::int AS n FROM (${present(input)}) p GROUP BY zone`;
    const found = new Map(rows.map((r) => [r.zone, r.n]));
    return Object.fromEntries(input.zones.map((z) => [z, found.get(z) ?? 0]));
  }

  /** One player's side, whether they picked it, and how many of it came before them that night (null: they do not count). */
  async function player(input: NightInput, userId: string): Promise<{ zone: string; picked: boolean; rank: number | null }> {
    const [row] = await db.$queryRaw<Array<{ zone: string; picked: boolean; rank: number | null }>>`
      WITH p AS (${present(input)}), me AS (SELECT * FROM p WHERE user_id = ${userId}), pick AS (
        SELECT zone FROM blackout_sides WHERE tenant_id = ${input.tenantId} AND first_day = ${input.firstDay} AND user_id = ${userId} AND zone = ANY(${[...input.zones]}::text[]))
      SELECT
        coalesce((SELECT zone FROM pick), (${[...input.zones]}::text[])[1 + ('x' || substr(md5(${userId}::text), 1, 7))::bit(28)::int % ${input.zones.length}::int]) AS zone,
        EXISTS (SELECT 1 FROM pick) AS picked,
        (SELECT count(*)::int FROM p, me WHERE p.zone = me.zone AND (p.at, p.user_id) < (me.at, me.user_id) HAVING EXISTS (SELECT 1 FROM me)) AS rank`;
    return row!;
  }

  /** Pick a side, once. False when they already had. */
  async function pick(input: { tenantId: string; firstDay: string; userId: string; zone: string; now: Date }): Promise<boolean> {
    const { now, ...row } = input;
    return (await db.blackoutSide.createMany({ data: [{ ...row, at: now }], skipDuplicates: true })).count === 1;
  }

  const readResult = async (tenantId: string, firstDay: string): Promise<KeptBlackout | null> => {
    const row = await db.blackoutResult.findUnique({ where: { tenantId_firstDay: { tenantId, firstDay } } });
    return row ? { result: row.result as unknown as rules.BlackoutResult, settledAt: row.settledAt } : null;
  };

  /** Keep the final result. The first one stored stands, whoever reads next. */
  async function settle(tenantId: string, firstDay: string, result: rules.BlackoutResult, now: Date): Promise<KeptBlackout> {
    await db.blackoutResult.createMany({ data: [{ tenantId, firstDay, result: result as unknown as Prisma.InputJsonValue, settledAt: now }], skipDuplicates: true });
    return (await readResult(tenantId, firstDay))!;
  }

  return { night, player, pick, result: readResult, settle };
}
