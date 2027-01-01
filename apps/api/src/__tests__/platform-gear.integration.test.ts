// Upgrades in a solo game (ADR-0060, docs/RUNS.md §8), over the real routes and tables, with Last Bus: a
// kit run pays what the server worked out, once; upgrades cost what they say; the kit a run is replayed
// with is the one it was dealt; and none of it touches a board, today's five or anybody's feed.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus, runs, type platform } from '@quad/core';
import { call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, TENANT_ID, type Player, type World } from './harness.js';

const gamesFile = join(mkdtempSync(join(tmpdir(), 'gear-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ bus: { enabled: true }, deadline: { enabled: true } }));

let world: World;
let ana: Player;
const home = async (p: Player): Promise<runs.RunHome> => (await call<runs.RunHome>(world, p, 'GET', '/api/v1/runs/bus')).body;
const deal = (p: Player, body: unknown = { kind: 'kit' }) => call<runs.RunDeal>(world, p, 'POST', '/api/v1/runs/bus', body);
const send = (p: Player, id: string, log: unknown) => call<runs.RunDone>(world, p, 'POST', `/api/v1/runs/bus/${id}`, { log });
const buy = (p: Player | null, item: unknown, game = 'bus') => call<runs.GearResponse & { error?: { details?: unknown } }>(world, p, 'POST', `/api/v1/runs/${game}/gear`, { item });
/** Play the run that was dealt, with the kit it was dealt. */
async function play(p: Player, d: runs.RunDeal): Promise<{ done: runs.RunDone; state: bus.State; log: runs.Log }> {
  const { log, state } = bus.botRun(d.seed, 24, d.kind === 'kit' ? d.kit : undefined);
  world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
  const out = await send(p, d.id, log);
  expect(out.status).toBe(200);
  return { done: out.body, state, log };
}
const rich = (p: Player, earned: number) => prisma.soloProgress.upsert({ where: { userId_game: { userId: p.userId, game: 'bus' } }, update: { earned }, create: { userId: p.userId, game: 'bus', earned } });

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: '2026-11-04T17:00:00Z', sessionTtlSeconds: 90 * 86_400 });
  ana = await signIn(world, 'ana');
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
});
afterEach(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  await world.app.close();
});
afterAll(() => prisma.$disconnect());

describe('a kit run', () => {
  it('pays what the server worked out, once, and remembers how far it got', async () => {
    expect((await home(ana)).gear).toEqual({ coins: 0, kit: {}, reach: 0 });
    const { body } = await deal(ana);
    expect(body).toMatchObject({ kind: 'kit', kit: {} });
    const { done, state, log } = await play(ana, body);
    expect(state.caught).toBeGreaterThan(0);
    expect(done).toEqual({ score: state.banked, before: null, place: null, of: 0, earned: bus.earned(state), gear: { coins: bus.earned(state), kit: {}, reach: state.caught } });
    expect((await send(ana, body.id, log)).status).toBe(409);
    expect((await home(ana)).gear).toEqual(done.gear);
  });

  it('pays once when it is sent twice at the same moment', async () => {
    const { body } = await deal(ana);
    const { log, state } = bus.botRun(body.seed, 24, {});
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    expect((await Promise.all([send(ana, body.id, log), send(ana, body.id, log)])).map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await home(ana)).gear?.coins).toBe(bus.earned(state));
  });

  it('is on no board, in no top five and in nobody’s feed', async () => {
    await play(ana, (await deal(ana)).body);
    expect(await home(ana)).toMatchObject({ best: null, today: null, top: [] });
    expect((await call<platform.ScoresResponse>(world, ana, 'GET', '/api/v1/scores?board=bus.best&period=all')).body.rows).toEqual([]);
    expect(await prisma.moment.count()).toBe(0);
    // It is still a play: the streak and the games played count it.
    expect((await platformRepo.progress.gamesPlayed(ana.userId)).map((g) => g.gameId)).toEqual(['bus']);
  });

  it('is replayed with the kit it was dealt, whatever was bought since', async () => {
    await rich(ana, 100_000);
    await buy(ana, 'shoes');
    const { body } = await deal(ana);
    expect(body.kit).toEqual({ shoes: 1 });
    for (let i = 0; i < 4; i += 1) expect((await buy(ana, 'shoes')).status).toBe(200);
    const { done, state } = await play(ana, body);
    expect(done.score).toBe(state.banked);
    expect((await deal(ana)).body.kit).toEqual({ shoes: 5 });
  });
});

describe('a plain run', () => {
  it('is the same for a whole campus on one day, brings nothing and earns nothing', async () => {
    await rich(ana, 500);
    await buy(ana, 'arms');
    const before = (await home(ana)).gear;
    const ben = await signIn(world, 'ben');
    const [hers, his] = [(await deal(ana, {})).body, (await deal(ben, { kind: 'plain' })).body];
    expect(hers).toMatchObject({ kind: 'plain', kit: {}, seed: his.seed });
    const { done } = await play(ana, hers);
    expect(done).toMatchObject({ place: 1, of: 1 });
    expect(done).not.toHaveProperty('earned');
    expect((await home(ana)).gear).toEqual(before);
    world.clock.now += 86_400_000;
    expect((await deal(ana, {})).body.seed).not.toBe(hers.seed);
  });
  it('is measured against runs by the same rules, not against a score the old ones gave', async () => {
    await prisma.soloRun.create({ data: { tenantId: TENANT_ID, userId: ana.userId, game: 'bus', seed: 1n, version: bus.RULES.version - 1, beganAt: new Date(world.clock.now - 86_400_000), endedAt: new Date(world.clock.now - 86_400_000), day: '2026-01-01', score: 999_999 } });
    expect((await home(ana)).best).toBeNull();
    const { done } = await play(ana, (await deal(ana, {})).body);
    expect(done.before).toBeNull();
    expect((await home(ana)).best).toBe(done.score);
  });
  it('is the only kind a game without a shop has', async () => {
    expect((await deal(ana, { kind: 'golden' })).status).toBe(400);
    expect((await buy(ana, 'arms', 'deadline')).status).toBe(404);
  });
});

describe('an upgrade', () => {
  it('costs what it says, one level at a time, and never more than there is', async () => {
    const [first, second] = bus.SHOP[0]?.costs as [number, number];
    expect(await buy(ana, 'arms')).toMatchObject({ status: 409, body: { error: { details: { reason: 'short' } } } });
    await rich(ana, first + second - 1);
    expect(await buy(ana, 'arms')).toMatchObject({ status: 200, body: { gear: { coins: second - 1, kit: { arms: 1 } } } });
    expect((await buy(ana, 'arms')).status).toBe(409);
    expect((await home(ana)).gear).toMatchObject({ coins: second - 1, kit: { arms: 1 } });
  });
  it('is paid for once when two are asked for at the same moment', async () => {
    await rich(ana, bus.SHOP[0]?.costs[0] as number);
    expect((await Promise.all([buy(ana, 'arms'), buy(ana, 'arms'), buy(ana, 'arms')])).map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await home(ana)).gear).toEqual({ coins: 0, kit: { arms: 1 }, reach: 0 });
  });
  it('runs out, and nothing else is for sale', async () => {
    await rich(ana, 100_000);
    for (let i = 0; i < 5; i += 1) expect((await buy(ana, 'arms')).status).toBe(200);
    expect(await buy(ana, 'arms')).toMatchObject({ status: 409, body: { error: { details: { reason: 'full' } } } });
    for (const odd of ['wings', 'constructor', 7, null, { id: 'arms' }]) expect((await buy(ana, odd)).status, JSON.stringify(odd)).toBe(400);
  });
  it('needs an account and an open game', async () => {
    expect((await buy(null, 'arms')).status).toBe(401);
    await rich(ana, 1000);
    delete process.env['AFTERCLASS_GAMES_FILE'];
    expect((await buy(ana, 'arms')).status).toBe(404);
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    expect((await home(ana)).gear).toMatchObject({ coins: 1000, kit: {} });
  });
  it('goes with the account', async () => {
    await rich(ana, 10);
    await prisma.user.delete({ where: { id: ana.userId } });
    expect(await prisma.soloProgress.count()).toBe(0);
  });
});
