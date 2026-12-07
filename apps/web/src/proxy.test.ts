import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from './proxy';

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
});
