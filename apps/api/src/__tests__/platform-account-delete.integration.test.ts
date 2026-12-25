// Deleting an account from inside the product (docs/PRIVACY.md §6): what goes, what stays, who is told.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { character } from '@quad/core';
import { ROOM_CATALOG } from '../platform/catalog-room.js';
import { GAME_HOST, befriend, call, give, makeWorld, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type World } from './harness.js';

useGameHost();

let world: World;
beforeEach(async () => {
  await reset();
  await seedWorld();
  await platformRepo.economy.syncCatalog(ROOM_CATALOG); // picking a hall sets out a room
  world = await makeWorld();
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('starting over', () => {
  it('is offered on a private test site only, and the same address comes back as a new account', async () => {
    const live = await signIn(world, 'liv');
    expect((await call(world, live, 'GET', '/api/v1/account')).body).not.toHaveProperty('canStartOver');

    const testSite = await makeWorld({ testSite: true });
    try {
      const ana = await signIn(testSite, 'ana');
      expect((await call(testSite, ana, 'GET', '/api/v1/account')).body).toMatchObject({ canStartOver: true });
      expect((await call(testSite, ana, 'DELETE', '/api/v1/account', { confirm: ana.handle })).status).toBe(204);
      const again = await signIn(testSite, 'ana', { email: ana.email, unnamed: true });
      expect(again.confirm).toMatchObject({ created: true, onboarded: false });
      expect(again.userId).not.toBe(ana.userId);
    } finally {
      await testSite.app.close();
    }
  });
});

describe('DELETE /api/v1/account', () => {
  it('needs a signed-in player and their username typed out', async () => {
    expect((await call(world, null, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(401);
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'DELETE', '/api/v1/account', {})).status).toBe(422);
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ben' })).status).toBe(422);
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true });
  });

  it('empties the account, ends every session and keeps the shared records with no name', async () => {
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const second = await signIn(world, 'ana', { email: ana.email });
    await befriend(world, ana, ben);
    await give(ana, 50);
    await place(world, ana, 2, 2);
    expect((await call(world, ana, 'PUT', '/api/v1/account/character', { look: character.STARTERS[4] })).status).toBe(200);
    expect((await call(world, ana, 'PUT', '/api/v1/room/hall', { hall: 'tinsley' })).status).toBe(200);
    await prisma.notification.create({ data: { userId: ana.userId, type: 'test', data: {} } });
    await prisma.block.create({ data: { blockerUserId: ben.userId, blockedUserId: ana.userId } });

    // Ben's inbox names Ana (the friend request she sent). She has renamed herself since.
    const named = { userId: ben.userId, data: { path: ['handle'], equals: 'ana' } };
    expect(await prisma.notification.count({ where: named })).toBeGreaterThan(0);
    // The inbox a browser gets never carries who a notice is from by account id.
    const inbox = await call(world, ben, 'GET', '/api/v1/notifications');
    expect(JSON.stringify(inbox.body)).toContain('"handle":"ana"');
    expect(JSON.stringify(inbox.body)).not.toContain(ana.userId);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'anabel' })).status).toBe(200);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'ana' })).status).toBe(200);
    await prisma.user.update({ where: { id: ana.userId }, data: { publicHandle: 'bea', handleKey: 'bea', profileColor: 'grape', profileCard: 'photo' } });

    // Two texts are waiting for Ben: one about Ana alone, one about her and Cy, both under her first username.
    const text = { userId: ben.userId, category: 'social', kind: 'friend_request', status: 'queued', body: 'wants to be friends' };
    await prisma.textMessage.create({ data: { ...text, id: 'about-her', names: ['ana'], about: [ana.userId] } });
    await prisma.textMessage.create({ data: { ...text, id: 'about-both', names: ['ana', 'cy'], about: [ana.userId, 'cy-id'] } });

    // Another player's notice that names its sender is not taken by a shared name; an old one with no sender is.
    await prisma.notification.create({ data: { userId: ben.userId, type: 'friend.request', data: { from: 'someone-else', handle: 'bea' } } });
    await prisma.notification.create({ data: { userId: ben.userId, type: 'friend.request', data: { handle: 'bea' } } });
    const gone = await call(world, ana, 'DELETE', '/api/v1/account', { confirm: '@Bea' });
    expect(gone.status, gone.raw).toBe(204);
    expect(await prisma.notification.count({ where: named })).toBe(0);
    expect(await prisma.notification.findMany({ where: { userId: ben.userId, data: { path: ['handle'], equals: 'bea' } }, select: { data: true } })).toEqual([{ data: { from: 'someone-else', handle: 'bea' } }]);
    expect(await prisma.textMessage.findUniqueOrThrow({ where: { id: 'about-her' } })).toMatchObject({ status: 'expired', names: [] });
    expect(await prisma.textMessage.findUniqueOrThrow({ where: { id: 'about-both' } })).toMatchObject({ status: 'queued', names: ['cy'] });
    expect(gone.setCookie.some((c) => c.startsWith('ac_session=;'))).toBe(true);

    // Every session of theirs is over, on both hosts.
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
    expect((await call(world, second, 'GET', '/api/v1/account')).body).toEqual({ authenticated: false });
    expect((await call(world, ana, 'GET', '/api/v1/session', undefined, { host: GAME_HOST })).body).toMatchObject({ authenticated: false });

    const row = await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } });
    expect(row).toMatchObject({
      email: `deleted-${ana.userId}@deleted.invalid`, status: 'deleted', publicHandle: null, handleKey: null, displayName: null, bio: null,
      referralCode: null, phoneE164: null, instagramHandle: null, graduationYear: null, signupSource: null, profileColor: null, profileCard: null, look: null, hall: null,
    });
    expect(row.deletedAt).not.toBeNull();
    // A write that was already under way when the account went cannot name it again.
    await platformRepo.accounts.update(ana.userId, { handle: 'ana', displayName: 'Ana', bio: 'back' }, new Date());
    await platformRepo.accounts.saveLook(ana.userId, character.STARTERS[4]!);
    await platformRepo.accounts.ensureDefaults(ana.userId);
    // Nor can one leave a row behind for good: what is only theirs is deleted again on the timed pass.
    expect(await platformRepo.push.subscribe({ userId: ana.userId, endpoint: 'https://push.example/late', p256dh: 'k', auth: 'a', max: 5, now: new Date() })).toBe(false);
    await prisma.pushSubscription.create({ data: { userId: ana.userId, endpoint: 'https://push.example/later', p256dh: 'k', auth: 'a', createdAt: new Date() } });
    expect(await platformRepo.erasure.rescrub(new Date(row.deletedAt!.getTime() - 1000))).toBe(1);
    expect(await prisma.pushSubscription.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await platformRepo.erasure.rescrub(new Date(row.deletedAt!.getTime() + 1000))).toBe(0);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).toMatchObject({ publicHandle: null, handleKey: null, displayName: null, bio: null, look: null });
    expect(JSON.stringify(row)).not.toContain(ana.email);
    expect(await prisma.membership.findMany({ where: { userId: ana.userId }, select: { status: true } })).toEqual([{ status: 'deleted' }]);

    // Gone: friendships, blocks and the inbox. Kept: the pixel and the ticket history.
    expect(await prisma.friendship.count({ where: { OR: [{ requesterUserId: ana.userId }, { addresseeUserId: ana.userId }] } })).toBe(0);
    expect(await prisma.block.count({ where: { OR: [{ blockerUserId: ana.userId }, { blockedUserId: ana.userId }] } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await prisma.pixelEvent.count({ where: { actorUserId: ana.userId } })).toBeGreaterThan(0);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId } })).toBeGreaterThan(0);

    // Nobody finds them, and the old username is free.
    expect((await call(world, ben, 'GET', '/api/v1/players/ana')).status).toBe(404);
    expect(await platformRepo.accounts.findByHandle('ten_rutgers', 'ana')).toBeNull();
    const friends = await call(world, ben, 'GET', '/api/v1/friends');
    expect(JSON.stringify(friends.body)).not.toContain('ana');
  });

  it('the same address can start again as a new account, with nothing carried over', async () => {
    const ana = await signIn(world, 'ana');
    await give(ana, 50);
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    const again = await signIn(world, 'ana', { email: ana.email });
    expect(again.userId).not.toBe(ana.userId);
    expect(again.confirm.created).toBe(true);
    expect((await call(world, again, 'GET', '/api/v1/account')).body).toMatchObject({ authenticated: true, tickets: 0, card: { handle: 'ana' } });
  });

  it('an owner who leaves hands the crew to the earliest officer, and a crew of one closes', async () => {
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const cy = await signIn(world, 'cyd');
    await give(ana, 100);
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' })).status).toBe(201);
    expect((await call(world, ben, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    expect((await call(world, cy, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    await prisma.guildMember.updateMany({ where: { userId: cy.userId }, data: { role: 'officer' } });

    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    const roster = await prisma.guildMember.findMany({ where: { guild: { slug: 'night-owls' } }, select: { userId: true, role: true }, orderBy: { role: 'asc' } });
    expect(roster).toEqual([{ userId: ben.userId, role: 'member' }, { userId: cy.userId, role: 'owner' }]);
    expect((await prisma.guild.findFirstOrThrow({ where: { slug: 'night-owls' } })).status).toBe('active');
    expect((await prisma.guildEvent.findMany({ where: { actorUserId: ana.userId }, select: { type: true }, orderBy: { createdAt: 'asc' } })).map((e) => e.type)).toEqual(expect.arrayContaining(['transferred', 'left']));

    // Cy, now alone after Ben leaves, deletes too: the crew closes and its tag is free.
    expect((await call(world, ben, 'POST', '/api/v1/guilds/leave')).status).toBe(200);
    expect((await call(world, cy, 'DELETE', '/api/v1/account', { confirm: 'cyd' })).status).toBe(204);
    expect(await prisma.guild.findFirstOrThrow({ where: { slug: 'night-owls' } })).toMatchObject({ status: 'disbanded', tag: null });
  });

  it('an owner and their heir deleting at the same moment both go, and the crew passes on', async () => {
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const cy = await signIn(world, 'cyd');
    await give(ana, 100);
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' })).status).toBe(201);
    expect((await call(world, ben, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    expect((await call(world, cy, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    await prisma.guildMember.updateMany({ where: { userId: ben.userId }, data: { role: 'officer' } });

    const both = await Promise.all([
      call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' }),
      call(world, ben, 'DELETE', '/api/v1/account', { confirm: 'ben' }),
    ]);
    expect(both.map((r) => r.status)).toEqual([204, 204]);
    expect((await prisma.user.findMany({ where: { id: { in: [ana.userId, ben.userId] } }, select: { status: true } })).map((u) => u.status)).toEqual(['deleted', 'deleted']);
    expect(await prisma.guildMember.findMany({ where: { guild: { slug: 'night-owls' } }, select: { userId: true, role: true } })).toEqual([{ userId: cy.userId, role: 'owner' }]);
  });

  it('a banned officer does not inherit the crew ahead of a member who can sign in', async () => {
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const cy = await signIn(world, 'cyd');
    await give(ana, 100);
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' })).status).toBe(201);
    expect((await call(world, cy, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    expect((await call(world, ben, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    await prisma.guildMember.updateMany({ where: { userId: cy.userId }, data: { role: 'officer' } });
    await prisma.membership.updateMany({ where: { userId: cy.userId }, data: { status: 'banned' } });

    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    const roster = await prisma.guildMember.findMany({ where: { guild: { slug: 'night-owls' } }, select: { userId: true, role: true }, orderBy: { role: 'asc' } });
    expect(roster).toEqual([{ userId: cy.userId, role: 'officer' }, { userId: ben.userId, role: 'owner' }]);
  });

  it('a deleted account is not brought back by reinstating it, and its identity hash goes after 30 days', async () => {
    const ana = await signIn(world, 'ana');
    const admin = await signIn(world, 'ada');
    await promote(admin, 'admin');
    await prisma.user.update({ where: { id: ana.userId }, data: { identityKey: 'k' } });
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBe(204);
    expect(await platformRepo.erasure.erase(ana.userId, new Date(), [])).toBe('gone');
    const back = await call(world, admin, 'POST', '/api/v1/moderation/actions', { actionType: 'reinstate_member', targetRef: ana.userId, reason: 'Asked to come back.' }, { host: GAME_HOST, 'idempotency-key': 'r1' });
    expect(back.status, back.raw).toBe(404);
    expect(await prisma.membership.findMany({ where: { userId: ana.userId }, select: { status: true } })).toEqual([{ status: 'deleted' }]);
    const day = 86_400_000;
    const at = (await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).deletedAt!.getTime();
    expect(await platformRepo.erasure.forgetIdentities(new Date(at - day))).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).identityKey).toBe('k');
    expect(await platformRepo.erasure.forgetIdentities(new Date(at + day))).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).identityKey).toBeNull();
  });
});
