import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';
import {
  applyGameMessage,
  armedRect,
  banner,
  batteryLabel,
  isGameState,
  isPlacementGame,
  isPowerupResponse,
  jumpTarget,
  placedMessage,
  pipFills,
  refillProgress,
  refreshAt,
  refusalMessage,
  shieldAt,
  turn,
  type Game,
  type Me,
} from './game';

const NOW = 1_000_000;
const MIN = 60_000;

const me = (over: Partial<Me> = {}): Me => ({ charges: 2, cap: 3, refills: [{ from: NOW - MIN, until: NOW + 4 * MIN }], nextChargeAt: NOW + 4 * MIN, fullAt: NOW + 4 * MIN, powerups: [], progress: 3, freeAt: null, rally: false, ...over });
const event = (over: Partial<gameplay.GameEvent> = {}): gameplay.GameEvent => ({ id: 'e1', kind: 'frenzy', source: 'director', announcedAt: NOW - MIN, startsAt: NOW - 1000, endsAt: NOW + 2 * MIN, freeEverySec: 30, ...over });
const game = (over: Partial<Game> = {}): Game => ({ now: NOW, canvasId: 'c1', rules: gameplay.DEFAULT_RULES, cooldownMs: 5 * MIN, events: [], shields: [], me: me(), ...over });

describe('what the server said is checked before it is believed', () => {
  it('accepts a real answer and refuses a broken one', () => {
    expect(isGameState(JSON.parse(JSON.stringify(game({ events: [event()], shields: [{ id: 's', x: 0, y: 0, w: 8, h: 8, endsAt: NOW + MIN }] }))))).toBe(true);
    expect(isGameState(JSON.parse(JSON.stringify({ ...game(), me: undefined })))).toBe(true); // a visitor has no standing
    expect(isGameState({ ...game(), events: [{ id: 'e', kind: 'meteor', announcedAt: 1, startsAt: 2, endsAt: 3 }] })).toBe(false);
    expect(isGameState({ ...game(), me: { charges: 'three' } })).toBe(false);
    expect(isGameState({ ...game(), shields: [{ id: 's', x: 0 }] })).toBe(false);
    expect(isGameState(null)).toBe(false);
  });

  it('checks the arcade part of a placement and a power-up answer', () => {
    expect(isPlacementGame({ free: false, earned: ['burst'], lost: [], now: NOW, me: me() })).toBe(true);
    expect(isPlacementGame({ free: false, earned: ['laser'], lost: [] })).toBe(false);
    expect(isPowerupResponse({ used: 'shield', now: NOW, shield: { id: 's', x: 0, y: 0, w: 8, h: 8, endsAt: NOW + MIN } })).toBe(true);
    expect(isPowerupResponse({ used: 'shield', now: NOW, shield: { id: 's' } })).toBe(false);
  });
});

describe('live messages', () => {
  it('adds, replaces and removes events and shields', () => {
    let g = applyGameMessage(game(), { type: 'GameEventAnnounced', event: event({ id: 'late', startsAt: NOW + 9 * MIN }), now: NOW });
    g = applyGameMessage(g, { type: 'GameEventAnnounced', event: event(), now: NOW });
    expect(g.events.map((e) => e.id)).toEqual(['e1', 'late']); // soonest first
    g = applyGameMessage(g, { type: 'GameEventAnnounced', event: event({ endsAt: NOW + 5 * MIN }), now: NOW });
    expect(g.events).toHaveLength(2);
    g = applyGameMessage(g, { type: 'GameEventCancelled', id: 'late' });
    expect(g.events.map((e) => e.id)).toEqual(['e1']);
    g = applyGameMessage(g, { type: 'ShieldRaised', shield: { id: 's', x: 1, y: 1, w: 8, h: 8, endsAt: NOW + MIN }, now: NOW });
    expect(g.shields).toHaveLength(1);
  });
});

describe('the banner', () => {
  it('is absent with nothing announced, counts down to a start, then to the end', () => {
    expect(banner([], NOW)).toBeNull();
    expect(banner([event({ announcedAt: NOW + 1 })], NOW)).toBeNull(); // not announced yet
    const soon = banner([event({ announcedAt: NOW - 1000, startsAt: NOW + 45_000 })], NOW);
    expect(soon).toMatchObject({ running: false, title: 'Frenzy', detail: 'starts soon', countdown: '45s' });
    const on = banner([event()], NOW);
    expect(on).toMatchObject({ running: true, detail: 'a free pixel every 30s', countdown: '2:00' });
    expect(banner([event({ endsAt: NOW })], NOW)).toBeNull(); // over
  });

  it('shows what is running before what is coming, and the closing Frenzy before its Finale', () => {
    const finale = event({ id: 'finale', kind: 'finale', startsAt: NOW - 50 * MIN, endsAt: NOW + 10 * MIN, refillFactor: 0.5, freeEverySec: undefined as never });
    const coming = event({ id: 'next', announcedAt: NOW - 1, startsAt: NOW + MIN });
    expect(banner([coming, { ...finale, freeEverySec: undefined as never }], NOW)?.id).toBe('finale');
    expect(banner([finale, event({ id: 'closing' })], NOW)?.id).toBe('closing');
    expect(banner([{ ...finale }], NOW)?.detail).toBe('charges refill 2× faster');
  });

  it('marks a Land Rush zone only while it runs', () => {
    const zone = { x: 32, y: 0, w: 32, h: 32 };
    expect(banner([event({ kind: 'land_rush', zone })], NOW)).toMatchObject({ zone, detail: 'every pixel in the marked zone is free' });
    expect(banner([event({ kind: 'land_rush', zone: null, startsAt: NOW + MIN })], NOW)?.zone).toBeNull();
  });
});

describe('whose turn it is', () => {
  it('lets a visitor and a charged player press; counts down for an empty battery', () => {
    expect(turn(game({ me: undefined as never }), null, NOW)).toMatchObject({ can: true });
    expect(turn(game(), null, NOW)).toEqual({ can: true, free: false, waitMs: 0 });
    expect(turn(game({ me: me({ charges: 0 }) }), null, NOW)).toEqual({ can: false, free: false, waitMs: 4 * MIN });
    // The charge has landed by the server's clock even though the screen has not asked yet.
    expect(turn(game({ me: me({ charges: 0, nextChargeAt: NOW - 1 }) }), null, NOW).can).toBe(true);
  });

  it('offers the free pixel of a Frenzy, and of a Land Rush only inside its zone', () => {
    const empty = me({ charges: 0, freeAt: NOW - 1 });
    expect(turn(game({ me: empty, events: [event()] }), { x: 0, y: 0 }, NOW)).toMatchObject({ can: true, free: true });
    // The next free one is 20 s away, the next charge 4 minutes: the sooner one is the wait.
    expect(turn(game({ me: me({ charges: 0, freeAt: NOW + 20_000 }), events: [event()] }), null, NOW)).toEqual({ can: false, free: false, waitMs: 20_000 });
    const rush = event({ kind: 'land_rush', zone: { x: 32, y: 0, w: 32, h: 32 } });
    expect(turn(game({ me: empty, events: [rush] }), { x: 40, y: 5 }, NOW).free).toBe(true);
    expect(turn(game({ me: empty, events: [rush] }), { x: 1, y: 1 }, NOW)).toMatchObject({ can: false });
    // A Land Rush has no pace: the pixel after a free one is free too, with nothing banked and nothing to wait for.
    expect(turn(game({ me: me({ charges: 0, freeAt: null }), events: [rush] }), { x: 40, y: 5 }, NOW)).toEqual({ can: true, free: true, waitMs: 0 });
    // A Frenzy that started after the standing was read: its first free pixel is at its start.
    expect(turn(game({ me: me({ charges: 0, freeAt: null }), events: [event()] }), null, NOW)).toEqual({ can: true, free: true, waitMs: 0 });
    // A Burst is never free.
    expect(turn(game({ me: empty, events: [event()] }), { x: 0, y: 0 }, NOW, true)).toMatchObject({ can: false, free: false });
  });
});

describe('the battery', () => {
  it('says how full it is and when the next charge lands', () => {
    expect(batteryLabel(me(), NOW)).toBe('2 of 3 charges, next in 4:00');
    expect(batteryLabel(me({ charges: 3, refills: [], nextChargeAt: null, fullAt: null }), NOW)).toBe('3 of 3 charges, full');
    expect(refillProgress(me(), NOW)).toBeCloseTo(0.2);
    expect(refillProgress(me({ refills: [], nextChargeAt: null }), NOW)).toBe(0);
  });

  it('fills every charge on its way back on its own timer, side by side', () => {
    expect(pipFills(me(), NOW)).toEqual([1, 1, expect.closeTo(0.2)]);
    const spent = [
      { from: NOW - 4 * MIN, until: NOW + MIN },
      { from: NOW - MIN, until: NOW + 4 * MIN },
      { from: NOW, until: NOW + 10 * MIN },
    ];
    expect(pipFills(me({ charges: 0, refills: spent }), NOW)).toEqual([expect.closeTo(0.8), expect.closeTo(0.2), 0]);
    // One has landed by the clock though the screen has not asked again: its pip is full.
    expect(pipFills(me({ charges: 0, refills: spent }), NOW + 2 * MIN)).toEqual([1, expect.closeTo(0.6), expect.closeTo(0.2)]);
    // More on the way than the battery now holds: the pips show the ones that will land in it.
    expect(pipFills(me({ charges: 0, cap: 2, refills: spent }), NOW)).toEqual([expect.closeTo(0.2), 0]);
  });

  it('asks again at the next charge or event boundary, whichever is first', () => {
    expect(refreshAt(game(), NOW)).toBe(NOW + 4 * MIN);
    expect(refreshAt(game({ events: [event()] }), NOW)).toBe(NOW + 2 * MIN);
    expect(refreshAt(game({ me: me({ charges: 3, nextChargeAt: null }) }), NOW)).toBeNull();
  });
});

describe('shields and armed power-ups', () => {
  it('finds the live shield over a cell', () => {
    const shields = [{ id: 's', x: 4, y: 4, w: 8, h: 8, endsAt: NOW + MIN }];
    expect(shieldAt(shields, { x: 5, y: 11 }, NOW)?.id).toBe('s');
    expect(shieldAt(shields, { x: 12, y: 4 }, NOW)).toBeNull();
    expect(shieldAt(shields, { x: 5, y: 5 }, NOW + MIN)).toBeNull(); // dropped
    expect(shieldAt(shields, null, NOW)).toBeNull();
  });

  it('previews what a Burst and a Shield would cover, clipped like the server clips them', () => {
    const g = game();
    expect(armedRect(g, 'burst', { x: 5, y: 5 }, 64, 64)).toEqual({ x: 4, y: 4, w: 3, h: 3 });
    expect(armedRect(g, 'burst', { x: 0, y: 63 }, 64, 64)).toEqual({ x: 0, y: 62, w: 2, h: 2 });
    expect(armedRect(g, 'shield', { x: 0, y: 0 }, 64, 64)).toEqual(gameplay.shieldRect({ x: 0, y: 0 }, 8, 64, 64));
    expect(armedRect(g, 'second_wind', { x: 5, y: 5 }, 64, 64)).toBeNull();
    expect(armedRect(g, null, { x: 5, y: 5 }, 64, 64)).toBeNull();
  });
});

describe('what the screen says', () => {
  it('names a refusal the server explained, and nothing else', () => {
    expect(refusalMessage('shielded')).toContain('shielded');
    expect(refusalMessage('area')).toContain('Too much');
    expect(refusalMessage('something_new')).toBeUndefined();
    expect(refusalMessage(undefined)).toBeUndefined();
  });

  it('says what a placement did', () => {
    expect(placedMessage(1, undefined)).toBe('Pixel placed.');
    expect(placedMessage(1, { free: true, earned: [], lost: [] })).toBe('Free pixel placed.');
    expect(placedMessage(9, { free: false, earned: ['shield'], lost: [] })).toBe('Burst landed: 9 pixels. You earned Shield.');
    expect(placedMessage(1, { free: false, earned: [], lost: ['burst'] })).toBe('Pixel placed. Slots full: a Burst was lost.');
  });
});

describe('a jump from Quad Pulse', () => {
  it('opens on the region the card linked to', () => {
    expect(jumpTarget('?at=118,40,6,9', 256, 256)).toEqual({ x: 118, y: 40, w: 6, h: 9 });
  });

  it('cuts a region that runs past an edge to the board', () => {
    expect(jumpTarget('?at=250,254,10,10', 256, 256)).toEqual({ x: 250, y: 254, w: 6, h: 2 });
  });

  it('ignores anything malformed, empty or off the board', () => {
    for (const bad of ['', '?at=', '?at=1,2,3', '?at=1,2,3,4,5', '?at=-1,2,3,4', '?at=a,b,c,d', '?at=1,2,0,4', '?at=256,0,1,1', '?at=0,300,1,1', '?at=1.5,2,3,4']) {
      expect(jumpTarget(bad, 256, 256)).toBeNull();
    }
  });
});
