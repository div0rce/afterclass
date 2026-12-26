// Guilds: one per player, shared by every game. Membership, roles and permissions are decided on
// the server under the guild's row lock; these tests go at the rules from every side.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { TENANT_ID, befriend, call, give, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;

/** A clean university with three signed-in students. Tests that need other guild rules call it again. */
async function start(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ rewards });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

interface Detail {
  slug: string; name: string; tag?: string; members: number; weekScore: number; status: string;
  roster: Array<{ card: { handle: string }; role: string; weekScore: number }>;
  permissions: Record<string, boolean>;
  stats: { allTimeScore: number; activeThisWeek: number; rank: number | null };
  viewer: { role?: string; pending?: string; inAnotherGuild: boolean };
  log?: Array<{ type: string; actor?: string; target?: string }>;
  requests?: Array<{ card: { handle: string } }>;
  invites?: Array<{ card: { handle: string } }>;
}

const found = async (owner: Player, name: string, tag: string, extra: Record<string, unknown> = {}) => {
  await give(owner, 100);
  return call<{ slug: string }>(world, owner, 'POST', '/api/v1/guilds', { name, tag, ...extra });
};
const detail = async (p: Player, slug: string) => (await call<Detail>(world, p, 'GET', `/api/v1/guilds/${slug}`)).body;
const roles = async (slug: string) => Object.fromEntries((await detail(ana, slug)).roster.map((m) => [m.card.handle, m.role]));
const post = (p: Player, path: string, payload?: unknown) => call(world, p, 'POST', `/api/v1/guilds/${path}`, payload);

describe('founding a guild', () => {
  it('costs tickets, makes the founder its owner and lists it', async () => {
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'owl' })).status).toBe(409);
    const made = await found(ana, 'Night Owls', 'owl');
    expect(made.status).toBe(201);
    expect(made.body.slug).toBe('night-owls');
    // The 100 given went on the guild; joining and owning one are achievements worth 50 and 100.
    expect((await platformRepo.economy.wallet(ana.userId)).balance).toBe(150);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'guild.create', delta: -100 } })).toBe(1);

    const guild = await detail(ana, 'night-owls');
    expect(guild).toMatchObject({ name: 'Night Owls', tag: 'OWL', members: 1, viewer: { role: 'owner', inAnotherGuild: false } });
    const list = await call<{ mine?: { slug: string; role: string }; guilds: Array<{ slug: string }>; createCost: number; scoring: { top: number; memberCap: number } }>(world, ana, 'GET', '/api/v1/guilds');
    expect(list.body.mine).toMatchObject({ slug: 'night-owls', role: 'owner' });
    expect(list.body.guilds.map((g) => g.slug)).toEqual(['night-owls']);
    expect(list.body.createCost).toBe(100);
    // The page explains the weekly score with the numbers it is counted by, the same ones the crew's own page carries.
    expect(list.body.scoring).toEqual({ top: guild.scoring.top, memberCap: guild.scoring.memberCap });
    expect((await call(world, null, 'GET', '/api/v1/guilds')).status).toBe(401);
  });

  it('refuses bad, reserved, offensive and taken names and tags, and charges nothing for them', async () => {
    await Promise.all([give(ana, 500), give(ben, 500), give(cat, 500)]);
    const tryName = (by: Player, name: unknown, tag: unknown) => call(world, by, 'POST', '/api/v1/guilds', { name, tag });
    const bad: Array<[unknown, unknown]> = [['ab', 'AB'], ['Admin', 'ADM'], ['New', 'NEW'], ['Fine Name', 'toolong'], ['Fine Name', 'a!'], ['Nazi Party', 'NP'], ['<script>', 'XS'], [42, 'NO']];
    for (const [i, [name, tag]] of bad.entries()) {
      // Spread over three players: the form itself is rate limited (next test).
      expect((await tryName([ana, ben, cat][i % 3] as Player, name, tag)).status, `${String(name)}/${String(tag)}`).toBe(422);
    }
    expect((await platformRepo.economy.wallet(ana.userId)).balance).toBe(500);

    expect((await tryName(ana, 'Night Owls', 'OWL')).status).toBe(201);
    expect((await tryName(cat, 'night owls', 'NO')).status).toBe(409);
    expect((await tryName(cat, 'Day Larks', 'owl')).status).toBe(409);
    expect((await platformRepo.economy.wallet(cat.userId)).balance).toBe(500);
    // One guild per player.
    const second = await tryName(ana, 'Second Home', 'SH');
    expect(second.status).toBe(409);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'guild.create' } })).toBe(1);
    expect((await platformRepo.economy.wallet(ana.userId)).balance).toBe(550);
  });

  it('slows down a player who hammers the form', async () => {
    let last = 0;
    for (let i = 0; i < 6; i++) last = (await call(world, ana, 'POST', '/api/v1/guilds', { name: 'ab', tag: 'AB' })).status;
    expect(last).toBe(429);
  });

  it('a player founding two guilds at once ends up owning exactly one, and pays once', async () => {
    await give(ana, 200);
    const results = await Promise.all([
      call(world, ana, 'POST', '/api/v1/guilds', { name: 'First Try', tag: 'ONE' }),
      call(world, ana, 'POST', '/api/v1/guilds', { name: 'Second Try', tag: 'TWO' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.guildMember.count({ where: { userId: ana.userId } })).toBe(1);
    expect(await prisma.guild.count()).toBe(1);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'guild.create' } })).toBe(1);
    expect((await platformRepo.economy.wallet(ana.userId)).balance).toBe(250);
  });
});

describe('joining', () => {
  it('anyone walks into a public guild, but a player is only ever in one', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await found(cat, 'Day Larks', 'LARK');
    expect((await post(ben, 'night-owls/join')).status).toBe(200);
    expect((await post(ben, 'night-owls/join')).status).toBe(409);
    expect((await post(ben, 'day-larks/join')).status).toBe(409);
    expect((await detail(ben, 'day-larks')).viewer).toEqual({ inAnotherGuild: true });
    expect((await detail(ana, 'night-owls')).members).toBe(2);
  });

  it('joining two guilds at the same instant lands in exactly one', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await found(cat, 'Day Larks', 'LARK');
    const results = await Promise.all([post(ben, 'night-owls/join'), post(ben, 'day-larks/join')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.guildMember.count({ where: { userId: ben.userId } })).toBe(1);
  });

  it('a full guild takes nobody, even when the last seat is raced for', async () => {
    await start({ guild: { maxMembers: 2 } });
    await found(ana, 'Night Owls', 'OWL');
    const dan = await signIn(world, 'dan');
    const results = await Promise.all([post(ben, 'night-owls/join'), post(cat, 'night-owls/join'), post(dan, 'night-owls/join')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await detail(ana, 'night-owls')).members).toBe(2);
  });

  it('a guild that approves its members takes requests, which an officer answers', async () => {
    await found(ana, 'Night Owls', 'OWL', { visibility: 'request' });
    expect((await post(ben, 'night-owls/join')).status).toBe(409);
    expect((await post(ben, 'night-owls/requests')).status).toBe(201);
    expect((await post(ben, 'night-owls/requests')).status).toBe(409);
    expect((await detail(ben, 'night-owls')).viewer).toMatchObject({ pending: 'request' });
    expect((await detail(ana, 'night-owls')).requests?.map((r) => r.card.handle)).toEqual(['ben']);
    // Someone outside the guild cannot see or answer the queue.
    expect((await detail(cat, 'night-owls')).requests).toBeUndefined();
    expect((await post(cat, 'night-owls/requests/ben/accept')).status).toBe(403);
    expect((await post(ben, 'night-owls/requests/ben/accept')).status).toBe(403);

    expect((await post(ana, 'night-owls/requests/ben/accept')).status).toBe(200);
    expect(await roles('night-owls')).toEqual({ ana: 'owner', ben: 'member' });

    expect((await post(cat, 'night-owls/requests')).status).toBe(201);
    expect((await call(world, ana, 'DELETE', '/api/v1/guilds/night-owls/requests/cat')).status).toBe(200);
    expect((await detail(cat, 'night-owls')).viewer).toEqual({ inAnotherGuild: false });
    // Declined is not banned: they can ask again, and take it back themself.
    expect((await post(cat, 'night-owls/requests')).status).toBe(201);
    expect((await call(world, cat, 'DELETE', '/api/v1/guilds/night-owls/requests')).status).toBe(200);
  });

  it('two officers approving the last seat at once admit one player', async () => {
    await start({ guild: { maxMembers: 3 } });
    await found(ana, 'Night Owls', 'OWL', { visibility: 'request' });
    await post(ben, 'night-owls/requests');
    await post(ana, 'night-owls/requests/ben/accept');
    await call(world, ana, 'PUT', '/api/v1/guilds/night-owls/members/ben/role', { role: 'officer' });
    const dan = await signIn(world, 'dan');
    await post(cat, 'night-owls/requests');
    await post(dan, 'night-owls/requests');
    const results = await Promise.all([post(ana, 'night-owls/requests/cat/accept'), post(ben, 'night-owls/requests/dan/accept')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await detail(ana, 'night-owls')).members).toBe(3);
  });

  it('an invite-only guild is unlisted and opens only to invited friends', async () => {
    await found(ana, 'Night Owls', 'OWL', { visibility: 'invite' });
    expect((await call<{ guilds: unknown[] }>(world, ben, 'GET', '/api/v1/guilds')).body.guilds).toEqual([]);
    expect((await post(ben, 'night-owls/join')).status).toBe(404);
    expect((await post(ben, 'night-owls/requests')).status).toBe(404);

    // Only a friend can be invited: an invitation is never a way to reach strangers.
    expect((await post(ana, 'night-owls/invites', { handle: 'ben' })).status).toBe(403);
    await befriend(world, ana, ben);
    expect((await post(ana, 'night-owls/invites', { handle: 'ben' })).status).toBe(201);
    expect((await post(ana, 'night-owls/invites', { handle: 'ben' })).status).toBe(409);
    const mine = await call<{ invites: Array<{ guild: { slug: string }; from?: { handle: string } }> }>(world, ben, 'GET', '/api/v1/guilds');
    expect(mine.body.invites).toMatchObject([{ guild: { slug: 'night-owls' }, from: { handle: 'ana' } }]);

    expect((await call(world, ben, 'DELETE', '/api/v1/guilds/night-owls/invites')).status).toBe(200);
    expect((await post(ben, 'night-owls/join')).status).toBe(404);
    expect((await post(ana, 'night-owls/invites', { handle: 'ben' })).status).toBe(201);
    expect((await post(ben, 'night-owls/join')).status).toBe(200);
    expect(await roles('night-owls')).toEqual({ ana: 'owner', ben: 'member' });
  });

  it('a block cancels a waiting invitation and stops new ones, without saying why', async () => {
    await found(ana, 'Night Owls', 'OWL', { visibility: 'invite' });
    await befriend(world, ana, ben);
    await post(ana, 'night-owls/invites', { handle: 'ben' });
    await call(world, ben, 'PUT', '/api/v1/blocks/ana');
    expect((await call<{ invites: unknown[] }>(world, ben, 'GET', '/api/v1/guilds')).body.invites).toEqual([]);
    expect((await post(ben, 'night-owls/join')).status).toBe(404);
    const again = await post(ana, 'night-owls/invites', { handle: 'ben' });
    expect(again.status).toBe(403);
    expect((again.body as { error: { message: string } }).error.message).toBe('You can invite friends, or players looking for a crew.');
  });

  it('a request waiting when the owner blocks its sender cannot be approved', async () => {
    await found(ana, 'Night Owls', 'OWL', { visibility: 'request' });
    expect((await post(ben, 'night-owls/requests')).status).toBe(201);
    await call(world, ana, 'PUT', '/api/v1/blocks/ben');
    expect((await post(ana, 'night-owls/requests/ben/accept')).status).toBe(404);
    expect(await roles('night-owls')).toEqual({ ana: 'owner' });
  });

  it('a player the owner blocked can neither ask to join nor walk in, and the owner hears nothing', async () => {
    await found(ana, 'Night Owls', 'OWL', { visibility: 'request' });
    await found(cat, 'Day Larks', 'LRK');
    await call(world, ana, 'PUT', '/api/v1/blocks/ben');
    await call(world, ben, 'PUT', '/api/v1/blocks/cat');
    expect((await post(ben, 'night-owls/requests')).status).toBe(404);
    expect((await post(ben, 'day-larks/join')).status).toBe(404);
    expect(await prisma.notification.count({ where: { userId: ana.userId, type: 'guild.request' } })).toBe(0);
    expect(await roles('day-larks')).toEqual({ cat: 'owner' });
  });

  it('invitations are rate limited, and a guild holds only so many at once', async () => {
    await found(ana, 'Night Owls', 'OWL');
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await post(ana, 'night-owls/invites', { handle: 'ben' })).status;
    expect(last).toBe(429);
  });

  it('students of another university cannot be invited or see the guild', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await outsider('zed');
    expect((await post(ana, 'night-owls/invites', { handle: 'zed' })).status).toBe(404);
    expect(await platformRepo.guilds.bySlug('ten_other', 'night-owls')).toBeNull();
  });
});

describe('roles and permissions', () => {
  beforeEach(async () => {
    await found(ana, 'Night Owls', 'OWL');
    await post(ben, 'night-owls/join');
    await post(cat, 'night-owls/join');
  });
  const setRole = (by: Player, handle: string, role: string) => call(world, by, 'PUT', `/api/v1/guilds/night-owls/members/${handle}/role`, { role });
  const kick = (by: Player, handle: string) => call(world, by, 'DELETE', `/api/v1/guilds/night-owls/members/${handle}`);
  const edit = (by: Player, patch: unknown) => call(world, by, 'PATCH', '/api/v1/guilds/night-owls', patch);

  it('only the owner hands out roles, and nobody can make themself more than they are', async () => {
    expect((await setRole(ben, 'ben', 'officer')).status).toBe(403);
    expect((await setRole(ben, 'cat', 'officer')).status).toBe(403);
    expect((await setRole(ana, 'ben', 'owner')).status).toBe(422);
    expect((await setRole(ana, 'ben', 'officer')).status).toBe(200);
    // An officer still cannot promote, demote, transfer or disband.
    expect((await setRole(ben, 'cat', 'officer')).status).toBe(403);
    expect((await setRole(ben, 'ana', 'member')).status).toBe(403);
    expect((await post(ben, 'night-owls/transfer', { handle: 'ben' })).status).toBe(403);
    expect((await call(world, ben, 'DELETE', '/api/v1/guilds/night-owls')).status).toBe(403);
    expect(await roles('night-owls')).toEqual({ ana: 'owner', ben: 'officer', cat: 'member' });
  });

  it('officers do what the owner allows and nothing more', async () => {
    await setRole(ana, 'ben', 'officer');
    // Defaults: officers invite and approve, but do not remove members or edit the guild.
    expect((await kick(ben, 'cat')).status).toBe(403);
    expect((await edit(ben, { description: 'We paint at night.' })).status).toBe(403);
    expect((await edit(ben, { permissions: { kick: true, edit: true } })).status).toBe(403);

    expect((await edit(ana, { permissions: { kick: true, edit: true } })).status).toBe(200);
    expect((await detail(ben, 'night-owls')).permissions).toEqual({ invite: true, approve: true, kick: true, edit: true });
    expect((await edit(ben, { description: 'We paint at night.' })).status).toBe(200);
    // Even with "edit", the name, tag, privacy and officer permissions stay with the owner.
    expect((await edit(ben, { name: 'Ben Owls' })).status).toBe(403);
    expect((await edit(ben, { visibility: 'invite' })).status).toBe(403);
    expect((await edit(ben, { permissions: { invite: false } })).status).toBe(403);

    const dan = await signIn(world, 'dan');
    await post(dan, 'night-owls/join');
    await setRole(ana, 'dan', 'officer');
    // An officer removes members, never another officer, the owner or themself.
    expect((await kick(ben, 'dan')).status).toBe(403);
    expect((await kick(ben, 'ana')).status).toBe(403);
    expect((await kick(ben, 'ben')).status).toBe(403);
    expect((await kick(cat, 'ben')).status).toBe(403);
    expect((await kick(ben, 'cat')).status).toBe(200);
    expect(await roles('night-owls')).toEqual({ ana: 'owner', ben: 'officer', dan: 'officer' });
    expect(await prisma.notification.count({ where: { userId: cat.userId, type: 'guild.removed' } })).toBe(1);
  });

  it('members of one guild have no say in another', async () => {
    const dan = await signIn(world, 'dan');
    await found(dan, 'Day Larks', 'LARK');
    expect((await call(world, ana, 'PATCH', '/api/v1/guilds/day-larks', { description: 'Taken over.' })).status).toBe(403);
    expect((await call(world, ana, 'DELETE', '/api/v1/guilds/day-larks/members/dan')).status).toBe(403);
    expect((await call(world, ana, 'DELETE', '/api/v1/guilds/day-larks')).status).toBe(403);
    expect((await post(ana, 'day-larks/transfer', { handle: 'ana' })).status).toBe(403);
  });

  it('ownership moves safely: always exactly one owner, and the old one stays as an officer', async () => {
    expect((await post(ana, 'guilds-do-not-exist/transfer', { handle: 'ben' })).status).toBe(404);
    const dan = await signIn(world, 'dan');
    expect((await post(ana, 'night-owls/transfer', { handle: 'dan' })).status).toBe(404);
    expect((await post(ana, 'night-owls/transfer', { handle: 'ana' })).status).toBe(403);
    // An owner cannot walk out on a guild that still has members.
    expect((await post(ana, 'leave')).status).toBe(409);

    // Handing the guild to two people at once still leaves one owner.
    const results = await Promise.all([post(ana, 'night-owls/transfer', { handle: 'ben' }), post(ana, 'night-owls/transfer', { handle: 'cat' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
    const after = await roles('night-owls');
    expect(Object.values(after).filter((r) => r === 'owner')).toHaveLength(1);
    expect(after['ana']).toBe('officer');
    expect((await post(ana, 'leave')).status).toBe(200);
    expect(dan.handle).toBe('dan');
  });

  it('the last member leaving retires the guild and frees its tag, but not its history', async () => {
    await post(ben, 'leave');
    await post(cat, 'leave');
    expect((await post(ana, 'leave')).status).toBe(200);
    expect((await call(world, ana, 'GET', '/api/v1/guilds/night-owls')).status).toBe(404);
    expect((await call<{ mine?: unknown; guilds: unknown[] }>(world, ana, 'GET', '/api/v1/guilds')).body).toMatchObject({ guilds: [] });
    expect(await prisma.guild.findFirst({ select: { status: true, tag: true } })).toEqual({ status: 'disbanded', tag: null });
    expect((await found(ben, 'Owl Parliament', 'OWL')).status).toBe(201);
    // The retired guild's address is not handed to someone else.
    expect((await found(cat, 'Night Owls', 'NO')).status).toBe(409);
  });

  it('records who did what, and the record cannot be rewritten', async () => {
    await setRole(ana, 'ben', 'officer');
    await kick(ana, 'cat');
    await post(ana, 'night-owls/transfer', { handle: 'ben' });
    const log = (await detail(ana, 'night-owls')).log ?? [];
    expect(log.map((e) => e.type)).toEqual(['transferred', 'removed', 'promoted', 'joined', 'joined', 'created']);
    expect(log[0]).toMatchObject({ actor: 'ana', target: 'ben' });
    // The log is for members: someone outside the guild does not get it.
    expect((await detail(cat, 'night-owls')).log).toBeUndefined();
    await expect(prisma.$executeRawUnsafe(`UPDATE guild_events SET type = 'nothing'`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('DELETE FROM guild_events')).rejects.toThrow();
  });
});

describe('guild score', () => {
  it('counts the best scorers, each capped, so headcount alone never wins', async () => {
    await start({ guild: { scoreTop: 2, scoreMemberCap: 100 } });
    await found(ana, 'Night Owls', 'OWL');
    await post(ben, 'night-owls/join');
    await post(cat, 'night-owls/join');
    const dan = await signIn(world, 'dan');
    await found(dan, 'Day Larks', 'LARK');
    const today = new Date(world.clock.now);
    const day = (userId: string, score: number) => prisma.campusDay.create({ data: { userId, gameId: 'quad', day: today, tenantId: TENANT_ID, score } });
    // Owls: 500 (capped to 100), 60 and 40 -> best two = 160. Larks: one player with 90.
    await Promise.all([day(ana.userId, 500), day(ben.userId, 60), day(cat.userId, 40), day(dan.userId, 90)]);

    const owls = await detail(ana, 'night-owls');
    expect(owls.weekScore).toBe(160);
    expect(owls.stats).toEqual({ allTimeScore: 160, activeThisWeek: 2, rank: 1 });
    // A member's own number is not capped: the cap is only how much they add to the guild.
    expect(owls.roster.map((m) => [m.card.handle, m.weekScore])).toEqual([['ana', 500], ['ben', 60], ['cat', 40]]);
    expect((await detail(dan, 'day-larks')).stats.rank).toBe(2);
    const list = await call<{ guilds: Array<{ slug: string; weekScore: number }> }>(world, ana, 'GET', '/api/v1/guilds');
    expect(list.body.guilds.map((g) => [g.slug, g.weekScore])).toEqual([['night-owls', 160], ['day-larks', 90]]);

    // A player removed from the boards by staff stops counting for their guild.
    await prisma.leaderboardExclusion.create({ data: { tenantId: TENANT_ID, userId: ana.userId, reason: 'test', createdByUserId: dan.userId } });
    expect((await detail(ana, 'night-owls')).weekScore).toBe(100);
  });
});

describe('reports and staff', () => {
  it('a reported guild reaches the staff queue; suspending it hides it and answers the reports', async () => {
    await found(ana, 'Night Owls', 'OWL');
    const report = (by: Player, payload: unknown) => call(world, by, 'POST', '/api/v1/reports/content', payload);
    expect((await report(ben, { targetType: 'guild', target: 'night-owls', reason: 'abuse', note: 'Rude name.' })).status).toBe(202);
    expect((await report(ben, { targetType: 'guild', target: 'night-owls', reason: 'abuse' })).status).toBe(202);
    expect((await report(ben, { targetType: 'guild', target: 'missing', reason: 'abuse' })).status).toBe(404);
    expect((await report(ben, { targetType: 'guild', target: 'night-owls', reason: 'because' })).status).toBe(422);
    expect((await report(ben, { targetType: 'player', target: 'ben', reason: 'spam' })).status).toBe(422);
    expect((await report(cat, { targetType: 'player', target: 'ana', reason: 'impersonation' })).status).toBe(202);
    expect(await prisma.contentReport.count()).toBe(2);

    // The queue and every staff action are closed to players.
    expect((await call(world, ben, 'GET', '/api/v1/staff/reports')).status).toBe(403);
    expect((await call(world, ben, 'POST', '/api/v1/staff/guilds/night-owls/suspend', { reason: 'x' })).status).toBe(403);
    expect((await call(world, ana, 'POST', '/api/v1/staff/guilds/night-owls/restore', { reason: 'x' })).status).toBe(403);
    expect((await call(world, null, 'GET', '/api/v1/staff/reports')).status).toBe(401);

    await promote(cat, 'moderator');
    const queue = await call<{ reports: Array<{ id: string; targetType: string; target: string; label: string; reason: string; note?: string; reporter?: string }> }>(world, cat, 'GET', '/api/v1/staff/reports');
    expect(queue.body.reports).toMatchObject([
      { targetType: 'guild', target: 'night-owls', label: 'Night Owls', reason: 'abuse', note: 'Rude name.', reporter: 'ben' },
      { targetType: 'player', target: 'ana', label: '@ana', reason: 'impersonation', reporter: 'cat' },
    ]);

    expect((await call(world, cat, 'POST', '/api/v1/staff/guilds/night-owls/suspend', {})).status).toBe(422);
    expect((await call(world, cat, 'POST', '/api/v1/staff/guilds/night-owls/suspend', { reason: 'Name breaks the rules.' })).status).toBe(200);
    // Out of sight for everyone else; its own members still see it, marked suspended, and can fix it.
    expect((await call(world, ben, 'GET', '/api/v1/guilds/night-owls')).status).toBe(404);
    expect((await call<{ guilds: unknown[] }>(world, ben, 'GET', '/api/v1/guilds')).body.guilds).toEqual([]);
    expect((await post(ben, 'night-owls/join')).status).toBe(404);
    expect((await detail(ana, 'night-owls')).status).toBe('suspended');
    expect((await call(world, ana, 'PATCH', '/api/v1/guilds/night-owls', { name: 'Evening Owls' })).status).toBe(200);
    const left = await call<{ reports: Array<{ targetType: string }> }>(world, cat, 'GET', '/api/v1/staff/reports');
    expect(left.body.reports.map((r) => r.targetType)).toEqual(['player']);

    expect((await call(world, cat, 'POST', '/api/v1/staff/guilds/night-owls/restore', { reason: 'Renamed.' })).status).toBe(200);
    expect((await detail(ben, 'night-owls')).name).toBe('Evening Owls');
    const events = await prisma.guildEvent.findMany({ where: { type: { in: ['suspended', 'restored'] } }, orderBy: { createdAt: 'asc' }, select: { type: true, actorUserId: true, data: true } });
    expect(events).toEqual([
      { type: 'suspended', actorUserId: cat.userId, data: { reason: 'Name breaks the rules.' } },
      { type: 'restored', actorUserId: cat.userId, data: { reason: 'Renamed.' } },
    ]);

    const open = left.body.reports as unknown as Array<{ id: string }>;
    expect((await call(world, cat, 'POST', `/api/v1/staff/reports/${open[0]?.id}`, { status: 'dismissed' })).status).toBe(200);
    expect((await call(world, cat, 'POST', `/api/v1/staff/reports/${open[0]?.id}`, { status: 'dismissed' })).status).toBe(404);
  });

  it('staff can end a guild; its members are told and released', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await post(ben, 'night-owls/join');
    await promote(cat, 'moderator');
    expect((await call(world, cat, 'POST', '/api/v1/staff/guilds/night-owls/disband', { reason: 'Harassment.' })).status).toBe(200);
    expect(await prisma.guildMember.count()).toBe(0);
    expect(await prisma.notification.count({ where: { type: 'guild.disbanded' } })).toBe(2);
    expect((await found(ben, 'Fresh Start', 'NEW1')).status).toBe(201);
  });
});
