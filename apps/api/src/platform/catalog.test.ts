// The shop catalog is data, so the checks are about the data: every piece must draw, be findable by
// its id, cost what its rarity says, and be worth owning next to the others.
import { describe, it, expect } from 'vitest';
import { art } from '@quad/core';
import { CATALOG } from './catalog.js';
import { DEFAULT_REWARDS } from './rewards.js';

const PREFIX: Record<art.ItemKind, string> = {
  avatar: 'av_',
  frame: 'frm_',
  banner: 'bnr_',
  title: 'ttl_',
  collectible: 'col_',
  emblem: 'emb_',
  reticle: 'ret_',
  furniture: 'fur_',
  wall: 'wal_',
  floor: 'flr_',
  wallpaper: 'wpr_',
};
const PRICE: Record<string, readonly [number, number]> = {
  common: [50, 150],
  rare: [200, 400],
  epic: [500, 900],
  legendary: [1200, 2000],
};
const pixelItems = CATALOG.flatMap((item) => {
  const drawn = item.art as art.ItemArt;
  return drawn.type === 'pixels' ? [{ item, drawn }] : [];
});

describe('shop catalog', () => {
  it('stocks every kind of item', () => {
    expect(new Set(CATALOG.map((i) => i.kind))).toEqual(new Set(art.ITEM_KINDS));
  });

  it('gives every item a unique id with the prefix of its kind', () => {
    expect(new Set(CATALOG.map((i) => i.id)).size).toBe(CATALOG.length);
    for (const item of CATALOG) expect(item.id, item.id).toMatch(new RegExp(`^${PREFIX[item.kind]}[a-z0-9_]+$`));
  });

  it('gives every item a unique name of at most 28 characters', () => {
    expect(new Set(CATALOG.map((i) => i.name)).size).toBe(CATALOG.length);
    for (const item of CATALOG) {
      expect(item.name.length, item.id).toBeGreaterThan(0);
      expect(item.name.length, item.id).toBeLessThanOrEqual(28);
    }
  });

  it('stores art that is valid for its kind and already in normal form', () => {
    for (const item of CATALOG) expect(art.validateArt(item.kind, item.art), item.id).toEqual(item.art);
  });

  it('prices by rarity: free, earned only, or inside the band', () => {
    for (const item of CATALOG) {
      const band = PRICE[item.rarity];
      expect(band, item.id).toBeDefined();
      if (!band || item.price === null || item.price === 0) continue;
      expect(item.price, item.id).toBeGreaterThanOrEqual(band[0]);
      expect(item.price, item.id).toBeLessThanOrEqual(band[1]);
    }
  });

  it('has every referral reward, and none of them can be bought', () => {
    const rewards = DEFAULT_REWARDS.referral.milestones.flatMap((m) => (m.itemId ? [m.itemId] : []));
    expect(rewards).toEqual(expect.arrayContaining(['frm_ringleader', 'ttl_headliner', 'bnr_marquee']));
    for (const id of rewards) expect(CATALOG.find((i) => i.id === id)?.price, id).toBeNull();
  });

  it('uses every color a piece of pixel art declares', () => {
    for (const { item, drawn } of pixelItems) {
      const used = new Set(drawn.rows.join('').replaceAll('.', ''));
      expect(used.size, item.id).toBe(drawn.palette.length);
    }
  });

  it('paints at least 40 cells of every avatar', () => {
    for (const { item, drawn } of pixelItems) {
      if (item.kind === 'avatar') expect(drawn.rows.join('').replaceAll('.', '').length, item.id).toBeGreaterThanOrEqual(40);
    }
  });

  it('never sells the same art twice', () => {
    const drawn = CATALOG.map((i) => JSON.stringify(i.art));
    expect(new Set(drawn).size).toBe(CATALOG.length);
  });
});
