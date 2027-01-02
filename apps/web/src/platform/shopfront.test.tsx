// apps/web — the shop as a place (docs/FRONTEND.md §9d-3): which aisle a thing stands in and in what
// order, what its tag says, and the two presses that buy it. Prices and counts are the server's; these
// check that the page repeats them and makes none up.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { art, platform } from '@quad/core';
import { AISLES, FREEZE, Good, PIECE_CELL, Store, aisleOf, askedFor, cellSize, closing, leaving, rankOf, shelved, snug, spoken, stock, tagOf } from './shopfront';
import { BuyKeys, Picture, Short, placeOf, settled } from './shop-tray';
import { KIND_LABEL } from './wardrobe';

const NOW = Date.parse('2027-01-20T12:00:00.000Z');
const dot: art.PixelArt = { type: 'pixels', palette: ['#ffd635'], rows: ['.0.', '.0.', '...'] };
const thing = (id: string, over: Partial<platform.ShopItem> = {}): platform.ShopItem => ({ id, kind: 'furniture', name: id, rarity: 'common', price: 50, art: dot, shelves: [], ...over });
const nothing = (): void => undefined;
const buy = (over: Partial<Parameters<typeof BuyKeys>[0]> = {}): string => renderToStaticMarkup(<BuyKeys price={300} tickets={500} step="look" busy={false} onBuy={nothing} onSpend={nothing} onBack={nothing} {...over} />);
const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const card = { handle: 'mira', look: undefined } as unknown as platform.PlayerCard;

describe('the aisles', () => {
  it('have a place for every kind of thing the shop can sell', () => {
    const keys = new Set(AISLES.map((a) => a.key));
    for (const kind of Object.keys(KIND_LABEL) as art.ItemKind[]) expect(keys.has(aisleOf({ kind, shelves: [] })), kind).toBe(true);
    // What a student made stands with what other students made, whatever it is.
    expect(aisleOf({ kind: 'banner', shelves: ['community'] })).toBe('students');
  });

  it('lose nothing: each thing stands in one aisle, and an empty aisle is not shown', () => {
    const items = [thing('desk'), thing('tiles', { kind: 'floor' }), thing('neon', { kind: 'frame', shelves: ['featured'] }), thing('drawn', { kind: 'title', shelves: ['community'] })];
    const aisles = stock(items);
    expect(aisles.map((a) => a.key)).toEqual(['window', 'room', 'paint', 'frames', 'students']);
    expect(aisles.filter((a) => a.key !== 'window').flatMap((a) => a.items.map((i) => i.id))).toEqual(['desk', 'tiles', 'neon', 'drawn']);
    expect(aisles[0]?.items.map((i) => i.id)).toEqual(['neon']);
  });

  it('end with what they own already, once they own something', () => {
    const aisles = stock([thing('desk', { owned: true }), thing('neon', { kind: 'frame' })]);
    expect(aisles.at(-1)).toMatchObject({ key: 'yours', items: [{ id: 'desk' }] });
    // It still stands on its own shelf, marked.
    expect(aisles.find((a) => a.key === 'room')?.items.map((i) => i.id)).toEqual(['desk']);
    expect(stock([thing('neon')]).some((a) => a.key === 'yours')).toBe(false);
  });

  it('open on what a link asks for: a thing on its shelf, an aisle, or the freeze; and on nothing it does not know', () => {
    const items = [thing('frame.neon', { kind: 'frame' }), thing('owls', { kind: 'emblem' }), thing('drawn by me', { shelves: ['community'] })];
    expect(askedFor('#frame.neon', items)).toEqual({ aisle: 'frames', item: 'frame.neon' });
    expect(askedFor('#drawn%20by%20me', items)).toEqual({ aisle: 'students', item: 'drawn by me' });
    expect(askedFor('#crews', items)).toEqual({ aisle: 'crews' });
    expect(askedFor(`#${FREEZE}`, items)).toEqual({ aisle: 'window', item: FREEZE });
    for (const bad of ['', '#', '#gone', '#titles', '#%E0%A4%A']) expect(askedFor(bad, items), bad).toBeNull();
  });

  it('put what can be bought first, the cheapest nearest, then what is yours, sold out, and only earned', () => {
    const items = [thing('earned', { price: null }), thing('gone', { left: 0, price: 10 }), thing('dear', { price: 900 }), thing('mine', { owned: true, price: 5 }), thing('free', { price: 0 }), thing('cheap', { price: 40 })];
    expect(shelved(items).map((i) => i.id)).toEqual(['free', 'cheap', 'dear', 'mine', 'gone', 'earned']);
  });

  it('keep what is running out by the window, once, and only while it can be had', () => {
    const until = '2027-02-01T05:00:00.000Z';
    const items = [thing('few', { left: 3 }), thing('season', { until }), thing('both', { left: 3, shelves: ['featured'] }), thing('none', { left: 0 }), thing('mine', { left: 3, owned: true }), thing('earned', { until, price: null }), thing('always')];
    expect(leaving(items).map((i) => i.id)).toEqual(['few', 'season']);
  });
});

describe('a price tag', () => {
  it('says the price, and is unlit when it is more than they have', () => {
    expect(tagOf(thing('a', { price: 1500 }), 2000)).toEqual({ text: '1,500', tone: 'price' });
    expect(tagOf(thing('a', { price: 1500 }), 1499)).toEqual({ text: '1,500', tone: 'short' });
    // A visitor is told prices, not that they cannot afford them.
    expect(tagOf(thing('a', { price: 1500 }), null).tone).toBe('price');
    expect(tagOf(thing('a', { price: 0 }), 0)).toEqual({ text: 'Free', tone: 'price' });
  });

  it('never shows a price on what cannot be bought', () => {
    expect(tagOf(thing('a', { owned: true }), 100).text).toBe('Yours');
    expect(tagOf(thing('a', { left: 0 }), 100).text).toBe('Sold out');
    expect(tagOf(thing('a', { price: null }), 100).text).toBe('Earned');
  });

  it('is read out with the name, what it is, and what is left', () => {
    expect(spoken(thing('Open Late', { kind: 'frame', rarity: 'epic', price: 800 }), NOW)).toBe('Open Late, Epic frame, 800 tickets');
    expect(spoken(thing('Stub', { left: 12, price: 1 }), NOW)).toBe('Stub, Common furniture, 1 ticket, 12 left');
    expect(spoken(thing('Snow', { until: '2027-01-23T13:00:00.000Z' }), NOW)).toBe('Snow, Common furniture, 50 tickets, 3 days left');
    expect(spoken(thing('Snow', { until: '2027-01-23T13:00:00.000Z', owned: true }), NOW)).toBe('Snow, Common furniture, yours');
    expect(rankOf({ kind: 'reticle', rarity: 'rare' })).toBe('Rare Quad reticle');
  });

  it('counts down in days, then in hours, and never to zero', () => {
    expect(closing('2027-01-21T12:00:00.000Z', NOW)).toBe('1 day left');
    expect(closing('2027-01-20T14:30:00.000Z', NOW)).toBe('3 hours left');
    expect(closing('2027-01-20T12:00:01.000Z', NOW)).toBe('1 hour left');
  });
});

describe('a drawing on a shelf', () => {
  it('stands at one whole number of pixels to a cell', () => {
    const rows = (w: number, h: number): string[] => Array.from({ length: h }, () => '0'.repeat(w));
    expect(cellSize(rows(16, 16), { w: 112, h: 100 })).toBe(6);
    expect(cellSize(rows(16, 16), { w: 112, h: 100 }, 2)).toBe(2);
    expect(cellSize(rows(90, 60), { w: 112, h: 100 })).toBe(1);
    expect(cellSize(rows(200, 60), { w: 112, h: 100 })).toBe(0.5);
  });

  it('is as big drawn fine as it was drawn coarse: finer cells, not a bigger piece', () => {
    const wide = (drawing: art.PixelArt): string | undefined => /width:(\d+)px/.exec(renderToStaticMarkup(<Good item={{ kind: 'furniture', art: drawing }} card={null} box={{ w: 112, h: 100 }} most={PIECE_CELL} />))?.[1];
    const coarse: art.PixelArt = { type: 'pixels', palette: ['#ffd635'], rows: Array.from({ length: 16 }, () => '0'.repeat(32)) };
    const fine: art.PixelArt = { type: 'pixels', fine: 2, palette: ['#ffd635'], rows: Array.from({ length: 32 }, () => '0'.repeat(64)) };
    expect(wide(coarse)).toBe('64');
    expect(wide(fine)).toBe('64');
  });

  it('touches the board: the empty rows and columns round it are left out', () => {
    expect(snug(['....', '.0..', '.01.', '....'])).toEqual(['0.', '01']);
    expect(snug(['0'])).toEqual(['0']);
    expect(snug(['..', '..'])).toEqual(['..', '..']);
  });
});

describe('the store', () => {
  const draw = (tickets: number | null, freeze = { price: 200, held: 1, max: 2 }): string =>
    renderToStaticMarkup(<Store items={[thing('neon', { shelves: ['featured'], price: 800 }), thing('desk')]} freeze={freeze} player={null} tickets={tickets} now={NOW} onOpen={nothing} />);

  it('names every aisle and lets a keyboard into the one in view only', () => {
    const html = draw(100);
    expect([...html.matchAll(/role="tab" aria-selected="(\w+)"/g)].map((m) => m[1])).toEqual(['true', 'false']);
    expect((html.match(/role="tabpanel"[^>]*inert/g) ?? []).length).toBe(1);
    expect(html).toContain('aria-label="desk, Common furniture, 50 tickets"');
  });

  it('sells the streak freeze by the window, and not past the most a player can hold', () => {
    expect(draw(100)).toContain('aria-label="Streak freeze, 200 tickets, you hold 1 of 2"');
    expect(draw(100, { price: 200, held: 2, max: 2 })).toContain('aria-label="Streak freeze, you hold 2, the most"');
  });
});

describe('buying', () => {
  it('takes two presses, and the key that spends is not where the first one was', () => {
    const first = buy();
    expect(words(first)).toBe('300 tickets Buy');
    expect(first).not.toContain('Spend');
    const second = buy({ step: 'sure' });
    expect(words(second)).toBe('You have 500. After, 200. Spend 300 Back');
    // Buy is the last key of its row; in the next row the last key is Back.
    expect([...second.matchAll(/<button[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['Spend 300', 'Back']);
  });

  it('asks a visitor to sign in, and says free for what is free', () => {
    expect(words(buy({ tickets: null }))).toBe('300 tickets Sign in');
    expect(words(buy({ price: 0 }))).toBe('Free Get it');
  });

  it('cannot be pressed twice while it is on its way', () => {
    expect((buy({ step: 'sure', busy: true }).match(/disabled/g) ?? []).length).toBe(2);
    expect(words(buy({ price: 0, busy: true }))).toContain('Buying…');
  });

  it('keeps one purchase through a lost answer: only a clear yes or no ends it', () => {
    expect(settled({ ok: true, status: 200 })).toBe(true);
    expect(settled({ ok: false, status: 409 })).toBe(true);
    expect(settled({ ok: false, status: 0 })).toBe(false);
    expect(settled({ ok: false, status: 502 })).toBe(false);
  });

  it('says how far off it is, what pays the most, and that tickets are not for sale', () => {
    const earn = [
      { id: 'pixel', label: 'Place a pixel', tickets: 5 },
      { id: 'daily', label: 'Play the daily', tickets: 40 },
      { id: 'rps', label: 'Win at RPS', tickets: 15 },
      { id: 'look', label: 'Look around', tickets: 1 },
    ] as unknown as platform.WalletResponse['earn'];
    const html = words(renderToStaticMarkup(<Short missing={1} earn={earn} onBack={nothing} />));
    expect(html).toContain('You need 1 more ticket.');
    expect(html.indexOf('Play the daily')).toBeLessThan(html.indexOf('Win at RPS'));
    expect(html).not.toContain('Look around');
    expect(html).toContain('Tickets are not sold on their own.');
    expect(html).not.toMatch(/\$|USD/);
  });
});

describe('a thing up close', () => {
  it('leads on to where it goes', () => {
    expect(placeOf(thing('neon', { kind: 'frame', slot: 'frame' }))).toEqual({ wear: true });
    expect(placeOf(thing('bed 1'))).toEqual({ href: '/room?try=bed%201', label: 'Put it in your room' });
    expect(placeOf(thing('tiles', { kind: 'floor' }))).toMatchObject({ label: 'Put it in your room' });
    expect(placeOf(thing('owls', { kind: 'emblem' }))).toMatchObject({ href: '/guilds' });
    expect(placeOf(thing('stub', { kind: 'collectible' }))).toMatchObject({ href: '/locker' });
  });

  it('is shown on them when it is worn, and on the shelf when it is not or nobody is signed in', () => {
    const title = thing('Night Owl', { kind: 'title', art: { type: 'title', text: 'Night Owl', color: '#c77dff' } as art.ItemArt });
    expect(words(renderToStaticMarkup(<Picture item={title} card={card} />))).toBe('@mira Night Owl');
    expect(renderToStaticMarkup(<Picture item={title} card={null} />)).not.toContain('data-mirror');
    expect(renderToStaticMarkup(<Picture item={thing('bed')} card={card} />)).not.toContain('@mira');
  });
});
