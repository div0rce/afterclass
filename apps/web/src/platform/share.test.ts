import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyLink, shareLink } from './share';

const URL_ = 'https://afterclass.lol/r/ANA123/quad';

function setup(nav: { share?: () => Promise<void>; copy?: () => Promise<void> }) {
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('navigator', { ...(nav.share ? { share: nav.share } : {}), clipboard: { writeText: nav.copy ?? (async () => undefined) } });
  const counted = () => fetch.mock.calls.map((c) => [String(c[0]), JSON.parse(String((c[1] as RequestInit).body))]);
  return { counted };
}

const abort = () => Promise.reject(Object.assign(new Error('closed'), { name: 'AbortError' }));

describe('sharing an invite link', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('counts a finished share sheet once, for its surface', async () => {
    const { counted } = setup({ share: async () => undefined });
    expect(await shareLink('session', 'Play QUAD with me on Afterclass:', URL_)).toBe('shared');
    expect(counted()).toEqual([['/api/v1/shares', { surface: 'session' }]]);
  });

  it('counts nothing when the player closes the sheet, and does not copy', async () => {
    const copy = vi.fn(async () => undefined);
    const { counted } = setup({ share: abort, copy });
    expect(await shareLink('invite', 'x', URL_)).toBe('cancelled');
    expect(counted()).toEqual([]);
    expect(copy).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard when the sheet cannot open, or there is none', async () => {
    const refused = setup({ share: () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) });
    expect(await shareLink('start', 'x', URL_)).toBe('copied');
    expect(refused.counted()).toEqual([['/api/v1/shares', { surface: 'start' }]]);
    vi.unstubAllGlobals();
    const none = setup({});
    expect(await shareLink('session', 'x', URL_)).toBe('copied');
    expect(none.counted()).toEqual([['/api/v1/shares', { surface: 'session' }]]);
  });

  it('copies the text with the link when asked, for a result where the text is the point', async () => {
    const copy = vi.fn<(text: string) => Promise<undefined>>(async () => undefined);
    setup({ copy });
    expect(await shareLink('chain', 'Avalanche Daily Chain 2026-12-06\n9/11 stones', URL_, true)).toBe('copied');
    expect(copy).toHaveBeenCalledWith(`Avalanche Daily Chain 2026-12-06\n9/11 stones\n${URL_}`);
  });

  it('counts nothing when the copy fails', async () => {
    const { counted } = setup({ copy: () => Promise.reject(new Error('denied')) });
    expect(await copyLink('invite', URL_)).toBe('failed');
    expect(counted()).toEqual([]);
  });
});
