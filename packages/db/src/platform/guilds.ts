// @quad/db — guilds. A guild belongs to Afterclass, not to one game: a player is in at most one
// (a unique index on guild_members says so), and every game reads the same roster.
//
// Every change runs in a transaction that first locks the guild row, then reads the actor's role
// inside that lock and asks `allow` whether they may do it. So a permission can never be checked
// against a role that changed a moment earlier, and two officers approving the last free seat
// cannot both win. Every membership and moderation change appends a row to guild_events, which the
// database keeps append-only.
import { randomBytes } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db, Tx } from './shared.js';
import { ROSTERS, isUniqueViolation, realPlayer } from './shared.js';
import { applyLedger } from './economy.js';
import { dayTally } from './scores.js';
import { notify } from './progress.js';
import { audit } from './staff.js';
import { areFriends, blockedEither } from './social.js';

/** Decides, from the actor's role and the guild's stored officer permissions, whether to proceed. */
export type GuildAllow = (role: string | null, permissions: unknown) => boolean;

export type GuildResult =
  | 'ok' | 'not_found' | 'forbidden' | 'in_guild' | 'full' | 'closed' | 'already' | 'too_many'
  | 'owner_must_transfer' | 'not_member' | 'name_taken' | 'tag_taken' | 'not_friends';

export interface GuildRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly tag: string | null;
  readonly description: string | null;
  readonly visibility: string;
  readonly emblem: unknown;
  readonly permissions: unknown;
  readonly status: string;
  readonly createdAt: Date;
  readonly members: number;
}

/** One guild's closed week, as stored. */
export interface WeekRow { tenantId: string; guildId: string; weekStart: Date; score: number; activeMembers: number; rank: number; challengeMet: boolean }

export interface GuildPatch {
  readonly name?: string;
  readonly tag?: string;
  readonly description?: string | null;
  readonly visibility?: string;
  readonly emblem?: unknown;
  readonly permissions?: unknown;
}

/** Most invitations a guild, and most join requests a player, may have waiting at once. */
export const GUILD_PENDING_INVITES = 20;
export const PLAYER_PENDING_REQUESTS = 5;

const GUILD_SELECT = {
  id: true, slug: true, name: true, tag: true, description: true, visibility: true, emblem: true, permissions: true,
  status: true, createdAt: true, _count: { select: { roster: true } },
} as const;

type SelectedGuild = Omit<GuildRow, 'members'> & { _count: { roster: number } };

function toRow(g: SelectedGuild): GuildRow {
  const { _count, ...rest } = g;
  return { ...rest, members: _count.roster };
}

interface Opened {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly visibility: string;
  readonly permissions: unknown;
  readonly members: number;
  /** The actor's role in THIS guild, read inside the lock. */
  readonly role: string | null;
}

/** Lock a guild row for the rest of the transaction and read it with the actor's role. */
async function open(tx: Tx, tenantId: string, slug: string, actorId: string | null): Promise<Opened | null> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM guilds WHERE tenant_id = ${tenantId} AND slug = ${slug} FOR UPDATE`;
  const id = locked[0]?.id;
  if (!id) return null;
  const g = await tx.guild.findUniqueOrThrow({
    where: { id },
    select: { name: true, slug: true, status: true, visibility: true, permissions: true, _count: { select: { roster: true } } },
  });
  const member = actorId ? await tx.guildMember.findFirst({ where: { guildId: id, userId: actorId }, select: { role: true } }) : null;
  return { id, tenantId, name: g.name, slug: g.slug, status: g.status, visibility: g.visibility, permissions: g.permissions, members: g._count.roster, role: member?.role ?? null };
}

async function record(tx: Tx, g: Pick<Opened, 'id' | 'tenantId'>, type: string, actorUserId: string | null, targetUserId?: string, data?: Record<string, unknown>): Promise<void> {
  await tx.guildEvent.create({ data: { tenantId: g.tenantId, guildId: g.id, actorUserId, targetUserId: targetUserId ?? null, type, ...(data ? { data: data as object } : {}) } });
}
/** For the crew's mark, its events and its door (clubs.ts), which change under the same lock and into the same log. */
export { open as lockGuild, record as recordGuild };

/** Put a player on the roster and settle everything they had waiting. */
async function admit(tx: Tx, g: Opened, userId: string, actorUserId: string, type: string, now: Date): Promise<void> {
  await tx.guildMember.create({ data: { tenantId: g.tenantId, guildId: g.id, userId } });
  // In a guild now, so no longer looking for one (docs/PAIRING.md). Leaving later does not turn it back on.
  await tx.guildSeeker.deleteMany({ where: { userId } });
  await tx.guildRequest.updateMany({ where: { guildId: g.id, userId, status: 'pending' }, data: { status: 'accepted', decidedAt: now } });
  // Requests to join other guilds are moot now; invitations from them stay, in case the player moves.
  await tx.guildRequest.updateMany({ where: { userId, kind: 'request', status: 'pending' }, data: { status: 'cancelled', decidedAt: now } });
  await record(tx, g, type, actorUserId, userId);
}

async function inAnyGuild(tx: Tx, tenantId: string, userId: string): Promise<boolean> {
  return (await tx.guildMember.findUnique({ where: { tenantId_userId: { tenantId, userId } }, select: { id: true } })) !== null;
}

/** Open (or reopen) a waiting invitation or join request. False when one is already waiting. */
async function openRequest(tx: Tx, g: Opened, userId: string, kind: 'invite' | 'request', actorUserId: string, now: Date): Promise<boolean> {
  const existing = await tx.guildRequest.findUnique({ where: { guildId_userId_kind: { guildId: g.id, userId, kind } }, select: { id: true, status: true } });
  if (existing?.status === 'pending') return false;
  const data = { status: 'pending', actorUserId, createdAt: now, decidedAt: null };
  if (existing) await tx.guildRequest.update({ where: { id: existing.id }, data });
  else await tx.guildRequest.create({ data: { tenantId: g.tenantId, guildId: g.id, userId, kind, ...data } });
  return true;
}

/**
 * Take a player out of their crew for good, inside the caller's transaction (account deletion). An
 * owner with members left hands the crew on first, to the officer who joined earliest, or else the
 * member who did; an owner alone closes it. Not in a crew: nothing happens.
 */
export async function departGuild(tx: Tx, userId: string, now: Date): Promise<void> {
  const mine = await tx.guildMember.findMany({ where: { userId }, select: { tenantId: true, guild: { select: { slug: true } } } });
  for (const m of mine) {
    const g = await open(tx, m.tenantId, m.guild.slug, userId);
    if (!g || !g.role) continue;
    if (g.role === 'owner' && g.members > 1) {
      const rest = await tx.guildMember.findMany({ where: { guildId: g.id, userId: { not: userId } }, orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }], select: { id: true, userId: true, role: true } });
      // Someone who can sign in and run it: a banned or deleted member inherits only when nobody else is left.
      const active = new Set((await tx.membership.findMany({ where: { tenantId: m.tenantId, status: 'active', userId: { in: rest.map((r) => r.userId) } }, select: { userId: true } })).map((a) => a.userId));
      const able = rest.filter((r) => active.has(r.userId));
      const heir = able.find((r) => r.role === 'officer') ?? able[0] ?? rest.find((r) => r.role === 'officer') ?? rest[0];
      if (heir) {
        await tx.guildMember.update({ where: { id: heir.id }, data: { role: 'owner' } });
        await record(tx, g, 'transferred', userId, heir.userId);
        await notify(tx, heir.userId, 'guild.role', { guild: g.name, slug: g.slug, role: 'owner' });
      }
    }
    await tx.guildMember.deleteMany({ where: { guildId: g.id, userId } });
    await record(tx, g, 'left', userId);
    if (g.role === 'owner' && g.members <= 1) {
      await tx.guildRequest.updateMany({ where: { guildId: g.id, status: 'pending' }, data: { status: 'cancelled', decidedAt: now } });
      await tx.guild.update({ where: { id: g.id }, data: { status: 'disbanded', tag: null } });
      await record(tx, g, 'disbanded', userId);
    }
  }
}

export function guilds(db: Db) {
  // ---- Reads ---------------------------------------------------------------------------------------

  /** Guilds a player can find: active, and public or open to requests. Invite-only guilds are unlisted. */
  async function discover(tenantId: string, q: string | null, limit: number): Promise<GuildRow[]> {
    const rows = await db.guild.findMany({
      where: {
        tenantId,
        status: 'active',
        visibility: { in: ['public', 'request'] },
        ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { tag: { startsWith: q.toUpperCase() } }] } : {}),
      },
      orderBy: [{ roster: { _count: 'desc' } }, { createdAt: 'asc' }],
      take: limit,
      select: GUILD_SELECT,
    });
    return rows.map(toRow);
  }

  async function bySlug(tenantId: string, slug: string): Promise<GuildRow | null> {
    const g = await db.guild.findUnique({ where: { tenantId_slug: { tenantId, slug } }, select: GUILD_SELECT });
    return g ? toRow(g) : null;
  }

  async function byIds(ids: readonly string[], conn: Conn = db): Promise<GuildRow[]> {
    if (ids.length === 0) return [];
    return (await conn.guild.findMany({ where: { id: { in: [...ids] } }, select: GUILD_SELECT })).map(toRow);
  }

  async function membership(tenantId: string, userId: string): Promise<{ guildId: string; role: string } | null> {
    return db.guildMember.findUnique({ where: { tenantId_userId: { tenantId, userId } }, select: { guildId: true, role: true } });
  }

  async function roster(guildId: string): Promise<Array<{ userId: string; role: string; joinedAt: Date }>> {
    return db.guildMember.findMany({ where: { guildId }, orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }], select: { userId: true, role: true, joinedAt: true } });
  }

  /** Invitations and join requests waiting on a guild. */
  async function waiting(guildId: string): Promise<Array<{ userId: string; kind: string; at: Date }>> {
    const rows = await db.guildRequest.findMany({
      where: { guildId, status: 'pending' },
      orderBy: { createdAt: 'asc' },
      select: { userId: true, kind: true, createdAt: true },
    });
    return rows.map((r) => ({ userId: r.userId, kind: r.kind, at: r.createdAt }));
  }

  /** What one player has waiting: invitations to them and the requests they sent. */
  async function waitingFor(userId: string): Promise<Array<{ guildId: string; kind: string; actorUserId: string | null; at: Date }>> {
    const rows = await db.guildRequest.findMany({
      where: { userId, status: 'pending', guild: { status: 'active' } },
      orderBy: { createdAt: 'desc' },
      select: { guildId: true, kind: true, actorUserId: true, createdAt: true },
    });
    return rows.map((r) => ({ guildId: r.guildId, kind: r.kind, actorUserId: r.actorUserId, at: r.createdAt }));
  }

  async function log(guildId: string, limit: number): Promise<Array<{ type: string; at: Date; actorUserId: string | null; targetUserId: string | null }>> {
    const rows = await db.guildEvent.findMany({
      where: { guildId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { type: true, createdAt: true, actorUserId: true, targetUserId: true },
    });
    return rows.map((r) => ({ type: r.type, at: r.createdAt, actorUserId: r.actorUserId, targetUserId: r.targetUserId }));
  }

  /**
   * Guild scores for one game since `since` (null = all time): each member's points are capped at
   * `memberCap`, and only a guild's best `top` scorers count. A big guild cannot win on headcount;
   * ten players who show up beat fifty who do not. Players removed from the boards do not count.
   * A week or an event narrows it: days up to `until`, members who had joined by `joinedBy` (or,
   * for an event, the rosters its guild entries put in it), and players removed from any of `boards` left out.
   */
  async function scores(
    tenantId: string,
    gameId: string,
    since: Date | null,
    top: number,
    memberCap: number,
    only: { readonly until?: Date; readonly joinedBy?: Date; readonly eventId?: string; readonly boards?: readonly string[]; /** Count days on the campus clock: a weekly board. */ readonly campus?: boolean } = {},
    conn: Conn = db,
  ): Promise<Map<string, { score: number; active: number }>> {
    const from = since ?? new Date(0);
    const until = only.until ? only.until.toISOString().slice(0, 10) : null;
    // As text: a timestamp column holds UTC clock time, whatever zone the session is in.
    const joinedBy = only.joinedBy ? only.joinedBy.toISOString() : null;
    const boards = ['*', 'guilds', ...(only.boards ?? [])];
    const members = only.eventId
      ? Prisma.sql`SELECT e.guild_id, r.user_id FROM event_entries e JOIN ${ROSTERS} r ON r.entry_id = e.id WHERE e.event_id = ${only.eventId}`
      : Prisma.sql`SELECT guild_id, user_id FROM guild_members WHERE tenant_id = ${tenantId} AND (${joinedBy}::timestamp IS NULL OR joined_at <= ${joinedBy}::timestamp)`;
    const rows = await conn.$queryRaw<Array<{ guild_id: string; score: number; active: number }>>`
      WITH s AS (
        SELECT d.user_id, LEAST(sum(d.score), ${memberCap})::int AS pts
        FROM ${dayTally(only.campus)} d
        JOIN "Membership" m ON m."userId" = d.user_id AND m."tenantId" = d.tenant_id AND m.status = 'active'
        WHERE d.tenant_id = ${tenantId} AND d.game_id = ${gameId} AND d.day >= ${from}::date
          AND (${until}::date IS NULL OR d.day <= ${until}::date)
          AND ${realPlayer('d.user_id')}
          AND NOT EXISTS (
            SELECT 1 FROM leaderboard_exclusions x
            WHERE x.tenant_id = d.tenant_id AND x.user_id = d.user_id AND x.lifted_at IS NULL AND x.board_id = ANY(${boards}::text[]))
        GROUP BY d.user_id
        HAVING sum(d.score) > 0
      ), r AS (
        SELECT gm.guild_id, s.pts, row_number() OVER (PARTITION BY gm.guild_id ORDER BY s.pts DESC, gm.user_id) AS rn
        FROM (${members}) gm JOIN s ON s.user_id = gm.user_id
      )
      SELECT guild_id, sum(pts)::int AS score, count(*)::int AS active FROM r WHERE rn <= ${top} GROUP BY guild_id`;
    return new Map(rows.map((r) => [r.guild_id, { score: Number(r.score), active: Number(r.active) }]));
  }

  /** Each listed player's own points in a game since `since`, a day on the campus clock (uncapped: this is their personal number). */
  async function memberScores(tenantId: string, gameId: string, since: Date | null, userIds: readonly string[]): Promise<Map<string, number>> {
    if (userIds.length === 0) return new Map();
    const rows = await db.campusDay.groupBy({
      by: ['userId'],
      where: { tenantId, gameId, userId: { in: [...userIds] }, ...(since ? { day: { gte: since } } : {}) },
      _sum: { score: true },
    });
    return new Map(rows.map((r) => [r.userId, r._sum.score ?? 0]));
  }

  /** A guild's finishes in completed events. */
  async function trophies(guildId: string): Promise<Array<{ slug: string; title: string; rank: number; at: Date }>> {
    const rows = await db.eventEntry.findMany({
      where: { guildId, status: 'registered', rank: { not: null, lte: 3 }, event: { status: 'completed' } },
      orderBy: { event: { endsAt: 'desc' } },
      select: { rank: true, event: { select: { slug: true, title: true, endsAt: true } } },
    });
    return rows.map((r) => ({ slug: r.event.slug, title: r.event.title, rank: r.rank ?? 0, at: r.event.endsAt }));
  }

  // ---- Closed weeks (LEADERBOARDS.md §Guild progression) -------------------------------------------

  /** Universities with a guild that is not disbanded: the ones whose weeks get closed. */
  async function weekTenants(): Promise<string[]> {
    const rows = await db.guild.findMany({ where: { status: { not: 'disbanded' } }, distinct: ['tenantId'], select: { tenantId: true } });
    return rows.map((r) => r.tenantId);
  }

  /** Weeks (YYYY-MM-DD of their start) a university already has stored, from `from` on: the guilds in each, and whether a correction flagged it. */
  async function storedWeeks(tenantId: string, from: Date): Promise<Map<string, { recount: boolean; guildIds: string[] }>> {
    const rows = await db.guildWeek.findMany({ where: { tenantId, weekStart: { gte: from } }, select: { weekStart: true, guildId: true, recount: true } });
    const weeks = new Map<string, { recount: boolean; guildIds: string[] }>();
    for (const r of rows) {
      const day = r.weekStart.toISOString().slice(0, 10);
      const week = weeks.get(day) ?? { recount: false, guildIds: [] };
      week.recount ||= r.recount;
      week.guildIds.push(r.guildId);
      weeks.set(day, week);
    }
    return weeks;
  }

  /**
   * Store a closed week in one statement. A row already there is kept as it was, so several servers
   * closing the same week at once store it once.
   */
  async function saveWeek(rows: readonly WeekRow[]): Promise<number> {
    if (rows.length === 0) return 0;
    return (await db.guildWeek.createMany({ data: [...rows], skipDuplicates: true })).count;
  }

  /**
   * Replace a university's stored week with its recount, in one transaction. Two servers recounting at
   * once: the second inserts nothing over the first's rows.
   * ponytail: a correction flagged between the recount's read and this write is cleared with it; a
   * second flag (the next correction) recounts it again.
   */
  async function replaceWeek(tenantId: string, weekStart: Date, rows: readonly WeekRow[]): Promise<void> {
    await db.$transaction([
      db.guildWeek.deleteMany({ where: { tenantId, weekStart } }),
      db.guildWeek.createMany({ data: [...rows], skipDuplicates: true }),
    ]);
  }

  /** Every stored week of one guild, newest first. ponytail: all of them; aggregate in SQL once guilds have years of weeks. */
  async function weeks(guildId: string): Promise<Array<{ weekStart: Date; score: number; rank: number; challengeMet: boolean }>> {
    return db.guildWeek.findMany({ where: { guildId }, orderBy: { weekStart: 'desc' }, select: { weekStart: true, score: true, rank: true, challengeMet: true } });
  }

  /** Art of emblem items by id (items taken down by moderation are left out). */
  async function emblemArt(itemIds: readonly string[]): Promise<Map<string, unknown>> {
    if (itemIds.length === 0) return new Map();
    const rows = await db.item.findMany({ where: { id: { in: [...itemIds] }, kind: 'emblem', status: { not: 'removed' } }, select: { id: true, art: true } });
    return new Map(rows.map((r) => [r.id, r.art]));
  }

  // ---- Changes -------------------------------------------------------------------------------------

  /** Found a guild. The founder pays `cost` tickets and becomes its owner, all or nothing. */
  async function create(input: {
    tenantId: string; userId: string; name: string; slug: string; tag: string; description: string | null;
    visibility: string; emblem: unknown; cost: number;
  }): Promise<{ kind: 'ok'; slug: string } | { kind: 'in_guild' | 'name_taken' | 'tag_taken' | 'insufficient' }> {
    const id = `gld_${randomBytes(10).toString('hex')}`;
    try {
      return await db.$transaction(async (tx) => {
        if (await inAnyGuild(tx, input.tenantId, input.userId)) return { kind: 'in_guild' as const };
        // A disbanded guild keeps its page address, so an old name cannot be claimed by someone new.
        if (await tx.guild.findUnique({ where: { tenantId_slug: { tenantId: input.tenantId, slug: input.slug } }, select: { id: true } })) return { kind: 'name_taken' as const };
        if (await tx.guild.findFirst({ where: { tenantId: input.tenantId, name: { equals: input.name, mode: 'insensitive' }, status: { not: 'disbanded' } }, select: { id: true } })) return { kind: 'name_taken' as const };
        if (await tx.guild.findUnique({ where: { tenantId_tag: { tenantId: input.tenantId, tag: input.tag } }, select: { id: true } })) return { kind: 'tag_taken' as const };
        if (input.cost > 0) {
          const charged = await applyLedger(tx, {
            userId: input.userId, delta: -input.cost, kind: 'guild.create', idempotencyKey: `guild:create:${id}`,
            refType: 'guild', refId: id, memo: input.name,
          });
          if (charged.kind === 'insufficient') return { kind: 'insufficient' as const };
        }
        await tx.guild.create({
          data: {
            id, tenantId: input.tenantId, slug: input.slug, name: input.name, tag: input.tag, description: input.description,
            visibility: input.visibility, emblem: input.emblem as object, createdByUserId: input.userId,
          },
        });
        await tx.guildMember.create({ data: { tenantId: input.tenantId, guildId: id, userId: input.userId, role: 'owner' } });
        await tx.guildSeeker.deleteMany({ where: { userId: input.userId } }); // found one: no longer looking
        await tx.guildRequest.updateMany({ where: { userId: input.userId, kind: 'request', status: 'pending' }, data: { status: 'cancelled', decidedAt: new Date() } });
        await record(tx, { id, tenantId: input.tenantId }, 'created', input.userId);
        return { kind: 'ok' as const, slug: input.slug };
      });
    } catch (e) {
      // Lost a race for the name, the tag, or the founder's one guild seat. Nothing was charged.
      if (isUniqueViolation(e)) return { kind: 'name_taken' };
      throw e;
    }
  }

  /** A block between a player and a guild's owner closes the guild's door to that player, either way round. */
  async function ownerBlocks(tx: Tx, guildId: string, userId: string): Promise<boolean> {
    const owner = await tx.guildMember.findFirst({ where: { guildId, role: 'owner' }, select: { userId: true } });
    return owner !== null && (await blockedEither(tx, userId, owner.userId));
  }

  /** Join a public guild, or any guild that invited you. */
  async function join(input: { tenantId: string; userId: string; slug: string; max: number; now: Date }): Promise<GuildResult> {
    try {
      return await db.$transaction(async (tx) => {
        const g = await open(tx, input.tenantId, input.slug, input.userId);
        if (!g || g.status !== 'active') return 'not_found';
        if (g.role) return 'already';
        if (await ownerBlocks(tx, g.id, input.userId)) return 'not_found';
        if (await inAnyGuild(tx, input.tenantId, input.userId)) return 'in_guild';
        const invite = await tx.guildRequest.findFirst({ where: { guildId: g.id, userId: input.userId, kind: 'invite', status: 'pending' }, select: { actorUserId: true } });
        if (g.visibility !== 'public' && !invite) return g.visibility === 'invite' ? 'not_found' : 'closed';
        if (g.members >= input.max) return 'full';
        await admit(tx, g, input.userId, invite?.actorUserId ?? input.userId, 'joined', input.now);
        return 'ok';
      });
    } catch (e) {
      if (isUniqueViolation(e)) return 'in_guild';
      throw e;
    }
  }

  /** Ask to join a guild that approves its members. */
  async function requestJoin(input: { tenantId: string; userId: string; handle: string; slug: string; now: Date }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, input.userId);
      if (!g || g.status !== 'active' || g.visibility === 'invite') return 'not_found';
      if (g.role) return 'already';
      if (await ownerBlocks(tx, g.id, input.userId)) return 'not_found';
      if (await inAnyGuild(tx, input.tenantId, input.userId)) return 'in_guild';
      if (g.visibility !== 'request') return 'closed';
      if ((await tx.guildRequest.count({ where: { userId: input.userId, kind: 'request', status: 'pending' } })) >= PLAYER_PENDING_REQUESTS) return 'too_many';
      if (!(await openRequest(tx, g, input.userId, 'request', input.userId, input.now))) return 'already';
      const owner = await tx.guildMember.findFirst({ where: { guildId: g.id, role: 'owner' }, select: { userId: true } });
      if (owner) await notify(tx, owner.userId, 'guild.request', { from: input.userId, handle: input.handle, guild: g.name, slug: g.slug });
      return 'ok';
    });
  }

  /** An officer answers a join request. */
  async function decide(input: { tenantId: string; actorId: string; slug: string; targetId: string; accept: boolean; max: number; allow: GuildAllow; now: Date }): Promise<GuildResult> {
    try {
      return await db.$transaction(async (tx) => {
        const g = await open(tx, input.tenantId, input.slug, input.actorId);
        if (!g || g.status !== 'active') return 'not_found';
        if (!input.allow(g.role, g.permissions)) return 'forbidden';
        const pending = await tx.guildRequest.findFirst({ where: { guildId: g.id, userId: input.targetId, kind: 'request', status: 'pending' }, select: { id: true } });
        if (!pending) return 'not_found';
        if (!input.accept) {
          await tx.guildRequest.update({ where: { id: pending.id }, data: { status: 'declined', decidedAt: input.now } });
          return 'ok';
        }
        if (await inAnyGuild(tx, input.tenantId, input.targetId)) {
          await tx.guildRequest.update({ where: { id: pending.id }, data: { status: 'cancelled', decidedAt: input.now } });
          return 'in_guild';
        }
        // The owner may have blocked the player since they asked: a block closes every way in.
        if (await ownerBlocks(tx, g.id, input.targetId)) {
          await tx.guildRequest.update({ where: { id: pending.id }, data: { status: 'cancelled', decidedAt: input.now } });
          return 'not_found';
        }
        if (g.members >= input.max) return 'full';
        await admit(tx, g, input.targetId, input.actorId, 'approved', input.now);
        await notify(tx, input.targetId, 'guild.accepted', { guild: g.name, slug: g.slug });
        return 'ok';
      });
    } catch (e) {
      if (isUniqueViolation(e)) return 'in_guild';
      throw e;
    }
  }

  /**
   * Invite a player. Only a friend, or a player who turned on "looking for a guild" at this university,
   * can be invited: an invitation is something a player asked for, by being your friend or by saying
   * they are looking, never a way to reach strangers. A block between the two always wins.
   */
  async function invite(input: { tenantId: string; actorId: string; actorHandle: string; slug: string; targetId: string; allow: GuildAllow; now: Date }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, input.actorId);
      if (!g || g.status !== 'active') return 'not_found';
      if (!input.allow(g.role, g.permissions)) return 'forbidden';
      if (await blockedEither(tx, input.actorId, input.targetId)) return 'not_friends';
      // Looking counts only until the player declines this guild: a "no" holds until they turn the flag on afresh.
      const seeker = await tx.guildSeeker.findFirst({ where: { userId: input.targetId, tenantId: input.tenantId }, select: { createdAt: true } });
      const looking = seeker !== null
        && (await tx.guildRequest.count({ where: { guildId: g.id, userId: input.targetId, kind: 'invite', status: 'declined', decidedAt: { gte: seeker.createdAt } } })) === 0;
      if (!looking && !(await areFriends(tx, input.tenantId, input.actorId, input.targetId))) return 'not_friends';
      if (await inAnyGuild(tx, input.tenantId, input.targetId)) return 'in_guild';
      if ((await tx.guildRequest.count({ where: { guildId: g.id, kind: 'invite', status: 'pending' } })) >= GUILD_PENDING_INVITES) return 'too_many';
      if (!(await openRequest(tx, g, input.targetId, 'invite', input.actorId, input.now))) return 'already';
      await record(tx, g, 'invited', input.actorId, input.targetId);
      await notify(tx, input.targetId, 'guild.invite', { from: input.actorId, handle: input.actorHandle, guild: g.name, slug: g.slug });
      return 'ok';
    });
  }

  /** Close a waiting invitation or request: the invited player declines, an officer withdraws it, or the asker gives up. */
  async function closeRequest(input: { tenantId: string; slug: string; userId: string; kind: 'invite' | 'request'; status: 'declined' | 'cancelled'; actorId: string; allow?: GuildAllow; now: Date }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, input.actorId);
      if (!g) return 'not_found';
      if (input.allow && !input.allow(g.role, g.permissions)) return 'forbidden';
      const res = await tx.guildRequest.updateMany({
        where: { guildId: g.id, userId: input.userId, kind: input.kind, status: 'pending' },
        data: { status: input.status, decidedAt: input.now },
      });
      return res.count > 0 ? 'ok' : 'not_found';
    });
  }

  /** Leave your guild. An owner hands the guild over first, unless they are its last member. */
  async function leave(input: { tenantId: string; userId: string; now: Date }): Promise<GuildResult> {
    const mine = await db.guildMember.findUnique({ where: { tenantId_userId: { tenantId: input.tenantId, userId: input.userId } }, select: { guild: { select: { slug: true } } } });
    if (!mine) return 'not_member';
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, mine.guild.slug, input.userId);
      if (!g || !g.role) return 'not_member';
      if (g.role === 'owner' && g.members > 1) return 'owner_must_transfer';
      await tx.guildMember.deleteMany({ where: { guildId: g.id, userId: input.userId } });
      await record(tx, g, 'left', input.userId);
      if (g.role === 'owner') await close(tx, g, input.userId, 'disbanded', input.now);
      return 'ok';
    });
  }

  /** Retire a guild: no roster, no waiting requests, tag free for someone else. Its history stays. */
  async function close(tx: Tx, g: Opened, actorId: string | null, type: string, now: Date, data?: Record<string, unknown>): Promise<void> {
    await tx.guildMember.deleteMany({ where: { guildId: g.id } });
    await tx.guildRequest.updateMany({ where: { guildId: g.id, status: 'pending' }, data: { status: 'cancelled', decidedAt: now } });
    await tx.guild.update({ where: { id: g.id }, data: { status: 'disbanded', tag: null } });
    await record(tx, g, type, actorId, undefined, data);
  }

  async function kick(input: { tenantId: string; actorId: string; slug: string; targetId: string; allow: GuildAllow }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, input.actorId);
      if (!g) return 'not_found';
      const target = await tx.guildMember.findFirst({ where: { guildId: g.id, userId: input.targetId }, select: { role: true } });
      if (!target) return 'not_member';
      // Nobody removes the owner or themself, and an officer never removes another officer.
      if (input.targetId === input.actorId || target.role === 'owner') return 'forbidden';
      if (!input.allow(g.role, g.permissions) || (g.role !== 'owner' && target.role !== 'member')) return 'forbidden';
      await tx.guildMember.deleteMany({ where: { guildId: g.id, userId: input.targetId } });
      await record(tx, g, 'removed', input.actorId, input.targetId);
      await notify(tx, input.targetId, 'guild.removed', { guild: g.name, slug: g.slug });
      return 'ok';
    });
  }

  /** The owner makes a member an officer, or an officer a member again. */
  async function setRole(input: { tenantId: string; actorId: string; slug: string; targetId: string; role: 'officer' | 'member' }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, input.actorId);
      if (!g) return 'not_found';
      if (g.role !== 'owner') return 'forbidden';
      const target = await tx.guildMember.findFirst({ where: { guildId: g.id, userId: input.targetId }, select: { id: true, role: true } });
      if (!target) return 'not_member';
      if (target.role === 'owner') return 'forbidden';
      if (target.role === input.role) return 'ok';
      await tx.guildMember.update({ where: { id: target.id }, data: { role: input.role } });
      await record(tx, g, input.role === 'officer' ? 'promoted' : 'demoted', input.actorId, input.targetId);
      await notify(tx, input.targetId, 'guild.role', { guild: g.name, slug: g.slug, role: input.role });
      return 'ok';
    });
  }

  /** Hand the guild to another member. The old owner stays on as an officer. */
  async function transfer(input: { tenantId: string; actorId: string; slug: string; targetId: string }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, input.actorId);
      if (!g) return 'not_found';
      if (g.role !== 'owner' || input.targetId === input.actorId) return 'forbidden';
      const target = await tx.guildMember.findFirst({ where: { guildId: g.id, userId: input.targetId }, select: { id: true } });
      if (!target) return 'not_member';
      // Both rows change in this one transaction, under the guild lock: there is never a moment
      // with two owners or with none.
      await tx.guildMember.updateMany({ where: { guildId: g.id, userId: input.actorId }, data: { role: 'officer' } });
      await tx.guildMember.update({ where: { id: target.id }, data: { role: 'owner' } });
      await record(tx, g, 'transferred', input.actorId, input.targetId);
      await notify(tx, input.targetId, 'guild.role', { guild: g.name, slug: g.slug, role: 'owner' });
      return 'ok';
    });
  }

  async function update(input: { tenantId: string; actorId: string; slug: string; patch: GuildPatch; allow: GuildAllow }): Promise<GuildResult> {
    const { patch } = input;
    try {
      return await db.$transaction(async (tx) => {
        const g = await open(tx, input.tenantId, input.slug, input.actorId);
        if (!g || g.status === 'disbanded') return 'not_found';
        if (!input.allow(g.role, g.permissions)) return 'forbidden';
        if (patch.tag !== undefined) {
          const taken = await tx.guild.findUnique({ where: { tenantId_tag: { tenantId: input.tenantId, tag: patch.tag } }, select: { id: true } });
          if (taken && taken.id !== g.id) return 'tag_taken';
        }
        if (patch.name !== undefined && patch.name.toLowerCase() !== g.name.toLowerCase()) {
          const taken = await tx.guild.findFirst({ where: { tenantId: input.tenantId, name: { equals: patch.name, mode: 'insensitive' }, status: { not: 'disbanded' }, id: { not: g.id } }, select: { id: true } });
          if (taken) return 'name_taken';
        }
        const data: Record<string, unknown> = {};
        for (const key of ['name', 'tag', 'description', 'visibility', 'emblem', 'permissions'] as const) {
          if (patch[key] !== undefined) data[key] = patch[key];
        }
        if (Object.keys(data).length === 0) return 'ok';
        const fields = Object.keys(data);
        // Staff checked the name it had (docs/CLUBS.md): under a new one the mark waits for them again and the door shuts.
        if (patch.name !== undefined && patch.name.toLowerCase() !== g.name.toLowerCase()) {
          const { kind, kindAsked } = await tx.guild.findUniqueOrThrow({ where: { id: g.id }, select: { kind: true, kindAsked: true } });
          if (kind !== 'crew') Object.assign(data, { kind: 'crew', kindAsked: kindAsked ?? kind, kindAskedAt: new Date(), doorOpen: false });
        }
        await tx.guild.update({ where: { id: g.id }, data });
        await record(tx, g, 'edited', input.actorId, undefined, { fields });
        return 'ok';
      });
    } catch (e) {
      if (isUniqueViolation(e)) return 'tag_taken';
      throw e;
    }
  }

  /** Staff record of a moderation change, written in the same transaction as the change it records. */
  const staffRecord = (tx: Tx, input: { tenantId: string; actorId: string; staffAction?: string; reason?: string }, g: { id: string; name: string }) =>
    input.staffAction
      ? audit(tx, { tenantId: input.tenantId, actorId: input.actorId, action: input.staffAction, targetType: 'guild', targetId: g.id, details: { label: g.name, ...(input.reason ? { reason: input.reason } : {}) } })
      : Promise.resolve();

  /**
   * The owner ends the guild, or staff do (`allow` decides which). Everyone on the roster is told.
   * `staffAction` names the staff record to write with it.
   */
  async function disband(input: { tenantId: string; actorId: string; slug: string; allow: GuildAllow; reason?: string; now: Date; staffAction?: string }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, input.actorId);
      if (!g || g.status === 'disbanded') return 'not_found';
      if (!input.allow(g.role, g.permissions)) return 'forbidden';
      const members = await tx.guildMember.findMany({ where: { guildId: g.id }, select: { userId: true } });
      await close(tx, g, input.actorId, 'disbanded', input.now, input.reason ? { reason: input.reason } : undefined);
      for (const m of members) {
        if (m.userId !== input.actorId) await notify(tx, m.userId, 'guild.disbanded', { guild: g.name });
      }
      await staffRecord(tx, input, g);
      return 'ok';
    });
  }

  /**
   * Staff: take a guild out of sight (suspended) or bring it back. Members and history are untouched.
   * Already so is not an error, and writes no record.
   */
  async function setStatus(input: { tenantId: string; actorId: string; slug: string; status: 'active' | 'suspended'; reason: string; staffAction?: string }): Promise<GuildResult> {
    return db.$transaction(async (tx) => {
      const g = await open(tx, input.tenantId, input.slug, null);
      if (!g || g.status === 'disbanded') return 'not_found';
      if (g.status === input.status) return 'ok';
      await tx.guild.update({ where: { id: g.id }, data: { status: input.status } });
      await record(tx, g, input.status === 'suspended' ? 'suspended' : 'restored', input.actorId, undefined, { reason: input.reason });
      await staffRecord(tx, input, g);
      return 'ok';
    });
  }

  return {
    discover, bySlug, byIds, membership, roster, waiting, waitingFor, log, scores, memberScores, trophies, emblemArt,
    weekTenants, storedWeeks, saveWeek, replaceWeek, weeks,
    create, join, requestJoin, decide, invite, closeRequest, leave, kick, setRole, transfer, update, disband, setStatus,
  };
}
