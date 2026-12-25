// Global Afterclass sign-in: one account and one session across the platform root and the games.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GAME_HOST, PLATFORM_HOST, TENANT_ID, call, makeWorld, place, prisma, reset, seedWorld, signIn, useGameHost, type World } from './harness.js';

useGameHost();

let world: World;
beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld();
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('one sign-in for the platform and every game', () => {
  it('signing in on the platform root signs the player in on the game subdomain', async () => {
    const requested = await call(world, null, 'POST', '/api/v1/auth/verify/request', { email: 'ana@rutgers.edu' });
    expect(requested.status).toBe(202);
    const confirmed = await call(world, null, 'POST', '/api/v1/auth/verify/confirm', { token: world.mail.sent[0]?.token });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body).toMatchObject({ authenticated: true, created: true, onboarded: false, next: null });

    // The cookie covers the whole platform and is not readable by scripts.
    const cookie = confirmed.setCookie.find((c) => c.startsWith('ac_session='));
    expect(cookie).toMatch(/Domain=afterclass\.localhost/i);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//i);
    const header = cookie?.split(';')[0] ?? '';

    const account = await call(world, null, 'GET', '/api/v1/account', undefined, { cookie: header });
    expect(account.body).toMatchObject({ authenticated: true, role: 'participant', university: { slug: 'rutgers' }, tickets: 0 });

    // Same cookie, game host: Quad sees a signed-in player and, once they have picked a name
    // (platform-name-first), accepts a placement.
    const session = await call(world, null, 'GET', '/api/v1/session', undefined, { cookie: header, host: GAME_HOST });
    expect(session.body).toMatchObject({ authenticated: true, role: 'participant', onboarded: false });
    expect((await call(world, null, 'PATCH', '/api/v1/account', { handle: 'ana' }, { cookie: header })).status).toBe(200);
    const placed = await call(world, null, 'POST', '/api/v1/canvas/current/pixels', { at: { x: 1, y: 1 }, color: 2 }, {
      cookie: header, host: GAME_HOST, 'idempotency-key': 'k1',
    });
    expect(placed.status).toBe(201);
  });

  it('a sign-in started on the game host also yields the platform-wide cookie', async () => {
    const ana = await signIn(world, 'ana', { host: GAME_HOST });
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true, card: { handle: 'ana' } });
  });

  it('keeps university verification: other email domains and unknown hosts are refused', async () => {
    expect((await call(world, null, 'POST', '/api/v1/auth/verify/request', { email: 'me@gmail.com' })).status).toBe(403);
    expect((await call(world, null, 'POST', '/api/v1/auth/verify/request', { email: 'not-an-email' })).status).toBe(422);
    expect((await call(world, null, 'POST', '/api/v1/auth/verify/request', { email: 'ana@rutgers.edu' }, { host: 'evil.example' })).status).toBe(404);
    expect(world.mail.sent).toHaveLength(0);
  });

  it('never exposes the email address in the account response', async () => {
    const ana = await signIn(world, 'ana');
    const account = await call(world, ana, 'GET', '/api/v1/account');
    expect(account.raw).not.toContain(ana.email);
    expect(account.raw).not.toContain('rutgers.edu');
  });

  it('reports created only for the first sign-in of an account', async () => {
    const first = await signIn(world, 'ana', { email: 'ana@rutgers.edu' });
    const second = await signIn(world, 'ana', { email: 'ana@rutgers.edu' });
    expect(first.confirm.created).toBe(true);
    expect(second.confirm.created).toBe(false);
    expect(second.userId).toBe(first.userId);
    expect(await prisma.user.count()).toBe(1);
  });
});

describe('return destination after sign-in', () => {
  const nextFor = async (next: string): Promise<string | null> => (await signIn(world, `u${Math.random().toString(36).slice(2, 8)}`, { next })).confirm.next;

  it('returns the player to the game they came from', async () => {
    expect(await nextFor(`https://${GAME_HOST}/canvas`)).toBe(`https://${GAME_HOST}/canvas`);
    expect(await nextFor('/shop')).toBe('/shop');
  });

  it('drops any destination that is not on the platform (no open redirect)', async () => {
    for (const bad of ['https://evil.example/', '//evil.example', 'https://afterclass.localhost.evil.example/', 'javascript:alert(1)', '/\\evil.example', 'https://user:pw@quad.afterclass.localhost/', 'https://nope.afterclass.localhost/']) {
      expect(await nextFor(bad)).toBeNull();
    }
  });
});

describe('session lifecycle', () => {
  it('sign-out kills the session on every host and clears the platform cookie', async () => {
    const ana = await signIn(world, 'ana');
    const out = await call(world, ana, 'POST', '/api/v1/auth/signout', undefined, { host: GAME_HOST });
    expect(out.status).toBe(200);
    expect(out.setCookie.some((c) => /^ac_session=;/.test(c) && /Domain=afterclass\.localhost/i.test(c))).toBe(true);
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
    expect((await call(world, ana, 'GET', '/api/v1/session', undefined, { host: GAME_HOST })).body).toEqual({ authenticated: false });
    expect(await place(world, ana, 2, 2)).toBe(401);
    // A signed-out request cannot sign out again.
    expect((await call(world, ana, 'POST', '/api/v1/auth/signout')).status).toBe(401);
  });

  it('sign out everywhere revokes every session of the account, and only that account', async () => {
    const phone = await signIn(world, 'ana', { email: 'ana@rutgers.edu' });
    const laptop = await signIn(world, 'ana', { email: 'ana@rutgers.edu' });
    const ben = await signIn(world, 'ben');
    expect(phone.cookie).not.toBe(laptop.cookie);
    expect((await call(world, phone, 'POST', '/api/v1/auth/signout-all')).status).toBe(200);
    expect((await call(world, phone, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
    expect((await call(world, laptop, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
    expect((await call(world, ben, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true });
  });

  it('a session expires on the server after its lifetime', async () => {
    const ana = await signIn(world, 'ana');
    world.clock.now += 3599 * 1000;
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true });
    world.clock.now += 2 * 1000;
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
  });

  it('a suspended member is signed out in effect even with a live session', async () => {
    const ana = await signIn(world, 'ana');
    await prisma.membership.updateMany({ where: { userId: ana.userId }, data: { status: 'suspended' } });
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
    expect(await place(world, ana, 3, 3)).toBe(401);
  });

  it('a forged or unknown session id is anonymous', async () => {
    const forged = { cookie: 'ac_session=' + 'f'.repeat(64) } as never;
    expect((await call(world, forged, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
    expect((await call(world, forged, 'PATCH', '/api/v1/account', { bio: 'x' })).status).toBe(401);
  });

  it('carries a pre-platform Quad cookie over to the shared cookie', async () => {
    const ana = await signIn(world, 'ana');
    const legacy = ana.cookie.replace('ac_session=', 'quad_session=');
    const res = await call(world, null, 'GET', '/api/v1/session', undefined, { host: GAME_HOST, cookie: legacy });
    expect(res.body).toMatchObject({ authenticated: true });
    expect(res.setCookie.some((c) => c.startsWith(ana.cookie) && /Domain=afterclass\.localhost/i.test(c))).toBe(true);
    expect(res.setCookie.some((c) => /^quad_session=;/.test(c))).toBe(true);
  });

  it('the session cookie is ignored on a host the platform does not serve', async () => {
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'GET', '/api/v1/account', undefined, { host: 'evil.example' })).body).toEqual({ authenticated: false });
  });
});

describe('cross-site request forgery', () => {
  it('refuses state changes from other sites and accepts them from the platform', async () => {
    const ana = await signIn(world, 'ana');
    const patch = (headers: Record<string, string>) => call(world, ana, 'PATCH', '/api/v1/account', { bio: 'hello' }, headers);
    expect((await patch({ origin: 'https://evil.example' })).status).toBe(403);
    expect((await patch({ origin: 'null' })).status).toBe(403);
    expect((await patch({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await patch({ origin: 'https://afterclass.localhost.evil.example' })).status).toBe(403);
    expect((await patch({ origin: `http://${PLATFORM_HOST}`, 'sec-fetch-site': 'same-origin' })).status).toBe(200);
    expect((await patch({ origin: `http://${GAME_HOST}`, 'sec-fetch-site': 'same-site' })).status).toBe(200);
    // Nothing was written by the refused requests.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).bio).toBe('hello');
  });

  it('refuses a form-encoded body, which is what a cross-site HTML form can send', async () => {
    const ana = await signIn(world, 'ana');
    const res = await world.app.inject({
      method: 'POST',
      url: '/api/v1/auth/signout',
      headers: { host: PLATFORM_HOST, cookie: ana.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'a=1',
    });
    expect(res.statusCode).toBe(415);
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true });
  });

  it('reading is never blocked by the origin check', async () => {
    expect((await call(world, null, 'GET', '/api/v1/account', undefined, { origin: 'https://evil.example' })).status).toBe(200);
  });
});

describe('usernames', () => {
  it('are unique across the platform regardless of case', async () => {
    await signIn(world, 'Ana');
    const ben = await signIn(world, 'ben');
    expect((await call(world, ben, 'PATCH', '/api/v1/account', { handle: 'ANA' })).status).toBe(409);
    expect((await call(world, ben, 'PATCH', '/api/v1/account', { handle: 'ben2' })).body).toMatchObject({ card: { handle: 'ben2' } });
  });

  it('reject reserved, abusive and malformed names', async () => {
    const ana = await signIn(world, 'ana');
    for (const handle of ['admin', 'Afterclass', 'a', 'has space', 'x'.repeat(25), 'n1gg4z']) {
      expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle })).status).toBe(422);
    }
  });

  it('new accounts get a username key and an invite code', async () => {
    const ana = await signIn(world, 'ana');
    const row = await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } });
    expect(row.handleKey).toBe('ana');
    expect(row.referralCode).toMatch(/^[0-9A-F]{10}$/);
    expect((await prisma.membership.findFirstOrThrow({ where: { userId: ana.userId } })).tenantId).toBe(TENANT_ID);
  });
});

describe('privacy and consent settings', () => {
  it('stores privacy choices and refuses unknown values', async () => {
    const ana = await signIn(world, 'ana');
    const ok = await call(world, ana, 'PATCH', '/api/v1/account', { privacy: { profileVisibility: 'friends', friendRequestPolicy: 'nobody', activityVisibility: 'nobody' } });
    expect(ok.body).toMatchObject({ privacy: { profileVisibility: 'friends', friendRequestPolicy: 'nobody', activityVisibility: 'nobody' } });
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { privacy: { profileVisibility: 'everyone-and-their-dog' } })).status).toBe(422);
  });

  it('release emails are opt-in, and marketing texts need a verified phone', async () => {
    const ana = await signIn(world, 'ana');
    const before = await call(world, ana, 'GET', '/api/v1/account');
    expect(before.body).toMatchObject({ phoneVerified: false, consents: { smsMarketing: false, releaseEmail: false } });
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { consents: { releaseEmail: true } })).body).toMatchObject({ consents: { releaseEmail: true } });
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { consents: { smsMarketing: true } })).status).toBe(409);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { consents: { releaseEmail: false } })).body).toMatchObject({ consents: { releaseEmail: false } });
  });
});
