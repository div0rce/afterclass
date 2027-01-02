// The shop has one way in: every place where something is bought, sold or made stands in one row, on every
// one of their pages, and a counter that is closed is not in it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNTERS, countersOpen, isCounter } from './shop-counters';

let player: object | null = null;
vi.mock('./player', () => ({ usePlayer: () => ({ player, refresh: () => Promise.resolve() }) }));
const { ShopRow } = await import('./shop-row');
const { Room } = await import('./ui');
const { ROOMS } = await import('./rooms');

const hrefs = (html: string): (string | undefined)[] => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

beforeEach(() => {
  player = { market: true };
});

describe('the shop\'s counters', () => {
  it('hold every place something is bought, sold, made or kept', () => {
    expect(COUNTERS.map((c) => ROOMS[c.room].href)).toEqual(['/shop', '/store', '/market', '/workshop', '/plus', '/locker']);
  });

  it('light the one the player is at, and only that one', () => {
    for (const c of COUNTERS) {
      const html = renderToStaticMarkup(<ShopRow here={c.room} />);
      expect(hrefs(html)).toHaveLength(COUNTERS.length);
      expect(html.split('aria-current="page"')).toHaveLength(2);
    }
  });

  it('leave the market out while it is closed, except to somebody standing in it', () => {
    player = {};
    expect(hrefs(renderToStaticMarkup(<ShopRow here="shop" />))).not.toContain('/market');
    expect(hrefs(renderToStaticMarkup(<ShopRow here="market" />))).toContain('/market');
    expect(countersOpen({ market: false }, 'shop')).toHaveLength(COUNTERS.length - 1);
  });

  it('stand on the shelves and on every page that is a counter, and on no other room', () => {
    for (const c of COUNTERS.filter((one) => one.room !== 'shop')) expect(renderToStaticMarkup(<Room room={c.room}>x</Room>), c.room).toContain('class="cn-row"');
    expect(renderToStaticMarkup(<Room room="friends">x</Room>)).not.toContain('cn-row');
    expect(isCounter('friends')).toBe(false);
    // The shelves fill the screen with no marquee, so that page carries the row itself.
    expect(readFileSync(fileURLToPath(new URL('../app/(platform)/shop/page.tsx', import.meta.url)), 'utf8')).toContain('<ShopRow here="shop" />');
  });
});
