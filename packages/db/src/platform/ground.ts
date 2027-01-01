// @quad/db — Common Ground (docs/GROUND.md): where each player is in the game, the camps two players
// share, and each camp's finished days.
//
// The rules are @quad/core's and the caller runs them; this file only makes sure they are run on the
// newest state, one at a time. Everything that changes a camp, and the lives of the two in it, holds that
// camp's row; everything that looks for a partner holds the campus's meadow lock. So the same wood is
// never spent by two requests at once, and nobody is given two partners.
import { randomUUID } from 'node:crypto';
import { ground as rules } from '@quad/core';
import { notify } from './progress.js';
import type { Db, Tx } from './shared.js';
import { Prisma } from '../generated/prisma/client.js';

export type GroundStatus = 'idle' | 'waiting' | 'camp' | 'over';

/** How a player's last camp ended, kept until they go on or the run is deleted. */
export interface GroundEnding {
  readonly campId: string;
  readonly seat: rules.SeatNo;
  readonly ending: rules.Ending;
  readonly together: number;
  readonly lasted: number;
  readonly newBest: boolean;
  /** Whether the other seat was the computer's when it ended. */
  readonly computer: boolean;
}

export interface GroundLifeRow {
  readonly status: GroundStatus;
  readonly campId: string | null;
  readonly runId: string | null;
  readonly pack: rules.Pack | null;
  readonly ending: GroundEnding | null;
  readonly best: number;
  readonly waitingSince: Date | null;
  readonly seenAt: Date | null;
}

export type GroundSeats = readonly [string | null, string | null];
export interface GroundCampRow {
  readonly id: string;
  readonly tenantId: string;
  /** Null: the computer's. */
  readonly seats: GroundSeats;
  readonly state: rules.Camp;
  readonly endedAt: Date | null;
}

/** What one act did to a camp, to be stored all together or not at all. */
export interface GroundChange {
  readonly state: rules.Camp;
  readonly seats?: GroundSeats;
  readonly record?: rules.DayRecord;
  readonly over?: boolean;
  /** Whose camp is over, and what they carry on with: null when their run is over too. */
  readonly leaving?: ReadonlyArray<{ readonly userId: string; readonly pack: rules.Pack | null; readonly ending: Omit<GroundEnding, 'newBest' | 'campId'> }>;
}

/** The bell line for a night that fell while its player was away. */
const DAWN = 'ground.dawn';
const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
const LIFE = { status: true, campId: true, runId: true, pack: true, ending: true, best: true, waitingSince: true, seenAt: true } as const;
const meadow = (tx: Tx, tenantId: string): Promise<number> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ground:${tenantId}`}))`;

const toCamp = (row: { id: string; tenantId: string; seatA: string | null; seatB: string | null; state: unknown; endedAt: Date | null }): GroundCampRow => ({
  id: row.id, tenantId: row.tenantId, seats: [row.seatA, row.seatB], state: rules.thaw(row.state as rules.Camp), endedAt: row.endedAt,
});
const toPack = (raw: unknown): rules.Pack | null => (raw ? rules.thawPack(raw as rules.Pack) : null);

export interface GroundRepository {
  life(userId: string): Promise<GroundLifeRow | null>;
  camp(id: string): Promise<GroundCampRow | null>;
  /** A camp's first `upTo` days, oldest first; the last `most` of them when there are more. */
  days(campId: string, upTo: number, most: number): Promise<rules.DayRecord[]>;
  /** Start looking, from wherever they are but a camp. A run that is over starts a new one. */
  look(input: { tenantId: string; userId: string; now: Date }): Promise<void>;
  /** Stop looking, or put away how the last camp ended. A run that goes on keeps what it carries. */
  rest(userId: string): Promise<void>;
  /**
   * One look round for a player who is waiting: the one who has waited longest on their campus, who asked
   * within `seenSince`, is not blocked either way and is not who they were just with. With nobody there the
   * computer sits down once they have waited since `computerBefore`. `meet` lays out the camp.
   */
  match(input: GroundMatch): Promise<'camp' | 'waiting' | 'no'>;
  /**
   * Do something in the camp a player is in. `run` is given the newest state with the row held, and hands
   * back what changed, or null to change nothing. Null when they are in no camp.
   */
  act<T>(userId: string, now: Date, run: (camp: GroundCampRow, seat: rules.SeatNo) => { readonly change: GroundChange | null; readonly value: T }): Promise<T | null>;
  /** The run each of these players is on, for what it is told as. */
  runs(userIds: readonly string[]): Promise<Map<string, string>>;
  /** One bell line that a night has fallen without this player there, unless one is waiting to be read already. */
  tell(userId: string, line: { readonly handle: string | null; readonly day: number }): Promise<void>;
  /** They have come to see: the line has done its work. */
  saw(userId: string, now: Date): Promise<void>;
  /**
   * The timed pass: camps that ended before `before` go, with their days, and so do camps nobody is in.
   * How they ended goes with them. A best number and a run that is still going stay.
   */
  sweep(before: Date): Promise<number>;
}

export interface GroundMatch {
  readonly tenantId: string;
  readonly userId: string;
  readonly now: Date;
  readonly seenSince: Date;
  readonly computerBefore: Date;
  readonly meet: (packs: readonly [rules.Pack | null, rules.Pack | null], computer: boolean) => rules.Camp;
}

export function ground(db: Db): GroundRepository {
  async function life(userId: string): Promise<GroundLifeRow | null> {
    const row = (await db.groundLife.findUnique({ where: { userId }, select: LIFE })) as unknown as GroundLifeRow | null;
    return row && { ...row, pack: toPack(row.pack) };
  }

  async function camp(id: string): Promise<GroundCampRow | null> {
    const row = await db.groundCamp.findUnique({ where: { id } });
    return row ? toCamp(row) : null;
  }

  async function days(campId: string, upTo: number, most: number): Promise<rules.DayRecord[]> {
    const rows = await db.groundDay.findMany({ where: { campId, day: { lte: upTo } }, orderBy: { day: 'desc' }, take: most, select: { record: true } });
    return rows.reverse().map((r) => r.record as unknown as rules.DayRecord);
  }

  async function look(input: { tenantId: string; userId: string; now: Date }): Promise<void> {
    const { tenantId, userId, now } = input;
    await db.$transaction(async (tx) => {
      await meadow(tx, tenantId);
      await tx.groundLife.upsert({ where: { userId }, create: { userId, tenantId }, update: {}, select: { userId: true } });
      const waiting = { status: 'waiting', waitingSince: now, seenAt: now } as const;
      // The same press twice keeps the place in the line; a new run is a new id.
      await tx.groundLife.updateMany({ where: { userId, status: { in: ['idle', 'over'] }, pack: { equals: Prisma.DbNull } }, data: { ...waiting, runId: randomUUID() } });
      await tx.groundLife.updateMany({ where: { userId, status: { in: ['idle', 'over'] } }, data: waiting });
    });
  }

  async function rest(userId: string): Promise<void> {
    await db.groundLife.updateMany({ where: { userId, status: { in: ['waiting', 'over'] } }, data: { status: 'idle', waitingSince: null, seenAt: null } });
  }

  async function match(input: GroundMatch): Promise<'camp' | 'waiting' | 'no'> {
    const { tenantId, userId, now } = input;
    return db.$transaction(async (tx) => {
      await meadow(tx, tenantId);
      const me = await tx.groundLife.findUnique({ where: { userId }, select: { ...LIFE, user: { select: { isSynthetic: true } } } });
      if (me?.status !== 'waiting' || !me.waitingSince || !me.seenAt) return 'no';
      const found = await tx.$queryRaw<Array<{ user_id: string; pack: unknown }>>`
        SELECT l.user_id, l.pack FROM ground_lives l
        JOIN "User" u ON u.id = l.user_id AND u.status = 'active' AND u."isSynthetic" = ${me.user.isSynthetic}
        WHERE l.tenant_id = ${tenantId} AND l.status = 'waiting' AND l.user_id <> ${userId} AND l.seen_at >= ${input.seenSince}
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_user_id = l.user_id AND b.blocked_user_id = ${userId}) OR (b.blocker_user_id = ${userId} AND b.blocked_user_id = l.user_id))
          AND NOT EXISTS (SELECT 1 FROM ground_camps c WHERE c.id IN (l.camp_id, ${me.campId}) AND ((c.seat_a = l.user_id AND c.seat_b = ${userId}) OR (c.seat_b = l.user_id AND c.seat_a = ${userId})))
        ORDER BY l.waiting_since, l.user_id LIMIT 1`;
      const them = found[0] ?? null;
      if (!them && me.waitingSince > input.computerBefore) {
        await tx.groundLife.update({ where: { userId }, data: { seenAt: now } });
        return 'waiting';
      }
      const state = input.meet([toPack(me.pack), toPack(them?.pack)], them === null);
      const made = await tx.groundCamp.create({ data: { tenantId, seatA: userId, seatB: them?.user_id ?? null, state: json(state), startedAt: now }, select: { id: true } });
      await tx.groundLife.updateMany({
        where: { userId: { in: [userId, ...(them ? [them.user_id] : [])] } },
        data: { status: 'camp', campId: made.id, pack: Prisma.DbNull, ending: Prisma.DbNull, waitingSince: null, seenAt: null },
      });
      return 'camp';
    });
  }

  async function act<T>(userId: string, now: Date, run: (camp: GroundCampRow, seat: rules.SeatNo) => { readonly change: GroundChange | null; readonly value: T }): Promise<T | null> {
    const at = await db.groundLife.findUnique({ where: { userId }, select: { status: true, campId: true } });
    if (at?.status !== 'camp' || !at.campId) return null;
    const campId = at.campId;
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ground_camps WHERE id = ${campId} FOR UPDATE`;
      const row = await tx.groundCamp.findUnique({ where: { id: campId } });
      if (!row || row.endedAt) return null;
      const seat = row.seatA === userId ? 0 : row.seatB === userId ? 1 : null;
      if (seat === null) return null;
      const { change, value } = run(toCamp(row), seat);
      if (!change) return value;
      await tx.groundCamp.update({
        where: { id: campId },
        data: { state: json(change.state), ...(change.seats ? { seatA: change.seats[0], seatB: change.seats[1] } : {}), ...(change.over ? { endedAt: now } : {}) },
      });
      if (change.record) await tx.groundDay.create({ data: { campId, day: change.record.day, record: json(change.record) } });
      for (const { userId: who, pack, ending } of change.leaving ?? []) {
        // Gone already when the account was deleted meanwhile.
        const theirs = await tx.groundLife.findUnique({ where: { userId: who }, select: { best: true } });
        if (!theirs) continue;
        const whole: GroundEnding = { ...ending, campId, newBest: ending.lasted > theirs.best };
        await tx.groundLife.update({
          where: { userId: who },
          data: { status: 'over', best: Math.max(theirs.best, ending.lasted), pack: pack ? json(pack) : Prisma.DbNull, ending: json(whole) },
        });
      }
      return value;
    });
  }

  async function runs(userIds: readonly string[]): Promise<Map<string, string>> {
    const rows = await db.groundLife.findMany({ where: { userId: { in: [...userIds] } }, select: { userId: true, runId: true } });
    return new Map(rows.flatMap((r) => (r.runId ? [[r.userId, r.runId] as const] : [])));
  }

  async function tell(userId: string, line: { readonly handle: string | null; readonly day: number }): Promise<void> {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ground-dawn:${userId}`}))`;
      if ((await tx.notification.count({ where: { userId, type: DAWN, readAt: null } })) === 0) await notify(tx, userId, DAWN, { ...line });
    });
  }

  async function saw(userId: string, now: Date): Promise<void> {
    await db.notification.updateMany({ where: { userId, type: DAWN, readAt: null }, data: { readAt: now } });
  }

  async function sweep(before: Date): Promise<number> {
    await db.groundLife.updateMany({
      where: { status: { in: ['idle', 'over'] }, updatedAt: { lt: before }, NOT: { ending: { equals: Prisma.DbNull } } },
      data: { status: 'idle', ending: Prisma.DbNull, campId: null },
    });
    return (await db.groundCamp.deleteMany({ where: { OR: [{ endedAt: { lt: before } }, { seatA: null, seatB: null, startedAt: { lt: before } }] } })).count;
  }

  return { life, camp, days, look, rest, match, act, runs, tell, saw, sweep };
}
