// The room's rules (docs/ROOM.md): where a piece may stand, what the window shows, who may come in
// and what a loan takes. Pure, so every case is a table.
import { describe, expect, it } from 'vitest';
import { art, room } from '@quad/core';
import type { ShopItemRow } from '@quad/db';
import { CATALOG, DROPS } from './catalog.js';
import { ROOM_CATALOG, STARTER } from './catalog-room.js';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';
import { forSale, howOf } from './room.js';

const BARE: room.Layout = { loft: false, nook: false };
const bed = { kind: 'furniture' as const, w: 2, h: 2 };
const fern = { kind: 'furniture' as const, w: 1, h: 1 };
const board = { kind: 'wall' as const, w: 2, h: 1 };
const standing = (itemId: string, surface: room.Surface, x: number, y: number, w = 1, h = 1, turn: room.Turn = 0): room.Standing => ({ itemId, surface, x, y, w, h, turn });

describe('where a piece may stand', () => {
  it('keeps furniture on the floor, wall pieces on the wall and pins on the board', () => {
    expect(room.spotProblem(BARE, [], fern, { surface: 'floor', x: 0, y: 0 })).toBeNull();
    expect(room.spotProblem(BARE, [], fern, { surface: 'wall', x: 0, y: 2 })).toBe('kind');
    expect(room.spotProblem(BARE, [], board, { surface: 'floor', x: 0, y: 0 })).toBe('kind');
    expect(room.spotProblem(BARE, [], { kind: 'collectible', w: 1, h: 1 }, { surface: 'board', x: 5, y: 0 })).toBeNull();
    expect(room.spotProblem(BARE, [], { kind: 'collectible', w: 1, h: 1 }, { surface: 'board', x: 6, y: 0 })).toBe('bounds');
    expect(room.spotProblem(BARE, [], { kind: 'avatar', w: 1, h: 1 }, { surface: 'floor', x: 0, y: 0 })).toBe('kind');
  });

  it('holds a floor piece to its whole footprint, across and deep', () => {
    const others = [standing('rug', 'floor', 0, 1, 2, 2)];
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 1, y: 1 })).toBe('taken');
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 1, y: 2 })).toBe('taken');
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 1, y: 0 })).toBeNull(); // behind it
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 2, y: 1 })).toBeNull();
    expect(room.spotProblem(BARE, [], bed, { surface: 'floor', x: 7, y: 0 })).toBe('bounds');
    expect(room.spotProblem(BARE, [], bed, { surface: 'floor', x: 0, y: 4 })).toBe('bounds');
  });

  it('keeps the window and the corkboard clear', () => {
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 4, y: 1 })).toBe('taken');
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 1, y: 0 })).toBe('taken');
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 3, y: 0 })).toBeNull();
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 5, y: 2 })).toBeNull(); // under the window
  });

  it('opens the loft and the nook only when the room has them', () => {
    expect(room.spotProblem(BARE, [], fern, { surface: 'loft', x: 0, y: 0 })).toBe('locked');
    expect(room.spotProblem({ loft: true, nook: false }, [], fern, { surface: 'loft', x: 0, y: 0 })).toBeNull();
    expect(room.spotProblem({ loft: true, nook: false }, [], fern, { surface: 'loft', x: 1, y: 4 })).toBeNull();
    expect(room.spotProblem({ loft: true, nook: false }, [], fern, { surface: 'loft', x: 2, y: 0 })).toBe('bounds');
    expect(room.spotProblem({ loft: true, nook: false }, [], fern, { surface: 'loft', x: 0, y: 5 })).toBe('bounds');
    expect(room.spotProblem(BARE, [], fern, { surface: 'floor', x: 0, y: 5 })).toBe('bounds');
    expect(room.spotProblem({ loft: false, nook: true }, [], fern, { surface: 'floor', x: 0, y: 6 })).toBeNull();
  });

  it('finds the first free spot, or none in a full room', () => {
    expect(room.firstFree(BARE, [], fern)).toEqual({ surface: 'floor', x: 0, y: 0 });
    expect(room.firstFree(BARE, [standing('a', 'floor', 0, 0, 2)], fern)).toEqual({ surface: 'floor', x: 2, y: 0 });
    const full = Array.from({ length: 40 }, (_, i) => standing(`f${i}`, 'floor', i % 8, Math.floor(i / 8)));
    expect(room.firstFree(BARE, full, fern)).toBeNull();
    expect(room.firstFree({ loft: true, nook: false }, full, fern)).toEqual({ surface: 'loft', x: 0, y: 0 });
  });
});

describe('quarters of a tile', () => {
  const futon = { kind: 'furniture' as const, w: 2, h: 1 };

  it('puts a piece on any quarter of the floor, the loft or the wall, and a pin in a whole slot', () => {
    expect(room.STEPS).toBe(4);
    for (const value of [0, 0.25, 0.5, 0.75, 3, 6.75]) expect(room.onGrid('floor', value), String(value)).toBe(true);
    for (const value of [0.1, 0.3, 1 / 3, 0.125, NaN, Infinity]) expect(room.onGrid('floor', value), String(value)).toBe(false);
    for (const surface of ['loft', 'wall'] as const) {
      expect(room.onGrid(surface, 1.75), surface).toBe(true);
      expect(room.onGrid(surface, 1.6), surface).toBe(false);
    }
    expect(room.onGrid('board', 2.25)).toBe(false);
    expect(room.onGrid('board', 2)).toBe(true);
  });

  it('snaps a point to the nearest quarter', () => {
    expect(room.snap(1.1)).toBe(1);
    expect(room.snap(1.13)).toBe(1.25);
    expect(room.snap(1.4)).toBe(1.5);
    expect(room.snap(-0.1)).toBe(-0);
  });

  it('stands a bed exactly between two tiles, and refuses a spot between two steps', () => {
    expect(room.spotProblem(BARE, [], bed, { surface: 'floor', x: 2.5, y: 1.25 })).toBeNull();
    expect(room.spotProblem(BARE, [], bed, { surface: 'floor', x: 2.3, y: 1 })).toBe('bounds');
  });

  it('hangs a wall piece on any quarter, clear of the window and the corkboard to the quarter', () => {
    // The corkboard takes columns 1 and 2, the window 5 and 6, both in the top two rows.
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 3, y: 0.25 })).toBeNull();
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 3.25, y: 0.25 })).toBe('taken');
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 2.75, y: 0.25 })).toBe('taken');
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 4.5, y: 2 })).toBeNull(); // under the window
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 4.5, y: 1.75 })).toBe('taken'); // a quarter over it
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 6.25, y: 2 })).toBe('bounds');
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 3.3, y: 2 })).toBe('bounds');
    // Let go over the window, it hangs beside or under it, as near as it fits.
    const near = room.nearestFit(BARE, [], board, { surface: 'wall', x: 4.5, y: 1.5 }, 8);
    expect(near).toEqual({ surface: 'wall', x: 4.5, y: 2 });
    expect(room.nearestFit(BARE, [], { kind: 'collectible', w: 1, h: 1 }, { surface: 'board', x: 2, y: 0 })).toEqual({ surface: 'board', x: 2, y: 0 });
  });

  it('counts a quarter of a tile shared with another piece as taken, and a shared edge as free', () => {
    const others = [standing('a', 'floor', 2, 1, 2, 2)];
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 3.75, y: 1 })).toBe('taken');
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 4, y: 1 })).toBeNull();
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 1, y: 2.75 })).toBeNull();
    expect(room.spotProblem(BARE, others, fern, { surface: 'floor', x: 1.25, y: 2.75 })).toBe('taken');
  });

  it('keeps a piece inside the walls to the quarter, the rightmost column included', () => {
    expect(room.spotProblem(BARE, [], futon, { surface: 'floor', x: 6, y: 0 })).toBeNull();
    expect(room.spotProblem(BARE, [], futon, { surface: 'floor', x: 6.25, y: 0 })).toBe('bounds');
    expect(room.spotProblem(BARE, [], fern, { surface: 'floor', x: 7, y: 4 })).toBeNull();
    expect(room.spotProblem(BARE, [], fern, { surface: 'floor', x: 7, y: 4.25 })).toBe('bounds');
  });
});

describe('turning a piece', () => {
  const futon = { kind: 'furniture' as const, w: 2, h: 1 };
  const turned = { kind: 'furniture' as const, w: 1, h: 2 };
  const side = (across: number, deep: number): art.PixelView => ({ palette: ['#ffffff'], rows: Array.from({ length: (across + deep) * 8 }, () => '0'.repeat((across + deep) * 16)), foot: [across, deep] });
  const turning: art.PixelArt = { type: 'pixels', ...side(2, 1), turns: [side(1, 2), side(2, 1), side(1, 2)] };
  const still: art.PixelArt = { type: 'pixels', ...side(2, 1) };

  it('goes round in four quarter turns, either way', () => {
    expect(room.TURNS.map((t) => room.nextTurn(t))).toEqual([1, 2, 3, 0]);
    expect(room.TURNS.map((t) => room.nextTurn(t, -1))).toEqual([3, 0, 1, 2]);
    expect(room.isTurn(3)).toBe(true);
    for (const value of [4, -1, 1.5, '1', null, undefined]) expect(room.isTurn(value), String(value)).toBe(false);
  });

  it('swaps across and deep on a quarter and a three-quarter turn, for a piece drawn from every side', () => {
    expect(room.canTurn(turning)).toBe(true);
    expect(room.canTurn(still)).toBe(false);
    expect(room.TURNS.map((t) => room.footprint(turning, t))).toEqual([{ w: 2, h: 1 }, { w: 1, h: 2 }, { w: 2, h: 1 }, { w: 1, h: 2 }]);
    expect(room.footprint(still, 1)).toEqual({ w: 2, h: 1 });
    expect(room.viewOf(turning, 1)).toBe(turning.turns![0]);
    expect(room.viewOf(turning)).toBe(turning);
    expect(room.viewOf(still, 2)).toBe(still);
  });

  it('only turns furniture that has its other sides', () => {
    expect(room.pieceAt({ kind: 'furniture', art: turning }, 1)).toEqual({ kind: 'furniture', w: 1, h: 2 });
    expect(room.pieceAt({ kind: 'furniture', art: still }, 1)).toBeNull();
    expect(room.pieceAt({ kind: 'furniture', art: still })).toEqual({ kind: 'furniture', w: 2, h: 1 });
    expect(room.pieceAt({ kind: 'wall', art: turning }, 2)).toBeNull();
    expect(room.spotProblem(BARE, [], board, { surface: 'wall', x: 3, y: 2, turn: 1 })).toBe('kind');
    expect(room.spotProblem(BARE, [], futon, { surface: 'floor', x: 0, y: 0, turn: 4 as room.Turn })).toBe('kind');
  });

  it('turns about the middle of what the piece takes, so a futon stays on the grid', () => {
    const at = standing('f', 'floor', 3, 2, 2, 1);
    expect(room.turnedSpot(at, 1, turned)).toEqual({ surface: 'floor', x: 3.5, y: 1.5, turn: 1 });
    // And back: the turned piece ends where it began.
    expect(room.turnedSpot({ surface: 'floor', x: 3.5, y: 1.5, w: 1, h: 2 }, 2, futon)).toEqual({ surface: 'floor', x: 3, y: 2, turn: 2 });
    // A square piece does not move at all.
    expect(room.turnedSpot(standing('b', 'floor', 1.25, 0.5, 2, 2), 3, bed)).toEqual({ surface: 'floor', x: 1.25, y: 0.5, turn: 3 });
  });

  it('slides a piece turned against a wall to the nearest spot it fits, and gives up past its reach', () => {
    // A futon against the back wall turned a quarter would stick out of the room by half a tile.
    const want = room.turnedSpot(standing('f', 'floor', 3, 0, 2, 1), 1, turned);
    expect(want).toMatchObject({ x: 3.5, y: -0.5 });
    expect(room.nearestFit(BARE, [], turned, want)).toEqual({ surface: 'floor', x: 3.5, y: 0, turn: 1 });
    // The spot asked for, when it is free.
    expect(room.nearestFit(BARE, [], futon, { surface: 'floor', x: 2.25, y: 3 })).toEqual({ surface: 'floor', x: 2.25, y: 3 });
    // A step into another piece: the nearest free quarter beside it.
    const others = [standing('a', 'floor', 4, 0, 2, 2)];
    expect(room.nearestFit(BARE, others, fern, { surface: 'floor', x: 3.25, y: 0 })).toEqual({ surface: 'floor', x: 3, y: 0 });
    // Nothing free within a tile: no spot.
    const wall = [standing('w', 'floor', 0, 0, 8, 5)];
    expect(room.nearestFit(BARE, wall, fern, { surface: 'floor', x: 3, y: 2 })).toBeNull();
    // The wall has the same steps. A slot of the corkboard is that slot or nothing.
    expect(room.nearestFit(BARE, [], board, { surface: 'wall', x: 3, y: 1 })).toEqual({ surface: 'wall', x: 3, y: 1 });
    expect(room.nearestFit(BARE, [], board, { surface: 'wall', x: 5, y: 1.5 })).toEqual({ surface: 'wall', x: 5, y: 2 }); // out from over the window
    const pin = { kind: 'collectible' as const, w: 1, h: 1 };
    expect(room.nearestFit(BARE, [standing('p', 'board', 2, 0)], pin, { surface: 'board', x: 2, y: 0 })).toBeNull();
  });

  it('reaches as far as it is told when a piece is first set down', () => {
    const others = [standing('a', 'floor', 0, 0, 6, 5)];
    expect(room.nearestFit(BARE, others, futon, { surface: 'floor', x: 1, y: 2 })).toBeNull();
    expect(room.nearestFit(BARE, others, futon, { surface: 'floor', x: 1, y: 2 }, 8)).toEqual({ surface: 'floor', x: 6, y: 2 });
  });
});

describe('under the loft', () => {
  const lofted: room.Layout = { loft: true, nook: false };

  it('is the floor the deck stands over, and a piece half under it is under it', () => {
    expect(room.underLoft(lofted, standing('desk', 'floor', 0, 2, 2, 1))).toBe(true);
    expect(room.underLoft(lofted, standing('bed', 'floor', 1, 4, 2, 1))).toBe(true);
    expect(room.underLoft(lofted, standing('lamp', 'floor', 2, 0))).toBe(false);
  });

  it('is nowhere on the deck or the wall, and nowhere in a room with no loft', () => {
    expect(room.underLoft(lofted, standing('lamp', 'loft', 0, 0))).toBe(false);
    expect(room.underLoft(lofted, standing('poster', 'wall', 0, 0))).toBe(false);
    expect(room.underLoft(BARE, standing('desk', 'floor', 0, 2, 2, 1))).toBe(false);
  });
});

describe('the floors of a building', () => {
  const held = (rows: Record<string, number>): Map<string, number> => new Map(Object.entries(rows));

  it('gives newcomers the highest free floors, in the order they came', () => {
    const plan = room.floorPlan(held({}), new Set(['ana', 'ben', 'cy']), ['ana', 'ben', 'cy']);
    expect(Object.fromEntries(plan.floors)).toEqual({ ana: 1, ben: 2, cy: 3 });
    expect(Object.fromEntries(plan.given)).toEqual({ ana: 1, ben: 2, cy: 3 });
    expect(plan.gone).toEqual([]);
  });

  it('never moves a friend who has a floor, whoever comes or goes', () => {
    // ben is gone and dee is new: ana and cy stay put, and dee takes the floor ben left.
    const plan = room.floorPlan(held({ ana: 1, ben: 2, cy: 3 }), new Set(['ana', 'cy', 'dee']), ['cy', 'dee', 'ana']);
    expect(Object.fromEntries(plan.floors)).toEqual({ ana: 1, cy: 3, dee: 2 });
    expect(plan.gone).toEqual(['ben']);
    expect(Object.fromEntries(plan.given)).toEqual({ dee: 2 });
  });

  it('changes nothing when nobody came or went', () => {
    const plan = room.floorPlan(held({ ana: 4, cy: 9 }), new Set(['ana', 'cy']), ['ana', 'cy']);
    expect(Object.fromEntries(plan.floors)).toEqual({ ana: 4, cy: 9 });
    expect(plan.gone).toEqual([]);
    expect(plan.given.size).toBe(0);
  });

  it('keeps the floor of a friend whose door is shut for now: they are not a newcomer, and not gone', () => {
    const plan = room.floorPlan(held({ ana: 1, ben: 2 }), new Set(['ana', 'ben', 'cy']), ['ana', 'cy']);
    expect(Object.fromEntries(plan.floors)).toEqual({ ana: 1, ben: 2, cy: 3 });
  });

  it('is full at 24 floors: the next friend waits for one to come free', () => {
    const names = Array.from({ length: 26 }, (_, i) => `f${String(i).padStart(2, '0')}`);
    const full = room.floorPlan(held({}), new Set(names), names);
    expect(full.floors.size).toBe(room.FLOORS);
    expect(full.floors.get('f23')).toBe(24);
    expect(full.floors.has('f24')).toBe(false);
    const after = room.floorPlan(full.floors, new Set(names.filter((n) => n !== 'f05')), names);
    expect(after.gone).toEqual(['f05']);
    expect(after.floors.get('f24')).toBe(6); // the floor that came free
    expect(after.floors.has('f25')).toBe(false);
  });

  it('gives no floor to someone who is not a friend, and settles two friends on one floor', () => {
    expect(room.floorPlan(held({}), new Set(['ana']), ['ana', 'zed']).floors.has('zed')).toBe(false);
    const plan = room.floorPlan(held({ ana: 1, ben: 1 }), new Set(['ana', 'ben']), ['ana', 'ben']);
    expect(plan.gone).toEqual(['ben']);
    expect(Object.fromEntries(plan.floors)).toEqual({ ana: 1, ben: 2 });
    // A floor outside the building is given up too.
    expect(room.floorPlan(held({ ana: 40 }), new Set(['ana']), ['ana']).floors.get('ana')).toBe(1);
  });
});

describe('the window', () => {
  it('shows the season and the light on the campus clock', () => {
    const at = (iso: string): unknown => {
      const { season, light } = room.skyAt(new Date(iso), 'America/New_York', { lat: 40.5, lon: -74.45 });
      return { season, light };
    };
    expect(at('2027-01-19T17:00:00Z')).toEqual({ season: 'winter', light: 'day' }); // noon
    expect(at('2027-01-19T21:30:00Z')).toEqual({ season: 'winter', light: 'dusk' }); // 4:30 PM
    expect(at('2027-01-20T04:00:00Z')).toEqual({ season: 'winter', light: 'night' }); // 11 PM
    expect(at('2027-04-10T10:30:00Z')).toEqual({ season: 'spring', light: 'dawn' }); // 6:30 AM
    expect(at('2027-07-04T23:30:00Z')).toEqual({ season: 'summer', light: 'day' }); // 7:30 PM, an hour before the sun is down
    expect(at('2027-07-05T00:30:00Z')).toEqual({ season: 'summer', light: 'dusk' }); // 8:30 PM
    expect(at('2027-10-31T16:00:00Z')).toEqual({ season: 'fall', light: 'day' });
  });
});

describe('who may come in', () => {
  it('is the owner always, friends by default, the campus or nobody by choice', () => {
    expect(room.DEFAULT_ENTRY).toBe('friends');
    for (const entry of room.ENTRIES) expect(room.mayEnter(entry, 'self')).toBe(true);
    expect([room.mayEnter('friends', 'friend'), room.mayEnter('friends', 'other')]).toEqual([true, false]);
    expect([room.mayEnter('campus', 'friend'), room.mayEnter('campus', 'other')]).toEqual([true, true]);
    expect([room.mayEnter('nobody', 'friend'), room.mayEnter('nobody', 'other')]).toEqual([false, false]);
  });
});

describe('a loan', () => {
  it('takes half of what play earns, rounded down, and never more than is owed', () => {
    expect(room.loanPayment(30, 600)).toBe(15);
    expect(room.loanPayment(5, 600)).toBe(2);
    expect(room.loanPayment(1, 600)).toBe(0);
    expect(room.loanPayment(100, 20)).toBe(20);
    expect(room.loanPayment(-50, 600)).toBe(0);
    expect(room.loanPayment(50, 0)).toBe(0);
  });

  it('is only paid by tickets earned playing', () => {
    for (const kind of ['shop.purchase', 'plus.grant', 'catalogue.starter', 'market.sale', 'referral.platform', 'adjustment', room.LOAN_KIND]) expect(room.PLAY_KINDS, kind).not.toContain(kind);
    expect(room.PLAY_KINDS).toEqual(expect.arrayContaining(['quad.place', 'daily.play', 'daily.score']));
  });

  it('comes in order, with amounts from the reward table that an operator can change but not zero', () => {
    expect(room.nextExpansion({ loft: false, nook: false })).toBe('loft');
    expect(room.nextExpansion({ loft: true, nook: false })).toBe('nook');
    expect(room.nextExpansion({ loft: true, nook: true })).toBeNull();
    expect(DEFAULT_REWARDS.room).toEqual({ loft: 600, nook: 1200 });
    expect(mergeRewards({ room: { loft: 0, nook: 900 } }).room).toEqual({ loft: 1, nook: 900 });
  });
});

describe('where an item came from', () => {
  it('names the starter set and drops, and calls anything paid for a purchase', () => {
    expect(howOf('grant', 'room:starter')).toBe('starter');
    expect(howOf('reward', 'drop:abc')).toBe('drop');
    expect(howOf('reward', null)).toBe('reward');
    expect(howOf('purchase', null)).toBe('purchase');
    expect(howOf('market', 'listing')).toBe('purchase');
  });
});

describe('what the shop has for a room', () => {
  const row = (id: string, over: Partial<ShopItemRow> = {}): ShopItemRow => {
    const piece = ROOM_CATALOG.find((i) => i.id === 'fur_twin_xl')!;
    return { id, kind: piece.kind, name: id, description: null, rarity: 'common', price: 100, gameId: null, source: 'catalog', art: piece.art, status: 'active', featured: false, availableUntil: null, maxSupply: null, sold: 0, createdAt: new Date(0), creatorHandle: null, owned: false, ...over };
  };
  const ids = (rows: ShopItemRow[]): string[] => forSale(rows).map((i) => i.id);

  it('leaves out what is owned, sold out, only earned or only from a drop, and what a room cannot hold', () => {
    const dot: art.PixelArt = { type: 'pixels', palette: ['#ffffff'], rows: ['0'] };
    const checks: art.PatternArt = { type: 'pattern', pattern: 'checker', colors: ['#111111', '#eeeeee'] };
    expect(ids([row('desk'), row('mine', { owned: true }), row('gone', { maxSupply: 5, sold: 5 }), row('earned', { price: null }), row(DROPS[0]!)])).toEqual(['desk']);
    const kinds = ['furniture', 'wall', 'collectible', 'floor', 'wallpaper', 'avatar', 'frame', 'banner', 'name'];
    expect(ids(kinds.map((kind, n) => row(kind, { kind, price: n, art: kind === 'floor' || kind === 'wallpaper' ? checks : dot })))).toEqual(['furniture', 'wall', 'collectible', 'floor', 'wallpaper']);
  });

  it('puts what is about to leave first, then the cheapest, and says how many are left or until when', () => {
    const shelf = forSale([row('dear', { price: 900 }), row('cheap', { price: 40 }), row('free', { price: 0 }), row('few', { price: 500, maxSupply: 10, sold: 7 }), row('season', { price: 300, availableUntil: new Date('2027-02-16T10:00:00.000Z') })]);
    expect(shelf.map((i) => i.id)).toEqual(['season', 'few', 'free', 'cheap', 'dear']);
    expect(shelf[0]).toMatchObject({ until: '2027-02-16T10:00:00.000Z', price: 300 });
    expect(shelf[0]).not.toHaveProperty('left');
    expect(shelf[1]).toMatchObject({ left: 3 });
    expect(shelf[3]).not.toHaveProperty('until');
  });

  it('sends a piece whole, with the tiles it takes, so it can be turned while it is tried', () => {
    const [bedForSale] = forSale([row('bed')]);
    expect(bedForSale).toMatchObject({ w: 2, h: 1, kind: 'furniture' });
    expect((bedForSale!.art as art.PixelArt).turns).toHaveLength(3);
  });
});

describe('the room shelf', () => {
  /** What gives light, by name: a new lamp is added here, and nothing else should start to glow. */
  const LAMPS = ['fur_cabinet', 'fur_crt', 'fur_dorm_desk', 'fur_floor_lamp', 'fur_party_cake', 'fur_snack_cart', 'wal_open_sign', 'wal_party_lights', 'wal_string_lights'];
  const pieces = ROOM_CATALOG.filter((i) => i.kind === 'furniture' || i.kind === 'wall');

  it('is on the shelves with the rest of the catalog, thirty pieces or more', () => {
    for (const item of ROOM_CATALOG) expect(CATALOG, item.id).toContain(item);
    expect(ROOM_CATALOG.length).toBeGreaterThanOrEqual(30);
  });

  it('draws every piece of furniture from all four sides, each a drawing the catalog accepts', () => {
    for (const item of pieces.filter((i) => i.kind === 'furniture')) {
      const drawn = item.art as art.PixelArt;
      expect(room.canTurn(drawn), item.id).toBe(true);
      const [across, deep] = drawn.foot!;
      expect(drawn.turns!.map((t) => t.foot), item.id).toEqual([[deep, across], [across, deep], [deep, across]]);
      for (const turn of room.TURNS) {
        const size = room.sizeOf(drawn, turn);
        const { w, h } = room.footprint(drawn, turn);
        expect(size.w, `${item.id} turn ${turn}`).toBe((w + h) * 16);
        expect(size.h, `${item.id} turn ${turn}`).toBeLessThanOrEqual(64);
        // A room's light falls on all of it: every side brings the shadow it throws.
        expect(room.viewOf(drawn, turn).shadow, `${item.id} turn ${turn}`).toBeDefined();
        expect(art.validateArt('furniture', art.oneSide(drawn, turn)), `${item.id} turn ${turn}`).not.toBeNull();
      }
    }
    for (const item of pieces.filter((i) => i.kind === 'wall')) expect(room.canTurn(item.art), item.id).toBe(false);
  });

  it('draws all of it at one fineness, so any two pieces sit together', () => {
    for (const item of pieces) expect((item.art as art.PixelArt).fine, item.id).toBe(art.FINE);
  });

  it('puts a lamp in what gives light, on every side of it, and in nothing else', () => {
    const lit = pieces.filter((i) => (i.art as art.PixelArt).light).map((i) => i.id).sort();
    expect(lit).toEqual(LAMPS);
    for (const item of pieces.filter((i) => i.kind === 'furniture' && lit.includes(i.id))) {
      for (const turn of room.TURNS) expect(room.viewOf(item.art as art.PixelArt, turn).light, `${item.id} turn ${turn}`).toBeDefined();
    }
  });

  it('draws furniture corner-on over the tiles it names, and wall pieces on whole tiles', () => {
    for (const item of pieces) {
      const drawn = item.art as art.PixelArt;
      expect(art.validateArt(item.kind as art.ItemKind, drawn), item.id).not.toBeNull();
      const { w: wide, h: tall } = room.sizeOf(drawn);
      if (item.kind === 'furniture') {
        const [across, deep] = drawn.foot!;
        expect(wide, item.id).toBe((across + deep) * 16);
        expect(tall, item.id).toBeGreaterThanOrEqual((across + deep) * 8);
        expect(tall, item.id).toBeLessThanOrEqual(64);
        expect(room.footprint(drawn), item.id).toEqual({ w: across, h: deep });
      } else {
        expect([16, 32], item.id).toContain(wide);
        expect([16, 24, 32], item.id).toContain(tall);
      }
    }
  });

  it('stands furniture on its tiles and hangs wall pieces from the top', () => {
    for (const item of pieces) {
      const drawn = item.art as art.PixelArt;
      const rows = drawn.rows;
      const edge = item.kind === 'furniture' ? rows.slice(-(drawn.foot![0] + drawn.foot![1]) * 4 * art.FINE).join('') : rows.slice(0, 3 * art.FINE).join('');
      expect(/[^.]/.test(edge), item.id).toBe(true);
    }
  });

  it('has the pieces the plan counts: 20 furniture, 10 for the wall, 8 floors and wallpapers, 6 pins, 10 for the party', () => {
    const party = (id: string): boolean => /^(fur|wal)_party_/.test(id);
    const count = (kind: string): number => ROOM_CATALOG.filter((i) => i.kind === kind && !party(i.id)).length;
    expect(count('furniture')).toBe(20);
    expect(count('wall')).toBe(10);
    expect(count('floor') + count('wallpaper')).toBe(8);
    expect(ROOM_CATALOG.filter((i) => i.id.startsWith('col_pin_'))).toHaveLength(6);
    expect(ROOM_CATALOG.filter((i) => party(i.id))).toHaveLength(10);
  });

  it('never sells a pin: pins are found', () => {
    for (const pin of ROOM_CATALOG.filter((i) => i.kind === 'collectible')) expect(pin.price, pin.id).toBeNull();
  });

  it('sells a party piece only on its days, and gives the favor instead of selling it', () => {
    for (const party of room.PARTIES) {
      const favor = ROOM_CATALOG.find((i) => i.id === party.favor);
      expect(favor?.price, party.favor).toBeNull();
      const sold = ROOM_CATALOG.filter((i) => /^(fur|wal)_party_/.test(i.id) && i.id !== party.favor);
      expect(sold.length).toBeGreaterThan(0);
      for (const item of sold) {
        expect(item.price, item.id).toBeGreaterThan(0);
        // On the shelves before the party's first day starts on any campus clock from the Atlantic coast to Hawaii, until its last has ended on all.
        expect(Date.parse(item.availableFrom!), item.id).toBeLessThanOrEqual(Date.parse(`${party.from}T00:00:00-04:00`));
        expect(Date.parse(item.availableUntil!), item.id).toBeGreaterThanOrEqual(Date.parse(`${party.until}T24:00:00-10:00`));
      }
    }
  });

  it('knows which party is on a campus day', () => {
    expect(room.partyOn('2027-02-11')).toBeNull();
    expect(room.partyOn('2027-02-12')?.name).toBe('Snow Day');
    expect(room.partyOn('2027-02-14')?.id).toBe('2027-02');
    expect(room.partyOn('2027-02-15')).toBeNull();
  });

  it('starts every room with pieces that exist, are free, and fit where they stand', () => {
    const layout: room.Layout = { loft: false, nook: false };
    const placed: room.Standing[] = [];
    for (const id of STARTER.grant) expect(ROOM_CATALOG.find((i) => i.id === id)?.price, id).toBe(0);
    for (const p of STARTER.place) {
      const item = ROOM_CATALOG.find((i) => i.id === p.itemId)!;
      const size = room.footprint(item.art as art.ItemArt);
      expect(room.spotProblem(layout, placed, { kind: item.kind as art.ItemKind, ...size }, p), p.itemId).toBeNull();
      placed.push({ ...p, ...size });
    }
    expect(STARTER.grant.length).toBeGreaterThan(STARTER.place.length); // something is left to place
  });
});
