// @quad/db — the feed (docs/FEED.md): the events a campus may read about, and each player's feed
// settings. Every read names the campus. A reader never gets an event about a load-test account, a
// player who asked to be hidden, an account that is not active, or anyone they have a block with.
import { Prisma } from '../generated/prisma/client.js';
import type { Db } from './shared.js';

export interface FeedEventRow {
  readonly id: string;
  readonly kind: string;
  readonly actorUserId: string;
  readonly subjectUserId: string | null;
  readonly ref: string;
  readonly round: number | null;
  readonly at: Date;
}

export interface NewFeedEvent {
  readonly tenantId: string;
  readonly kind: string;
  readonly actorUserId: string;
  readonly subjectUserId?: string | null;
  readonly ref: string;
  readonly round?: number | null;
  readonly at: Date;
}

/** A person an event may name: a real, active account with a handle that has not asked to be hidden. */
const nameable = (column: string): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM "User" u WHERE u.id = ${Prisma.raw(column)} AND NOT u."isSynthetic" AND u.status = 'active' AND u."publicHandle" IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM feed_prefs p WHERE p.user_id = u.id AND p.hidden))`;

export function feed(db: Db) {
  /** Record that something happened. False when this event was already recorded. */
  async function add(event: NewFeedEvent): Promise<boolean> {
    const made = await db.feedEvent.createMany({
      data: [{ tenantId: event.tenantId, kind: event.kind, actorUserId: event.actorUserId, subjectUserId: event.subjectUserId ?? null, ref: event.ref, round: event.round ?? null, at: event.at }],
      skipDuplicates: true,
    });
    return made.count === 1;
  }

  /**
   * A campus's events that became visible in (since, until], newest first, that `readerId` may see. `limit` bounds the
   * read; the catch-up folds and ranks what comes back.
   */
  function recent(input: { tenantId: string; since: Date; until: Date; readerId: string | null; limit: number; dropDelayMs?: number }): Promise<FeedEventRow[]> {
    const { tenantId, since, until, readerId, limit } = input;
    // A claimed drop counts from when it may be shown, so one claimed just before a reader caught up is not lost to them.
    const visible = Prisma.sql`(e.at + CASE WHEN e.kind = 'drop.claimed' THEN ${input.dropDelayMs ?? 0} * INTERVAL '1 millisecond' ELSE INTERVAL '0' END)`;
    const unblocked = readerId === null
      ? Prisma.sql`TRUE`
      : Prisma.sql`NOT EXISTS (
          SELECT 1 FROM blocks b
          WHERE (b.blocker_user_id = ${readerId} AND b.blocked_user_id IN (e.actor_user_id, e.subject_user_id))
             OR (b.blocked_user_id = ${readerId} AND b.blocker_user_id IN (e.actor_user_id, e.subject_user_id)))`;
    return db.$queryRaw<FeedEventRow[]>`
      SELECT e.id, e.kind, e.actor_user_id AS "actorUserId", e.subject_user_id AS "subjectUserId", e.ref, e.round, e.at
      FROM feed_events e
      WHERE e.tenant_id = ${tenantId} AND ${visible} > ${since} AND ${visible} <= ${until}
        AND ${nameable('e.actor_user_id')}
        AND (e.subject_user_id IS NULL OR ${nameable('e.subject_user_id')})
        AND ${unblocked}
      ORDER BY e.at DESC, e.id ASC
      LIMIT ${limit}`;
  }

  /** The players in the reader's guilds, the reader left out. */
  async function crewOf(userId: string): Promise<string[]> {
    const rows = await db.$queryRaw<{ user_id: string }[]>`
      SELECT DISTINCT m.user_id FROM guild_members m
      WHERE m.user_id <> ${userId} AND m.guild_id IN (SELECT g.guild_id FROM guild_members g WHERE g.user_id = ${userId})`;
    return rows.map((r) => r.user_id);
  }

  async function prefs(userId: string): Promise<{ seenAt: Date | null; hidden: boolean }> {
    const row = await db.feedPref.findUnique({ where: { userId }, select: { seenAt: true, hidden: true } });
    return row ?? { seenAt: null, hidden: false };
  }

  /** The reader reached the end of a catch-up that covered up to `until`. It never moves back. */
  async function seen(userId: string, until: Date, now: Date): Promise<void> {
    await db.$executeRaw`
      INSERT INTO feed_prefs (user_id, seen_at, hidden, updated_at) VALUES (${userId}, ${until}, false, ${now})
      ON CONFLICT (user_id) DO UPDATE SET seen_at = GREATEST(COALESCE(feed_prefs.seen_at, EXCLUDED.seen_at), EXCLUDED.seen_at), updated_at = EXCLUDED.updated_at`;
  }

  async function setHidden(userId: string, hidden: boolean): Promise<void> {
    await db.feedPref.upsert({ where: { userId }, create: { userId, hidden }, update: { hidden } });
  }

  return { add, recent, crewOf, prefs, seen, setHidden };
}

export type FeedRepository = ReturnType<typeof feed>;
