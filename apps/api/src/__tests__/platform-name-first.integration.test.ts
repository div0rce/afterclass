// A name first: an account still under the name it was created with plays nothing, is shown to
// nobody, and cannot end first run. The check is the server's, on every write (platform/name-first.ts).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform, type dto } from '@quad/core';
import { GAME_HOST, call, makeWorld, place, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let quit: Player;
beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ texts: 'not_configured' });
  ana = await signIn(world, 'ana');
  // Signed in, then walked away from first run before picking a name.
  quit = await signIn(world, 'quit', { unnamed: true });
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

type Refusal = { error?: { code?: string; details?: { reason?: string } } };
const refused = (res: { status: number; body: unknown }): boolean => res.status === 409 && (res.body as Refusal).error?.details?.reason === platform.NAME_REQUIRED;
const session = async (p: Player) => (await call<dto.SessionResponse>(world, p, 'GET', '/api/v1/session', undefined, { host: GAME_HOST })).body;
const found = async (by: Player, q: string): Promise<string[]> =>
  (await call<platform.PlayerSearchResponse>(world, by, 'GET', `/api/v1/players?q=${encodeURIComponent(q)}`)).body.players.map((p) => p.card.handle);
const details = { graduationYear: new Date().getUTCFullYear() + 1, adult: true };

describe('an account that has not picked its name', () => {
  it('carries the name it was created with, which nobody can pick', async () => {
    expect(platform.isPlaceholderHandle(quit.handle)).toBe(true);
    const taken = await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'user_0123456789' });
    expect(taken.status, taken.raw).toBe(422);
    // The shape is what is reserved, not the word.
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'user_friendly' })).status).toBe(200);
  });

  it('plays nothing: every write but setting itself up is refused, on either host', async () => {
    expect(refused(await call(world, quit, 'POST', '/api/v1/friends/requests', { handle: ana.handle }))).toBe(true);
    expect(await place(world, quit, 1, 1)).toBe(409);
    expect(await prisma.pixelEvent.count({ where: { actorUserId: quit.userId } })).toBe(0);
    // It can still read, be counted as a page view, answer the class step and sign out.
    expect((await call(world, quit, 'GET', '/api/v1/account')).status).toBe(200);
    expect((await call(world, quit, 'POST', '/api/v1/views', { surface: 'start' })).status).toBe(204);
    expect((await call(world, quit, 'PATCH', '/api/v1/account', details)).status).toBe(200);
    expect((await call(world, quit, 'POST', '/api/v1/auth/signout')).status).toBeLessThan(300);
  });

  it('cannot end first run, and is told so by the session a game reads', async () => {
    expect((await call(world, quit, 'PATCH', '/api/v1/account', details)).status).toBe(200);
    expect(refused(await call(world, quit, 'POST', '/api/v1/account/onboarding/complete', {}))).toBe(true);
    expect(await session(quit)).toMatchObject({ authenticated: true, onboarded: false });
    expect((await call<{ onboarded: boolean }>(world, quit, 'GET', '/api/v1/account')).body.onboarded).toBe(false);
  });

  it('is shown to nobody: not in search, not by its name', async () => {
    expect(await found(ana, 'user_')).toEqual([]);
    expect((await call(world, ana, 'GET', `/api/v1/players/${quit.handle}`)).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/friends/requests', { handle: quit.handle })).status).toBe(404);
  });

  it('plays and is found from the moment it picks a name, and finishes first run', async () => {
    expect((await call(world, quit, 'PATCH', '/api/v1/account', { handle: 'quinn', ...details })).status).toBe(200);
    expect(await found(ana, 'qui')).toEqual(['quinn']);
    expect((await call(world, quit, 'POST', '/api/v1/friends/requests', { handle: ana.handle })).status).toBe(201);
    expect(await place(world, quit, 2, 2)).toBe(201);
    // Named, but first run is still open: a game's page reads that and sends them back to it.
    expect(await session(quit)).toMatchObject({ authenticated: true, onboarded: false });
    const done = await call<platform.CompleteOnboardingResponse>(world, quit, 'POST', '/api/v1/account/onboarding/complete', {});
    expect(done.status, done.raw).toBe(200);
    expect(await session(quit)).toMatchObject({ authenticated: true, onboarded: true });
  });

  it('is not a load-test account, which never picks a name and is not held to this', async () => {
    await prisma.user.update({ where: { id: quit.userId }, data: { isSynthetic: true } });
    expect(await place(world, quit, 3, 3)).toBe(201);
  });
});

describe('a visitor and a named account', () => {
  it('are not touched by the rule', async () => {
    expect((await call(world, null, 'POST', '/api/v1/friends/requests', { handle: ana.handle })).status).toBe(401);
    expect(await place(world, ana, 4, 4)).toBe(201);
    expect(await session(ana)).toMatchObject({ authenticated: true, onboarded: false });
  });
});
