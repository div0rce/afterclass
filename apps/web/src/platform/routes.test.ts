import { readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLATFORM_PATHS, chalkLanding, gameOfHost, parseInvite, routePage, schemeFor, siteOrigins } from './routes';
import { listTenants } from '@quad/config';

const env = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };
const route = (host: string, path: string, search = '', proto = 'https') => routePage(host, path, search, proto, env);
const to = (host: string, path: string, search = '') => {
  const r = route(host, path, search);
  return r.kind === 'redirect' ? r.to : null;
};

afterEach(() => vi.unstubAllEnvs());

describe('routePage on the platform root', () => {
  it('serves the homepage, the shared rooms and the legal pages', () => {
    for (const path of ['/', '/signin', '/signin/confirm', '/shop', '/u/mira', '/guilds/owls', '/scores', '/settings', '/schools', '/schools/princeton', '/admin/schools', '/you', '/terms', '/privacy', '/policy', '/passing', '/home', '/home/room']) {
      expect(route('afterclass.lol', path)).toEqual({ kind: 'next' });
    }
  });

  it('serves every page the platform has: one left off the list opens the homepage instead', () => {
    const rooms = readdirSync(new URL('../app/(platform)', import.meta.url), { withFileTypes: true }).filter((e) => e.isDirectory() && !/^[([_]/.test(e.name)).map((e) => `/${e.name}`);
    expect(rooms).toContain('/character');
    for (const room of rooms) expect(route('afterclass.lol', room), room).toEqual({ kind: 'next' });
  });

  it('sends a game page to the game', () => {
    expect(to('afterclass.lol', '/canvas', '?x=3&y=4')).toBe('https://quad.afterclass.lol/canvas?x=3&y=4');
    expect(to('afterclass.lol', '/archives/f26')).toBe('https://quad.afterclass.lol/archives/f26');
  });

  it('sends anything it does not know home, never to another site', () => {
    expect(to('afterclass.lol', '/nope')).toBe('https://afterclass.lol/');
    expect(to('afterclass.lol', '/shopping')).toBe('https://afterclass.lol/'); // a prefix is not a match
  });
});

describe('the link in a text message', () => {
  it('goes to the API on the same host, which records the click and redirects', () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(to('afterclass.lol', '/t/0123456789')).toBe('https://afterclass.lol/api/v1/t/0123456789');
    expect(to('quad.afterclass.lol', '/t/abcdef0123', '?utm=x')).toBe('https://quad.afterclass.lol/api/v1/t/abcdef0123');
  });

  it('is nothing special unless it is exactly a code, or on a host we do not serve', () => {
    for (const path of ['/t/nope', '/t/0123456789/extra', '/t/0123456789abc', '/t/', '/t/ABCDEF0123']) expect(to('afterclass.lol', path)).toBe('https://afterclass.lol/');
    expect(route('evil.example', '/t/0123456789')).toEqual({ kind: 'next' });
  });
});

describe('routePage on a game host', () => {
  it('serves the game and leaves its own pages alone', () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    for (const path of ['/', '/canvas', '/archives', '/moderation']) {
      expect(route('quad.afterclass.lol', path)).toEqual({ kind: 'next' });
    }
  });

  it('sends shared rooms to the platform root', () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(to('quad.afterclass.lol', '/shop')).toBe('https://afterclass.lol/shop');
    expect(to('quad.afterclass.lol', '/guilds/owls', '?tab=members')).toBe('https://afterclass.lol/guilds/owls?tab=members');
    // A mailed school link opened on a game host still lands, token and all.
    expect(to('quad.afterclass.lol', '/schools/confirm', '?token=abc')).toBe('https://afterclass.lol/schools/confirm?token=abc');
  });

  it('brings the player back to the game after signing in', () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(to('quad.afterclass.lol', '/signin')).toBe('https://afterclass.lol/signin?next=https%3A%2F%2Fquad.afterclass.lol%2Fcanvas');
    // An explicit destination is kept (the sign-in page validates it before use).
    expect(to('quad.afterclass.lol', '/signin', '?next=%2Farchives')).toBe('https://afterclass.lol/signin?next=%2Farchives');
  });

  it('maps old Quad addresses to where the page went', () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(to('quad.afterclass.lol', '/profiles/mira')).toBe('https://afterclass.lol/u/mira');
    expect(to('quad.afterclass.lol', '/onboarding')).toBe('https://afterclass.lol/start');
    expect(to('quad.afterclass.lol', '/friends/add')).toBe('https://afterclass.lol/friends');
    expect(to('quad.afterclass.lol', '/guilds/new')).toBe('https://afterclass.lol/guilds');
    expect(to('quad.afterclass.lol', '/leaderboards')).toBe('https://afterclass.lol/scores');
    expect(to('quad.afterclass.lol', '/home')).toBe('https://quad.afterclass.lol/canvas');
    expect(to('quad.afterclass.lol', '/welcome')).toBe('https://quad.afterclass.lol/canvas');
    expect(to('quad.afterclass.lol', '/terms')).toBe('https://afterclass.lol/terms');
    expect(to('quad.afterclass.lol', '/privacy')).toBe('https://afterclass.lol/privacy');
    expect(to('quad.afterclass.lol', '/policy')).toBe('https://afterclass.lol/policy');
  });

  it('leads from a game out to the arcade', () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(to('quad.afterclass.lol', '/afterclass')).toBe('https://afterclass.lol/arcade');
    // The arcade is a platform page, so a game host sends it home like the rest.
    expect(to('quad.afterclass.lol', '/arcade')).toBe('https://afterclass.lol/arcade');
    expect(to('rutgers.localhost', '/afterclass')).toBe('https://rutgers.localhost/');
  });

  it('keeps the port and scheme of a local stack', () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.localhost');
    const r = routePage('quad.afterclass.localhost:8088', '/shop', '', 'http', {});
    expect(r).toEqual({ kind: 'redirect', to: 'http://afterclass.localhost:8088/shop' });
  });
});

describe('routePage on a university host outside the platform', () => {
  it('keeps every page on that host, because it shares no sign-in with the platform', () => {
    for (const path of ['/signin', '/shop', '/canvas', '/settings']) {
      expect(route('rutgers.localhost', path)).toEqual({ kind: 'next' });
    }
    expect(to('rutgers.localhost', '/profiles/mira')).toBe('https://rutgers.localhost/u/mira');
  });

  it('leaves unknown hosts alone', () => {
    expect(route('evil.example', '/signin')).toEqual({ kind: 'next' });
    expect(routePage(null, '/signin', '', 'https', env)).toEqual({ kind: 'next' });
  });
});

describe('schemeFor', () => {
  it('is always https on a public host, whatever the edge forwards', () => {
    expect(schemeFor('afterclass.lol', 'http')).toBe('https');
    expect(schemeFor('quad.afterclass.lol', null)).toBe('https');
  });

  it('allows http only on a local development host', () => {
    expect(schemeFor('afterclass.localhost:8088', 'http')).toBe('http');
    expect(schemeFor('quad.afterclass.localhost:8088', null)).toBe('http');
    expect(schemeFor('afterclass.localhost', 'https')).toBe('https');
  });
});

describe('siteOrigins and gameOfHost', () => {
  it('names the platform and game origins from wherever the request arrived', () => {
    const site = siteOrigins('quad.afterclass.lol', 'https', env);
    expect(site.platform).toBe('https://afterclass.lol');
    expect(site.game('rps')).toBe('https://rps.afterclass.lol');
  });

  it('knows which game a host is', () => {
    expect(gameOfHost('quad.afterclass.lol', env)).toBe('quad');
    expect(gameOfHost('afterclass.lol', env)).toBeNull();
    expect(gameOfHost('nope.afterclass.lol', env)).toBeNull();
    expect(gameOfHost('quad.example.com', env)).toBeNull();
  });
});

describe('parseInvite', () => {
  it('reads a platform invite and a game invite', () => {
    expect(parseInvite('/r/ab12cd34ef')).toEqual({ ref: 'AB12CD34EF', gameId: null });
    expect(parseInvite('/r/AB12CD34EF/quad')).toEqual({ ref: 'AB12CD34EF.quad', gameId: 'quad' });
  });

  it('ignores a game it does not know and anything that is not a code', () => {
    expect(parseInvite('/r/AB12CD34EF/nope')).toEqual({ ref: 'AB12CD34EF', gameId: null });
    expect(parseInvite('/r/ab')).toBeNull();
    expect(parseInvite('/r/AB12CD34EF/quad/extra')).toBeNull();
    expect(parseInvite('/r/..%2F..%2Fevil')).toBeNull();
    expect(parseInvite('/shop')).toBeNull();
  });
});

describe('a chalk address', () => {
  const land = (host: string, path: string) => chalkLanding(host, path, 'https', env);

  it('opens today’s game at its campus, tagged with the zone', () => {
    expect(land('afterclass.lol', '/busch')).toEqual({
      to: 'https://afterclass.lol/daily?campus=rutgers&utm_source=chalk&utm_medium=street&utm_campaign=busch',
      tags: { source: 'chalk', medium: 'street', campaign: 'busch' },
    });
    for (const zone of ['livi', 'cac', 'cook']) expect(land('afterclass.lol', `/${zone}`)?.tags.campaign).toBe(zone);
  });

  it('exists only on the platform host, and only for the exact word', () => {
    expect(land('quad.afterclass.lol', '/busch')).toBeNull();
    expect(land('evil.example', '/busch')).toBeNull();
    expect(chalkLanding(null, '/busch', 'https', env)).toBeNull();
    for (const path of ['/Busch', '/busch/now', '/chalk', '/feed']) expect(land('afterclass.lol', path), path).toBeNull();
  });

  it('never takes a page’s address', () => {
    const zones = listTenants().flatMap((t) => t.launch?.chalk ?? []).map((z) => `/${z.path}`);
    expect(zones.length).toBeGreaterThan(0);
    for (const zone of zones) expect(PLATFORM_PATHS as readonly string[]).not.toContain(zone);
  });
});
