// apps/api — the shop price floor (ADR-0042, docs/SPONSORS.md §17).
//
//   GET /api/v1/staff/shop-floor    what running Afterclass costs, and what a plan has to cost to cover it
//   PUT /api/v1/staff/shop-floor    { monthly, feeBps, feeCents, marginBps } the costs, all of them, each time
//
// The operator's alone: other admins sell plans but do not see what the business spends. It sets no price
// and stops no sale. Prices are read from Stripe, as everywhere else.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { body, fail, noStore, requireStaff } from './http.js';
import { planPrices } from './sponsor-plans.js';

export async function shopFloor(platform: Platform): Promise<contracts.ShopFloorResponse> {
  const [had, paying, prices] = await Promise.all([platform.repo.costs.latest(), platform.repo.costs.paying(platform.now()), planPrices(platform)]);
  if (!had) return { costs: null, setAt: null, paying, floors: [], prices: [] };
  return {
    costs: had.costs, setAt: had.at.toISOString(), paying, floors: contracts.floorRows(had.costs, paying),
    prices: (['month', 'year'] as const).flatMap((i) => contracts.floorPrice(had.costs, i, prices[i], paying) ?? []),
  };
}

export function makeFloorRoutes(platform: Platform): FastifyPluginAsync {
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };
  const operator = (request: FastifyRequest, reply: FastifyReply): ReturnType<typeof requireStaff> => {
    const account = requireStaff(request, reply, 'admin');
    if (!account || account.role === 'operator') return account;
    fail(reply, request, 403, 'FORBIDDEN', 'Only the operator sees what Afterclass costs to run.');
    return null;
  };
  return async (app) => {
    app.get('/api/v1/staff/shop-floor', desk, async (request, reply) => {
      if (!operator(request, reply)) return reply;
      noStore(reply);
      return reply.send(await shopFloor(platform));
    });
    app.put('/api/v1/staff/shop-floor', act, async (request, reply) => {
      const account = operator(request, reply);
      if (!account) return reply;
      const costs = contracts.readShopCosts(body(request));
      if (typeof costs === 'string') return fail(reply, request, 422, 'VALIDATION_ERROR', costs);
      await platform.repo.costs.save({ costs, tenantId: account.tenantId, byUserId: account.userId, at: platform.now() });
      noStore(reply);
      return reply.send(await shopFloor(platform));
    });
  };
}
