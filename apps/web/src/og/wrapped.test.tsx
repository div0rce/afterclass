// Semester Wrapped's pictures, rendered for real (docs/WRAPPED.md): a card is a PNG the size of a phone
// story, drawn only from what the API answered for the player whose session asked, and the page's
// link preview carries nobody's numbers. OG_PREVIEW_DIR=<folder> also writes every PNG there to look at.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wrapped } from '@quad/core';
import { CARD_COLOR } from '@/platform/wrapped-art';
import { STORY, numberSize } from './wrapped';

const state = vi.hoisted(() => ({ answer: null as unknown, asked: [] as string[] }));
vi.mock('@/lib/server-api', () => ({
  getJsonAs: async (host: string, path: string, _ms: number, cookie?: string) => (state.asked.push(`${host} ${path} ${cookie ?? ''}`), state.answer),
  serverApiOrigin: () => '',
}));

const OPEN: wrapped.WrappedResponse = {
  state: 'open', campus: 'Rutgers', term: { code: '2027SP', title: 'Spring 2027', opensOn: '2027-05-03' },
  cards: [{ kind: 'days', n: 41 }, { kind: 'streak', n: 9 }, { kind: 'daily', n: 31 }, { kind: 'pixels', n: 1204 }, { kind: 'matches', n: 7 }, { kind: 'drops', n: 3 }, { kind: 'items', n: 12 }, { kind: 'tickets', n: 12460 }],
};

async function png(res: Response, name: string): Promise<{ width: number; height: number }> {
  const bytes = Buffer.from(await res.arrayBuffer());
  const dir = process.env['OG_PREVIEW_DIR'];
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.png`), bytes);
  }
  expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function card(kind: string, cookie: string | null = 'quad_session=abc'): Promise<Response> {
  const { GET } = await import('@/app/(platform)/wrapped/card/[kind]/route');
  return GET(new Request(`http://afterclass.localhost/wrapped/card/${kind}`, { headers: { host: 'afterclass.localhost', ...(cookie ? { cookie } : {}) } }), { params: Promise.resolve({ kind }) });
}

beforeEach(() => {
  state.answer = OPEN;
  state.asked = [];
});

describe('a card as a picture', () => {
  it('draws every kind as a phone story, asking the API as the player whose session it is', async () => {
    for (const kind of wrapped.CARD_KINDS) {
      const res = await card(kind);
      expect(res.status, kind).toBe(200);
      expect(await png(res, `wrapped-${kind}`), kind).toEqual(STORY);
      expect(res.headers.get('content-type')).toBe('image/png');
      // The player's own: no cache keeps it, so the next player on this browser never gets it.
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('content-disposition')).toBe(`inline; filename="afterclass-2027sp-${kind}.png"`);
    }
    expect(new Set(state.asked)).toEqual(new Set(['afterclass.localhost /api/v1/wrapped quad_session=abc']));
    // Eight full-size pictures are drawn here: a busy machine needs more than the usual five seconds.
  }, 60_000);

  it('answers nothing without a session, and never asks the API for one', async () => {
    const res = await card('days', null);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(state.asked).toEqual([]);
  });

  it('answers nothing for a kind that is not a card, before it reaches the API', async () => {
    for (const kind of ['rank', 'days.png', '../wrapped', '']) expect((await card(kind)).status, kind).toBe(404);
    expect(state.asked).toEqual([]);
  });

  it('answers nothing before Wrapped opens, when the API does not answer, and for a card the player does not have', async () => {
    state.answer = { ...OPEN, state: 'early', cards: [] };
    expect((await card('days')).status).toBe(404);
    // Even if cards came with it: only an open Wrapped is drawn.
    state.answer = { ...OPEN, state: 'early' };
    expect((await card('days')).status).toBe(404);
    state.answer = null;
    expect((await card('days')).status).toBe(404);
    state.answer = { ...OPEN, cards: [{ kind: 'days', n: 41 }] };
    expect((await card('tickets')).status).toBe(404);
  });

  it('sets the number as big as its length leaves room for', () => {
    const sizes = ['7', '41', '120', '1,204', '12,460', '1,204,000'].map(numberSize);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(numberSize('7')).toBe(numberSize('41'));
    // Even the longest stays inside the card's width at about 0.8 of its size a character.
    for (const shown of ['41', '120', '12,460', '1,204,000', '99,999,999,999']) expect(shown.length * numberSize(shown) * 0.8, shown).toBeLessThan(STORY.width * 1.2);
  });

  it('lights every kind in its own color', () => {
    expect(new Set(wrapped.CARD_KINDS.map((k) => CARD_COLOR[k])).size).toBe(wrapped.CARD_KINDS.length);
  });
});

describe('the link preview', () => {
  it('is a card of its own that asks the API for nothing', async () => {
    const { default: image, size } = await import('@/app/(platform)/wrapped/opengraph-image');
    expect(await png(await image(), 'wrapped')).toEqual(size);
    const twitter = await import('@/app/(platform)/wrapped/twitter-image');
    expect(twitter.size).toEqual(size);
    expect(state.asked).toEqual([]);
  });
});
