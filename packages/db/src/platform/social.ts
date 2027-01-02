// @quad/db — friends and blocks. Friends belong to the platform (one list for every game) and stay
// inside a university. A friendship is one row; either player may have been the one who asked.
//
// Every change to a pair of players runs under an advisory lock on that pair, so two requests
// crossing in flight can never leave both "A asked B" and "B asked A" behind.
import { lockRoom, namelessRow, type Conn, type Db, type Tx } from './shared.js';
import { notify } from './progress.js';

/** Most friends one player can have, and most requests they can have waiting. */
export const FRIEND_LIMIT = 500;
export const PENDING_LIMIT = 50;

export type FriendRequestResult = 'sent' | 'accepted' | 'already_friends' | 'already_sent' | 'refused' | 'too_many';
export type RelationKind = 'friend' | 'incoming' | 'outgoing' | 'none';

export interface FriendsOverview {
  readonly friends: ReadonlyArray<{ readonly userId: string; readonly at: Date; readonly lastPlayed: { readonly gameId: string; readonly at: Date } | null }>;
  readonly incoming: ReadonlyArray<{ readonly userId: string; readonly at: Date }>;
  readonly outgoing: ReadonlyArray<{ readonly userId: string; readonly at: Date }>;
  readonly blocked: readonly string[];
}

async function lockPair(tx: Tx, a: string, b: string): Promise<void> {
  const [x, y] = a < b ? [a, b] : [b, a];
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pair:${x}:${y}`}, 0))`;
}

function between(tenantId: string, a: string, b: string) {
  return { tenantId, OR: [{ requesterUserId: a, addresseeUserId: b }, { requesterUserId: b, addresseeUserId: a }] };
}

/**
 * Take both players' buildings in turn, before a friendship between them is ended. A building being
 * read gives a floor to a friend it has just found (rooms.ts `neighbors`); with the same turn taken
 * here first, either that floor is already stored and `leaveBuildings` deletes it, or the friendship
 * is already gone when the building reads again and no floor is given. Always in one order, so two
 * of these never wait on each other.
 */
async function lockBuildings(tx: Tx, a: string, b: string): Promise<void> {
  for (const id of a < b ? [a, b] : [b, a]) await lockRoom(tx, id);
}

/** Two players who stop being friends give up the floor each had in the other's building (docs/ROOM.md §2a). Call `lockBuildings` before the friendship is deleted. */
async function leaveBuildings(tx: Tx, a: string, b: string): Promise<void> {
  await tx.roomFloor.deleteMany({ where: { OR: [{ userId: a, friendUserId: b }, { userId: b, friendUserId: a }] } });
}

/** True when either player has blocked the other. A block is silent: neither side is told why. */
export async function blockedEither(conn: Conn, a: string, b: string): Promise<boolean> {
  const n = await conn.block.count({ where: { OR: [{ blockerUserId: a, blockedUserId: b }, { blockerUserId: b, blockedUserId: a }] } });
  return n > 0;
}

export async function areFriends(conn: Conn, tenantId: string, a: string, b: string): Promise<boolean> {
  return (await conn.friendship.count({ where: { ...between(tenantId, a, b), status: 'accepted' } })) > 0;
}

async function friendCount(tx: Tx, tenantId: string, userId: string): Promise<number> {
  return tx.friendship.count({ where: { tenantId, status: 'accepted', OR: [{ requesterUserId: userId }, { addresseeUserId: userId }] } });
}

export function social(db: Db) {
  /** How many friend requests wait for an answer. A block ends the requests between two players, so none of them is here. */
  const waiting = (tenantId: string, userId: string): Promise<number> => db.friendship.count({ where: { tenantId, addresseeUserId: userId, status: { not: 'accepted' } } });

  async function overview(tenantId: string, userId: string): Promise<FriendsOverview> {
    const [rows, blocks] = await Promise.all([
      db.friendship.findMany({
        where: { tenantId, OR: [{ requesterUserId: userId }, { addresseeUserId: userId }] },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        select: { requesterUserId: true, addresseeUserId: true, status: true, createdAt: true, updatedAt: true },
      }),
      db.block.findMany({ where: { blockerUserId: userId }, orderBy: { createdAt: 'desc' }, select: { blockedUserId: true } }),
    ]);
    const friendAt = new Map<string, Date>();
    const incoming: Array<{ userId: string; at: Date }> = [];
    const outgoing: Array<{ userId: string; at: Date }> = [];
    for (const r of rows) {
      const mine = r.requesterUserId === userId;
      const other = mine ? r.addresseeUserId : r.requesterUserId;
      if (r.status === 'accepted') friendAt.set(other, r.updatedAt);
      else (mine ? outgoing : incoming).push({ userId: other, at: r.createdAt });
    }
    // A friend who turned activity sharing on shows the game they last played. Nothing finer than that.
    const sharing = friendAt.size
      ? await db.user.findMany({ where: { id: { in: [...friendAt.keys()] }, activityVisibility: 'friends' }, select: { id: true } })
      : [];
    const played = sharing.length
      ? await db.gameParticipation.findMany({
          where: { userId: { in: sharing.map((u) => u.id) } },
          orderBy: { lastAt: 'desc' },
          select: { userId: true, gameId: true, lastAt: true },
        })
      : [];
    const last = new Map<string, { gameId: string; at: Date }>();
    for (const p of played) if (!last.has(p.userId)) last.set(p.userId, { gameId: p.gameId, at: p.lastAt });
    return {
      friends: [...friendAt].map(([id, at]) => ({ userId: id, at, lastPlayed: last.get(id) ?? null })),
      incoming: incoming.filter((r) => !friendAt.has(r.userId)),
      outgoing: outgoing.filter((r) => !friendAt.has(r.userId)),
      blocked: blocks.map((b) => b.blockedUserId),
    };
  }

  /** How `userId` stands with each of `others`. */
  async function relations(tenantId: string, userId: string, others: readonly string[]): Promise<Map<string, RelationKind>> {
    const out = new Map<string, RelationKind>();
    if (others.length === 0) return out;
    const rows = await db.friendship.findMany({
      where: {
        tenantId,
        OR: [
          { requesterUserId: userId, addresseeUserId: { in: [...others] } },
          { addresseeUserId: userId, requesterUserId: { in: [...others] } },
        ],
      },
      select: { requesterUserId: true, addresseeUserId: true, status: true },
    });
    for (const r of rows) {
      const mine = r.requesterUserId === userId;
      const other = mine ? r.addresseeUserId : r.requesterUserId;
      if (out.get(other) === 'friend') continue;
      out.set(other, r.status === 'accepted' ? 'friend' : mine ? 'outgoing' : 'incoming');
    }
    return out;
  }

  async function friendIds(tenantId: string, userId: string): Promise<string[]> {
    const rows = await db.friendship.findMany({
      where: { tenantId, status: 'accepted', OR: [{ requesterUserId: userId }, { addresseeUserId: userId }] },
      select: { requesterUserId: true, addresseeUserId: true },
    });
    return rows.map((r) => (r.requesterUserId === userId ? r.addresseeUserId : r.requesterUserId));
  }

  /** Ask to be friends. If the other player already asked, this is the yes. */
  async function request(input: { tenantId: string; fromId: string; fromHandle: string; toId: string }): Promise<FriendRequestResult> {
    const { tenantId, fromId, toId } = input;
    return db.$transaction(async (tx) => {
      await lockPair(tx, fromId, toId);
      if (await blockedEither(tx, fromId, toId)) return 'refused';
      const rows = await tx.friendship.findMany({ where: between(tenantId, fromId, toId), select: { id: true, requesterUserId: true, status: true } });
      if (rows.some((r) => r.status === 'accepted')) return 'already_friends';
      if (rows.some((r) => r.requesterUserId === fromId)) return 'already_sent';
      const theirs = rows.find((r) => r.requesterUserId === toId);
      if (theirs) {
        if ((await friendCount(tx, tenantId, fromId)) >= FRIEND_LIMIT || (await friendCount(tx, tenantId, toId)) >= FRIEND_LIMIT) return 'too_many';
        await tx.friendship.update({ where: { id: theirs.id }, data: { status: 'accepted' } });
        await notify(tx, toId, 'friend.accepted', { from: fromId, handle: input.fromHandle });
        return 'accepted';
      }
      const target = await tx.user.findUnique({ where: { id: toId }, select: { friendRequestPolicy: true } });
      if (target?.friendRequestPolicy !== 'everyone') return 'refused';
      if ((await tx.friendship.count({ where: { tenantId, requesterUserId: fromId, status: 'pending' } })) >= PENDING_LIMIT) return 'too_many';
      await tx.friendship.create({ data: { tenantId, requesterUserId: fromId, addresseeUserId: toId } });
      await notify(tx, toId, 'friend.request', { from: fromId, handle: input.fromHandle });
      return 'sent';
    });
  }

  async function accept(input: { tenantId: string; userId: string; handle: string; fromId: string }): Promise<'ok' | 'not_found' | 'too_many'> {
    const { tenantId, userId, fromId } = input;
    return db.$transaction(async (tx) => {
      await lockPair(tx, userId, fromId);
      const pending = await tx.friendship.findFirst({
        where: { tenantId, requesterUserId: fromId, addresseeUserId: userId, status: 'pending' },
        select: { id: true },
      });
      if (!pending || (await blockedEither(tx, userId, fromId))) return 'not_found';
      if ((await friendCount(tx, tenantId, userId)) >= FRIEND_LIMIT || (await friendCount(tx, tenantId, fromId)) >= FRIEND_LIMIT) return 'too_many';
      await tx.friendship.update({ where: { id: pending.id }, data: { status: 'accepted' } });
      await notify(tx, fromId, 'friend.accepted', { from: input.userId, handle: input.handle });
      return 'ok';
    });
  }

  /** Decline or cancel a waiting request (`pending`), or stop being friends (`accepted`). */
  async function drop(tenantId: string, userId: string, otherId: string, status: 'pending' | 'accepted'): Promise<boolean> {
    return db.$transaction(async (tx) => {
      await lockPair(tx, userId, otherId);
      if (status === 'accepted') await lockBuildings(tx, userId, otherId);
      const gone = (await tx.friendship.deleteMany({ where: { ...between(tenantId, userId, otherId), status } })).count > 0;
      if (gone && status === 'accepted') await leaveBuildings(tx, userId, otherId);
      return gone;
    });
  }

  /** Block a player: the friendship, waiting requests and guild invitations between the two all end. */
  async function block(tenantId: string, userId: string, otherId: string, now: Date): Promise<void> {
    await db.$transaction(async (tx) => {
      await lockPair(tx, userId, otherId);
      await lockBuildings(tx, userId, otherId);
      await tx.block.createMany({ data: [{ blockerUserId: userId, blockedUserId: otherId }], skipDuplicates: true });
      await tx.friendship.deleteMany({ where: between(tenantId, userId, otherId) });
      await leaveBuildings(tx, userId, otherId);
      await tx.guildRequest.updateMany({
        where: { kind: 'invite', status: 'pending', OR: [{ userId, actorUserId: otherId }, { userId: otherId, actorUserId: userId }] },
        data: { status: 'cancelled', decidedAt: now },
      });
    });
  }

  async function unblock(userId: string, otherId: string): Promise<void> {
    await db.block.deleteMany({ where: { blockerUserId: userId, blockedUserId: otherId } });
  }

  /**
   * Find players of the same university by the start of their username or display name. In SQL,
   * because nobody is found under a name they did not pick and that is a pattern (`namelessRow`).
   */
  async function search(tenantId: string, userId: string, q: string, limit: number): Promise<string[]> {
    // LIKE reads % and _ as "anything": what the player typed is matched as written.
    const start = `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      SELECT u.id
      FROM "User" u
      WHERE u.id <> ${userId}
        AND u."handleKey" IS NOT NULL
        AND NOT ${namelessRow('u')}
        AND EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m."tenantId" = ${tenantId} AND m.status = 'active')
        AND (u."handleKey" LIKE ${start.toLowerCase()} OR u."displayName" ILIKE ${start})
        -- A block hides each player from the other everywhere, including here.
        AND NOT EXISTS (
          SELECT 1 FROM blocks b
          WHERE (b.blocker_user_id = u.id AND b.blocked_user_id = ${userId}) OR (b.blocker_user_id = ${userId} AND b.blocked_user_id = u.id)
        )
      ORDER BY u."handleKey" ASC
      LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  /** Everyone this player has blocked or been blocked by: each is hidden from the other. */
  async function blockedWith(userId: string): Promise<Set<string>> {
    const rows = await db.block.findMany({
      where: { OR: [{ blockerUserId: userId }, { blockedUserId: userId }] },
      select: { blockerUserId: true, blockedUserId: true },
    });
    return new Set(rows.map((r) => (r.blockerUserId === userId ? r.blockedUserId : r.blockerUserId)));
  }

  return {
    overview, waiting, relations, friendIds, request, accept, drop, block, unblock, search, blockedWith,
    blockedEither: (a: string, b: string) => blockedEither(db, a, b),
    areFriends: (tenantId: string, a: string, b: string) => areFriends(db, tenantId, a, b),
  };
}
