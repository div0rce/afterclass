// Achievements, triggered the way players trigger them: by placing pixels, making friends and
// joining guilds through the real API. What is unlocked is read from the database first, so a test
// proves the trigger did it and not the achievements page.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform as contracts } from '@quad/core';
import { TENANT_ID, befriend, call, give, makeWorld, place, platformRepo, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const DAY = 24 * 60 * 60 * 1000;

let world: World;
let canvasId: string;
let ana: Player;
let ben: Player;

async function start(): Promise<void> {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  // Long sessions: some tests move the clock forward by days.
  world = await makeWorld({ sessionTtlSeconds: 90 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

/** What the database says a player holds. */
const held = async (p: Player): Promise<string[]> => [...(await platformRepo.progress.unlocked(p.userId)).keys()].sort();
const page = async (p: Player) => (await call<contracts.AchievementsResponse>(world, p, 'GET', '/api/v1/achievements')).body;
const entry = (body: contracts.AchievementsResponse, id: string) => body.achievements.find((a) => a.id === id);
/** What achievements have paid a player. Playing pays too, so the balance alone would not say. */
const tickets = async (p: Player) =>
  (await prisma.ledgerEntry.aggregate({ where: { userId: p.userId, kind: 'achievement' }, _sum: { delta: true } }))._sum.delta ?? 0;

/** Place `n` pixels on cells nobody has used yet in this test. */
let cell = 0;
async function placeMany(p: Player, n: number): Promise<void> {
  for (let i = 0; i < n; i++, cell++) expect(await place(world, p, cell % 20, Math.floor(cell / 20) % 20)).toBe(201);
}
beforeEach(() => {
  cell = 0;
});

const collectible = (id: string, name: string) =>
  prisma.item.create({ data: { id, kind: 'collectible', name, art: { type: 'pixels', palette: ['#ffffff'], rows: ['0'] } } });

describe('unlocking', () => {
  it('unlocks when the number is reached and not before', async () => {
    await placeMany(ana, 9);
    expect(await held(ana)).toContain('quad.first-pixel');
    expect(await held(ana)).not.toContain('quad.ten');
    await placeMany(ana, 1);
    expect(await held(ana)).toContain('quad.ten');
    expect(await held(ben)).toEqual([]);
  });

  it('pays the reward tickets once and tells the player', async () => {
    await placeMany(ana, 1);
    // First pixel (25) and the original-canvas record (100): both earned by that one placement.
    expect(await held(ana)).toEqual(['quad.first-pixel', 'quad.pioneer']);
    expect(await tickets(ana)).toBe(125);
    await placeMany(ana, 3);
    expect(await tickets(ana)).toBe(125);
    const inbox = await call<contracts.NotificationsResponse>(world, ana, 'GET', '/api/v1/notifications');
    expect(inbox.body.items.filter((n) => n.type === 'achievement').map((n) => n.data['name']).sort()).toEqual(['First pixel', 'Original Quad']);
  });

  it('pays a first purchase through the same ledger as the purchase, and a repeat of it nothing', async () => {
    await platformRepo.economy.syncCatalog([{ id: 'hat', kind: 'banner', name: 'Hat', rarity: 'common', price: 100, art: { type: 'pixels', palette: ['#ffd635'], rows: ['0'] } }]);
    await give(ana, 100);
    const buy = () => call<contracts.BuyItemResponse>(world, ana, 'POST', '/api/v1/shop/hat/buy', undefined, { 'idempotency-key': 'one-hat' });
    expect((await buy()).body).toEqual({ itemId: 'hat', price: 100, balance: 0 });
    expect(await held(ana)).toEqual(['shop.first-buy']);
    expect((await buy()).status).toBe(201);
    const lines = await prisma.ledgerEntry.findMany({ where: { userId: ana.userId }, orderBy: { balanceAfter: 'desc' }, select: { kind: true, delta: true, balanceAfter: true, memo: true } });
    expect(lines).toEqual([
      { kind: 'test.grant', delta: 100, balanceAfter: 100, memo: null },
      { kind: 'achievement', delta: 25, balanceAfter: 25, memo: 'Treat yourself' },
      { kind: 'shop.purchase', delta: -100, balanceAfter: 0, memo: 'Hat' },
    ]);
    expect((await platformRepo.economy.wallet(ana.userId)).balance).toBe(25);
  });

  it('counts every ticket earned toward the lifetime ones, on the next play', async () => {
    await give(ana, 1000);
    await placeMany(ana, 1);
    expect(await held(ana)).toContain('platform.tickets-1k');
    expect(await held(ana)).not.toContain('platform.tickets-10k');
  });

  it('unlocks exactly once when ten checks race: one ledger entry, one notification', async () => {
    // Earned but not yet given: a friendship written straight to the database, with no trigger.
    await prisma.friendship.create({ data: { tenantId: TENANT_ID, requesterUserId: ana.userId, addresseeUserId: ben.userId, status: 'accepted' } });
    expect(await held(ana)).toEqual([]);
    const answers = await Promise.all(Array.from({ length: 10 }, () => call(world, ana, 'GET', '/api/v1/achievements')));
    expect(answers.every((a) => a.status === 200)).toBe(true);
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId, achievementId: 'social.first-friend' } })).toBe(1);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'achievement' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: ana.userId, type: 'achievement' } })).toBe(1);
    expect(await tickets(ana)).toBe(25);
  });

  it('grants the reward item with the tickets', async () => {
    await collectible('col_first_pixel', 'First pixel');
    await placeMany(ana, 1);
    const owned = await prisma.inventoryItem.findMany({ where: { userId: ana.userId }, select: { itemId: true, source: true, refId: true } });
    expect(owned).toEqual([{ itemId: 'col_first_pixel', source: 'reward', refId: 'quad.first-pixel' }]);
    expect(entry(await page(ana), 'quad.first-pixel')?.item).toMatchObject({ id: 'col_first_pixel', name: 'First pixel' });
  });

  it('still unlocks and pays when the reward item is not in the catalog, and hands it over once it is', async () => {
    await placeMany(ana, 1);
    expect(await held(ana)).toContain('quad.first-pixel');
    expect(await tickets(ana)).toBe(125);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId } })).toBe(0);
    expect(entry(await page(ana), 'quad.first-pixel')?.item).toEqual({ id: 'col_first_pixel' });

    await collectible('col_first_pixel', 'First pixel');
    await page(ana);
    await page(ana);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'col_first_pixel' } })).toBe(1);
    // The item arrives; nothing is paid twice.
    expect(await tickets(ana)).toBe(125);
    expect(await prisma.inventoryItem.count({ where: { userId: ben.userId } })).toBe(0);
  });

  it('gives the original-canvas record to players who placed on the first canvas and to nobody else', async () => {
    await placeMany(ana, 1);
    await prisma.canvas.update({ where: { id: canvasId }, data: { status: 'archived' } });
    await prisma.canvas.create({ data: { tenantId: TENANT_ID, termLabel: 'S27', status: 'active', width: 20, height: 20 } });
    await placeMany(ben, 1);
    await placeMany(ana, 1);
    expect(await held(ana)).toContain('quad.pioneer');
    expect(await held(ben)).toEqual(['quad.first-pixel']);
    expect(entry(await page(ben), 'quad.pioneer')).toMatchObject({ progress: { have: 0, need: 1 } });
    expect(entry(await page(ana), 'quad.pioneer')?.unlockedAt).toBeTruthy();
  });

  it('counts a streak in days in a row, across the clock', async () => {
    await placeMany(ana, 1);
    world.clock.now += DAY;
    await placeMany(ana, 1);
    expect(await held(ana)).not.toContain('quad.streak3');
    // A day off breaks the run: two more days in a row are still only two.
    world.clock.now += 2 * DAY;
    await placeMany(ana, 1);
    world.clock.now += DAY;
    await placeMany(ana, 1);
    expect(await held(ana)).not.toContain('quad.streak3');
    world.clock.now += DAY;
    await placeMany(ana, 1);
    expect(await held(ana)).toContain('quad.streak3');
    expect(entry(await page(ana), 'quad.streak7')?.progress).toEqual({ have: 3, need: 7 });
    expect(entry(await page(ana), 'quad.days10')?.progress).toEqual({ have: 5, need: 10 });
  });

  it('checks both players when a friend request is accepted, either way it happens', async () => {
    await befriend(world, ana, ben);
    expect(await held(ana)).toEqual(['social.first-friend']);
    expect(await held(ben)).toEqual(['social.first-friend']);

    // Two requests that cross: the second one is the yes.
    const cat = await signIn(world, 'cat');
    const dan = await signIn(world, 'dan');
    await call(world, cat, 'POST', '/api/v1/friends/requests', { handle: 'dan' });
    expect((await call(world, dan, 'POST', '/api/v1/friends/requests', { handle: 'cat' })).body).toEqual({ status: 'friends' });
    expect(await held(cat)).toEqual(['social.first-friend']);
    expect(await held(dan)).toEqual(['social.first-friend']);
  });

  it('checks the founder when a guild is created and the newcomer when one is joined', async () => {
    await give(ana, 100);
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' })).status).toBe(201);
    expect(await held(ana)).toEqual(['guild.join', 'guild.own']);
    expect((await call(world, ben, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    expect(await held(ben)).toEqual(['guild.join']);
    // Handing the guild over makes ben its owner.
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/transfer', { handle: 'ben' })).status).toBe(200);
    expect(await held(ben)).toEqual(['guild.join', 'guild.own']);
  });
});

describe('GET /api/v1/achievements', () => {
  it('needs an account', async () => {
    expect((await call(world, null, 'GET', '/api/v1/achievements')).status).toBe(401);
  });

  it('lists every achievement with real progress, rewards and totals', async () => {
    await placeMany(ana, 3);
    const body = await page(ana);
    expect(body.total).toBe(body.achievements.length);
    expect(body.groups.map((g) => g.id)).toEqual(['quad', 'social', 'invites', 'shop', 'events', 'squirrels', 'platform']);
    expect(entry(body, 'quad.ten')).toMatchObject({ name: 'Getting the hang of it', tickets: 25, points: 5, progress: { have: 3, need: 10 } });
    expect(entry(body, 'quad.hundred')?.progress).toEqual({ have: 3, need: 100 });
    expect(entry(body, 'quad.standing25')?.progress).toEqual({ have: 3, need: 25 });
    expect(entry(body, 'social.first-friend')?.progress).toEqual({ have: 0, need: 1 });
    expect(entry(body, 'quad.first-pixel')?.progress).toBeUndefined();
    expect(Date.parse(entry(body, 'quad.first-pixel')?.unlockedAt ?? '')).not.toBeNaN();
    // First pixel (5) and the original canvas (25).
    expect(body).toMatchObject({ unlocked: 2, points: 30 });
    expect(body.achievements.filter((a) => a.unlockedAt).length).toBe(2);
  });

  it('unlocks what was earned without a trigger, so a full bar is never still locked', async () => {
    await prisma.friendship.create({ data: { tenantId: TENANT_ID, requesterUserId: ana.userId, addresseeUserId: ben.userId, status: 'accepted' } });
    expect(entry(await page(ana), 'social.first-friend')?.unlockedAt).toBeTruthy();
  });

  it('shows a secret achievement only as "Secret" until it is unlocked', async () => {
    await placeMany(ana, 99);
    const before = await call<contracts.AchievementsResponse>(world, ana, 'GET', '/api/v1/achievements');
    const secrets = before.body.achievements.filter((a) => a.secret);
    expect(secrets).toEqual([{ id: 'secret-1', group: 'quad', name: 'Secret', secret: true }]);
    expect(before.raw).not.toContain('Landlord');
    expect(before.raw).not.toContain('landlord');
    expect(before.raw).not.toContain('100 of your pixels');

    await placeMany(ana, 1);
    const after = await page(ana);
    expect(entry(after, 'quad.landlord')).toMatchObject({ name: 'Landlord', secret: true, description: 'Have 100 of your pixels standing at once.', tickets: 250, points: 50 });
    expect(entry(after, 'quad.landlord')?.unlockedAt).toBeTruthy();
    // Ben has not earned it: still hidden from him.
    expect((await page(ben)).achievements.some((a) => a.name === 'Landlord')).toBe(false);
  });

  it('counts rarity against the real number of active players', async () => {
    const cat = await signIn(world, 'cat');
    const dan = await signIn(world, 'dan');
    await placeMany(ana, 1);
    await placeMany(cat, 1);
    let body = await page(ben);
    expect(body.players).toBe(4);
    expect(entry(body, 'quad.first-pixel')?.holders).toBe(2);
    expect(entry(body, 'quad.ten')?.holders).toBe(0);

    // A suspended member is not an active player: out of both numbers.
    await prisma.membership.updateMany({ where: { userId: { in: [cat.userId, dan.userId] } }, data: { status: 'suspended' } });
    body = await page(ben);
    expect(body.players).toBe(2);
    expect(entry(body, 'quad.first-pixel')?.holders).toBe(1);
  });

  it('never carries an email address', async () => {
    await placeMany(ana, 1);
    const res = await call(world, ana, 'GET', '/api/v1/achievements');
    expect(res.raw).not.toContain('@');
  });
});

describe('achievements on a profile', () => {
  it('shows them when the profile is open and not when it is limited', async () => {
    await placeMany(ana, 1);
    const open = await call<contracts.PlayerProfile>(world, ben, 'GET', '/api/v1/players/ana');
    expect(open.body.limited).toBe(false);
    expect(open.body.achievements).toMatchObject({ unlocked: 2, points: 30 });
    expect(open.body.achievements?.total).toBeGreaterThan(20);
    expect(open.body.achievements?.recent.map((r) => r.name).sort()).toEqual(['First pixel', 'Original Quad']);
    expect(open.raw).not.toContain('@');

    expect((await call(world, ana, 'PATCH', '/api/v1/account', { privacy: { profileVisibility: 'private' } })).status).toBe(200);
    const limited = await call<contracts.PlayerProfile>(world, ben, 'GET', '/api/v1/players/ana');
    expect(limited.body.limited).toBe(true);
    expect(limited.body.achievements).toBeUndefined();
    expect(limited.raw).not.toContain('First pixel');
    // The owner still sees their own.
    expect((await call<contracts.PlayerProfile>(world, ana, 'GET', '/api/v1/players/ana')).body.achievements?.unlocked).toBe(2);
  });

  it('shows them to friends only when the profile is for friends', async () => {
    const cat = await signIn(world, 'cat');
    await placeMany(ana, 1);
    await befriend(world, ana, ben);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { privacy: { profileVisibility: 'friends' } })).status).toBe(200);
    const friend = await call<contracts.PlayerProfile>(world, ben, 'GET', '/api/v1/players/ana');
    expect(friend.body.limited).toBe(false);
    expect(friend.body.achievements?.recent.map((r) => r.name)).toContain('First pixel');
    const stranger = await call<contracts.PlayerProfile>(world, cat, 'GET', '/api/v1/players/ana');
    expect(stranger.body.limited).toBe(true);
    expect(stranger.body.achievements).toBeUndefined();
    expect(stranger.raw).not.toContain('First pixel');
  });
});
