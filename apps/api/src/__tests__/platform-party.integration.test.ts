// Party rooms through the real app and database (docs/PARTY.md): the release flag, a room opened and
// joined by its code, who may do what, a whole game played with a secret kept from the other phones,
// a deadline settled by the sweep, the live stream over a real socket, blocks, removal, idle rooms,
// a deleted account, and one campus never finding another's room.
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { LOCK_MS, TEST_GAMES, type HighView } from './party-game.js';
import { PLATFORM_HOST, call, makeWorld, outsider, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'party-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ party: { enabled: true } }));
const release = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};

const NOW = '2027-01-22T02:00:00.000Z';
let world: World;
let ana: Player;
let ben: Player;
let cat: Player;

type Seen = { in: true; room: party.RoomView } | { in: false; door: party.RoomDoor };
const open = async (p: Player): Promise<string> => {
  const made = await call<{ code: string }>(world, p, 'POST', '/api/v1/party/rooms');
  expect(made.status, made.raw).toBe(201);
  return made.body.code;
};
const post = (p: Player | null, code: string, what: string, payload?: unknown) => call<{ room: party.RoomView; error?: { details?: { reason?: string } } }>(world, p, 'POST', `/api/v1/party/rooms/${code}/${what}`, payload);
const look = (p: Player | null, code: string) => call<Seen>(world, p, 'GET', `/api/v1/party/rooms/${code}`);
const reason = (r: { body: unknown }): string | undefined => (r.body as { error?: { details?: { reason?: string } } }).error?.details?.reason;
const roomOf = async (p: Player, code: string): Promise<party.RoomView> => {
  const seen = await look(p, code);
  if (!seen.body.in) throw new Error(`not in ${code}: ${seen.raw}`);
  return seen.body.room;
};
const trio = async (): Promise<string> => {
  const code = await open(ana);
  expect((await post(ben, code, 'join')).status).toBe(200);
  expect((await post(cat, code, 'join')).status).toBe(200);
  return code;
};

/** The live stream over a real socket: frames as they arrive. */
function stream(port: number, p: Player, code: string): Promise<{ frames: party.RoomFrame[]; ended: () => boolean; close: () => void; next: (test: (f: party.RoomFrame) => boolean) => Promise<party.RoomFrame> }> {
  return new Promise((resolve, reject) => {
    const frames: party.RoomFrame[] = [];
    const waiters: Array<() => void> = [];
    let over = false;
    const req = httpRequest({ host: '127.0.0.1', port, timeout: 10_000, path: `/api/v1/party/rooms/${code}/stream`, headers: { host: PLATFORM_HOST, cookie: p.cookie } }, (res: IncomingMessage) => {
      if (res.statusCode !== 200) return reject(new Error(`stream answered ${res.statusCode}`));
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk;
        let cut;
        while ((cut = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          if (block.startsWith('data: ')) frames.push(JSON.parse(block.slice(6)) as party.RoomFrame);
          waiters.splice(0).forEach((w) => w());
        }
      });
      res.on('end', () => void (over = true));
      let read = 0;
      const next = (test: (f: party.RoomFrame) => boolean): Promise<party.RoomFrame> =>
        new Promise((done, fail) => {
          const timer = setTimeout(() => fail(new Error(`no such frame; got ${JSON.stringify(frames.slice(read))}`)), 5_000);
          const scan = (): void => {
            for (; read < frames.length; read += 1) {
              const f = frames[read] as party.RoomFrame;
              if (test(f)) {
                read += 1;
                clearTimeout(timer);
                return done(f);
              }
            }
            waiters.push(scan);
          };
          scan();
        });
      resolve({ frames, ended: () => over, close: () => req.destroy(), next });
    });
    req.on('error', reject);
    req.end();
  });
}
const isRoom = (test: (r: party.RoomView) => boolean) => (f: party.RoomFrame): boolean => f.type === 'room' && test(f.room);

async function start(over: Parameters<typeof makeWorld>[0] = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 24 * 3600, partyGames: TEST_GAMES, ...over });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cat = await signIn(world, 'cat');
}

beforeEach(async () => {
  release(true);
  await start();
});
afterEach(() => release(false));
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the release flag', () => {
  it('keeps every route shut until rooms are enabled, and the sweep quiet', async () => {
    const code = await trio();
    release(false);
    const home = await call<party.PartyHome>(world, ana, 'GET', '/api/v1/party');
    expect(home.body).toEqual({ open: false, rooms: [] });
    expect((await call(world, ana, 'POST', '/api/v1/party/rooms')).status).toBe(404);
    for (const what of ['join', 'leave', 'start', 'stop', 'move', 'wave', 'remove']) {
      const r = await post(ana, code, what, {});
      expect(r.status, what).toBe(404);
      expect(reason(r), what).toBe('not_released');
    }
    expect((await look(ana, code)).status).toBe(404);
    await world.app.runParty?.();
    await world.app.runPartyTidy?.();
    expect(await prisma.partyRoom.count({ where: { closedAt: null } })).toBe(1);
  });

  it('needs an account everywhere', async () => {
    const code = await open(ana);
    expect((await call(world, null, 'GET', '/api/v1/party')).status).toBe(401);
    expect((await call(world, null, 'POST', '/api/v1/party/rooms')).status).toBe(401);
    expect((await look(null, code)).status).toBe(401);
    for (const what of ['join', 'leave', 'start', 'stop', 'move', 'wave', 'remove']) expect((await post(null, code, what, {})).status, what).toBe(401);
  });
});

describe('a room', () => {
  it('opens with a code, shows its door to a player outside it and the room to one inside', async () => {
    const code = await open(ana);
    expect(party.readCode(code)).toBe(code);
    const door = await look(ben, code);
    expect(door.body).toEqual({ in: false, door: { code, host: ana.handle, members: 1, room: party.MAX_MEMBERS, playing: false } });
    const joined = await post(ben, code.toLowerCase(), 'join');
    expect(joined.status, joined.raw).toBe(200);
    expect(joined.body.room).toMatchObject({ code, you: { handle: ben.handle, host: false, playing: false }, game: null, last: null });
    expect(joined.body.room.members.map((m) => [m.handle, m.host])).toEqual([[ana.handle, true], [ben.handle, false]]);
    expect(joined.body.room.games).toEqual([{ id: 'high', minPlayers: 2, maxPlayers: 4 }]);
    // Joining again changes nothing.
    expect((await post(ben, code, 'join')).status).toBe(200);
    expect(await prisma.partyMember.count()).toBe(2);
    const home = await call<party.PartyHome>(world, ben, 'GET', '/api/v1/party');
    expect(home.body).toEqual({ open: true, rooms: [{ code, host: ana.handle, members: 2 }] });
  });

  it('shows handles and never a name or an id', async () => {
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { displayName: 'Ana Realname' })).status).toBe(200);
    const code = await trio();
    for (const r of [await look(ben, code), await look(await signIn(world, 'dee'), code)]) {
      expect(r.raw).not.toContain('Ana Realname');
      for (const p of [ana, ben, cat]) expect(r.raw).not.toContain(p.userId);
    }
  });

  it('answers a wrong code, and a code that is not one, the same way', async () => {
    await open(ana);
    for (const code of ['ZZZZ', 'AEIO', 'x', 'BCDFG']) {
      const r = await look(ben, code);
      expect(r.status, code).toBe(404);
      expect(reason(r), code).toBe('no_room');
      expect((await post(ben, code, 'join')).status, code).toBe(404);
    }
  });

  it("never finds another campus's room, even holding its code", async () => {
    const zed = await outsider('zed');
    const theirs = await prisma.partyRoom.create({ data: { tenantId: 'ten_other', code: 'BCDF', state: { hostId: zed, barred: [], game: null, last: null, played: 0 }, members: { create: { userId: zed } } } });
    expect((await look(ana, 'BCDF')).status).toBe(404);
    expect((await post(ana, 'BCDF', 'join')).status).toBe(404);
    expect((await post(ana, 'BCDF', 'wave')).status).toBe(404);
    expect(await prisma.partyMember.count({ where: { roomId: theirs.id } })).toBe(1);
    expect((await call<party.PartyHome>(world, ana, 'GET', '/api/v1/party')).body.rooms).toEqual([]);
  });

  it('keeps two players with a block between them out of one room, without saying why', async () => {
    const code = await open(ana);
    await prisma.block.create({ data: { blockerUserId: ana.userId, blockedUserId: ben.userId } });
    const refused = await post(ben, code, 'join');
    expect(refused.status).toBe(404);
    expect(reason(refused)).toBe('no_room');
    // And the other way round: the one who blocked does not walk into the blocked player's room.
    const bens = await open(ben);
    expect((await post(ana, bens, 'join')).status).toBe(404);
    expect((await post(cat, code, 'join')).status).toBe(200);
  });

  it('lets the host remove a player, who then finds no room there', async () => {
    const code = await trio();
    expect((await post(ben, code, 'remove', { handle: cat.handle })).status).toBe(403);
    expect((await post(ana, code, 'remove', { handle: 'nobody_here' })).status).toBe(422);
    const out = await post(ana, code, 'remove', { handle: cat.handle });
    expect(out.status, out.raw).toBe(200);
    expect(out.body.room.members.map((m) => m.handle)).toEqual([ana.handle, ben.handle]);
    expect((await look(cat, code)).status).toBe(404);
    expect((await post(cat, code, 'join')).status).toBe(404);
  });

  it('passes the host chair on when the host leaves, and closes when the last one does, freeing the code', async () => {
    const code = await trio();
    expect((await post(ana, code, 'leave')).status).toBe(200);
    expect((await roomOf(ben, code)).you.host).toBe(true);
    expect((await post(ana, code, 'leave')).status).toBe(403);
    await post(ben, code, 'leave');
    await post(cat, code, 'leave');
    expect((await look(cat, code)).status).toBe(404);
    const row = await prisma.partyRoom.findFirstOrThrow({ where: { code } });
    expect(row.closedAt).not.toBeNull();
    // A closed room's code can be given out again.
    await prisma.partyRoom.create({ data: { tenantId: row.tenantId, code, state: {} } });
    await expect(prisma.partyRoom.create({ data: { tenantId: row.tenantId, code, state: {} } })).rejects.toThrow();
  });

  it('closes after two hours with nobody touching it, and not a minute before', async () => {
    const code = await trio();
    world.clock.now += party.IDLE_MS - 60_000;
    await world.app.runPartyTidy?.();
    expect((await look(ana, code)).status).toBe(200);
    // Looking is not touching: only a change to the room counts.
    world.clock.now += 61_000;
    await world.app.runPartyTidy?.();
    expect((await look(ana, code)).status).toBe(404);
  });

  it('deletes a closed room, and who sat in it, a day after it closed', async () => {
    const code = await trio();
    const { id } = await prisma.partyRoom.findFirstOrThrow({ where: { code } });
    for (const p of [cat, ben, ana]) expect((await post(p, code, 'leave')).status).toBe(200);
    expect((await prisma.partyRoom.findUniqueOrThrow({ where: { id } })).closedAt).not.toBeNull();
    world.clock.now += party.KEEP_MS - 60_000;
    await world.app.runPartyTidy?.();
    expect(await prisma.partyRoom.count({ where: { id } })).toBe(1);
    world.clock.now += 120_000;
    await world.app.runPartyTidy?.();
    expect(await prisma.partyRoom.count({ where: { id } })).toBe(0);
    expect(await prisma.partyMember.count({ where: { roomId: id } })).toBe(0);
  });

  it('carries on when a member deletes their account: the chair passes and the game drops them', async () => {
    const code = await trio();
    expect((await post(ana, code, 'start', { game: 'high' })).status).toBe(200);
    await prisma.user.delete({ where: { id: ana.userId } });
    const moved = await post(ben, code, 'move', { move: { n: 4 } });
    expect(moved.status, moved.raw).toBe(200);
    expect(moved.body.room.you.host).toBe(true);
    expect(moved.body.room.members.map((m) => m.handle)).toEqual([ben.handle, cat.handle]);
    expect((moved.body.room.game?.view as HighView).waiting).toEqual([cat.handle]);
  });
});

describe('a game', () => {
  it('is the host to start, with a game the room has', async () => {
    const code = await trio();
    expect((await post(ben, code, 'start', { game: 'high' })).status).toBe(403);
    expect((await post(ana, code, 'start', {})).status).toBe(422);
    expect(reason(await post(ana, code, 'start', { game: 'nope' }))).toBe('unknown_game');
    const solo = await open(cat);
    expect(reason(await post(cat, solo, 'start', { game: 'high' }))).toBe('too_few');
    expect((await post(ana, code, 'start', { game: 'high' })).status).toBe(200);
    expect(reason(await post(ana, code, 'start', { game: 'high' }))).toBe('playing');
  });

  it("is played to the end, and no phone is sent another player's secret before it", async () => {
    const code = await trio();
    const on = await post(ana, code, 'start', { game: 'high' });
    expect(on.body.room.game).toMatchObject({ id: 'high', n: 1, deadline: Date.parse(NOW) + LOCK_MS });
    expect(on.body.room.members.every((m) => m.playing)).toBe(true);

    expect(reason(await post(ana, code, 'move', { move: { n: 12 } }))).toBe('bad_move');
    const mine = await post(ana, code, 'move', { move: { n: 7 } });
    expect(mine.body.room.game?.view).toEqual({ mine: 7, locked: [ana.handle], waiting: [ben.handle, cat.handle], shown: null });
    const theirs = await look(ben, code);
    expect(theirs.raw).not.toContain('"mine":7');
    expect(((theirs.body as { room: party.RoomView }).room.game?.view as HighView).mine).toBeNull();
    expect(reason(await post(ana, code, 'move', { move: { n: 8 } }))).toBe('bad_move');

    await post(ben, code, 'move', { move: { n: 9 } });
    const last = await post(cat, code, 'move', { move: { n: 2 } });
    expect(last.body.room.game).toBeNull();
    expect(last.body.room.last).toEqual({ gameId: 'high', n: 1, results: [{ handle: ben.handle, score: 9, place: 1 }, { handle: ana.handle, score: 7, place: 2 }, { handle: cat.handle, score: 2, place: 3 }] });
    expect(reason(await post(ana, code, 'move', { move: { n: 1 } }))).toBe('no_game');
    // The room's second game.
    expect((await post(ana, code, 'start', { game: 'high' })).body.room.game?.n).toBe(2);
  });

  it('ends at its deadline through the sweep, and the sweep leaves a room with nothing due alone', async () => {
    const code = await trio();
    await post(ana, code, 'start', { game: 'high' });
    await post(ben, code, 'move', { move: { n: 5 } });
    const before = (await roomOf(ana, code)).seq;
    world.clock.now += LOCK_MS - 1;
    await world.app.runParty?.();
    expect((await roomOf(ana, code)).seq).toBe(before);
    world.clock.now += 1;
    await world.app.runParty?.();
    const after = await roomOf(ana, code);
    expect(after.game).toBeNull();
    expect(after.last?.results[0]).toEqual({ handle: ben.handle, score: 5, place: 1 });
    expect((await prisma.partyRoom.findFirstOrThrow({ where: { code } })).deadlineAt).toBeNull();
  });

  it('keeps two moves sent at once from both landing', async () => {
    const code = await trio();
    await post(ana, code, 'start', { game: 'high' });
    const both = await Promise.all([post(ben, code, 'move', { move: { n: 3 } }), post(ben, code, 'move', { move: { n: 4 } })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('lets a late joiner watch, and the host stop it', async () => {
    const code = await trio();
    await post(ana, code, 'start', { game: 'high' });
    const dee = await signIn(world, 'dee');
    const joined = await post(dee, code, 'join');
    expect(joined.body.room.you.playing).toBe(false);
    expect(reason(await post(dee, code, 'move', { move: { n: 5 } }))).toBe('not_in');
    expect((await post(ben, code, 'stop')).status).toBe(403);
    expect((await post(ana, code, 'stop')).body.room.game).toBeNull();
  });
});

describe('the live stream', () => {
  it('sends every phone its own picture as the room changes, and lets a removed player go', async () => {
    const code = await open(ana);
    await world.app.listen({ port: 0, host: '127.0.0.1' });
    const port = (world.app.server.address() as { port: number }).port;
    // Not in the room: no stream.
    await expect(stream(port, ben, code)).rejects.toThrow('403');

    const a = await stream(port, ana, code);
    const first = await a.next(isRoom(() => true));
    expect(first).toMatchObject({ type: 'room', room: { members: [{ handle: ana.handle, here: true }] } });

    const sent = performance.now();
    await post(ben, code, 'join');
    await a.next(isRoom((r) => r.members.length === 2));
    console.log(`party: join to the host's picture ${(performance.now() - sent).toFixed(1)} ms`);
    const b = await stream(port, ben, code);
    // Ben arriving shows on Ana's phone: he is here now.
    await a.next(isRoom((r) => r.members[1]?.here === true));

    await post(ben, code, 'wave');
    expect(await a.next((f) => f.type === 'wave')).toEqual({ type: 'wave', handle: ben.handle });

    await post(ana, code, 'start', { game: 'high' });
    await post(ana, code, 'move', { move: { n: 7 } });
    const seenByBen = (await b.next(isRoom((r) => (r.game?.view as HighView | undefined)?.locked.length === 1))) as Extract<party.RoomFrame, { type: 'room' }>;
    expect((seenByBen.room.game?.view as HighView).mine).toBeNull();
    expect(JSON.stringify(b.frames)).not.toContain('"mine":7');
    const seenByAna = (await a.next(isRoom((r) => (r.game?.view as HighView | undefined)?.locked.length === 1))) as Extract<party.RoomFrame, { type: 'room' }>;
    expect((seenByAna.room.game?.view as HighView).mine).toBe(7);
    // Pictures only ever move forward.
    const seqs = a.frames.flatMap((f) => (f.type === 'room' ? [f.room.seq] : []));
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));

    // Ben closes the page: Ana sees him go dim.
    b.close();
    await a.next(isRoom((r) => r.members[1]?.here === false));

    const again = await stream(port, ben, code);
    await post(ana, code, 'remove', { handle: ben.handle });
    expect(await again.next((f) => f.type === 'gone')).toEqual({ type: 'gone', reason: 'removed' });
    await post(ana, code, 'leave');
    expect(await a.next((f) => f.type === 'gone')).toEqual({ type: 'gone', reason: 'closed' });
    a.close();
    again.close();
  });
});
