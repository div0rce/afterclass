// @quad/db — streaks (docs/RETENTION.md). The rules are pure and live in @quad/core; this file
// stores what they decide. Each change locks the player's streak row first and their wallet second
// (inside `applyLedger`), always in that order, so a play and a freeze purchase cannot deadlock,
// and two plays reported together cannot both extend the streak or both pay a daily.
import type { Db, Tx } from './shared.js';
import { applyLedger, type LedgerInput } from './economy.js';

/** Days as `YYYY-MM-DD` campus dates. */
export interface StreakRow {
  readonly current: number;
  readonly best: number;
  readonly lastDay: string | null;
  readonly dayScore: number;
  readonly freezes: number;
  readonly comebackDay: string | null;
}

const EMPTY: StreakRow = { current: 0, best: 0, lastDay: null, dayScore: 0, freezes: 0, comebackDay: null };
const SELECT = { current: true, best: true, lastDay: true, dayScore: true, freezes: true, comebackDay: true } as const;

const toDay = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const fromDay = (d: string | null): Date | null => (d ? new Date(`${d}T00:00:00Z`) : null);

function toRow(r: { current: number; best: number; lastDay: Date | null; dayScore: number; freezes: number; comebackDay: Date | null }): StreakRow {
  return { ...r, lastDay: toDay(r.lastDay), comebackDay: toDay(r.comebackDay) };
}

/** Create the row if it is missing, lock it, and read it. */
async function lockStreak(tx: Tx, userId: string): Promise<StreakRow> {
  await tx.$executeRaw`INSERT INTO streaks (user_id) VALUES (${userId}) ON CONFLICT (user_id) DO NOTHING`;
  await tx.$queryRaw`SELECT 1 FROM streaks WHERE user_id = ${userId} FOR UPDATE`;
  return toRow(await tx.streak.findUniqueOrThrow({ where: { userId }, select: SELECT }));
}

async function save(tx: Tx, userId: string, row: StreakRow, now: Date): Promise<void> {
  await tx.streak.update({ where: { userId }, data: { ...row, lastDay: fromDay(row.lastDay), comebackDay: fromDay(row.comebackDay), updatedAt: now } });
}

export type FreezeResult =
  | { readonly kind: 'ok'; readonly freezes: number; readonly balance: number; readonly replayed: boolean }
  | { readonly kind: 'full'; readonly freezes: number }
  | { readonly kind: 'insufficient'; readonly balance: number }
  | { readonly kind: 'price_changed'; readonly price: number };

export function streaks(db: Db) {
  async function get(userId: string): Promise<StreakRow> {
    const r = await db.streak.findUnique({ where: { userId }, select: SELECT });
    return r ? toRow(r) : EMPTY;
  }

  /**
   * One play. `decide` gets the locked row and answers the new one and what to pay for it (each
   * payment keyed, so it lands once), or null to change nothing. All of it commits together.
   */
  async function play(userId: string, now: Date, decide: (row: StreakRow) => { readonly next: StreakRow; readonly pay: readonly LedgerInput[] } | null): Promise<void> {
    await db.$transaction(async (tx) => {
      const decided = decide(await lockStreak(tx, userId));
      if (!decided) return;
      await save(tx, userId, decided.next, now);
      for (const entry of decided.pay) await applyLedger(tx, entry, undefined, now);
    });
  }

  /**
   * Buy one freeze for tickets. The ledger key names the purchase, so a retried request charges once
   * and answers as the first did. A player already holding `max` is refused before any charge, and
   * so is one who confirmed a price (`expectedPrice`) other than the one that would be charged.
   */
  async function buyFreeze(input: { readonly userId: string; readonly key: string; readonly price: number; readonly max: number; readonly now: Date; readonly expectedPrice?: number }): Promise<FreezeResult> {
    const idempotencyKey = `freeze:${input.key}`;
    return db.$transaction(async (tx): Promise<FreezeResult> => {
      const row = await lockStreak(tx, input.userId);
      const prior = await tx.ledgerEntry.findUnique({
        where: { userId_idempotencyKey: { userId: input.userId, idempotencyKey } },
        select: { balanceAfter: true },
      });
      if (prior) return { kind: 'ok', freezes: row.freezes, balance: prior.balanceAfter, replayed: true };
      if (row.freezes >= input.max) return { kind: 'full', freezes: row.freezes };
      if (input.expectedPrice !== undefined && input.expectedPrice !== input.price) return { kind: 'price_changed', price: input.price };
      const charged = await applyLedger(tx, {
        userId: input.userId, delta: -input.price, kind: 'streak.freeze', idempotencyKey, refType: 'streak', memo: 'Streak freeze',
      }, undefined, input.now);
      if (charged.kind === 'insufficient') return { kind: 'insufficient', balance: charged.balance };
      await save(tx, input.userId, { ...row, freezes: row.freezes + 1 }, input.now);
      return { kind: 'ok', freezes: row.freezes + 1, balance: charged.balance, replayed: false };
    });
  }

  return { get, play, buyFreeze };
}
