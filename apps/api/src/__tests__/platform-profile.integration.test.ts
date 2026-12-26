// Profiles, what a game reports about play, and the inbox.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { character, type platform } from '@quad/core';
import { GAME_HOST, TENANT_ID, befriend, call, makeWorld, outsider, place, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let canvasId: string;
let ana: Player;
let ben: Player;
beforeEach(async () => {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld();
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const profile = (viewer: Player | null, handle: string) => call<platform.PlayerProfile>(world, viewer, 'GET', `/api/v1/players/${handle}`);
const setPrivacy = (p: Player, privacy: Partial<platform.PrivacySettings>) => call(world, p, 'PATCH', '/api/v1/account', { privacy });

describe('a profile', () => {
  it('shows another player of the university the public things, and nothing private', async () => {
    await call(world, ben, 'PATCH', '/api/v1/account', { displayName: 'Ben B', bio: 'Night owl.' });
    const seen = await profile(ana, 'ben');
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({
      card: { handle: 'ben', displayName: 'Ben B' },
      relation: 'none',
      limited: false,
      university: 'Rutgers',
      bio: 'Night owl.',
      friends: 0,
      games: [],
    });
    expect(seen.body.joinedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The private account view has these; a profile never does.
    for (const secret of ['@rutgers.edu', 'referralCode', 'tickets', 'phone', 'consents', ben.email]) expect(seen.raw).not.toContain(secret);
    // Any case, with or without the @.
    expect((await profile(ana, '@BEN')).body.card.handle).toBe('ben');
  });

  it('needs an account, and does not exist for an unknown name or a player of another university', async () => {
    expect((await profile(null, 'ben')).status).toBe(401);
    expect((await profile(ana, 'nobody')).status).toBe(404);
    await outsider('zed');
    expect((await profile(ana, 'zed')).status).toBe(404);
  });

  it('says how the viewer stands with the player', async () => {
    expect((await profile(ana, 'ana')).body.relation).toBe('self');
    await call(world, ana, 'POST', '/api/v1/friends/requests', { handle: 'ben' });
    expect((await profile(ana, 'ben')).body.relation).toBe('outgoing');
    expect((await profile(ben, 'ana')).body.relation).toBe('incoming');
    await call(world, ben, 'POST', '/api/v1/friends/requests/ana/accept');
    expect((await profile(ana, 'ben')).body).toMatchObject({ relation: 'friend', friends: 1 });
  });

  it('set to friends only, shows strangers just the card', async () => {
    await call(world, ben, 'PATCH', '/api/v1/account', { bio: 'Friends know.' });
    await setPrivacy(ben, { profileVisibility: 'friends' });
    const stranger = await profile(ana, 'ben');
    expect(stranger.body).toEqual({ card: { handle: 'ben', look: character.starter(ben.userId) }, relation: 'none', limited: true });
    expect(stranger.raw).not.toContain('Friends know.');

    await befriend(world, ana, ben);
    expect((await profile(ana, 'ben')).body).toMatchObject({ limited: false, bio: 'Friends know.' });
  });

  it('set to private, shows only its owner (and staff, who moderate names and bios)', async () => {
    await call(world, ben, 'PATCH', '/api/v1/account', { bio: 'Mine.' });
    await setPrivacy(ben, { profileVisibility: 'private' });
    await befriend(world, ana, ben);
    expect((await profile(ana, 'ben')).body).toEqual({ card: { handle: 'ben', look: character.starter(ben.userId) }, relation: 'friend', limited: true });
    expect((await profile(ben, 'ben')).body).toMatchObject({ limited: false, bio: 'Mine.' });

    const mod = await signIn(world, 'kai');
    expect((await profile(mod, 'ben')).body.limited).toBe(true);
    await promote(mod, 'moderator');
    expect((await profile(mod, 'ben')).body).toMatchObject({ limited: false, bio: 'Mine.' });
  });

  it('does not exist for either player once one blocks the other', async () => {
    await call(world, ana, 'PUT', '/api/v1/blocks/ben');
    expect((await profile(ana, 'ben')).status).toBe(404);
    expect((await profile(ben, 'ana')).status).toBe(404);
    await call(world, ana, 'DELETE', '/api/v1/blocks/ben');
    expect((await profile(ben, 'ana')).status).toBe(200);
  });
});

describe('what a game reports', () => {
  it('a placement counts once toward the day, the season and the profile', async () => {
    expect(await place(world, ben, 1, 1, 3)).toBe(201);
    expect(await place(world, ben, 2, 1, 3)).toBe(201);

    expect(await prisma.gameDay.findMany({ select: { userId: true, gameId: true, score: true } })).toEqual([{ userId: ben.userId, gameId: 'quad', score: 2 }]);
    expect(await prisma.gameParticipation.findMany({ select: { userId: true, gameId: true, instanceId: true, tenantId: true } })).toEqual([
      { userId: ben.userId, gameId: 'quad', instanceId: canvasId, tenantId: TENANT_ID },
    ]);

    const own = (await profile(ben, 'ben')).body;
    expect(own.games).toHaveLength(1);
    expect(own.games?.[0]).toMatchObject({ gameId: 'quad', name: 'QUAD', seasons: 1, daysPlayed: 1 });
    expect(own.games?.[0]?.stats).toEqual(
      expect.arrayContaining([
        { label: 'Pixels placed', value: '2' },
        { label: 'Still standing', value: '2' },
        { label: 'Longest streak', value: '1 day' },
      ]),
    );
    expect(own.games?.[0]?.stats.find((s) => s.label === 'Favorite color')?.color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('a repeated request with the same key is not counted again', async () => {
    const send = () =>
      call(world, ben, 'POST', '/api/v1/canvas/current/pixels', { at: { x: 4, y: 4 }, color: 2 }, { host: GAME_HOST, 'idempotency-key': 'same-key-0001' });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(201);
    expect((await prisma.gameDay.findFirstOrThrow({ where: { userId: ben.userId } })).score).toBe(1);
  });

  it('placements made at the same moment all count', async () => {
    const players = await Promise.all(['dee', 'eli', 'fay', 'gus'].map((name) => signIn(world, name)));
    await Promise.all(players.map((p, i) => place(world, p, 10 + i, 10, 1)));
    await Promise.all(players.map((p, i) => place(world, p, 10 + i, 11, 1)));
    const days = await prisma.gameDay.findMany({ select: { score: true } });
    expect(days.map((d) => d.score)).toEqual([2, 2, 2, 2]);
  });

  it('a new day starts a new score and a later canvas a new season', async () => {
    await world.app.close();
    world = await makeWorld({ sessionTtlSeconds: 3 * 24 * 60 * 60 }); // a session that outlives the day change
    ben = await signIn(world, 'benny');
    expect(await place(world, ben, 1, 1)).toBe(201);
    world.clock.now += 24 * 60 * 60 * 1000;
    await prisma.canvas.updateMany({ where: { id: canvasId }, data: { status: 'archived' } });
    await prisma.canvas.create({ data: { tenantId: TENANT_ID, termLabel: 'S27', status: 'active', width: 20, height: 20 } });
    expect(await place(world, ben, 1, 1)).toBe(201);
    expect(await prisma.gameDay.count({ where: { userId: ben.userId } })).toBe(2);
    expect((await profile(ben, 'benny')).body.games?.[0]).toMatchObject({ seasons: 2, daysPlayed: 2 });
  });

  it('shows when someone last played only to them, and to friends they share activity with', async () => {
    await place(world, ben, 1, 1);
    const lastPlayed = async (viewer: Player) => (await profile(viewer, 'ben')).body.games?.[0]?.lastPlayed;
    expect(await lastPlayed(ben)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await befriend(world, ana, ben);
    expect(await lastPlayed(ana)).toBeUndefined(); // sharing activity is off until a player turns it on
    await setPrivacy(ben, { activityVisibility: 'friends' });
    expect(await lastPlayed(ana)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const cat = await signIn(world, 'cat');
    expect((await profile(cat, 'ben')).body.games?.[0]).toMatchObject({ gameId: 'quad' }); // a stranger sees the game,
    expect((await profile(cat, 'ben')).body.games?.[0]?.lastPlayed).toBeUndefined(); // not the date
  });

  it("feeds a guild's weekly score", async () => {
    world = await (async () => {
      await world.app.close();
      return makeWorld({ rewards: { guild: { createCost: 0 } } });
    })();
    ana = await signIn(world, 'ana2');
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Night Shift', tag: 'NITE' })).status).toBe(201);
    await place(world, ana, 3, 3);
    await place(world, ana, 4, 3);
    const guild = await call<platform.GuildDetail>(world, ana, 'GET', '/api/v1/guilds/night-shift');
    expect(guild.body.weekScore).toBe(2);
    expect(guild.body.roster[0]?.weekScore).toBe(2);
  });
});

describe('the inbox', () => {
  const inbox = (p: Player | null) => call<platform.NotificationsResponse>(world, p, 'GET', '/api/v1/notifications');

  it('collects what happened, newest first, and counts what is unread', async () => {
    expect((await inbox(null)).status).toBe(401);
    expect((await inbox(ben)).body).toEqual({ items: [], unread: 0 });

    await call(world, ana, 'POST', '/api/v1/friends/requests', { handle: 'ben' });
    const got = (await inbox(ben)).body;
    expect(got.unread).toBe(1);
    expect(got.items).toHaveLength(1);
    expect(got.items[0]).toMatchObject({ type: 'friend.request', read: false, data: { handle: 'ana' }, line: { room: 'friends', text: '@ana wants to be friends', href: '/friends', action: 'Accept' } });
    expect((await call<platform.AccountResponse>(world, ben, 'GET', '/api/v1/account')).body).toMatchObject({ unread: 1 });
    // Nothing in a notification identifies anyone beyond their public name.
    expect((await inbox(ben)).raw).not.toContain('@rutgers.edu');
  });

  it('marks chosen notifications, or all of them, read', async () => {
    const cat = await signIn(world, 'cat');
    await call(world, ana, 'POST', '/api/v1/friends/requests', { handle: 'ben' });
    await call(world, cat, 'POST', '/api/v1/friends/requests', { handle: 'ben' });
    const [first] = (await inbox(ben)).body.items;

    expect((await call(world, ben, 'POST', '/api/v1/notifications/read', { ids: [first?.id] })).body).toEqual({ unread: 1 });
    expect((await call(world, ben, 'POST', '/api/v1/notifications/read')).body).toEqual({ unread: 0 });
    expect((await inbox(ben)).body.items.every((n) => n.read)).toBe(true);
    expect((await call(world, ben, 'POST', '/api/v1/notifications/read', { ids: 'all' })).status).toBe(422);
  });

  it("never touches another player's notifications", async () => {
    await call(world, ana, 'POST', '/api/v1/friends/requests', { handle: 'ben' });
    const [theirs] = (await inbox(ben)).body.items;
    expect((await call(world, ana, 'POST', '/api/v1/notifications/read', { ids: [theirs?.id] })).status).toBe(200);
    expect((await inbox(ben)).body.unread).toBe(1);
    expect((await inbox(ana)).body.items).toEqual([]);
  });
});
