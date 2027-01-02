// @quad/db — ride share (docs/RIDES.md). Every change takes the lock of the one player whose seat it
// changes, then the ride's own row, always in that order: two taps crossing can't fill a seat twice or put
// one player in two rides at once.
import { rides as rules } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db, Tx } from './shared.js';
import { areFriends, blockedEither } from './social.js';
import { notify } from './progress.js';

export interface RideSeatRow {
  readonly userId: string;
  readonly status: string;
  readonly at: Date;
  readonly lateMin: number | null;
  readonly hereAt: Date | null;
}
export interface RideRow {
  readonly id: string;
  readonly tenantId: string;
  readonly hostUserId: string;
  readonly kind: string;
  readonly place: string;
  readonly spot: string;
  readonly leavesAt: Date;
  readonly seats: number;
  readonly openTo: string;
  readonly number: number;
  readonly car: unknown;
  readonly status: string;
  readonly riders: readonly RideSeatRow[];
}
export type RideResult = 'ok' | 'not_found' | 'full' | 'busy' | 'already' | 'refused' | 'over' | 'too_many' | 'early';

const SEAT = { select: { userId: true, status: true, at: true, lateMin: true, hereAt: true }, orderBy: [{ at: 'asc' }, { userId: 'asc' }] } satisfies Prisma.Ride$ridersArgs;
const RIDE = { id: true, tenantId: true, hostUserId: true, kind: true, place: true, spot: true, leavesAt: true, seats: true, openTo: true, number: true, car: true, status: true } as const;

/** Asks a player can have waiting at once. */
const ASKS = 5;

const lockRider = (tx: Tx, userId: string): Promise<number> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rides:${userId}`}))`;

async function lockRide(tx: Tx, tenantId: string, id: string): Promise<RideRow | null> {
  await tx.$queryRaw`SELECT id FROM rides WHERE id = ${id} FOR UPDATE`;
  // People no longer active at the campus have no seat: staff removing somebody frees it.
  return tx.ride.findFirst({ where: { id, tenantId, status: 'live' }, select: { ...RIDE, riders: { ...SEAT, where: active(tenantId) } } });
}
const active = (tenantId: string): Prisma.RideSeatWhereInput => ({ user: { memberships: { some: { tenantId, status: 'active' } } } });

const seated = (ride: RideRow): RideSeatRow[] => ride.riders.filter((r) => r.status === 'in');

/** In another ride too near this one to make both. */
async function busy(tx: Tx, userId: string, leavesAt: Date, but: string | null): Promise<boolean> {
  const [from, to] = rules.clash(leavesAt);
  return (await tx.rideSeat.count({ where: { userId, status: 'in', ride: { status: 'live', leavesAt: { gt: from, lt: to }, ...(but ? { id: { not: but } } : {}) } } })) > 0;
}

/** Players a report made from a ride keeps out of rides: until staff decide it, and after if they uphold it. */
const outIds = async (conn: Conn, userIds: readonly string[]): Promise<Set<string>> =>
  new Set(
    (userIds.length === 0 ? [] : await conn.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT r.reported_user_id AS id FROM ride_reports r JOIN content_reports c ON c.id = r.report_id
      WHERE r.reported_user_id = ANY(${[...userIds]}) AND c.status IN ('open', 'resolved')`).map((r) => r.id),
  );

/** In one crew together. */
async function crewmates(conn: Conn, a: string, b: string): Promise<boolean> {
  const rows = await conn.guildMember.findMany({ where: { userId: { in: [a, b] } }, select: { guildId: true } });
  return rows.length === 2 && rows[0]?.guildId === rows[1]?.guildId;
}

interface Who { readonly userId: string; readonly handle: string | null }

/** Take a player out of a ride already locked. An Uber goes to whoever has been in it longest; a driver's ride is called off. */
async function depart(tx: Tx, ride: RideRow, who: Who): Promise<void> {
  const data = { place: ride.place, ...(who.handle ? { from: who.userId, handle: who.handle } : {}) };
  await tx.rideSeat.updateMany({ where: { rideId: ride.id, userId: who.userId }, data: { status: 'left', hereAt: null, lateMin: null } });
  const others = seated(ride).filter((r) => r.userId !== who.userId);
  if (ride.hostUserId !== who.userId) {
    // An ask taken back is nobody's news.
    if (ride.riders.some((r) => r.userId === who.userId && r.status === 'in')) await notify(tx, ride.hostUserId, 'ride.left', data);
    return;
  }
  const next = others[0];
  if (ride.kind === 'uber' && next) {
    await tx.ride.update({ where: { id: ride.id }, data: { hostUserId: next.userId } });
    for (const r of others) await notify(tx, r.userId, 'ride.left', data);
    return;
  }
  await tx.ride.update({ where: { id: ride.id }, data: { status: 'cancelled' } });
  for (const r of ride.riders) if (r.userId !== who.userId && (r.status === 'in' || r.status === 'asked')) await notify(tx, r.userId, 'ride.cancelled', data);
}

/** An account being deleted leaves every ride still to go, so nobody waits at the curb for it. */
export async function departRides(tx: Tx, userId: string, now: Date): Promise<void> {
  await lockRider(tx, userId);
  const due = await tx.ride.findMany({
    where: { status: 'live', leavesAt: { gt: now }, OR: [{ hostUserId: userId }, { riders: { some: { userId, status: { in: ['in', 'asked'] } } } }] },
    orderBy: { id: 'asc' }, select: { id: true, tenantId: true },
  });
  for (const { id, tenantId } of due) {
    const ride = await lockRide(tx, tenantId, id);
    if (ride) await depart(tx, ride, { userId, handle: null });
  }
  await tx.ride.deleteMany({ where: { hostUserId: userId } });
}

export type RidesRepository = ReturnType<typeof rides>;

export function rides(db: Db) {
  /** Every ride still up at a campus, soonest first, and what decides which of them one reader is shown. */
  async function around(tenantId: string, userId: string, now: Date): Promise<{ readonly rides: RideRow[]; readonly blocked: Set<string>; readonly out: Set<string>; readonly crew: Set<string> }> {
    const member = await db.guildMember.findFirst({ where: { tenantId, userId }, select: { guildId: true } });
    const [rows, blocks, mates] = await Promise.all([
      db.ride.findMany({
        where: { tenantId, status: 'live', leavesAt: { gt: new Date(now.getTime() - rules.ON_FOR_MS) }, host: { memberships: { some: { tenantId, status: 'active' } } } },
        orderBy: [{ leavesAt: 'asc' }, { id: 'asc' }], take: 500, select: { ...RIDE, riders: { ...SEAT, where: active(tenantId) } },
      }),
      db.block.findMany({ where: { OR: [{ blockerUserId: userId }, { blockedUserId: userId }] }, select: { blockerUserId: true, blockedUserId: true } }),
      member ? db.guildMember.findMany({ where: { guildId: member.guildId }, select: { userId: true } }) : [],
    ]);
    return {
      rides: rows,
      blocked: new Set(blocks.map((b) => (b.blockerUserId === userId ? b.blockedUserId : b.blockerUserId))),
      out: await outIds(db, [...new Set([userId, ...rows.map((r) => r.hostUserId)])]),
      crew: new Set(mates.map((m) => m.userId)),
    };
  }

  /** Rides each of these players turned up for. */
  async function turnedUp(userIds: readonly string[], now: Date): Promise<Map<string, number>> {
    const rows = await db.rideSeat.groupBy({ by: ['userId'], where: { userId: { in: [...userIds] }, status: 'in', hereAt: { not: null }, ride: { leavesAt: { lt: now } } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.userId, r._count._all]));
  }

  /** Rides a player stayed in and never came to, while somebody else stood there. */
  const missed = (userId: string, now: Date): Promise<number> =>
    db.rideSeat.count({
      where: {
        userId, status: 'in', hereAt: null,
        ride: { status: 'live', leavesAt: { gte: new Date(now.getTime() - rules.MISSED.days * 86_400_000), lt: new Date(now.getTime() - rules.ON_FOR_MS) }, riders: { some: { userId: { not: userId }, status: 'in', hereAt: { not: null } } } },
      },
    });
  const isOut = async (userId: string): Promise<boolean> => (await outIds(db, [userId])).has(userId);

  async function post(input: { tenantId: string; userId: string; kind: 'uber' | 'drive'; place: string; spot: string; leavesAt: Date; seats: number; openTo: string; car: { readonly color: string; readonly model: string; readonly plate: string } | null; day: readonly [Date, Date]; roll: () => number; now: Date }): Promise<'ok' | 'busy' | 'too_many'> {
    const { tenantId, userId, kind, place, spot, leavesAt, seats, openTo, now } = input;
    return db.$transaction(async (tx) => {
      await lockRider(tx, userId);
      if (await busy(tx, userId, leavesAt, null)) return 'busy';
      if ((await tx.ride.count({ where: { hostUserId: userId, kind, status: 'live', leavesAt: { gte: input.day[0], lt: input.day[1] } } })) >= rules.A_DAY[kind]) return 'too_many';
      // One at a time for a spot, so two groups standing there never have one number.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rides:${tenantId}:${spot}`}))`;
      const [from, to] = rules.clash(leavesAt);
      const near = await tx.ride.findMany({ where: { tenantId, spot, status: 'live', leavesAt: { gt: from, lt: to } }, select: { number: true } });
      await tx.ride.create({
        data: {
          tenantId, hostUserId: userId, kind, place, spot, leavesAt, seats, openTo, number: rules.pickNumber(new Set(near.map((r) => r.number)), input.roll),
          ...(input.car ? { car: { ...input.car } } : {}), createdAt: now, riders: { create: { userId, status: 'in', at: now } },
        },
      });
      return 'ok';
    });
  }

  /** Take a seat in an Uber, or ask a driver for one. `words` is the warning a rider said yes to. */
  async function join(input: { tenantId: string; userId: string; handle: string; rideId: string; words: number | null; drivers: boolean; now: Date }): Promise<RideResult> {
    const { tenantId, userId, now } = input;
    return db.$transaction(async (tx) => {
      await lockRider(tx, userId);
      const ride = await lockRide(tx, tenantId, input.rideId);
      if (!ride || (ride.kind === 'drive' && !input.drivers)) return 'not_found';
      const mine = ride.riders.find((r) => r.userId === userId)?.status;
      if (mine === 'in' || mine === 'asked') return 'already';
      // Whoever the reader can't see it for, it isn't there: a block says nothing about itself.
      for (const r of seated(ride)) if (await blockedEither(tx, userId, r.userId)) return 'not_found';
      if (!ride.riders.some((r) => r.userId === ride.hostUserId) || (await outIds(tx, [ride.hostUserId])).size > 0) return 'not_found';
      if (ride.openTo === 'friends' && !(await areFriends(tx, tenantId, userId, ride.hostUserId)) && !(await crewmates(tx, userId, ride.hostUserId))) return 'not_found';
      if (mine === 'refused') return 'refused';
      if (ride.leavesAt <= now) return 'over';
      if (seated(ride).length >= ride.seats) return 'full';
      if (await busy(tx, userId, ride.leavesAt, ride.id)) return 'busy';
      const status = ride.kind === 'uber' ? 'in' : 'asked';
      if (status === 'asked' && (await tx.rideSeat.count({ where: { userId, status: 'asked', ride: { status: 'live', leavesAt: { gt: now } } } })) >= ASKS) return 'too_many';
      const seat = { status, at: now, words: input.words, hereAt: null, lateMin: null };
      await tx.rideSeat.upsert({ where: { rideId_userId: { rideId: ride.id, userId } }, create: { rideId: ride.id, userId, ...seat }, update: seat });
      const data = { place: ride.place, from: userId, handle: input.handle };
      if (status === 'asked') await notify(tx, ride.hostUserId, 'ride.asked', data);
      else for (const r of seated(ride)) await notify(tx, r.userId, 'ride.joined', data);
      return 'ok';
    });
  }

  /** The driver's yes or no. */
  async function answer(input: { tenantId: string; userId: string; handle: string; rideId: string; riderId: string; yes: boolean; now: Date }): Promise<RideResult> {
    return db.$transaction(async (tx) => {
      await lockRider(tx, input.riderId);
      const ride = await lockRide(tx, input.tenantId, input.rideId);
      if (!ride || ride.hostUserId !== input.userId || !ride.riders.some((r) => r.userId === input.riderId && r.status === 'asked')) return 'not_found';
      if (ride.leavesAt <= input.now) return 'over';
      if (input.yes) {
        if (seated(ride).length >= ride.seats) return 'full';
        // They took another seat while this one waited.
        if (await busy(tx, input.riderId, ride.leavesAt, ride.id)) return 'busy';
        if (await blockedEither(tx, input.userId, input.riderId)) return 'not_found';
      }
      await tx.rideSeat.update({ where: { rideId_userId: { rideId: ride.id, userId: input.riderId } }, data: { status: input.yes ? 'in' : 'refused' } });
      await notify(tx, input.riderId, input.yes ? 'ride.yes' : 'ride.no', { place: ride.place, from: input.userId, handle: input.handle });
      return 'ok';
    });
  }

  async function leave(input: { tenantId: string; userId: string; handle: string; rideId: string; now: Date }): Promise<RideResult> {
    return db.$transaction(async (tx) => {
      await lockRider(tx, input.userId);
      const ride = await lockRide(tx, input.tenantId, input.rideId);
      if (!ride || !ride.riders.some((r) => r.userId === input.userId && (r.status === 'in' || r.status === 'asked'))) return 'not_found';
      if (ride.leavesAt <= input.now) return 'over';
      await depart(tx, ride, { userId: input.userId, handle: input.handle });
      return 'ok';
    });
  }

  /** "I'm here", or how late they'll be. The only things anybody in a ride can say to the others. */
  async function tap(input: { tenantId: string; userId: string; handle: string; rideId: string; late: number | null; now: Date }): Promise<RideResult> {
    return db.$transaction(async (tx) => {
      const ride = await lockRide(tx, input.tenantId, input.rideId);
      const mine = ride && seated(ride).find((r) => r.userId === input.userId);
      if (!ride || !mine) return 'not_found';
      if (!rules.hereOpen(ride.leavesAt, input.now)) return ride.leavesAt > input.now ? 'early' : 'over';
      const where = { rideId_userId: { rideId: ride.id, userId: input.userId } };
      if (input.late === null) await tx.rideSeat.update({ where, data: { hereAt: mine.hereAt ?? input.now, lateMin: null } });
      else if (mine.lateMin !== input.late) {
        await tx.rideSeat.update({ where, data: { lateMin: input.late, hereAt: null } });
        for (const r of seated(ride)) if (r.userId !== input.userId) await notify(tx, r.userId, 'ride.late', { place: ride.place, minutes: input.late, from: input.userId, handle: input.handle });
      }
      return 'ok';
    });
  }

  /** Report somebody from a ride both were in, asked for, or were asked about. Their rides stop until staff decide. */
  async function report(input: { tenantId: string; userId: string; rideId: string; reportedId: string; reason: string; note: string | null; now: Date }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      await lockRider(tx, input.userId);
      const ride = await tx.ride.findFirst({ where: { id: input.rideId, tenantId: input.tenantId }, select: { hostUserId: true, riders: { where: { userId: { in: [input.userId, input.reportedId] } }, select: { userId: true } } } });
      if (!ride || ride.riders.length !== 2) return false;
      const about = { reporterUserId: input.userId, targetType: 'player', targetId: input.reportedId };
      const last = await tx.contentReport.findFirst({ where: about, orderBy: { round: 'desc' }, select: { id: true, round: true, status: true } });
      const id = last?.status === 'open' ? last.id : (await tx.contentReport.create({ data: { ...about, tenantId: input.tenantId, reason: input.reason, note: input.note, round: (last?.round ?? -1) + 1, createdAt: input.now }, select: { id: true } })).id;
      await tx.rideReport.createMany({ data: [{ reportId: id, rideId: input.rideId, reporterUserId: input.userId, reportedUserId: input.reportedId, at: input.now }], skipDuplicates: true });
      return true;
    });
  }

  const confirm = async (userId: string, words: number, now: Date): Promise<void> => void (await db.rideDriver.create({ data: { userId, words, at: now } }));
  /** When a driver last said yes to this wording of the list. */
  const confirmedAt = async (userId: string, words: number): Promise<Date | null> => (await db.rideDriver.findFirst({ where: { userId, words }, orderBy: { at: 'desc' }, select: { at: true } }))?.at ?? null;

  /** The timed pass: the car and plate go first, then the ride and everybody's seat in it. */
  async function sweep(now: Date): Promise<void> {
    const ago = (days: number): Date => new Date(now.getTime() - days * 86_400_000);
    await db.ride.deleteMany({ where: { leavesAt: { lt: ago(rules.KEEP_RIDE_DAYS) } } });
    await db.ride.updateMany({ where: { leavesAt: { lt: ago(rules.KEEP_CAR_DAYS) }, car: { not: Prisma.DbNull } }, data: { car: Prisma.DbNull } });
  }

  return { around, turnedUp, missed, isOut, post, join, answer, leave, tap, report, confirm, confirmedAt, sweep };
}
