import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RUTGERS_NB_2026_27, TENANTS } from '@quad/config';
import type { tenant } from '@quad/core';
import { DEFAULT_WEEK1_AT, lineup, loadGames, withStatus } from './games';
import { countdownParts } from './countdown';

const WEEK1 = '2026-12-01T22:00:00.000Z';
const env = { AFTERCLASS_WEEK1_AT: WEEK1, AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };
const at = (iso: string) => Date.parse(iso);
const DAY = 86_400_000;

describe('loadGames', () => {
  it('schedules a game a week, skipping the weeks of winter break, each game running one week', () => {
    const games = loadGames(env);
    expect(games.map((g) => [g.id, g.week, g.releaseAt])).toEqual([
      ['quad', 1, '2026-12-01T22:00:00.000Z'],
      ['rps', 2, '2026-12-08T22:00:00.000Z'],
      ['sixdegrees', 3, '2026-12-15T22:00:00.000Z'],
      ['outbreak', 4, '2026-12-22T22:00:00.000Z'],
      // Dec 29, Jan 5 and Jan 12 are winter break: skipped, and the lineup waits for spring classes.
      ['hitman', 5, '2027-01-19T22:00:00.000Z'],
      ['button', 6, '2027-01-26T22:00:00.000Z'],
    ]);
    games.forEach((g) => expect(at(g.endsAt) - at(g.releaseAt)).toBe(7 * DAY));
  });

  it('puts no release inside the Rutgers winter break', () => {
    // The window from the calendar itself: after fall's last final exam day, before spring's first class day.
    const fall = RUTGERS_NB_2026_27.terms.find((t) => t.code === '2026FA')!;
    const spring = RUTGERS_NB_2026_27.terms.find((t) => t.code === '2027SP')!;
    const lastFinal = fall.finals!.endsOn;
    const localDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: RUTGERS_NB_2026_27.timeZone }).format(new Date(iso));
    // Every Week 01 a Tuesday from Nov to Jan, so each lands a different set of weeks on the break.
    for (let week1 = at('2026-11-03T22:00:00Z'); week1 <= at('2027-01-12T22:00:00Z'); week1 += 7 * DAY) {
      const days = loadGames({ ...env, AFTERCLASS_WEEK1_AT: new Date(week1).toISOString() }).map((g) => localDay(g.releaseAt));
      for (const day of days) expect(day > lastFinal && day < spring.startsOn, `${day} is in winter break`).toBe(false);
    }
  });

  it('enables only Quad by default', () => {
    expect(loadGames(env).filter((g) => g.enabled).map((g) => g.id)).toEqual(['quad']);
  });

  it('puts each game on its own subdomain of the platform host', () => {
    expect(loadGames(env).map((g) => g.url)).toContain('https://sixdegrees.afterclass.lol');
  });

  it('treats an empty platform host as unset', () => {
    expect(loadGames({ AFTERCLASS_PLATFORM_HOST: '  ' })[0]?.url).toBe('https://quad.afterclass.lol');
  });

  it('falls back to the default Week 01 for a missing or invalid date', () => {
    expect(loadGames({ AFTERCLASS_WEEK1_AT: 'not a date' })[0]!.releaseAt).toBe(DEFAULT_WEEK1_AT);
  });

  it('applies operator overrides from AFTERCLASS_GAMES_FILE without a rebuild', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ rps: { releaseAt: '2026-12-09T22:00:00Z', enabled: true } }));
    const rps = loadGames({ ...env, AFTERCLASS_GAMES_FILE: file }).find((g) => g.id === 'rps')!;
    expect(rps).toMatchObject({ releaseAt: '2026-12-09T22:00:00.000Z', endsAt: '2026-12-16T22:00:00.000Z', enabled: true });
  });

  it('ignores an unreadable games file', () => {
    expect(loadGames({ ...env, AFTERCLASS_GAMES_FILE: '/nonexistent/games.json' })).toHaveLength(6);
  });

  it('does not offer a game that no active campus lists', () => {
    const campuses = TENANTS as tenant.TenantConfig[];
    const campus = campuses[0]!;
    campuses[0] = { ...campus, games: ['rps'] };
    try {
      expect(loadGames(env).filter((g) => g.enabled)).toEqual([]);
    } finally {
      campuses[0] = campus;
    }
    expect(loadGames(env).filter((g) => g.enabled).map((g) => g.id)).toEqual(['quad']);
  });
});

describe('withStatus / lineup', () => {
  it('features the live game and counts down to the next release', () => {
    const l = lineup(loadGames(env), at(WEEK1) + DAY);
    expect(l.featured?.id).toBe('quad');
    expect(l.featured?.status).toBe('live');
    expect(l.next?.id).toBe('rps');
    expect(l.games.filter((g) => g.playable).map((g) => g.id)).toEqual(['quad']);
  });

  it('never makes a disabled game playable, even after its release date', () => {
    const later = at(WEEK1) + 20 * DAY; // past RPS and Six Degrees release dates
    const byId = Object.fromEntries(withStatus(loadGames(env), later).map((g) => [g.id, g]));
    expect(byId['rps']).toMatchObject({ status: 'upcoming', playable: false });
    expect(byId['sixdegrees']).toMatchObject({ status: 'upcoming', playable: false });
    expect(byId['quad']).toMatchObject({ status: 'ended', playable: true });
  });

  it('has nothing featured and Quad next before Week 01', () => {
    const l = lineup(loadGames(env), at(WEEK1) - 1000);
    expect(l.featured).toBeNull();
    expect(l.next?.id).toBe('quad');
  });

  it('switches to Week 02 when RPS is enabled and released', () => {
    const games = loadGames(env).map((g) => (g.id === 'rps' ? { ...g, enabled: true } : g));
    const l = lineup(games, at(WEEK1) + 7 * DAY + 1);
    expect(l.featured?.id).toBe('rps');
    expect(l.next?.id).toBe('sixdegrees');
  });

  it('skips a delayed (disabled, past-date) game when picking the next release', () => {
    const l = lineup(loadGames(env), at(WEEK1) + 8 * DAY); // Dec 9: RPS date passed but RPS still disabled
    expect(l.next?.id).toBe('sixdegrees');
  });

  it('honors an archived override', () => {
    const games = loadGames(env).map((g) => (g.id === 'quad' ? { ...g, status: 'archived' as const } : g));
    expect(withStatus(games, at(WEEK1) + DAY)[0]).toMatchObject({ status: 'archived', playable: false });
  });
});

describe('countdownParts', () => {
  it('splits the remaining time', () => {
    expect(countdownParts('2026-12-08T22:00:00Z', at('2026-12-06T20:58:57Z'))).toEqual({
      done: false,
      days: 2,
      hours: 1,
      minutes: 1,
      seconds: 3,
    });
  });

  it('stops at zero once the target passes', () => {
    expect(countdownParts(WEEK1, at(WEEK1) + 5000)).toEqual({ done: true, days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
});
