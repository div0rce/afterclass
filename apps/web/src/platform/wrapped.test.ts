import { afterEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_YOU, ROOMS, roomOfPath } from './rooms';
import { PLATFORM_PATHS, routePage } from './routes';
import { handedWord, opensLine } from './wrapped';
import { cardSrc, shareCard } from './wrapped-share';

const INPUT = { src: cardSrc('days'), name: 'afterclass-2027sp-days.png', text: '41 days you showed up, Spring 2027' };

function setup(nav: { share?: (data: ShareData) => Promise<void>; canShare?: (data: ShareData) => boolean }, image: Response | Error = new Response(new Blob(['png']), { status: 200 })) {
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith('/wrapped/card/')) {
      if (image instanceof Error) throw image;
      return image;
    }
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('navigator', nav);
  const saved: File[] = [];
  return { saved, save: (file: File) => void saved.push(file), counted: () => fetch.mock.calls.filter((c) => c[0] === '/api/v1/shares').map((c) => JSON.parse(String((c as unknown as [string, RequestInit])[1].body))), fetched: () => fetch.mock.calls.map((c) => c[0]) };
}

describe('sharing a card', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('hands the picture itself to the share sheet, and counts it once', async () => {
    const share = vi.fn(async (_: ShareData) => undefined);
    const page = setup({ share, canShare: () => true });
    expect(await shareCard(INPUT, page.save)).toBe('shared');
    const sent = share.mock.calls[0]?.[0] as ShareData;
    expect(sent.text).toBe(INPUT.text);
    expect(sent.files?.map((f) => [f.name, f.type])).toEqual([[INPUT.name, 'image/png']]);
    expect(page.fetched()[0]).toBe(cardSrc('days'));
    expect(page.counted()).toEqual([{ surface: 'wrapped' }]);
    expect(page.saved).toEqual([]);
  });

  it('hands over the file fetched before the tap without asking again, so the sheet opens while the tap counts', async () => {
    const share = vi.fn(async (_: ShareData) => undefined);
    const page = setup({ share, canShare: () => true });
    const held = new File(['png'], INPUT.name, { type: 'image/png' });
    expect(await shareCard({ ...INPUT, ready: Promise.resolve(held) }, page.save)).toBe('shared');
    expect((share.mock.calls[0]?.[0] as ShareData).files).toEqual([held]);
    expect(page.fetched().filter((url) => url.startsWith('/wrapped/card/'))).toEqual([]);
  });

  it('sets one sitting\'s pictures apart from the last, so a change of account asks again', () => {
    expect(cardSrc('days')).toBe('/wrapped/card/days');
    expect(cardSrc('days', 'k1')).toBe('/wrapped/card/days?m=k1');
  });

  it('counts nothing and saves nothing when the player closes the sheet', async () => {
    const page = setup({ share: () => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' })), canShare: () => true });
    expect(await shareCard(INPUT, page.save)).toBe('cancelled');
    expect(page.counted()).toEqual([]);
    expect(page.saved).toEqual([]);
  });

  it('saves the picture where files cannot be shared, and does not call that a share', async () => {
    for (const nav of [{}, { share: async () => undefined }, { share: async () => undefined, canShare: () => false }, { share: () => Promise.reject(new Error('no')), canShare: () => true }]) {
      const page = setup(nav);
      expect(await shareCard(INPUT, page.save)).toBe('saved');
      expect(page.saved.map((f) => f.name)).toEqual([INPUT.name]);
      expect(page.counted()).toEqual([]);
      vi.unstubAllGlobals();
    }
  });

  it('fails plainly when the picture cannot be had', async () => {
    for (const image of [new Response('No card here.', { status: 404 }), new Error('offline')]) {
      const page = setup({ share: async () => undefined, canShare: () => true }, image);
      expect(await shareCard(INPUT, page.save)).toBe('failed');
      expect(page.counted()).toEqual([]);
      expect(page.saved).toEqual([]);
      vi.unstubAllGlobals();
    }
    const page = setup({});
    expect(await shareCard(INPUT, () => { throw new Error('blocked'); })).toBe('failed');
    expect(page.counted()).toEqual([]);
  });
});

describe('what the page says', () => {
  it('names the day it opens as the campus writes it, on any clock', () => {
    expect(opensLine('2027-05-03')).toBe('Opens May 3.');
    expect(opensLine('2026-12-10')).toBe('Opens December 10.');
  });

  it('says what the Share key did', () => {
    expect([null, 'shared', 'saved', 'failed', 'cancelled'].map((r) => handedWord(r as Parameters<typeof handedWord>[0]))).toEqual(['Share', 'Shared', 'Saved', 'Try again', 'Share']);
  });
});

describe('where it lives', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is a room of the platform, under You', () => {
    expect(PLATFORM_PATHS).toContain('/wrapped');
    expect(ROOMS.wrapped.href).toBe('/wrapped');
    expect(roomOfPath('/wrapped')).toBe('wrapped');
    expect(AVATAR_YOU).toContain('wrapped');
  });

  it('is sent to the platform root from a game host, its card pictures too, so the session is there to read', () => {
    const env = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(routePage('afterclass.lol', '/wrapped', '', 'https', env)).toEqual({ kind: 'next' });
    expect(routePage('afterclass.lol', '/wrapped/card/days', '', 'https', env)).toEqual({ kind: 'next' });
    expect(routePage('quad.afterclass.lol', '/wrapped', '', 'https', env)).toEqual({ kind: 'redirect', to: 'https://afterclass.lol/wrapped' });
  });
});
