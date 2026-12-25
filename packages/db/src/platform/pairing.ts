// @quad/db — pairing (docs/PAIRING.md): the looking-for-a-guild flag, the candidates either side of
// guild recruiting may see, the play signals that rank them, and the duo queue.
//
// The queue's rule is "one player, one pair": every join runs under one advisory lock,
// and a pair is written in the same transaction that deletes both players' places in the queue, so
// two joins at the same instant can never both take the same waiting player.
import { platform as contracts } from '@quad/core';
import type { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db, Tx } from './shared.js';

/** Where someone played lately (the same shape as @quad/core's PlaySignals). */
export interface PlaySignals { days: string[]; games: string[] }

/** Days and games each player played at this university since `since` (from game_days). */
async function signalsOf(conn: Conn, tenantId: string, userIds: readonly string[], since: Date): Promise<Map<string, PlaySignals>> {
  const ids = [...new Set(userIds)];
  const out = new Map(ids.map((id) => [id, { days: new Set<string>(), games: new Set<string>() }]));
  if (ids.length > 0) {
    const rows = await conn.gameDay.findMany({ where: { tenantId, userId: { in: ids }, day: { gte: since } }, select: { userId: true, gameId: true, day: true } });
    for (const r of rows) {
      out.get(r.userId)?.days.add(r.day.toISOString().slice(0, 10));
      out.get(r.userId)?.games.add(r.gameId);
    }
  }
  return new Map([...out].map(([id, s]) => [id, { days: [...s.days].sort(), games: [...s.games].sort() }]));
}

/** Who may be listed at all: a real, active player of this university, not in a guild, no block with any of `viewers`. A name they picked is checked on each row (`seekers`). */
function listable(tenantId: string, viewers: readonly string[]): Prisma.UserWhereInput {
  return {
    isSynthetic: false,
    handleKey: { not: null },
    memberships: { some: { tenantId, status: 'active' } },
    guildMember: { none: { tenantId } },
    blocksMade: { none: { blockedUserId: { in: [...viewers] } } },
    blocksReceived: { none: { blockerUserId: { in: [...viewers] } } },
  };
}

export type DuoRow =
  | { state: 'idle'; timedOut?: true }
  | { state: 'waiting'; mode: string; since: Date }
  | { state: 'paired'; mode: string; at: Date; partnerId: string };

/**
 * A pair is kept for the no-repeat window, and never less than the wait it shows as `paired` for:
 * deleting it sooner would let one of the two pair again while the other still holds it.
 */
function pairsKeptSince(input: { now: Date; waitMs: number; repeatMs: number }): Date {
  return new Date(input.now.getTime() - Math.max(input.repeatMs, input.waitMs));
}

export function pairing(db: Db) {
  // ---- Guild recruiting ------------------------------------------------------------------------------

  async function seeking(tenantId: string, userId: string): Promise<boolean> {
    return (await db.guildSeeker.count({ where: { userId, tenantId } })) > 0;
  }

  /** Turn the flag on (from this university) or off. Off deletes the row: nothing is kept. */
  async function setSeeking(tenantId: string, userId: string, on: boolean, now: Date): Promise<void> {
    if (on) await db.guildSeeker.upsert({ where: { userId }, create: { userId, tenantId, createdAt: now }, update: { tenantId } });
    else await db.guildSeeker.deleteMany({ where: { userId } });
  }

  /**
   * Players a guild could invite: looking for a guild at this university, not blocked with the officer
   * or the owner, not already invited by this guild, and not declined by them since they turned it on. Read a page
   * at a time until `limit` have a name they picked, so older nameless flags never hide newer players.
   * ponytail: the oldest `limit` are ranked in memory; page by score in SQL if a campus ever has thousands looking at once.
   */
  async function seekers(tenantId: string, guildId: string, viewers: readonly string[], limit = 200): Promise<string[]> {
    const rows: Array<{ userId: string; createdAt: Date }> = [];
    for (let skip = 0; rows.length < limit; skip += limit) {
      const page = await db.guildSeeker.findMany({
        where: {
          tenantId,
          user: { ...listable(tenantId, viewers), guildRequests: { none: { guildId, kind: 'invite', status: 'pending' } } },
        },
        orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
        skip,
        take: limit,
        select: { userId: true, createdAt: true, user: { select: { handleKey: true } } },
      });
      // Nobody is offered under a name they did not pick (an account that raised the flag before names were asked for).
      rows.push(...page.filter((r) => !contracts.isPlaceholderHandle(r.user.handleKey ?? '')).slice(0, limit - rows.length));
      if (page.length < limit) break;
    }
    // A player who declined this guild since turning the flag on is not offered to it again.
    const declined = await db.guildRequest.findMany({
      where: { guildId, kind: 'invite', status: 'declined', userId: { in: rows.map((r) => r.userId) } },
      select: { userId: true, decidedAt: true },
    });
    const no = new Map(declined.map((d) => [d.userId, d.decidedAt]));
    return rows.filter((r) => { const at = no.get(r.userId); return !at || at < r.createdAt; }).map((r) => r.userId);
  }

  /**
   * Listed guilds with an open seat whose owner and the viewer have no block between them, with their
   * rosters: the oldest `limit` of them. Read a page at a time until `limit` have a seat, so a run of
   * older full guilds never hides newer open ones. ponytail: full guilds are read and dropped in memory;
   * keep a member count on the guild row if a campus ever has thousands of full ones.
   */
  async function openGuilds(tenantId: string, viewerId: string, maxMembers: number, limit = 200): Promise<Array<{ id: string; members: string[] }>> {
    const out: Array<{ id: string; members: string[] }> = [];
    for (let skip = 0; out.length < limit; skip += limit) {
      const rows = await db.guild.findMany({
        where: {
          tenantId,
          status: 'active',
          visibility: { in: ['public', 'request'] },
          roster: { none: { role: 'owner', user: { OR: [{ blocksMade: { some: { blockedUserId: viewerId } } }, { blocksReceived: { some: { blockerUserId: viewerId } } }] } } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
        select: { id: true, roster: { select: { userId: true } } },
      });
      for (const g of rows) if (g.roster.length < maxMembers && out.length < limit) out.push({ id: g.id, members: g.roster.map((m) => m.userId) });
      if (rows.length < limit) break;
    }
    return out;
  }

  // ---- Duo queue --------------------------------------------------------------------------------------

  // ponytail: one lock for every university, because a player signed in at two universities could
  // move their place between two per-university locks; add per-player locks if joins ever queue behind it.
  const lock = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('duo'))`;

  async function statusIn(tx: Conn, userId: string, now: Date, waitMs: number): Promise<DuoRow> {
    const entry = await tx.duoEntry.findUnique({ where: { userId }, select: { mode: true, joinedAt: true } });
    if (entry) {
      if (entry.joinedAt.getTime() > now.getTime() - waitMs) return { state: 'waiting', mode: entry.mode, since: entry.joinedAt };
      await tx.duoEntry.deleteMany({ where: { userId, joinedAt: entry.joinedAt } });
      return { state: 'idle', timedOut: true };
    }
    // A pair is shown for one wait after it is made: long enough for a duo game to pick it up.
    const pair = await tx.duoPair.findFirst({
      where: { OR: [{ userA: userId }, { userB: userId }], createdAt: { gt: new Date(now.getTime() - waitMs) } },
      orderBy: { createdAt: 'desc' },
      select: { mode: true, createdAt: true, userA: true, userB: true },
    });
    return pair ? { state: 'paired', mode: pair.mode, at: pair.createdAt, partnerId: pair.userA === userId ? pair.userB : pair.userA } : { state: 'idle' };
  }

  /**
   * Wait for a partner in `mode`, then pair everyone waiting who can be paired. Two players are never
   * paired again within `repeatMs`, never across a block, and a load-test account only with another.
   */
  async function duoJoin(input: { tenantId: string; userId: string; mode: string; now: Date; waitMs: number; repeatMs: number }): Promise<DuoRow> {
    const { tenantId, mode, now } = input;
    return db.$transaction(async (tx) => {
      await lock(tx);
      // Already paired (a double tap, or a second tab): that pair stands, so nobody is in two at once.
      const current = await statusIn(tx, input.userId, now, input.waitMs);
      if (current.state === 'paired') return current;
      await tx.duoEntry.upsert({ where: { userId: input.userId }, create: { userId: input.userId, tenantId, mode, joinedAt: now }, update: { tenantId, mode, joinedAt: now } });
      const repeatSince = new Date(now.getTime() - input.repeatMs);
      await tx.duoPair.deleteMany({ where: { tenantId, createdAt: { lt: pairsKeptSince(input) } } });
      // Only players still active here: a suspension or ban after joining takes them out of the running.
      const waiting = await tx.duoEntry.findMany({
        where: { tenantId, mode, joinedAt: { gt: new Date(now.getTime() - input.waitMs) }, user: { memberships: { some: { tenantId, status: 'active' } } } },
        select: { userId: true, user: { select: { isSynthetic: true } } },
      });
      const ids = waiting.map((w) => w.userId);
      const synthetic = new Set(waiting.filter((w) => w.user.isSynthetic).map((w) => w.userId));
      const [recent, blocks] = await Promise.all([
        tx.duoPair.findMany({ where: { tenantId, createdAt: { gte: repeatSince }, userA: { in: ids }, userB: { in: ids } }, select: { userA: true, userB: true } }),
        tx.block.findMany({ where: { blockerUserId: { in: ids }, blockedUserId: { in: ids } }, select: { blockerUserId: true, blockedUserId: true } }),
      ]);
      const apart = new Set([...recent.map((p) => `${p.userA}:${p.userB}`), ...blocks.map((b) => [b.blockerUserId, b.blockedUserId].sort().join(':'))]);
      const since = new Date(now.getTime() - contracts.PAIRING_LOOKBACK_DAYS * 86_400_000);
      const signal = await signalsOf(tx, tenantId, ids, since);
      const empty: PlaySignals = { days: [], games: [] };
      const pairs = contracts.pairUp(
        ids,
        (a, b) => synthetic.has(a) === synthetic.has(b) && !apart.has([a, b].sort().join(':')),
        (a, b) => contracts.affinity(signal.get(a) ?? empty, signal.get(b) ?? empty).score,
      );
      for (const [userA, userB] of pairs) {
        await tx.duoEntry.deleteMany({ where: { userId: { in: [userA, userB] } } });
        await tx.duoPair.create({ data: { tenantId, mode, userA, userB, createdAt: now } });
      }
      return statusIn(tx, input.userId, now, input.waitMs);
    });
  }

  /**
   * The timed pass: deletes every place in the queue past the wait and every pair past its keep, at
   * every university, so a player who never comes back leaves nothing behind.
   */
  async function duoSweep(input: { now: Date; waitMs: number; repeatMs: number }): Promise<void> {
    await db.duoEntry.deleteMany({ where: { joinedAt: { lte: new Date(input.now.getTime() - input.waitMs) } } });
    await db.duoPair.deleteMany({ where: { createdAt: { lt: pairsKeptSince(input) } } });
  }

  async function duoLeave(userId: string): Promise<boolean> {
    return (await db.duoEntry.deleteMany({ where: { userId } })).count > 0;
  }

  return {
    seeking, setSeeking, seekers, openGuilds, duoJoin, duoLeave, duoSweep,
    signals: (tenantId: string, userIds: readonly string[], since: Date) => signalsOf(db, tenantId, userIds, since),
    duoStatus: (userId: string, now: Date, waitMs: number) => statusIn(db, userId, now, waitMs),
  };
}
