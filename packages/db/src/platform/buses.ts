// @quad/db — the Rides tab's buses (docs/BUSES.md): what the roads taught, class schedules, the friends map and arrival
// links. Who may see whom on the map is decided here, in one query.
import type { transit } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import { adultSql, ageOf } from './accounts.js';
import type { Db } from './shared.js';

export interface BusScoreRow {
  readonly day: string;
  /** Minutes ahead the guess was made. */
  readonly ahead: number;
  readonly n: number;
  /** Within two minutes. */
  readonly close: number;
  readonly offSecs: number;
  readonly lateSecs: number;
}

export interface MapRow {
  readonly userId: string;
  readonly spot: string | null;
  readonly zone: string;
  readonly at: Date;
}

/** What an arrival link needs to keep counting while the phone that made it is in a pocket. */
export interface EtaTrip {
  readonly to: string;
  readonly say: string;
  readonly signs: readonly transit.Sign[];
  /** The last bus, where it is left and the walk after. Null on foot. */
  readonly last: { readonly bus: string; readonly line: string; readonly off: string; readonly foot: number } | null;
}

export interface EtaRow {
  readonly code: string;
  readonly userId: string;
  readonly tenantId: string;
  readonly trip: EtaTrip;
  readonly arriveAt: Date;
  readonly ended: boolean;
}

export interface BusesRepository {
  paces(tenantId: string): Promise<Map<string, transit.Stat>>;
  savePaces(tenantId: string, paces: ReadonlyMap<string, transit.Stat>): Promise<void>;
  addScores(tenantId: string, rows: readonly BusScoreRow[]): Promise<void>;
  scores(tenantId: string, since: string): Promise<BusScoreRow[]>;
  classes(userId: string, today: string): Promise<{ classes: readonly transit.Meeting[]; until: string } | null>;
  saveClasses(userId: string, classes: readonly transit.Meeting[], until: string): Promise<void>;
  forgetClasses(userId: string): Promise<void>;
  adult(userId: string): Promise<boolean>;
  onMap(userId: string, now: Date): Promise<{ until: Date; only: readonly string[] } | null>;
  joinMap(input: { userId: string; tenantId: string; until: Date; only: readonly string[] }): Promise<readonly string[] | null>;
  moveOnMap(userId: string, where: { spot: string | null; zone: string }, now: Date): Promise<boolean>;
  leaveMap(userId: string): Promise<void>;
  friendsOnMap(input: { tenantId: string; userId: string; now: Date; seenSince: Date }): Promise<MapRow[]>;
  saveEta(row: Omit<EtaRow, 'ended'>): Promise<void>;
  eta(code: string): Promise<EtaRow | null>;
  moveEta(code: string, userId: string, arriveAt: Date): Promise<boolean>;
  endEta(userId: string, now: Date): Promise<void>;
  sweep(input: { today: string; now: Date; etaBefore: Date }): Promise<void>;
}

/** A SQL condition true when `user` and `friend` are friends on a campus. A block ends the friendship, so it needs no second look. */
const friends = (tenantId: string, user: string, friend: Prisma.Sql): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM friendships f WHERE f.tenant_id = ${tenantId} AND f.status = 'accepted'
    AND ((f.requester_user_id = ${user} AND f.addressee_user_id = ${friend}) OR (f.addressee_user_id = ${user} AND f.requester_user_id = ${friend})))`;

export function buses(db: Db): BusesRepository {
  return {
    async paces(tenantId) {
      const rows = await db.busPace.findMany({ where: { tenantId } });
      return new Map(rows.map((r) => [r.key, { n: r.n, mean: r.mean, dev: r.dev }]));
    },

    async savePaces(tenantId, paces) {
      const all = [...paces];
      // A parameter list has a limit, and a statement this long would hold the table for too long anyway.
      for (let i = 0; i < all.length; i += 1000) {
        const some = all.slice(i, i + 1000);
        await db.$executeRaw`
          INSERT INTO bus_paces (tenant_id, key, n, mean, dev)
          SELECT ${tenantId}, * FROM unnest(${some.map(([k]) => k)}::text[], ${some.map(([, s]) => s.n)}::int[], ${some.map(([, s]) => s.mean)}::float8[], ${some.map(([, s]) => s.dev)}::float8[])
          ON CONFLICT (tenant_id, key) DO UPDATE SET n = EXCLUDED.n, mean = EXCLUDED.mean, dev = EXCLUDED.dev`;
      }
    },

    async addScores(tenantId, rows) {
      for (const { day, ahead, n, close, offSecs, lateSecs } of rows) {
        await db.busScore.upsert({
          where: { tenantId_day_ahead: { tenantId, day, ahead } },
          create: { tenantId, day, ahead, n, close, offSecs, lateSecs },
          update: { n: { increment: n }, close: { increment: close }, offSecs: { increment: offSecs }, lateSecs: { increment: lateSecs } },
        });
      }
    },

    async scores(tenantId, since) {
      const rows = await db.busScore.findMany({ where: { tenantId, day: { gte: since } }, orderBy: [{ day: 'desc' }, { ahead: 'asc' }] });
      return rows.map(({ day, ahead, n, close, offSecs, lateSecs }) => ({ day, ahead, n, close, offSecs, lateSecs }));
    },

    async classes(userId, today) {
      const row = await db.classSchedule.findUnique({ where: { userId } });
      return row && row.until >= today ? { classes: row.classes as unknown as transit.Meeting[], until: row.until } : null;
    },

    async saveClasses(userId, classes, until) {
      const data = { classes: classes as unknown as Prisma.InputJsonValue, until };
      await db.classSchedule.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    },

    async forgetClasses(userId) {
      await db.classSchedule.deleteMany({ where: { userId } });
    },

    async adult(userId) {
      const user = await db.user.findUnique({ where: { id: userId }, select: { adultAttestedAt: true, ageLineAt: true, minorSaidAt: true } });
      return !!user && ageOf(user) === 'adult';
    },

    async onMap(userId, now) {
      const row = await db.mapSpot.findUnique({ where: { userId }, select: { until: true, only: true } });
      return row && row.until > now ? row : null;
    },

    /** On the map until then, for these friends or for all. Names that are not friends are dropped; null when that leaves nobody. */
    async joinMap({ userId, tenantId, until, only }) {
      let kept: string[] = [];
      if (only.length > 0) {
        const rows = await db.$queryRaw<{ id: string }[]>`SELECT u.id FROM "User" u WHERE u.id = ANY(${[...only]}::text[]) AND ${friends(tenantId, userId, Prisma.sql`u.id`)}`;
        kept = rows.map((r) => r.id);
        if (kept.length === 0) return null;
      }
      const data = { tenantId, until, only: kept };
      await db.mapSpot.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      return kept;
    },

    /** False when they are not on the map: a phone that still sends after the time is up is not put back on it. */
    async moveOnMap(userId, { spot, zone }, now) {
      return (await db.mapSpot.updateMany({ where: { userId, until: { gt: now } }, data: { spot, zone, at: now } })).count > 0;
    },

    async leaveMap(userId) {
      await db.mapSpot.deleteMany({ where: { userId } });
    },

    async friendsOnMap({ tenantId, userId, now, seenSince }) {
      return db.$queryRaw<MapRow[]>`
        SELECT m.user_id AS "userId", m.spot, m.zone, m.at FROM map_spots m JOIN "User" u ON u.id = m.user_id
        WHERE m.tenant_id = ${tenantId} AND m.user_id <> ${userId} AND m.until > ${now} AND m.at > ${seenSince} AND m.zone IS NOT NULL
          AND (cardinality(m.only) = 0 OR ${userId} = ANY(m.only))
          AND u.status = 'active' AND ${adultSql('u')} AND ${friends(tenantId, userId, Prisma.sql`m.user_id`)}
        ORDER BY m.at DESC LIMIT 200`;
    },

    /** One link a player: a new one takes the old one's place, and the old address stops answering. */
    async saveEta({ code, userId, tenantId, trip, arriveAt }) {
      const data = { code, tenantId, trip: trip as unknown as Prisma.InputJsonValue, arriveAt, ended: false };
      await db.etaLink.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    },

    async eta(code) {
      const row = await db.etaLink.findUnique({ where: { code } });
      return row && { ...row, trip: row.trip as unknown as EtaTrip };
    },

    async moveEta(code, userId, arriveAt) {
      return (await db.etaLink.updateMany({ where: { code, userId, ended: false }, data: { arriveAt } })).count > 0;
    },

    async endEta(userId, now) {
      await db.etaLink.updateMany({ where: { userId }, data: { ended: true, arriveAt: now } });
    },

    async sweep({ today, now, etaBefore }) {
      await db.classSchedule.deleteMany({ where: { until: { lt: today } } });
      await db.mapSpot.deleteMany({ where: { until: { lte: now } } });
      await db.etaLink.deleteMany({ where: { arriveAt: { lt: etaBefore } } });
    },
  };
}
