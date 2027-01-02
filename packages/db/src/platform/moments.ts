// @quad/db — playable moments (docs/MOMENTS.md): what finished games left for the next player, and
// each player's one try at one of them. A game offers a moment after committing its own result; the
// one read here decides who may be shown it, so no game filters players itself.
import { Prisma } from '../generated/prisma/client.js';
import { realPlayer, rolledBackPlacementIds, type Db } from './shared.js';

export interface MomentRow {
  readonly id: string;
  readonly tenantId: string;
  readonly game: string;
  readonly type: string;
  readonly ownerUserId: string;
  readonly about: string;
  readonly facts: unknown;
  readonly play: unknown;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

/** A moment with its decided tries by counted players. */
export interface OpenMomentRow extends MomentRow {
  readonly tried: number;
  readonly beat: number;
}

export interface MomentTryRow {
  readonly momentId: string;
  readonly userId: string;
  readonly outcome: string;
  readonly at: Date;
  readonly settledAt: Date | null;
}

const ROW = Prisma.sql`m.id, m.tenant_id AS "tenantId", m.game, m.type, m.owner_user_id AS "ownerUserId", m.about, m.facts, m.play, m.created_at AS "createdAt", m.expires_at AS "expiresAt"`;
/** Longer than any try takes to judge. */
const JUDGING_MS = 60_000;
const MOMENT_SELECT = { id: true, tenantId: true, game: true, type: true, ownerUserId: true, about: true, facts: true, play: true, createdAt: true, expiresAt: true } as const;
/** Decided tries by counted players. */
const TALLY = Prisma.sql`
  (SELECT COUNT(*)::int FROM moment_tries t WHERE t.moment_id = m.id AND t.outcome <> 'open' AND ${realPlayer('t.user_id')}) AS tried,
  (SELECT COUNT(*)::int FROM moment_tries t WHERE t.moment_id = m.id AND t.outcome = 'beat' AND ${realPlayer('t.user_id')}) AS beat`;

export function moments(db: Db) {
  /**
   * Store what a game offers, or bring it up to date: the same game, type, owner and `about` is one
   * moment however often it is offered. Offering it again brings back one that had ended.
   */
  async function offer(input: { tenantId: string; game: string; type: string; ownerUserId: string; about: string; facts: object; play: object; expiresAt: Date }): Promise<string> {
    const { tenantId, game, type, ownerUserId, about } = input;
    const row = await db.moment.upsert({
      where: { tenantId_game_type_ownerUserId_about: { tenantId, game, type, ownerUserId, about } },
      create: { tenantId, game, type, ownerUserId, about, facts: input.facts, play: input.play, expiresAt: input.expiresAt },
      update: { facts: input.facts, play: input.play, expiresAt: input.expiresAt, endedAt: null },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * End moments whose subject is gone. Narrowed by owner, by `about`, or by both; `keepAbout` and
   * `keepOwner` spare the one that replaces them. Tries already decided stay as they were.
   */
  async function end(input: { tenantId: string; game: string; type: string; ownerUserId?: string; about?: string; keepAbout?: string; keepOwner?: string; now: Date }): Promise<number> {
    const done = await db.moment.updateMany({
      where: {
        tenantId: input.tenantId, game: input.game, type: input.type, endedAt: null,
        ...(input.ownerUserId !== undefined ? { ownerUserId: input.ownerUserId } : {}),
        ...(input.about !== undefined ? { about: input.about } : {}),
        ...(input.keepAbout !== undefined ? { NOT: { about: input.keepAbout } } : {}),
        ...(input.keepOwner !== undefined ? { NOT: { ownerUserId: input.keepOwner } } : {}),
      },
      data: { endedAt: input.now },
    });
    return done.count;
  }

  /**
   * The moments a reader may be shown now (docs/MOMENTS.md §4): alive, on their campus, somebody
   * else's, and not tried by them. The owner is a real, active, named player of this campus who has
   * not turned on "Hide me from the feed" and has not said they are under 18, and there is no block
   * between the two, either way. `id` narrows it to one, for a try. `limit` is for each game's moments
   * of one type, so a game many players finish never crowds out the others.
   */
  function open(input: { tenantId: string; readerId: string; now: Date; limit: number; id?: string }): Promise<OpenMomentRow[]> {
    const { tenantId, readerId, now } = input;
    return db.$queryRaw<OpenMomentRow[]>`
      WITH shown AS (
      SELECT m.id, ROW_NUMBER() OVER (PARTITION BY m.game, m.type ORDER BY m.created_at DESC, m.id DESC) AS nth
      FROM moments m
      JOIN "User" u ON u.id = m.owner_user_id
      WHERE m.tenant_id = ${tenantId} AND m.ended_at IS NULL AND m.expires_at > ${now} AND m.owner_user_id <> ${readerId}
        ${input.id !== undefined ? Prisma.sql`AND m.id = ${input.id}` : Prisma.empty}
        AND NOT u."isSynthetic" AND u.status = 'active' AND u."publicHandle" IS NOT NULL AND u."minorSaidAt" IS NULL
        AND EXISTS (SELECT 1 FROM "Membership" ms WHERE ms."userId" = u.id AND ms."tenantId" = ${tenantId} AND ms.status = 'active')
        AND NOT EXISTS (SELECT 1 FROM feed_prefs f WHERE f.user_id = u.id AND f.hidden)
        AND NOT EXISTS (
          SELECT 1 FROM blocks b
          WHERE (b.blocker_user_id = ${readerId} AND b.blocked_user_id = m.owner_user_id) OR (b.blocked_user_id = ${readerId} AND b.blocker_user_id = m.owner_user_id))
        AND NOT EXISTS (SELECT 1 FROM moment_tries t WHERE t.moment_id = m.id AND t.user_id = ${readerId})
      )
      SELECT ${ROW}, ${TALLY}
      FROM shown JOIN moments m ON m.id = shown.id
      WHERE shown.nth <= ${input.limit}
      ORDER BY m.created_at DESC, m.id DESC`;
  }

  /** One moment by its id, over or not. Who may see it was settled when it was handed out. */
  function one(id: string): Promise<MomentRow | null> {
    return db.moment.findUnique({ where: { id }, select: MOMENT_SELECT });
  }

  /** Of these moments, how many of these players tried each and did not beat it. A moment one of them did beat is left out. */
  async function missedAmong(momentIds: readonly string[], userIds: readonly string[]): Promise<Map<string, number>> {
    if (momentIds.length === 0 || userIds.length === 0) return new Map();
    const rows = await db.momentTry.groupBy({
      by: ['momentId', 'outcome'], where: { momentId: { in: [...momentIds] }, userId: { in: [...userIds] }, outcome: { not: 'open' }, user: { isSynthetic: false } }, _count: { _all: true },
    });
    const beaten = new Set(rows.filter((r) => r.outcome === 'beat').map((r) => r.momentId));
    const out = new Map<string, number>();
    for (const r of rows) if (!beaten.has(r.momentId)) out.set(r.momentId, (out.get(r.momentId) ?? 0) + r._count._all);
    return out;
  }

  /** Decided tries on one moment, by counted players. */
  async function tally(momentId: string): Promise<{ tried: number; beat: number }> {
    const rows = await db.$queryRaw<Array<{ tried: number; beat: number }>>`SELECT ${TALLY} FROM moments m WHERE m.id = ${momentId}`;
    return rows[0] ?? { tried: 0, beat: 0 };
  }

  /** Record a player's try. False when they had already tried this moment: a player tries a moment once. */
  async function tryOnce(input: { momentId: string; userId: string; outcome: string; now: Date }): Promise<boolean> {
    const made = await db.momentTry.createMany({
      data: [{ momentId: input.momentId, userId: input.userId, outcome: input.outcome, at: input.now, settledAt: input.outcome === 'open' ? null : input.now }],
      skipDuplicates: true,
    });
    return made.count === 1;
  }

  /** Give back a try that was taken and then could not be played. Only an open one. */
  async function untry(input: { momentId: string; userId: string }): Promise<void> {
    await db.momentTry.deleteMany({ where: { momentId: input.momentId, userId: input.userId, outcome: 'open' } });
  }

  /** Decide a try that was open. False when it was not open: a try is decided once. */
  async function settle(input: { momentId: string; userId: string; outcome: string; now: Date }): Promise<boolean> {
    const done = await db.momentTry.updateMany({ where: { momentId: input.momentId, userId: input.userId, outcome: 'open' }, data: { outcome: input.outcome, settledAt: input.now } });
    return done.count === 1;
  }

  /** A player's tries that are still open, with their moments, for one game. */
  async function openTries(input: { userId: string; game: string; about?: string }): Promise<Array<{ at: Date; moment: MomentRow }>> {
    const rows = await db.momentTry.findMany({
      where: { userId: input.userId, outcome: 'open', moment: { game: input.game, ...(input.about !== undefined ? { about: input.about } : {}) } },
      select: { at: true, moment: { select: MOMENT_SELECT } },
      orderBy: { at: 'asc' },
    });
    return rows;
  }

  /** Open tries at one game's moments of one type, taken at or before `takenBy`, the oldest first: the ones whose own time is up. */
  function openTriesFrom(input: { game: string; type: string; takenBy: Date; limit: number }): Promise<Array<{ userId: string; at: Date; moment: MomentRow }>> {
    return db.momentTry.findMany({
      where: { outcome: 'open', at: { lte: input.takenBy }, moment: { game: input.game, type: input.type } },
      select: { userId: true, at: true, moment: { select: MOMENT_SELECT } },
      orderBy: { at: 'asc' }, take: input.limit,
    });
  }

  /**
   * The timed pass: an open try on a moment that is over was not done in time. `except` are the kinds
   * ("quad/turf") whose tries run on their own clock and are looked at before they are closed (`openTriesFrom`).
   * A try taken in the last minute is left for the next pass: it can be one being judged right now,
   * and beating a run ends its moment before the try is stored as beaten. Returns how many were closed.
   */
  async function lapse(now: Date, except: readonly string[] = []): Promise<number> {
    return db.$executeRaw`
      UPDATE moment_tries t SET outcome = 'missed', settled_at = ${now}
      FROM moments m WHERE m.id = t.moment_id AND t.outcome = 'open' AND t.at <= ${new Date(now.getTime() - JUDGING_MS)} AND (m.expires_at <= ${now} OR m.ended_at IS NOT NULL)
        AND (m.game || '/' || m.type) <> ALL(${[...except]}::text[])`;
  }

  /** The timed pass: moments over since before `before` are deleted, their tries with them. */
  async function sweep(before: Date): Promise<number> {
    const gone = await db.moment.deleteMany({ where: { OR: [{ expiresAt: { lt: before } }, { endedAt: { lt: before } }] } });
    return gone.count;
  }

  /**
   * For the owner's catch-up: tries on their moments decided after `since`, the newest moment first,
   * with who beat it (oldest first). Load-test accounts are counted for nobody.
   */
  async function heldSince(input: { tenantId: string; ownerUserId: string; since: Date }): Promise<Array<{ moment: MomentRow; tried: number; beat: number; beaters: string[] }>> {
    const rows = await db.$queryRaw<Array<MomentRow & { userId: string; outcome: string }>>`
      SELECT ${ROW}, t.user_id AS "userId", t.outcome
      FROM moment_tries t JOIN moments m ON m.id = t.moment_id
      WHERE m.tenant_id = ${input.tenantId} AND m.owner_user_id = ${input.ownerUserId} AND t.outcome <> 'open' AND t.settled_at > ${input.since}
        AND ${realPlayer('t.user_id')}
      ORDER BY m.created_at DESC, m.id DESC, t.settled_at ASC`;
    const out = new Map<string, { moment: MomentRow; tried: number; beat: number; beaters: string[] }>();
    for (const { userId, outcome, ...moment } of rows) {
      const entry = out.get(moment.id) ?? { moment, tried: 0, beat: 0, beaters: [] };
      entry.tried += 1;
      if (outcome === 'beat') {
        entry.beat += 1;
        entry.beaters.push(userId);
      }
      out.set(moment.id, entry);
    }
    return [...out.values()];
  }

  /** For the challenger's catch-up: their own tries that were open and have been decided after `since`, the newest first. */
  async function decidedSince(input: { tenantId: string; userId: string; since: Date }): Promise<Array<{ moment: MomentRow; outcome: string; settledAt: Date }>> {
    const rows = await db.$queryRaw<Array<MomentRow & { outcome: string; settledAt: Date }>>`
      SELECT ${ROW}, t.outcome, t.settled_at AS "settledAt"
      FROM moment_tries t JOIN moments m ON m.id = t.moment_id
      WHERE m.tenant_id = ${input.tenantId} AND t.user_id = ${input.userId} AND t.outcome <> 'open' AND t.settled_at > ${input.since} AND t.settled_at > t.at
      ORDER BY t.settled_at DESC`;
    return rows.map(({ outcome, settledAt, ...moment }) => ({ moment, outcome, settledAt }));
  }

  // ---- What the games that exist now read ---------------------------------------------------------

  /** A player's quick matches, newest first, as they went for that player. */
  async function quickOutcomes(userId: string, limit: number): Promise<Array<'won' | 'lost' | 'drew'>> {
    const rows = await db.quickMatch.findMany({
      where: { OR: [{ challengerUserId: userId }, { defenderUserId: userId }] },
      orderBy: [{ at: 'desc' }, { id: 'desc' }], take: limit, select: { challengerUserId: true, outcome: true },
    });
    const flip: Record<string, 'won' | 'lost' | 'drew'> = { won: 'lost', lost: 'won', drew: 'drew' };
    return rows.map((r) => (r.challengerUserId === userId ? (r.outcome as 'won' | 'lost' | 'drew') : flip[r.outcome] ?? 'drew'));
  }

  /** The hand of a player's that others meet: their newest. */
  async function newestHand(userId: string): Promise<string | null> {
    const row = await db.quickPlay.findFirst({ where: { userId }, orderBy: [{ at: 'desc' }, { id: 'desc' }], select: { id: true } });
    return row?.id ?? null;
  }

  /** Cells each real player holds on a canvas, by ninth (0 to 8, row by row from the top-left). */
  function turf(input: { canvasId: string; width: number; height: number }): Promise<Array<{ part: number; ownerId: string; n: number }>> {
    const { canvasId, width, height } = input;
    return db.$queryRaw<Array<{ part: number; ownerId: string; n: number }>>`
      SELECT (LEAST(2, FLOOR((p.y + 0.5) / ${height}::float * 3)) * 3 + LEAST(2, FLOOR((p.x + 0.5) / ${width}::float * 3)))::int AS part,
             p.owner_user_id AS "ownerId", COUNT(*)::int AS n
      FROM pixels p
      WHERE p.canvas_id = ${canvasId} AND ${realPlayer('p.owner_user_id')}
      GROUP BY 1, 2`;
  }

  /**
   * Whether `userId` painted over a cell `ownerUserId` held, in one ninth of a canvas, after `since`
   * and no later than `until`: a placement of theirs there whose cell's placement before it was the owner's. A placement a
   * moderator rolled back counts for nobody.
   */
  async function tookFrom(input: { canvasId: string; part: number; userId: string; ownerUserId: string; since: Date; until: Date }): Promise<boolean> {
    const rolledBack = await rolledBackPlacementIds(db, { canvasId: input.canvasId });
    const rows = await db.$queryRaw<Array<{ one: number }>>`
      SELECT 1 AS one FROM pixel_events e JOIN "Canvas" c ON c.id = e.canvas_id
      WHERE e.canvas_id = ${input.canvasId} AND e.user_id = ${input.userId} AND e.type = 'PixelPlaced' AND e.created_at > ${input.since} AND e.created_at <= ${input.until}
        AND NOT (e.id = ANY(${rolledBack}::text[]))
        AND (LEAST(2, FLOOR((e.y + 0.5) / c.height::float * 3)) * 3 + LEAST(2, FLOOR((e.x + 0.5) / c.width::float * 3)))::int = ${input.part}
        AND (SELECT b.user_id FROM pixel_events b
             WHERE b.canvas_id = e.canvas_id AND b.x = e.x AND b.y = e.y AND b.type = 'PixelPlaced' AND b.seq < e.seq
               AND NOT (b.id = ANY(${rolledBack}::text[]))
             ORDER BY b.seq DESC LIMIT 1) = ${input.ownerUserId}
      LIMIT 1`;
    return rows.length > 0;
  }

  return { offer, end, open, one, missedAmong, tally, tryOnce, untry, settle, openTries, openTriesFrom, lapse, sweep, heldSince, decidedSince, quickOutcomes, newestHand, turf, tookFrom };
}

export type MomentsRepository = ReturnType<typeof moments>;
