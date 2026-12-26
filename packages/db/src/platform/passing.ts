// @quad/db — passing (docs/PASSING.md): who turned it on, the codes their phones broadcast, and which
// two players were near each other on a campus day. What a phone reported is checked here and not kept.
import { passing as rules } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Db, Tx } from './shared.js';

export interface PassingCodeRow {
  readonly code: string;
  readonly slot: Date;
}

export interface PassedRow {
  readonly userId: string;
  /** The campus day of their latest shown pass. */
  readonly day: string;
  /** Campus days they have passed on, among passes already shown. */
  readonly days: number;
}

/** Two players to be given a pass, and the campus day and bell it belongs to. */
interface Meeting {
  readonly a: string;
  readonly b: string;
  readonly day: string;
  readonly shownAt: Date;
}

export interface PassingRepository {
  state(userId: string): Promise<{ on: boolean; adult: boolean }>;
  turnOn(userId: string, now: Date): Promise<boolean>;
  turnOff(userId: string): Promise<void>;
  issue(userId: string, codes: readonly PassingCodeRow[]): Promise<PassingCodeRow[] | null>;
  heard(input: { tenantId: string; userId: string; heard: readonly rules.Heard[]; dayOf: (at: Date) => string }): Promise<number>;
  together(input: { tenantId: string; userIds: readonly string[]; source: rules.PassSource; day: string; at: Date }): Promise<number>;
  passed(input: { tenantId: string; userId: string; since: string; now: Date; limit: number }): Promise<PassedRow[]>;
  passedAmong(tenantId: string, readerId: string, ownerIds: readonly string[], now: Date): Promise<string[]>;
  sweep(input: { codesBefore: Date; passesBefore: string }): Promise<void>;
}

/**
 * A SQL condition true when `who` (a column holding a player id, or one id) may be passed right now: passing on,
 * said 18 or older, a real, active, named account. A column is written in code, never input; an id is bound.
 */
const open = (who: string | Prisma.Sql): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM "User" u JOIN passing_prefs f ON f.user_id = u.id
  WHERE u.id = ${typeof who === 'string' ? Prisma.raw(who) : who} AND u.status = 'active' AND NOT u."isSynthetic" AND u."publicHandle" IS NOT NULL
    AND u."adultAttestedAt" IS NOT NULL AND u."minorSaidAt" IS NULL)`;

export function passing(db: Db): PassingRepository {
  /** Whether passing is on, and whether the player has said they are 18 or older. */
  async function state(userId: string): Promise<{ on: boolean; adult: boolean }> {
    const user = await db.user.findUnique({ where: { id: userId }, select: { adultAttestedAt: true, minorSaidAt: true, passingPref: { select: { userId: true } } } });
    const adult = !!user && user.adultAttestedAt !== null && user.minorSaidAt === null;
    return { on: adult && !!user.passingPref, adult };
  }

  /** Turn passing on. False when the player has not said they are 18 or older. */
  async function turnOn(userId: string, now: Date): Promise<boolean> {
    if (!(await state(userId)).adult) return false;
    await db.passingPref.upsert({ where: { userId }, create: { userId, onAt: now }, update: {} });
    return true;
  }

  /** Turn it off: the codes go too, so nothing another phone heard can still name this player. */
  async function turnOff(userId: string): Promise<void> {
    await db.$transaction([
      db.passingPref.deleteMany({ where: { userId } }),
      db.passingCode.deleteMany({ where: { userId } }),
    ]);
  }

  /**
   * The player's codes for the slots in `codes`: the stored one where a slot has one, the new one
   * where it has none, so asking again never changes what a phone already broadcasts. Null when off.
   */
  async function issue(userId: string, codes: readonly PassingCodeRow[]): Promise<PassingCodeRow[] | null> {
    return db.$transaction(async (tx) => {
      // The preference row is held, so turning passing off waits for this and then deletes these too.
      const held = await tx.$queryRaw<unknown[]>`SELECT 1 FROM passing_prefs p WHERE p.user_id = ${userId} AND ${open('p.user_id')} FOR SHARE OF p`;
      if (held.length === 0) return null;
      await tx.passingCode.createMany({ data: codes.map((c) => ({ code: c.code, slot: c.slot, userId })), skipDuplicates: true });
      return tx.passingCode.findMany({ where: { userId, slot: { in: codes.map((c) => c.slot) } }, orderBy: { slot: 'asc' }, select: { code: true, slot: true } });
    });
  }

  /** Store the passes `meetings` make, applying every rule of who may pass whom and the daily cap. */
  async function store(tx: Tx, tenantId: string, source: rules.PassSource, meetings: readonly Meeting[]): Promise<number> {
    if (meetings.length === 0) return 0;
    const ids = [...new Set(meetings.flatMap((m) => [m.a, m.b]))].sort();
    // One writer at a time per player, taken in one order everywhere, so the cap holds and two
    // phones reporting each other never wait on one another in a circle.
    for (const id of ids) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pass:${id}`}))`;
    const [users, blocks, had] = await Promise.all([
      tx.$queryRaw<Array<{ id: string; tenantId: string; minor: boolean; ok: boolean }>>`
        SELECT x.id, m."tenantId" AS "tenantId", (x."minorSaidAt" IS NOT NULL OR x."adultAttestedAt" IS NULL) AS minor, ${open('x.id')} AS ok
        FROM "User" x JOIN "Membership" m ON m."userId" = x.id AND m."tenantId" = ${tenantId}
        WHERE x.id IN (${Prisma.join(ids)})`,
      tx.block.findMany({ where: { blockerUserId: { in: ids }, blockedUserId: { in: ids } }, select: { blockerUserId: true, blockedUserId: true } }),
      tx.pass.findMany({
        where: { day: { in: [...new Set(meetings.map((m) => m.day))] }, OR: [{ lowUserId: { in: ids } }, { highUserId: { in: ids } }] },
        select: { lowUserId: true, highUserId: true, day: true },
      }),
    ]);
    const players = new Map<string, rules.Passer>(users.map((u) => [u.id, { id: u.id, tenantId: u.tenantId, minor: u.minor, on: u.ok }]));
    const blocked = new Set(blocks.map((b) => rules.pair(b.blockerUserId, b.blockedUserId).join(' ')));
    const stored = new Set(had.map((p) => `${p.lowUserId} ${p.highUserId} ${p.day}`));
    const counts = new Map<string, number>();
    const add = (id: string, day: string): void => {
      counts.set(`${id} ${day}`, (counts.get(`${id} ${day}`) ?? 0) + 1);
    };
    const full = (id: string, day: string): boolean => (counts.get(`${id} ${day}`) ?? 0) >= rules.DAILY_CAP;
    for (const p of had) {
      add(p.lowUserId, p.day);
      add(p.highUserId, p.day);
    }
    const data: Prisma.PassCreateManyInput[] = [];
    for (const m of meetings) {
      const a = players.get(m.a);
      const b = players.get(m.b);
      if (!a || !b) continue; // not of this campus, or gone
      const [lowUserId, highUserId] = rules.pair(m.a, m.b);
      const key = `${lowUserId} ${highUserId} ${m.day}`;
      if (stored.has(key) || rules.passProblem(a, b, blocked.has(`${lowUserId} ${highUserId}`)) !== null) continue;
      if (full(m.a, m.day) || full(m.b, m.day)) continue;
      stored.add(key);
      add(m.a, m.day);
      add(m.b, m.day);
      data.push({ tenantId, lowUserId, highUserId, day: m.day, source, shownAt: m.shownAt });
    }
    return data.length === 0 ? 0 : (await tx.pass.createMany({ data, skipDuplicates: true })).count;
  }

  /**
   * What a phone heard, turned into passes. A code counts only when it was its owner's at the time
   * it was heard; the rest is dropped without a word. Returns how many passes were new, for tests
   * and logs only: the player is never told, or a phone could be used to ask who is near.
   */
  async function heard(input: { tenantId: string; userId: string; heard: readonly rules.Heard[]; dayOf: (at: Date) => string }): Promise<number> {
    const { tenantId, userId, dayOf } = input;
    if (input.heard.length === 0) return 0;
    const at = new Map(input.heard.map((h) => [h.code, h.at]));
    return db.$transaction(async (tx) => {
      const codes = await tx.passingCode.findMany({ where: { code: { in: [...at.keys()] } }, orderBy: [{ slot: 'asc' }, { code: 'asc' }] });
      const meetings = codes.flatMap((c) => {
        const when = at.get(c.code);
        return when && rules.codeGoodAt(c.slot, when) ? [{ a: userId, b: c.userId, day: dayOf(when), shownAt: rules.shownAt(when) }] : [];
      });
      return store(tx, tenantId, 'beacon', meetings);
    });
  }

  /** Everyone in `userIds` was together (a finished party room, say): a pass between each two of them. */
  async function together(input: { tenantId: string; userIds: readonly string[]; source: rules.PassSource; day: string; at: Date }): Promise<number> {
    const ids = [...new Set(input.userIds)];
    const shownAt = rules.shownAt(input.at);
    const meetings = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => ({ a, b, day: input.day, shownAt })));
    return db.$transaction((tx) => store(tx, input.tenantId, input.source, meetings));
  }

  /** The reader's passes already shown, as (other player, day). A pass is not there once either has hidden, blocked the other or said they are under 18. */
  const shown = (tenantId: string, readerId: string, now: Date): Prisma.Sql => Prisma.sql`
    SELECT o.other, o.day, o.shown_at FROM (
      SELECT high_user_id AS other, day, shown_at, tenant_id FROM passes WHERE low_user_id = ${readerId}
      UNION ALL
      SELECT low_user_id, day, shown_at, tenant_id FROM passes WHERE high_user_id = ${readerId}
    ) o
    WHERE o.tenant_id = ${tenantId} AND o.shown_at <= ${now} AND ${open('o.other')}
      AND ${open(Prisma.sql`${readerId}`)}
      AND NOT EXISTS (SELECT 1 FROM blocks b
        WHERE (b.blocker_user_id = ${readerId} AND b.blocked_user_id = o.other) OR (b.blocked_user_id = ${readerId} AND b.blocker_user_id = o.other))`;

  /** Who the player passed on or after the campus day `since`, latest day first, among passes already shown. */
  async function passed(input: { tenantId: string; userId: string; since: string; now: Date; limit: number }): Promise<PassedRow[]> {
    return db.$queryRaw<PassedRow[]>`
      SELECT s.other AS "userId", max(s.day) AS day, count(*)::int AS days
      FROM (${shown(input.tenantId, input.userId, input.now)}) s
      GROUP BY s.other HAVING max(s.day) >= ${input.since}
      ORDER BY max(s.day) DESC, s.other
      LIMIT ${input.limit}`;
  }

  /** Which of `ownerIds` the reader has a shown pass with, on any kept day. Read by the feed's moments (docs/PASSING.md §7). */
  async function passedAmong(tenantId: string, readerId: string, ownerIds: readonly string[], now: Date): Promise<string[]> {
    if (ownerIds.length === 0) return [];
    const rows = await db.$queryRaw<Array<{ other: string }>>`
      SELECT DISTINCT s.other FROM (${shown(tenantId, readerId, now)}) s WHERE s.other IN (${Prisma.join([...new Set(ownerIds)])})`;
    return rows.map((r) => r.other);
  }

  /** Delete codes whose slot began before `codesBefore` and passes from before the campus day `passesBefore`. */
  async function sweep(input: { codesBefore: Date; passesBefore: string }): Promise<void> {
    await db.passingCode.deleteMany({ where: { slot: { lt: input.codesBefore } } });
    await db.pass.deleteMany({ where: { day: { lt: input.passesBefore } } });
  }

  return { state, turnOn, turnOff, issue, heard, together, passed, passedAmong, sweep };
}
