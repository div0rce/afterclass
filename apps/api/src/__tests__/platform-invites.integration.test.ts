// Invitations: who gets credit for bringing a player in, when it counts, and that it counts once.
import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { character, type platform } from '@quad/core';
import { INVITES_PER_DAY } from '@quad/db';
import { CATALOG } from '../platform/catalog.js';
import { identityKey } from '../platform/invites.js';
import { GAME_HOST, TENANT_ID, call, makeWorld, outsider, place, platformRepo, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let canvasId: string;
let ana: Player;
let code: string;
let spot = 0;

const codeOf = async (p: Player): Promise<string> => (await prisma.user.findUniqueOrThrow({ where: { id: p.userId }, select: { referralCode: true } })).referralCode ?? '';

beforeEach(async () => {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld();
  ana = await signIn(world, 'ana');
  code = await codeOf(ana);
  spot = 0;
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

// `lifetime` and `season` list the statuses of a player's invites, sorted.
/** Tickets a player was paid for one kind of thing, read from the ledger itself. */
const paid = async (p: Player, kind: string): Promise<number> => (await prisma.ledgerEntry.aggregate({ where: { userId: p.userId, kind }, _sum: { delta: true } }))._sum.delta ?? 0;
const notes = (p: Player, type: string): Promise<number> => prisma.notification.count({ where: { userId: p.userId, type } });
const lifetime = async (p: Player): Promise<string[]> => (await prisma.platformReferral.findMany({ where: { referrerUserId: p.userId } })).map((r) => r.status).sort();
const season = async (p: Player, instanceId = canvasId): Promise<string[]> => (await prisma.gameReferral.findMany({ where: { referrerUserId: p.userId, instanceId } })).map((r) => r.status).sort();
/** A signed-in player opens an invite link: the web proxy sets the cookie and their next request carries it. */
const follow = (p: Player, ref: string) => call(world, p, 'GET', '/api/v1/account', undefined, { cookie: `${p.cookie}; ac_ref=${ref}` });
const invites = (p: Player | null, host?: string) => call<platform.InvitesResponse>(world, p, 'GET', '/api/v1/invites', undefined, host ? { host } : {});
/** One move in Quad, each on its own cell. */
const play = (p: Player): Promise<number> => place(world, p, spot % 20, Math.floor(spot++ / 20));
const item = (id: string, kind: string, price: number | null) => ({ id, kind, name: `Item ${id}`, rarity: 'rare', price, art: { type: 'frame', style: 'double', color: '#ffd635' } });

describe('a platform invite', () => {
  it('waits while the new account has not played, then counts once and pays both players', async () => {
    const ben = await signIn(world, 'ben', { ref: code });
    expect(ben.confirm.created).toBe(true);
    expect(await lifetime(ana)).toEqual(['pending']);
    expect(await paid(ana, 'referral.platform')).toBe(0);
    expect(await paid(ben, 'referral.welcome')).toBe(0);

    expect(await play(ben)).toBe(201);
    expect(await lifetime(ana)).toEqual(['qualified']);
    expect(await paid(ana, 'referral.platform')).toBe(200);
    expect(await paid(ana, 'referral.milestone')).toBe(100); // the first milestone is one friend
    expect(await paid(ben, 'referral.welcome')).toBe(100);
    expect(await notes(ana, 'invite.joined')).toBe(1);
    expect(await notes(ben, 'invite.welcome')).toBe(1);
    // The inviter's achievement unlocks with it, though it was the friend who played.
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId, achievementId: 'invite.one' } })).toBe(1);

    // More plays, and coming back through the link, change nothing.
    await play(ben);
    await play(ben);
    await signIn(world, 'ben', { email: ben.email, ref: code });
    await play(ben);
    expect(await lifetime(ana)).toEqual(['qualified']);
    expect(await paid(ana, 'referral.platform')).toBe(200);
    expect(await paid(ana, 'referral.milestone')).toBe(100);
    expect(await paid(ben, 'referral.welcome')).toBe(100);
    expect(await notes(ana, 'invite.joined')).toBe(1);
    expect(await notes(ben, 'invite.welcome')).toBe(1);
  });

  it('counts once when five first plays land together', async () => {
    const ben = await signIn(world, 'ben', { ref: `${code}.quad` });
    const statuses = await Promise.all([0, 1, 2, 3, 4].map(() => play(ben)));
    expect(statuses).toContain(201);
    expect(await lifetime(ana)).toEqual(['qualified']);
    expect(await season(ana)).toEqual(['qualified']);
    expect(await paid(ana, 'referral.platform')).toBe(200);
    expect(await paid(ana, 'referral.milestone')).toBe(100);
    expect(await paid(ben, 'referral.welcome')).toBe(100);
    expect(await notes(ana, 'invite.joined')).toBe(1);
    expect(await prisma.ledgerEntry.count({ where: { kind: { startsWith: 'referral' } } })).toBe(3);
  });

  it('is never earned from an account that already existed', async () => {
    const ben = await signIn(world, 'ben');
    await follow(ben, code);
    const again = await signIn(world, 'ben', { email: ben.email, ref: code });
    expect(again.confirm.created).toBe(false);
    await play(ben);
    expect(await lifetime(ana)).toEqual([]);
    expect(await paid(ana, 'referral.platform')).toBe(0);
    expect(await paid(ben, 'referral.welcome')).toBe(0);
  });

  it('is never earned from yourself, under any of your addresses', async () => {
    const zoe = await signIn(world, 'zoe', { email: 'zed42@rutgers.edu' });
    const mine = await codeOf(zoe);
    // Her own link, her other domain, and a +tag: all one person.
    await signIn(world, 'zoe', { email: zoe.email, ref: `${mine}.quad` });
    await follow(zoe, `${mine}.quad`);
    const other = await signIn(world, 'zoe2', { email: 'zed42@scarletmail.rutgers.edu', ref: `${mine}.quad` });
    const tagged = await signIn(world, 'zoe3', { email: 'zed42+quad@rutgers.edu', ref: mine });
    expect(other.confirm.created && tagged.confirm.created).toBe(true); // signing in is never refused
    for (const p of [zoe, other, tagged]) expect(await play(p)).toBe(201);
    expect(await lifetime(zoe)).toEqual([]);
    expect(await season(zoe)).toEqual([]);

    // A second address of someone already here counts for nobody else either.
    const copy = await signIn(world, 'zoe4', { email: 'zed42+again@scarletmail.rutgers.edu', ref: `${code}.quad` });
    await play(copy);
    expect(await lifetime(ana)).toEqual([]);
    expect(await season(ana)).toEqual([]);
    expect(await prisma.ledgerEntry.count({ where: { kind: { startsWith: 'referral' } } })).toBe(0);
  });

  it('ignores an unknown code and a code from another university, and signs the player in anyway', async () => {
    const stranger = await outsider('zed');
    await prisma.user.update({ where: { id: stranger }, data: { referralCode: 'FFFF000011', identityKey: 'other-university' } });
    const ben = await signIn(world, 'ben', { ref: 'FFFF000011.quad' });
    const cat = await signIn(world, 'cat', { ref: '0000000000' });
    const dan = await signIn(world, 'dan', { ref: 'not a code' });
    for (const p of [ben, cat, dan]) {
      expect(p.confirm.created).toBe(true);
      expect((await call(world, p, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true });
      expect(await play(p)).toBe(201);
    }
    await follow(ben, 'FFFF000011.quad');
    expect(await prisma.platformReferral.count()).toBe(0);
    expect(await prisma.gameReferral.count()).toBe(0);
  });

  it('keeps the one inviter an account was created with, whatever link is opened later', async () => {
    const cat = await signIn(world, 'cat');
    const hers = await codeOf(cat);
    const ben = await signIn(world, 'ben', { ref: code });
    await follow(ben, hers);
    await signIn(world, 'ben', { email: ben.email, ref: hers });
    await play(ben);
    expect(await lifetime(ana)).toEqual(['qualified']);
    expect(await lifetime(cat)).toEqual([]);
    expect(await paid(cat, 'referral.platform')).toBe(0);
  });

  it('pays each milestone once, at 1, 3 and 10 friends, with its item from the real catalog', async () => {
    await platformRepo.economy.syncCatalog(CATALOG);
    const owned = async (): Promise<string[]> => (await prisma.inventoryItem.findMany({ where: { userId: ana.userId }, orderBy: { itemId: 'asc' } })).map((i) => i.itemId);
    const bring = async (n: number): Promise<void> => {
      const friend = await signIn(world, `friend${n}`, { ref: code });
      expect(await play(friend)).toBe(201);
      await play(friend);
    };

    await bring(1);
    expect(await paid(ana, 'referral.milestone')).toBe(100);
    await bring(2);
    expect(await paid(ana, 'referral.milestone')).toBe(100);
    expect(await owned()).toEqual([]);
    await bring(3);
    expect(await paid(ana, 'referral.milestone')).toBe(400);
    expect(await owned()).toEqual(['frm_ringleader']);
    for (let n = 4; n <= 9; n++) await bring(n);
    expect(await paid(ana, 'referral.milestone')).toBe(400);
    await bring(10);
    expect(await paid(ana, 'referral.milestone')).toBe(1400);
    expect(await owned()).toEqual(['frm_ringleader', 'ttl_headliner']);
    await bring(11);

    expect(await paid(ana, 'referral.milestone')).toBe(1400);
    expect(await paid(ana, 'referral.platform')).toBe(11 * 200);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'referral.milestone' } })).toBe(3);
    expect(await notes(ana, 'invite.milestone')).toBe(3);
    expect(await owned()).toEqual(['frm_ringleader', 'ttl_headliner']);
    // Earned, through the same inventory the shop and the locker read.
    expect(await prisma.inventoryItem.findMany({ where: { userId: ana.userId }, orderBy: { itemId: 'asc' }, select: { source: true, refId: true, item: { select: { name: true, price: true } } } })).toEqual([
      { source: 'reward', refId: 'referral:milestone:3', item: { name: 'Ringleader', price: null } },
      { source: 'reward', refId: 'referral:milestone:10', item: { name: 'Headliner', price: null } },
    ]);
    const locker = await call<platform.LockerResponse>(world, ana, 'GET', '/api/v1/locker');
    expect(locker.body.items.frame.map((i) => [i.id, i.source])).toEqual([['frm_ringleader', 'reward']]);
    // Every ticket is a ledger entry: the wallet is exactly their sum.
    const sum = (await prisma.ledgerEntry.aggregate({ where: { userId: ana.userId }, _sum: { delta: true } }))._sum.delta;
    expect((await call<platform.WalletResponse>(world, ana, 'GET', '/api/v1/wallet')).body.balance).toBe(sum);
    const history = await call<platform.WalletHistoryResponse>(world, ana, 'GET', '/api/v1/wallet/history?limit=50');
    expect(history.body.data.every((line) => line.memo)).toBe(true); // each line says what it was
  });

  it('pays a milestone whose item is not in the catalog yet, and hands the item over once it is', async () => {
    const friends: Player[] = [];
    for (let n = 1; n <= 4; n++) friends.push(await signIn(world, `friend${n}`, { ref: code }));
    for (const friend of friends.slice(0, 3)) await play(friend);
    expect(await paid(ana, 'referral.milestone')).toBe(400);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId } })).toBe(0);

    await platformRepo.economy.syncCatalog([item('frm_ringleader', 'frame', null)]);
    await play(friends[3] as Player);
    expect(await paid(ana, 'referral.milestone')).toBe(400);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'frm_ringleader' } })).toBe(1);
  });

  it('earns a suspended inviter nothing, then or later, while the new player keeps their welcome', async () => {
    const ben = await signIn(world, 'ben', { ref: `${code}.quad` });
    await prisma.membership.updateMany({ where: { tenantId: TENANT_ID, userId: ana.userId }, data: { status: 'suspended' } });
    await play(ben);
    await prisma.membership.updateMany({ where: { tenantId: TENANT_ID, userId: ana.userId }, data: { status: 'active' } });
    await play(ben);
    expect(await lifetime(ana)).toEqual(['void']);
    expect(await season(ana)).toEqual(['void']);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await notes(ana, 'invite.joined')).toBe(0);
    expect(await paid(ben, 'referral.welcome')).toBe(100);
  });

  it('lets one link start only so many invites in a day', async () => {
    for (let n = 1; n <= INVITES_PER_DAY; n++) await signIn(world, `friend${n}`, { ref: code });
    const over = await signIn(world, 'over', { ref: code });
    expect(over.confirm.created).toBe(true); // the sign-in itself is never refused
    expect(await play(over)).toBe(201);
    expect(await lifetime(ana)).toHaveLength(INVITES_PER_DAY);
    expect(await paid(ana, 'referral.platform')).toBe(0);

    world.clock.now += 24 * 60 * 60 * 1000 + 1000;
    await signIn(world, 'tomorrow', { ref: code });
    expect(await lifetime(ana)).toHaveLength(INVITES_PER_DAY + 1);
  });
});

describe('a game invite', () => {
  it('counts a player of long standing on their first play after following the link', async () => {
    const ben = await signIn(world, 'ben');
    const followed = await follow(ben, `${code}.quad`);
    // The cookie is spent on the request that presented it.
    expect(followed.setCookie.some((c) => /^ac_ref=;/.test(c) && /Domain=afterclass\.localhost/i.test(c))).toBe(true);
    expect(await season(ana)).toEqual(['pending']);

    expect(await play(ben)).toBe(201);
    expect(await season(ana)).toEqual(['qualified']);
    // An account that already existed is a game invite only.
    expect(await lifetime(ana)).toEqual([]);
    expect(await paid(ana, 'referral.platform')).toBe(0);
  });

  it('is on record before the move when the link is followed on the way to a first move', async () => {
    const ben = await signIn(world, 'ben');
    const moved = await call(world, ben, 'POST', '/api/v1/canvas/current/pixels', { at: { x: 5, y: 5 }, color: 2 }, {
      host: GAME_HOST, 'idempotency-key': 'first-move', cookie: `${ben.cookie}; ac_ref=${code}.quad`,
    });
    expect(moved.status).toBe(201);
    expect(await season(ana)).toEqual(['qualified']);
  });

  it('never counts a player who already played this season, even with a forged claim', async () => {
    const ben = await signIn(world, 'ben');
    await play(ben);
    await follow(ben, `${code}.quad`);
    await signIn(world, 'ben', { email: ben.email, ref: `${code}.quad` });
    await play(ben);
    expect(await season(ana)).toEqual([]);

    // Suppose a claim got written after the play anyway: the first play predates it, so it is void.
    world.clock.now += 60_000;
    await prisma.gameReferral.create({ data: { gameId: 'quad', instanceId: canvasId, referrerUserId: ana.userId, referredUserId: ben.userId, createdAt: new Date(world.clock.now) } });
    await play(ben);
    await play(ben);
    expect(await season(ana)).toEqual(['void']);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId } })).toBe(0);
  });

  it('gives a player one inviter per season: the first link they followed', async () => {
    const cat = await signIn(world, 'cat');
    const ben = await signIn(world, 'ben');
    await follow(ben, `${code}.quad`);
    await follow(ben, `${await codeOf(cat)}.quad`);
    await play(ben);
    expect(await season(ana)).toEqual(['qualified']);
    expect(await season(cat)).toEqual([]);
  });

  it('pays the tickets and records the reward exactly once, on the third friend', async () => {
    const rewards = () => prisma.gameBuff.findMany({ where: { userId: ana.userId }, select: { gameId: true, instanceId: true, kind: true, value: true } });
    const friends: Player[] = [];
    for (const name of ['ben', 'cat', 'dan', 'eve']) friends.push(await signIn(world, name));
    const [ben, cat, dan, eve] = friends as [Player, Player, Player, Player];
    for (const friend of friends) await follow(friend, `${code}.quad`);

    await play(ben);
    await play(cat);
    expect(await paid(ana, 'referral.game')).toBe(0);
    expect(await rewards()).toEqual([]);

    // The third arrives five times at once, and follows the link again for good measure.
    await Promise.all([0, 1, 2, 3, 4].map(() => play(dan)));
    await follow(dan, `${code}.quad`);
    await play(dan);
    expect(await season(ana)).toEqual(['pending', 'qualified', 'qualified', 'qualified']);
    expect(await paid(ana, 'referral.game')).toBe(150);
    expect(await rewards()).toEqual([{ gameId: 'quad', instanceId: canvasId, kind: 'rally', value: 1 }]);
    expect(await notes(ana, 'invite.goal')).toBe(1);
    // The third player brought in unlocks the achievement for it, once.
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId, achievementId: 'invite.game' } })).toBe(1);

    await play(eve);
    await play(ben);
    expect(await season(ana)).toEqual(['qualified', 'qualified', 'qualified', 'qualified']);
    expect(await paid(ana, 'referral.game')).toBe(150);
    expect(await rewards()).toHaveLength(1);
    expect(await notes(ana, 'invite.goal')).toBe(1);
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId, achievementId: 'invite.game' } })).toBe(1);
    // Players who already had accounts never touch the lifetime track.
    expect(await lifetime(ana)).toEqual([]);
  });

  it('counts a new account that arrives on a game link for both kinds', async () => {
    const ben = await signIn(world, 'ben', { ref: `${code}.quad` });
    expect(await lifetime(ana)).toEqual(['pending']);
    expect(await season(ana)).toEqual(['pending']);
    await play(ben);
    expect(await lifetime(ana)).toEqual(['qualified']);
    expect(await season(ana)).toEqual(['qualified']);
    expect(await paid(ana, 'referral.platform')).toBe(200);
    expect(await paid(ben, 'referral.welcome')).toBe(100);
  });

  it('starts over on a new canvas while the lifetime numbers stay', async () => {
    const ben = await signIn(world, 'ben', { ref: `${code}.quad` });
    const cat = await signIn(world, 'cat');
    const dan = await signIn(world, 'dan');
    for (const friend of [cat, dan]) await follow(friend, `${code}.quad`);
    for (const friend of [ben, cat, dan]) await play(friend);
    expect((await invites(ana)).body).toMatchObject({ lifetime: { qualified: 1, waiting: 0 }, game: { have: 3, goal: 3, unlocked: true, open: true } });

    await prisma.canvas.update({ where: { id: canvasId }, data: { status: 'archived' } });
    expect((await invites(ana)).body.game).toMatchObject({ have: 0, unlocked: false, open: false });
    // Between seasons a game link has nothing to count toward.
    await follow(cat, `${code}.quad`);
    expect(await prisma.gameReferral.count({ where: { referredUserId: cat.userId } })).toBe(1);

    const next = await prisma.canvas.create({ data: { tenantId: TENANT_ID, termLabel: 'S27', status: 'active', width: 20, height: 20 } });
    expect((await invites(ana)).body).toMatchObject({ lifetime: { qualified: 1 }, game: { have: 0, unlocked: false, open: true } });

    // Last season's friend counts again this season; the lifetime track does not move.
    await follow(ben, `${code}.quad`);
    await play(ben);
    expect(await season(ana, next.id)).toEqual(['qualified']);
    expect((await invites(ana)).body).toMatchObject({ lifetime: { qualified: 1 }, game: { have: 1, unlocked: false } });
    expect(await paid(ana, 'referral.game')).toBe(150);
    expect(await paid(ana, 'referral.platform')).toBe(200);
  });
});

describe('GET /api/v1/invites', () => {
  it('reports what the records say, on links built from the platform host, with no email anywhere', async () => {
    await platformRepo.economy.syncCatalog([item('frm_ringleader', 'frame', null)]);
    const ben = await signIn(world, 'ben', { ref: `${code}.quad` });
    const cat = await signIn(world, 'cat', { ref: code });
    const dan = await signIn(world, 'dan');
    await follow(dan, `${code}.quad`);
    await play(ben);

    const seen = await invites(ana, `${GAME_HOST}:3152`);
    expect(seen.status).toBe(200);
    expect(seen.body.links).toEqual({ platform: `http://afterclass.localhost:3152/r/${code}`, game: `http://afterclass.localhost:3152/r/${code}/quad` });
    expect(seen.body.lifetime).toEqual({ qualified: 1, waiting: 1, perFriend: 200, welcome: 100 });
    expect(seen.body.milestones.map((m) => [m.count, m.tickets, m.reached])).toEqual([[1, 100, true], [3, 300, false], [10, 1000, false], [25, 2500, false]]);
    expect(seen.body.milestones[1]?.item).toMatchObject({ id: 'frm_ringleader', kind: 'frame' });
    expect(seen.body.milestones[2]?.item).toBeUndefined(); // not in the catalog: tickets only
    expect(seen.body.game).toEqual({ gameId: 'quad', name: 'QUAD', open: true, have: 1, waiting: 1, goal: 3, unlocked: false, reward: { tickets: 150, label: 'Rally' } });
    const friends = Object.fromEntries(seen.body.friends.map((f) => [f.card.handle, f]));
    expect(Object.keys(friends).sort()).toEqual(['ben', 'cat', 'dan']);
    expect(friends['ben']).toMatchObject({ lifetime: 'played', season: 'played' });
    expect(friends['cat']).toEqual({ card: { handle: 'cat', look: character.starter(cat.userId) }, since: new Date(world.clock.now).toISOString().slice(0, 10), lifetime: 'waiting' });
    expect(friends['dan']).toMatchObject({ season: 'waiting' });
    expect(friends['dan']?.lifetime).toBeUndefined();
    for (const secret of ['@', 'rutgers.edu', 'email', 'identity', 'phone', ben.email, cat.email, ben.userId]) expect(seen.raw).not.toContain(secret);

    // The same links whichever host asked; a production-style host is https with no port.
    expect((await invites(ana)).body.links.platform).toBe(`http://afterclass.localhost/r/${code}`);

    // A block takes the player off the list; the numbers still count them.
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/cat')).status).toBe(200);
    const after = await invites(ana);
    expect(after.body.friends.map((f) => f.card.handle).sort()).toEqual(['ben', 'dan']);
    expect(after.body.lifetime.waiting).toBe(1);

    expect((await invites(null)).status).toBe(401);
    expect((await invites(cat)).body).toMatchObject({ lifetime: { qualified: 0, waiting: 0 }, friends: [] });
  });
});

describe('the identity key', () => {
  it('is stored at sign-in and never leaves the database', async () => {
    const row = await prisma.user.findUniqueOrThrow({ where: { id: ana.userId }, select: { identityKey: true } });
    expect(row.identityKey).toBe(identityKey(TENANT_ID, ana.email));
    for (const path of ['/api/v1/account', '/api/v1/invites', '/api/v1/players/ana']) {
      expect((await call(world, ana, 'GET', path)).raw).not.toContain(row.identityKey);
    }
  });

  it('is computed the same way by the migration that backfills existing accounts', async () => {
    const emails = ['m1@rutgers.edu', 'm1+tag@scarletmail.rutgers.edu', 'someone.else@rutgers.edu'];
    for (const [i, email] of emails.entries()) {
      const user = await prisma.user.create({ data: { email, status: 'active', publicHandle: `old${i}`, handleKey: `old${i}` } });
      await prisma.membership.create({ data: { tenantId: TENANT_ID, userId: user.id, role: 'participant', status: 'active' } });
    }
    const sql = readFileSync(new URL('../../../../packages/db/prisma/migrations/20261208090000_invites/migration.sql', import.meta.url), 'utf8');
    await prisma.$executeRawUnsafe(sql.slice(sql.indexOf('UPDATE "User"')));
    const rows = await prisma.user.findMany({ where: { email: { in: emails } }, select: { email: true, identityKey: true } });
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.identityKey, row.email).toBe(identityKey(TENANT_ID, row.email));
    expect(new Set(rows.map((r) => r.identityKey)).size).toBe(2);
  });
});
