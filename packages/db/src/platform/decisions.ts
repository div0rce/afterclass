// @quad/db — the decision contract's storage (ADR-0021): what observe() reads for the homepage card, the
// decisions delivered, their attributed outcome, the 24-hour sweep and the counts for staff. Every read
// and write names the player's campus as well as the player.
import { Prisma } from '../generated/prisma/client.js';
import { realPlayer, rolledBackPlacementIds, type Db } from './shared.js';

export interface NewDecision {
  readonly tenantId: string;
  readonly userId: string;
  readonly surface: string;
  readonly policy: string;
  readonly action: string;
  readonly candidates: unknown;
  /** The policy versions that produced it (docs/SENTINEL.md §2). At least one; the database refuses none or an unknown id. */
  readonly policyVersions: readonly string[];
  /** What the brain made of the same options (ADR-0035); left out when it was not asked. */
  readonly thought?: unknown;
  readonly now: Date;
}

/** One cell of the player's painted over since they last looked. `painter` never leaves the server. */
export interface ChangedCellRow {
  readonly canvasId: string;
  readonly x: number;
  readonly y: number;
  readonly painter: string;
  readonly at: Date;
}

export interface DecisionCount {
  readonly action: string;
  readonly delivered: number;
  readonly acted: number;
  readonly none: number;
  readonly open: number;
  /** The policy versions behind these decisions. */
  readonly policies: string[];
}

export function decisions(db: Db) {
  /**
   * The one territory read (ADR-0021 §4, ADR-0022): every cell the player held at `since` that another
   * real player has painted over after it, with who and when. "Held" is read from the surviving placement
   * history, so a placement a moderator rolled back is nobody's, and a rollback is never a player painting
   * over you. The homepage card counts these cells and Quad Pulse groups them into regions, so the two
   * never disagree. Campus-scoped.
   */
  async function changedCells(input: { tenantId: string; userId: string; since: Date }): Promise<ChangedCellRow[]> {
    const rolledBack = await rolledBackPlacementIds(db, { tenantId: input.tenantId });
    // ponytail: reads the campus's cells painted since then; index pixels (tenant_id, placed_at) if canvases grow past ~100k cells.
    // Measured against Quiver over a recorded term archive: docs/PERFORMANCE.md §21d.
    return db.$queryRaw<ChangedCellRow[]>`
      SELECT p.canvas_id AS "canvasId", p.x, p.y, p.owner_user_id AS painter, p.placed_at AS at FROM pixels p
      WHERE p.tenant_id = ${input.tenantId} AND p.owner_user_id <> ${input.userId} AND p.placed_at > ${input.since}
        AND ${realPlayer('p.owner_user_id')}
        AND (SELECT e.user_id FROM pixel_events e
             WHERE e.canvas_id = p.canvas_id AND e.x = p.x AND e.y = p.y AND e.type = 'PixelPlaced' AND e.created_at <= ${input.since}
               AND NOT (e.id = ANY(${rolledBack}::text[]))
             ORDER BY e.seq DESC LIMIT 1) = ${input.userId}
      ORDER BY p.canvas_id, p.y, p.x`;
  }

  /**
   * The player's facts for the homepage card: when they last placed a pixel at the campus, and the cells
   * they held when they last looked that another real player has painted over since (`changedCells`).
   * "Last looked" is their own last placement or the last territory card they were shown, whichever is
   * later; with neither, nothing has changed for them.
   */
  async function observeHome(input: { tenantId: string; userId: string }): Promise<{ lastPlacedAt: Date | null; changed: ChangedCellRow[] }> {
    const [facts] = await db.$queryRaw<Array<{ placed: Date | null; seen: Date | null }>>`
      SELECT
        (SELECT max(created_at) FROM pixel_events WHERE tenant_id = ${input.tenantId} AND user_id = ${input.userId} AND type = 'PixelPlaced') AS placed,
        (SELECT max(created_at) FROM decisions WHERE tenant_id = ${input.tenantId} AND user_id = ${input.userId} AND action = 'territory') AS seen`;
    const lastPlacedAt = facts?.placed ?? null;
    const since = [lastPlacedAt, facts?.seen ?? null].reduce<Date | null>((a, b) => (b && (!a || b > a) ? b : a), null);
    if (!since) return { lastPlacedAt, changed: [] };
    return { lastPlacedAt, changed: await changedCells({ ...input, since }) };
  }

  /** present(): store a decision as delivered. Returns its id. */
  async function record(input: NewDecision): Promise<string> {
    const row = await db.decision.create({
      data: {
        tenantId: input.tenantId, userId: input.userId, surface: input.surface, policy: input.policy, action: input.action,
        candidates: input.candidates as Prisma.InputJsonValue, policyVersions: [...input.policyVersions], createdAt: input.now,
        ...(input.thought ? { thought: input.thought as Prisma.InputJsonValue } : {}),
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

  /** Per action since a day: delivered, how each closed and the policy versions behind them. Load-test accounts are left out. */
  async function counts(since: Date, tenantId: string | null): Promise<DecisionCount[]> {
    const where = Prisma.sql`created_at >= ${since} AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId}) AND ${realPlayer('user_id')}`;
    const [rows, versions] = await Promise.all([
      db.$queryRaw<Array<Omit<DecisionCount, 'policies'>>>`
        SELECT action, count(*)::int AS delivered,
          count(*) FILTER (WHERE outcome = 'acted')::int AS acted,
          count(*) FILTER (WHERE outcome = 'none')::int AS none,
          count(*) FILTER (WHERE outcome IS NULL)::int AS open
        FROM decisions WHERE ${where}
        GROUP BY action ORDER BY action`,
      db.$queryRaw<Array<{ action: string; version: string }>>`
        SELECT DISTINCT action, v AS version FROM decisions, unnest(policy_versions) v WHERE ${where} ORDER BY action, v`,
    ]);
    return rows.map((r) => ({ ...r, policies: versions.filter((v) => v.action === r.action).map((v) => v.version) }));
  }

  /**
   * What O-01's bandit learns from (ADR-0023): per offer, the closed decisions the bandit itself chose at
   * this campus and how many were followed. Real players' attributed outcomes only: an open decision, a
   * load-test account, a decision by rotation and a player outside the experiment teach it nothing.
   * The unit is the player-day: however often one player reloads or follows an offer in a UTC day, it
   * counts once closed and at most once followed, so no single player steers the campus's counts.
   */
  async function offerStats(input: { tenantId: string; policy: string }): Promise<Array<{ action: string; closed: number; acted: number }>> {
    return db.$queryRaw<Array<{ action: string; closed: number; acted: number }>>`
      SELECT action, count(*)::int AS closed, count(*) FILTER (WHERE acted)::int AS acted
      FROM (
        SELECT action, user_id, created_at::date AS day, bool_or(outcome = 'acted') AS acted
        FROM decisions
        WHERE tenant_id = ${input.tenantId} AND policy = ${input.policy} AND outcome IS NOT NULL AND ${realPlayer('user_id')}
        GROUP BY action, user_id, day
      ) player_days
      GROUP BY action ORDER BY action`;
  }

  return { changedCells, observeHome, record, act, sweep, counts, offerStats };
}
