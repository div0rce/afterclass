// @quad/db — Valentine (docs/VALENTINE.md): who joined, what they answered, the one pairing of a
// campus's season and what it gave each player.
//
// Joining, leaving, the pairing and the purge all take the campus season's lock first, so nobody
// joins a pool that is being paired, and a player who left is never paired afterwards. An answer takes
// only its own player's lock, which leaving takes too: an answer or a join still on its way when its
// player left stores nothing (`had`).
//
// Nothing here is read by any other repository: no feed, board, profile or report query touches
// these tables.
import { character, type valentine as rules } from '@quad/core';
import type { Conn, Db } from './shared.js';
import { Prisma } from '../generated/prisma/client.js';

export interface ValentineEntryRow extends rules.Entry {
  readonly userId: string;
  readonly tenantId: string;
  readonly season: number;
}

export interface ValentineResultRow {
  readonly userId: string;
  readonly season: number;
  readonly matched: boolean;
  /** Null when nobody was paired with them, and when the partner has since left or is gone. */
  readonly partnerUserId: string | null;
  readonly reason: rules.Unmatched | null;
  readonly shared: number;
  readonly agreed: number;
  readonly alike: readonly string[];
}

export interface ValentineRunRow {
  readonly tenantId: string;
  readonly season: number;
  readonly engine: string;
  readonly bank: number;
  readonly pool: number;
  readonly pairs: number;
  readonly nobody: number;
  readonly low: number;
  readonly taken: number;
  readonly ranAt: Date;
  readonly purgedAt: Date | null;
}

/** What a pairing hands back to be stored: one line for each player of the pool. */
export interface ValentineOutcome {
  readonly userId: string;
  readonly partnerUserId: string | null;
  readonly reason: rules.Unmatched | null;
  readonly shared: number;
  readonly agreed: number;
  readonly alike: readonly string[];
}

export interface ValentineRepository {
  /** A player's own answers of a season, by card. */
  answers(userId: string, season: number): Promise<Record<string, number>>;
  /**
   * Store an answer once. `answered` when the card already has one: the first stands. `left` when the
   * player holds less than the `had` their page knew of: they left since, and nothing is stored.
   */
  answer(input: { tenantId: string; userId: string; season: number; cardId: string; option: number; counted: boolean; had: number; now: Date }): Promise<'stored' | 'answered' | 'left'>;
  /**
   * Store a whole ride at once (docs/VALENTINE.md §3a). `ridden` when the player already has one (an
   * answer to any card in `only`): the first stands and nothing changes. A card of it they had already
   * answered elsewhere keeps that answer. `left` as for an answer.
   */
  ride(input: { tenantId: string; userId: string; season: number; answers: Readonly<Record<string, number>>; only: readonly string[]; counted: boolean; had: number; now: Date }): Promise<'stored' | 'ridden' | 'left'>;
  /** How many counted players of a campus picked each of a card's `size` options. */
  counts(tenantId: string, season: number, cardId: string, size: number): Promise<number[]>;
  entry(userId: string, season: number): Promise<ValentineEntryRow | null>;
  /** Join, or change what was joined with. `closed` once the campus's pairing has run; `left` as for an answer. */
  join(input: { tenantId: string; userId: string; season: number; entry: rules.Entry; counted: boolean; had: number; now: Date }): Promise<ValentineEntryRow | 'closed' | 'left'>;
  /** Leave: the entry, every answer and any result go, and a partner's result keeps no partner. False when there was nothing. */
  leave(tenantId: string, userId: string, season: number): Promise<boolean>;
  run(tenantId: string, season: number): Promise<ValentineRunRow | null>;
  result(userId: string, season: number): Promise<ValentineResultRow | null>;
  /**
   * What a matched player is shown of their match: the handle, the character and the one contact they
   * chose. Null
   * when the match has left, is no longer an account in good standing, or either blocked the other.
   */
  reach(viewerId: string, partnerId: string, season: number): Promise<{ handle: string; look: string; contact: rules.Contact } | null>;
  /**
   * Pair a campus's season, once. `pair` is handed every joined player who may be paired (a real
   * account in good standing at the campus that said it is 18 or over) with their answers, and who
   * blocked whom among them. Null when the season was already paired.
   */
  pair(input: {
    tenantId: string;
    season: number;
    engine: string;
    bank: number;
    now: Date;
    pair: (pool: readonly rules.Entrant[], blocked: (a: string, b: string) => boolean) => readonly ValentineOutcome[];
  }): Promise<ValentineRunRow | null>;
  /** The seasons that still hold something of one player's. */
  seasonsOf(userId: string): Promise<number[]>;
  /** Every campus season that still holds something a player gave. */
  held(): Promise<Array<{ tenantId: string; season: number }>>;
  /** Delete everything players gave to a campus's season. Its run keeps its counts. */
  purge(tenantId: string, season: number, now: Date): Promise<void>;
  /** Counts for the staff desk: players who answered a card, who joined, and who joined and answered every card of `anchors`. */
  tally(tenantId: string, season: number, anchors: readonly string[]): Promise<{ played: number; joined: number; ready: number }>;
}

const lock = (tx: Conn, tenantId: string, season: number): Promise<unknown> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`valentine:${tenantId}:${season}`}))`;
/** One player's own lock in a season, always taken after the campus's when both are. */
const lockPlayer = (tx: Conn, userId: string, season: number): Promise<unknown> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`valentine-player:${userId}:${season}`}))`;

const ENTRY = { userId: true, tenantId: true, season: true, gender: true, into: true, goal: true, contactKind: true, contactValue: true } as const;

const toEntry = (e: Prisma.ValentineEntryGetPayload<{ select: typeof ENTRY }>): ValentineEntryRow => ({
  userId: e.userId,
  tenantId: e.tenantId,
  season: e.season,
  gender: e.gender as rules.Gender,
  into: e.into as rules.Gender[],
  goal: e.goal as rules.Goal,
  contact: { kind: e.contactKind as rules.ContactKind, value: e.contactValue },
});

const RUN = { tenantId: true, season: true, engine: true, bank: true, pool: true, pairs: true, nobody: true, low: true, taken: true, ranAt: true, purgedAt: true } as const;

export function valentine(db: Db): ValentineRepository {
  async function answers(userId: string, season: number): Promise<Record<string, number>> {
    const rows = await db.valentineAnswer.findMany({ where: { userId, season }, select: { cardId: true, option: true } });
    return Object.fromEntries(rows.map((r) => [r.cardId, r.option]));
  }

  /** Whether a player holds less than their page knew of. Read under their lock, so a leave is either done or still to come. */
  async function leftSince(tx: Conn, userId: string, season: number, had: number): Promise<boolean> {
    if (had === 0) return false;
    const [given, joined] = await Promise.all([tx.valentineAnswer.count({ where: { userId, season } }), tx.valentineEntry.count({ where: { userId, season } })]);
    return given + joined < had;
  }

  async function answer(input: { tenantId: string; userId: string; season: number; cardId: string; option: number; counted: boolean; had: number; now: Date }): Promise<'stored' | 'answered' | 'left'> {
    const { userId, season } = input;
    return db.$transaction(async (tx) => {
      await lockPlayer(tx, userId, season);
      if (await leftSince(tx, userId, season, input.had)) return 'left';
      const made = await tx.valentineAnswer.createMany({
        data: [{ tenantId: input.tenantId, userId, season, cardId: input.cardId, option: input.option, counted: input.counted, at: input.now }],
        skipDuplicates: true,
      });
      return made.count === 1 ? 'stored' : 'answered';
    });
  }

  async function ride(input: { tenantId: string; userId: string; season: number; answers: Readonly<Record<string, number>>; only: readonly string[]; counted: boolean; had: number; now: Date }): Promise<'stored' | 'ridden' | 'left'> {
    const { tenantId, userId, season, counted } = input;
    return db.$transaction(async (tx) => {
      await lockPlayer(tx, userId, season);
      if (await leftSince(tx, userId, season, input.had)) return 'left';
      if ((await tx.valentineAnswer.count({ where: { userId, season, cardId: { in: [...input.only] } } })) > 0) return 'ridden';
      await tx.valentineAnswer.createMany({
        data: Object.entries(input.answers).map(([cardId, option]) => ({ tenantId, userId, season, cardId, option, counted, at: input.now })),
        skipDuplicates: true,
      });
      return 'stored';
    });
  }

  async function counts(tenantId: string, season: number, cardId: string, size: number): Promise<number[]> {
    const rows = await db.valentineAnswer.groupBy({ by: ['option'], where: { tenantId, season, cardId, counted: true }, _count: { _all: true } });
    const out = Array.from({ length: size }, () => 0);
    for (const r of rows) if (r.option >= 0 && r.option < size) out[r.option] = r._count._all;
    return out;
  }

  async function entry(userId: string, season: number): Promise<ValentineEntryRow | null> {
    const row = await db.valentineEntry.findUnique({ where: { userId_season: { userId, season } }, select: ENTRY });
    return row ? toEntry(row) : null;
  }

  async function join(input: { tenantId: string; userId: string; season: number; entry: rules.Entry; counted: boolean; had: number; now: Date }): Promise<ValentineEntryRow | 'closed' | 'left'> {
    const { tenantId, userId, season, now } = input;
    const data = { gender: input.entry.gender, into: [...input.entry.into], goal: input.entry.goal, contactKind: input.entry.contact.kind, contactValue: input.entry.contact.value, updatedAt: now };
    return db.$transaction(async (tx) => {
      await lock(tx, tenantId, season);
      if (await tx.valentineRun.findUnique({ where: { tenantId_season: { tenantId, season } }, select: { id: true } })) return 'closed';
      await lockPlayer(tx, userId, season);
      if (await leftSince(tx, userId, season, input.had)) return 'left';
      const row = await tx.valentineEntry.upsert({
        where: { userId_season: { userId, season } },
        create: { ...data, tenantId, userId, season, counted: input.counted, joinedAt: now },
        update: data,
        select: ENTRY,
      });
      return toEntry(row);
    });
  }

  async function leave(tenantId: string, userId: string, season: number): Promise<boolean> {
    return db.$transaction(async (tx) => {
      await lock(tx, tenantId, season);
      await lockPlayer(tx, userId, season);
      const [entries, given] = await Promise.all([tx.valentineEntry.deleteMany({ where: { userId, season } }), tx.valentineAnswer.deleteMany({ where: { userId, season } })]);
      const results = await tx.valentineResult.deleteMany({ where: { userId, season } });
      await tx.valentineResult.updateMany({ where: { partnerUserId: userId, season }, data: { partnerUserId: null } });
      return entries.count + given.count + results.count > 0;
    });
  }

  async function run(tenantId: string, season: number): Promise<ValentineRunRow | null> {
    return db.valentineRun.findUnique({ where: { tenantId_season: { tenantId, season } }, select: RUN });
  }

  async function result(userId: string, season: number): Promise<ValentineResultRow | null> {
    const row = await db.valentineResult.findUnique({ where: { userId_season: { userId, season } }, select: { userId: true, season: true, matched: true, partnerUserId: true, reason: true, shared: true, agreed: true, alike: true } });
    return row ? { ...row, reason: row.reason as rules.Unmatched | null } : null;
  }

  async function reach(viewerId: string, partnerId: string, season: number): Promise<{ handle: string; look: string; contact: rules.Contact } | null> {
    const [theirs, blocks] = await Promise.all([
      db.valentineEntry.findFirst({
        where: { userId: partnerId, season, user: { status: 'active', adultAttestedAt: { not: null }, minorSaidAt: null } },
        select: { contactKind: true, contactValue: true, user: { select: { publicHandle: true, look: true } } },
      }),
      db.block.count({ where: { OR: [{ blockerUserId: viewerId, blockedUserId: partnerId }, { blockerUserId: partnerId, blockedUserId: viewerId }] } }),
    ]);
    if (!theirs || !theirs.user.publicHandle || blocks > 0) return null;
    const look = character.isLook(theirs.user.look) ? theirs.user.look : character.called(theirs.user.publicHandle);
    return { handle: theirs.user.publicHandle, look, contact: { kind: theirs.contactKind as rules.ContactKind, value: theirs.contactValue } };
  }

  async function pair(input: {
    tenantId: string;
    season: number;
    engine: string;
    bank: number;
    now: Date;
    pair: (pool: readonly rules.Entrant[], blocked: (a: string, b: string) => boolean) => readonly ValentineOutcome[];
  }): Promise<ValentineRunRow | null> {
    const { tenantId, season } = input;
    return db.$transaction(async (tx) => {
      await lock(tx, tenantId, season);
      if (await tx.valentineRun.findUnique({ where: { tenantId_season: { tenantId, season } }, select: { id: true } })) return null;
      // Who may be paired: a real account, active and a member of this campus, that said it is 18 or over.
      const entries = await tx.valentineEntry.findMany({
        where: {
          tenantId,
          season,
          counted: true,
          user: { status: 'active', isSynthetic: false, adultAttestedAt: { not: null }, minorSaidAt: null, memberships: { some: { tenantId, status: 'active' } } },
        },
        select: { userId: true, gender: true, into: true, goal: true },
        orderBy: { userId: 'asc' },
      });
      const ids = entries.map((e) => e.userId);
      const [given, blocks] = await Promise.all([
        tx.valentineAnswer.findMany({ where: { season, userId: { in: ids } }, select: { userId: true, cardId: true, option: true } }),
        tx.block.findMany({ where: { blockerUserId: { in: ids }, blockedUserId: { in: ids } }, select: { blockerUserId: true, blockedUserId: true } }),
      ]);
      const byUser = new Map<string, Record<string, number>>(ids.map((id) => [id, {}]));
      for (const a of given) (byUser.get(a.userId) as Record<string, number>)[a.cardId] = a.option;
      const pool = entries.map((e): rules.Entrant => ({ id: e.userId, gender: e.gender as rules.Gender, into: e.into as rules.Gender[], goal: e.goal as rules.Goal, answers: byUser.get(e.userId) ?? {} }));
      const blocked = new Set(blocks.flatMap((b) => [`${b.blockerUserId}|${b.blockedUserId}`, `${b.blockedUserId}|${b.blockerUserId}`]));
      const outcomes = input.pair(pool, (a, b) => blocked.has(`${a}|${b}`));
      const count = (reason: rules.Unmatched): number => outcomes.filter((o) => o.partnerUserId === null && o.reason === reason).length;
      const made = await tx.valentineRun.create({
        data: {
          tenantId, season, engine: input.engine, bank: input.bank, ranAt: input.now,
          pool: outcomes.length,
          pairs: outcomes.filter((o) => o.partnerUserId !== null).length / 2,
          nobody: count('nobody'), low: count('low'), taken: count('taken'),
        },
        select: { id: true },
      });
      await tx.valentineResult.createMany({
        data: outcomes.map((o) => ({
          userId: o.userId, season, tenantId, runId: made.id,
          matched: o.partnerUserId !== null, partnerUserId: o.partnerUserId, reason: o.partnerUserId === null ? o.reason : null,
          shared: o.shared, agreed: o.agreed, alike: [...o.alike],
        })),
      });
      return tx.valentineRun.findUniqueOrThrow({ where: { id: made.id }, select: RUN });
      // Every pair of a big pool is compared inside the lock, which can take longer than the default five seconds.
    }, { maxWait: 10_000, timeout: 120_000 });
  }

  async function seasonsOf(userId: string): Promise<number[]> {
    const rows = await db.$queryRaw<Array<{ season: number }>>`
      SELECT season FROM valentine_entries WHERE user_id = ${userId}
      UNION SELECT season FROM valentine_answers WHERE user_id = ${userId}
      UNION SELECT season FROM valentine_results WHERE user_id = ${userId}
      ORDER BY 1`;
    return rows.map((r) => r.season);
  }

  async function held(): Promise<Array<{ tenantId: string; season: number }>> {
    return db.$queryRaw<Array<{ tenantId: string; season: number }>>`
      SELECT tenant_id AS "tenantId", season FROM valentine_entries
      UNION SELECT tenant_id, season FROM valentine_answers
      UNION SELECT tenant_id, season FROM valentine_results
      ORDER BY 1, 2`;
  }

  async function purge(tenantId: string, season: number, now: Date): Promise<void> {
    await db.$transaction(async (tx) => {
      await lock(tx, tenantId, season);
      await tx.valentineResult.deleteMany({ where: { tenantId, season } });
      await tx.valentineAnswer.deleteMany({ where: { tenantId, season } });
      await tx.valentineEntry.deleteMany({ where: { tenantId, season } });
      await tx.valentineRun.updateMany({ where: { tenantId, season, purgedAt: null }, data: { purgedAt: now } });
    });
  }

  async function tally(tenantId: string, season: number, anchors: readonly string[]): Promise<{ played: number; joined: number; ready: number }> {
    const [played, joined, ready] = await Promise.all([
      db.valentineAnswer.findMany({ where: { tenantId, season, counted: true }, distinct: ['userId'], select: { userId: true } }),
      db.valentineEntry.count({ where: { tenantId, season, counted: true } }),
      db.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(*) AS n FROM valentine_entries e
        WHERE e.tenant_id = ${tenantId} AND e.season = ${season} AND e.counted
          AND (SELECT count(*) FROM valentine_answers a WHERE a.user_id = e.user_id AND a.season = e.season AND a.card_id IN (${Prisma.join([...anchors])})) = ${anchors.length}`,
    ]);
    return { played: played.length, joined, ready: Number(ready[0]?.n ?? 0) };
  }

  return { answers, answer, ride, counts, entry, join, leave, run, result, reach, pair, seasonsOf, held, purge, tally };
}
