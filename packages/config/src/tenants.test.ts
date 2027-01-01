import { describe, expect, it } from 'vitest';
import { TENANTS, chalkZone } from './tenants.js';
import { tenant } from '@quad/core';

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
      'market', 'settings', 'admin', 'notifications', 'schools', 'you', 'terms', 'privacy', 'partners', 'games', 'unsubscribe', 'avalanche', 'rps', 'squirrels', 'exam', 'sandwich', 'list', 'whats-on', 'daily', 'd',
      'feed', 'arcade', 'room', 'canvas', 'archives', 'moderation', 'learn', 'policy', 'api', 'r', 't', 'mail', 'afterclass', 'profiles', 'onboarding',
      'leaderboards', 'home', 'welcome', 'valentine', 'deadline',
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

describe('the campus words', () => {
  it('names buses a sign can carry, the home routes among them, and a dining hall and a last bus', () => {
    for (const t of TENANTS) {
      if (!t.words) continue;
      const { buses, diningHalls, lastBus } = t.words;
      for (const list of [buses, diningHalls]) {
        expect(list.length, t.slug).toBeGreaterThan(0);
        expect(new Set(list).size, t.slug).toBe(list.length);
      }
      for (const bus of buses) expect(bus.length, bus).toBeLessThanOrEqual(tenant.SIGN_MAX);
      for (const home of t.transit?.homes ?? []) expect(buses, home.zone).toContain(home.weekday);
      expect(lastBus.trim()).not.toBe('');
    }
    expect(TENANTS.find((t) => t.slug === 'rutgers')?.words).toBeDefined();
  });
});

describe('the campus buses', () => {
  it('names a route for every chalked part of campus, short enough for the sign', () => {
    for (const t of TENANTS) {
      if (!t.transit) continue;
      const zones = (t.launch?.chalk ?? []).map((z) => z.name);
      expect(t.transit.homes.map((h) => h.zone).sort(), t.slug).toEqual([...zones].sort());
      for (const sign of [t.transit.weekday, t.transit.weekend, ...t.transit.homes.flatMap((h) => [h.weekday, h.weekend])]) {
        expect(sign.length, sign).toBeGreaterThan(0);
        expect(sign.length, sign).toBeLessThanOrEqual(tenant.SIGN_MAX);
      }
    }
  });

  it('reads the route home by where a player lives and by the campus day of the week', () => {
    const rutgers = TENANTS.find((t) => t.slug === 'rutgers');
    const transit = rutgers?.transit;
    if (!transit) throw new Error('rutgers has no buses');
    const tz = rutgers.timeZone;
    const tuesday = new Date('2027-02-02T17:00:00Z');
    const saturday = new Date('2027-02-06T17:00:00Z');
    expect(tenant.busSign(transit, null, tuesday, tz)).toBe('LX');
    expect(tenant.busSign(transit, 'Busch', tuesday, tz)).toBe('H');
    expect(tenant.busSign(transit, 'Cook/Douglass', tuesday, tz)).toBe('EE');
    expect(tenant.busSign(transit, 'Cook/Douglass', saturday, tz)).toBe('WKND 2');
    expect(tenant.busSign(transit, 'Busch', saturday, tz)).toBe('WKND 1');
    // A part of campus nobody listed rides the campus's own route.
    expect(tenant.busSign(transit, 'Somewhere', tuesday, tz)).toBe('LX');
    // Late Sunday night in New Brunswick is already Monday in UTC: the campus clock decides.
    expect(tenant.busSign(transit, null, new Date('2027-02-08T03:30:00Z'), tz)).toBe('WKND 1');
    expect(tenant.busSign(transit, null, new Date('2027-02-08T05:30:00Z'), tz)).toBe('LX');
  });
});
