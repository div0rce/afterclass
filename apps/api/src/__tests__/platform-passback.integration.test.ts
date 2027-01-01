// Pass It Back through the real app and database (docs/PASSBACK.md). The test that matters most: read every
// frame eight phones are sent through a whole game, and fail if one of them holds another player's role.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { call, makeWorld, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';
import { isRoom, stream, type RoomStream } from './party-stream.js';

const x = party.exam;
type View = party.exam.PassbackView;
type State = party.exam.PassbackState;
const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'passback-')), 'games.json');
const release = (...on: string[]): void => writeFileSync(gamesFile, JSON.stringify(Object.fromEntries(on.map((id) => [id, { enabled: true }]))));

let world: World;
let players: Player[] = [];
let code = '';
let streams: RoomStream[] = [];

const post = (p: Player, what: string, payload?: unknown) => call<{ room: party.RoomView; error?: { details?: { reason?: string } } }>(world, p, 'POST', `/api/v1/party/rooms/${code}/${what}`, payload);
const roomOf = async (p: Player): Promise<party.RoomView> => (await call<{ room: party.RoomView }>(world, p, 'GET', `/api/v1/party/rooms/${code}`)).body.room;
const move = (p: Player, m: party.exam.PassbackMove) => post(p, 'move', { move: m });
/** What the server holds, which no phone is sent. */
const truth = async (): Promise<State> => ((await prisma.partyRoom.findFirstOrThrow({ where: { code } })).state as unknown as { game: { state: State } }).game.state;
const pass = async (ms: number): Promise<void> => {
  world.clock.now += ms;
  await world.app.runParty?.();
};

beforeEach(async () => {
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  release('party', 'passback');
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
  for (let i = 0; i < n; i += 1) players.push(await signIn(world, `sitter${i}`));
  code = (await call<{ code: string }>(world, players[0]!, 'POST', '/api/v1/party/rooms')).body.code;
  for (const p of players.slice(1)) expect((await post(p, 'join')).status).toBe(200);
  await world.app.listen({ port: 0, host: '127.0.0.1' });
  const port = (world.app.server.address() as { port: number }).port;
  for (const p of players) streams.push(await stream(port, p, code));
}

describe('Pass It Back', () => {
  it('is out of every room until its own switch is on, and needs four', async () => {
    release('party');
    await sit(4);
    expect((await post(players[0]!, 'start', { game: 'passback' })).body.error?.details?.reason).toBe('unknown_game');
    release('party', 'passback');
    expect((await roomOf(players[0]!)).games).toEqual([{ id: 'passback', minPlayers: 4, maxPlayers: 8 }]);
    await post(players[3]!, 'leave');
    expect((await post(players[0]!, 'start', { game: 'passback' })).body.error?.details?.reason).toBe('too_few');
  });

  it('never sends a phone another player\'s role, from the deal to the vote, and tells everyone at the end', async () => {
    await sit(8);
    expect((await post(players[0]!, 'start', { game: 'passback' })).status).toBe(200);
    await pass(x.READY_MS);
    const dealt = await truth();
    const roleOf = (p: Player): party.exam.Role => dealt.sitters[p.userId]!.role;
    const snitch = players.find((p) => roleOf(p) === 'snitch')!;
    const saboteur = players.find((p) => roleOf(p) === 'saboteur')!;
    const friend = players.find((p) => roleOf(p) === 'friend')!;
    await pass(x.TA_FIRST_MS);
    const other = (p: Player): Player => players.find((q) => q !== p)!;

    // Each does what their role is for.
    const seat = (p: Player): number => dealt.table.seats.indexOf(p.userId);
    expect((await move(snitch, { t: 'point', seat: seat(other(snitch)) })).status).toBe(200);
    expect((await move(friend, { t: 'point', seat: seat(other(friend)) })).status).toBe(200);
    const easy = dealt.questions.findIndex((q) => q.hard <= dealt.sitters[saboteur.userId]!.brain);
    expect((await move(saboteur, { t: 'work', q: easy, by: 'head' })).status).toBe(200);
    await pass(x.WORK_MS.head);
    expect((await move(saboteur, { t: 'done' })).status).toBe(200);
    expect((await move(saboteur, { t: 'note', q: easy })).status).toBe(200);
    const mine = ((await roomOf(saboteur)).game!.view as View).you!;
    const note = mine.things.find((t) => t.kind === 'note')!;
    const edge = mine.edges[0]!;
    expect((await move(saboteur, { t: 'throw', id: note.id, way: edge.way })).status).toBe(200);
    const to = players.findIndex((p) => p.handle === edge.handle);
    await streams[to]!.next(isRoom((r) => !!(r.game?.view as View | undefined)?.you?.things.some((t) => t.id === note.id)));
    // The wrong answer arrives looking like any other.
    const got = ((await roomOf(players[to]!)).game!.view as View).you!.things.find((t) => t.id === note.id)!;
    expect([got.letter, Object.keys(got).sort()]).toEqual([dealt.questions[easy]!.wrong, ['flew', 'id', 'kind', 'letter', 'q', 'under']]);
    await pass(x.EXAM_MS);
    for (const p of players.slice(0, 7)) expect((await move(p, { t: 'vote', seat: seat(p === snitch ? other(p) : snitch) })).status).toBe(200);

    // Every frame any phone was sent while it was going on.
    for (const [i, s] of streams.entries()) {
      const me = players[i]!;
      const during = s.frames.filter((f) => f.type === 'room' && f.room.game);
      expect(during.length).toBeGreaterThan(8);
      for (const f of during) {
        const view = (f as Extract<party.RoomFrame, { type: 'room' }>).room.game!.view as View;
        expect(view.you!.role).toBe(roleOf(me));
        // Any other role, a key or a brain that is not theirs would have to be in what is left.
        const { you: _you, questions: _texts, ...rest } = view;
        expect(JSON.stringify(rest)).not.toMatch(/role|brain|snitch|saboteur|friend|cheater|"key"|"wrong"|"hard"/);
        expect(Object.keys(view.you!).sort()).toEqual(['brain', 'caught', 'edges', 'gift', 'left', 'paper', 'role', 'strikes', 'tas', 'things', 'vote', 'ways', 'work']);
        expect(JSON.stringify(f)).not.toContain(players[(i + 1) % 8]!.userId);
      }
    }

    await pass(x.VOTE_MS);
    const room = await roomOf(players[2]!);
    expect(room.game).toBeNull();
    const ending = room.last!.ending as party.exam.PassbackEnding;
    expect(Object.fromEntries(ending.sitters.map((s) => [s.handle, s.role]))).toEqual(Object.fromEntries(players.map((p) => [p.handle, roleOf(p)])));
    expect(ending.sitters.find((s) => s.handle === snitch.handle)!.votes).toBeGreaterThanOrEqual(6);
  }, 60_000);
});
