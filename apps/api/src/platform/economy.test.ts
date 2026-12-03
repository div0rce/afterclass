// The pure parts of the shop: which shelves an item sits on, ledger page cursors, what playing pays
// according to the reward table, and that the catalog in code is fit to put on sale.
import { describe, expect, it } from 'vitest';
import { art } from '@quad/core';
import { CATALOG } from './catalog.js';
import { readCursor, shelvesOf } from './economy.js';
import { earnByPlaying } from './play.js';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-02T12:00:00.000Z');
const plain = { kind: 'avatar', featured: false, createdAt: new Date(NOW.getTime() - 30 * DAY), maxSupply: null, availableUntil: null, source: 'catalog', gameId: null };

describe('shelvesOf', () => {
  it('puts each kind on its own shelf', () => {
    for (const kind of ['avatar', 'frame', 'banner', 'title']) expect(shelvesOf({ ...plain, kind }, NOW)).toEqual(['profile']);
    expect(shelvesOf({ ...plain, kind: 'emblem' }, NOW)).toEqual(['guild']);
    expect(shelvesOf({ ...plain, kind: 'collectible' }, NOW)).toEqual(['collectibles']);
    expect(shelvesOf({ ...plain, kind: 'reticle', gameId: 'quad' }, NOW)).toEqual(['game']);
  });

  it('adds the shelves an item earns from how it is sold', () => {
    expect(shelvesOf({ ...plain, featured: true }, NOW)).toEqual(['featured', 'profile']);
    expect(shelvesOf({ ...plain, maxSupply: 3 }, NOW)).toEqual(['limited', 'profile']);
    expect(shelvesOf({ ...plain, availableUntil: new Date(NOW.getTime() + DAY) }, NOW)).toEqual(['limited', 'profile']);
    expect(shelvesOf({ ...plain, source: 'community' }, NOW)).toEqual(['community', 'profile']);
  });

  it('calls an item new for 14 days', () => {
    const added = (daysAgo: number) => shelvesOf({ ...plain, createdAt: new Date(NOW.getTime() - daysAgo * DAY) }, NOW);
    expect(added(0)).toContain('new');
    expect(added(13.9)).toContain('new');
    expect(added(14)).not.toContain('new');
  });
});

describe('readCursor', () => {
  it('reads a cursor this API issued and nothing else', () => {
    expect(readCursor('2026-12-02T12:00:00.000Z|abc')).toEqual({ at: NOW, id: 'abc' });
    for (const junk of ['', 'abc', '|abc', '2026-12-02T12:00:00.000Z|', 'yesterday|abc', '2026-12-02T12:00:00.000Z|a|b']) expect(readCursor(junk)).toBeNull();
  });
});

describe('earnByPlaying', () => {
  it('reads every amount from the reward table', () => {
    expect(earnByPlaying(DEFAULT_REWARDS)).toEqual({
      ways: [
        { id: 'quad.place', label: 'Place a pixel on Quad', tickets: 5 },
        { id: 'quad.first_of_day', label: 'First pixel of the day on Quad', tickets: 20 },
      ],
      kinds: ['quad.place', 'quad.first_of_day'],
      cap: 150,
    });
    const changed = earnByPlaying(mergeRewards({ quad: { placement: 2, firstOfDay: 0, dailyCap: 9 } }));
    expect(changed.ways).toEqual([{ id: 'quad.place', label: 'Place a pixel on Quad', tickets: 2 }]);
    expect(changed.cap).toBe(9);
  });
});

describe('the catalog', () => {
  it('holds items that can go on sale as they are', () => {
    expect(new Set(CATALOG.map((item) => item.id)).size).toBe(CATALOG.length);
    for (const item of CATALOG) {
      expect(item.id, item.id).toMatch(/^[a-z0-9_]{3,40}$/);
      expect(art.ITEM_KINDS, item.id).toContain(item.kind);
      // The same check a player's own submission has to pass.
      expect(art.validateArt(item.kind as art.ItemKind, item.art), item.id).not.toBeNull();
      expect(item.name.trim().length, item.id).toBeGreaterThan(0);
      expect(item.price === null || (Number.isInteger(item.price) && item.price >= 0), item.id).toBe(true);
      expect(item.maxSupply === undefined || (Number.isInteger(item.maxSupply) && item.maxSupply > 0), item.id).toBe(true);
      expect(item.availableUntil === undefined || !Number.isNaN(Date.parse(item.availableUntil)), item.id).toBe(true);
      // A game cosmetic names its game, and a slot exists to wear it in.
      if (item.kind === 'reticle') expect(item.gameId, item.id).toBe('quad');
    }
  });

  it('holds every item the reward table gives away, and none of them is for sale', () => {
    for (const milestone of DEFAULT_REWARDS.referral.milestones) {
      if (!milestone.itemId) continue;
      expect(CATALOG.find((item) => item.id === milestone.itemId), milestone.itemId).toMatchObject({ price: null });
    }
  });
});
