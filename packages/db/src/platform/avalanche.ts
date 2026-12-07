// @quad/db — Avalanche's Daily Chain (docs/AVALANCHE.md). One row per player per campus day. The rules
// are pure and live in @quad/core; this file stores what they decide, one pick at a time, under a row
// lock so two picks sent together cannot both land.
import type { Db } from './shared.js';
import { realPlayer } from './shared.js';

export interface ChainRow {
  readonly picks: readonly number[];
  readonly score: number | null;
}

/** A finished attempt on the day's board. */
export interface ChainScore {
  readonly userId: string;
  readonly score: number;
  readonly picks: number;
}

export type PickResult =
  | { readonly kind: 'ok'; readonly row: ChainRow; readonly finished: boolean }
  | { readonly kind: 'out_of_turn'; readonly row: ChainRow }
  | { readonly kind: 'illegal'; readonly row: ChainRow };

const asDate = (day: string): Date => new Date(`${day}T00:00:00Z`);

export function avalanche(db: Db) {
  async function get(userId: string, day: string): Promise<ChainRow | null> {
    const r = await db.avalancheChain.findUnique({ where: { userId_day: { userId, day: asDate(day) } }, select: { picks: true, score: true } });
    return r ? { picks: r.picks, score: r.score } : null;
  }

  /**
   * Add pick number `index` (0-based) to a player's attempt for `day`. `judge` replays the picks so far
   * plus the new one and answers the score when the turn has ended, `undefined` while it goes on, or
   * null for a pick the rules refuse. A pick for a slot already taken is refused as out of turn; a
   * retry of the same pick (same slot, same pit) answers what is stored and changes nothing.
   */
  async function pick(input: {
    readonly userId: string;
    readonly tenantId: string;
    readonly day: string;
    readonly index: number;
    readonly pit: number;
    readonly now: Date;
    readonly judge: (picks: readonly number[]) => number | undefined | null;
  }): Promise<PickResult> {
    const day = asDate(input.day);
    return db.$transaction(async (tx): Promise<PickResult> => {
      await tx.$executeRaw`INSERT INTO avalanche_chains (user_id, day, tenant_id) VALUES (${input.userId}, ${day}, ${input.tenantId}) ON CONFLICT (user_id, day) DO NOTHING`;
      await tx.$queryRaw`SELECT 1 FROM avalanche_chains WHERE user_id = ${input.userId} AND day = ${day} FOR UPDATE`;
      const r = await tx.avalancheChain.findUniqueOrThrow({ where: { userId_day: { userId: input.userId, day } }, select: { picks: true, score: true } });
      const row: ChainRow = { picks: r.picks, score: r.score };
      if (input.index < row.picks.length && row.picks[input.index] === input.pit) return { kind: 'ok', row, finished: false };
      if (row.score !== null || input.index !== row.picks.length) return { kind: 'out_of_turn', row };
      const picks = [...row.picks, input.pit];
      const score = input.judge(picks);
      if (score === null) return { kind: 'illegal', row };
      const done = score !== undefined;
      await tx.avalancheChain.update({
        where: { userId_day: { userId: input.userId, day } },
        data: { picks, ...(done ? { score, finishedAt: input.now } : {}) },
      });
      return { kind: 'ok', row: { picks, score: done ? score : null }, finished: done };
    });
  }

  /** Every finished attempt on a campus for a day, best first. Load-test accounts are not players. */
  async function day(tenantId: string, dayIso: string): Promise<ChainScore[]> {
    const rows = await db.$queryRaw<Array<{ user_id: string; score: number; picks: number }>>`
      SELECT c.user_id, c.score, cardinality(c.picks) AS picks FROM avalanche_chains c
      WHERE c.tenant_id = ${tenantId} AND c.day = ${asDate(dayIso)} AND c.score IS NOT NULL AND ${realPlayer('c.user_id')}
      ORDER BY c.score DESC, c.finished_at ASC`;
    return rows.map((r) => ({ userId: r.user_id, score: Number(r.score), picks: Number(r.picks) }));
  }

  return { get, pick, day };
}
