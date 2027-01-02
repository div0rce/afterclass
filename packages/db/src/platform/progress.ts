// @quad/db — notifications, achievements, and the per-player numbers achievements are judged on.
import type { Conn, Db } from './shared.js';
import { ROSTERS } from './shared.js';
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
  /** Days with at least one pixel placed, and the longest run of such days in a row (UTC days). */
  readonly quadDays: number;
  readonly quadStreak: number;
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
  /** The best Squirrels rating of this season or the last one played. 0: never played. */
  readonly squirrelsPeak: number;
}

/** Queue an in-app notification. `data` carries public display fields only (names, counts). */
export async function notify(conn: Conn, userId: string, type: string, data: Record<string, unknown>): Promise<void> {
  await conn.notification.create({ data: { userId, type, data: data as object } });
}

/** The UTC day, as the scores tables count it. */
const utcDay = (at: Date): string => at.toISOString().slice(0, 10);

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
   * game, on the campus day `localDay` (YYYY-MM-DD, the campus clock). Single statements, each
   * atomic, so reports that land together add up and never collide.
   */
  async function played(input: { tenantId: string; userId: string; gameId: string; instanceId: string; score: number; now: Date; localDay: string }): Promise<void> {
    await db.$transaction([
      db.$executeRaw`
        INSERT INTO game_participation (user_id, game_id, instance_id, tenant_id, first_at, last_at, score)
        VALUES (${input.userId}, ${input.gameId}, ${input.instanceId}, ${input.tenantId}, ${input.now}, ${input.now}, ${input.score})
        ON CONFLICT (user_id, game_id, instance_id) DO UPDATE SET last_at = EXCLUDED.last_at, score = game_participation.score + EXCLUDED.score`,
      db.$executeRaw`
        INSERT INTO game_days (user_id, game_id, day, tenant_id, score)
        VALUES (${input.userId}, ${input.gameId}, ${utcDay(input.now)}::date, ${input.tenantId}, ${input.score})
        ON CONFLICT (user_id, game_id, day) DO UPDATE SET score = game_days.score + EXCLUDED.score`,
      // The same points on the campus day: what weekly boards read (docs/LEADERBOARDS.md "Windows").
      db.$executeRaw`
        INSERT INTO campus_days (user_id, game_id, day, tenant_id, score)
        VALUES (${input.userId}, ${input.gameId}, ${input.localDay}::date, ${input.tenantId}, ${input.score})
        ON CONFLICT (user_id, game_id, day) DO UPDATE SET score = campus_days.score + EXCLUDED.score`,
      db.$executeRaw`
        INSERT INTO active_days (tenant_id, day, user_id, first_at, last_at)
        VALUES (${input.tenantId}, ${input.localDay}::date, ${input.userId}, ${input.now}, ${input.now})
        ON CONFLICT (tenant_id, day, user_id) DO UPDATE
        SET first_at = LEAST(active_days.first_at, EXCLUDED.first_at), last_at = GREATEST(active_days.last_at, EXCLUDED.last_at)`,
    ]);
  }

  /** A player's points in one game: on the UTC day of `at`, and ever. A few rows by primary key. */
  async function playTotals(userId: string, gameId: string, at: Date): Promise<{ today: number; total: number }> {
    const rows = await db.$queryRaw<Array<{ today: number; total: number }>>`
      SELECT coalesce(sum(score) FILTER (WHERE day = ${utcDay(at)}::date), 0)::int AS today, coalesce(sum(score), 0)::int AS total
      FROM game_days WHERE user_id = ${userId} AND game_id = ${gameId}`;
    return { today: Number(rows[0]?.today ?? 0), total: Number(rows[0]?.total ?? 0) };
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
      // A reward item the catalog does not have yet must not undo the unlock: `grantOwed` hands it
      // over once it exists.
      if (input.itemId && (await tx.item.findUnique({ where: { id: input.itemId }, select: { id: true } }))) {
        await grantItem(tx, input.userId, input.itemId, 'reward', input.achievementId);
      }
      await notify(tx, input.userId, 'achievement', { id: input.achievementId, name: input.name, tickets: input.tickets });
      return true;
    });
  }

  /**
   * Hand over reward items a player earned before the catalog had them. `owed` lists achievements
   * the player holds; an inventory row is permanent and unique per item, so this grants each once.
   */
  async function grantOwed(userId: string, owed: ReadonlyArray<{ readonly achievementId: string; readonly itemId: string }>): Promise<void> {
    if (owed.length === 0) return;
    const missing = await db.item.findMany({ where: { id: { in: owed.map((o) => o.itemId) }, owners: { none: { userId } } }, select: { id: true } });
    for (const { id } of missing) {
      const from = owed.find((o) => o.itemId === id);
      if (from) await grantItem(db, userId, id, 'reward', from.achievementId);
    }
  }

  async function stats(tenantId: string, userId: string): Promise<PlayerStats> {
    const [placements, surviving, days, firstCanvas, friends, member, referrals, gameInvites, owned, purchases, published, events, user, tutorials, games, wallet, squirrels] =
      await Promise.all([
        db.pixelEvent.count({ where: { tenantId, actorUserId: userId, type: 'PixelPlaced', burstOf: null } }),
        db.pixel.count({ where: { tenantId, ownerUserId: userId } }),
        // Days played and the longest run of consecutive days, from the day tally (a few rows by
        // primary key). A run is the days that share `day - row_number()`.
        db.$queryRaw<Array<{ days: number; streak: number }>>`
          SELECT count(*)::int AS days, coalesce(max(run), 0)::int AS streak FROM (
            SELECT count(*) OVER (PARTITION BY grp) AS run FROM (
              SELECT day - (row_number() OVER (ORDER BY day))::int AS grp FROM game_days
              WHERE user_id = ${userId} AND game_id = 'quad' AND tenant_id = ${tenantId} AND score > 0
            ) d
          ) r`,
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
        // A guild entry counts for every player its roster put in the event, as its prizes do; leaving
        // the guild after registration closed changes nothing.
        db.$queryRaw<Array<{ entered: number; wins: number }>>`
          SELECT count(*)::int AS entered,
            (count(*) FILTER (WHERE e.status = 'registered' AND e.rank = 1 AND ev.status = 'completed' AND (e.user_id = ${userId} OR r.user_id IS NOT NULL)))::int AS wins
          FROM event_entries e JOIN events ev ON ev.id = e.event_id
          LEFT JOIN ${ROSTERS} r ON r.entry_id = e.id AND r.user_id = ${userId}
          WHERE e.status IN ('registered', 'forfeit') AND (e.registered_by_user_id = ${userId} OR e.user_id = ${userId} OR r.user_id IS NOT NULL)`,
        db.user.findUnique({ where: { id: userId }, select: { onboardedAt: true } }),
        db.tutorialCompletion.count({ where: { userId } }),
        db.gameParticipation.groupBy({ by: ['gameId'], where: { userId } }),
        db.wallet.findUnique({ where: { userId }, select: { lifetimeEarned: true } }),
        db.duelRating.findUnique({ where: { userId_game: { userId, game: 'squirrels' } }, select: { peak: true, lastPeak: true } }),
      ]);
    const pioneer = firstCanvas
      ? (await db.pixelEvent.findFirst({ where: { canvasId: firstCanvas.id, actorUserId: userId, type: 'PixelPlaced' }, select: { id: true } })) !== null
      : false;
    const inGuild = member !== null && member.guild.status === 'active';
    return {
      placements,
      surviving,
      quadDays: Number(days[0]?.days ?? 0),
      quadStreak: Number(days[0]?.streak ?? 0),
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
      eventsEntered: Number(events[0]?.entered ?? 0),
      eventWins: Number(events[0]?.wins ?? 0),
      onboarded: user?.onboardedAt != null,
      tutorials,
      gamesPlayed: games.length,
      lifetimeTickets: wallet?.lifetimeEarned ?? 0,
      squirrelsPeak: squirrels ? Math.max(squirrels.peak, squirrels.lastPeak ?? 0) : 0,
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

  /** Active players of a university: what "held by x% of players" is a share of. Load-test accounts are not players. */
  async function activePlayers(tenantId: string): Promise<number> {
    return db.membership.count({ where: { tenantId, status: 'active', user: { isSynthetic: false } } });
  }

  return {
    notify: (userId: string, type: string, data: Record<string, unknown>) => notify(db, userId, type, data),
    notifications, unreadCount, markRead, notifiedSince, played, playTotals, gamesPlayed, unlocked, unlock, grantOwed, stats, unlockCounts, activePlayers,
  };
}
