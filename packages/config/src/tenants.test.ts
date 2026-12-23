import { describe, expect, it } from 'vitest';
import { TENANTS, chalkZone } from './tenants.js';

describe('chalk addresses', () => {
  it('finds the campus and zone of a one-word address, and nothing else', () => {
    expect(chalkZone('/busch')).toMatchObject({ tenant: { slug: 'rutgers' }, zone: { path: 'busch', name: 'Busch' } });
    expect(chalkZone('/cook/')?.zone.path).toBe('cook');
    for (const path of ['/', '/Busch', '/busch/extra', '/busch.html', '/buschh', '/feed', '//busch', '/busch?x=1']) expect(chalkZone(path), path).toBeNull();
  });

  it('belongs to one campus only, is one easy word, and never shadows a page', () => {
    // Every root path the web app serves or redirects (apps/web/src/platform/routes.ts), and the
    // prefixes the proxy and the API own.
    const taken = new Set([
      'signin', 'start', 'u', 'shop', 'locker', 'friends', 'guilds', 'scores', 'achievements', 'events', 'invite', 'ambassadors', 'plus', 'store', 'workshop',
      'market', 'settings', 'admin', 'notifications', 'schools', 'you', 'terms', 'privacy', 'partners', 'games', 'unsubscribe', 'avalanche', 'rps', 'daily', 'd',
      'feed', 'arcade', 'room', 'canvas', 'archives', 'moderation', 'learn', 'policy', 'api', 'r', 't', 'mail', 'afterclass', 'profiles', 'onboarding',
      'leaderboards', 'home', 'welcome',
    ]);
    const seen = new Set<string>();
    for (const tenant of TENANTS) {
      for (const zone of tenant.launch?.chalk ?? []) {
        expect(zone.path, zone.path).toMatch(/^[a-z][a-z0-9]{1,15}$/);
        expect(taken.has(zone.path), `${zone.path} is a page`).toBe(false);
        expect(seen.has(zone.path), `${zone.path} is used twice`).toBe(false);
        seen.add(zone.path);
      }
    }
    expect([...seen]).toEqual(['busch', 'livi', 'cac', 'cook']);
  });

  it('keeps the launch dates in order', () => {
    for (const tenant of TENANTS) {
      if (!tenant.launch) continue;
      const { day, readDay, players } = tenant.launch;
      expect(day < readDay).toBe(true);
      expect(players.map((p) => p.by)).toEqual([...players.map((p) => p.by)].sort());
      for (const p of players) expect(p.worry === undefined || p.worry < p.hit).toBe(true);
    }
  });
});
