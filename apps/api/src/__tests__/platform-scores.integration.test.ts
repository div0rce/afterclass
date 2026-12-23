// Scoreboards: every number here comes from pixels placed through the real API in the test, and
// every rule about who appears (scope, ties, blocks, removals, universities) is checked from the
// response a player would get.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform as contracts } from '@quad/core';
import { ZONES, GAME_HOST, TENANT_ID, befriend, call, makeWorld, outsider, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const DAY = 24 * 60 * 60 * 1000;

let world: World;
let canvasId: string;
let ana: Player;
let ben: Player;
let cat: Player;
let dan: Player;
let cell = 0;

async function start(rewards: unknown = {}): Promise<void> {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld({ rewards, sessionTtlSeconds: 90 * 24 * 3600 });
  [ana, ben, cat, dan] = await Promise.all(['ana', 'ben', 'cat', 'dan'].map((name) => signIn(world, name))) as [Player, Player, Player, Player];
  cell = 0;
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

/** Place `n` pixels on cells nobody has used yet in this test. */
async function placeMany(p: Player, n: number): Promise<void> {
  for (let i = 0; i < n; i++, cell++) expect(await place(world, p, cell % 20, Math.floor(cell / 20) % 20)).toBe(201);
}

type Opts = { scope?: string; period?: string; cursor?: string; limit?: number; university?: string; host?: string };

function read(p: Player | null, board: string, opts: Opts = {}) {
  const { host, ...rest } = opts;
  const qs = new URLSearchParams({ board, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, String(v)])) });
  return call<contracts.ScoresResponse>(world, p, 'GET', `/api/v1/scores?${qs.toString()}`, undefined, host ? { host } : {});
}

/** A board as [username, rank, score] rows. */
async function table(p: Player | null, board: string, opts: Opts = {}): Promise<Array<[string, number, number]>> {
  const res = await read(p, board, { host: GAME_HOST, ...opts });
  expect(res.status, res.raw).toBe(200);
  return res.body.rows.map((r) => [r.card?.handle ?? r.guild?.slug ?? '?', r.rank, r.score]);
}

describe('what each board counts', () => {
  it('matches the pixels placed in the test, placed and standing', async () => {
    await placeMany(ana, 3);
    await placeMany(ben, 2);
    await placeMany(cat, 1);
    for (const period of ['week', 'season', 'all']) {
      expect(await table(ana, 'quad.placed', { period }), period).toEqual([['ana', 1, 3], ['ben', 2, 2], ['cat', 3, 1]]);
    }
    expect(await table(ana, 'quad.standing')).toEqual([['ana', 1, 3], ['ben', 2, 2], ['cat', 3, 1]]);

    // Cat paints over two of ana's cells: placed counts go up, standing moves from one to the other.
    expect(await place(world, cat, 0, 0, 5)).toBe(201);
    expect(await place(world, cat, 1, 0, 5)).toBe(201);
    expect(await table(ana, 'quad.placed')).toEqual([['ana', 1, 3], ['cat', 1, 3], ['ben', 3, 2]]);
    expect(await table(ana, 'quad.standing')).toEqual([['cat', 1, 3], ['ben', 2, 2], ['ana', 3, 1]]);
    // Dan has not played: on no board, with no rank.
    const mine = await read(dan, 'quad.placed');
    expect(mine.body.you).toBeNull();
    expect(mine.body.total).toBe(3);
  });

  it('tells week, season and all time apart across a week boundary and a new canvas', async () => {
    await placeMany(ana, 2);
    await placeMany(ben, 1);
    world.clock.now += 7 * DAY;
    await placeMany(ana, 1);
    await placeMany(cat, 2);
    expect(await table(ana, 'quad.placed', { period: 'week' })).toEqual([['cat', 1, 2], ['ana', 2, 1]]);
    expect(await table(ana, 'quad.placed', { period: 'season' })).toEqual([['ana', 1, 3], ['cat', 2, 2], ['ben', 3, 1]]);

    // A new term opens: the season starts over, the week and all time carry on.
    await prisma.canvas.update({ where: { id: canvasId }, data: { status: 'archived' } });
    await prisma.canvas.create({ data: { tenantId: TENANT_ID, termLabel: 'S27', status: 'active', width: 20, height: 20 } });
    await placeMany(ben, 4);
    expect(await table(ana, 'quad.placed', { period: 'season' })).toEqual([['ben', 1, 4]]);
    expect(await table(ana, 'quad.placed', { period: 'week' })).toEqual([['ben', 1, 4], ['cat', 2, 2], ['ana', 3, 1]]);
    expect(await table(ana, 'quad.placed', { period: 'all' })).toEqual([['ben', 1, 5], ['ana', 2, 3], ['cat', 3, 2]]);
    expect(await table(ana, 'quad.standing')).toEqual([['ben', 1, 4]]);
  });

  it('ranks achievement points and invites from what is stored', async () => {
    await placeMany(ana, 1); // first pixel (5) + original canvas (25)
    await befriend(world, ben, cat); // first friend (5) each
    expect(await table(dan, 'points')).toEqual([['ana', 1, 30], ['ben', 2, 5], ['cat', 2, 5]]);
    const page = await call<contracts.AchievementsResponse>(world, ana, 'GET', '/api/v1/achievements');
    expect(page.body.points).toBe(30);

    const invited = [await outsider('guest_a'), await outsider('guest_b'), await outsider('guest_c')];
    await prisma.platformReferral.createMany({
      data: [
        { referrerUserId: ben.userId, referredUserId: invited[0] as string, status: 'qualified' },
        { referrerUserId: ben.userId, referredUserId: invited[1] as string, status: 'qualified' },
        { referrerUserId: cat.userId, referredUserId: invited[2] as string, status: 'pending' },
      ],
    });
    // An invite counts once the invited player qualified; a pending one does not.
    expect(await table(dan, 'invites')).toEqual([['ben', 1, 2]]);
  });

  it('cannot be moved by anything a client sends', async () => {
    const res = await call(world, ana, 'POST', '/api/v1/canvas/current/pixels', { at: { x: 5, y: 5 }, color: 3, score: 999, userId: ben.userId }, { host: GAME_HOST, 'idempotency-key': 'cheat-1' });
    expect(res.status).toBe(201);
    expect(await table(ana, 'quad.placed')).toEqual([['ana', 1, 1]]);
    // There is no way to write a score: the scores address only reads.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      expect((await call(world, ana, method, '/api/v1/scores?board=quad.placed', { score: 999 })).status).toBe(404);
    }
  });
});

describe('ranking and paging', () => {
  it('gives a tie the same rank, skips the next and orders the tie by username', async () => {
    await placeMany(dan, 3);
    await placeMany(ben, 2);
    await placeMany(ana, 2);
    await placeMany(cat, 1);
    expect(await table(cat, 'quad.placed')).toEqual([['dan', 1, 3], ['ana', 2, 2], ['ben', 2, 2], ['cat', 4, 1]]);
  });

  it('pages through every row exactly once and always says where you are', async () => {
    const more = await Promise.all(['eve', 'fay', 'gus'].map((name) => signIn(world, name)));
    const players = [ana, ben, cat, dan, ...more];
    for (const [i, p] of players.entries()) await placeMany(p, 7 - Math.floor(i / 2));
    const gus = players.at(-1) as Player;
    const seen: Array<[string, number]> = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const res = await read(gus, 'quad.placed', { limit: 3, ...(cursor ? { cursor } : {}) });
      expect(res.status).toBe(200);
      expect(res.body.rows.length).toBeLessThanOrEqual(3);
      expect(res.body.total).toBe(7);
      // Gus is last: off every page but the final one, and told his rank on all of them.
      expect(res.body.you).toMatchObject({ rank: 7, score: 4, card: { handle: 'gus' } });
      seen.push(...res.body.rows.map((r): [string, number] => [r.card?.handle ?? '?', r.rank]));
      cursor = res.body.nextCursor ?? undefined;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual([['ana', 1], ['ben', 1], ['cat', 3], ['dan', 3], ['eve', 5], ['fay', 5], ['gus', 7]]);

    expect((await read(ana, 'quad.placed', { cursor: 'not-a-cursor' })).status).toBe(422);
    expect((await read(ana, 'quad.placed', { limit: 1000 })).body.rows.length).toBe(7);
  });

  it('refuses a board, scope or period that does not exist', async () => {
    expect((await read(ana, 'nope')).status).toBe(404);
    expect((await call(world, ana, 'GET', '/api/v1/scores')).status).toBe(404);
    expect((await read(ana, 'quad.standing', { period: 'week' })).status).toBe(422);
    expect((await read(ana, 'quad.placed', { period: 'today' })).status).toBe(422);
    expect((await read(ana, 'quad.placed', { scope: 'world' })).status).toBe(422);
    expect((await read(ana, 'guilds', { scope: 'friends' })).status).toBe(422);
  });

  it('lists the boards with their periods, scopes and game', async () => {
    const res = await call<contracts.ScoreBoardsResponse>(world, null, 'GET', '/api/v1/scores/boards');
    expect(res.status).toBe(200);
    expect(res.body.boards.map((b) => b.id)).toEqual(['quad.placed', 'quad.standing', 'points', 'invites', 'guilds']);
    expect(res.body.boards[0]).toMatchObject({ name: 'Pixels placed', unit: 'pixels', kind: 'players', game: { id: 'quad', name: 'QUAD' }, periods: ['week', 'season', 'all'], scopes: ['university', 'friends', 'guild'], public: true });
    expect(res.body.boards.find((b) => b.id === 'points')).toMatchObject({ periods: ['all'], public: false });
    expect(res.body.boards.find((b) => b.id === 'points')?.game).toBeUndefined();
    expect(res.body.boards.find((b) => b.id === 'guilds')).toMatchObject({ kind: 'guilds', periods: ['week'], scopes: ['university'] });
  });
});

describe('who appears', () => {
  beforeEach(async () => {
    await placeMany(ana, 4);
    await placeMany(ben, 3);
    await placeMany(cat, 2);
    await placeMany(dan, 1);
  });

  it('friends scope is you and your friends, ranked among yourselves', async () => {
    await befriend(world, ana, cat);
    expect(await table(ana, 'quad.placed', { scope: 'friends' })).toEqual([['ana', 1, 4], ['cat', 2, 2]]);
    expect(await table(cat, 'quad.placed', { scope: 'friends' })).toEqual([['ana', 1, 4], ['cat', 2, 2]]);
    // Ben has no friends yet: a board of one.
    expect(await table(ben, 'quad.placed', { scope: 'friends' })).toEqual([['ben', 1, 3]]);
    expect((await read(cat, 'quad.placed', { scope: 'friends' })).body.you).toMatchObject({ rank: 2, score: 2 });
  });

  it('guild scope is the members of your guild, and needs you to be in one', async () => {
    expect((await call(world, ben, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' })).status).toBe(201);
    expect((await call(world, dan, 'POST', '/api/v1/guilds/night-owls/join')).status).toBe(200);
    expect(await table(dan, 'quad.placed', { scope: 'guild' })).toEqual([['ben', 1, 3], ['dan', 2, 1]]);
    expect((await read(ana, 'quad.placed', { scope: 'guild' })).status).toBe(404);
  });

  it("never shows another university's players", async () => {
    const other = await outsider('visitor');
    const theirCanvas = await prisma.canvas.create({ data: { tenantId: 'ten_other', termLabel: 'F26', status: 'active', width: 20, height: 20 } });
    await platformRepo.progress.played({ tenantId: 'ten_other', userId: other, gameId: 'quad', instanceId: theirCanvas.id, score: 50, now: new Date(world.clock.now), localDay: new Date(world.clock.now).toISOString().slice(0, 10) });
    await prisma.userAchievement.create({ data: { userId: other, achievementId: 'quad.thousand' } });
    await prisma.platformReferral.create({ data: { referrerUserId: other, referredUserId: dan.userId, status: 'qualified' } });
    for (const period of ['week', 'season', 'all']) {
      expect((await table(ana, 'quad.placed', { period })).map((r) => r[0]), period).toEqual(['ana', 'ben', 'cat', 'dan']);
    }
    expect((await table(ana, 'points')).map((r) => r[0])).not.toContain('visitor');
    expect(await table(ana, 'invites')).toEqual([]);
    // Even a row that claims our university for their id is not shown: they are not a member here.
    await prisma.gameDay.updateMany({ where: { userId: other }, data: { tenantId: TENANT_ID } });
    expect((await table(ana, 'quad.placed', { period: 'week' })).map((r) => r[0])).toEqual(['ana', 'ben', 'cat', 'dan']);
  });

  it('leaves out suspended members and accounts with no username, and closes the gap', async () => {
    await prisma.membership.updateMany({ where: { userId: ben.userId }, data: { status: 'suspended' } });
    await prisma.user.update({ where: { id: cat.userId }, data: { publicHandle: null, handleKey: null } });
    expect(await table(ana, 'quad.placed')).toEqual([['ana', 1, 4], ['dan', 2, 1]]);
    expect(await table(ana, 'quad.standing')).toEqual([['ana', 1, 4], ['dan', 2, 1]]);
  });

  it('hides a blocked pair from each other only, with ranks as everyone else sees them', async () => {
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/ben')).status).toBe(200);
    expect(await table(ana, 'quad.placed')).toEqual([['ana', 1, 4], ['cat', 3, 2], ['dan', 4, 1]]);
    expect(await table(ben, 'quad.placed')).toEqual([['ben', 2, 3], ['cat', 3, 2], ['dan', 4, 1]]);
    expect(await table(cat, 'quad.placed')).toEqual([['ana', 1, 4], ['ben', 2, 3], ['cat', 3, 2], ['dan', 4, 1]]);
    expect((await read(ben, 'quad.placed')).body.you).toMatchObject({ rank: 2, score: 3 });
  });

  it('takes a removed player off the board and out of the ranks, and lifting brings their real numbers back', async () => {
    await promote(dan, 'moderator');
    const url = '/api/v1/staff/scores/exclusions/ben';
    // Players and visitors cannot remove anyone; staff must say why and name a real board and player.
    expect((await call(world, ana, 'PUT', url, { reason: 'because' })).status).toBe(403);
    expect((await call(world, ana, 'DELETE', url, { reason: 'because' })).status).toBe(403);
    expect((await call(world, null, 'PUT', url, { reason: 'because' })).status).toBe(401);
    expect((await call(world, dan, 'PUT', url, {})).status).toBe(422);
    expect((await call(world, dan, 'PUT', url, { board: 'nope', reason: 'botting' })).status).toBe(422);
    expect((await call(world, dan, 'PUT', '/api/v1/staff/scores/exclusions/nobody', { reason: 'botting' })).status).toBe(404);
    expect((await call(world, dan, 'DELETE', url, { reason: 'mistake' })).status).toBe(404);
    expect(await table(ana, 'quad.placed')).toEqual([['ana', 1, 4], ['ben', 2, 3], ['cat', 3, 2], ['dan', 4, 1]]);

    // Off one board: gone from it, everyone below moves up, the other boards are untouched.
    expect((await call(world, dan, 'PUT', url, { board: 'quad.placed', reason: 'botting' })).body).toEqual({ excluded: true, board: 'quad.placed' });
    expect((await call(world, dan, 'PUT', url, { board: 'quad.placed', reason: 'botting again' })).status).toBe(200);
    expect(await prisma.leaderboardExclusion.count({ where: { userId: ben.userId } })).toBe(1);
    expect(await table(ana, 'quad.placed')).toEqual([['ana', 1, 4], ['cat', 2, 2], ['dan', 3, 1]]);
    const bens = await read(ben, 'quad.placed');
    expect(bens.body.you).toBeNull();
    expect(bens.body.total).toBe(3);
    expect((await table(ana, 'quad.standing')).map((r) => r[0])).toEqual(['ana', 'ben', 'cat', 'dan']);

    // Off every board.
    expect((await call(world, dan, 'PUT', url, { reason: 'botting everywhere' })).body).toEqual({ excluded: true, board: '*' });
    expect((await table(ana, 'quad.standing')).map((r) => r[0])).toEqual(['ana', 'cat', 'dan']);
    expect((await table(ana, 'points')).map((r) => r[0])).not.toContain('ben');

    // Lifting both puts ben back exactly where his pixels put him, and keeps the record of it.
    expect((await call(world, dan, 'DELETE', url, { reason: 'appeal upheld' })).body).toEqual({ excluded: false, board: '*' });
    expect((await call(world, dan, 'DELETE', url, { board: 'quad.placed', reason: 'appeal upheld' })).status).toBe(200);
    expect(await table(ana, 'quad.placed')).toEqual([['ana', 1, 4], ['ben', 2, 3], ['cat', 3, 2], ['dan', 4, 1]]);
    expect((await read(ben, 'quad.placed')).body.you).toMatchObject({ rank: 2, score: 3 });
    const record = await prisma.leaderboardExclusion.findMany({ where: { userId: ben.userId }, select: { reason: true, liftReason: true, liftedByUserId: true, liftedAt: true } });
    expect(record.length).toBe(2);
    expect(record.every((r) => r.liftedAt !== null && r.liftReason === 'appeal upheld' && r.liftedByUserId === dan.userId)).toBe(true);
  });

  it('lets a visitor read the university scope of game boards and nothing else', async () => {
    const onGame = await read(null, 'quad.placed', { host: GAME_HOST });
    expect(onGame.status).toBe(200);
    expect(onGame.body.rows.map((r) => [r.card?.handle, r.rank, r.score])).toEqual([['ana', 1, 4], ['ben', 2, 3], ['cat', 3, 2], ['dan', 4, 1]]);
    expect(onGame.body.you).toBeNull();
    expect((await read(null, 'quad.standing', { host: GAME_HOST })).status).toBe(200);

    // The platform host has no university of its own: a visitor names one.
    expect((await read(null, 'quad.placed')).status).toBe(422);
    expect((await read(null, 'quad.placed', { university: 'nowhere' })).status).toBe(422);
    expect((await read(null, 'quad.placed', { university: 'rutgers' })).body.rows.length).toBe(4);

    for (const scope of ['friends', 'guild']) expect((await read(null, 'quad.placed', { host: GAME_HOST, scope })).status, scope).toBe(401);
    for (const board of ['points', 'invites', 'guilds']) expect((await read(null, board, { host: GAME_HOST })).status, board).toBe(401);
    // A signed-in player always reads their own university, whatever they name.
    expect((await read(ana, 'quad.placed', { university: 'nowhere' })).body.rows.length).toBe(4);
  });

  it('never carries an email address', async () => {
    await befriend(world, ana, ben);
    for (const res of [
      await read(ana, 'quad.placed'), await read(ana, 'quad.placed', { scope: 'friends' }), await read(ana, 'quad.standing'), await read(ana, 'points'),
      await read(null, 'quad.placed', { host: GAME_HOST }), await call(world, null, 'GET', '/api/v1/scores/boards'),
    ]) {
      expect(res.status).toBe(200);
      expect(res.raw).not.toContain('@');
      expect(res.raw).not.toContain('rutgers.edu');
    }
  });
});

describe('the guild board', () => {
  it('ranks by the best scorers, each capped, so a big guild of low scorers does not beat a small active one', async () => {
    await start({ guild: { createCost: 0, scoreTop: 2, scoreMemberCap: 3 } });
    const eve = await signIn(world, 'eve');
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'Big Crowd', tag: 'BIG' })).status).toBe(201);
    for (const p of [ben, cat, dan]) expect((await call(world, p, 'POST', '/api/v1/guilds/big-crowd/join')).status).toBe(200);
    expect((await call(world, eve, 'POST', '/api/v1/guilds', { name: 'Solo Act', tag: 'SOLO' })).status).toBe(201);
    // Four members with one pixel each: only the best two count (2). One member with five: capped at 3.
    for (const p of [ana, ben, cat, dan]) await placeMany(p, 1);
    await placeMany(eve, 5);

    const res = await read(ana, 'guilds');
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r) => [r.guild?.slug, r.guild?.members, r.rank, r.score])).toEqual([['solo-act', 1, 1, 3], ['big-crowd', 4, 2, 2]]);
    expect(res.body.rows[0]?.guild).toMatchObject({ name: 'Solo Act', tag: 'SOLO', emblem: { shape: 'shield' } });
    expect(res.body.you).toMatchObject({ rank: 2, score: 2, guild: { slug: 'big-crowd' } });
    expect(res.raw).not.toContain('@');

    // A suspended guild is out of sight.
    await prisma.guild.updateMany({ where: { slug: 'solo-act' }, data: { status: 'suspended' } });
    expect((await read(ana, 'guilds')).body.rows.map((r) => [r.guild?.slug, r.rank])).toEqual([['big-crowd', 1]]);
  });
});

describe('recounting', () => {
  it('rebuilds a corrupted tally from the event log', async () => {
    await placeMany(ana, 3);
    await placeMany(ben, 2);
    expect(await platformRepo.scores.recountQuad(ZONES)).toEqual({ days: 0, seasons: 0 });

    // A day score inflated, a day that never happened, and a season total wiped.
    // Both day tallies: the UTC one, and the campus one the week board reads.
    await prisma.gameDay.updateMany({ where: { userId: ana.userId }, data: { score: 99 } });
    await prisma.campusDay.updateMany({ where: { userId: ana.userId }, data: { score: 99 } });
    const never = { userId: cat.userId, gameId: 'quad', day: new Date('2020-01-01'), tenantId: TENANT_ID, score: 500 };
    await prisma.gameDay.create({ data: never });
    await prisma.campusDay.create({ data: never });
    await prisma.gameParticipation.updateMany({ where: { userId: ben.userId }, data: { score: 0 } });
    expect(await table(dan, 'quad.placed', { period: 'week' })).toEqual([['ana', 1, 99], ['ben', 2, 2]]);
    expect((await table(dan, 'quad.placed', { period: 'all' })).map((r) => r[0])).toEqual(['ana']);

    expect(await platformRepo.scores.recountQuad(ZONES)).toEqual({ days: 4, seasons: 1 });
    for (const period of ['week', 'season', 'all']) {
      expect(await table(dan, 'quad.placed', { period }), period).toEqual([['ana', 1, 3], ['ben', 2, 2]]);
    }
    expect(await prisma.gameDay.count({ where: { userId: cat.userId } })).toBe(0);
    expect(await prisma.campusDay.count({ where: { userId: cat.userId } })).toBe(0);
    expect(await platformRepo.scores.recountQuad(ZONES)).toEqual({ days: 0, seasons: 0 });
  });
});
