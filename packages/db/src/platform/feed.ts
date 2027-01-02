// @quad/db — the feed (docs/FEED.md): the events a campus may read about, and each player's feed
// settings. Every read names the campus. A reader never gets an event about a load-test account, a
// player who asked to be hidden, an account that is not active, or anyone they have a block with.
import { Prisma } from '../generated/prisma/client.js';
import { namelessRow, type Db } from './shared.js';

export interface FeedEventRow {
  readonly id: string;
  readonly kind: string;
  readonly actorUserId: string;
  readonly subjectUserId: string | null;
  readonly ref: string;
  readonly round: number | null;
  readonly at: Date;
  /** Set by `recent`: this person said they are under 18, so a card counts them and never names them. */
  readonly actorMinor?: boolean;
  readonly subjectMinor?: boolean;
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

/**
 * A person an event may name: a real, active account with a handle that has not asked to be hidden
 * and has not said it is under 18 (docs/FEED.md "Who sees a name": counted, not named).
 */
const nameable = (column: string): Prisma.Sql => Prisma.sql`(${counted(column)} AND NOT ${minor(column)})`;

/** A person an event may count: a real, active account with a name its player picked that has not asked to be hidden. Under 18 or not. */
const counted = (column: string): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM "User" u WHERE u.id = ${Prisma.raw(column)} AND NOT u."isSynthetic" AND u.status = 'active' AND u."publicHandle" IS NOT NULL
    AND NOT ${namelessRow('u')}
    AND NOT EXISTS (SELECT 1 FROM feed_prefs p WHERE p.user_id = u.id AND p.hidden))`;

/** A person who said they are under 18. */
const minor = (column: string): Prisma.Sql => Prisma.sql`EXISTS (SELECT 1 FROM "User" m WHERE m.id = ${Prisma.raw(column)} AND m."minorSaidAt" IS NOT NULL)`;

/** A staff note as stored. */
export interface FeedNoteRow {
  readonly id: string;
  readonly line: string;
  readonly href: string | null;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly endedAt: Date | null;
}
const NOTE = { id: true, line: true, href: true, startsAt: true, endsAt: true, endedAt: true } as const;

/** One card the mix sent one player. */
export interface FeedShowRow {
  readonly id: string;
  readonly day: string;
  readonly slot: number;
  readonly kind: string;
  readonly item: string;
  /** The game it is about. */
  readonly game: string | null;
  readonly known: boolean;
  readonly random: boolean;
  readonly servedAt: Date;
  readonly shownAt: Date | null;
  readonly doneAt: Date | null;
  readonly lessAt: Date | null;
  /** The longest time on screen reported for the card, in ms. */
  readonly ms: number;
}

export interface NewFeedShow {
  readonly tenantId: string;
  readonly userId: string;
  readonly day: string;
  readonly slot: number;
  readonly kind: string;
  readonly item: string;
  readonly game?: string | null;
  readonly known: boolean;
  readonly random: boolean;
  readonly arm: string;
  readonly situation: string;
  readonly now: Date;
}

const SHOW = { id: true, day: true, slot: true, kind: true, item: true, game: true, known: true, random: true, servedAt: true, shownAt: true, doneAt: true, lessAt: true, ms: true } as const;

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
   * read; the catch-up folds and ranks what comes back. A player who said they are under 18 is in the rows that count
   * players (finished the five, found a drop, won a quick match) with their flag set, and in no knockout.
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
      SELECT e.id, e.kind, e.actor_user_id AS "actorUserId", e.subject_user_id AS "subjectUserId", e.ref, e.round, e.at,
        ${minor('e.actor_user_id')} AS "actorMinor", (e.subject_user_id IS NOT NULL AND ${minor('e.subject_user_id')}) AS "subjectMinor"
      FROM feed_events e
      WHERE e.tenant_id = ${tenantId} AND ${visible} > ${since} AND ${visible} <= ${until}
        AND ${counted('e.actor_user_id')}
        AND (e.subject_user_id IS NULL OR ${counted('e.subject_user_id')})
        -- A knockout is a card about two named players: with either under 18 there is nothing to count.
        AND (e.kind <> 'knockout.rps' OR NOT (${minor('e.actor_user_id')} OR (e.subject_user_id IS NOT NULL AND ${minor('e.subject_user_id')})))
        AND ${unblocked}
      ORDER BY e.at DESC, e.id ASC
      LIMIT ${limit}`;
  }

  // ---- Staff notes (docs/FEED.md §3a) ----------------------------------------------------------------

  /** A campus's notes whose window is open at `now`, newest first. */
  function openNotes(tenantId: string, now: Date, limit: number): Promise<FeedNoteRow[]> {
    return db.feedNote.findMany({ where: { tenantId, startsAt: { lte: now }, endsAt: { gt: now }, endedAt: null }, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], take: limit, select: NOTE });
  }

  /** Every note of a campus for the desk, newest first. */
  function notes(tenantId: string, limit: number): Promise<FeedNoteRow[]> {
    return db.feedNote.findMany({ where: { tenantId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: limit, select: NOTE });
  }

  function addNote(input: { tenantId: string; line: string; href: string | null; startsAt: Date; endsAt: Date; createdBy: string }): Promise<FeedNoteRow> {
    return db.feedNote.create({ data: input, select: NOTE });
  }

  /** Takes a campus's note down. False when it is not that campus's or is already down. */
  async function endNote(tenantId: string, id: string, now: Date): Promise<boolean> {
    const done = await db.feedNote.updateMany({ where: { id, tenantId, endedAt: null }, data: { endedAt: now } });
    return done.count === 1;
  }

  /** The newest canvas of a campus archived after `since`: a finished week of Quad. */
  async function lastArchive(tenantId: string, since: Date): Promise<{ term: string; archivedAt: Date } | null> {
    const row = await db.canvas.findFirst({ where: { tenantId, status: 'archived', archivedAt: { gt: since } }, orderBy: [{ archivedAt: 'desc' }, { id: 'asc' }], select: { termLabel: true, archivedAt: true } });
    return row?.archivedAt ? { term: row.termLabel, archivedAt: row.archivedAt } : null;
  }

  /**
   * Players who may be named to `readerId` and gave the same listed answer as them to the opinion
   * prompt of a campus day: their ids in the order they answered, and how many there were. Null when
   * the reader gave no listed answer to one.
   */
  async function sameOpinion(tenantId: string, day: string, readerId: string, limit: number, near: { readonly friends: readonly string[]; readonly crew: readonly string[] } = { friends: [], crew: [] }): Promise<{ answer: string; userIds: string[]; count: number } | null> {
    const [mine] = await db.$queryRaw<Array<{ answerId: string; label: string }>>`
      SELECT p.answer_id AS "answerId", a.label
      FROM daily_plays p
      JOIN daily_runs r ON r.id = p.run_id
      JOIN daily_prompts q ON q.id = p.prompt_id AND q.kind = 'opinion'
      JOIN daily_answers a ON a.id = p.answer_id
      WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date AND r.user_id = ${readerId}
      LIMIT 1`;
    if (!mine) return null;
    const rows = await db.$queryRaw<Array<{ userId: string }>>`
      SELECT r.user_id AS "userId"
      FROM daily_plays p
      JOIN daily_runs r ON r.id = p.run_id
      WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date AND p.answer_id = ${mine.answerId}
        AND r.user_id IS NOT NULL AND r.user_id <> ${readerId}
        AND ${nameable('r.user_id')}
        AND NOT EXISTS (
          SELECT 1 FROM blocks b
          WHERE (b.blocker_user_id = ${readerId} AND b.blocked_user_id = r.user_id) OR (b.blocked_user_id = ${readerId} AND b.blocker_user_id = r.user_id))
      ORDER BY (CASE WHEN r.user_id = ANY(${[...near.friends]}::text[]) THEN 0 WHEN r.user_id = ANY(${[...near.crew]}::text[]) THEN 1 ELSE 2 END) ASC, p.answered_at ASC NULLS LAST, r.user_id ASC
      LIMIT ${limit}`;
    const [total] = await db.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n
      FROM daily_plays p
      JOIN daily_runs r ON r.id = p.run_id
      JOIN "User" u ON u.id = r.user_id AND NOT u."isSynthetic"
      WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date AND p.answer_id = ${mine.answerId} AND r.user_id <> ${readerId}`;
    return { answer: mine.label, userIds: rows.map((r) => r.userId), count: total?.n ?? 0 };
  }

  /** The players in the reader's guilds, the reader left out. */
  async function crewOf(userId: string): Promise<string[]> {
    const rows = await db.$queryRaw<{ user_id: string }[]>`
      SELECT DISTINCT m.user_id FROM guild_members m
      WHERE m.user_id <> ${userId} AND m.guild_id IN (SELECT g.guild_id FROM guild_members g WHERE g.user_id = ${userId})`;
    return rows.map((r) => r.user_id);
  }

  async function prefs(userId: string): Promise<{ seenAt: Date | null; hidden: boolean; tailor: boolean }> {
    const row = await db.feedPref.findUnique({ where: { userId }, select: { seenAt: true, hidden: true, tailor: true } });
    return row ?? { seenAt: null, hidden: false, tailor: true };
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

  /**
   * Which of these players the feed does not name: they asked not to be, said they are under 18, or
   * are still under the name their account was created with, which nobody picked (API.md "A name first").
   */
  async function hiddenAmong(userIds: readonly string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      SELECT u.id FROM "User" u
      WHERE u.id = ANY(${[...userIds]}::text[])
        AND (u."minorSaidAt" IS NOT NULL OR ${namelessRow('u')} OR EXISTS (SELECT 1 FROM feed_prefs p WHERE p.user_id = u.id AND p.hidden))`;
    return new Set(rows.map((r) => r.id));
  }

  /** Which of these players are not on this campus to be named (FEED.md §4): a load-test account, one that is not active, one with no handle, or one with no active place here. */
  async function goneAmong(tenantId: string, userIds: readonly string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const here = await db.user.findMany({
      where: { id: { in: [...userIds] }, isSynthetic: false, status: 'active', publicHandle: { not: null }, memberships: { some: { tenantId, status: 'active' } } },
      select: { id: true },
    });
    const ok = new Set(here.map((u) => u.id));
    return new Set(userIds.filter((id) => !ok.has(id)));
  }

  async function setTailor(userId: string, tailor: boolean): Promise<void> {
    await db.feedPref.upsert({ where: { userId }, create: { userId, tailor }, update: { tailor } });
  }

  /** What the mix sent a player since `since`, oldest first. */
  function shows(userId: string, since: Date): Promise<FeedShowRow[]> {
    return db.feedShow.findMany({ where: { userId, servedAt: { gte: since } }, orderBy: [{ servedAt: 'asc' }, { slot: 'asc' }], select: SHOW });
  }

  /** Store the card that takes a slot. A slot is filled once: a second writer gets the first one's card back. */
  async function serve(input: NewFeedShow): Promise<FeedShowRow> {
    const { now, ...data } = input;
    await db.feedShow.createMany({ data: [{ ...data, servedAt: now }], skipDuplicates: true });
    return db.feedShow.findUniqueOrThrow({ where: { userId_day_slot: { userId: input.userId, day: input.day, slot: input.slot } }, select: SHOW });
  }

  /**
   * What the player did with one of their own cards. Seen, done and "show less" are each stored the
   * first time only, and the campus count moves with that first time when `counted`. Time on screen
   * only grows. Null when the card is not theirs.
   */
  async function mark(input: { id: string; userId: string; now: Date; ms: number; seen: boolean; done: boolean; less: boolean; counted: boolean }): Promise<{ kind: string; game: string | null; seen: boolean; done: boolean; less: boolean } | null> {
    return db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ tenant_id: string; kind: string; game: string | null; situation: string; shown_at: Date | null; done_at: Date | null; less_at: Date | null }>>`
        SELECT tenant_id, kind, game, situation, shown_at, done_at, less_at FROM feed_shows WHERE id = ${input.id} AND user_id = ${input.userId} FOR UPDATE`;
      if (!row) return null;
      const done = input.done && row.done_at === null;
      // A card that was done or turned down was seen.
      const seen = (input.seen || input.done || input.less) && row.shown_at === null;
      const less = input.less && row.less_at === null;
      await tx.$executeRaw`
        UPDATE feed_shows SET
          shown_at = CASE WHEN ${seen} THEN ${input.now} ELSE shown_at END,
          done_at = CASE WHEN ${done} THEN ${input.now} ELSE done_at END,
          less_at = CASE WHEN ${less} THEN ${input.now} ELSE less_at END,
          ms = GREATEST(ms, ${input.ms})
        WHERE id = ${input.id}`;
      if (input.counted && (seen || done)) {
        await tx.$executeRaw`
          INSERT INTO feed_counts (tenant_id, kind, situation, shown, done) VALUES (${row.tenant_id}, ${row.kind}, ${row.situation}, ${seen ? 1 : 0}, ${done ? 1 : 0})
          ON CONFLICT (tenant_id, kind, situation) DO UPDATE SET shown = feed_counts.shown + EXCLUDED.shown, done = feed_counts.done + EXCLUDED.done`;
        if (row.game !== null) {
          await tx.$executeRaw`
            INSERT INTO feed_game_counts (tenant_id, kind, game, shown, done) VALUES (${row.tenant_id}, ${row.kind}, ${row.game}, ${seen ? 1 : 0}, ${done ? 1 : 0})
            ON CONFLICT (tenant_id, kind, game) DO UPDATE SET shown = feed_game_counts.shown + EXCLUDED.shown, done = feed_game_counts.done + EXCLUDED.done`;
        }
      }
      return { kind: row.kind, game: row.game, seen, done, less };
    });
  }

  /** A campus's counts per kind of card in one situation. */
  async function campusCounts(tenantId: string, situation: string): Promise<Map<string, { shown: number; done: number }>> {
    const rows = await db.feedCount.findMany({ where: { tenantId, situation }, select: { kind: true, shown: true, done: true } });
    return new Map(rows.map((r) => [r.kind, { shown: r.shown, done: r.done }]));
  }

  /** One player's own counts per kind in one situation. A "show less" counts as `lessShowings` showings in all. */
  async function myCounts(userId: string, situation: string, lessShowings: number): Promise<Map<string, { shown: number; done: number }>> {
    const rows = await db.$queryRaw<Array<{ kind: string; shown: number; done: number }>>`
      SELECT kind,
        (count(shown_at) + count(less_at) * ${lessShowings - 1})::int AS shown,
        count(done_at)::int AS done
      FROM feed_shows WHERE user_id = ${userId} AND situation = ${situation} GROUP BY kind`;
    return new Map(rows.map((r) => [r.kind, { shown: r.shown, done: r.done }]));
  }

  /** How each game's cards did on a campus, by kind of card. */
  function campusGames(tenantId: string): Promise<Array<{ kind: string; game: string; shown: number; done: number }>> {
    return db.feedGameCount.findMany({ where: { tenantId }, select: { kind: true, game: true, shown: true, done: true } });
  }

  /** The same for one player, from the cards they were sent. */
  function myGames(userId: string, lessShowings: number): Promise<Array<{ kind: string; game: string; shown: number; done: number }>> {
    return db.$queryRaw`
      SELECT kind, game, (count(shown_at) + count(less_at) * ${lessShowings - 1})::int AS shown, count(done_at)::int AS done
      FROM feed_shows WHERE user_id = ${userId} AND game IS NOT NULL GROUP BY kind, game`;
  }

  /** The kinds a player asked to see less of, still in force at `now`. */
  async function mutes(userId: string, now: Date): Promise<string[]> {
    return (await db.feedMute.findMany({ where: { userId, until: { gt: now } }, select: { kind: true } })).map((r) => r.kind);
  }

  async function mute(userId: string, kind: string, until: Date): Promise<void> {
    await db.feedMute.upsert({ where: { userId_kind: { userId, kind } }, create: { userId, kind, until }, update: { until } });
  }

  /** "Reset my feed": every "show less" is lifted. */
  async function unmute(userId: string): Promise<void> {
    await db.feedMute.deleteMany({ where: { userId } });
  }

  /** The timed pass: rows of what players were shown before `before` are deleted, and lapsed mutes with them. */
  async function sweep(before: Date, now: Date): Promise<number> {
    await db.feedMute.deleteMany({ where: { until: { lte: now } } });
    return (await db.feedShow.deleteMany({ where: { servedAt: { lt: before } } })).count;
  }

  return { add, recent, openNotes, notes, addNote, endNote, lastArchive, sameOpinion, crewOf, prefs, seen, setHidden, hiddenAmong, goneAmong, setTailor, shows, serve, mark, campusCounts, myCounts, campusGames, myGames, mutes, mute, unmute, sweep };
}

export type FeedRepository = ReturnType<typeof feed>;
