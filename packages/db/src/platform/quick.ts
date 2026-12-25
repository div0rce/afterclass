// @quad/db — the quick match (docs/FEED.md §7.6): the hands players locked and the matches judged
// from them. A locked hand meets the newest stored hand of another real player of the campus that
// this player has not met before; the hand and the match are written in one transaction.
import { Prisma } from '../generated/prisma/client.js';
import type { Db } from './shared.js';

export interface QuickFound {
  readonly playId: string;
  readonly userId: string;
  readonly moves: string;
}

export interface QuickLocked {
  readonly playId: string;
  /** The match made, or null when no hand was there to meet. */
  readonly match: { readonly id: string; readonly defenderUserId: string; readonly defenderMoves: string; readonly outcome: string } | null;
  /** Hands this player has locked today, this one included. */
  readonly playedToday: number;
}

export function quick(db: Db) {
  /** Hands a player locked on one campus day. */
  function playedOn(userId: string, day: string): Promise<number> {
    return db.quickPlay.count({ where: { userId, day } });
  }

  /**
   * Lock a hand. Null when the player already locked `perDay` hands today. `judge` gives the
   * challenger's outcome against the defender's stored moves. One player's hands are locked one at
   * a time, so the daily count holds. With `targetPlayId` the hand must meet that stored hand, under
   * the same rules; when it cannot (it is no longer its player's newest, or this player has met it),
   * the answer is 'gone' and nothing is stored.
   */
  async function lock(input: {
    tenantId: string; userId: string; day: string; moves: string; perDay: number; now: Date;
    judge: (defenderMoves: string) => string | null;
    targetPlayId?: string;
  }): Promise<QuickLocked | null | 'gone'> {
    const { tenantId, userId, day, moves, now } = input;
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quick:${userId}`}))`;
      const before = await tx.quickPlay.count({ where: { userId, day } });
      if (before >= input.perDay) return null;
      // The newest hand of each other player: real, active, named, not hidden, not under 18, no block either way,
      // and not a hand this player has met. A hand nobody has met yet goes first, so a waiting
      // player is the next one served.
      const found = await tx.$queryRaw<QuickFound[]>`
        SELECT p.id AS "playId", p.user_id AS "userId", p.moves
        FROM quick_plays p
        JOIN "User" u ON u.id = p.user_id
        WHERE p.tenant_id = ${tenantId} AND p.user_id <> ${userId}
          ${input.targetPlayId !== undefined ? Prisma.sql`AND p.id = ${input.targetPlayId}` : Prisma.empty}
          AND NOT EXISTS (SELECT 1 FROM quick_plays q WHERE q.user_id = p.user_id AND (q.at > p.at OR (q.at = p.at AND q.id > p.id)))
          AND NOT u."isSynthetic" AND u.status = 'active' AND u."publicHandle" IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM feed_prefs f WHERE f.user_id = u.id AND f.hidden)
          AND u."minorSaidAt" IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM blocks b
            WHERE (b.blocker_user_id = ${userId} AND b.blocked_user_id = p.user_id) OR (b.blocked_user_id = ${userId} AND b.blocker_user_id = p.user_id))
          AND NOT EXISTS (SELECT 1 FROM quick_matches m WHERE m.challenger_user_id = ${userId} AND m.defender_play_id = p.id)
        ORDER BY
          (EXISTS (SELECT 1 FROM quick_matches m WHERE m.defender_play_id = p.id OR m.challenger_play_id = p.id)) ASC,
          p.at DESC, p.id DESC
        LIMIT 5`;
      if (input.targetPlayId !== undefined && !found.some((f) => input.judge(f.moves) !== null)) return 'gone';
      const play = await tx.quickPlay.create({ data: { tenantId, userId, day, moves, at: now }, select: { id: true } });
      for (const other of found) {
        const outcome = input.judge(other.moves);
        if (outcome === null) continue; // a stored hand that no longer reads as one
        const match = await tx.quickMatch.create({
          data: {
            tenantId, day, challengerUserId: userId, defenderUserId: other.userId, challengerPlayId: play.id, defenderPlayId: other.playId,
            challengerMoves: moves, defenderMoves: other.moves, outcome, at: now,
          },
          select: { id: true },
        });
        return { playId: play.id, match: { id: match.id, defenderUserId: other.userId, defenderMoves: other.moves, outcome }, playedToday: before + 1 };
      }
      return { playId: play.id, match: null, playedToday: before + 1 };
    });
  }

  /** The timed pass: hands and matches from before `before` are deleted. */
  async function sweep(before: Date): Promise<number> {
    const matches = await db.quickMatch.deleteMany({ where: { at: { lt: before } } });
    const plays = await db.quickPlay.deleteMany({ where: { at: { lt: before } } });
    return matches.count + plays.count;
  }

  return { playedOn, lock, sweep };
}

export type QuickRepository = ReturnType<typeof quick>;
