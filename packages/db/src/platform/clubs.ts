// @quad/db — clubs (docs/CLUBS.md): the mark staff give a crew they have checked is real, what it has on,
// who said Going, and the hall race. A crew's own changes go through its row lock, like every other.
import { Prisma } from '../generated/prisma/client.js';
import type { Db } from './shared.js';
import { realPlayer } from './shared.js';
import { lockGuild, recordGuild, type GuildAllow } from './guilds.js';
import { notify } from './progress.js';
import { audit } from './staff.js';

export interface ClubEventRow {
  readonly id: string;
  readonly tenantId: string;
  readonly guildId: string;
  readonly title: string;
  readonly place: string;
  readonly startsAt: Date;
  readonly picture: string;
  readonly status: string;
  readonly club: { readonly slug: string; readonly name: string; readonly kind: string; readonly emblem: unknown; readonly status: string };
  readonly going: number;
}
export interface ClubRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly kind: string;
  readonly kindAsked: string | null;
  readonly kindAskedAt: Date | null;
  readonly doorOpen: boolean;
  readonly members: number;
}
export type ClubResult = 'ok' | 'not_found' | 'forbidden' | 'already' | 'not_club' | 'full';

const EVENT = {
  id: true, tenantId: true, guildId: true, title: true, place: true, startsAt: true, picture: true, status: true,
  guild: { select: { slug: true, name: true, kind: true, emblem: true, status: true } },
} as const;
const CLUB = { id: true, slug: true, name: true, description: true, kind: true, kindAsked: true, kindAskedAt: true, doorOpen: true, _count: { select: { roster: true } } } as const;
type Picked = Omit<ClubRow, 'members'> & { _count: { roster: number } };
const asClub = ({ _count, ...g }: Picked): ClubRow => ({ ...g, members: _count.roster });

/** What a crew must still be for its events to show. */
const SHOWN = { status: 'live', guild: { status: 'active', kind: { in: ['club', 'house'] } } };

export type ClubsRepository = ReturnType<typeof clubs>;

export function clubs(db: Db) {
  type Found = Omit<ClubEventRow, 'club' | 'going'> & { guild: ClubEventRow['club'] };
  /** The number beside an event: replies of players who still count here. */
  async function counted(rows: readonly Found[]): Promise<ClubEventRow[]> {
    const ids = rows.map((r) => r.id);
    const going = ids.length === 0 ? [] : await db.$queryRaw<Array<{ id: string; n: number }>>`
      SELECT r.event_id AS id, count(*)::int AS n FROM club_replies r JOIN club_events e ON e.id = r.event_id
      JOIN "Membership" m ON m."tenantId" = e.tenant_id AND m."userId" = r.user_id AND m.status = 'active'
      WHERE r.event_id = ANY(${ids}) AND ${realPlayer('r.user_id')} GROUP BY r.event_id`;
    const by = new Map(going.map((g) => [g.id, g.n]));
    return rows.map(({ guild, ...r }) => ({ ...r, club: guild, going: by.get(r.id) ?? 0 }));
  }

  const club = async (guildId: string): Promise<ClubRow | null> => {
    const g = await db.guild.findUnique({ where: { id: guildId }, select: CLUB });
    return g ? asClub(g) : null;
  };
  /** Crews waiting for staff, the longest wait first. */
  const asks = async (tenantId: string): Promise<ClubRow[]> =>
    (await db.guild.findMany({ where: { tenantId, status: 'active', kindAsked: { not: null } }, orderBy: { kindAskedAt: 'asc' }, take: 100, select: CLUB })).map(asClub);
  /** Houses whose door is on. */
  const doors = async (tenantId: string): Promise<ClubRow[]> =>
    (await db.guild.findMany({ where: { tenantId, status: 'active', kind: 'house', doorOpen: true }, orderBy: { name: 'asc' }, take: 50, select: CLUB })).map(asClub);

  /** An officer asks staff to check the crew is a real club or house. */
  async function ask(input: { tenantId: string; actorId: string; slug: string; kind: string; allow: GuildAllow; now: Date }): Promise<ClubResult> {
    return db.$transaction(async (tx) => {
      const g = await lockGuild(tx, input.tenantId, input.slug, input.actorId);
      if (!g || g.status !== 'active') return 'not_found';
      if (!input.allow(g.role, g.permissions)) return 'forbidden';
      const now = await tx.guild.findUniqueOrThrow({ where: { id: g.id }, select: { kind: true, kindAsked: true } });
      if (now.kind === input.kind || now.kindAsked === input.kind) return 'already';
      await tx.guild.update({ where: { id: g.id }, data: { kindAsked: input.kind, kindAskedAt: input.now } });
      await recordGuild(tx, g, 'club_asked', input.actorId, undefined, { kind: input.kind });
      return 'ok';
    });
  }

  /**
   * Staff decide: `kind` is the mark the crew now carries, `crew` for none. Its officers are told. Losing the
   * house mark shuts the door.
   */
  async function mark(input: { tenantId: string; actorId: string; slug: string; kind: string; reason: string; now: Date }): Promise<ClubResult> {
    return db.$transaction(async (tx) => {
      const g = await lockGuild(tx, input.tenantId, input.slug, null);
      if (!g || g.status === 'disbanded') return 'not_found';
      const was = await tx.guild.findUniqueOrThrow({ where: { id: g.id }, select: { kind: true, kindAsked: true } });
      if (was.kind === input.kind && was.kindAsked === null) return 'already';
      await tx.guild.update({ where: { id: g.id }, data: { kind: input.kind, kindAsked: null, kindAskedAt: null, ...(input.kind === 'house' ? {} : { doorOpen: false }) } });
      await recordGuild(tx, g, input.kind === 'crew' ? 'club_refused' : 'club_marked', input.actorId, undefined, { kind: input.kind });
      await audit(tx, { tenantId: input.tenantId, actorId: input.actorId, action: `club.${input.kind === 'crew' ? 'refuse' : 'mark'}`, targetType: 'guild', targetId: g.id, details: { label: g.name, kind: input.kind, reason: input.reason } });
      const officers = await tx.guildMember.findMany({ where: { guildId: g.id, role: { in: ['owner', 'officer'] } }, select: { userId: true } });
      for (const o of officers) await notify(tx, o.userId, 'club.decided', { guild: g.name, slug: g.slug, kind: input.kind });
      return 'ok';
    });
  }

  /** An officer switches the house's door on or off. */
  async function door(input: { tenantId: string; actorId: string; slug: string; on: boolean; allow: GuildAllow }): Promise<ClubResult> {
    return db.$transaction(async (tx) => {
      const g = await lockGuild(tx, input.tenantId, input.slug, input.actorId);
      if (!g || g.status !== 'active') return 'not_found';
      if (!input.allow(g.role, g.permissions)) return 'forbidden';
      const now = await tx.guild.findUniqueOrThrow({ where: { id: g.id }, select: { kind: true, doorOpen: true } });
      if (now.kind !== 'house') return 'not_club';
      if (now.doorOpen === input.on) return 'ok';
      await tx.guild.update({ where: { id: g.id }, data: { doorOpen: input.on } });
      await recordGuild(tx, g, input.on ? 'door_on' : 'door_off', input.actorId);
      return 'ok';
    });
  }

  /** Put an event up, when the club has one left in the week it falls in (`week`, two instants). */
  async function post(input: { tenantId: string; actorId: string; slug: string; title: string; place: string; startsAt: Date; picture: string; week: readonly [Date, Date]; limit: number; allow: GuildAllow; now: Date }): Promise<{ readonly result: Exclude<ClubResult, 'ok'> } | { readonly result: 'ok'; readonly id: string }> {
    return db.$transaction(async (tx) => {
      const g = await lockGuild(tx, input.tenantId, input.slug, input.actorId);
      if (!g || g.status !== 'active') return { result: 'not_found' as const };
      if (!input.allow(g.role, g.permissions)) return { result: 'forbidden' as const };
      if ((await tx.guild.findUniqueOrThrow({ where: { id: g.id }, select: { kind: true } })).kind === 'crew') return { result: 'not_club' as const };
      if ((await tx.clubEvent.count({ where: { guildId: g.id, status: { not: 'cancelled' }, startsAt: { gte: input.week[0], lt: input.week[1] } } })) >= input.limit) return { result: 'full' as const };
      const made = await tx.clubEvent.create({
        data: { tenantId: input.tenantId, guildId: g.id, createdByUserId: input.actorId, title: input.title, place: input.place, startsAt: input.startsAt, picture: input.picture, createdAt: input.now },
        select: { id: true },
      });
      await recordGuild(tx, g, 'event_posted', input.actorId, undefined, { event: made.id });
      return { result: 'ok' as const, id: made.id };
    });
  }

  /** The club takes its own event down. */
  async function cancel(input: { tenantId: string; actorId: string; id: string; allow: GuildAllow }): Promise<ClubResult> {
    return db.$transaction(async (tx) => {
      const e = await tx.clubEvent.findFirst({ where: { id: input.id, tenantId: input.tenantId, status: 'live' }, select: { guild: { select: { slug: true } } } });
      const g = e ? await lockGuild(tx, input.tenantId, e.guild.slug, input.actorId) : null;
      if (!g) return 'not_found';
      if (!input.allow(g.role, g.permissions)) return 'forbidden';
      await tx.clubEvent.updateMany({ where: { id: input.id, status: 'live' }, data: { status: 'cancelled' } });
      await recordGuild(tx, g, 'event_cancelled', input.actorId, undefined, { event: input.id });
      return 'ok';
    });
  }

  /** Staff take an event down, on the record. */
  async function remove(input: { tenantId: string; actorId: string; id: string; reason: string }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const e = await tx.clubEvent.findFirst({ where: { id: input.id, tenantId: input.tenantId }, select: { title: true } });
      const done = e ? await tx.clubEvent.updateMany({ where: { id: input.id, status: 'live' }, data: { status: 'removed' } }) : { count: 0 };
      if (!e || done.count === 0) return false;
      await audit(tx, { tenantId: input.tenantId, actorId: input.actorId, action: 'club_event.remove', targetType: 'club_event', targetId: input.id, details: { label: e.title, reason: input.reason } });
      return true;
    });
  }

  /** What is on between two times, soonest first. */
  const events = async (tenantId: string, from: Date, to: Date, limit = 200): Promise<ClubEventRow[]> =>
    counted(await db.clubEvent.findMany({ where: { tenantId, startsAt: { gte: from, lt: to }, ...SHOWN }, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: limit, select: EVENT }));
  const ofClub = async (guildId: string, from: Date): Promise<ClubEventRow[]> =>
    counted(await db.clubEvent.findMany({ where: { guildId, startsAt: { gte: from }, ...SHOWN }, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: 50, select: EVENT }));
  /** One event whatever became of it, for a report and the desk. */
  const event = async (id: string): Promise<ClubEventRow | null> => {
    const row = await db.clubEvent.findUnique({ where: { id }, select: EVENT });
    return row ? ((await counted([row]))[0] ?? null) : null;
  };
  const inWeek = (guildId: string, week: readonly [Date, Date]): Promise<number> => db.clubEvent.count({ where: { guildId, status: { not: 'cancelled' }, startsAt: { gte: week[0], lt: week[1] } } });

  /** Say Going, or take it back. */
  async function reply(eventId: string, userId: string, going: boolean, now: Date): Promise<void> {
    if (going) await db.clubReply.createMany({ data: [{ eventId, userId, at: now }], skipDuplicates: true });
    else await db.clubReply.deleteMany({ where: { eventId, userId } });
  }
  const goingTo = async (userId: string, eventIds: readonly string[]): Promise<Set<string>> =>
    new Set((await db.clubReply.findMany({ where: { userId, eventId: { in: [...eventIds] } }, select: { eventId: true } })).map((r) => r.eventId));
  /** Replies to events that began before `before` are deleted; the events stay. */
  const sweepReplies = async (before: Date): Promise<number> => (await db.clubReply.deleteMany({ where: { event: { startsAt: { lt: before } } } })).count;

  // ---- The hall race -------------------------------------------------------------------------------

  async function count(input: { userId: string; tenantId: string; firstDay: string; on: boolean; now: Date }): Promise<void> {
    const { userId, tenantId, firstDay, on, now } = input;
    if (on) await db.hallCount.createMany({ data: [{ userId, tenantId, firstDay, at: now }], skipDuplicates: true });
    else await db.hallCount.deleteMany({ where: { userId, firstDay } });
  }
  const counts = async (userId: string, firstDay: string): Promise<boolean> => (await db.hallCount.count({ where: { userId, firstDay } })) > 0;

  /** Everyone who chose to count, with their hall as it is now and the tickets they earned between two times. */
  // The looks of a house are one place in the race (`placeOf` in @quad/core).
  const racers = (i: { tenantId: string; firstDay: string; from: Date; to: Date; kinds: readonly string[] }): Prisma.Sql => Prisma.sql`
    SELECT h.user_id, CASE WHEN u.hall LIKE 'house-%' THEN 'house' ELSE u.hall END AS hall, coalesce((SELECT sum(l.delta) FROM ledger_entries l WHERE l.user_id = h.user_id AND l.kind = ANY(${[...i.kinds]}) AND l.delta > 0 AND l.created_at >= ${i.from} AND l.created_at < ${i.to}), 0)::int AS tickets
    FROM hall_counts h JOIN "User" u ON u.id = h.user_id AND u.hall IS NOT NULL AND u.hall <> 'none'
    JOIN "Membership" m ON m."tenantId" = h.tenant_id AND m."userId" = h.user_id AND m.status = 'active'
    WHERE h.tenant_id = ${i.tenantId} AND h.first_day = ${i.firstDay} AND ${realPlayer('h.user_id')}`;
  const hallTotals = (i: Parameters<typeof racers>[0]): Promise<Array<{ hall: string; total: number; players: number }>> =>
    db.$queryRaw`SELECT hall, sum(tickets)::int AS total, count(*)::int AS players FROM (${racers(i)}) r GROUP BY hall`;
  /** One racer's tickets, and how many in their own hall earned more. Null when they don't count. */
  async function racer(i: Parameters<typeof racers>[0], userId: string): Promise<{ tickets: number; ahead: number } | null> {
    const [row] = await db.$queryRaw<Array<{ tickets: number; ahead: number }>>`
      WITH r AS (${racers(i)}), me AS (SELECT * FROM r WHERE user_id = ${userId})
      SELECT me.tickets, (SELECT count(*)::int FROM r WHERE r.hall = me.hall AND r.tickets > me.tickets) AS ahead FROM me`;
    return row ?? null;
  }
  const sweepCounts = async (beforeDay: string): Promise<number> => (await db.hallCount.deleteMany({ where: { firstDay: { lt: beforeDay } } })).count;

  // ---- Top played ----------------------------------------------------------------------------------

  /** How many different players each game had at a campus since a campus day. */
  const playersByGame = (tenantId: string, since: Date): Promise<Array<{ id: string; players: number }>> =>
    db.$queryRaw`SELECT game_id AS id, count(DISTINCT user_id)::int AS players FROM campus_days WHERE tenant_id = ${tenantId} AND day >= ${since}::date AND ${realPlayer('campus_days.user_id')} GROUP BY game_id`;

  return { club, asks, doors, ask, mark, door, post, cancel, remove, events, ofClub, event, inWeek, reply, goingTo, sweepReplies, count, counts, hallTotals, racer, sweepCounts, playersByGame };
}
