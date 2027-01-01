import { describe, it, expect } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, DEFAULT_WRITE_BUDGET, UNBUDGETED_WRITES } from '../app.js';
import { InMemoryRateLimiter } from './rate-limiter.js';
import { isRateLimit, makeRateLimit } from './prehandler.js';

const HOST = { host: 'rutgers.localhost' };

async function statuses(app: FastifyInstance, method: 'GET' | 'POST' | 'DELETE', url: string, times: number): Promise<number[]> {
  const seen: number[] = [];
  for (let i = 0; i < times; i++) seen.push((await app.inject({ method, url, headers: HOST })).statusCode);
  return seen;
}

describe('the default write budget', () => {
  it('limits a write that names no budget of its own, and says when to come back', async () => {
    const app = await buildApp({ writeRateLimit: { limit: 2, windowSec: 60 } });
    try {
      app.post('/api/v1/test/write', async () => ({ ok: true }));
      app.delete('/api/v1/test/write', async () => ({ ok: true }));
      expect(await statuses(app, 'POST', '/api/v1/test/write', 3)).toEqual([200, 200, 429]);
      // One budget for every such write of one caller, whatever the route.
      const refused = await app.inject({ method: 'DELETE', url: '/api/v1/test/write', headers: HOST });
      expect(refused.statusCode).toBe(429);
      expect(refused.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
      expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
      expect(refused.json().error.message).toMatch(/^Too many tries\. Try again in (a|\d+) (second|minute)s?\.$/);
    } finally {
      await app.close();
    }
  });

  it('leaves reads alone', async () => {
    const app = await buildApp({ writeRateLimit: { limit: 1, windowSec: 60 } });
    try {
      app.get('/api/v1/test/read', async () => ({ ok: true }));
      expect(await statuses(app, 'GET', '/api/v1/test/read', 4)).toEqual([200, 200, 200, 200]);
    } finally {
      await app.close();
    }
  });

  it('does not stack on a route that has its own budget', async () => {
    const app = await buildApp({ writeRateLimit: { limit: 1, windowSec: 60 } });
    try {
      const own = makeRateLimit(new InMemoryRateLimiter(), { bucket: 'own', limit: 3, windowSec: 60 });
      app.post('/api/v1/test/own', { preHandler: own }, async () => ({ ok: true }));
      app.post('/api/v1/test/own-in-list', { preHandler: [own] }, async () => ({ ok: true }));
      expect(await statuses(app, 'POST', '/api/v1/test/own', 2)).toEqual([200, 200]);
      expect(await statuses(app, 'POST', '/api/v1/test/own-in-list', 2)).toEqual([200, 429]);
    } finally {
      await app.close();
    }
  });

  it('runs before the route\'s other checks, so a refused caller costs nothing more', async () => {
    const app = await buildApp({ writeRateLimit: { limit: 1, windowSec: 60 } });
    try {
      let checks = 0;
      app.post('/api/v1/test/checked', { preHandler: async () => void checks++ }, async () => ({ ok: true }));
      expect(await statuses(app, 'POST', '/api/v1/test/checked', 3)).toEqual([200, 429, 429]);
      expect(checks).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('is generous by default and exempts only load-test sign-in', () => {
    expect(DEFAULT_WRITE_BUDGET).toEqual({ limit: 120, windowSec: 60 });
    expect([...UNBUDGETED_WRITES]).toEqual(['/api/v1/auth/synthetic']);
  });

  it('knows its own handlers from any other function', () => {
    expect(isRateLimit(makeRateLimit(new InMemoryRateLimiter(), { bucket: 'b', limit: 1, windowSec: 1 }))).toBe(true);
    expect(isRateLimit(async () => undefined)).toBe(false);
    expect(isRateLimit(undefined)).toBe(false);
  });
});
