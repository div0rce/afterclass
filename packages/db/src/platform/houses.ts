// @quad/db — Not on the List (docs/HOUSE.md): a visitor's run through a house, and each player's standing
// with it. The rules decide what a run is (@quad/core `house`); this file keeps it, one change at a time,
// under the run's own row lock, so a tap from each side and the clock can never both win.
import type { house as rules } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Db, Tx } from './shared.js';
import { isUniqueViolation, realPlayer } from './shared.js';

export interface HouseRunRow {
  readonly id: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly house: string;
  readonly guildId: string | null;
  readonly guardUserId: string | null;
  readonly run: rules.Run;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly score: number | null;
}
export interface HouseMarkRow {
  readonly tries: number;
  readonly best: number;
  readonly gotIn: boolean;
}
/** What a change leaves behind: the run as it now stands, and whether this change ended it. */
export interface HouseChange {
  readonly row: HouseRunRow;
  readonly ended: boolean;
  readonly mark: HouseMarkRow;
}

const SELECT = { id: true, tenantId: true, userId: true, house: true, guildId: true, guardUserId: true, run: true, startedAt: true, endedAt: true, score: true } as const;
const asRow = (r: Omit<HouseRunRow, 'run'> & { run: unknown }): HouseRunRow => ({ ...r, run: r.run as rules.Run });
const NO_MARK: HouseMarkRow = { tries: 0, best: 0, gotIn: false };
const json = (run: rules.Run): Prisma.InputJsonValue => run as unknown as Prisma.InputJsonValue;

export interface HousesRepository {
  begin(input: { tenantId: string; userId: string; house: string; guildId: string | null; run: rules.Run; now: Date }): Promise<HouseChange | null>;
  change(id: string, now: Date, scoreOf: (run: rules.Run) => number, next: (row: HouseRunRow) => { run: rules.Run; guard?: string } | null): Promise<HouseChange | 'refused' | null>;
  live(userId: string): Promise<HouseRunRow | null>;
  byId(id: string): Promise<HouseRunRow | null>;
  guarding(userId: string, since: Date): Promise<HouseRunRow | null>;
  atDoor(guildId: string): Promise<HouseRunRow[]>;
  stale(now: Date, limit: number): Promise<string[]>;
  marks(userId: string, tenantId: string): Promise<Map<string, HouseMarkRow>>;
  keptOut(tenantId: string, since: Date): Promise<Map<string, number>>;
  sweep(before: Date): Promise<number>;
}

export function houses(db: Db): HousesRepository {
  const markOf = async (conn: Db | Tx, userId: string, house: string): Promise<HouseMarkRow> =>
    (await conn.houseMark.findUnique({ where: { userId_house: { userId, house } }, select: { tries: true, best: true, gotIn: true } })) ?? NO_MARK;

  /** Begin a run. Null when the player is already at a house. The try is counted now, so leaving doesn't undo it. */
  async function begin(input: { tenantId: string; userId: string; house: string; guildId: string | null; run: rules.Run; now: Date }): Promise<HouseChange | null> {
    const { tenantId, userId, house, guildId, run, now } = input;
    try {
      return await db.$transaction(async (tx) => {
        const row = await tx.houseRun.create({ data: { tenantId, userId, house, guildId, run: json(run), byAt: run.by === null ? null : new Date(run.by), startedAt: now }, select: SELECT });
        await tx.$executeRaw`
          INSERT INTO house_marks (user_id, house, tenant_id, tries) VALUES (${userId}, ${house}, ${tenantId}, 1)
          ON CONFLICT (user_id, house) DO UPDATE SET tries = CASE WHEN house_marks.got_in THEN 1 ELSE house_marks.tries + 1 END, got_in = false`;
        return { row: asRow(row), ended: false, mark: await markOf(tx, userId, house) };
      });
    } catch (e) {
      if (isUniqueViolation(e)) return null;
      throw e;
    }
  }

  /**
   * Change a run under its lock. `next` is given the run as stored and returns what it becomes, or null to
   * refuse; `guard` names the member who now has the door. A run that is over comes back as it is.
   * `score` is the rules' own, read once, when the run ends.
   */
  async function change(id: string, now: Date, scoreOf: (run: rules.Run) => number, next: (row: HouseRunRow) => { run: rules.Run; guard?: string } | null): Promise<HouseChange | 'refused' | null> {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM house_runs WHERE id = ${id} FOR UPDATE`;
      const found = await tx.houseRun.findUnique({ where: { id }, select: SELECT });
      if (!found) return null;
      const row = asRow(found);
      const to = row.endedAt ? { run: row.run } : next(row);
      if (!to) return 'refused';
      if (row.endedAt || to.run === row.run) return { row, ended: false, mark: await markOf(tx, row.userId, row.house) };
      const over = to.run.result !== null;
      const score = over ? scoreOf(to.run) : null;
      const saved = await tx.houseRun.update({
        where: { id },
        data: { run: json(to.run), byAt: to.run.by === null ? null : new Date(to.run.by), ...(to.guard ? { guardUserId: to.guard } : {}), ...(over ? { endedAt: now, result: to.run.result, score } : {}) },
        select: SELECT,
      });
      if (over) await tx.houseMark.updateMany({ where: { userId: row.userId, house: row.house }, data: { gotIn: to.run.result === 'in' } });
      if (score !== null) await tx.houseMark.updateMany({ where: { userId: row.userId, house: row.house, best: { lt: score } }, data: { best: score } });
      return { row: asRow(saved), ended: over, mark: await markOf(tx, row.userId, row.house) };
    });
  }

  const one = async (where: Prisma.HouseRunWhereInput): Promise<HouseRunRow | null> => {
    const row = await db.houseRun.findFirst({ where, orderBy: { startedAt: 'desc' }, select: SELECT });
    return row ? asRow(row) : null;
  };
  /** The run a player is on now, as the visitor. */
  const live = (userId: string) => one({ userId, endedAt: null });
  const byId = (id: string) => one({ id });
  /** The run a member is on the door for: the one under way, or the one that just ended. */
  const guarding = (userId: string, since: Date) => one({ guardUserId: userId, OR: [{ endedAt: null }, { endedAt: { gt: since } }] });
  /** Runs at a crew's door, oldest first. */
  const atDoor = async (guildId: string): Promise<HouseRunRow[]> => (await db.houseRun.findMany({ where: { guildId, endedAt: null }, orderBy: { startedAt: 'asc' }, take: 20, select: SELECT })).map(asRow);
  /** Runs whose time ran out before `now` with nobody there to see it. */
  const stale = async (now: Date, limit: number): Promise<string[]> => (await db.houseRun.findMany({ where: { endedAt: null, byAt: { lt: now } }, orderBy: { byAt: 'asc' }, take: limit, select: { id: true } })).map((r) => r.id);

  async function marks(userId: string, tenantId: string): Promise<Map<string, HouseMarkRow>> {
    const rows = await db.houseMark.findMany({ where: { userId, tenantId }, select: { house: true, tries: true, best: true, gotIn: true } });
    return new Map(rows.map(({ house, ...m }) => [house, m]));
  }

  /** Visitors each house kept out since `since`. Load-test accounts are not visitors. */
  async function keptOut(tenantId: string, since: Date): Promise<Map<string, number>> {
    const rows = await db.$queryRaw<Array<{ house: string; n: number }>>`
      SELECT house, count(*)::int AS n FROM house_runs WHERE tenant_id = ${tenantId} AND ended_at >= ${since} AND result <> 'in' AND ${realPlayer('house_runs.user_id')} GROUP BY house`;
    return new Map(rows.map((r) => [r.house, r.n]));
  }

  const sweep = async (before: Date): Promise<number> => (await db.houseRun.deleteMany({ where: { endedAt: { lt: before } } })).count;

  return { begin, change, live, byId, guarding, atDoor, stale, marks, keptOut, sweep };
}
