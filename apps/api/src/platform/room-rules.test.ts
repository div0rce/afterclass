// The room's rules (docs/ROOM.md): where a piece may stand, what the window shows, who may come in
// and what a loan takes. Pure, so every case is a table.
import { describe, expect, it } from 'vitest';
import { art, room } from '@quad/core';
import { CATALOG } from './catalog.js';
import { ROOM_CATALOG, STARTER } from './catalog-room.js';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';
import { howOf } from './room.js';

const BARE: room.Layout = { loft: false, nook: false };
const bed = { kind: 'furniture' as const, w: 2, h: 2 };
const fern = { kind: 'furniture' as const, w: 1, h: 1 };
const board = { kind: 'wall' as const, w: 2, h: 1 };
const standing = (itemId: string, surface: room.Surface, x: number, y: number, w = 1, h = 1): room.Standing => ({ itemId, surface, x, y, w, h });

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

describe('the window', () => {
  it('shows the season and the light on the campus clock', () => {
    const zone = 'America/New_York';
    expect(room.skyAt(new Date('2027-01-19T17:00:00Z'), zone)).toEqual({ season: 'winter', light: 'day' }); // noon
    expect(room.skyAt(new Date('2027-01-19T21:30:00Z'), zone)).toEqual({ season: 'winter', light: 'dusk' }); // 4:30 PM
    expect(room.skyAt(new Date('2027-01-20T04:00:00Z'), zone)).toEqual({ season: 'winter', light: 'night' }); // 11 PM
    expect(room.skyAt(new Date('2027-04-10T10:30:00Z'), zone)).toEqual({ season: 'spring', light: 'dawn' }); // 6:30 AM
    expect(room.skyAt(new Date('2027-07-04T23:30:00Z'), zone)).toEqual({ season: 'summer', light: 'dusk' }); // 7:30 PM
    expect(room.skyAt(new Date('2027-10-31T16:00:00Z'), zone)).toEqual({ season: 'fall', light: 'day' });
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

describe('the room shelf', () => {
  const pieces = ROOM_CATALOG.filter((i) => i.kind === 'furniture' || i.kind === 'wall');

  it('is on the shelves with the rest of the catalog, thirty pieces or more', () => {
    for (const item of ROOM_CATALOG) expect(CATALOG, item.id).toContain(item);
    expect(ROOM_CATALOG.length).toBeGreaterThanOrEqual(30);
  });

  it('draws furniture corner-on over the tiles it names, and wall pieces on whole tiles', () => {
    for (const item of pieces) {
      const drawn = item.art as art.PixelArt;
      expect(art.validateArt(item.kind as art.ItemKind, drawn), item.id).not.toBeNull();
      const wide = drawn.rows[0]!.length;
      if (item.kind === 'furniture') {
        const [across, deep] = drawn.foot!;
        expect(wide, item.id).toBe((across + deep) * 16);
        expect(drawn.rows.length, item.id).toBeGreaterThanOrEqual((across + deep) * 8);
        expect(drawn.rows.length, item.id).toBeLessThanOrEqual(64);
        expect(room.footprint(drawn), item.id).toEqual({ w: across, h: deep });
      } else {
        expect([16, 32], item.id).toContain(wide);
        expect([16, 24, 32], item.id).toContain(drawn.rows.length);
      }
    }
  });

  it('stands furniture on its tiles and hangs wall pieces from the top', () => {
    for (const item of pieces) {
      const drawn = item.art as art.PixelArt;
      const rows = drawn.rows;
      const edge = item.kind === 'furniture' ? rows.slice(-(drawn.foot![0] + drawn.foot![1]) * 4).join('') : rows.slice(0, 3).join('');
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
