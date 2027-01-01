// apps/api — rate-limit preHandler factory. Keys by account (signed in) or client IP
// (anonymous), scoped per tenant + bucket. On exceed: 429 RATE_LIMITED + Retry-After (never
// conflated with COOLDOWN_ACTIVE). Fails OPEN if the limiter backend errors — abuse protection must
// not take down legitimate traffic when (e.g.) Redis is briefly unavailable.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { dto } from '@quad/core';
import type { RateLimiter } from './rate-limiter.js';

export interface RateLimitOptions {
  readonly limit: number;
  readonly windowSec: number;
  /** Namespace so different endpoints get independent budgets (e.g. 'place', 'verify'). */
  readonly bucket: string;
  /**
   * Who the budget belongs to when it is not the account. `'ip'` counts per address even for a
   * signed-in account (many accounts behind one address share the budget). A function names
   * someone else; returning null skips the check.
   */
  readonly by?: 'ip' | ((request: FastifyRequest) => string | null);
}

/** Every preHandler this module has made, so a route can be asked whether it has a budget. */
const made = new WeakSet<object>();

/** True for a preHandler made by `makeRateLimit`. */
export function isRateLimit(handler: unknown): boolean {
  return typeof handler === 'function' && made.has(handler);
}

/** How long until the budget is back, in words a player reads. Never shorter than it is. */
export function waitWords(sec: number): string {
  const [n, unit] = sec < 60 ? [Math.max(1, Math.ceil(sec)), 'second'] : sec <= 3540 ? [Math.ceil(sec / 60), 'minute'] : [Math.ceil(sec / 3600), 'hour'];
  return n === 1 ? (unit === 'hour' ? 'an hour' : `a ${unit}`) : `${n} ${unit}s`;
}

export function makeRateLimit(limiter: RateLimiter, opts: RateLimitOptions) {
  const handler = async function rateLimit(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const { by } = opts;
    const subject = by === 'ip' ? request.ip : by ? by(request) : (request.account?.userId ?? request.ip);
    if (subject === null) return;
    // Scoped by the account's own university, never by the host asked: one session works on every
    // host, so a budget keyed on the host would be a fresh one per host.
    const tenantId = by === 'ip' ? 'global' : (request.account?.tenantId ?? 'global');
    const key = `${opts.bucket}:${tenantId}:${subject}`;
    let result;
    try {
      result = await limiter.hit(key, opts.limit, opts.windowSec);
    } catch (err) {
      // Fail open — never block legitimate traffic on a limiter backend error — but surface it so a
      // rate-limiting outage is visible (not silently degraded protection).
      request.log.warn({ err, bucket: opts.bucket }, 'rate limiter backend error — failing open');
      return;
    }
    if (!result.allowed) {
      void reply.header('Retry-After', String(result.resetSec));
      const body: dto.ErrorResponse = {
        error: { code: 'RATE_LIMITED', message: `Too many tries. Try again in ${waitWords(result.resetSec)}.`, requestId: request.id },
      };
      await reply.status(429).send(body);
    }
  };
  made.add(handler);
  return handler;
}
