import { afterEach, describe, expect, it, vi } from 'vitest';
import { llmsText, siteFor } from './site-map';

afterEach(() => vi.unstubAllEnvs());

function hosts(): void {
  vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
  vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
}

describe('siteFor', () => {
  it('names the platform with https and its public pages', () => {
    hosts();
    const site = siteFor('afterclass.lol', 'http');
    expect(site?.kind).toBe('platform');
    expect(site?.origin).toBe('https://afterclass.lol');
    expect(site?.open).toContain('/');
    expect(site?.open).toContain('/privacy');
    expect(site?.closed).toContain('/admin');
    expect(site?.closed).toContain('/api/');
  });

  it('names a game host with its own pages', () => {
    hosts();
    const site = siteFor('quad.afterclass.lol', 'https');
    expect(site?.kind).toBe('game');
    expect(site?.open).toEqual(['/canvas', '/archives', '/policy']);
    expect(site?.closed).toContain('/moderation');
    // A game host can serve the account pages itself, so it closes those too.
    for (const path of ['/signin', '/settings', '/admin', '/api/']) expect(site?.closed).toContain(path);
  });

  it('never lists a private page as public', () => {
    hosts();
    for (const host of ['afterclass.lol', 'quad.afterclass.lol']) {
      const site = siteFor(host, 'https');
      for (const path of site?.open ?? []) expect(site?.closed.some((closed) => path === closed || path.startsWith(`${closed.replace(/\/$/, '')}/`))).toBe(false);
    }
  });

  it('answers nothing for a host we do not serve or a forged one', () => {
    hosts();
    expect(siteFor('evil.example', 'https')).toBeNull();
    expect(siteFor('afterclass.lol:1@evil.example', 'https')).toBeNull();
    expect(siteFor('', null)).toBeNull();
  });
});

describe('llmsText', () => {
  it('lists the public pages as absolute links and names no person', () => {
    hosts();
    const site = siteFor('afterclass.lol', 'https');
    if (!site) throw new Error('no site');
    const text = llmsText(site);
    expect(text.startsWith('# Afterclass\n')).toBe(true);
    expect(text).toContain('- [Privacy](https://afterclass.lol/privacy)');
    expect(text).not.toMatch(/\/admin|\/settings/);
  });
});
