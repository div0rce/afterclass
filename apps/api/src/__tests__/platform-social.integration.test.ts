// Friends, blocks and player search: one list on the Afterclass account, the same in every game.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GAME_HOST, TENANT_ID, befriend, call, makeWorld, outsider, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let ben: Player;
beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld();
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const friends = async (p: Player) => (await call<{ friends: Array<{ card: { handle: string }; lastPlayed?: { gameId: string; at: string } }>; incoming: Array<{ card: { handle: string } }>; outgoing: Array<{ card: { handle: string } }>; blocked: Array<{ handle: string }> }>(world, p, 'GET', '/api/v1/friends')).body;
const ask = (from: Player, to: string) => call(world, from, 'POST', '/api/v1/friends/requests', { handle: to });

describe('friend requests', () => {
  it('a request waits on the other player, who can accept it; both then list each other', async () => {
    expect((await ask(ana, 'ben')).status).toBe(201);
    expect((await friends(ana)).outgoing.map((r) => r.card.handle)).toEqual(['ben']);
    expect((await friends(ben)).incoming.map((r) => r.card.handle)).toEqual(['ana']);
    // Asking again changes nothing.
    expect((await ask(ana, 'ben')).body).toEqual({ status: 'pending' });

    expect((await call(world, ben, 'POST', '/api/v1/friends/requests/ana/accept')).status).toBe(200);
    expect((await friends(ana)).friends.map((f) => f.card.handle)).toEqual(['ben']);
    expect((await friends(ben)).friends.map((f) => f.card.handle)).toEqual(['ana']);
    expect((await ask(ana, 'ben')).status).toBe(409);

    // The same list from inside a game.
    const inGame = await call<{ friends: unknown[] }>(world, ana, 'GET', '/api/v1/friends', undefined, { host: GAME_HOST });
    expect(inGame.body.friends).toHaveLength(1);
  });

  it('when both ask, the second request is the yes', async () => {
    await ask(ana, 'ben');
    expect((await ask(ben, 'ana')).body).toEqual({ status: 'friends' });
    expect(await prisma.friendship.count()).toBe(1);
  });

  it('two requests crossing at the same instant leave exactly one friendship', async () => {
    const results = await Promise.all([ask(ana, 'ben'), ask(ben, 'ana')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await prisma.friendship.findMany({ select: { status: true } })).toEqual([{ status: 'accepted' }]);
  });

  it('a request can be declined or taken back, and a friendship ended', async () => {
    await ask(ana, 'ben');
    expect((await call(world, ben, 'DELETE', '/api/v1/friends/requests/ana')).status).toBe(200);
    expect((await friends(ana)).outgoing).toEqual([]);

    await ask(ana, 'ben');
    expect((await call(world, ana, 'DELETE', '/api/v1/friends/requests/ben')).status).toBe(200);
    expect((await call(world, ben, 'POST', '/api/v1/friends/requests/ana/accept')).status).toBe(404);

    await befriend(world, ana, ben);
    expect((await call(world, ben, 'DELETE', '/api/v1/friends/ana')).status).toBe(200);
    expect((await friends(ana)).friends).toEqual([]);
  });

  it('nobody can accept a request on someone else\'s behalf, or friend themself', async () => {
    const cat = await signIn(world, 'cat');
    await ask(ana, 'ben');
    expect((await call(world, cat, 'POST', '/api/v1/friends/requests/ana/accept')).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/friends/requests/ben/accept')).status).toBe(404);
    expect((await ask(ana, 'ana')).status).toBe(404);
    expect((await call(world, null, 'GET', '/api/v1/friends')).status).toBe(401);
  });

  it('a player who turned requests off gets none, and is told nothing about blocks', async () => {
    await call(world, ben, 'PATCH', '/api/v1/account', { privacy: { friendRequestPolicy: 'nobody' } });
    const refused = await ask(ana, 'ben');
    expect(refused.status).toBe(403);

    const cat = await signIn(world, 'cat');
    await call(world, cat, 'PUT', '/api/v1/blocks/ana');
    const blocked = await ask(ana, 'cat');
    // Exactly the same answer as "requests are off".
    expect({ status: blocked.status, message: (blocked.body as { error: { message: string } }).error.message })
      .toEqual({ status: refused.status, message: (refused.body as { error: { message: string } }).error.message });
    // Ben can still ask others himself.
    expect((await ask(ben, 'ana')).status).toBe(201);
  });

  it('students of another university cannot be found, friended or blocked', async () => {
    await outsider('zed');
    expect((await ask(ana, 'zed')).status).toBe(404);
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/zed')).status).toBe(404);
    expect((await call<{ players: unknown[] }>(world, ana, 'GET', '/api/v1/players?q=zed')).body.players).toEqual([]);
  });

  it('friend requests are rate limited per player', async () => {
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await ask(ana, 'ben')).status;
    expect(last).toBe(429);
  });
});

describe('blocking', () => {
  it('ends the friendship, hides each from the other and cannot be worked around', async () => {
    await befriend(world, ana, ben);
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/ben')).status).toBe(200);
    expect((await friends(ana)).friends).toEqual([]);
    expect((await friends(ben)).friends).toEqual([]);
    expect((await friends(ana)).blocked.map((b) => b.handle)).toEqual(['ben']);
    // The blocked player is not told, and sees no block list entry.
    expect((await friends(ben)).blocked).toEqual([]);

    expect((await ask(ben, 'ana')).status).toBe(403);
    expect((await ask(ana, 'ben')).status).toBe(403);
    const search = (p: Player, q: string) => call<{ players: Array<{ card: { handle: string } }> }>(world, p, 'GET', `/api/v1/players?q=${q}`);
    expect((await search(ben, 'ana')).body.players).toEqual([]);
    expect((await search(ana, 'ben')).body.players).toEqual([]);

    expect((await call(world, ana, 'DELETE', '/api/v1/blocks/ben')).status).toBe(200);
    expect((await ask(ben, 'ana')).status).toBe(201);
  });
});

describe('finding players', () => {
  it('matches the start of a username and says how you stand with each player', async () => {
    const benji = await signIn(world, 'benji');
    await befriend(world, ana, ben);
    await ask(benji, 'ana');
    const found = await call<{ players: Array<{ card: Record<string, unknown>; relation: string }> }>(world, ana, 'GET', '/api/v1/players?q=ben');
    expect(found.body.players.map((p) => [p.card['handle'], p.relation])).toEqual([['ben', 'friend'], ['benji', 'incoming']]);
    // A card is a username and cosmetics. Nothing private rides along.
    expect(JSON.stringify(found.body)).not.toMatch(/rutgers\.edu|email|phone/i);
    expect((await call<{ players: unknown[] }>(world, ana, 'GET', '/api/v1/players?q=b')).body.players).toEqual([]);
    expect((await call<{ players: unknown[] }>(world, ana, 'GET', '/api/v1/players?q=%25%25')).body.players).toEqual([]);
  });
});

describe('what friends see', () => {
  it('shares the last game played only when the player opted in, and only by day', async () => {
    await befriend(world, ana, ben);
    await prisma.gameParticipation.upsert({
      where: { userId_gameId_instanceId: { userId: ben.userId, gameId: 'quad', instanceId: 'cv' } },
      create: { userId: ben.userId, gameId: 'quad', instanceId: 'cv', tenantId: TENANT_ID },
      update: {},
    });
    // Off by default.
    expect((await friends(ana)).friends[0]?.lastPlayed).toBeUndefined();
    await call(world, ben, 'PATCH', '/api/v1/account', { privacy: { activityVisibility: 'friends' } });
    const shared = (await friends(ana)).friends[0]?.lastPlayed;
    expect(shared?.gameId).toBe('quad');
    expect(shared?.at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('a friend can be nudged to a game once a day; strangers cannot', async () => {
    const cat = await signIn(world, 'cat');
    expect((await call(world, ana, 'POST', '/api/v1/friends/cat/invite', { gameId: 'quad' })).status).toBe(403);
    await befriend(world, ana, ben);
    expect((await call(world, ana, 'POST', '/api/v1/friends/ben/invite', { gameId: 'nope' })).status).toBe(422);
    expect((await call(world, ana, 'POST', '/api/v1/friends/ben/invite', { gameId: 'quad' })).status).toBe(201);
    expect((await call(world, ana, 'POST', '/api/v1/friends/ben/invite', { gameId: 'quad' })).body).toEqual({ status: 'already' });
    // A new username is not a new sender.
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'ana_again' })).status).toBe(200);
    expect((await call(world, ana, 'POST', '/api/v1/friends/ben/invite', { gameId: 'quad' })).body).toEqual({ status: 'already' });
    expect(await prisma.notification.count({ where: { userId: ben.userId, type: 'game.invite' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: cat.userId } })).toBe(0);
  });
});
