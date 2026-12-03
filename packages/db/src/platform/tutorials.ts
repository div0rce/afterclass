// @quad/db — which tutorials a player has finished: one row per player, game, tutorial and version.
import type { Db } from './shared.js';
import { applyLedger } from './economy.js';

export interface TutorialKey {
  readonly userId: string;
  readonly gameId: string;
  readonly tutorialId: string;
  readonly version: number;
}

export function tutorials(db: Db) {
  async function completed(key: TutorialKey): Promise<boolean> {
    return (await db.tutorialCompletion.count({ where: { ...key } })) > 0;
  }

  /**
   * Record a finished tutorial and pay for it. The ledger key names the game, tutorial and version,
   * so replaying a tutorial never pays again. Returns the tickets paid by this call.
   */
  async function complete(input: TutorialKey & { readonly tickets: number; readonly now: Date }): Promise<number> {
    const { tickets, now, ...key } = input;
    return db.$transaction(async (tx) => {
      await tx.tutorialCompletion.createMany({ data: [{ ...key, completedAt: now }], skipDuplicates: true });
      if (tickets <= 0) return 0;
      const paid = await applyLedger(
        tx,
        { userId: key.userId, delta: tickets, kind: 'tutorial', idempotencyKey: `tutorial:${key.gameId}:${key.tutorialId}:${key.version}`, refType: 'tutorial', refId: key.gameId, memo: 'Finished a tutorial' },
        undefined,
        now,
      );
      return paid.kind === 'applied' ? paid.delta : 0;
    });
  }

  return { completed, complete };
}
