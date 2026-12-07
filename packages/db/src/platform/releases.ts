// @quad/db — release alerts (docs/NOTIFICATIONS.md §13): one per player per game, to players who
// asked to hear when a new game comes out. Load-test accounts never receive one.
import type { Db } from './shared.js';
import { notify } from './progress.js';

/** Someone to tell about a release. The address never leaves the API. */
export interface ReleaseRecipient {
  readonly userId: string;
  readonly email: string;
}

export function releases(db: Db) {
  /**
   * Up to `limit` real, active players who opted in to release alerts and have not had this game's.
   * The rest come on the next pass.
   */
  async function recipients(gameId: string, limit: number): Promise<ReleaseRecipient[]> {
    const rows = await db.user.findMany({
      where: {
        releaseEmailOptInAt: { not: null },
        isSynthetic: false,
        memberships: { some: { status: 'active' } },
        releaseAlerts: { none: { gameId } },
      },
      select: { id: true, email: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    return rows.map((u) => ({ userId: u.id, email: u.email }));
  }

  /**
   * Take a player's one alert for this game, with its inbox line in the same transaction. False when
   * it was already taken, so a pass that runs again (or on another server) sends nothing twice.
   */
  async function claim(input: { gameId: string; userId: string; releaseAt: Date; inbox: { type: string; data: Record<string, unknown> } }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const taken = await tx.$executeRaw`
        INSERT INTO release_alerts (game_id, user_id, release_at) VALUES (${input.gameId}, ${input.userId}, ${input.releaseAt})
        ON CONFLICT DO NOTHING`;
      if (taken === 0) return false;
      await notify(tx, input.userId, input.inbox.type, input.inbox.data);
      return true;
    });
  }

  async function emailed(gameId: string, userId: string, at: Date): Promise<void> {
    await db.releaseAlert.update({ where: { gameId_userId: { gameId, userId } }, data: { emailedAt: at } });
  }

  return { recipients, claim, emailed };
}
