// @quad/db — notifications, achievements, and the per-player numbers achievements are judged on.
import type { Conn, Db } from './shared.js';
import { applyLedger, grantItem } from './economy.js';

export interface NotificationRow {
  readonly id: string;
  readonly type: string;
  readonly data: unknown;
  readonly read: boolean;
  readonly createdAt: Date;
}

/** Everything an achievement rule may look at. All of it is real activity read from source tables. */
export interface PlayerStats {
  readonly placements: number;
  readonly surviving: number;
  readonly quadDays: number;
  readonly pioneer: boolean;
  readonly friends: number;
  readonly inGuild: boolean;
  readonly guildOwner: boolean;
  readonly guildSize: number;
  readonly referrals: number;
  readonly gameInvites: number;
  readonly itemsOwned: number;
  readonly purchases: number;
  readonly itemsPublished: number;
  readonly eventsEntered: number;
  readonly eventWins: number;
  readonly onboarded: boolean;
  readonly tutorials: number;
  readonly gamesPlayed: number;
  readonly lifetimeTickets: number;
}

/** Queue an in-app notification. `data` carries public display fields only (names, counts). */
export async function notify(conn: Conn, userId: string, type: string, data: Record<string, unknown>): Promise<void> {
  await conn.notification.create({ data: { userId, type, data: data as object } });
}

export function progress(db: Db) {
  async function notifications(userId: string, limit: number): Promise<{ items: readonly NotificationRow[]; unread: number }> {
    const [rows, unread] = await Promise.all([
      db.notification.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: Math.max(1, Math.min(limit, 100)),
        select: { id: true, type: true, data: true, readAt: true, createdAt: true },
      }),
      db.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items: rows.map((r) => ({ id: r.id, type: r.type, data: r.data, read: r.readAt !== null, createdAt: r.createdAt })), unread };
  }

  async function unreadCount(userId: string): Promise<number> {
    return db.notification.count({ where: { userId, readAt: null } });
  }

  /** Mark some (or, with no ids, all) of a player's own notifications read. */
  async function markRead(userId: string, now: Date, ids?: readonly string[]): Promise<void> {
    await db.notification.updateMany({
      where: { userId, readAt: null, ...(ids ? { id: { in: [...ids] } } : {}) },
      data: { readAt: now },
    });
  }

  /** Whether a notification of this type, with these exact fields, reached a player since `since`. */
  async function notifiedSince(userId: string, type: string, match: Record<string, string>, since: Date): Promise<boolean> {
    const n = await db.notification.count({
      where: { userId, type, createdAt: { gte: since }, AND: Object.entries(match).map(([key, value]) => ({ data: { path: [key], equals: value } })) },
    });
    return n > 0;
  }

  /**
   * A game reports that a player played: `score` points today, in this season (`instanceId`) of the
   * game. Two single statements, each atomic, so reports that land together add up and never collide.
   */
  async function played(input: { tenantId: string; userId: string; gameId: string; instanceId: string; score: number; now: Date }): Promise<void> {
    const day = input.now.toISOString().slice(0, 10); // the UTC day, as the scores tables count it
    await db.$transaction([
      db.$executeRaw`
        INSERT INTO game_participation (user_id, game_id, instance_id, tenant_id, first_at, last_at)
        VALUES (${input.userId}, ${input.gameId}, ${input.instanceId}, ${input.tenantId}, ${input.now}, ${input.now})
        ON CONFLICT (user_id, game_id, instance_id) DO UPDATE SET last_at = EXCLUDED.last_at`,
      db.$executeRaw`
        INSERT INTO game_days (user_id, game_id, day, tenant_id, score)
        VALUES (${input.userId}, ${input.gameId}, ${day}::date, ${input.tenantId}, ${input.score})
        ON CONFLICT (user_id, game_id, day) DO UPDATE SET score = game_days.score + EXCLUDED.score`,
    ]);
  }

  /** The games a player has taken part in: first and last time, how many seasons and how many days. */
  async function gamesPlayed(userId: string): Promise<Array<{ gameId: string; firstAt: Date; lastAt: Date; seasons: number; days: number }>> {
    const [seasons, days] = await Promise.all([
      db.gameParticipation.groupBy({ by: ['gameId'], where: { userId }, _min: { firstAt: true }, _max: { lastAt: true }, _count: { _all: true } }),
      db.gameDay.groupBy({ by: ['gameId'], where: { userId }, _count: { _all: true } }),
    ]);
    const dayCount = new Map(days.map((d) => [d.gameId, d._count._all]));
    return seasons.flatMap((s) =>
      s._min.firstAt && s._max.lastAt
        ? [{ gameId: s.gameId, firstAt: s._min.firstAt, lastAt: s._max.lastAt, seasons: s._count._all, days: dayCount.get(s.gameId) ?? 0 }]
        : [],
    );
  }

  async function unlocked(userId: string): Promise<ReadonlyMap<string, Date>> {
    const rows = await db.userAchievement.findMany({ where: { userId }, select: { achievementId: true, unlockedAt: true } });
    return new Map(rows.map((r) => [r.achievementId, r.unlockedAt]));
  }

  /**
   * Unlock an achievement exactly once and pay its reward in the same transaction. The primary key
   * (user, achievement) decides who wins a race; the loser changes nothing.
   */
  async function unlock(input: {
    readonly userId: string;
    readonly achievementId: string;
    readonly name: string;
    readonly tickets: number;
    readonly itemId?: string;
  }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const created = await tx.userAchievement.createMany({
        data: [{ userId: input.userId, achievementId: input.achievementId }],
        skipDuplicates: true,
      });
      if (created.count === 0) return false;
      if (input.tickets > 0) {
        await applyLedger(tx, {
          userId: input.userId,
          delta: input.tickets,
          kind: 'achievement',
          idempotencyKey: `ach:${input.achievementId}`,
          refType: 'achievement',
          refId: input.achievementId,
          memo: input.name,
        });
      }
      if (input.itemId) await grantItem(tx, input.userId, input.itemId, 'reward', input.achievementId);
      await notify(tx, input.userId, 'achievement', { id: input.achievementId, name: input.name, tickets: input.tickets });
      return true;
    });
  }

  async function stats(tenantId: string, userId: string): Promise<PlayerStats> {
    const [placements, surviving, days, firstCanvas, friends, member, referrals, gameInvites, owned, purchases, published, entered, wins, user, tutorials, games, wallet] =
      await Promise.all([
        db.pixelEvent.count({ where: { tenantId, actorUserId: userId, type: 'PixelPlaced' } }),
        db.pixel.count({ where: { tenantId, ownerUserId: userId } }),
        db.$queryRaw<Array<{ days: number }>>`
          SELECT count(DISTINCT date_trunc('day', created_at))::int AS days FROM pixel_events
          WHERE tenant_id = ${tenantId} AND user_id = ${userId} AND type = 'PixelPlaced'`,
        db.canvas.findFirst({ where: { tenantId }, orderBy: { createdAt: 'asc' }, select: { id: true } }),
        db.friendship.count({ where: { tenantId, status: 'accepted', OR: [{ requesterUserId: userId }, { addresseeUserId: userId }] } }),
        db.guildMember.findUnique({
          where: { tenantId_userId: { tenantId, userId } },
          select: { role: true, guild: { select: { status: true, _count: { select: { roster: true } } } } },
        }),
        db.platformReferral.count({ where: { referrerUserId: userId, status: 'qualified' } }),
        db.gameReferral.count({ where: { referrerUserId: userId, status: 'qualified' } }),
        db.inventoryItem.count({ where: { userId } }),
        db.inventoryItem.count({ where: { userId, source: 'purchase' } }),
        db.item.count({ where: { creatorUserId: userId, source: 'community', status: 'active' } }),
        db.eventEntry.count({ where: { registeredByUserId: userId, status: { in: ['registered', 'forfeit'] } } }),
        db.eventEntry.count({ where: { userId, rank: 1, status: 'registered', event: { status: 'completed' } } }),
        db.user.findUnique({ where: { id: userId }, select: { onboardedAt: true } }),
        db.tutorialCompletion.count({ where: { userId } }),
        db.gameParticipation.groupBy({ by: ['gameId'], where: { userId } }),
        db.wallet.findUnique({ where: { userId }, select: { lifetimeEarned: true } }),
      ]);
    const pioneer = firstCanvas
      ? (await db.pixelEvent.findFirst({ where: { canvasId: firstCanvas.id, actorUserId: userId, type: 'PixelPlaced' }, select: { id: true } })) !== null
      : false;
    const inGuild = member !== null && member.guild.status === 'active';
    return {
      placements,
      surviving,
      quadDays: Number(days[0]?.days ?? 0),
      pioneer,
      friends,
      inGuild,
      guildOwner: inGuild && member.role === 'owner',
      guildSize: inGuild ? member.guild._count.roster : 0,
      referrals,
      gameInvites,
      itemsOwned: owned,
      purchases,
      itemsPublished: published,
      eventsEntered: entered,
      eventWins: wins,
      onboarded: user?.onboardedAt != null,
      tutorials,
      gamesPlayed: games.length,
      lifetimeTickets: wallet?.lifetimeEarned ?? 0,
    };
  }

  /** How many players of a university hold each achievement (for "x% of players" rarity). */
  async function unlockCounts(tenantId: string): Promise<ReadonlyMap<string, number>> {
    const rows = await db.$queryRaw<Array<{ achievement_id: string; n: number }>>`
      SELECT ua.achievement_id, count(*)::int AS n FROM user_achievements ua
      JOIN "Membership" m ON m."userId" = ua.user_id AND m."tenantId" = ${tenantId} AND m.status = 'active'
      GROUP BY 1`;
    return new Map(rows.map((r) => [r.achievement_id, Number(r.n)]));
  }

  return {
    notify: (userId: string, type: string, data: Record<string, unknown>) => notify(db, userId, type, data),
    notifications, unreadCount, markRead, notifiedSince, played, gamesPlayed, unlocked, unlock, stats, unlockCounts,
  };
}
