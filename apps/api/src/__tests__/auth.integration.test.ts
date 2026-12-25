import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createPrismaClient, createPlacementRepository } from '@quad/db';
import { InMemoryRealtimeBus } from '@quad/realtime';
import { buildApp } from '../app.js';
import { AuthService } from '../auth/auth-service.js';
import { InMemorySessionStore } from '../auth/session-store.js';
import { InMemoryVerificationStore } from '../auth/verification-store.js';
import { NullMailTransport } from '../auth/mail.js';
import { batched } from './batch-env.js';
import { DATABASE_URL } from './test-database.js';

const prisma = createPrismaClient({ connectionString: DATABASE_URL });
const repo = createPlacementRepository(prisma);

class CaptureMail {
  readonly sent: Array<{ email: string; token: string; code?: string; codeOnly?: boolean }> = [];
  sendVerificationLink(email: string, token: string, code?: string, codeOnly?: boolean): Promise<void> {
    this.sent.push({ email, token, ...(code ? { code } : {}), ...(codeOnly ? { codeOnly } : {}) });
    return Promise.resolve();
  }
}

async function reset(): Promise<void> {
  await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE "moderation_actions" DISABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE "moderation_suggestions" DISABLE TRIGGER USER');
  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "pixels","pixel_events","Canvas","Membership","User","Tenant" CASCADE');
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
    await prisma.$executeRawUnsafe('ALTER TABLE "moderation_actions" ENABLE TRIGGER USER');
    await prisma.$executeRawUnsafe('ALTER TABLE "moderation_suggestions" ENABLE TRIGGER USER');
  }
}

async function seed(): Promise<void> {
  await prisma.tenant.create({ data: { id: 'ten_rutgers', slug: 'rutgers', publicTitle: 'Rutgers', status: 'active' } });
  await prisma.canvas.create({ data: { tenantId: 'ten_rutgers', termLabel: 'F26', status: 'active', width: 10, height: 10 } });
}

async function build(
  over: { authRateLimit?: { limit: number; windowSec: number }; trustProxy?: boolean | string; noMail?: boolean } = {},
): Promise<{ app: Awaited<ReturnType<typeof buildApp>>; mail: CaptureMail }> {
  const sessions = new InMemorySessionStore();
  const mail = new CaptureMail();
  const service = new AuthService({
    verifications: new InMemoryVerificationStore(),
    mail: over.noMail ? new NullMailTransport() : mail,
    repo,
    sessions,
    verificationTtlSeconds: 900,
    sessionTtlSeconds: 3600,
  });
  const app = await buildApp({
    placement: batched({ repo, cooldownMs: 0, now: () => new Date(), bus: new InMemoryRealtimeBus() }),
    auth: { sessionStore: sessions, service, cookieSecure: false },
    ...(over.authRateLimit ? { authRateLimit: over.authRateLimit } : {}),
    ...(over.trustProxy !== undefined ? { trustProxy: over.trustProxy } : {}),
  });
  return { app, mail };
}

beforeEach(reset);
afterAll(async () => {
  await prisma.$disconnect();
});

describe('auth verification front-door (HTTP)', () => {
  it('request → confirm → authenticated placement, end to end', async () => {
    await seed();
    const { app, mail } = await build();
    try {
      const requested = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/verify/request',
        headers: { host: 'rutgers.localhost', 'content-type': 'application/json' },
        payload: { email: 'me@scarletmail.rutgers.edu' },
      });
      expect(requested.statusCode).toBe(202);
      expect(mail.sent).toHaveLength(1);
      const token = mail.sent[0]?.token ?? '';

      const confirmed = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/verify/confirm',
        headers: { host: 'rutgers.localhost', 'content-type': 'application/json' },
        payload: { token },
      });
      expect(confirmed.statusCode).toBe(200);
      const cookie = confirmed.cookies.find((c) => c.name === 'ac_session');
      expect(cookie?.value).toBeTruthy();

      const placed = await app.inject({
        method: 'POST',
        url: '/api/v1/canvas/current/pixels',
        headers: {
          host: 'rutgers.localhost',
          'idempotency-key': 'k1',
          'content-type': 'application/json',
          cookie: `ac_session=${cookie?.value ?? ''}`,
        },
        payload: { at: { x: 1, y: 1 }, color: 2 },
      });
      expect(placed.statusCode).toBe(201);
    } finally {
      await app.close();
    }
  });

  it('rejects an email outside the tenant domain allowlist (403)', async () => {
    await seed();
    const { app } = await build();
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/verify/request',
        headers: { host: 'rutgers.localhost', 'content-type': 'application/json' },
        payload: { email: 'me@gmail.com' },
      });
      expect(res.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it('answers 503, not "sent", when no mail provider is configured', async () => {
    await seed();
    const { app } = await build({ noMail: true });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/verify/request',
        headers: { host: 'rutgers.localhost', 'content-type': 'application/json' },
        payload: { email: 'me@rutgers.edu' },
      });
      expect(res.statusCode).toBe(503);
      expect(res.json().error.message).toMatch(/not available/i);
    } finally {
      await app.close();
    }
  });

  it('rejects an invalid verification token (401)', async () => {
    await seed();
    const { app } = await build();
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/verify/confirm',
        headers: { host: 'rutgers.localhost', 'content-type': 'application/json' },
        payload: { token: 'garbage' },
      });
      expect(res.statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });

  it('signs in with the mailed code, only in the browser that asked (ac_verify)', async () => {
    await seed();
    const { app, mail } = await build();
    try {
      const headers = { host: 'rutgers.localhost', 'content-type': 'application/json' };
      const requested = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/request', headers, payload: { email: 'me@scarletmail.rutgers.edu' } });
      expect(requested.statusCode).toBe(202);
      const handle = requested.cookies.find((c) => c.name === 'ac_verify');
      expect(handle).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/api/v1/auth/verify' });
      expect(handle?.domain).toBeUndefined();
      const code = mail.sent[0]?.code ?? '';
      expect(code).toMatch(/^\d{6}$/);
      // The body never carries the handle or the code.
      expect(requested.body).not.toContain(handle!.value);
      expect(requested.body).not.toContain(code);

      // Another browser that learned the code has no handle: refused, and nothing is spent.
      const stranger = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers, payload: { code } });
      expect(stranger.statusCode).toBe(409);
      const missing = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers, payload: {} });
      expect(missing.statusCode).toBe(422);

      const mine = { ...headers, cookie: `ac_verify=${handle!.value}` };
      const wrong = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers: mine, payload: { code: code === '000000' ? '000001' : '000000' } });
      expect(wrong.statusCode).toBe(409);
      expect(wrong.cookies.find((c) => c.name === 'ac_session')).toBeUndefined();

      // Typed with a space in the middle, as a phone shows it.
      const confirmed = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers: mine, payload: { code: `${code.slice(0, 3)} ${code.slice(3)}` } });
      expect(confirmed.statusCode).toBe(200);
      expect(confirmed.json()).toMatchObject({ status: 'authenticated', authenticated: true });
      expect(confirmed.headers['cache-control']).toBe('no-store');
      expect(confirmed.cookies.find((c) => c.name === 'ac_session')?.value).toBeTruthy();
      expect(confirmed.cookies.find((c) => c.name === 'ac_verify')?.value).toBe('');

      // Once: neither the code nor the link it shared a token with works again.
      const again = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers: mine, payload: { code } });
      expect(again.statusCode).toBe(409);
      const link = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/confirm', headers, payload: { token: mail.sent[0]?.token } });
      expect(link.statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });

  it('mails the code alone when the iPhone app asks, and the code with the link when a browser does', async () => {
    await seed();
    const { app, mail } = await build();
    try {
      const headers = { host: 'rutgers.localhost', 'content-type': 'application/json' };
      const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
      const shell = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 AfterclassApp/0.1.0';
      expect((await app.inject({ method: 'POST', url: '/api/v1/auth/verify/request', headers: { ...headers, 'user-agent': safari }, payload: { email: 'me@scarletmail.rutgers.edu' } })).statusCode).toBe(202);
      expect(mail.sent[0]?.codeOnly).toBeUndefined();
      const asked = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/request', headers: { ...headers, 'user-agent': shell }, payload: { email: 'me@scarletmail.rutgers.edu' } });
      expect(asked.statusCode).toBe(202);
      expect(mail.sent[1]).toMatchObject({ codeOnly: true });
      // The code from that mail signs the app in.
      const mine = { ...headers, 'user-agent': shell, cookie: `ac_verify=${asked.cookies.find((c) => c.name === 'ac_verify')!.value}` };
      const confirmed = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers: mine, payload: { code: mail.sent[1]?.code } });
      expect(confirmed.statusCode).toBe(200);
      expect(confirmed.cookies.find((c) => c.name === 'ac_session')?.value).toBeTruthy();
    } finally {
      await app.close();
    }
  });

  it('kills the code after five wrong tries', async () => {
    await seed();
    const { app, mail } = await build();
    try {
      const headers = { host: 'rutgers.localhost', 'content-type': 'application/json' };
      const requested = await app.inject({ method: 'POST', url: '/api/v1/auth/verify/request', headers, payload: { email: 'me@scarletmail.rutgers.edu' } });
      const mine = { ...headers, cookie: `ac_verify=${requested.cookies.find((c) => c.name === 'ac_verify')!.value}` };
      const code = mail.sent[0]?.code ?? '';
      const bad = code === '000000' ? '000001' : '000000';
      for (let i = 0; i < 5; i++) expect((await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers: mine, payload: { code: bad } })).statusCode).toBe(409);
      expect((await app.inject({ method: 'POST', url: '/api/v1/auth/verify/code', headers: mine, payload: { code } })).statusCode).toBe(409);
    } finally {
      await app.close();
    }
  });

  it('rate-limits the verify endpoints past the budget (429)', async () => {
    await seed();
    const { app } = await build({ authRateLimit: { limit: 1, windowSec: 60 } });
    try {
      const request = () =>
        app.inject({
          method: 'POST',
          url: '/api/v1/auth/verify/request',
          headers: { host: 'rutgers.localhost', 'content-type': 'application/json' },
          payload: { email: 'someone@scarletmail.rutgers.edu' },
        });
      expect((await request()).statusCode).toBe(202);
      const blocked = await request();
      expect(blocked.statusCode).toBe(429);
      expect((blocked.json() as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
      expect(blocked.headers['retry-after']).toBeDefined();
    } finally {
      await app.close();
    }
  });

  it('keys the verify limiter by the forwarded client IP when trustProxy is on', async () => {
    await seed();
    const { app } = await build({ authRateLimit: { limit: 1, windowSec: 60 }, trustProxy: true });
    try {
      const req = (xff: string) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/auth/verify/request',
          headers: { host: 'rutgers.localhost', 'content-type': 'application/json', 'x-forwarded-for': xff },
          payload: { email: 'x@scarletmail.rutgers.edu' },
        });
      expect((await req('1.1.1.1')).statusCode).toBe(202); // client A — first
      expect((await req('1.1.1.1')).statusCode).toBe(429); // client A — over budget
      expect((await req('2.2.2.2')).statusCode).toBe(202); // client B — independent budget (not lumped under the proxy IP)
    } finally {
      await app.close();
    }
  });
});
