// First run and tutorials: done once, paid once, and never a way to be sent somewhere unsafe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { GAME_HOST, call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  // No text provider here, so no phone is asked for; the phone rule has its own test below.
  world = await makeWorld({ texts: 'not_configured' });
  ana = await signIn(world, 'ana');
  await answer(ana);
});

/** The class step (graduation year and the age answer), which first run cannot end without; its own rules are in platform-details. */
async function answer(p: Player): Promise<void> {
  const res = await call(world, p, 'PATCH', '/api/v1/account', { graduationYear: new Date().getUTCFullYear() + 1, adult: true });
  expect(res.status, res.raw).toBe(200);
}
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const paid = async (p: Player, kind: string): Promise<number> => (await prisma.ledgerEntry.aggregate({ where: { userId: p.userId, kind }, _sum: { delta: true } }))._sum.delta ?? 0;
const complete = (p: Player | null, payload?: unknown, host?: string) =>
  call<platform.CompleteOnboardingResponse>(world, p, 'POST', '/api/v1/account/onboarding/complete', payload, host ? { host } : {});
const account = async (p: Player) => (await call<Extract<platform.AccountResponse, { authenticated: true }>>(world, p, 'GET', '/api/v1/account')).body;
const GAME = 'http://quad.afterclass.localhost/';

describe('first run', () => {
  it('is where a new account is sent, and finishing it pays once and says where to go', async () => {
    expect(ana.confirm).toMatchObject({ created: true, onboarded: false });
    expect((await account(ana)).onboarded).toBe(false);

    const done = await complete(ana, { next: 'http://quad.afterclass.localhost/canvas' });
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ onboarded: true, granted: 150, next: 'http://quad.afterclass.localhost/canvas' });
    // 150 for finishing, and 25 from the achievement that finishing unlocks.
    expect(await account(ana)).toMatchObject({ onboarded: true, tickets: 175 });

    // Finishing again pays nothing, and the next sign-in goes straight on.
    expect((await complete(ana)).body).toEqual({ onboarded: true, granted: 0, next: GAME });
    expect(await paid(ana, 'onboarding')).toBe(150);
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId, achievementId: 'platform.setup' } })).toBe(1);
    const back = await signIn(world, 'ana', { email: ana.email });
    expect(back.confirm).toMatchObject({ created: false, onboarded: true });
  });

  it('pays once when ten completions land together', async () => {
    const all = await Promise.all(Array.from({ length: 10 }, () => complete(ana)));
    expect(all.every((r) => r.status === 200 && r.body.onboarded)).toBe(true);
    expect(all.reduce((sum, r) => sum + r.body.granted, 0)).toBe(150);
    expect(await paid(ana, 'onboarding')).toBe(150);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'onboarding' } })).toBe(1);
  });

  it('completes for a player who skipped everything optional', async () => {
    // No avatar, no consent, no invite, not even a body: only the name the account already has.
    const done = await complete(ana);
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ onboarded: true, granted: 150, next: GAME });
    expect(await account(ana)).toMatchObject({ onboarded: true, consents: { smsMarketing: false, releaseEmail: false }, phoneVerified: false });
  });

  it('only ever sends the player somewhere on the platform', async () => {
    for (const bad of ['https://evil.example/', 'https://afterclass.localhost.evil.example/', '//evil.example', '/\\evil.example', 'https://afterclass.localhost@evil.example/', 'javascript:alert(1)', 'data:text/html,x', '/ok\nSet-Cookie: x', 7, null, { href: 'x' }]) {
      const done = await complete(ana, { next: bad });
      expect(done.status).toBe(200);
      expect(done.body.next, String(bad)).toBe(GAME);
    }
    expect((await complete(ana, { next: '/shop?tab=new' })).body.next).toBe('/shop?tab=new');
    // The default is the current game, on the platform this request arrived under.
    expect((await complete(ana, undefined, `${GAME_HOST}:3152`)).body.next).toBe('http://quad.afterclass.localhost:3152/');
  });

  it('offers the free avatars and equips the one chosen, and nothing else', async () => {
    const onboarding = () => call<platform.OnboardingResponse>(world, ana, 'GET', '/api/v1/account/onboarding');
    const pick = (itemId: unknown) => call(world, ana, 'POST', '/api/v1/account/onboarding/avatar', { itemId });
    expect((await onboarding()).body).toEqual({ reward: 150, starters: [], years: expect.any(Array) }); // an empty catalog is not an error

    const art = { type: 'pixels', palette: ['#f7f4ea'], rows: ['0.', '.0'] };
    await platformRepo.economy.syncCatalog([
      { id: 'ava_free', kind: 'avatar', name: 'Ghost', rarity: 'common', price: 0, art },
      { id: 'ava_paid', kind: 'avatar', name: 'Comet', rarity: 'rare', price: 300, art },
      { id: 'ava_earned', kind: 'avatar', name: 'Earned', rarity: 'rare', price: null, art },
      { id: 'frm_free', kind: 'frame', name: 'Plain', rarity: 'common', price: 0, art: { type: 'frame', style: 'solid', color: '#fff' } },
    ]);
    expect((await onboarding()).body.starters).toEqual([{ id: 'ava_free', name: 'Ghost', art }]);

    for (const no of ['ava_paid', 'ava_earned', 'frm_free', 'nope', '', 7, null]) expect((await pick(no)).status, String(no)).toBe(404);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId } })).toBe(0);

    expect((await pick('ava_free')).status).toBe(200);
    expect((await pick('ava_free')).status).toBe(200); // choosing it again is harmless
    expect((await account(ana)).card).toEqual({ handle: 'ana', avatar: art });
    expect(await prisma.inventoryItem.findMany({ where: { userId: ana.userId }, select: { itemId: true, source: true } })).toEqual([{ itemId: 'ava_free', source: 'grant' }]);
    // The same inventory the locker reads: it is there, and worn.
    expect((await call<platform.LockerResponse>(world, ana, 'GET', '/api/v1/locker')).body.equipped).toEqual({ avatar: 'ava_free' });
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId } })).toBe(0);
  });

  it('cannot end without a verified phone where texts work, and ends once the number is verified', async () => {
    await world.app.close();
    world = await makeWorld();
    const ben = await signIn(world, 'ben');
    await answer(ben);
    const refused = await complete(ben);
    expect(refused.status).toBe(409);
    expect((await account(ben)).onboarded).toBe(false);
    expect(await paid(ben, 'onboarding')).toBe(0);

    expect((await call(world, ben, 'POST', '/api/v1/account/phone', { phone: '+12015550100' })).status).toBe(200);
    const code = /code: (\d{6})/.exec(world.sms.sent.at(-1)?.body ?? '')?.[1] ?? '';
    expect((await call(world, ben, 'POST', '/api/v1/account/phone/verify', { code })).status).toBe(200);
    expect((await complete(ben)).body).toMatchObject({ onboarded: true, granted: 150 });
    // Verifying switched no text on.
    expect((await account(ben)).consents.smsMarketing).toBe(false);
  });

  it('needs an account', async () => {
    expect((await complete(null)).status).toBe(401);
    expect((await call(world, null, 'GET', '/api/v1/account/onboarding')).status).toBe(401);
    expect((await call(world, null, 'POST', '/api/v1/account/onboarding/avatar', { itemId: 'ava_free' })).status).toBe(401);
  });
});

describe('a tutorial', () => {
  const tutorial = (p: Player | null, gameId = 'quad') => call<platform.TutorialResponse>(world, p, 'GET', `/api/v1/tutorials/${gameId}`);
  const finish = (p: Player | null, payload: unknown, gameId = 'quad') => call<platform.CompleteTutorialResponse>(world, p, 'POST', `/api/v1/tutorials/${gameId}/complete`, payload);

  it('is paid once per game and version, however often it is replayed', async () => {
    expect((await tutorial(ana)).body).toEqual({ gameId: 'quad', version: 1, completed: false });
    expect((await finish(ana, { version: 1 })).body).toEqual({ gameId: 'quad', version: 1, completed: true, granted: 50 });
    expect((await finish(ana, { version: 1 })).body).toEqual({ gameId: 'quad', version: 1, completed: true, granted: 0 });
    expect((await tutorial(ana)).body.completed).toBe(true);

    const ben = await signIn(world, 'ben');
    await answer(ben);
    const together = await Promise.all([0, 1, 2, 3, 4].map(() => finish(ben, { version: 1 })));
    expect(together.every((r) => r.status === 200)).toBe(true);
    expect(together.reduce((sum, r) => sum + r.body.granted, 0)).toBe(50);
    for (const p of [ana, ben]) expect(await paid(p, 'tutorial')).toBe(50);
    expect(await prisma.userAchievement.count({ where: { achievementId: 'platform.tutorial' } })).toBe(2);
    expect(await prisma.tutorialCompletion.count()).toBe(2);
  });

  it('refuses a stale version, a missing one, an unknown game and a visitor', async () => {
    for (const stale of [0, 2, -1]) expect((await finish(ana, { version: stale })).status).toBe(409);
    for (const junk of ['1', 1.5, null, undefined]) expect((await finish(ana, { version: junk })).status).toBe(422);
    for (const game of ['rps', 'nope', 'constructor', '__proto__']) {
      expect((await tutorial(ana, game)).status, game).toBe(404);
      expect((await finish(ana, { version: 1 }, game)).status, game).toBe(404);
    }
    expect((await tutorial(null)).status).toBe(401);
    expect((await finish(null, { version: 1 })).status).toBe(401);
    expect(await paid(ana, 'tutorial')).toBe(0);
    expect(await prisma.tutorialCompletion.count()).toBe(0);
  });
});
