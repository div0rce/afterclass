// apps/api — staff tools on the local UCompute sidecar (docs/UCOMPUTE.md §3). A blurb is a draft
// handed back to staff and never saved.
import type { FastifyPluginAsync } from 'fastify';
import type { Platform } from './platform.js';
import { body, fail, noStore, requireStaff } from './http.js';

export function makeSidecarRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, ucompute } = platform;
  const act = { preHandler: platform.limit('staff-ucompute', 30, 60) };

  return async (app) => {
    app.post('/api/v1/staff/ucompute/blurb', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      if (!ucompute) return fail(reply, request, 503, 'INTERNAL', 'UCompute is off on this server. Write the blurb by hand.');
      const itemId = body(request)['itemId'];
      const item = typeof itemId === 'string' ? await repo.economy.getItem(itemId) : null;
      if (!item || (item.tenantId !== null && item.tenantId !== account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', 'No such item.');
      const draft = await ucompute.blurb(`A ${item.rarity} ${item.kind} named "${item.name}".${item.description ? ` Notes: ${item.description}` : ''}`);
      if (!draft) return fail(reply, request, 503, 'INTERNAL', 'UCompute did not answer in time. Write the blurb by hand.');
      noStore(reply);
      return reply.send({ draft, saved: false });
    });

  };
}
