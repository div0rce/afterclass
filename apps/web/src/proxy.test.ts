import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GAMES } from '@quad/config';
import { config, proxy } from './proxy';

afterEach(() => vi.unstubAllEnvs());

const open = (url: string, cookie?: string) => {
  vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
  const { host } = new URL(url);
  return proxy(new NextRequest(url, { headers: { host, 'x-forwarded-proto': 'https', ...(cookie ? { cookie } : {}) } }));
};

describe('the proxy and growth measurement', () => {
  it('lands an invite link with the invite tag, so the landing counts one open', () => {
    const res = open('https://afterclass.lol/r/ABC123/quad');
    expect(res.headers.get('location')).toBe('https://quad.afterclass.lol/?utm_source=invite&utm_medium=link');
    expect(res.cookies.get('ac_ref')?.value).toBe('ABC123.quad');
  });

  // Jan 2, 2027: a challenge to any game but Quad led to a subdomain that game does not have.
  it('lands an invite to every game on a page there is', () => {
    for (const game of GAMES) {
      const to = new URL(open(`https://afterclass.lol/r/ABC123/${game.id}`).headers.get('location') ?? '');
      expect(to.search, game.id).toBe('?utm_source=invite&utm_medium=link');
      if (game.id === 'quad') expect(to.origin).toBe('https://quad.afterclass.lol');
      else expect(to.origin + to.pathname, game.id).toBe(`https://afterclass.lol${game.path ?? '/party'}`);
      expect(open(to.toString()).headers.get('location'), game.id).toBeNull();
    }
  });

  it('lands an invite to the removed Avalanche on the homepage, and leaves its old page to the 404', () => {
    const res = open('https://afterclass.lol/r/ABC123/avalanche');
    expect(res.headers.get('location')).toBe('https://afterclass.lol/?invited=1&utm_source=invite&utm_medium=link');
    expect(res.cookies.get('ac_ref')?.value).toBe('ABC123');
    expect(open('https://afterclass.lol/games/avalanche').headers.get('location')).toBeNull();
    expect(open('https://afterclass.lol/avalanche').headers.get('location')).toBeNull();
  });

  it('lands a platform invite on the invited homepage, tagged so the open is counted', () => {
    const res = open('https://afterclass.lol/r/ABC123');
    expect(res.headers.get('location')).toBe('https://afterclass.lol/?invited=1&utm_source=invite&utm_medium=link');
    expect(res.cookies.get('ac_ref')?.value).toBe('ABC123');
  });

  it('keeps the first tagged link as clean tags, and never a later one', () => {
    const first = open('https://afterclass.lol/?utm_source=Instagram&utm_medium=social&utm_campaign=me@x.edu');
    const saved = first.cookies.get('ac_src');
    expect(saved?.value).toBe('instagram/social');
    expect(saved?.httpOnly).toBe(true);
    expect(open('https://afterclass.lol/?utm_source=tiktok', 'ac_src=instagram/social').cookies.get('ac_src')).toBeUndefined();
    expect(open('https://afterclass.lol/').cookies.get('ac_src')).toBeUndefined();
  });

  it('sends a chalk address to today’s game and keeps its zone as the first-touch tags', () => {
    const res = open('https://afterclass.lol/livi');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://afterclass.lol/daily?campus=rutgers&utm_source=chalk&utm_medium=street&utm_campaign=livi');
    expect(res.cookies.get('ac_src')?.value).toBe('chalk/street/livi');
    // An earlier tagged link stays the first touch.
    expect(open('https://afterclass.lol/livi', 'ac_src=instagram/social').cookies.get('ac_src')).toBeUndefined();
    // On a game host the word is not a chalk address.
    expect(open('https://quad.afterclass.lol/livi').headers.get('location') ?? '').not.toContain('utm_source=chalk');
  });
});

describe('the proxy and static files', () => {
  const runs = (path: string): boolean => new RegExp(`^${config.matcher[0] ?? ''}$`).test(path);

  it("leaves a shop's logo and image alone, so the file itself is served", () => {
    expect(runs('/sponsors/sample-shop.svg')).toBe(false);
    expect(runs('/sponsors/name.png')).toBe(false);
    expect(runs('/mail/logo.png')).toBe(false);
  });

  it('still runs on pages', () => {
    expect(runs('/partners')).toBe(true);
    expect(runs('/partners/plan/abc')).toBe(true);
    expect(runs('/feed')).toBe(true);
  });
});
