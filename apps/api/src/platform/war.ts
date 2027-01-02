// apps/api — GET /api/v1/quad/war: the last placements on the campus's own Quad board, for the arcade's stage
// to play again (ADR-0061). Real placements only, and only once the board has enough on it; until then `war`
// is null and the stage plays a made-up war that claims nothing. Cells and colors: nobody's name, no times.
import type { FastifyPluginAsync } from 'fastify';
import { gameplay } from '@quad/core';
import { colorHexForValue, listTenants } from '@quad/config';
import type { Platform } from './platform.js';
import { noStore } from './http.js';

/** A replay is made again at most this often. A rollback makes a new one at once. */
export const WAR_CACHE_MS = 5 * 60_000;

export function makeWarRoutes(platform: Platform): FastifyPluginAsync {
  const read = { preHandler: platform.limit('quad-war', 60, 60) };
  /** One per campus: the board it was made from, when, and how many rollbacks that board had had. */
  const kept = new Map<string, { board: string; at: number; rollbacks: number; war: Promise<gameplay.WarReplay | null> }>();

  return async (app) => {
    app.get('/api/v1/quad/war', read, async (request, reply) => {
      // Which campus can come from a session, so no cache but this one holds the answer.
      noStore(reply);
      const tenantId = request.account?.tenantId ?? request.tenant?.id;
      const canvas = tenantId ? await platform.quad.findCurrentCanvas(tenantId) : null;
      if (!tenantId || !canvas) return reply.send({ war: null } satisfies gameplay.WarResponse);
      const rollbacks = await platform.quad.countRollbacks(canvas.id);
      const now = Date.now(); // the wall clock, not the game clock: this only paces reads
      let made = kept.get(tenantId);
      if (!made || made.board !== canvas.id || made.rollbacks !== rollbacks || now - made.at >= WAR_CACHE_MS) {
        const key = listTenants().find((t) => t.id === tenantId)?.palette ?? 'default';
        const war = platform.quad
          .getWarLog(canvas.id, gameplay.WAR_MOST)
          .then((log) => gameplay.warReplay({ width: canvas.width, height: canvas.height, ...log }, (color) => colorHexForValue(key, color)));
        const fresh = { board: canvas.id, at: now, rollbacks, war };
        kept.set(tenantId, fresh);
        // A failed read is asked for again next time.
        war.catch(() => { if (kept.get(tenantId) === fresh) kept.delete(tenantId); });
        made = fresh;
      }
      return reply.send({ war: await made.war } satisfies gameplay.WarResponse);
    });
  };
}
