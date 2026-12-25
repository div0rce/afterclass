// Pairing (docs/PAIRING.md): guild recruiting and the duo queue. Everything a list shows comes from
// stored rows: play days from game_days, the flag from guild_seekers. Nobody from another university,
// no load-test account and nobody behind a block is ever suggested.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { TENANT_ID, befriend, call, give, makeWorld, outsider, platformRepo, prisma, quad, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;
let dan: Player;

async function start(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  // Sessions outlast the clock jumps the duo tests make.
  world = await makeWorld({ rewards, at: '2026-12-10T15:00:00Z', sessionTtlSeconds: 30 * 86_400 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
  dan = await signIn(world, 'dan');
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

/** Store plays straight into the per-day rollup, as a game's report would. */
async function played(who: Player | string, days: readonly string[], gameId = 'quad', tenantId = TENANT_ID): Promise<void> {
  const userId = typeof who === 'string' ? who : who.userId;
  await prisma.gameDay.createMany({ data: days.map((d) => ({ userId, gameId, tenantId, day: new Date(`${d}T00:00:00Z`), score: 5 })) });
}

const found = async (owner: Player, name: string, tag: string) => {
  await give(owner, 100);
  return call<{ slug: string }>(world, owner, 'POST', '/api/v1/guilds', { name, tag });
};
const look = (p: Player, on: boolean) => call<{ on: boolean; guilds?: Array<{ guild: { slug: string }; sharedDays: number; sharedGames: number }> }>(world, p, 'PUT', '/api/v1/pairing/guild', { on });
const recruits = async (p: Player, slug: string) =>
  call<{ recruits: Array<{ card: { handle: string }; sharedDays: number; sharedGames: number }> }>(world, p, 'GET', `/api/v1/guilds/${slug}/recruits`);
const handles = async (p: Player, slug: string) => (await recruits(p, slug)).body.recruits.map((r) => r.card.handle);

describe('looking for a guild', () => {
  it('is off until the player turns it on, and refused while they are in a guild', async () => {
    expect((await call(world, ben, 'GET', '/api/v1/pairing/guild')).body).toEqual({ on: false, lookbackDays: 28 });
    expect((await look(ben, true)).body).toMatchObject({ on: true, guilds: [] });
    expect((await call(world, ben, 'PUT', '/api/v1/pairing/guild', { on: 'yes' })).status).toBe(422);
    await found(ana, 'Night Owls', 'OWL');
    expect((await look(ana, true)).status).toBe(409);
    expect(await prisma.guildSeeker.count({ where: { userId: ana.userId } })).toBe(0);
    expect((await call(world, null, 'GET', '/api/v1/pairing/guild')).status).toBe(401);
  });

  it('ranks guilds with an open seat by shared play days, with counts that match the stored days', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await found(cat, 'Day Larks', 'LARK');
    await played(ben, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
    await played(ana, ['2026-12-01']);
    await played(cat, ['2026-12-01', '2026-12-02', '2026-12-03']);
    // Days before the 28-day window count for nothing.
    await played(ana, ['2026-10-01', '2026-10-02']);
    const res = await look(ben, true);
    expect(res.body.guilds).toEqual([
      expect.objectContaining({ guild: expect.objectContaining({ slug: 'day-larks' }), sharedDays: 3, sharedGames: 1 }),
      expect.objectContaining({ guild: expect.objectContaining({ slug: 'night-owls' }), sharedDays: 1, sharedGames: 1 }),
    ]);
  });

  it('leaves out a full guild, an invite-only guild and a guild whose owner blocked the player', async () => {
    await start({ guild: { maxMembers: 2 } });
    await found(ana, 'Night Owls', 'OWL');
    await call(world, dan, 'POST', '/api/v1/guilds/night-owls/join');
    await give(cat, 100);
    await call(world, cat, 'POST', '/api/v1/guilds', { name: 'Day Larks', tag: 'LARK', visibility: 'invite' });
    const eve = await signIn(world, 'eve');
    await found(eve, 'Eve Club', 'EVE');
    await look(ben, true);
    expect((await call<{ guilds: Array<{ guild: { slug: string } }> }>(world, ben, 'GET', '/api/v1/pairing/guild')).body.guilds.map((g) => g.guild.slug)).toEqual(['eve-club']);
    await call(world, eve, 'PUT', '/api/v1/blocks/ben');
    expect((await call<{ guilds: unknown[] }>(world, ben, 'GET', '/api/v1/pairing/guild')).body.guilds).toEqual([]);
  });

  it('finds a newer guild with a seat behind a full page of older full guilds', async () => {
    await start({ guild: { maxMembers: 2 } });
    await found(ana, 'Night Owls', 'OWL');
    await call(world, dan, 'POST', '/api/v1/guilds/night-owls/join');
    await found(cat, 'Day Larks', 'LARK');
    await prisma.guild.updateMany({ where: { slug: 'night-owls' }, data: { createdAt: new Date('2026-12-01T00:00:00Z') } });
    // A page of one: the only guild on the first page is full.
    const open = await platformRepo.pairing.openGuilds(TENANT_ID, ben.userId, 2, 1);
    expect(open.map((g) => g.members)).toEqual([[cat.userId]]);
  });
});

describe('guild recruiting', () => {
  it('never offers an account under the name it was created with, even one that finished first run that way', async () => {
    await found(ana, 'Night Owls', 'OWL');
    // An older account: through first run and looking for a guild before names were asked for.
    const old = await signIn(world, 'old', { unnamed: true });
    await prisma.user.update({ where: { id: old.userId }, data: { onboardedAt: new Date('2026-11-01T00:00:00Z') } });
    await prisma.guildSeeker.create({ data: { userId: old.userId, tenantId: TENANT_ID, createdAt: new Date('2026-11-02T00:00:00Z') } });
    // A picked name that only starts like one is a name: offered like anyone.
    expect((await call(world, ben, 'PATCH', '/api/v1/account', { handle: 'user_friendly' })).status).toBe(200);
    await look(ben, true);
    expect(await handles(ana, 'night-owls')).toEqual(['user_friendly']);
    // A page full of older nameless flags is read past, not shown as nobody looking.
    const { id } = await prisma.guild.findFirstOrThrow({ where: { slug: 'night-owls' }, select: { id: true } });
    expect(await platformRepo.pairing.seekers(TENANT_ID, id, [ana.userId], 1)).toEqual([ben.userId]);
  });

  it('shows an officer the players looking, best schedule match first, and lets them invite a stranger who is looking', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await played(ana, ['2026-12-05', '2026-12-06', '2026-12-07']);
    await played(ben, ['2026-12-05']);
    await played(cat, ['2026-12-05', '2026-12-06', '2026-12-07']);
    await look(ben, true);
    await look(cat, true);
    const listed = await recruits(ana, 'night-owls');
    expect(listed.status).toBe(200);
    expect(listed.body.recruits.map((r) => [r.card.handle, r.sharedDays])).toEqual([['cat', 3], ['ben', 1]]);

    // Not friends, but looking: the invitation goes through the guild's own invite flow.
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/invites', { handle: 'cat' })).status).toBe(201);
    expect(await handles(ana, 'night-owls')).toEqual(['ben']); // already invited
    expect((await call(world, cat, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    // In a guild now: the flag is gone, and turning it back on is refused.
    expect(await prisma.guildSeeker.count({ where: { userId: cat.userId } })).toBe(0);
    // A plain member may not see the list (officers can invite by default; members cannot).
    expect((await recruits(cat, 'night-owls')).status).toBe(403);
    expect((await recruits(dan, 'night-owls')).status).toBe(404);
  });

  it('turning it off removes the player at once and closes the door to strangers again', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await look(ben, true);
    expect(await handles(ana, 'night-owls')).toEqual(['ben']);
    expect((await look(ben, false)).body).toEqual({ on: false, lookbackDays: 28 });
    expect(await prisma.guildSeeker.count()).toBe(0);
    expect(await handles(ana, 'night-owls')).toEqual([]);
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/invites', { handle: 'ben' })).status).toBe(403);
    // Friends could always be invited, and still can.
    await befriend(world, ana, ben);
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/invites', { handle: 'ben' })).status).toBe(201);
  });

  it('a declined invitation keeps that guild away until the player turns the flag on afresh', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await look(ben, true);
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/invites', { handle: 'ben' })).status).toBe(201);
    expect((await call(world, ben, 'DELETE', '/api/v1/guilds/night-owls/invites')).status).toBeLessThan(300);
    expect(await handles(ana, 'night-owls')).toEqual([]);
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/invites', { handle: 'ben' })).status).toBe(403);
    await look(ben, false);
    world.clock.now += 1_000;
    await look(ben, true);
    expect(await handles(ana, 'night-owls')).toEqual(['ben']);
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/invites', { handle: 'ben' })).status).toBe(201);
  });

  it('never suggests a player from another university, a load-test account, or anyone behind a block', async () => {
    await found(ana, 'Night Owls', 'OWL');
    const far = await outsider('far');
    await prisma.guildSeeker.create({ data: { userId: far, tenantId: 'ten_other' } });
    await played(far, ['2026-12-05'], 'quad', 'ten_other');
    await look(ben, true);
    await look(cat, true);
    await look(dan, true);
    await prisma.user.update({ where: { id: ben.userId }, data: { isSynthetic: true } });
    await call(world, dan, 'PUT', '/api/v1/blocks/ana');
    // No longer an active player here: the flag stays, but nobody sees it.
    const eve = await signIn(world, 'eve');
    await look(eve, true);
    await prisma.membership.updateMany({ where: { userId: eve.userId }, data: { status: 'suspended' } });
    expect(await handles(ana, 'night-owls')).toEqual(['cat']);
    // Inviting the outsider by name fails: they are no player of this university.
    expect((await call(world, ana, 'POST', '/api/v1/guilds/night-owls/invites', { handle: 'far' })).status).toBe(404);
  });

  it('a full guild sees nobody', async () => {
    await start({ guild: { maxMembers: 1 } });
    await found(ana, 'Night Owls', 'OWL');
    await look(ben, true);
    expect((await recruits(ana, 'night-owls')).body.recruits).toEqual([]);
  });
});

describe('the duo queue', () => {
  const duo = (p: Player, method: 'GET' | 'POST' | 'DELETE', mode = 'quad') =>
    call<{ state: string; partner?: { handle: string }; timedOut?: boolean; expiresAt?: string }>(world, p, method, '/api/v1/pairing/duo', method === 'POST' ? { mode } : undefined);
  const on = { pairing: { duo: 1, duoWaitSeconds: 60, duoRepeatHours: 24 } };

  it('is off unless the reward table turns it on', async () => {
    expect((await duo(ana, 'GET')).body).toEqual({ state: 'off' });
    expect((await duo(ana, 'POST')).status).toBe(404);
    expect(await prisma.duoEntry.count()).toBe(0);
  });

  it('pairs two waiting players, times out a lone one, and never repeats a pair inside the window', async () => {
    await start(on);
    expect((await duo(ana, 'POST', 'nope')).status).toBe(422);
    const waiting = await duo(ana, 'POST');
    expect(waiting.body).toMatchObject({ state: 'waiting', expiresAt: '2026-12-10T15:01:00.000Z' });
    expect((await duo(ben, 'POST')).body).toMatchObject({ state: 'paired', partner: { handle: 'ana' } });
    expect((await duo(ana, 'GET')).body).toMatchObject({ state: 'paired', partner: { handle: 'ben' } });

    // The same two again, an hour later: they wait, and do not meet.
    world.clock.now += 3_600_000;
    expect((await duo(ana, 'POST')).body.state).toBe('waiting');
    expect((await duo(ben, 'POST')).body.state).toBe('waiting');
    // Cat comes along and takes the first of them; the other waits out the clock.
    expect((await duo(cat, 'POST')).body).toMatchObject({ state: 'paired', partner: { handle: 'ana' } });
    // Joining again while paired keeps the pair: nobody is in two at once.
    expect((await duo(cat, 'POST')).body).toMatchObject({ state: 'paired', partner: { handle: 'ana' } });
    world.clock.now += 61_000;
    expect((await duo(ben, 'GET')).body).toEqual({ state: 'idle', timedOut: true });

    // A day later the pair may meet again.
    world.clock.now += 86_400_000;
    await duo(ana, 'POST');
    expect((await duo(ben, 'POST')).body).toMatchObject({ state: 'paired', partner: { handle: 'ana' } });
  });

  it('a lone player times out, and can leave the queue', async () => {
    await start(on);
    await duo(ana, 'POST');
    world.clock.now += 61_000;
    expect((await duo(ana, 'GET')).body).toEqual({ state: 'idle', timedOut: true });
    expect((await duo(ana, 'GET')).body).toEqual({ state: 'idle' });
    await duo(ana, 'POST');
    expect((await duo(ana, 'DELETE')).body).toEqual({ state: 'idle' });
    expect(await prisma.duoEntry.count()).toBe(0);
  });

  it('never pairs across a block, and pairs a load-test account only with another', async () => {
    await start(on);
    await call(world, ana, 'PUT', '/api/v1/blocks/ben');
    await prisma.user.update({ where: { id: cat.userId }, data: { isSynthetic: true } });
    await duo(ana, 'POST');
    await duo(ben, 'POST');
    expect((await duo(cat, 'POST')).body.state).toBe('waiting');
    expect((await duo(ana, 'GET')).body.state).toBe('waiting');
    expect((await duo(dan, 'POST')).body.state).toBe('paired');
    const eve = await signIn(world, 'eve');
    await prisma.user.update({ where: { id: eve.userId }, data: { isSynthetic: true } });
    expect((await duo(eve, 'POST')).body).toMatchObject({ state: 'paired', partner: { handle: 'cat' } });
  });

  it('never pairs a player suspended after joining, and a ban takes them out of the queue', async () => {
    await start(on);
    await duo(ana, 'POST');
    // Suspended behind the queue's back: the place is still there, but nobody is paired with it.
    await prisma.membership.updateMany({ where: { userId: ana.userId }, data: { status: 'suspended' } });
    expect((await duo(ben, 'POST')).body.state).toBe('waiting');
    expect(await prisma.duoPair.count()).toBe(0);
    // Through moderation, the place goes too.
    const applied = await quad.applyMemberModeration({ tenantId: TENANT_ID, actorUserId: dan.userId, targetUserId: ben.userId, actionType: 'ban_member', status: 'banned', reason: 'test', idempotencyKey: 'duo-ban' });
    expect(applied.kind).toBe('applied');
    expect(await prisma.duoEntry.count({ where: { userId: ben.userId } })).toBe(0);
  });

  it('a timed pass deletes lapsed places and old pairs of players who never come back', async () => {
    await start(on);
    const sweep = (world.app as unknown as { runPairingSweep: () => Promise<void> }).runPairingSweep;
    await duo(ana, 'POST');
    await duo(ben, 'POST');
    await duo(cat, 'POST');
    await sweep();
    expect(await prisma.duoEntry.count()).toBe(1);
    expect(await prisma.duoPair.count()).toBe(1);
    world.clock.now += 61_000;
    await sweep();
    expect(await prisma.duoEntry.count()).toBe(0);
    expect(await prisma.duoPair.count()).toBe(1); // inside the 24-hour no-repeat window
    world.clock.now += 86_400_000;
    await sweep();
    expect(await prisma.duoPair.count()).toBe(0);
  });

  it('with no repeat window, a pair still stands for the whole wait', async () => {
    await start({ pairing: { duo: 1, duoWaitSeconds: 60, duoRepeatHours: 0 } });
    await duo(ana, 'POST');
    expect((await duo(ben, 'POST')).body).toMatchObject({ state: 'paired', partner: { handle: 'ana' } });
    world.clock.now += 10_000;
    expect((await duo(cat, 'POST')).body.state).toBe('waiting');
    // Ana still holds her pair with Ben, so she is not paired with Cat as well.
    expect((await duo(ana, 'POST')).body).toMatchObject({ state: 'paired', partner: { handle: 'ben' } });
    expect((await duo(ben, 'GET')).body).toMatchObject({ state: 'paired', partner: { handle: 'ana' } });
    expect(await prisma.duoPair.count()).toBe(1);
  });

  it('players joining at the same instant each end up in exactly one pair', async () => {
    await start(on);
    const more = await Promise.all(['eve', 'fay', 'gus', 'hal'].map((n) => signIn(world, n)));
    const everyone = [ana, ben, cat, dan, ...more];
    // Each joins twice at once as well: a double tap must not put them in two pairs.
    await Promise.all(everyone.flatMap((p) => [duo(p, 'POST'), duo(p, 'POST')]));
    const pairs = await prisma.duoPair.findMany();
    const seen = pairs.flatMap((p) => [p.userA, p.userB]);
    expect(new Set(seen).size).toBe(seen.length);
    expect(pairs.length).toBe(4);
    expect(await prisma.duoEntry.count()).toBe(0);
  });
});
