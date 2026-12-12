// apps/api — canonical error handler (T7 shell). Maps Fastify errors to the @quad/core
// ErrorResponse shape. NO DC3 in logs/responses; generic 500 message (no internal leak).
// COOLDOWN_ACTIVE (fairness throttle) is a DISTINCT domain code emitted by the placement
// endpoint later — it is intentionally NOT produced here.
import fp from 'fastify-plugin';
import type { FastifyError, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { dto } from '@quad/core';

function buildError(code: dto.ErrorCode, message: string, requestId: string): dto.ErrorResponse {
  return { error: { code, message, requestId } };
}

// The database was too busy to answer in time: an interactive transaction timed out or could not
// start (Prisma P2028), the pool had no free connection (P2024), a write conflict or deadlock
// (P2034, 40P01), or Postgres cancelled a lock wait or statement (55P03, 57014). Or a placement was
// shed by the group-commit queue before it was attempted: its canvas queue was full, it waited past
// the queue timeout, or the process is shutting down (docs/PERFORMANCE.md §21c). Nothing was
// written; the same request (same Idempotency-Key) can be sent again.
const BUSY = new Set(['P2024', 'P2028', 'P2034', '40P01', '55P03', '57014', 'PLACE_QUEUE_FULL', 'PLACE_QUEUE_TIMEOUT', 'PLACE_QUEUE_CLOSED']);
export function isBusy(error: unknown): boolean {
  for (let e = error as { code?: unknown; cause?: unknown } | undefined, depth = 0; e && depth < 4; e = e.cause as typeof e, depth += 1) {
    if (typeof e.code === 'string' && BUSY.has(e.code)) return true;
  }
  return false;
}

const errorsPlugin: FastifyPluginAsync = async (app) => {
  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    void reply.status(404).send(buildError('NOT_FOUND', 'Resource not found.', request.id));
  });

  app.setErrorHandler((error: FastifyError, request: FastifyRequest, reply: FastifyReply) => {
    if (isBusy(error)) {
      request.log.warn({ err: error, requestId: request.id }, 'database busy');
      void reply.status(503).header('retry-after', '1').send(buildError('INTERNAL', 'The server is busy. Try again in a moment.', request.id));
      return;
    }
    const status = error.statusCode ?? 500;
    let code: dto.ErrorCode;
    let message: string;

    if (error.validation) {
      code = 'VALIDATION_ERROR';
      message = 'Request validation failed.';
    } else if (status === 401) {
      code = 'UNAUTHENTICATED';
      message = 'Authentication required.';
    } else if (status === 403) {
      code = 'FORBIDDEN';
      message = 'Forbidden.';
    } else if (status === 404) {
      code = 'NOT_FOUND';
      message = 'Resource not found.';
    } else if (status === 409) {
      code = 'CONFLICT';
      message = 'Conflict.';
    } else if (status === 429) {
      code = 'RATE_LIMITED';
      message = 'Too many requests.';
    } else if (status >= 400 && status < 500) {
      code = 'VALIDATION_ERROR';
      message = 'Bad request.';
    } else {
      code = 'INTERNAL';
      message = 'Internal server error.';
    }

    // Log server-side detail (never DC3); respond with a safe message only.
    if (status >= 500) {
      request.log.error({ err: error, requestId: request.id }, 'request failed');
    }

    const httpStatus = status >= 400 ? status : 500;
    void reply.status(httpStatus).send(buildError(code, message, request.id));
  });
};

export default fp(errorsPlugin, { name: 'errors' });
