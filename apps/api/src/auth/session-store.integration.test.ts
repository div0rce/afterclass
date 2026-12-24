import { afterAll, describe, it, expect } from 'vitest';
import { Redis } from 'ioredis';
import { RedisSessionStore } from './session-store.js';
import { RedisVerificationStore } from './verification-store.js';

// Requires the local Docker Compose Redis (see vitest.integration.config.ts).
const REDIS_URL = process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379';
const redis = new Redis(REDIS_URL);
const store = new RedisSessionStore(redis);
const verifications = new RedisVerificationStore(redis);

afterAll(async () => {
  await redis.quit();
});

describe('RedisSessionStore', () => {
  it('creates, resolves, and revokes a session', async () => {
    const id = await store.create({ userId: 'u1', tenantId: 't1' }, 60);
    expect(await store.get(id)).toEqual({ userId: 'u1', tenantId: 't1' });
    await store.revoke(id); // immediate revocation (AUTH-INV-8)
    expect(await store.get(id)).toBeNull();
  });

  it('fails closed on a structurally malformed Redis session', async () => {
    await redis.set('quad:session:bad-shape', JSON.stringify({ userId: 'u1' }), 'EX', 60);
    expect(await store.get('bad-shape')).toBeNull();
    await expect(store.revoke('bad-shape')).resolves.toBeUndefined();
  });

  it('honors the TTL', async () => {
    const id = await store.create({ userId: 'u2', tenantId: 't1' }, 1);
    expect(await store.get(id)).not.toBeNull();
    await new Promise((r) => setTimeout(r, 1200));
    expect(await store.get(id)).toBeNull();
  });

  it('revokes all of a user’s sessions at once (ban — AUTH-INV-8)', async () => {
    const a = await store.create({ userId: 'banme', tenantId: 't1' }, 60);
    const b = await store.create({ userId: 'banme', tenantId: 't1' }, 60);
    expect(await store.get(a)).not.toBeNull();
    await store.revokeAllForUser('banme');
    expect(await store.get(a)).toBeNull();
    expect(await store.get(b)).toBeNull();
  });

  it('keeps the user index alive for the longest-lived session (index TTL never shrinks)', async () => {
    const long = await store.create({ userId: 'mixed', tenantId: 't1' }, 60);
    await store.create({ userId: 'mixed', tenantId: 't1' }, 1); // a shorter session must NOT shrink the index
    await new Promise((r) => setTimeout(r, 1300)); // the short session expires; the index must survive
    expect(await store.get(long)).not.toBeNull();
    await store.revokeAllForUser('mixed'); // index still present → the long session is revoked
    expect(await store.get(long)).toBeNull();
  });
});

describe('RedisVerificationStore', () => {
  it('consumes malformed state once and fails closed', async () => {
    await redis.set('quad:verify:bad-shape', JSON.stringify({ email: 'user@example.edu' }), 'EX', 60);
    expect(await verifications.consume('bad-shape')).toBeNull();
    expect(await redis.get('quad:verify:bad-shape')).toBeNull();
  });
});

describe('RedisVerificationStore codes', () => {
  const handle = (): string => `h${Math.random().toString(16).slice(2)}`;

  it('returns the token for the right code, once', async () => {
    const h = handle();
    await verifications.createCode(h, '123456', 'tok-a', 60);
    expect(await verifications.tryCode(h, '123456')).toBe('tok-a');
    expect(await verifications.tryCode(h, '123456')).toBeNull();
    expect(await redis.exists(`quad:verifycode:${h}`, `quad:verifycode:${h}:left`)).toBe(0);
  });

  it('removes the code after five wrong tries and stores no code in the clear', async () => {
    const h = handle();
    await verifications.createCode(h, '123456', 'tok-b', 60);
    expect(await redis.get(`quad:verifycode:${h}`)).not.toContain('123456');
    for (let i = 0; i < 5; i++) expect(await verifications.tryCode(h, '654321')).toBeNull();
    expect(await verifications.tryCode(h, '123456')).toBeNull();
    expect(await redis.exists(`quad:verifycode:${h}`, `quad:verifycode:${h}:left`)).toBe(0);
  });

  it('gives guesses sent at once no more than five tries between them', async () => {
    const h = handle();
    await verifications.createCode(h, '123456', 'tok-c', 60);
    const guesses = Array.from({ length: 40 }, (_, i) => verifications.tryCode(h, String(i).padStart(6, '0')));
    expect((await Promise.all(guesses)).every((r) => r === null)).toBe(true);
    expect(await verifications.tryCode(h, '123456')).toBeNull();
  });

  it('lets the right code win when it arrives among wrong ones, as long as it gets a try', async () => {
    for (let round = 0; round < 25; round++) {
      const h = handle();
      await verifications.createCode(h, '123456', `tok-${round}`, 60);
      // Four wrong and the right one, all at once: five tries, so the right one always has one.
      const tries = ['000001', '000002', '123456', '000003', '000004'].map((c) => verifications.tryCode(h, c));
      expect((await Promise.all(tries)).filter((r) => r !== null)).toEqual([`tok-${round}`]);
      expect(await redis.exists(`quad:verifycode:${h}`, `quad:verifycode:${h}:left`)).toBe(0);
    }
  });

  it('fails closed on a record it cannot read', async () => {
    const h = handle();
    await redis.set(`quad:verifycode:${h}`, 'not json', 'EX', 60);
    await redis.set(`quad:verifycode:${h}:left`, '5', 'EX', 60);
    expect(await verifications.tryCode(h, '123456')).toBeNull();
    expect(await redis.exists(`quad:verifycode:${h}`, `quad:verifycode:${h}:left`)).toBe(0);
  });

  it('leaves nothing behind for a handle that never had a code', async () => {
    const h = handle();
    expect(await verifications.tryCode(h, '123456')).toBeNull();
    expect(await redis.exists(`quad:verifycode:${h}`, `quad:verifycode:${h}:left`)).toBe(0);
  });

  it('expires with its TTL', async () => {
    const h = handle();
    await verifications.createCode(h, '123456', 'tok-d', 60);
    expect(await redis.ttl(`quad:verifycode:${h}`)).toBeGreaterThan(0);
    expect(await redis.ttl(`quad:verifycode:${h}:left`)).toBeGreaterThan(0);
  });
});

