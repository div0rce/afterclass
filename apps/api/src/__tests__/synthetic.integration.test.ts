// Load-test accounts (docs/TESTING.md "Synthetic accounts"): how they sign in, where that is refused,
// and that their plays reach the canvas and nothing else. The last test runs the socket load harness
// (scripts/load/socket-load.mjs) in its local mode against this app, as CI does at small N.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { platform as contracts } from '@quad/core';
import { runLoad, refuseTarget } from '../../../../scripts/load/socket-load.mjs';
import { ZONES, GAME_HOST, TENANT_ID, call, makeWorld, place, platformRepo, prisma, quad, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const SECRET = 'test-only-load-secret-at-least-32-characters';

let world: World;
let ana: Player;
let canvasId: string;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld({ syntheticSecret: SECRET });
  ana = await signIn(world, 'ana');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

function synthetic(name: string, host = GAME_HOST, secret = SECRET) {
  return world.app.inject({
    method: 'POST',
    url: '/api/v1/auth/synthetic',
    headers: { host, 'content-type': 'application/json', 'x-synthetic-secret': secret },
    payload: { name },
  });
}

async function syntheticPlayer(name: string): Promise<Player> {
  const res = await synthetic(name);
  expect(res.statusCode, res.body).toBe(200);
  const cookie = `ac_session=${res.cookies.find((c) => c.name === 'ac_session')?.value ?? ''}`;
  const user = await prisma.user.findFirstOrThrow({ where: { email: { startsWith: `${name}+` } }, select: { id: true, publicHandle: true } });
  return { cookie, userId: user.id, handle: user.publicHandle ?? '', email: '', confirm: { created: true, onboarded: false, next: null } };
}

describe('load-test sign-in', () => {
  it('is refused on every production host, even with the right secret', async () => {
    for (const host of ['quad.afterclass.lol', 'afterclass.lol', 'www.afterclass.lol']) {
      const res = await synthetic('bot-1', host);
      expect(res.statusCode, host).toBe(403);
    }
    expect(await prisma.user.count({ where: { isSynthetic: true } })).toBe(0);
  });

  it('needs the secret, a game host and a plain name', async () => {
    expect((await synthetic('bot-1', GAME_HOST, 'wrong')).statusCode).toBe(403);
    expect((await synthetic('bot-1', 'afterclass.localhost')).statusCode).toBe(404);
    expect((await synthetic('Bot 1')).statusCode).toBe(422);
    expect(await prisma.user.count({ where: { isSynthetic: true } })).toBe(0);
  });

  it('signs in a marked account at the host\'s university, the same one each time', async () => {
    const first = await syntheticPlayer('bot-1');
    const again = await syntheticPlayer('bot-1');
    expect(again.userId).toBe(first.userId);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: first.userId }, select: { isSynthetic: true, email: true, memberships: { select: { tenantId: true } } } });
    expect(user.isSynthetic).toBe(true);
    expect(user.email).toBe(`bot-1+${TENANT_ID}@synthetic.invalid`);
    expect(user.memberships.map((m) => m.tenantId)).toEqual([TENANT_ID]);
  });

  it('never turns a real account into a load-test one', async () => {
    await expect(quad.findOrCreateUserByEmail(ana.email, true)).rejects.toThrow();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).isSynthetic).toBe(false);
  });

  it('is off without a secret of at least 32 characters', async () => {
    await world.app.close();
    world = await makeWorld({ syntheticSecret: 'short' });
    expect((await synthetic('bot-1', GAME_HOST, 'short')).statusCode).toBe(404);
    expect((await synthetic('bot-1', 'quad.afterclass.lol', 'short')).statusCode).toBe(403);
  });
});

describe('a load-test account\'s plays', () => {
  it('reach the canvas and no score, ticket, achievement, board or count of players', async () => {
    const bot = await syntheticPlayer('bot-1');
    for (let x = 0; x < 3; x++) expect(await place(world, bot, x, 5)).toBe(201);
    expect(await place(world, ana, 0, 9)).toBe(201);

    // On the canvas, like anyone's.
    expect(await prisma.pixelEvent.count({ where: { actorUserId: bot.userId } })).toBe(3);
    // Nothing else: no tallies, tickets, achievements or notifications.
    expect(await prisma.gameDay.count({ where: { userId: bot.userId } })).toBe(0);
    expect(await prisma.activeDay.count({ where: { userId: bot.userId } })).toBe(0);
    expect(await prisma.gameParticipation.count({ where: { userId: bot.userId } })).toBe(0);
    expect(await prisma.ledgerEntry.count({ where: { userId: bot.userId } })).toBe(0);
    expect(await prisma.userAchievement.count({ where: { userId: bot.userId } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: bot.userId } })).toBe(0);
    // The real player's play counted as usual.
    expect(await prisma.gameDay.count({ where: { userId: ana.userId } })).toBe(1);
    expect(await prisma.activeDay.count({ where: { userId: ana.userId } })).toBe(1);
    expect(await prisma.userAchievement.count({ where: { userId: ana.userId } })).toBeGreaterThan(0);

    // Opening achievements settles nothing for it either.
    expect((await call(world, bot, 'GET', '/api/v1/achievements', undefined, { host: GAME_HOST })).status).toBe(200);
    expect(await prisma.userAchievement.count({ where: { userId: bot.userId } })).toBe(0);

    // A recount from the event log does not add its plays back.
    await platformRepo.scores.recountQuad(ZONES);
    expect(await prisma.gameDay.count({ where: { userId: bot.userId } })).toBe(0);

    // Even tallies written straight to the tables stay off the boards: the day tally (week boards,
    // guild scores) and the season tally (season and all-time boards).
    await prisma.gameDay.create({ data: { userId: bot.userId, gameId: 'quad', day: new Date(), tenantId: TENANT_ID, score: 99 } });
    await prisma.gameParticipation.create({ data: { userId: bot.userId, gameId: 'quad', instanceId: canvasId, tenantId: TENANT_ID, score: 99 } });
    // Its pixels on the canvas do not put it on "Still standing" either.
    for (const query of ['quad.placed&period=week', 'quad.placed&period=season', 'quad.placed&period=all', 'quad.standing&period=season']) {
      const board = await call<contracts.ScoresResponse>(world, ana, 'GET', `/api/v1/scores?board=${query}`, undefined, { host: GAME_HOST });
      expect(board.status, board.raw).toBe(200);
      expect(board.body.rows.map((r) => r.card?.handle), query).toEqual(['ana']);
    }

    // "x% of players" is a share of real players.
    expect(await platformRepo.progress.activePlayers(TENANT_ID)).toBe(1);

    // The staff Growth report counts real sign-ups only (docs/ANALYTICS.md §13).
    const signups = await platformRepo.growth.signups('2000-01-01', null);
    expect(signups.length).toBeGreaterThan(0);
    expect(await prisma.user.count({ where: { isSynthetic: false } })).toBe(signups.length);

    // A guild score counts only its real members' points.
    const guild = await prisma.guild.create({ data: { tenantId: TENANT_ID, slug: 'mixed', name: 'Mixed', tag: 'MIX', createdByUserId: ana.userId } });
    await prisma.guildMember.createMany({ data: [ana, bot].map((p) => ({ tenantId: TENANT_ID, guildId: guild.id, userId: p.userId })) });
    expect((await platformRepo.guilds.scores(TENANT_ID, 'quad', null, 10, 1000)).get(guild.id)).toEqual({ score: 1, active: 1 });

    // The staff's "players who took part" in an event counts real players; placements are placements.
    expect(await quad.game.participation(canvasId, new Date(0), new Date(Date.now() + 60_000))).toEqual({ placements: 4, players: 1 });

    // The term's archive: its pixels count, but it is not a participant or a top placer.
    await prisma.canvas.update({ where: { id: canvasId }, data: { status: 'archived' } });
    const archive = await world.app.inject({ method: 'GET', url: '/api/v1/archives/F26/stats', headers: { host: GAME_HOST } });
    expect(archive.statusCode, archive.body).toBe(200);
    const stats = archive.json() as { totalPlacements: number; participants: number; topPlacers: Array<{ handle: string }> };
    expect(stats.totalPlacements).toBe(4);
    expect(stats.participants).toBe(1);
    expect(stats.topPlacers.map((t) => t.handle)).toEqual(['ana']);
  });
});

describe('the live count', () => {
  /** Open the game and subscribe, as the page does; resolves once the server has counted it. */
  function openGame(port: number, cookie?: string): Promise<WebSocket> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/api/v1/canvas/current/ws`, { headers: { host: GAME_HOST, origin: `http://${GAME_HOST}`, ...(cookie ? { cookie } : {}) } });
    return new Promise((resolve, reject) => {
      socket.once('open', () => socket.send(JSON.stringify({ type: 'SubscribeCanvas', canvasId })));
      socket.on('message', (raw) => {
        if ((JSON.parse(raw.toString()) as { type: string }).type === 'CanvasSubscribed') resolve(socket);
      });
      socket.once('error', reject);
    });
  }

  it('counts real signed-in players once each, never load-test accounts or signed-out viewers', async () => {
    await world.app.listen({ port: 0, host: '127.0.0.1' });
    const address = world.app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const real = [ana, ...(await Promise.all(['ben', 'cyd', 'dee', 'eli'].map((n) => signIn(world, n))))];
    const bots = await Promise.all(['bot-1', 'bot-2', 'bot-3'].map((n) => syntheticPlayer(n)));
    // Four real players, ana in two tabs, three load-test accounts and two signed-out viewers.
    const sockets = await Promise.all([...real.slice(0, 4), ana, ...bots].map((p) => openGame(port, p.cookie)).concat([openGame(port), openGame(port)]));
    const quadLive = async (host: string) => {
      const res = await world.app.inject({ method: 'GET', url: '/api/v1/games/live', headers: { host } });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as contracts.LiveGamesResponse).games.find((g) => g.id === 'quad');
    };
    // Four real players are under Quad's minimum of five: no number, though the bots would make seven.
    expect((await quadLive(GAME_HOST))?.here).toBeNull();
    sockets.push(await openGame(port, real[4]?.cookie));
    await new Promise((r) => setTimeout(r, 5_100)); // past the read cache
    expect((await quadLive(GAME_HOST))?.here).toBe(5);
    expect((await quadLive('afterclass.localhost'))?.here).toBe(5);
    for (const socket of sockets) socket.close();
  }, 20_000);
});

describe('socket load harness', () => {
  it('refuses every target that is not local or staging', () => {
    for (const target of ['https://quad.afterclass.lol', 'https://afterclass.lol', 'https://example.com', 'ftp://quad.staging.afterclass.lol', 'nonsense']) {
      expect(refuseTarget(target), target).not.toBeNull();
    }
    for (const target of ['https://quad.staging.afterclass.lol', 'http://quad.afterclass.localhost:3001', 'http://127.0.0.1:3001']) {
      expect(refuseTarget(target), target).toBeNull();
    }
  });

  it('runs locally at small N: every socket subscribes, every play is delivered, nothing errors', async () => {
    await world.app.listen({ port: 0, host: '127.0.0.1' });
    const address = world.app.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const report = await runLoad({ target: `http://${GAME_HOST}:${port}`, clients: 5, rate: 10, durationSec: 2, secret: SECRET, local: true });

    expect(report.connect).toEqual({ subscribed: 5, successRate: 1 });
    expect(report.serverErrors).toBe(0);
    expect(report.errors.signIn).toBe(0);
    expect(report.placements.accepted).toBeGreaterThan(0);
    // Each accepted play reached all five sockets.
    expect(report.deltas.samples).toBe(report.placements.accepted * 5);
    expect(report.deltas.missing).toBe(0);
    expect(report.deltas.p99ms).not.toBeNull();
    expect(report.acks.samples).toBe(report.placements.accepted);
    expect(report.acks.p95ms).not.toBeNull();
    expect(report.memory.rssAfter).toBeGreaterThan(0);

    // The run left no trace on the boards or in the tallies.
    expect(await prisma.user.count({ where: { isSynthetic: true } })).toBe(5);
    expect(await prisma.gameDay.count({ where: { user: { isSynthetic: true } } })).toBe(0);
    expect(await prisma.ledgerEntry.count({ where: { user: { isSynthetic: true } } })).toBe(0);
  });
});
