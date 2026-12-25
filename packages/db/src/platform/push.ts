// @quad/db — push subscriptions (docs/NOTIFICATIONS.md §14): the browsers a player turned push on in,
// and the one push a player may be sent on a campus day. Off means the rows are gone.
import { Prisma } from '../generated/prisma/client.js';
import type { Db } from './shared.js';

/** A settled game whose player has push on and has not been told yet. */
export interface PushDue {
  readonly userId: string;
  readonly score: number;
  readonly finishedAt: Date;
  readonly playedToday: boolean;
  /** When the first of the player's browsers that still has push on turned it on. */
  readonly onSince: Date;
}

export interface PushTarget {
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export function push(db: Db) {
  /**
   * Keep the subscription a browser made, for this account. An address already stored moves to the
   * account that sent it (a shared phone signs in as someone else). At most `max` per account: the
   * ones added longest ago go. True when the account had none before, so "turned on" is counted once.
   */
  async function subscribe(input: { userId: string; endpoint: string; p256dh: string; auth: string; max: number; now: Date }): Promise<boolean> {
    const { userId, endpoint, p256dh, auth, max, now } = input;
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`push:${userId}`}))`;
      // A deleted account takes no subscription (a request that began before the deletion ends here).
      if ((await tx.user.count({ where: { id: userId, status: { not: 'deleted' } } })) === 0) return false;
      const before = await tx.pushSubscription.count({ where: { userId } });
      await tx.pushSubscription.upsert({ where: { endpoint }, create: { userId, endpoint, p256dh, auth, createdAt: now }, update: { userId, p256dh, auth, createdAt: now } });
      const extra = await tx.pushSubscription.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: max, select: { id: true } });
      if (extra.length > 0) await tx.pushSubscription.deleteMany({ where: { id: { in: extra.map((r) => r.id) } } });
      return before === 0;
    });
  }

  /** Turn push off for an account, on every device. The number of browsers it was on. */
  async function off(userId: string): Promise<number> {
    return (await db.pushSubscription.deleteMany({ where: { userId } })).count;
  }

  async function isOn(userId: string): Promise<boolean> {
    return (await db.pushSubscription.count({ where: { userId } })) > 0;
  }

  /** The account has finished a daily game, on any day: it has seen a result. */
  async function earned(userId: string): Promise<boolean> {
    return (await db.dailyRun.findFirst({ where: { userId, finishedAt: { not: null } }, select: { id: true } })) !== null;
  }

  function targets(userId: string): Promise<PushTarget[]> {
    return db.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  }

  /**
   * Take a player's one push for a campus day. False when it was already taken, so a pass that runs
   * again (or on another server) sends nothing twice, and a second kind of push the same day sends nothing.
   */
  async function take(userId: string, day: string, kind: string, now: Date): Promise<boolean> {
    try {
      await db.pushSend.create({ data: { userId, day, kind, createdAt: now } });
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
      throw err;
    }
  }

  async function delivered(id: string, now: Date): Promise<void> {
    await db.pushSubscription.updateMany({ where: { id }, data: { sentAt: now } });
  }

  /** The push service said this browser is gone (unsubscribed, or the app was removed): forget it. */
  async function forget(id: string): Promise<void> {
    await db.pushSubscription.deleteMany({ where: { id } });
  }

  /**
   * The counted players of a settled campus day who have push on and have not had `today`'s push:
   * who may still be told how `day` went. `playedToday`: they have already started today's game.
   */
  function untold(tenantId: string, day: string, today: string): Promise<PushDue[]> {
    return db.$queryRaw<PushDue[]>`
      SELECT r.user_id AS "userId", r.settled AS score, r.finished_at AS "finishedAt",
        (SELECT min(s.created_at) FROM push_subscriptions s WHERE s.user_id = r.user_id) AS "onSince",
        EXISTS (SELECT 1 FROM daily_runs t WHERE t.tenant_id = r.tenant_id AND t.day = ${today}::date AND t.user_id = r.user_id) AS "playedToday"
      FROM daily_runs r JOIN "User" u ON u.id = r.user_id AND NOT u."isSynthetic"
      WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date AND r.settled IS NOT NULL AND r.finished_at IS NOT NULL
        AND EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.user_id = r.user_id)
        AND NOT EXISTS (SELECT 1 FROM push_sends p WHERE p.user_id = r.user_id AND p.day = ${today})
      ORDER BY r.finished_at, r.id`;
  }

  /** One browser leaves the account (its owner signed out there): its row goes, the others stay. */
  async function leave(userId: string, endpoint: string): Promise<number> {
    return (await db.pushSubscription.deleteMany({ where: { userId, endpoint } })).count;
  }

  /** This browser's subscription is one the account still has. */
  async function has(userId: string, endpoint: string): Promise<boolean> {
    return (await db.pushSubscription.count({ where: { userId, endpoint } })) > 0;
  }

  /** Sends older than `before` are of no more use: the cap they kept is a day's. */
  async function prune(before: Date): Promise<number> {
    return (await db.pushSend.deleteMany({ where: { createdAt: { lt: before } } })).count;
  }

  return { subscribe, off, isOn, earned, targets, take, delivered, forget, leave, has, untold, prune };
}
