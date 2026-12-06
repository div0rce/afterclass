import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import errors, { isBusy } from './errors.js';

describe('a busy database', () => {
  it('answers 503 with Retry-After, not 500, and keeps other failures 500', async () => {
    const app = Fastify();
    await app.register(errors);
    app.get('/busy', async () => { throw Object.assign(new Error('Transaction API error'), { code: 'P2028' }); });
    app.get('/lock', async () => { throw Object.assign(new Error('wrapped'), { cause: { code: '55P03' } }); });
    app.get('/boom', async () => { throw new Error('boom'); });
    for (const url of ['/busy', '/lock']) {
      const res = await app.inject({ url });
      expect(res.statusCode).toBe(503);
      expect(res.headers['retry-after']).toBe('1');
      expect(res.json().error.code).toBe('INTERNAL');
    }
    expect((await app.inject({ url: '/boom' })).statusCode).toBe(500);
    expect(isBusy({ code: 'P2002' })).toBe(false);
    await app.close();
  });
});
