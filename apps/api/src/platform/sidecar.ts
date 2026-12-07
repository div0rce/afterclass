// apps/api — staff tools on the local UCompute sidecar (docs/UCOMPUTE.md §3-4). A blurb is a draft
// handed back to staff and never saved; embeddings are stored with the model that made them.
import type { FastifyPluginAsync } from 'fastify';
import type { Platform } from './platform.js';
import { CATALOG } from './catalog.js';
import { body, fail, noStore, requireStaff } from './http.js';

/** Items per embeddings call: each call has the same 300 ms budget. */
const BATCH = 16;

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

    // The first-party catalog only: staff-written names and descriptions.
    app.post('/api/v1/staff/ucompute/embeddings', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      if (!ucompute) return fail(reply, request, 503, 'INTERNAL', 'UCompute is off on this server.');
      let stored = 0;
      let model: string | null = null;
      for (let i = 0; i < CATALOG.length; i += BATCH) {
        const batch = CATALOG.slice(i, i + BATCH);
        const out = await ucompute.embed(batch.map((it) => `${it.name}. ${it.description ?? ''} (${it.rarity} ${it.kind})`));
        if (!out) continue;
        model = out.model;
        await repo.embeddings.save('item', out.model, batch.map((it, j) => ({ subjectId: it.id, vector: out.vectors[j]! })));
        stored += batch.length;
      }
      noStore(reply);
      return reply.send({ stored, skipped: CATALOG.length - stored, ...(model ? { model } : {}) });
    });
  };
}
