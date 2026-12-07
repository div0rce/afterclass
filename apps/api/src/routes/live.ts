// apps/api — GET /api/v1/games/live: how many people have each game open right now, and the game's
// next live window (docs/GAMEPLAY.md "Live counts and live windows"), with its reason when the LiveOps
// calendar made it. On a university host it is that campus; on the platform host it is every campus.
// Counted: distinct signed-in accounts with the game open on this node, less load-test accounts.
// Signed-out viewers are never counted.
import type { FastifyPluginAsync } from 'fastify';
import { platform } from '@quad/core';
import { GAMES, LIVEOPS_RULES, campusCalendar, campusOffers } from '@quad/config';

/** Afterclass launches at Rutgers: the platform host shows windows in its time. */
export const CAMPUS_TIME_ZONE = 'America/New_York';
/** Counts are read at most this often per host, whatever the traffic. */
export const LIVE_CACHE_MS = 5_000;

export interface LiveDeps {
  /** Signed-in users with Quad open, for one campus or every campus. */
  readonly quadUsers: (tenantId?: string) => ReadonlySet<string>;
  /** How many of these ids are real players (not load-test accounts). */
  readonly countReal: (userIds: readonly string[]) => Promise<number>;
  readonly now: () => number;
}

export function makeLiveRoutes(deps: LiveDeps): FastifyPluginAsync {
  const cache = new Map<string, { at: number; count: Promise<number> }>();
  const quadCount = (tenantId: string | undefined): Promise<number> => {
    const now = Date.now(); // the wall clock, not the game clock: this only paces reads
    const key = tenantId ?? '*';
    const hit = cache.get(key);
    if (hit && now - hit.at < LIVE_CACHE_MS) return hit.count;
    // ponytail: presence is per node, so with several API nodes this undercounts (never over); sum through Redis then.
    const count = deps.countReal([...deps.quadUsers(tenantId)]);
    cache.set(key, { at: now, count });
    count.catch(() => cache.delete(key)); // a failed read is retried next time, not cached
    return count;
  };

  return async (app) => {
    app.get('/api/v1/games/live', async (request, reply) => {
      const now = deps.now();
      const tenant = request.tenant;
      const timeZone = tenant?.timeZone ?? CAMPUS_TIME_ZONE;
      // Calendar windows (finals study breaks, docs/LIVEOPS.md) join the weekly ones of games that have windows.
      const calendar = campusCalendar(tenant?.id);
      const seasonal = calendar ? platform.phaseWindow(calendar, LIVEOPS_RULES, now) : null;
      const games = GAMES.filter((g) => g.enabled && (!tenant || campusOffers(tenant.id, g.id)));
      const body: platform.LiveGamesResponse = {
        now,
        games: await Promise.all(
          games.map(async (g) => {
            const minPlayers = g.minPlayers ?? 1;
            // Only Quad keeps live connections today; another game reports no count until it does.
            const count = g.id === 'quad' ? await quadCount(tenant?.id) : 0;
            return { id: g.id, here: platform.shownCount(count, minPlayers), minPlayers, window: g.liveWindows ? platform.earlierWindow(platform.liveWindow(g.liveWindows, timeZone, now), seasonal) : null };
          }),
        ),
      };
      return reply.header('Cache-Control', 'public, max-age=5').send(body);
    });
  };
}
