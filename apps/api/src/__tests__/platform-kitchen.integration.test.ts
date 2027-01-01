// Order Up through the real app and database (docs/KITCHEN.md): its own switch, food crossing between two
// phones over their live streams and never being on both, an order no other phone is sent, and a phone that
// drops: what is thrown at it comes back, it has twenty seconds, and then the kitchen closes up without it.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { call, makeWorld, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';
import { isRoom, stream, type RoomStream } from './party-stream.js';

const k = party.orderUp;
type KitchenView = party.orderUp.KitchenView;
const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'kitchen-')), 'games.json');
const release = (games: Record<string, { enabled: boolean }>): void => writeFileSync(gamesFile, JSON.stringify(games));

let world: World;
let players: Player[];
let code: string;
let streams: RoomStream[] = [];

const post = (p: Player, what: string, payload?: unknown) => call<{ room: party.RoomView; error?: { details?: { reason?: string } } }>(world, p, 'POST', `/api/v1/party/rooms/${code}/${what}`, payload);
const roomOf = async (p: Player): Promise<party.RoomView> => (await call<{ room: party.RoomView }>(world, p, 'GET', `/api/v1/party/rooms/${code}`)).body.room;
const phone = async (p: Player): Promise<NonNullable<KitchenView['you']>> => ((await roomOf(p)).game!.view as KitchenView).you!;
const move = (p: Player, m: party.orderUp.KitchenMove) => post(p, 'move', { move: m });
const held = (v: NonNullable<KitchenView['you']>): number[] => [...v.counter, ...v.tool, ...v.plate].map((f) => f.id);

beforeEach(async () => {
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  release({ party: { enabled: true }, kitchen: { enabled: true } });
  await reset();
  await seedWorld();
  world = await makeWorld({ at: '2027-01-22T02:00:00.000Z', sessionTtlSeconds: 24 * 3600 });
  players = [];
  for (const name of ['ana', 'ben', 'cat']) players.push(await signIn(world, name));
  code = (await call<{ code: string }>(world, players[0]!, 'POST', '/api/v1/party/rooms')).body.code;
  for (const p of players.slice(1)) expect((await post(p, 'join')).status).toBe(200);
});
afterEach(async () => {
  streams.forEach((s) => s.close());
  streams = [];
  await world.app.close();
  delete process.env['AFTERCLASS_GAMES_FILE'];
});
afterAll(() => prisma.$disconnect());

/** Every phone on its stream, and the first round under way. */
async function cooking(): Promise<void> {
  await world.app.listen({ port: 0, host: '127.0.0.1' });
  const port = (world.app.server.address() as { port: number }).port;
  for (const p of players) streams.push(await stream(port, p, code));
  expect((await post(players[0]!, 'start', { game: 'kitchen' })).status).toBe(200);
  world.clock.now += k.READY_MS + 10;
  await world.app.runParty?.();
  expect(((await roomOf(players[0]!)).game!.view as KitchenView).phase).toBe('cook');
}

describe('the switch', () => {
  it('keeps Order Up out of every room until it is on, whatever rooms are', async () => {
    release({ party: { enabled: true } });
    expect((await roomOf(players[0]!)).games).toEqual([]);
    const shut = await post(players[0]!, 'start', { game: 'kitchen' });
    expect([shut.status, shut.body.error?.details?.reason]).toEqual([422, 'unknown_game']);
    release({ party: { enabled: true }, kitchen: { enabled: true } });
    expect((await roomOf(players[0]!)).games).toEqual([{ id: 'kitchen', minPlayers: 2, maxPlayers: 8 }]);
    expect((await post(players[0]!, 'start', { game: 'kitchen' })).status).toBe(200);
  });
});

describe('food between phones', () => {
  it('leaves one phone and lands on the next, never on both, and an order is sent to one phone only', async () => {
    await cooking();
    const phones = await Promise.all(players.map(phone));
    const from = phones.findIndex((v) => v.crates.length > 0);
    const thrower = players[from]!;
    await move(thrower, { t: 'grab', part: phones[from]!.crates[0]! });
    const id = (await phone(thrower)).counter[0]!.id;
    const edge = phones[from]!.edges[0]!;
    const to = players.findIndex((p) => p.handle === edge.handle);
    const sent = performance.now();
    expect((await move(thrower, { t: 'throw', id, way: edge.way })).status).toBe(200);
    const frame = (await streams[to]!.next(isRoom((r) => !!(r.game?.view as KitchenView | undefined)?.you?.counter.some((f) => f.id === id)))) as Extract<party.RoomFrame, { type: 'room' }>;
    // The catch is drawn from the edge that faces the thrower, a third of a second after the flick at most.
    const caught = (frame.room.game!.view as KitchenView).you!;
    expect(caught.counter[0]!.flew?.by).toBe(caught.edges.find((e) => e.handle === thrower.handle)!.way);
    expect(performance.now() - sent).toBeLessThan(1_000);
    expect((await Promise.all(players.map(phone))).flatMap(held)).toEqual([id]);

    // In every picture of one moment, each thing is on at most one phone and each order too.
    const bySeq = new Map<number, number[]>();
    for (const s of streams)
      for (const f of s.frames) {
        const you = f.type === 'room' ? (f.room.game?.view as KitchenView | undefined)?.you : null;
        if (f.type !== 'room' || !you) continue;
        const at = new Map([[f.room.seq, [...held(you), ...you.orders.map((o) => -o.id)]]]);
        for (const [seq, ids] of at) if (!s.frames.slice(0, s.frames.indexOf(f)).some((g) => g.type === 'room' && g.room.seq === seq)) bySeq.set(seq, [...(bySeq.get(seq) ?? []), ...ids]);
      }
    for (const [seq, ids] of bySeq) expect(new Set(ids).size, `picture ${seq}`).toBe(ids.length);
    expect((await Promise.all(players.map(phone))).flatMap((v) => v.orders)).toHaveLength(1);
  });

  it('comes back from a phone that dropped, which has twenty seconds before the kitchen goes on without it', async () => {
    await cooking();
    const phones = await Promise.all(players.map(phone));
    const from = phones.findIndex((v) => v.crates.length > 0);
    const thrower = players[from]!;
    const edge = phones[from]!.edges[0]!;
    const gone = players.findIndex((p) => p.handle === edge.handle);
    await move(thrower, { t: 'grab', part: phones[from]!.crates[0]! });
    const id = (await phone(thrower)).counter[0]!.id;
    streams[gone]!.close();
    await streams[from]!.next(isRoom((r) => !!(r.game?.view as KitchenView | undefined)?.you?.edges.find((e) => e.handle === edge.handle)?.dark));
    expect((await move(thrower, { t: 'throw', id, way: edge.way })).status).toBe(200);
    expect((await phone(thrower)).counter).toMatchObject([{ id, flew: { back: 'dark' } }]);

    world.clock.now += party.BACK_MS - 1_000;
    await world.app.runParty?.();
    expect((await roomOf(thrower)).members.filter((m) => m.playing)).toHaveLength(3);
    world.clock.now += 1_000;
    await world.app.runParty?.();
    const room = await roomOf(thrower);
    expect(room.members.filter((m) => m.playing)).toHaveLength(2);
    expect(room.members).toHaveLength(3);
    // Two cooks left: between them they hold every station the smaller kitchen needs, and the food.
    const left = await Promise.all(players.filter((_, i) => i !== gone).map(phone));
    expect(left.flatMap((v) => v.stations).sort()).toEqual(k.line(2).flat().sort());
    expect(left.flatMap(held)).toEqual([id]);
  });
});

describe('the end', () => {
  it('leaves the lobby with one score for everyone and what walked out', async () => {
    await cooking();
    for (let i = 0; i < 12; i += 1) {
      world.clock.now += 15_000;
      await world.app.runParty?.();
    }
    const room = await roomOf(players[1]!);
    expect(room.game).toBeNull();
    expect(room.last).toMatchObject({ gameId: 'kitchen', together: true, ending: { closed: true, round: 1, served: 0 } });
    expect((room.last!.ending as party.orderUp.KitchenEnding).walked).toHaveLength(3);
    expect(new Set(room.last!.results.map((r) => r.score))).toEqual(new Set([0]));
  });
});
