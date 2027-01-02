// @quad/db — head-to-head games (docs/DUELS.md): each player's standing in a game, and the finished
// matches with the commands they were decided from. A live match is in the API's memory; it reaches
// here once, when it ends, with both players' new standings in the same transaction.
import type { Db } from './shared.js';
import { Prisma } from '../generated/prisma/client.js';

export interface DuelStanding {
  readonly rating: number;
  readonly played: number;
  readonly won: number;
  readonly lost: number;
  /** Wins in a row now, against anyone. */
  readonly streak: number;
  /** Results in a row against the computer: 3 is three wins, -2 is two losses. */
  readonly computerStreak: number;
  /** The month the rating belongs to (`2027-02`), its best rating, and the best of the month played before it. */
  readonly season: string | null;
  readonly peak: number;
  readonly lastPeak: number | null;
}

export interface DuelFinished {
  readonly tenantId: string;
  readonly game: string;
  /** Null for the computer. */
  readonly seats: readonly [string | null, string | null];
  readonly computerSkill: number | null;
  readonly seed: number;
  readonly loadouts: unknown;
  readonly log: unknown;
  readonly winnerSeat: number | null;
  readonly reason: string;
  readonly lengthMs: number;
  readonly startedAt: Date;
  readonly finishedAt: Date;
  /** Each player's standing after this match. */
  readonly standings: ReadonlyArray<DuelStanding & { readonly userId: string }>;
}

const STANDING = { rating: true, played: true, won: true, lost: true, streak: true, computerStreak: true, season: true, peak: true, lastPeak: true } as const;
const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

export function duels(db: Db) {
  /** A player's standing in a game, or null before their first finished match. */
  function standing(userId: string, game: string): Promise<DuelStanding | null> {
    return db.duelRating.findUnique({ where: { userId_game: { userId, game } }, select: STANDING });
  }

  /** Store a finished match and both standings, together. Returns the match's id. */
  async function finish(m: DuelFinished): Promise<string> {
    return db.$transaction(async (tx) => {
      const match = await tx.duelMatch.create({
        data: {
          tenantId: m.tenantId, game: m.game, seatA: m.seats[0], seatB: m.seats[1], computerSkill: m.computerSkill, seed: m.seed,
          loadouts: json(m.loadouts), log: json(m.log), winnerSeat: m.winnerSeat, reason: m.reason, lengthMs: m.lengthMs, startedAt: m.startedAt, finishedAt: m.finishedAt,
        },
        select: { id: true },
      });
      for (const { userId, ...s } of m.standings) {
        await tx.duelRating.upsert({
          where: { userId_game: { userId, game: m.game } },
          create: { userId, game: m.game, tenantId: m.tenantId, ...s, playedAt: m.finishedAt },
          update: { ...s, playedAt: m.finishedAt },
        });
      }
      return match.id;
    });
  }

  /** The timed pass: matches that ended before `before` are deleted. Standings stay. */
  async function sweep(before: Date): Promise<number> {
    return (await db.duelMatch.deleteMany({ where: { finishedAt: { lt: before } } })).count;
  }

  return { standing, finish, sweep };
}

export type DuelsRepository = ReturnType<typeof duels>;
