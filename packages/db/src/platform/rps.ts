// @quad/db — RPS storage (docs/RPS.md §6). Tournaments, their entries, matches (each its command log)
// and predictions. Every change to a tournament or its matches runs in one transaction under the
// tournament's row lock (`mutate`), so two commands for the same tournament never interleave.
//
// Predictions are a pick and, once the match is over, whether it came true. There is no balance, no
// amount and no way to move one (ADR-0027): `record` counts right calls, and nothing else reads them.
//
// ponytail: one lock per tournament serializes every command in it. A 64-player bracket has at most 32
// matches at once and each command is a few milliseconds; lock per match if fields grow much larger.
import type { platform, rps as contracts } from '@quad/core';
import type { Prisma } from '../generated/prisma/client.js';
import type { Db, Tx } from './shared.js';

type BracketMatch = platform.BracketMatch;

export interface RpsEntryRow {
  readonly userId: string;
  readonly seed: number | null;
  readonly handle: string;
  readonly synthetic: boolean;
}

export interface RpsTournamentRow {
  readonly id: string;
  readonly tenantId: string;
  readonly status: contracts.TournamentStatus;
  readonly bestOf: number;
  readonly bracket: BracketMatch[];
  readonly out: string[];
  readonly createdAt: Date;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
  readonly entries: RpsEntryRow[];
}

export interface RpsMatchRow {
  readonly id: string;
  readonly tournamentId: string;
  readonly round: number;
  readonly slot: number;
  readonly seatA: string | null;
  readonly seatB: string | null;
  readonly config: contracts.MatchConfig;
  readonly startedAt: Date;
  readonly log: contracts.MatchCmd[];
  readonly winnerSeat: number | null;
  readonly reason: string | null;
  readonly finishedAt: Date | null;
}

/** What one locked step writes. Everything in it lands in the same transaction, or nothing does. */
export interface RpsChanges {
  readonly tournament?: { readonly status?: contracts.TournamentStatus; readonly bracket?: readonly BracketMatch[]; readonly out?: readonly string[]; readonly startedAt?: Date; readonly finishedAt?: Date };
  readonly seeds?: ReadonlyArray<{ readonly userId: string; readonly seed: number }>;
  readonly matches?: ReadonlyArray<{ readonly id: string; readonly log: readonly contracts.MatchCmd[]; readonly winnerSeat?: number | null; readonly reason?: string | null; readonly finishedAt?: Date | null }>;
  readonly newMatches?: ReadonlyArray<{ readonly id: string; readonly round: number; readonly slot: number; readonly seatA: string; readonly seatB: string; readonly config: contracts.MatchConfig; readonly startedAt: Date }>;
  /** Mark each prediction on a finished match right or wrong. A match nobody won leaves them unsettled. */
  readonly settle?: ReadonlyArray<{ readonly matchId: string; readonly winnerSeat: number | null }>;
  readonly prediction?: { readonly matchId: string; readonly userId: string; readonly tenantId: string; readonly pick: number };
  readonly entry?: { readonly userId: string; readonly join: boolean };
}

const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

/** JSON keeps a Date as a string; the bracket math wants it back. */
const revive = (raw: unknown): BracketMatch[] =>
  (Array.isArray(raw) ? raw : []).map((m: BracketMatch & { reportedAt: string | Date | null }) => ({ ...m, reportedAt: m.reportedAt === null ? null : new Date(m.reportedAt) }));

const MATCH_SELECT = { id: true, tournamentId: true, round: true, slot: true, seatA: true, seatB: true, config: true, startedAt: true, log: true, winnerSeat: true, reason: true, finishedAt: true } as const;

function toMatch(m: Prisma.RpsMatchGetPayload<{ select: typeof MATCH_SELECT }>): RpsMatchRow {
  return { ...m, config: m.config as unknown as contracts.MatchConfig, log: m.log as unknown as contracts.MatchCmd[] };
}

async function readTournament(conn: Db | Tx, id: string): Promise<RpsTournamentRow | null> {
  const t = await conn.rpsTournament.findUnique({
    where: { id },
    select: {
      id: true, tenantId: true, status: true, bestOf: true, bracket: true, out: true, createdAt: true, startedAt: true, finishedAt: true,
      entries: { select: { userId: true, seed: true, user: { select: { publicHandle: true, isSynthetic: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });
  if (!t) return null;
  return {
    ...t,
    status: t.status as contracts.TournamentStatus,
    bracket: revive(t.bracket),
    out: (t.out as string[] | null) ?? [],
    entries: t.entries.map((e) => ({ userId: e.userId, seed: e.seed, handle: e.user.publicHandle ?? '', synthetic: e.user.isSynthetic })),
  };
}

export interface RpsRepository {
  create(input: { tenantId: string; bestOf: number; createdBy: string; now: Date }): Promise<string>;
  list(tenantId: string, userId: string, limit: number): Promise<Array<Omit<RpsTournamentRow, 'entries' | 'bracket' | 'out'> & { entrants: number; joined: boolean }>>;
  get(id: string): Promise<{ tournament: RpsTournamentRow; matches: RpsMatchRow[] } | null>;
  tournamentOf(matchId: string): Promise<string | null>;
  mutate<T>(id: string, step: (t: RpsTournamentRow, matches: RpsMatchRow[]) => { changes?: RpsChanges; result: T }): Promise<{ result: T; inserted: boolean } | null>;
  live(): Promise<string[]>;
  picks(tournamentId: string, userId: string): Promise<Record<string, contracts.Seat>>;
  record(userId: string, limit?: number): Promise<contracts.PredictionRecord>;
}

export function rps(db: Db): RpsRepository {
  async function create(input: { tenantId: string; bestOf: number; createdBy: string; now: Date }): Promise<string> {
    const row = await db.rpsTournament.create({ data: { tenantId: input.tenantId, bestOf: input.bestOf, createdBy: input.createdBy, createdAt: input.now }, select: { id: true } });
    return row.id;
  }

  /** A campus's tournaments, newest first, with how many entered and whether `userId` did. */
  async function list(tenantId: string, userId: string, limit: number): Promise<Array<Omit<RpsTournamentRow, 'entries' | 'bracket' | 'out'> & { entrants: number; joined: boolean }>> {
    const rows = await db.rpsTournament.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, tenantId: true, status: true, bestOf: true, createdAt: true, startedAt: true, finishedAt: true, _count: { select: { entries: true } }, entries: { where: { userId }, select: { userId: true } } },
    });
    return rows.map(({ _count, entries, ...t }) => ({ ...t, status: t.status as contracts.TournamentStatus, entrants: _count.entries, joined: entries.length > 0 }));
  }

  async function get(id: string): Promise<{ tournament: RpsTournamentRow; matches: RpsMatchRow[] } | null> {
    const tournament = await readTournament(db, id);
    if (!tournament) return null;
    const matches = await db.rpsMatch.findMany({ where: { tournamentId: id }, select: MATCH_SELECT, orderBy: [{ round: 'asc' }, { slot: 'asc' }] });
    return { tournament, matches: matches.map(toMatch) };
  }

  /** The tournament a match belongs to. */
  async function tournamentOf(matchId: string): Promise<string | null> {
    return (await db.rpsMatch.findUnique({ where: { id: matchId }, select: { tournamentId: true } }))?.tournamentId ?? null;
  }

  /**
   * Run `step` with the tournament's row locked and its matches read inside the lock, then write what it
   * returns, all in one transaction. Null when there is no such tournament. `inserted` says whether the
   * prediction or entry the step asked for was new.
   */
  async function mutate<T>(id: string, step: (t: RpsTournamentRow, matches: RpsMatchRow[]) => { changes?: RpsChanges; result: T }): Promise<{ result: T; inserted: boolean } | null> {
    return db.$transaction(
      async (tx) => {
        const found = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM rps_tournaments WHERE id = ${id} FOR UPDATE`;
        if (!found[0]) return null;
        const tournament = (await readTournament(tx, id)) as RpsTournamentRow;
        const matches = (await tx.rpsMatch.findMany({ where: { tournamentId: id }, select: MATCH_SELECT, orderBy: [{ round: 'asc' }, { slot: 'asc' }] })).map(toMatch);
        const { changes, result } = step(tournament, matches);
        let inserted = false;
        if (changes) inserted = await write(tx, id, changes);
        return { result, inserted };
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
  }

  async function write(tx: Tx, id: string, c: RpsChanges): Promise<boolean> {
    let inserted = false;
    if (c.tournament) {
      const t = c.tournament;
      await tx.rpsTournament.update({
        where: { id },
        data: {
          ...(t.status ? { status: t.status } : {}),
          ...(t.bracket ? { bracket: json(t.bracket) } : {}),
          ...(t.out ? { out: json(t.out) } : {}),
          ...(t.startedAt ? { startedAt: t.startedAt } : {}),
          ...(t.finishedAt ? { finishedAt: t.finishedAt } : {}),
        },
      });
    }
    for (const s of c.seeds ?? []) await tx.rpsEntry.update({ where: { tournamentId_userId: { tournamentId: id, userId: s.userId } }, data: { seed: s.seed } });
    for (const m of c.matches ?? []) {
      await tx.rpsMatch.update({
        where: { id: m.id },
        data: {
          log: json(m.log),
          ...(m.winnerSeat !== undefined ? { winnerSeat: m.winnerSeat } : {}),
          ...(m.reason !== undefined ? { reason: m.reason } : {}),
          ...(m.finishedAt !== undefined ? { finishedAt: m.finishedAt } : {}),
        },
      });
    }
    if (c.newMatches?.length) {
      await tx.rpsMatch.createMany({ data: c.newMatches.map((m) => ({ id: m.id, tournamentId: id, round: m.round, slot: m.slot, seatA: m.seatA, seatB: m.seatB, config: json(m.config), startedAt: m.startedAt })) });
    }
    for (const s of c.settle ?? []) {
      if (s.winnerSeat === null) continue;
      await tx.$executeRaw`UPDATE rps_predictions SET correct = (pick = ${s.winnerSeat}) WHERE match_id = ${s.matchId} AND correct IS NULL`;
    }
    if (c.prediction) {
      const p = c.prediction;
      inserted = (await tx.$executeRaw`
        INSERT INTO rps_predictions (match_id, user_id, tenant_id, pick) VALUES (${p.matchId}, ${p.userId}, ${p.tenantId}, ${p.pick})
        ON CONFLICT DO NOTHING`) > 0;
    }
    if (c.entry) {
      inserted = c.entry.join
        ? (await tx.$executeRaw`INSERT INTO rps_entries (tournament_id, user_id) VALUES (${id}, ${c.entry.userId}) ON CONFLICT DO NOTHING`) > 0
        : (await tx.rpsEntry.deleteMany({ where: { tournamentId: id, userId: c.entry.userId } })).count > 0;
    }
    return inserted;
  }

  /** Tournaments with matches being played: what the deadline sweep looks at. */
  async function live(): Promise<string[]> {
    return (await db.rpsTournament.findMany({ where: { status: 'live' }, select: { id: true }, orderBy: { startedAt: 'asc' } })).map((t) => t.id);
  }

  /** A player's picks in one tournament: match id → seat. */
  async function picks(tournamentId: string, userId: string): Promise<Record<string, contracts.Seat>> {
    const rows = await db.rpsPrediction.findMany({ where: { userId, match: { tournamentId } }, select: { matchId: true, pick: true } });
    return Object.fromEntries(rows.map((r) => [r.matchId, r.pick as contracts.Seat]));
  }

  /** A player's prediction record: right calls (the points), settled calls, and the same per tournament. */
  async function record(userId: string, limit = 20): Promise<contracts.PredictionRecord> {
    const rows = await db.$queryRaw<Array<{ tournament_id: string; at: Date; correct: bigint; settled: bigint }>>`
      SELECT m.tournament_id, MAX(p.created_at) AS at,
        COUNT(*) FILTER (WHERE p.correct) AS correct, COUNT(*) FILTER (WHERE p.correct IS NOT NULL) AS settled
      FROM rps_predictions p JOIN rps_matches m ON m.id = p.match_id
      WHERE p.user_id = ${userId}
      GROUP BY m.tournament_id ORDER BY at DESC`;
    const correct = rows.reduce((n, r) => n + Number(r.correct), 0);
    const settled = rows.reduce((n, r) => n + Number(r.settled), 0);
    return {
      points: correct,
      correct,
      settled,
      history: rows.slice(0, limit).map((r) => ({ tournamentId: r.tournament_id, at: r.at.toISOString(), correct: Number(r.correct), settled: Number(r.settled) })),
    };
  }

  return { create, list, get, tournamentOf, mutate, live, picks, record };
}
