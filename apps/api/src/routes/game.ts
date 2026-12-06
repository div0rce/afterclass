// apps/api — Quad's arcade gameplay over HTTP (docs/API.md, docs/GAMEPLAY.md).
//
//   GET  /api/v1/canvas/current/game                  rules in force, events, shields, the caller's battery
//   POST /api/v1/canvas/current/powerups/second-wind  spend a Second Wind
//   POST /api/v1/canvas/current/shields               spend a Shield on the block around a cell
//   (a Burst is a placement: POST /canvas/current/pixels with `use: "burst"`)
//
//   GET  /api/v1/admin/quad                           what is running, the rules, the director's record
//   PUT  /api/v1/admin/quad/rules                     change rules within their bounds
//   POST /api/v1/admin/quad/emergency                 the switch: plain cooldown, everything else off
//   POST /api/v1/admin/quad/events                    start an event now, or schedule one
//   POST /api/v1/admin/quad/events/:id/cancel
//   PUT  /api/v1/admin/quad/season-end                when the season ends (the Finale counts back from it)
//   POST /api/v1/admin/quad/rally                     staff helper: give a player Rally
//
// Every command needs an Idempotency-Key. Admin routes need the admin role, decided here on the
// server, and every change they make is written to the audit trail in the same transaction.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { requireRole } from '../auth/roles.js';
import { body, noStore, param } from '../platform/http.js';
import type { Actor, Game, GameResult } from '../services/gameplay.js';
import { readIdempotencyKey } from './idempotency.js';
import { sendError } from './pixels.js';

type PreHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

function answer<T>(reply: FastifyReply, request: FastifyRequest, result: GameResult<T>): FastifyReply {
  return result.ok ? reply.send(result.value) : sendError(reply, request, result.error.code, result.error.message, result.error.details);
}

/** An ISO-8601 instant as epoch milliseconds; NaN when it is not one (the service refuses NaN). */
const instant = (value: unknown): number => (typeof value === 'string' ? Date.parse(value) : Number.NaN);

export function makeGameRoutes(game: Game, rateLimit?: PreHandler): FastifyPluginAsync {
  const write = rateLimit ? { preHandler: rateLimit } : {};
  return async (app) => {
    app.get('/api/v1/canvas/current/game', async (request, reply) => {
      noStore(reply); // carries the caller's own battery
      if (!request.tenant) return sendError(reply, request, 'NOT_FOUND', 'No tenant for this host.');
      const state = await game.state(request.tenant.id, request.principal?.userId ?? null);
      if (!state) return sendError(reply, request, 'NOT_FOUND', 'No active canvas is open.');
      return reply.send(state);
    });

    app.post('/api/v1/canvas/current/powerups/second-wind', write, async (request, reply) => {
      if (!request.tenant) return sendError(reply, request, 'NOT_FOUND', 'No tenant for this host.');
      if (!request.principal) return sendError(reply, request, 'UNAUTHENTICATED', 'Authentication required.');
      const idempotency = readIdempotencyKey(request);
      if (!idempotency.ok) return sendError(reply, request, 'VALIDATION_ERROR', idempotency.message);
      return answer(reply, request, await game.secondWind(request.principal, idempotency.key));
    });

    app.post('/api/v1/canvas/current/shields', write, async (request, reply) => {
      if (!request.tenant) return sendError(reply, request, 'NOT_FOUND', 'No tenant for this host.');
      if (!request.principal) return sendError(reply, request, 'UNAUTHENTICATED', 'Authentication required.');
      const idempotency = readIdempotencyKey(request);
      if (!idempotency.ok) return sendError(reply, request, 'VALIDATION_ERROR', idempotency.message);
      const at = body(request)['at'] as { x?: unknown; y?: unknown } | undefined;
      if (!at || typeof at.x !== 'number' || typeof at.y !== 'number') return sendError(reply, request, 'VALIDATION_ERROR', 'Body must be { at: { x, y } }.');
      return answer(reply, request, await game.raiseShield(request.principal, { x: at.x, y: at.y }, idempotency.key));
    });
  };
}

export function makeGameAdminRoutes(game: Game): FastifyPluginAsync {
  const admin = { preHandler: requireRole('admin') };

  /** The acting admin and the command's key, or a reply already sent. */
  function command(request: FastifyRequest, reply: FastifyReply): { actor: Actor; key: string } | null {
    if (!request.tenant || !request.principal) {
      void sendError(reply, request, 'UNAUTHENTICATED', 'Authentication required.');
      return null;
    }
    const idempotency = readIdempotencyKey(request);
    if (!idempotency.ok) {
      void sendError(reply, request, 'VALIDATION_ERROR', idempotency.message);
      return null;
    }
    return { actor: { tenantId: request.tenant.id, userId: request.principal.userId }, key: idempotency.key };
  }

  return async (app) => {
    app.get('/api/v1/admin/quad', admin, async (request, reply) => {
      noStore(reply);
      if (!request.tenant) return sendError(reply, request, 'NOT_FOUND', 'No tenant for this host.');
      return reply.send(await game.overview(request.tenant.id));
    });

    app.put('/api/v1/admin/quad/rules', admin, async (request, reply) => {
      const cmd = command(request, reply);
      if (!cmd) return reply;
      return answer(reply, request, await game.changeRules(cmd.actor, request.body, cmd.key));
    });

    app.post('/api/v1/admin/quad/emergency', admin, async (request, reply) => {
      const cmd = command(request, reply);
      if (!cmd) return reply;
      const on = body(request)['on'];
      if (typeof on !== 'boolean') return sendError(reply, request, 'VALIDATION_ERROR', 'Body must be { on: true | false }.');
      return answer(reply, request, await game.setEmergency(cmd.actor, on, cmd.key));
    });

    app.post('/api/v1/admin/quad/events', admin, async (request, reply) => {
      const cmd = command(request, reply);
      if (!cmd) return reply;
      const { kind, startsAt, major } = body(request);
      if (typeof kind !== 'string' || (major !== undefined && typeof major !== 'boolean')) {
        return sendError(reply, request, 'VALIDATION_ERROR', 'Body must be { kind, startsAt?, major? }.');
      }
      const result = await game.createEvent(cmd.actor, { kind, ...(startsAt !== undefined ? { startsAt: instant(startsAt) } : {}), ...(major ? { major } : {}) }, cmd.key);
      if (result.ok && result.value.status === 'applied') void reply.status(201);
      return answer(reply, request, result);
    });

    app.post('/api/v1/admin/quad/events/:id/cancel', admin, async (request, reply) => {
      const cmd = command(request, reply);
      if (!cmd) return reply;
      return answer(reply, request, await game.cancelEvent(cmd.actor, param(request, 'id'), cmd.key));
    });

    app.put('/api/v1/admin/quad/season-end', admin, async (request, reply) => {
      const cmd = command(request, reply);
      if (!cmd) return reply;
      const endsAt = body(request)['endsAt'];
      if (endsAt !== null && typeof endsAt !== 'string') return sendError(reply, request, 'VALIDATION_ERROR', 'Body must be { endsAt: an ISO-8601 time, or null }.');
      return answer(reply, request, await game.setSeasonEnd(cmd.actor, endsAt === null ? null : instant(endsAt), cmd.key));
    });

    app.post('/api/v1/admin/quad/rally', admin, async (request, reply) => {
      const cmd = command(request, reply);
      if (!cmd) return reply;
      const { handle, hours } = body(request);
      if (typeof handle !== 'string' || typeof hours !== 'number') return sendError(reply, request, 'VALIDATION_ERROR', 'Body must be { handle, hours }.');
      return answer(reply, request, await game.grantRally(cmd.actor, handle, hours, cmd.key));
    });
  };
}
