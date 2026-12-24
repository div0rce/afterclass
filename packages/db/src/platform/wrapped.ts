// @quad/db — Semester Wrapped (docs/WRAPPED.md): one player's counts over one term, read from the
// rows each feature already keeps. Nothing is stored for it. Every count names the player, and the
// campus wherever the table has one; `from` is counted and `to` is not.
import type { Db } from './shared.js';

export interface WrappedWindow {
  readonly userId: string;
  readonly tenantId: string;
  /** The span as instants: campus midnight on the first day (inclusive) to campus midnight on the opening day (exclusive). */
  readonly from: Date;
  readonly to: Date;
  /** The same span as campus dates, for the tables that store a day: first day counted, and the first day not. */
  readonly startsOn: string;
  readonly opensOn: string;
}

/** One player's counts over the window: the shape `wrapped.WrappedStats` in @quad/core reads. */
export interface WrappedCounts {
  readonly days: string[];
  readonly dailies: number;
  readonly pixels: number;
  readonly matchesWon: number;
  readonly drops: number;
  readonly items: number;
  readonly tickets: number;
}

const dateOf = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

export function wrapped(db: Db) {
  /** What the stored rows say `userId` did at `tenantId` inside the window. */
  async function stats(w: WrappedWindow): Promise<WrappedCounts> {
    const { userId, tenantId } = w;
    const at = { gte: w.from, lt: w.to };
    const day = { gte: dateOf(w.startsOn), lt: dateOf(w.opensOn) };
    const [days, dailies, pixels, matchesWon, drops, items, tickets] = await Promise.all([
      db.activeDay.findMany({ where: { tenantId, userId, day }, select: { day: true } }),
      // `provisional` is written only when the player reaches the end; settlement closes an abandoned run
      // by setting `finishedAt` alone, and that is not a Daily finished.
      db.dailyRun.count({ where: { tenantId, userId, day, provisional: { not: null } } }),
      // One Burst is one play (docs/GAMEPLAY.md), as everywhere placements are counted.
      db.pixelEvent.count({ where: { tenantId, actorUserId: userId, type: 'PixelPlaced', burstOf: null, createdAt: at } }),
      // The feed's record of a win, not the match rows: those are deleted after 90 days, and a term is longer.
      db.feedEvent.count({ where: { tenantId, kind: 'quick.won', actorUserId: userId, at } }),
      db.dropClaim.count({ where: { tenantId, userId, claimedAt: at } }),
      // What the locker still holds from the term: a sold or returned item has left it, and no row remembers it.
      db.inventoryItem.count({ where: { userId, acquiredAt: at } }),
      // Tickets handed back for a returned purchase were never earned.
      db.ledgerEntry.aggregate({ where: { userId, delta: { gt: 0 }, createdAt: at, NOT: { kind: { endsWith: '.refund' } } }, _sum: { delta: true } }),
    ]);
    return {
      days: days.map((d) => d.day.toISOString().slice(0, 10)),
      dailies,
      pixels,
      matchesWon,
      drops,
      items,
      tickets: tickets._sum.delta ?? 0,
    };
  }

  return { stats };
}

export type WrappedRepository = ReturnType<typeof wrapped>;
