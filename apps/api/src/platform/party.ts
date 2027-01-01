// apps/api — party rooms (docs/PARTY.md): several phones in one place join one room and play together.
//
//   GET  /api/v1/party                        is it on here, and the rooms you are in
//   POST /api/v1/party/rooms                  open a room; you host it
//   GET  /api/v1/party/rooms/:code            the room if you are in it, its door if you are not
//   POST /api/v1/party/rooms/:code/join       come in
//   POST /api/v1/party/rooms/:code/leave      go
//   POST /api/v1/party/rooms/:code/remove     the host takes a player out, for good
//   POST /api/v1/party/rooms/:code/start      the host starts a game
//   POST /api/v1/party/rooms/:code/stop       the host ends the game being played
//   POST /api/v1/party/rooms/:code/move       one move in the game being played
//   POST /api/v1/party/rooms/:code/wave       a hello in the lobby, shown and never stored
//   GET  /api/v1/party/rooms/:code/stream     the room, live (Server-Sent Events)
//
// A room's truth is its stored state: every command reads it under the room's lock, runs it through
// @quad/core `party` and stores what comes back. The stream only carries pictures of that state, each
// made for the player it is sent to, so a game's secrets never reach a phone that should not hold them.
//
// A room belongs to one campus and takes signed-in players only. It shows handles, never names, and
// nothing a player types is shown to anyone (NON_GOALS.md NG-CHAT).
//
// The whole thing sits behind its registry entry (@quad/config GAMES, `openGameEnabled`): until it is
// enabled and offered at a campus, every route but the first answers 404 and the sweep does nothing.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { party } from '@quad/core';
import { campusOffers } from '@quad/config';
import { openGameEnabled } from '@quad/config/games';
import type { PartyRoomRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, fail, noStore, param, requireAccount, toCard } from './http.js';

export const PARTY_GAME = 'party';
/** Open streams one player may hold on one room (tabs, a phone and a laptop). */
const STREAMS_PER_PLAYER = 3;
const HEARTBEAT_MS = 25_000;
const CARDS_MS = 10_000;

/** One room game is on at this campus: each has a switch of its own in AFTERCLASS_GAMES_FILE (docs/PARTY.md §6). */
export function roomGameOn(tenantId: string, gameId: string): boolean {
  return openGameEnabled(gameId) && campusOffers(tenantId, gameId);
}

/** Party rooms are on at this campus. */
export function partyOpen(tenantId: string): boolean {
  return openGameEnabled(PARTY_GAME) && campusOffers(tenantId, PARTY_GAME);
}

// ---- The live stream -------------------------------------------------------------------------------

interface Sub {
  readonly userId: string;
  readonly send: (frame: party.RoomFrame) => void;
  readonly end: () => void;
}

/**
 * Who has which room open, in this process.
 * ponytail: in-process only, as the API runs as one process (docs/DEPLOYMENT.md). Fan out through the
 * Redis bus if the API is ever run as several; until then a second process would miss live pictures.
 */
export class PartyHub {
  readonly #subs = new Map<string, Set<Sub>>();
  /** What each open room's members look like, kept a moment: a game sends many pictures a second. */
  readonly cards = new Map<string, { readonly key: string; readonly until: number; readonly cards: Cards }>();

  add(roomId: string, sub: Sub): () => void {
    let set = this.#subs.get(roomId);
    if (!set) this.#subs.set(roomId, (set = new Set()));
    set.add(sub);
    return () => {
      set.delete(sub);
      if (set.size > 0) return;
      this.#subs.delete(roomId);
      this.cards.delete(roomId);
    };
  }

  subs(roomId: string): readonly Sub[] {
    return [...(this.#subs.get(roomId) ?? [])];
  }

  count(roomId: string, userId: string): number {
    return this.subs(roomId).filter((s) => s.userId === userId).length;
  }

  /** Players with the room open right now. */
  here(roomId: string): ReadonlySet<string> {
    return new Set(this.subs(roomId).map((s) => s.userId));
  }
}

export interface Party {
  readonly hub: PartyHub;
  readonly games: party.GameTable;
  /** Whether a room on this campus may start that game. */
  readonly on: (tenantId: string, gameId: string) => boolean;
  /** Settle every game deadline that is due. The listener calls it each second. */
  readonly sweep: () => Promise<void>;
  /** Close rooms nobody has touched for `party.IDLE_MS`, and delete rooms closed `party.KEEP_MS` ago. The listener calls it each minute. */
  readonly tidy: () => Promise<void>;
}

type Cards = ReadonlyMap<string, party.MemberView['card']>;

/** Every member's picture and frame, by user id. A failed read draws everyone from their handle. */
export async function cardsOf(platform: Platform, game: Party, room: PartyRoomRow): Promise<Cards> {
  const ids = room.state.members.map((m) => m.userId);
  const key = ids.join();
  const now = platform.now().getTime();
  const kept = game.hub.cards.get(room.id);
  if (kept && kept.key === key && now < kept.until) return kept.cards;
  try {
    const rows = await platform.repo.accounts.cards(ids);
    const cards: Cards = new Map([...rows].map(([userId, row]) => [userId, toCard({ ...row, displayName: null })]));
    // Only while somebody is watching, so a room nobody has open leaves nothing behind.
    if (game.hub.subs(room.id).length) game.hub.cards.set(room.id, { key, until: now + CARDS_MS, cards });
    return cards;
  } catch (err) {
    platform.warn('party: the cards of a room could not be read', err);
    return new Map();
  }
}

export function viewFor(game: Party, room: PartyRoomRow, viewer: string, now: number, cards: Cards): party.RoomView {
  return party.view({ code: room.code, seq: room.seq, now, state: room.state, viewer, handles: room.handles, cards, here: game.hub.here(room.id), games: game.games, on: (id) => game.on(room.tenantId, id) });
}

/** After a change: each watcher gets their own picture; watchers who are no longer members are let go. */
export async function announce(platform: Platform, game: Party, room: PartyRoomRow, closed = false): Promise<void> {
  if (game.hub.subs(room.id).length === 0) return;
  const cards = closed ? new Map() : await cardsOf(platform, game, room);
  const now = platform.now().getTime();
  const members = new Set(room.state.members.map((m) => m.userId));
  for (const s of game.hub.subs(room.id)) {
    if (closed) {
      s.send({ type: 'gone', reason: 'closed' });
      s.end();
    } else if (!members.has(s.userId)) {
      s.send({ type: 'gone', reason: room.state.barred.includes(s.userId) ? 'removed' : 'closed' });
      s.end();
    } else s.send({ type: 'room', room: viewFor(game, room, s.userId, now, cards) });
  }
}

/**
 * Tell the game being played whose phone is here and whose is not (docs/PARTY.md §4). It runs when a
 * stream opens or closes and on every pass, so a restarted server finds out who is gone as well.
 */
export async function presence(platform: Platform, game: Party, roomId: string): Promise<void> {
  const now = platform.now();
  const done = await platform.repo.party.mutate(roomId, now, (room) => {
    const out = party.apply(room.state, { t: 'here', here: [...game.hub.here(roomId)], at: now.getTime() }, game.games);
    return out.state === room.state ? { result: false } : { state: out.state, deadline: party.deadlineOf(out.state, game.games), result: true };
  });
  if (done?.result) await announce(platform, game, done.room);
}

/** `games` are a test's own, and all of them may be started; left out, the shipped ones, each behind its switch. */
export function createParty(platform: Platform, given?: party.GameTable): Party {
  const games = given ?? party.GAMES;
  const { repo } = platform;
  const hub = new PartyHub();
  const self: Party = { hub, games, on: given ? () => true : roomGameOn, sweep, tidy };

  async function sweep(): Promise<void> {
    if (!openGameEnabled(PARTY_GAME)) return;
    const now = platform.now();
    for (const id of await repo.party.due(now)) {
      const done = await repo.party.mutate(id, now, (room) => {
        const seen = party.apply(room.state, { t: 'here', here: [...hub.here(id)], at: now.getTime() }, games);
        const out = party.apply(seen.state, { t: 'tick', at: now.getTime() }, games);
        const next = party.deadlineOf(out.state, games);
        // A due deadline that moved nothing is cleared, so the room is not picked up again every second.
        return { state: out.state, deadline: out.verdict === 'idle' && next !== null && next <= now.getTime() ? null : next, result: out.verdict };
      });
      if (done) await announce(platform, self, done.room);
    }
  }

  async function tidy(): Promise<void> {
    if (!openGameEnabled(PARTY_GAME)) return;
    const now = platform.now();
    for (const id of await repo.party.closeIdle(new Date(now.getTime() - party.IDLE_MS), now)) {
      const room = await repo.party.get(id);
      if (room) await announce(platform, self, room, true);
    }
    await repo.party.purge(new Date(now.getTime() - party.KEEP_MS));
  }

  return self;
}

// ---- Routes ----------------------------------------------------------------------------------------

const NOT_ON = "Rooms aren't open on your campus yet.";
const NO_ROOM = 'No room has that code.';

const REFUSALS: Readonly<Record<string, readonly [status: number, message: string]>> = {
  full: [409, 'That room is full.'],
  // A removed player is told the same as anyone holding a wrong code.
  barred: [404, NO_ROOM],
  not_in: [403, "You aren't in that room."],
  not_host: [403, 'Only the host can do that.'],
  playing: [409, 'A game is already on.'],
  no_game: [409, 'No game is on.'],
  unknown_game: [422, "That game isn't here."],
  too_few: [409, 'That game needs more players.'],
  too_many: [409, 'That game takes fewer players.'],
  bad_move: [409, "That move wasn't taken."],
};

export function makePartyRoutes(platform: Platform, game: Party): FastifyPluginAsync {
  const { repo } = platform;
  const reads = { preHandler: platform.limit('party-read', 120, 60) };
  // A code is four letters: guesses are counted, whether they read a door or try to join.
  const doors = { preHandler: platform.limit('party-door', 30, 60) };
  const opens = { preHandler: platform.limit('party-open', 10, 3600) };
  const writes = { preHandler: platform.limit('party-write', 60, 60) };
  const moves = { preHandler: platform.limit('party-move', 600, 60) };
  const waves = { preHandler: platform.limit('party-wave', 40, 60) };
  const streams = { preHandler: platform.limit('party-stream', 30, 60) };

  /** The signed-in player and the open room this code names on their campus; or an answer already sent. */
  async function enter(request: FastifyRequest, reply: FastifyReply): Promise<{ userId: string; tenantId: string; room: PartyRoomRow } | null> {
    const account = requireAccount(request, reply);
    if (!account) return null;
    if (!partyOpen(account.tenantId)) {
      void fail(reply, request, 404, 'NOT_FOUND', NOT_ON, { reason: 'not_released' });
      return null;
    }
    const code = party.readCode(param(request, 'code'));
    // Another campus's room does not exist for this player.
    const room = code ? await repo.party.byCode(account.tenantId, code) : null;
    if (!room) {
      void fail(reply, request, 404, 'NOT_FOUND', NO_ROOM, { reason: 'no_room' });
      return null;
    }
    return { userId: account.userId, tenantId: account.tenantId, room };
  }

  /** Run one command on the room and tell everyone watching. Answers the refusal, or null when it went through. */
  async function command(request: FastifyRequest, reply: FastifyReply, make: (userId: string, room: PartyRoomRow, at: number) => party.RoomCmd | null): Promise<{ room: PartyRoomRow; userId: string; closed: boolean } | null> {
    const at = await enter(request, reply);
    if (!at) return null;
    const now = platform.now();
    let closed = false;
    const done = await repo.party.mutate<party.Verdict | 'bad_request'>(at.room.id, now, (room) => {
      // Rows may have changed underneath the stored state (a deleted account): settle that first.
      const settled = party.settle(room.state, now.getTime(), game.games);
      const cmd = make(at.userId, room, now.getTime());
      if (!cmd) return { result: 'bad_request' };
      const out = settled.closed ? settled : party.apply(settled.state, cmd, game.games);
      closed = out.closed;
      if (out.state === room.state && !out.closed) return { result: out.verdict };
      return { state: out.state, deadline: party.deadlineOf(out.state, game.games), closed: out.closed, result: out.verdict };
    });
    if (!done) {
      void fail(reply, request, 404, 'NOT_FOUND', NO_ROOM, { reason: 'no_room' });
      return null;
    }
    await announce(platform, game, done.room, closed);
    noStore(reply);
    if (done.result === 'bad_request') {
      void fail(reply, request, 422, 'VALIDATION_ERROR', "That couldn't be read.");
      return null;
    }
    const refusal = REFUSALS[done.result];
    if (refusal) {
      void fail(reply, request, refusal[0], refusal[0] === 404 ? 'NOT_FOUND' : refusal[0] === 403 ? 'FORBIDDEN' : refusal[0] === 422 ? 'VALIDATION_ERROR' : 'CONFLICT', refusal[1], { reason: done.result });
      return null;
    }
    return { room: done.room, userId: at.userId, closed };
  }

  const inRoom = (room: PartyRoomRow, userId: string): boolean => room.state.members.some((m) => m.userId === userId);
  const viewOf = async (room: PartyRoomRow, userId: string): Promise<party.RoomView> => viewFor(game, room, userId, platform.now().getTime(), await cardsOf(platform, game, room));

  return async (app) => {
    app.get('/api/v1/party', reads, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      const open = partyOpen(account.tenantId);
      return reply.send({ open, rooms: open ? await repo.party.mine(account.userId) : [] } satisfies party.PartyHome);
    });

    app.post('/api/v1/party/rooms', opens, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!partyOpen(account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', NOT_ON, { reason: 'not_released' });
      const made = await repo.party.create({ tenantId: account.tenantId, hostId: account.userId, now: platform.now(), random: Math.random });
      if (!made) return fail(reply, request, 409, 'CONFLICT', 'No room could be opened. Try again.', { reason: 'no_code' });
      noStore(reply);
      return reply.status(201).send({ code: made.code });
    });

    app.get('/api/v1/party/rooms/:code', doors, async (request, reply) => {
      const at = await enter(request, reply);
      if (!at) return reply;
      noStore(reply);
      const { room, userId } = at;
      if (inRoom(room, userId)) return reply.send({ in: true, room: await viewOf(room, userId) });
      // Someone the host removed is told what anyone holding a wrong code is told.
      if (room.state.barred.includes(userId)) return fail(reply, request, 404, 'NOT_FOUND', NO_ROOM, { reason: 'no_room' });
      const door: party.RoomDoor = { code: room.code, host: room.handles.get(room.state.hostId) ?? '', members: room.state.members.length, room: party.MAX_MEMBERS, playing: room.state.game !== null };
      return reply.send({ in: false, door });
    });

    app.post('/api/v1/party/rooms/:code/join', doors, async (request, reply) => {
      const account = request.account;
      // A block either way keeps two players out of one room, and neither is told why.
      const code = party.readCode(param(request, 'code'));
      const before = account && code && partyOpen(account.tenantId) ? await repo.party.byCode(account.tenantId, code) : null;
      if (account && before && !inRoom(before, account.userId) && (await repo.party.blockedAny(account.userId, before.state.members.map((m) => m.userId)))) {
        return fail(reply, request, 404, 'NOT_FOUND', NO_ROOM, { reason: 'no_room' });
      }
      const done = await command(request, reply, (userId, _room, at) => ({ t: 'join', userId, at }));
      return done ? reply.send({ room: await viewOf(done.room, done.userId) }) : reply;
    });

    app.post('/api/v1/party/rooms/:code/leave', writes, async (request, reply) => {
      const done = await command(request, reply, (userId, _room, at) => ({ t: 'leave', userId, at }));
      return done ? reply.send({ left: true }) : reply;
    });

    app.post('/api/v1/party/rooms/:code/remove', writes, async (request, reply) => {
      const handle = body(request)['handle'];
      const done = await command(request, reply, (by, room, at) => {
        const userId = typeof handle === 'string' ? [...room.handles].find(([, h]) => h !== '' && h === handle)?.[0] : undefined;
        return userId ? { t: 'remove', by, userId, at } : null;
      });
      return done ? reply.send({ room: await viewOf(done.room, done.userId) }) : reply;
    });

    app.post('/api/v1/party/rooms/:code/start', writes, async (request, reply) => {
      const gameId = body(request)['game'];
      const done = await command(request, reply, (by, room, at) => (typeof gameId === 'string' ? { t: 'start', by, gameId: game.on(room.tenantId, gameId) ? gameId : '', seed: room.id, at } : null));
      return done ? reply.send({ room: await viewOf(done.room, done.userId) }) : reply;
    });

    app.post('/api/v1/party/rooms/:code/stop', writes, async (request, reply) => {
      const done = await command(request, reply, (by, _room, at) => ({ t: 'stop', by, at }));
      return done ? reply.send({ room: await viewOf(done.room, done.userId) }) : reply;
    });

    app.post('/api/v1/party/rooms/:code/move', moves, async (request, reply) => {
      const move = body(request)['move'];
      const done = await command(request, reply, (userId, _room, at) => ({ t: 'move', userId, move, at }));
      return done ? reply.send({ room: await viewOf(done.room, done.userId) }) : reply;
    });

    // A hello: the player's own figure hops on every phone in the room. Nothing is stored.
    app.post('/api/v1/party/rooms/:code/wave', waves, async (request, reply) => {
      const at = await enter(request, reply);
      if (!at) return reply;
      if (!inRoom(at.room, at.userId)) return fail(reply, request, 403, 'FORBIDDEN', "You aren't in that room.", { reason: 'not_in' });
      const handle = at.room.handles.get(at.userId) ?? '';
      for (const s of game.hub.subs(at.room.id)) s.send({ type: 'wave', handle });
      noStore(reply);
      return reply.send({ waved: true });
    });

    app.get('/api/v1/party/rooms/:code/stream', streams, async (request, reply) => {
      const at = await enter(request, reply);
      if (!at) return reply;
      const { room, userId } = at;
      if (!inRoom(room, userId)) return fail(reply, request, 403, 'FORBIDDEN', "You aren't in that room.", { reason: 'not_in' });
      if (game.hub.count(room.id, userId) >= STREAMS_PER_PLAYER) return fail(reply, request, 429, 'RATE_LIMITED', 'Too many open streams.');
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      const send = (frame: party.RoomFrame): void => {
        if (!res.writableEnded) res.write(`data: ${JSON.stringify(frame)}\n\n`);
      };
      const arrived = !game.hub.here(room.id).has(userId);
      const drop = game.hub.add(room.id, { userId, send, end: () => res.end() });
      const beat = setInterval(() => {
        if (!res.writableEnded) res.write(': ping\n\n');
      }, HEARTBEAT_MS);
      let closed = false;
      const close = (): void => {
        if (closed) return;
        closed = true;
        clearInterval(beat);
        drop();
        // The others see this player go dim, unless another of their tabs still holds the room.
        if (!game.hub.here(room.id).has(userId)) void presence(platform, game, room.id).then(() => repo.party.get(room.id)).then((fresh) => (fresh && !fresh.closedAt ? announce(platform, game, fresh) : undefined)).catch((err: unknown) => platform.warn('party: a leaving player was not announced', err));
      };
      request.raw.on('close', close);
      res.on('close', close);
      // The room as it is now, read after the watcher is installed so no change falls between the two.
      if (arrived) await presence(platform, game, room.id);
      const fresh = (await repo.party.get(room.id)) ?? room;
      if (fresh.closedAt || !inRoom(fresh, userId)) {
        send({ type: 'gone', reason: 'closed' });
        res.end();
        return;
      }
      if (arrived) await announce(platform, game, fresh);
      else send({ type: 'room', room: await viewOf(fresh, userId) });
    });
  };
}
