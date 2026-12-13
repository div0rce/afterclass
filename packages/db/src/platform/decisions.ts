// @quad/db — the decision contract's storage (ADR-0021): what observe() reads for the homepage card, the
// decisions delivered, their attributed outcome, the 24-hour sweep and the counts for staff. Every read
// and write names the player's campus as well as the player.
import type { Prisma } from '../generated/prisma/client.js';
import { realPlayer, type Db } from './shared.js';

export interface NewDecision {
  readonly tenantId: string;
  readonly userId: string;
  readonly surface: string;
  readonly policy: string;
  readonly action: string;
  readonly candidates: unknown;
  readonly now: Date;
}

export interface DecisionCount {
  readonly action: string;
  readonly delivered: number;
  readonly acted: number;
  readonly none: number;
  readonly open: number;
}

const utcDay = (at: Date): string => at.toISOString().slice(0, 10);

export function decisions(db: Db) {
  /**
   * The player's facts for the homepage card, in two cheap reads: whether they played Quad this UTC day,
   * and how many cells they painted that another real player has painted over since they last looked.
   * "Last looked" is their own last placement at the campus or the last territory card they were shown,
   * whichever is later; with neither, nothing has changed for them.
   */
  async function observeHome(input: { tenantId: string; userId: string; now: Date }): Promise<{ playedToday: boolean; territoryChanged: number }> {
    const [facts] = await db.$queryRaw<Array<{ played: boolean; since: Date | null }>>`
      SELECT
        EXISTS (SELECT 1 FROM game_days WHERE user_id = ${input.userId} AND game_id = 'quad' AND day = ${utcDay(input.now)}::date AND tenant_id = ${input.tenantId}) AS played,
        GREATEST(
          (SELECT max(created_at) FROM pixel_events WHERE tenant_id = ${input.tenantId} AND user_id = ${input.userId} AND type = 'PixelPlaced'),
          (SELECT max(created_at) FROM decisions WHERE tenant_id = ${input.tenantId} AND user_id = ${input.userId} AND action = 'territory')
        ) AS since`;
    const since = facts?.since ?? null;
    if (!since) return { playedToday: facts?.played ?? false, territoryChanged: 0 };
    // ponytail: reads the campus's cells painted since then; index pixels (tenant_id, placed_at) if canvases grow past ~100k cells.
    const [changed] = await db.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pixels p
      WHERE p.tenant_id = ${input.tenantId} AND p.owner_user_id <> ${input.userId} AND p.placed_at > ${since}
        AND ${realPlayer('p.owner_user_id')}
        AND EXISTS (SELECT 1 FROM pixel_events e WHERE e.canvas_id = p.canvas_id AND e.x = p.x AND e.y = p.y AND e.seq < p.seq
                    AND e.user_id = ${input.userId} AND e.type = 'PixelPlaced')`;
    return { playedToday: facts?.played ?? false, territoryChanged: changed?.n ?? 0 };
  }

  /** present(): store a decision as delivered. Returns its id. */
  async function record(input: NewDecision): Promise<string> {
    const row = await db.decision.create({
      data: {
        tenantId: input.tenantId, userId: input.userId, surface: input.surface, policy: input.policy, action: input.action,
        candidates: input.candidates as Prisma.InputJsonValue, createdAt: input.now,
      },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * attributeOutcome(): the player acted on their own open decision inside the window. One conditional
   * update, so a repeat, a late act, another player's id or a NO_ACTION decision changes nothing.
   */
  async function act(input: { id: string; tenantId: string; userId: string; now: Date; windowMs: number }): Promise<boolean> {
    const changed = await db.decision.updateMany({
      where: {
        id: input.id, tenantId: input.tenantId, userId: input.userId, outcome: null, action: { not: 'none' },
        createdAt: { gte: new Date(input.now.getTime() - input.windowMs) },
      },
      data: { outcome: 'acted', outcomeAt: input.now },
    });
    return changed.count === 1;
  }

  /** The sweep: an explicit `none` for every open decision older than the window, then delete the expired. */
  async function sweep(input: { now: Date; windowMs: number; keepBefore: Date }): Promise<{ closed: number; deleted: number }> {
    const closed = await db.decision.updateMany({
      where: { outcome: null, createdAt: { lt: new Date(input.now.getTime() - input.windowMs) } },
      data: { outcome: 'none', outcomeAt: input.now },
    });
    const deleted = await db.decision.deleteMany({ where: { createdAt: { lt: input.keepBefore } } });
    return { closed: closed.count, deleted: deleted.count };
  }

  /** Per action since a day: delivered and how each closed. Load-test accounts are left out. */
  async function counts(since: Date, tenantId: string | null): Promise<DecisionCount[]> {
    return db.$queryRaw<DecisionCount[]>`
      SELECT action, count(*)::int AS delivered,
        count(*) FILTER (WHERE outcome = 'acted')::int AS acted,
        count(*) FILTER (WHERE outcome = 'none')::int AS none,
        count(*) FILTER (WHERE outcome IS NULL)::int AS open
      FROM decisions
      WHERE created_at >= ${since} AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId}) AND ${realPlayer('user_id')}
      GROUP BY action ORDER BY action`;
  }

  return { observeHome, record, act, sweep, counts };
}
