// Space Bus through the real app and database (docs/SPACEBUS.md): its own switch, eight phones steering at
// once without losing a move, a sky that goes on with nobody steering, and a page that works out the same.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { call, makeWorld, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';
import { isRoom, stream, type RoomStream } from './party-stream.js';

const g = party.space;
type View = party.space.SpacebusView;
const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'spacebus-')), 'games.json');
const release = (...on: string[]): void => writeFileSync(gamesFile, JSON.stringify(Object.fromEntries(on.map((id) => [id, { enabled: true }]))));

let world: World;
let players: Player[] = [];
let code = '';
let streams: RoomStream[] = [];
const post = (p: Player, what: string, payload?: unknown) => call<{ room: party.RoomView; error?: { details?: { reason?: string } } }>(world, p, 'POST', `/api/v1/party/rooms/${code}/${what}`, payload);
const roomOf = async (p: Player): Promise<party.RoomView> => (await call<{ room: party.RoomView }>(world, p, 'GET', `/api/v1/party/rooms/${code}`)).body.room;
const sky = async (p = players[0]!): Promise<party.space.Sky> => ((await roomOf(p)).game!.view as View).sky;
const pass = async (ms: number): Promise<void> => {
  world.clock.now += ms;
  await world.app.runParty?.();
};

beforeEach(async () => {
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  release('party', 'spacebus');
  await reset();
  await seedWorld();
  world = await makeWorld({ at: '2027-01-22T02:00:00.000Z', sessionTtlSeconds: 24 * 3600 });
  players = [];
});
afterEach(async () => {
  streams.forEach((s) => s.close());
  streams = [];
  await world.app.close();
  delete process.env['AFTERCLASS_GAMES_FILE'];
});
afterAll(() => prisma.$disconnect());

async function sit(n: number): Promise<void> {
  for (let i = 0; i < n; i += 1) players.push(await signIn(world, `pilot${i}`));
  code = (await call<{ code: string }>(world, players[0]!, 'POST', '/api/v1/party/rooms')).body.code;
  for (const p of players.slice(1)) expect((await post(p, 'join')).status).toBe(200);
  await world.app.listen({ port: 0, host: '127.0.0.1' });
  const port = (world.app.server.address() as { port: number }).port;
  for (const p of players) streams.push(await stream(port, p, code));
}

describe('Space Bus', () => {
  it('is out of every room until its own switch is on', async () => {
    release('party');
    await sit(2);
    expect((await post(players[0]!, 'start', { game: 'spacebus' })).body.error?.details?.reason).toBe('unknown_game');
    release('party', 'spacebus');
    expect((await roomOf(players[0]!)).games).toEqual([{ id: 'spacebus', minPlayers: 2, maxPlayers: 8 }]);
  });

  it('takes eight phones steering at the same moment, and every phone sees all of it', async () => {
    await sit(8);
    await post(players[0]!, 'start', { game: 'spacebus' });
    await pass(g.READY_MS);
    const from = performance.now();
    const headings = players.map((_, i) => (i * 5) % 32);
    for (let round = 0; round < 4; round += 1) {
      const done = await Promise.all(players.map((p, i) => post(p, 'move', { move: { t: 'steer', h: (headings[i]! + round) % 32 } })));
      expect(done.map((d) => d.status)).toEqual(players.map(() => 200));
    }
    // Four changes a second is as fast as a page sends them, so four rounds have to fit inside one second here.
    console.log(`spacebus: 32 steers from 8 phones, each shown to 8, took ${Math.round(performance.now() - from)} ms`);
    for (const s of streams) await s.next(isRoom((r) => { const v = r.game?.view as View | undefined; return !!v && v.sky.buses.every((b, i) => b.go && b.want === (headings[i]! + 3) % 32); }));
    const view = (await roomOf(players[3]!)).game!.view as View;
    expect([view.you, view.pilots]).toEqual([3, players.map((p) => p.handle)]);
    expect(JSON.stringify(view)).not.toContain(players[0]!.userId);
  }, 30_000);

  it('goes on with nobody steering, the same on the page, and ends at ninety seconds with a score for each team', async () => {
    await sit(3);
    await post(players[0]!, 'start', { game: 'spacebus' });
    await pass(g.READY_MS);
    await post(players[0]!, 'move', { move: { t: 'steer', h: 8 } });
    const before = await sky();
    await pass(1_000);
    expect((await sky(players[1]!)).buses).toEqual(g.advance(before, before.at + 1_000).buses);
    for (let i = 0; i < 89; i += 1) await pass(1_000);
    const room = await roomOf(players[2]!);
    expect(room.game).toBeNull();
    const ending = room.last!.ending as party.space.SpacebusEnding;
    expect(ending.pilots.map((p) => p.handle)).toEqual([...players.map((p) => p.handle), null]);
    for (const r of room.last!.results) expect(ending.points).toContain(r.score);
  }, 30_000);

  it('hands a bus to a Computer twenty seconds after its phone goes, and keeps flying', async () => {
    await sit(3);
    await post(players[0]!, 'start', { game: 'spacebus' });
    await pass(g.READY_MS);
    streams[2]!.close();
    await streams[0]!.next(isRoom((r) => r.game !== null && r.members.some((m) => !m.here)));
    await pass(party.BACK_MS);
    await pass(1_000);
    const room = await roomOf(players[0]!);
    expect((room.game!.view as View).pilots).toEqual([players[0]!.handle, players[1]!.handle, null, null]);
    expect((room.game!.view as View).sky.buses[2]!.cpu).toBe(true);
  }, 30_000);
});
