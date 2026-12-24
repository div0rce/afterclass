// @quad/db — the campus bracket (docs/BRACKET.md): the field, the matchups and the votes.
//
// Everything that changes a bracket's matchups, and every vote, takes the bracket's lock first, so a
// vote can never land on a matchup the closing pass has already decided.
import type { platform as contracts, vote as rules } from '@quad/core';
import type { Conn, Db } from './shared.js';
import { Prisma } from '../generated/prisma/client.js';

type BracketMatch = contracts.BracketMatch;

export interface CampusBracketRow {
  readonly id: string;
  readonly tenantId: string;
  readonly title: string;
  readonly status: rules.BracketStatus;
  readonly startDay: string;
  readonly matches: BracketMatch[];
  readonly winnerEntryId: string | null;
  readonly votes: number | null;
  readonly voters: number | null;
  readonly settledAt: Date | null;
  readonly entries: rules.BracketEntry[];
}

/** What the feed's result card reads: the last bracket a campus finished. */
export interface CampusBracketResult {
  readonly id: string;
  readonly title: string;
  readonly winner: string;
  readonly votes: number;
  readonly voters: number;
  readonly settledAt: Date;
}

/** Votes by round, then slot, then entry. Counted votes only. */
export type BracketTallies = Map<number, Map<number, Map<string, number>>>;

const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

/** JSON keeps a Date as a string; the bracket math wants it back. */
const revive = (raw: unknown): BracketMatch[] =>
  (Array.isArray(raw) ? raw : []).map((m: BracketMatch & { reportedAt: string | Date | null }) => ({ ...m, reportedAt: m.reportedAt === null ? null : new Date(m.reportedAt) }));

const SELECT = {
  id: true, tenantId: true, title: true, status: true, startDay: true, matches: true, winnerEntryId: true, votes: true, voters: true, settledAt: true,
  entries: { select: { id: true, seed: true, name: true, color: true }, orderBy: { seed: 'asc' } },
} as const;

const toRow = (b: Prisma.CampusBracketGetPayload<{ select: typeof SELECT }>): CampusBracketRow => ({ ...b, status: b.status as rules.BracketStatus, matches: revive(b.matches) });

const lock = (tx: Conn, id: string): Promise<unknown> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`campus-bracket:${id}`}))`;

async function tally(conn: Conn, bracketId: string): Promise<BracketTallies> {
  const rows = await conn.campusBracketVote.groupBy({ by: ['round', 'slot', 'entryId'], where: { bracketId, counted: true }, _count: { _all: true } });
  const out: BracketTallies = new Map();
  for (const r of rows) {
    const round = out.get(r.round) ?? new Map<number, Map<string, number>>();
    const slot = round.get(r.slot) ?? new Map<string, number>();
    slot.set(r.entryId, r._count._all);
    round.set(r.slot, slot);
    out.set(r.round, round);
  }
  return out;
}

export interface BracketRepository {
  current(tenantId: string): Promise<CampusBracketRow | null>;
  byId(id: string): Promise<CampusBracketRow | null>;
  list(tenantId: string, limit: number): Promise<CampusBracketRow[]>;
  create(input: { tenantId: string; title: string; startDay: string; entries: ReadonlyArray<{ name: string; color: string }>; by: string; now: Date }): Promise<CampusBracketRow>;
  publish(id: string, tenantId: string, draw: (seeded: readonly string[]) => BracketMatch[]): Promise<CampusBracketRow | 'not_found' | 'not_draft' | 'busy'>;
  remove(id: string, tenantId: string, mayRemove: (row: CampusBracketRow) => boolean): Promise<'ok' | 'not_found' | 'started'>;
  vote(input: {
    bracketId: string; userId: string; round: number; slot: number; entryId: string; counted: boolean; now: Date;
    open: (row: CampusBracketRow) => boolean;
  }): Promise<{ row: CampusBracketRow; first: boolean } | 'not_found' | 'closed' | 'voted'>;
  picks(bracketId: string, userId: string): Promise<Map<string, string>>;
  tallies(bracketId: string): Promise<BracketTallies>;
  live(): Promise<CampusBracketRow[]>;
  advance(id: string, now: Date, step: (row: CampusBracketRow, tallies: BracketTallies) => BracketMatch[] | null): Promise<CampusBracketRow | null>;
  result(tenantId: string): Promise<CampusBracketResult | null>;
}

export function bracket(db: Db): BracketRepository {
  /** The bracket a campus sees: the one that is on (or about to be), else the last one finished. */
  async function current(tenantId: string): Promise<CampusBracketRow | null> {
    const live = await db.campusBracket.findFirst({ where: { tenantId, status: 'live' }, orderBy: [{ startDay: 'asc' }, { id: 'asc' }], select: SELECT });
    if (live) return toRow(live);
    const done = await db.campusBracket.findFirst({ where: { tenantId, status: 'done' }, orderBy: [{ settledAt: 'desc' }, { id: 'desc' }], select: SELECT });
    return done ? toRow(done) : null;
  }

  async function byId(id: string): Promise<CampusBracketRow | null> {
    const b = await db.campusBracket.findUnique({ where: { id }, select: SELECT });
    return b ? toRow(b) : null;
  }

  async function list(tenantId: string, limit: number): Promise<CampusBracketRow[]> {
    return (await db.campusBracket.findMany({ where: { tenantId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit, select: SELECT })).map(toRow);
  }

  /** A new draft. Entries come in seed order: the first is seed 1. */
  async function create(input: { tenantId: string; title: string; startDay: string; entries: ReadonlyArray<{ name: string; color: string }>; by: string; now: Date }): Promise<CampusBracketRow> {
    const made = await db.campusBracket.create({
      data: {
        tenantId: input.tenantId, title: input.title, startDay: input.startDay, createdBy: input.by, createdAt: input.now,
        entries: { create: input.entries.map((e, i) => ({ seed: i + 1, name: e.name, color: e.color })) },
      },
      select: SELECT,
    });
    return toRow(made);
  }

  /**
   * Put a draft on. `draw` builds the matchups from the entry ids in seed order. A campus runs one
   * bracket at a time, so a second is refused (`busy`) while one is on.
   */
  async function publish(id: string, tenantId: string, draw: (seeded: readonly string[]) => BracketMatch[]): Promise<CampusBracketRow | 'not_found' | 'not_draft' | 'busy'> {
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`campus-bracket-tenant:${tenantId}`}))`;
      // The bracket's own lock too, after the campus's: a delete running at the same moment then sees it live.
      await lock(tx, id);
      const b = await tx.campusBracket.findFirst({ where: { id, tenantId }, select: SELECT });
      if (!b) return 'not_found';
      if (b.status !== 'draft') return 'not_draft';
      if ((await tx.campusBracket.count({ where: { tenantId, status: 'live' } })) > 0) return 'busy';
      const after = await tx.campusBracket.update({ where: { id }, data: { status: 'live', matches: json(draw(b.entries.map((e) => e.id))) }, select: SELECT });
      return toRow(after);
    });
  }

  /** Delete a bracket that was never put on, or take one down before its first day (`mayRemove` decides). */
  async function remove(id: string, tenantId: string, mayRemove: (row: CampusBracketRow) => boolean): Promise<'ok' | 'not_found' | 'started'> {
    return db.$transaction(async (tx) => {
      await lock(tx, id);
      const b = await tx.campusBracket.findFirst({ where: { id, tenantId }, select: SELECT });
      if (!b) return 'not_found';
      if (!mayRemove(toRow(b))) return 'started';
      await tx.campusBracket.delete({ where: { id } });
      return 'ok';
    });
  }

  /**
   * Cast a vote. `open` is asked, under the bracket's lock, whether this matchup takes this vote
   * right now. One vote a matchup: a second answers `voted`.
   */
  async function vote(input: {
    bracketId: string; userId: string; round: number; slot: number; entryId: string; counted: boolean; now: Date;
    open: (row: CampusBracketRow) => boolean;
  }): Promise<{ row: CampusBracketRow; first: boolean } | 'not_found' | 'closed' | 'voted'> {
    return db.$transaction(async (tx) => {
      await lock(tx, input.bracketId);
      const b = await tx.campusBracket.findUnique({ where: { id: input.bracketId }, select: SELECT });
      if (!b) return 'not_found';
      const row = toRow(b);
      if (!input.open(row)) return 'closed';
      const mine = await tx.campusBracketVote.findMany({ where: { bracketId: row.id, userId: input.userId, round: input.round }, select: { slot: true } });
      if (mine.some((v) => v.slot === input.slot)) return 'voted';
      await tx.campusBracketVote.create({
        data: { bracketId: row.id, tenantId: row.tenantId, userId: input.userId, round: input.round, slot: input.slot, entryId: input.entryId, counted: input.counted, at: input.now },
      });
      return { row, first: mine.length === 0 };
    });
  }

  /** A player's votes on a bracket, keyed `round:slot`. */
  async function picks(bracketId: string, userId: string): Promise<Map<string, string>> {
    const rows = await db.campusBracketVote.findMany({ where: { bracketId, userId }, select: { round: true, slot: true, entryId: true } });
    return new Map(rows.map((r) => [`${r.round}:${r.slot}`, r.entryId]));
  }

  function tallies(bracketId: string): Promise<BracketTallies> {
    return tally(db, bracketId);
  }

  /** Brackets that are on, at every campus: what the closing pass looks at. */
  async function live(): Promise<CampusBracketRow[]> {
    return (await db.campusBracket.findMany({ where: { status: 'live' }, orderBy: { id: 'asc' }, select: SELECT })).map(toRow);
  }

  /**
   * Move a bracket on under its lock. `step` gets the stored bracket and its tallies and returns
   * the matchups after it, or null when there is nothing to do. When they are all decided the
   * bracket is done: its winner, the votes cast and the players who cast them are stamped.
   */
  async function advance(id: string, now: Date, step: (row: CampusBracketRow, tallies: BracketTallies) => BracketMatch[] | null): Promise<CampusBracketRow | null> {
    return db.$transaction(async (tx) => {
      await lock(tx, id);
      const b = await tx.campusBracket.findUnique({ where: { id }, select: SELECT });
      if (!b || b.status !== 'live') return null;
      const row = toRow(b);
      const matches = step(row, await tally(tx, id));
      if (!matches) return null;
      const final = matches.reduce<BracketMatch | null>((top, m) => (top === null || m.round > top.round ? m : top), null);
      const over = matches.length > 0 && matches.every((m) => m.status === 'decided');
      let done = {};
      if (over) {
        const votes = await tx.campusBracketVote.count({ where: { bracketId: id, counted: true } });
        const voters = (await tx.campusBracketVote.findMany({ where: { bracketId: id, counted: true }, distinct: ['userId'], select: { userId: true } })).length;
        done = { status: 'done', winnerEntryId: final?.winnerEntryId ?? null, votes, voters, settledAt: now };
      }
      return toRow(await tx.campusBracket.update({ where: { id }, data: { matches: json(matches), ...done }, select: SELECT }));
    });
  }

  /** The last bracket this campus finished, for the feed's result card. Null before the first. */
  async function result(tenantId: string): Promise<CampusBracketResult | null> {
    const b = await db.campusBracket.findFirst({ where: { tenantId, status: 'done', settledAt: { not: null } }, orderBy: [{ settledAt: 'desc' }, { id: 'desc' }], select: SELECT });
    const winner = b?.entries.find((e) => e.id === b.winnerEntryId);
    if (!b || !winner || b.settledAt === null) return null;
    return { id: b.id, title: b.title, winner: winner.name, votes: b.votes ?? 0, voters: b.voters ?? 0, settledAt: b.settledAt };
  }

  return { current, byId, list, create, publish, remove, vote, picks, tallies, live, advance, result };
}
