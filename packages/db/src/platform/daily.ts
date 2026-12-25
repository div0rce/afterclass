// @quad/db — the daily game's storage (docs/DAILY.md §6): the prompt bank, the five prompts a campus
// day asks, runs (one per player or guest per day) and plays (one per run per prompt). Every step of a
// run happens in one transaction under the run's row lock, so two requests for the same run never
// interleave and a prompt is never sent twice. Points are worked out by @quad/core `daily` from what
// is stored here; this file only stores and counts.
//
// A counted player is a campus account that is not a load-test account. Guests and load-test accounts
// are never in a count (docs/TESTING.md "Synthetic accounts").
import { daily as contracts } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db, Tx } from './shared.js';

const FACTS_PER_DAY = 4;
const OPINIONS_PER_DAY = 1;

export type RunOwner = { readonly userId: string } | { readonly guestKey: string };

export interface DailyPromptFull {
  readonly id: string;
  readonly kind: contracts.PromptKind;
  readonly text: string;
  readonly answers: contracts.ListedAnswer[];
}

/** A prompt of the bank as staff see it, before the keep-or-retire rule is applied. */
export interface DailyBankRow {
  readonly id: string;
  readonly kind: contracts.PromptKind;
  readonly text: string;
  readonly status: contracts.PromptStatus;
  readonly answers: contracts.ListedAnswer[];
  readonly lastDay: string | null;
  readonly players: number | null;
  readonly entropyBits: number | null;
  readonly topShare: number | null;
  /** What the entropy check made of its day. Null until a day has measured it. */
  readonly check: contracts.PromptCheck | null;
}

export interface DailyDayRow {
  readonly day: string;
  readonly settledAt: Date | null;
  readonly players: number | null;
  /** In the order they are asked. */
  readonly prompts: DailyPromptFull[];
}

export interface DailyPlayRow {
  readonly position: number;
  readonly promptId: string;
  readonly servedAt: Date;
  readonly answeredAt: Date | null;
  readonly typed: string | null;
  readonly answerId: string | null;
  readonly addedLate: boolean;
  readonly provisional: number | null;
  readonly settled: number | null;
}

export interface DailyRunRow {
  readonly id: string;
  readonly tenantId: string;
  readonly day: string;
  readonly userId: string | null;
  readonly startedAt: Date;
  readonly finishedAt: Date | null;
  readonly provisional: number | null;
  readonly settled: number | null;
  readonly scorePaid: number | null;
  readonly plays: DailyPlayRow[];
}

/** Counted players sent each prompt, and how many of them gave each listed answer. */
export type DailyCounts = ReadonlyMap<string, { readonly players: number; readonly answers: ReadonlyMap<string, number> }>;

/** A settled run whose score has not been paid yet. */
export interface SettledRun {
  readonly runId: string;
  readonly userId: string;
  readonly day: string;
  readonly score: number;
  readonly counted: boolean;
}

const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
const asDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

const PLAY_SELECT = { position: true, promptId: true, servedAt: true, answeredAt: true, typed: true, answerId: true, addedLate: true, provisional: true, settled: true } as const;
const RUN_SELECT = { id: true, tenantId: true, day: true, userId: true, startedAt: true, finishedAt: true, provisional: true, settled: true, scorePaid: true, plays: { select: PLAY_SELECT, orderBy: { position: 'asc' } } } as const;

type RunPayload = Prisma.DailyRunGetPayload<{ select: typeof RUN_SELECT }>;
const toRun = (r: RunPayload): DailyRunRow => ({ ...r, day: dayOf(r.day) });

const ownerWhere = (tenantId: string, day: string, owner: RunOwner): Prisma.DailyRunWhereInput =>
  'userId' in owner ? { tenantId, day: asDate(day), userId: owner.userId } : { guestKey: owner.guestKey, tenantId, day: asDate(day) };

async function lockRun(tx: Tx, runId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM daily_runs WHERE id = ${runId} FOR UPDATE`;
}

async function readPrompts(conn: Conn, ids: readonly string[]): Promise<DailyPromptFull[]> {
  const rows = await conn.dailyPrompt.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, kind: true, text: true, answers: { select: { id: true, label: true, aliases: true }, orderBy: { createdAt: 'asc' } } },
  });
  const byId = new Map(rows.map((r) => [r.id, { ...r, kind: r.kind as contracts.PromptKind }]));
  return ids.flatMap((id) => {
    const p = byId.get(id);
    return p ? [p] : [];
  });
}

/** The counts of one day, over counted players only. */
async function countDay(conn: Conn, tenantId: string, day: string): Promise<DailyCounts> {
  const rows = await conn.$queryRaw<Array<{ promptId: string; answerId: string | null; n: number }>>`
    SELECT p.prompt_id AS "promptId", p.answer_id AS "answerId", count(*)::int AS n
    FROM daily_plays p
    JOIN daily_runs r ON r.id = p.run_id
    JOIN "User" u ON u.id = r.user_id AND NOT u."isSynthetic"
    WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date
    GROUP BY p.prompt_id, p.answer_id`;
  const out = new Map<string, { players: number; answers: Map<string, number> }>();
  for (const row of rows) {
    let prompt = out.get(row.promptId);
    if (!prompt) out.set(row.promptId, (prompt = { players: 0, answers: new Map() }));
    prompt.players += row.n;
    if (row.answerId !== null) prompt.answers.set(row.answerId, row.n);
  }
  return out;
}

type StoredPrompt = Omit<DailyBankRow, 'kind' | 'status' | 'lastDay' | 'check'> & { kind: string; status: string; lastDay: Date | null; checked: string | null };

function bankRow({ checked, ...r }: StoredPrompt): DailyBankRow {
  return { ...r, kind: r.kind as contracts.PromptKind, status: r.status as contracts.PromptStatus, lastDay: r.lastDay ? dayOf(r.lastDay) : null, check: checked as contracts.PromptCheck | null };
}

export function daily(db: Db) {
  // ---- The prompt bank ---------------------------------------------------------------------------

  async function make(tx: Tx, tenantId: string, draft: contracts.DailyPromptDraft, byUserId: string): Promise<string> {
    const made = await tx.dailyPrompt.create({
      data: {
        tenantId,
        kind: draft.kind,
        text: draft.text.trim(),
        createdBy: byUserId,
        answers: { create: draft.answers.map((a) => ({ label: a.label.trim(), aliases: [...(a.aliases ?? [])].map((x) => x.trim()) })) },
      },
      select: { id: true },
    });
    return made.id;
  }

  async function createPrompts(tenantId: string, drafts: readonly contracts.DailyPromptDraft[], byUserId: string): Promise<string[]> {
    return db.$transaction(async (tx) => {
      const ids: string[] = [];
      for (const draft of drafts) ids.push(await make(tx, tenantId, draft, byUserId));
      return ids;
    });
  }

  /**
   * Use a proven prompt again as a new draft, once: the look for a copy still waiting and the new draft
   * are one step under a lock on the campus and the text, so two requests at once make one draft.
   */
  async function reuse(tenantId: string, id: string, byUserId: string): Promise<{ id: string } | 'missing' | 'not_proven' | 'waiting'> {
    return db.$transaction(async (tx) => {
      const row = await tx.dailyPrompt.findFirst({ where: { id, tenantId }, select: { kind: true, text: true, status: true, answers: { select: { id: true, label: true, aliases: true }, orderBy: { createdAt: 'asc' } } } });
      if (!row) return 'missing';
      if (row.status !== 'proven') return 'not_proven';
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`daily-reuse:${tenantId}:${row.text}`}, 0))`;
      if ((await tx.dailyPrompt.count({ where: { tenantId, text: row.text, lastDay: null, status: { in: ['draft', 'approved'] } } })) > 0) return 'waiting';
      return { id: await make(tx, tenantId, contracts.asDraft({ kind: row.kind as contracts.PromptKind, text: row.text, answers: row.answers }), byUserId) };
    });
  }

  async function listPrompts(tenantId: string, status: contracts.PromptStatus | null, limit: number, skip = 0): Promise<DailyBankRow[]> {
    const rows = await db.dailyPrompt.findMany({
      where: { tenantId, ...(status ? { status } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
      skip,
      select: { id: true, kind: true, text: true, status: true, lastDay: true, players: true, entropyBits: true, topShare: true, checked: true, answers: { select: { id: true, label: true, aliases: true }, orderBy: { createdAt: 'asc' } } },
    });
    return rows.map(bankRow);
  }

  /** One prompt of this campus with its answers, or null. */
  async function prompt(tenantId: string, id: string): Promise<DailyBankRow | null> {
    const row = await db.dailyPrompt.findFirst({ where: { id, tenantId }, select: { id: true, kind: true, text: true, status: true, lastDay: true, players: true, entropyBits: true, topShare: true, checked: true, answers: { select: { id: true, label: true, aliases: true }, orderBy: { createdAt: 'asc' } } } });
    return row ? bankRow(row) : null;
  }

  /** Move a prompt between draft, approved and retired. False when it is not this campus's. */
  async function setStatus(tenantId: string, id: string, status: contracts.PromptStatus, byUserId: string, now: Date): Promise<boolean> {
    const res = await db.dailyPrompt.updateMany({ where: { id, tenantId }, data: { status, ...(status === 'approved' ? { approvedBy: byUserId, approvedAt: now } : {}) } });
    return res.count > 0;
  }

  /** Approved prompts that have never run, by kind: what is left to ask. */
  async function bank(tenantId: string): Promise<{ fact: number; opinion: number; draft: number }> {
    const rows = await db.dailyPrompt.groupBy({ by: ['kind', 'status'], where: { tenantId, OR: [{ status: 'draft' }, { status: 'approved', lastDay: null }] }, _count: { _all: true } });
    const count = (kind: string, status: string): number => rows.find((r) => r.kind === kind && r.status === status)?._count._all ?? 0;
    return { fact: count('fact', 'approved'), opinion: count('opinion', 'approved'), draft: count('fact', 'draft') + count('opinion', 'draft') };
  }

  // ---- A day ---------------------------------------------------------------------------------------

  /**
   * The day's prompts. The first request of a campus day picks them: four approved fact prompts and one
   * approved opinion prompt that have never run, oldest approval first, the opinion asked last. Null
   * when the bank cannot fill a day: then there is no game that day, and nothing is made up.
   */
  async function openDay(tenantId: string, day: string, create: boolean): Promise<DailyDayRow | null> {
    const read = async (conn: Conn): Promise<DailyDayRow | null> => {
      const row = await conn.dailyDay.findUnique({ where: { tenantId_day: { tenantId, day: asDate(day) } }, select: { promptIds: true, settledAt: true, players: true } });
      return row ? { day, settledAt: row.settledAt, players: row.players, prompts: await readPrompts(conn, row.promptIds) } : null;
    };
    const found = await read(db);
    if (found || !create) return found;
    return db.$transaction(async (tx) => {
      // One picker per campus day: a second request waits here and then reads what the first stored.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`daily:${tenantId}:${day}`}))`;
      const again = await read(tx);
      if (again) return again;
      const pick = (kind: string, take: number) =>
        tx.dailyPrompt.findMany({ where: { tenantId, kind, status: 'approved', lastDay: null }, orderBy: [{ approvedAt: 'asc' }, { id: 'asc' }], take, select: { id: true } });
      const [facts, opinions] = [await pick('fact', FACTS_PER_DAY), await pick('opinion', OPINIONS_PER_DAY)];
      if (facts.length < FACTS_PER_DAY || opinions.length < OPINIONS_PER_DAY) return null;
      const promptIds = [...facts, ...opinions].map((p) => p.id);
      await tx.dailyDay.create({ data: { tenantId, day: asDate(day), promptIds } });
      await tx.dailyPrompt.updateMany({ where: { id: { in: promptIds } }, data: { lastDay: asDate(day) } });
      return read(tx);
    });
  }

  /**
   * Whether `day` has a game: its prompts are picked, or the bank can still fill it. Reads only, so a
   * page that just wants to know never picks a day's prompts or waits for the one that does.
   */
  async function hasGame(tenantId: string, day: string): Promise<boolean> {
    if ((await db.dailyDay.count({ where: { tenantId, day: asDate(day) } })) > 0) return true;
    const left = await bank(tenantId);
    return left.fact >= FACTS_PER_DAY && left.opinion >= OPINIONS_PER_DAY;
  }

  const counts = (tenantId: string, day: string): Promise<DailyCounts> => countDay(db, tenantId, day);

  // ---- A run ---------------------------------------------------------------------------------------

  async function run(tenantId: string, day: string, owner: RunOwner): Promise<DailyRunRow | null> {
    const row = await db.dailyRun.findFirst({ where: ownerWhere(tenantId, day, owner), select: RUN_SELECT });
    return row ? toRun(row) : null;
  }

  /**
   * Move a run on to `now`: make it if this is the start, close the open prompt if its time
   * (`limitMs`) has run out, and send the next prompt when none is open and some are left. A prompt
   * still inside its time is left alone, so asking twice never restarts a clock.
   */
  /** `created` says this call made the run: of two starts at once, one made it and the other found it. */
  async function advance(input: { tenantId: string; day: string; owner: RunOwner; promptIds: readonly string[]; now: Date; limitMs: number }): Promise<DailyRunRow & { readonly created: boolean }> {
    const { tenantId, day, owner, promptIds, now, limitMs } = input;
    return db.$transaction(async (tx) => {
      let found = await tx.dailyRun.findFirst({ where: ownerWhere(tenantId, day, owner), select: { id: true } });
      const created = !found;
      if (!found) {
        try {
          found = await tx.dailyRun.create({ data: { tenantId, day: asDate(day), startedAt: now, ...('userId' in owner ? { userId: owner.userId } : { guestKey: owner.guestKey }) }, select: { id: true } });
        } catch (err) {
          // Two starts at once: the other one made the run. Outside this failed transaction, read it.
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new StartRace();
          throw err;
        }
      }
      await lockRun(tx, found.id);
      const current = toRun(await tx.dailyRun.findUniqueOrThrow({ where: { id: found.id }, select: RUN_SELECT }));
      if (current.finishedAt) return { ...current, created };
      const open = current.plays.find((p) => p.answeredAt === null);
      if (open && now.getTime() <= open.servedAt.getTime() + limitMs) return { ...current, created };
      if (open) await tx.dailyPlay.update({ where: { runId_position: { runId: current.id, position: open.position } }, data: { answeredAt: new Date(open.servedAt.getTime() + limitMs) } });
      const next = current.plays.length + 1;
      const promptId = promptIds[next - 1];
      if (promptId !== undefined) await tx.dailyPlay.create({ data: { runId: current.id, position: next, promptId, servedAt: now } });
      return { ...toRun(await tx.dailyRun.findUniqueOrThrow({ where: { id: current.id }, select: RUN_SELECT })), created };
    }).catch(async (err: unknown) => {
      if (err instanceof StartRace) return { ...(await advance(input)), created: false };
      throw err;
    });
  }

  /**
   * Store the answer to the open prompt at `position` and send the next one. Null when that prompt is
   * not the open one (answered already, or never sent): nothing is stored. `late` answers are stored
   * as no answer.
   */
  async function answer(input: { runId: string; position: number; typed: string | null; answerId: string | null; promptIds: readonly string[]; now: Date }): Promise<DailyRunRow | null> {
    const { runId, position, promptIds, now } = input;
    return db.$transaction(async (tx) => {
      await lockRun(tx, runId);
      const open = await tx.dailyPlay.findUnique({ where: { runId_position: { runId, position } }, select: { answeredAt: true } });
      const finished = await tx.dailyRun.findUnique({ where: { id: runId }, select: { finishedAt: true } });
      if (!open || open.answeredAt !== null || !finished || finished.finishedAt !== null) return null;
      await tx.dailyPlay.update({ where: { runId_position: { runId, position } }, data: { answeredAt: now, typed: input.typed, answerId: input.answerId } });
      const promptId = promptIds[position];
      if (promptId !== undefined) await tx.dailyPlay.create({ data: { runId, position: position + 1, promptId, servedAt: now } });
      return toRun(await tx.dailyRun.findUniqueOrThrow({ where: { id: runId }, select: RUN_SELECT }));
    });
  }

  /** Close a run whose prompts are all answered, with its provisional points. False when it was closed already. */
  async function finish(runId: string, points: ReadonlyMap<number, number>, now: Date): Promise<boolean> {
    return db.$transaction(async (tx) => {
      await lockRun(tx, runId);
      const closed = await tx.dailyRun.updateMany({ where: { id: runId, finishedAt: null }, data: { finishedAt: now, provisional: [...points.values()].reduce((sum, p) => sum + p, 0) } });
      if (closed.count === 0) return false;
      for (const [position, provisional] of points) await tx.dailyPlay.update({ where: { runId_position: { runId, position } }, data: { provisional } });
      return true;
    });
  }

  /**
   * Hand a guest's run to a campus account: theirs from then on, counted and ranked like any other.
   * Refused when the token names no run of this campus day, the day has settled, or the account has
   * already played it.
   */
  async function claim(input: { tenantId: string; day: string; guestKey: string; userId: string }): Promise<DailyRunRow | 'none' | 'played'> {
    const { tenantId, day, guestKey, userId } = input;
    return db.$transaction(async (tx) => {
      const guest = await tx.dailyRun.findFirst({ where: { guestKey, tenantId, day: asDate(day) }, select: { id: true } });
      if (!guest) return 'none';
      await lockRun(tx, guest.id);
      const settled = await tx.dailyDay.findUnique({ where: { tenantId_day: { tenantId, day: asDate(day) } }, select: { settledAt: true } });
      if (!settled || settled.settledAt !== null) return 'none';
      if (await tx.dailyRun.findFirst({ where: { tenantId, day: asDate(day), userId }, select: { id: true } })) return 'played';
      const moved = await tx.dailyRun.updateMany({ where: { id: guest.id, guestKey }, data: { userId, guestKey: null } });
      if (moved.count === 0) return 'none';
      return toRun(await tx.dailyRun.findUniqueOrThrow({ where: { id: guest.id }, select: RUN_SELECT }));
    });
  }

  // ---- Settling ------------------------------------------------------------------------------------

  /** Campus days before `today` that have a game and are not settled, oldest first. */
  async function unsettled(tenantId: string, today: string): Promise<string[]> {
    const rows = await db.dailyDay.findMany({ where: { tenantId, settledAt: null, day: { lt: asDate(today) } }, orderBy: { day: 'asc' }, select: { day: true } });
    return rows.map((r) => dayOf(r.day));
  }

  /**
   * Settle one campus day, once: delete the guest runs nobody claimed, close every run still open,
   * score every play with `score` (@quad/core `daily.settleDay`) and store the points, each run's
   * total, the day's player count and each prompt's measured spread. False when the day is settled
   * already or has no game. All of it in one transaction under the day's row lock.
   */
  async function settle(
    tenantId: string,
    day: string,
    now: Date,
    score: (plays: readonly contracts.StoredPlay[]) => { readonly plays: readonly contracts.SettledPlay[]; readonly prompts: readonly contracts.PromptStats[] },
  ): Promise<boolean> {
    return db.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<Array<{ settled: boolean }>>`
          SELECT settled_at IS NOT NULL AS settled FROM daily_days WHERE tenant_id = ${tenantId} AND day = ${day}::date FOR UPDATE`;
        if (locked.length === 0 || locked[0]?.settled) return false;
        await tx.dailyRun.deleteMany({ where: { tenantId, day: asDate(day), userId: null } });
        await tx.dailyRun.updateMany({ where: { tenantId, day: asDate(day), finishedAt: null }, data: { finishedAt: now } });
        const rows = await tx.$queryRaw<Array<{ runId: string; userId: string; position: number; promptId: string; answerId: string | null; counted: boolean }>>`
          SELECT p.run_id AS "runId", r.user_id AS "userId", p.position, p.prompt_id AS "promptId", p.answer_id AS "answerId", NOT u."isSynthetic" AS counted
          FROM daily_plays p
          JOIN daily_runs r ON r.id = p.run_id
          JOIN "User" u ON u.id = r.user_id
          WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date
          ORDER BY p.run_id, p.position`;
        const result = score(rows);
        const positions = new Map(rows.map((r) => [`${r.runId}:${r.promptId}`, r.position]));
        const settledPlays = result.plays.map((p) => ({ runId: p.runId, position: positions.get(`${p.runId}:${p.promptId}`) as number, points: p.points }));
        if (settledPlays.length > 0) {
          await tx.$executeRaw`
            UPDATE daily_plays p SET settled = s.points
            FROM unnest(${settledPlays.map((p) => p.runId)}::text[], ${settledPlays.map((p) => p.position)}::int[], ${settledPlays.map((p) => p.points)}::int[]) AS s(run_id, position, points)
            WHERE p.run_id = s.run_id AND p.position = s.position`;
        }
        // A run with no play (started and never sent a prompt) still settles, at 0.
        await tx.$executeRaw`
          UPDATE daily_runs r SET settled = coalesce((SELECT sum(p.settled) FROM daily_plays p WHERE p.run_id = r.id), 0)::int
          WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date`;
        // The entropy check (docs/DAILY.md §3): a prompt that passed joins the proven bank, one that failed
        // is retired, and one too few answered keeps its status. A prompt staff already retired stays retired.
        for (const stats of result.prompts) {
          await tx.dailyPrompt.update({ where: { id: stats.promptId }, data: { players: stats.players, entropyBits: stats.entropyBits, topShare: stats.topShare, checked: stats.check } });
          if (stats.check !== 'thin') await tx.dailyPrompt.updateMany({ where: { id: stats.promptId, status: 'approved' }, data: { status: stats.check } });
        }
        const players = await tx.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM daily_runs r JOIN "User" u ON u.id = r.user_id AND NOT u."isSynthetic"
          WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date`;
        await tx.dailyDay.update({ where: { tenantId_day: { tenantId, day: asDate(day) } }, data: { settledAt: now, players: players[0]?.n ?? 0 } });
        return true;
      },
      { timeout: 60_000 },
    );
  }

  /** Settled runs of a campus whose score has not been paid (or recorded as paying nothing) yet. */
  async function unpaid(tenantId: string): Promise<SettledRun[]> {
    return db.$queryRaw<SettledRun[]>`
      SELECT r.id AS "runId", r.user_id AS "userId", to_char(r.day, 'YYYY-MM-DD') AS day, r.settled AS score, NOT u."isSynthetic" AS counted
      FROM daily_runs r JOIN "User" u ON u.id = r.user_id
      WHERE r.tenant_id = ${tenantId} AND r.settled IS NOT NULL AND r.score_paid IS NULL
      ORDER BY r.day, r.id`;
  }

  /** Record what a run's settled score paid, so the result can say so. */
  async function paid(runId: string, tickets: number): Promise<void> {
    await db.dailyRun.update({ where: { id: runId }, data: { scorePaid: tickets } });
  }

  /** Each counted player's settled score on a day. */
  async function scores(tenantId: string, day: string): Promise<Array<{ id: string; score: number }>> {
    return db.$queryRaw<Array<{ id: string; score: number }>>`
      SELECT r.user_id AS id, r.settled AS score
      FROM daily_runs r JOIN "User" u ON u.id = r.user_id AND NOT u."isSynthetic"
      WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date AND r.settled IS NOT NULL`;
  }

  /** Each counted player's provisional score on a day, finished games only: the places held before the day settles. */
  async function standing(tenantId: string, day: string): Promise<Array<{ id: string; score: number }>> {
    return db.$queryRaw<Array<{ id: string; score: number }>>`
      SELECT r.user_id AS id, coalesce(r.provisional, 0)::int AS score
      FROM daily_runs r JOIN "User" u ON u.id = r.user_id AND NOT u."isSynthetic"
      WHERE r.tenant_id = ${tenantId} AND r.day = ${day}::date AND r.finished_at IS NOT NULL`;
  }

  /** The latest settled day of a campus on or before `day`, or null. */
  async function lastSettled(tenantId: string, day: string): Promise<string | null> {
    const row = await db.dailyDay.findFirst({ where: { tenantId, settledAt: { not: null }, day: { lte: asDate(day) } }, orderBy: { day: 'desc' }, select: { day: true } });
    return row ? dayOf(row.day) : null;
  }

  /** Settled days of a campus from `since` to `until` (both campus days, inclusive), newest first. */
  async function settledDays(tenantId: string, since: string, until: string): Promise<string[]> {
    const rows = await db.dailyDay.findMany({ where: { tenantId, settledAt: { not: null }, day: { gte: asDate(since), lte: asDate(until) } }, orderBy: { day: 'desc' }, select: { day: true } });
    return rows.map((r) => dayOf(r.day));
  }

  // ---- Upvotes on a settled day's opinion split (docs/FEED.md §7.9) ---------------------------------

  /** Upvotes for each answer of a campus day, from counted players only. */
  async function votes(tenantId: string, day: string): Promise<Map<string, number>> {
    const rows = await db.$queryRaw<Array<{ answerId: string; n: number }>>`
      SELECT v.answer_id AS "answerId", count(*)::int AS n
      FROM daily_votes v
      JOIN "User" u ON u.id = v.user_id AND NOT u."isSynthetic"
      WHERE v.tenant_id = ${tenantId} AND v.day = ${day}::date
      GROUP BY v.answer_id`;
    return new Map(rows.map((r) => [r.answerId, r.n]));
  }

  /** The answer a player upvoted on each of these campus days. */
  async function myVotes(tenantId: string, userId: string, days: readonly string[]): Promise<Map<string, string>> {
    if (days.length === 0) return new Map();
    const rows = await db.dailyVote.findMany({ where: { tenantId, userId, day: { in: days.map(asDate) } }, select: { day: true, answerId: true } });
    return new Map(rows.map((r) => [dayOf(r.day), r.answerId]));
  }

  /** Stores a player's upvote for a day unless they have one, and answers the one that stands. */
  async function vote(tenantId: string, day: string, userId: string, answerId: string): Promise<string> {
    await db.dailyVote.createMany({ data: [{ tenantId, day: asDate(day), userId, answerId }], skipDuplicates: true });
    const row = await db.dailyVote.findUnique({ where: { tenantId_day_userId: { tenantId, day: asDate(day), userId } }, select: { answerId: true } });
    return row?.answerId ?? answerId;
  }

  // ---- Review: answers typed that were not on the list ---------------------------------------------

  /** Unlisted answers nobody has looked at, most players first. Guests' are left out: only a campus account's answer is worth a person's time. */
  async function reviews(tenantId: string, limit: number): Promise<contracts.DailyReviewRow[]> {
    const rows = await db.$queryRaw<Array<Omit<contracts.DailyReviewRow, 'answers'>>>`
      SELECT p.prompt_id AS "promptId", q.text AS prompt, p.typed, count(DISTINCT r.user_id)::int AS players, to_char(max(r.day), 'YYYY-MM-DD') AS day
      FROM daily_plays p
      JOIN daily_runs r ON r.id = p.run_id AND r.user_id IS NOT NULL
      JOIN daily_prompts q ON q.id = p.prompt_id
      WHERE r.tenant_id = ${tenantId} AND p.typed IS NOT NULL AND p.answer_id IS NULL AND p.reviewed_at IS NULL
      GROUP BY p.prompt_id, q.text, p.typed
      ORDER BY players DESC, max(r.day) DESC, p.typed
      LIMIT ${limit}`;
    const listed = await db.dailyAnswer.findMany({ where: { promptId: { in: [...new Set(rows.map((r) => r.promptId))] } }, orderBy: { createdAt: 'asc' }, select: { id: true, label: true, promptId: true } });
    return rows.map((r) => ({ ...r, answers: listed.filter((a) => a.promptId === r.promptId).map((a) => ({ id: a.id, label: a.label })) }));
  }

  /** How many prompts this campus holds in each status: the whole bank, whatever a list shows of it. */
  async function statusCounts(tenantId: string): Promise<Record<contracts.PromptStatus, number>> {
    const rows = await db.dailyPrompt.groupBy({ by: ['status'], where: { tenantId }, _count: { _all: true } });
    const of = (status: contracts.PromptStatus): number => rows.find((r) => r.status === status)?._count._all ?? 0;
    return { draft: of('draft'), approved: of('approved'), proven: of('proven'), retired: of('retired') };
  }

  /**
   * Decide an unlisted answer. Dismissed: marked looked-at, nothing else. Accepted: it becomes a new
   * listed answer (`label`) or another spelling of one (`answerId`), and every play of it on a day that
   * has not settled is matched to it, so it is scored when that day settles. Returns how many plays
   * that was, null when the prompt or answer is not this campus's, or `full` when that answer already
   * holds as many spellings, or the prompt as many answers, as a draft may (so the bank still saves and comes back in whole).
   */
  async function review(input: { tenantId: string; promptId: string; typed: string; accept: { answerId: string } | { label: string } | null; now: Date }): Promise<number | 'full' | null> {
    const { tenantId, promptId, typed, accept, now } = input;
    return db.$transaction(async (tx) => {
      if (!(await tx.dailyPrompt.findFirst({ where: { id: promptId, tenantId }, select: { id: true } }))) return null;
      let answerId: string | null = null;
      if (accept && 'answerId' in accept) {
        const held = await tx.$queryRaw<Array<{ n: number }>>`SELECT cardinality(aliases)::int AS n FROM daily_answers WHERE id = ${accept.answerId} AND prompt_id = ${promptId} FOR UPDATE`;
        if (held[0] === undefined) return null;
        if (held[0].n >= contracts.MAX_ALIASES) return 'full';
        await tx.dailyAnswer.update({ where: { id: accept.answerId }, data: { aliases: { push: typed } } });
        answerId = accept.answerId;
      } else if (accept) {
        // A lock of its own for the count: the prompt's row is the settle's to lock, after the plays.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`daily-answers:${promptId}`}, 0))`;
        if ((await tx.dailyAnswer.count({ where: { promptId } })) >= contracts.MAX_ANSWERS) return 'full';
        answerId = (await tx.dailyAnswer.create({ data: { promptId, label: accept.label, aliases: accept.label === typed ? [] : [typed] }, select: { id: true } })).id;
      }
      let rescored = 0;
      if (answerId !== null) {
        rescored = await tx.$executeRaw`
          UPDATE daily_plays p SET answer_id = ${answerId}, added_late = true
          FROM daily_runs r JOIN daily_days d ON d.tenant_id = r.tenant_id AND d.day = r.day AND d.settled_at IS NULL
          WHERE r.id = p.run_id AND p.prompt_id = ${promptId} AND p.typed = ${typed} AND p.answer_id IS NULL`;
      }
      await tx.dailyPlay.updateMany({ where: { promptId, typed, reviewedAt: null }, data: { reviewedAt: now } });
      return rescored;
    });
  }

  return { createPrompts, reuse, listPrompts, statusCounts, prompt, setStatus, bank, openDay, hasGame, counts, run, advance, answer, finish, claim, unsettled, settle, unpaid, paid, scores, standing, lastSettled, settledDays, votes, myVotes, vote, reviews, review };
}

class StartRace extends Error {}

export type DailyRepository = ReturnType<typeof daily>;
