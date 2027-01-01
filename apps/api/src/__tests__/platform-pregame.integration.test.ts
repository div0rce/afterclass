// The seven pregame games through the real app and database (docs/PARTY.md §6b): a switch each, one player's
// secrets kept off every other phone, a game played to its end by the clock, and a night of Snitch that
// outlives locked phones and the room's own closing time.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { call, makeWorld, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';
import { isRoom, stream, type RoomStream } from './party-stream.js';

const GAMES = ['readroom', 'due', 'snitch', 'firealarm', 'ontrial', 'wrongstop', 'noise'] as const;
const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'pregame-')), 'games.json');
const release = (...on: string[]): void => writeFileSync(gamesFile, JSON.stringify(Object.fromEntries(on.map((id) => [id, { enabled: true }]))));

let world: World;
let players: Player[] = [];
let code = '';
let streams: RoomStream[] = [];
const post = (p: Player, what: string, payload?: unknown) => call<{ room: party.RoomView; error?: { details?: { reason?: string } } }>(world, p, 'POST', `/api/v1/party/rooms/${code}/${what}`, payload);
const move = (p: Player, m: unknown) => post(p, 'move', { move: m });
const roomOf = async (p: Player): Promise<party.RoomView> => (await call<{ room: party.RoomView }>(world, p, 'GET', `/api/v1/party/rooms/${code}`)).body.room;
const viewOf = async <V>(p: Player): Promise<V> => (await roomOf(p)).game!.view as V;
const pass = async (ms: number): Promise<void> => {
  world.clock.now += ms;
  await world.app.runParty?.();
};

beforeEach(async () => {
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  release('party', ...GAMES);
  // The phones of the test before hang up as it ends, and the room may still be writing that down. Postgres then
  // picks one of the two to give up; when it is the emptying of the tables, they are emptied again.
  await reset().catch((err: unknown) => (/40P01/.test(String(err)) ? reset() : Promise.reject(err)));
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
  for (let i = 0; i < n; i += 1) players.push(await signIn(world, `pre${i}`));
  code = (await call<{ code: string }>(world, players[0]!, 'POST', '/api/v1/party/rooms')).body.code;
  for (const p of players.slice(1)) expect((await post(p, 'join')).status).toBe(200);
  await world.app.listen({ port: 0, host: '127.0.0.1' });
  const port = (world.app.server.address() as { port: number }).port;
  for (const p of players) streams.push(await stream(port, p, code));
}

describe('the pregame games', () => {
  it('are out of every room until each one has its own switch on', async () => {
    release('party');
    await sit(1);
    for (const id of GAMES) expect((await post(players[0]!, 'start', { game: id })).body.error?.details?.reason).toBe('unknown_game');
    release('party', 'ontrial');
    expect((await roomOf(players[0]!)).games.map((g) => g.id)).toEqual(['ontrial']);
  });

  it.each(GAMES)('%s starts for five, tells no phone an account id, refuses nonsense, and ends by its own clock', async (id) => {
    await sit(5);
    expect((await post(players[0]!, 'start', { game: id })).status).toBe(200);
    if (id === 'snitch') await move(players[0]!, { t: 'night', minutes: 30 });
    for (const s of streams) await s.next(isRoom((r) => r.game?.id === id));
    for (const p of players) {
      const seen = JSON.stringify(await roomOf(p));
      for (const other of players) expect(seen).not.toContain(other.userId);
    }
    for (const bad of [{}, { t: 'nope' }, { t: 'throw', to: 99 }, { t: 'vote', who: -1 }, { t: 'guess', x: 'here' }]) expect((await move(players[1]!, bad)).status).toBeGreaterThanOrEqual(400);
    // A long time at once, as after a server was down: the room catches up in one pass or a few.
    for (let i = 0; i < 40 && (await roomOf(players[0]!)).game; i += 1) await pass(20 * 60_000);
    const room = await roomOf(players[0]!);
    expect(room.game).toBeNull();
    expect(room.last).toMatchObject({ gameId: id });
    expect(room.last!.ending).toBeTruthy();
  }, 30_000);

  it('a place in Read the Room is told to nobody until every guess is in', async () => {
    await sit(3);
    await post(players[0]!, 'start', { game: 'readroom' });
    const { on } = await viewOf<party.read.ReadroomView>(players[0]!);
    const spot = players.find((p) => p.handle === on)!;
    const [a, b] = players.filter((p) => p !== spot) as [Player, Player];
    expect((await move(a, { t: 'place', x: 10 })).status).toBeGreaterThanOrEqual(400);
    await move(spot, { t: 'place', x: 73 });
    for (const p of [a, b]) expect(await viewOf(p)).toMatchObject({ phase: 'guess', spot: null, mine: null, drops: [] });
    await move(a, { t: 'guess', x: 70 });
    expect(await viewOf(b)).toMatchObject({ locked: [a.handle], drops: [], spot: null });
    await move(b, { t: 'guess', x: 5 });
    const shown = await viewOf<party.read.ReadroomView>(b);
    expect([shown.phase, shown.spot, shown.drops.find((d) => d.handle === a.handle)?.points]).toEqual(['show', 73, 3]);
  }, 30_000);

  it('the fuse in Fire Alarm is in nothing a phone is sent, its deadline included', async () => {
    await sit(3);
    await post(players[0]!, 'start', { game: 'firealarm' });
    await pass(party.fire.READY_MS);
    for (let i = 0; i < 8; i += 1) {
      await pass(1_000);
      for (const p of players) {
        const room = await roomOf(p);
        expect(JSON.stringify(room.game)).not.toMatch(/blows|heats|fuse|pulse/);
        expect(room.game!.deadline! - world.clock.now).toBeLessThanOrEqual(1_000);
        expect((room.game!.view as party.fire.FireView).endsAt).toBe(0);
      }
    }
  }, 30_000);

  it('only one phone has no beat in Noise Complaint, and no other phone can tell', async () => {
    await sit(4);
    await post(players[0]!, 'start', { game: 'noise' });
    const views = await Promise.all(players.map((p) => viewOf<party.beat.NoiseView>(p)));
    expect(views.filter((v) => v.you!.fake && v.you!.beat === null)).toHaveLength(1);
    for (const v of views) expect([v.faker, v.choices, v.reveal]).toEqual([null, null, null]);
  }, 30_000);

  it('a night of Snitch goes on with every phone locked, for longer than a quiet room stays open', async () => {
    await sit(5);
    await post(players[0]!, 'start', { game: 'snitch' });
    await move(players[0]!, { t: 'night', minutes: 240 });
    const first = await viewOf<party.secret.SnitchView>(players[1]!);
    streams.forEach((s) => s.close());
    for (let i = 0; i < 36; i += 1) {
      await pass(5 * 60_000);
      await world.app.runPartyTidy?.();
    }
    const room = await roomOf(players[1]!);
    const view = room.game!.view as party.secret.SnitchView;
    expect(3 * 60 * 60_000).toBeGreaterThan(party.IDLE_MS);
    expect(view.people).toEqual(players.map((p) => p.handle));
    expect(view.buzzes.length).toBeLessThan(first.buzzes.length);
    expect(view.you!.mission).not.toBeNull();
    expect((await post(players[2]!, 'leave')).status).toBe(200);
    expect((await viewOf<party.secret.SnitchView>(players[1]!)).people).not.toContain(players[2]!.handle);
  }, 60_000);
});
