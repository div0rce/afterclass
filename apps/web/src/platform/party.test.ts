import { describe, expect, it, vi } from 'vitest';
import { character, party as rules, type party } from '@quad/core';
import { MIN_SEATS, fromYou, heldIn, lineFor, newer, roomUrl, seatAt, seatCount, watch, type Source } from './party';

const member = (handle: string, over: Partial<party.MemberView> = {}): party.MemberView => ({ handle, card: { handle, look: character.called(handle) }, host: false, here: true, playing: false, ...over });
const room = (over: Partial<party.RoomView> = {}): party.RoomView => ({
  code: 'BCDF', seq: 3, now: 0, you: { handle: 'ana', host: true, playing: false }, members: [member('ana', { host: true })], room: 12, games: [], game: null, last: null, ...over,
});

describe('the table', () => {
  it('puts seat 0 at the bottom, nearest the player, and spreads the rest evenly', () => {
    expect(seatAt(0, 6)).toEqual({ x: 50, y: 89, turn: 0 });
    expect(seatAt(3, 6)).toEqual({ x: 50, y: 11, turn: 180 });
    const seats = Array.from({ length: 12 }, (_, i) => seatAt(i, 12));
    // Twelve phones never share a spot, and all stay on the table.
    expect(new Set(seats.map((s) => `${s.x},${s.y}`)).size).toBe(12);
    for (const s of seats) {
      expect(Math.hypot(s.x - 50, s.y - 50)).toBeCloseTo(39, 1);
    }
  });

  it('lays a place for everyone and one more, between six and what the room holds', () => {
    expect(seatCount(0, 12)).toBe(MIN_SEATS);
    expect(seatCount(3, 12)).toBe(MIN_SEATS);
    expect(seatCount(6, 12)).toBe(7);
    expect(seatCount(12, 12)).toBe(12);
  });

  it("starts from the viewer's own phone and keeps everyone else in order", () => {
    const all = [member('ana'), member('ben'), member('cat'), member('dee')];
    expect(fromYou(all, 'cat').map((m) => m.handle)).toEqual(['cat', 'dee', 'ana', 'ben']);
    expect(fromYou(all, 'ana').map((m) => m.handle)).toEqual(['ana', 'ben', 'cat', 'dee']);
    expect(fromYou(all, 'zed').map((m) => m.handle)).toEqual(['ana', 'ben', 'cat', 'dee']);
  });
});

describe('a game in play (docs/FRONTEND.md §9h)', () => {
  it('holds the page for every game but a night game, which runs for hours under everything else', () => {
    const ids = Object.keys(rules.GAMES);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(heldIn(id), id).toBe(rules.GAMES[id]?.night !== true);
    expect(heldIn('snitch')).toBe(false);
    expect(heldIn('kitchen')).toBe(true);
    // A game this page has never heard of is held: the menu is still its way out.
    expect(heldIn('')).toBe(true);
  });
});

describe('pictures of the room', () => {
  it('never let an older one replace a newer one', () => {
    const now = room({ seq: 5 });
    expect(newer(now, room({ seq: 4 }))).toBe(now);
    const next = room({ seq: 6 });
    expect(newer(now, next)).toBe(next);
    expect(newer(null, next)).toBe(next);
    // Another room's picture is not compared by number.
    const other = room({ code: 'GHJK', seq: 1 });
    expect(newer(now, other)).toBe(other);
  });

  it('carry the room address a phone camera opens', () => {
    expect(roomUrl('https://afterclass.example', 'BCDF')).toBe('https://afterclass.example/party/BCDF');
  });

  it('say one thing under the table', () => {
    expect(lineFor(room())).toBe('Scan to sit down.');
    const two = [member('ana', { host: true }), member('ben')];
    expect(lineFor(room({ members: two }))).toBe('2 at the table.');
    expect(lineFor(room({ members: two, games: [{ id: 'g', minPlayers: 2, maxPlayers: 8 }] }))).toBe('Pick a game.');
    expect(lineFor(room({ members: two, games: [{ id: 'g', minPlayers: 1, maxPlayers: 1 }] }))).toBe('Games here seat 1. 2 at the table.');
    expect(lineFor(room({ members: two, you: { handle: 'ben', host: false, playing: false } }))).toBe('@ana picks the game.');
    const game = { id: 'g', n: 1, deadline: null, view: null };
    expect(lineFor(room({ members: two, game, you: { handle: 'ben', host: false, playing: false } }))).toBe("You're in the next one.");
    expect(lineFor(room({ members: two, game, you: { handle: 'ben', host: false, playing: true } }))).toBe('');
  });
});

describe('watch (the live stream)', () => {
  function open(): { source: Source & { closed: boolean }; url: string[]; make: (url: string) => Source } {
    const url: string[] = [];
    const source = { onmessage: null, onerror: null, closed: false, close(): void { this.closed = true; } } as Source & { closed: boolean };
    return { source, url, make: (u) => (url.push(u), source) };
  }
  const send = (source: Source, frame: unknown): void => source.onmessage?.call(source as EventSource, { data: typeof frame === 'string' ? frame : JSON.stringify(frame) } as MessageEvent);
  const hooks = () => ({ onRoom: vi.fn(), onWave: vi.fn(), onGone: vi.fn(), onLost: vi.fn() });

  it('hands on rooms and waves, and ignores a frame it cannot read', () => {
    const { source, url, make } = open();
    const to = hooks();
    watch('BCDF', to, make);
    expect(url).toEqual(['/api/v1/party/rooms/BCDF/stream']);
    send(source, { type: 'room', room: room() });
    send(source, { type: 'wave', handle: 'ben' });
    send(source, 'not json');
    expect(to.onRoom).toHaveBeenCalledWith(room());
    expect(to.onWave).toHaveBeenCalledWith('ben');
    expect(to.onLost).not.toHaveBeenCalled();
  });

  it('stops for good when the room is gone, and says why once', () => {
    const { source, make } = open();
    const to = hooks();
    watch('BCDF', to, make);
    send(source, { type: 'gone', reason: 'removed' });
    expect(to.onGone).toHaveBeenCalledExactlyOnceWith('removed');
    expect(source.closed).toBe(true);
    // The closing socket's error is not a lost connection, and nothing after it is heard.
    source.onerror?.call(source as EventSource, new Event('error'));
    send(source, { type: 'room', room: room() });
    expect(to.onLost).not.toHaveBeenCalled();
    expect(to.onRoom).not.toHaveBeenCalled();
  });

  it('reports a dropped connection once and closes it, so the page reads the room again', () => {
    const { source, make } = open();
    const to = hooks();
    watch('BCDF', to, make);
    source.onerror?.call(source as EventSource, new Event('error'));
    source.onerror?.call(source as EventSource, new Event('error'));
    expect(to.onLost).toHaveBeenCalledTimes(1);
    expect(source.closed).toBe(true);
  });

  it('hears nothing after it is stopped', () => {
    const { source, make } = open();
    const to = hooks();
    watch('BCDF', to, make)();
    expect(source.closed).toBe(true);
    send(source, { type: 'room', room: room() });
    source.onerror?.call(source as EventSource, new Event('error'));
    expect(to.onRoom).not.toHaveBeenCalled();
    expect(to.onLost).not.toHaveBeenCalled();
  });
});
