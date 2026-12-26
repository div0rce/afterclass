// The helpers every platform route shares (http.ts).
import { gunzipSync } from 'node:zlib';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { packed } from './http.js';

describe('a big answer, packed for whoever takes it', () => {
  const big = { rows: Array.from({ length: 200 }, (_, i) => `${i % 10}`.repeat(96)) };
  const ask = async (path: string, accept?: string) => {
    const app = Fastify();
    app.addHook('onSend', packed);
    app.get('/big', async () => big);
    app.get('/small', async () => ({ ok: true }));
    app.get('/varied', async (_request, reply) => reply.header('vary', 'cookie').send(big));
    app.get('/already', async (_request, reply) => reply.header('content-encoding', 'br').type('application/json').send(JSON.stringify(big)));
    app.get('/none', async (_request, reply) => reply.status(204).send());
    const res = await app.inject({ method: 'GET', url: path, headers: accept === undefined ? {} : { 'accept-encoding': accept } });
    await app.close();
    return res;
  };

  it('is gzipped, and is the same answer once unpacked', async () => {
    for (const accept of ['gzip', 'gzip, deflate, br', 'br;q=1.0, gzip;q=0.8', 'GZIP']) {
      const res = await ask('/big', accept);
      expect(res.headers['content-encoding'], accept).toBe('gzip');
      expect(res.headers['vary']).toBe('accept-encoding');
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      expect(Number(res.headers['content-length'])).toBe(res.rawPayload.length);
      expect(res.rawPayload.length).toBeLessThan(JSON.stringify(big).length / 5);
      expect(JSON.parse(gunzipSync(res.rawPayload).toString('utf8'))).toEqual(big);
    }
  });

  it('goes as it is to a caller that does not take gzip, and still says it depends on that', async () => {
    for (const accept of [undefined, '', 'br', 'identity', 'gzip;q=0', 'gzip; q=0.0, br']) {
      const res = await ask('/big', accept);
      expect(res.headers['content-encoding'], String(accept)).toBeUndefined();
      expect(res.json()).toEqual(big);
      expect(res.headers['vary']).toBe('accept-encoding');
    }
  });

  it('keeps what an answer already varies on', async () => {
    expect((await ask('/varied', 'gzip')).headers['vary']).toBe('cookie, accept-encoding');
  });

  it('leaves a small answer, an empty one and one already packed alone', async () => {
    const small = await ask('/small', 'gzip');
    expect(small.headers['content-encoding']).toBeUndefined();
    expect(small.json()).toEqual({ ok: true });
    expect((await ask('/already', 'gzip, br')).headers['content-encoding']).toBe('br');
    expect((await ask('/none', 'gzip')).statusCode).toBe(204);
  });
});
