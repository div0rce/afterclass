import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RUTGERS_NB_2026_27, TENANTS } from '@quad/config';
import type { tenant } from '@quad/core';
import { dailyGameEnabled, dailyPromptSeconds, isEarlyAccess, lineup, loadGames, withStatus } from './games';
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
    games.forEach((g) => expect(at(g.endsAt!) - at(g.releaseAt!)).toBe(7 * DAY));
  });

  it('puts no release inside the Rutgers winter break', () => {
    // The window from the calendar itself: after fall's last final exam day, before spring's first class day.
    const fall = RUTGERS_NB_2026_27.terms.find((t) => t.code === '2026FA')!;
    const spring = RUTGERS_NB_2026_27.terms.find((t) => t.code === '2027SP')!;
    const lastFinal = fall.finals!.endsOn;
    const localDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: RUTGERS_NB_2026_27.timeZone }).format(new Date(iso));
    // Every Week 01 a Tuesday from Nov to Jan, so each lands a different set of weeks on the break.
    for (let week1 = at('2026-11-03T22:00:00Z'); week1 <= at('2027-01-12T22:00:00Z'); week1 += 7 * DAY) {
      const days = loadGames({ ...env, AFTERCLASS_WEEK1_AT: new Date(week1).toISOString() }).map((g) => localDay(g.releaseAt!));
      for (const day of days) expect(day > lastFinal && day < spring.startsOn, `${day} is in winter break`).toBe(false);
    }
  });

  it('enables only Quad by default', () => {
    expect(loadGames(env).filter((g) => g.enabled).map((g) => g.id)).toEqual(['quad']);
  });

  it('puts each game on its own subdomain of the platform host', () => {
    expect(loadGames(env).map((g) => g.url)).toContain('https://sixdegrees.afterclass.lol');
  });

  it('links a game played on the platform root (RPS) to its page there, not a subdomain', () => {
    expect(loadGames(env).find((g) => g.id === 'rps')?.url).toBe('https://afterclass.lol/rps');
    expect(loadGames(env, (slug) => `http://${slug}.afterclass.localhost:3000`, 'http://afterclass.localhost:3000').find((g) => g.id === 'rps')?.url).toBe('http://afterclass.localhost:3000/rps');
  });

  it('treats an empty platform host as unset', () => {
    expect(loadGames({ AFTERCLASS_PLATFORM_HOST: '  ' })[0]?.url).toBe('https://quad.afterclass.lol');
  });

  it('gives no game a date while launch is not set: unset, empty or invalid, pins included', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ rps: { releaseAt: '2026-12-09T22:00:00Z', endsAt: '2026-12-16T22:00:00Z' } }));
    for (const week1 of [undefined, '', '   ', 'not a date']) {
      const games = loadGames({ AFTERCLASS_WEEK1_AT: week1, AFTERCLASS_GAMES_FILE: file });
      expect(games.map((g) => [g.releaseAt, g.endsAt])).toEqual(games.map(() => [null, null]));
    }
  });

  it('counts an invalid launch time as not set, and says so once', async () => {
    vi.resetModules(); // a fresh module: the warning is once per process
    const { launchAt } = await import('@quad/config/games');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(launchAt({ AFTERCLASS_WEEK1_AT: 'next tuesday' })).toBeNull();
    expect(launchAt({ AFTERCLASS_WEEK1_AT: 'next tuesday' })).toBeNull();
    expect(launchAt({})).toBeNull();
    expect(launchAt({ AFTERCLASS_WEEK1_AT: WEEK1 })).toBe(at(WEEK1));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('AFTERCLASS_WEEK1_AT');
    warn.mockRestore();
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

describe('before launch is set', () => {
  const games = loadGames({ AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' });

  it('releases nothing: no game live or ended, nothing next, whatever the clock says', () => {
    for (const now of [at(WEEK1) - DAY, at(WEEK1) + DAY, at('2027-03-01T00:00:00Z')]) {
      const l = lineup(games, now);
      expect(l.games.map((g) => g.status)).toEqual(games.map(() => 'upcoming'));
      expect(l.next).toBeNull();
    }
  });

  it('keeps Quad playable as early access, and only Quad', () => {
    const l = lineup(games, at(WEEK1) + DAY);
    expect(l.featured?.id).toBe('quad');
    expect(l.games.filter((g) => g.playable).map((g) => g.id)).toEqual(['quad']);
    expect(l.games.filter(isEarlyAccess).map((g) => g.id)).toEqual(['quad']);
  });

  it('turns early access into a normal release once launch is set', () => {
    expect(lineup(loadGames(env), at(WEEK1) + DAY).games.filter(isEarlyAccess)).toEqual([]);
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

describe('the daily game', () => {
  it('takes no week in the release schedule', () => {
    expect(loadGames(env).map((g) => g.id)).not.toContain('daily');
    // The season is as long as it was: the daily game adds no week to it.
    expect(Math.max(...loadGames(env).map((g) => g.week))).toBeGreaterThan(0);
    expect(loadGames(env).every((g) => g.week > 0)).toBe(true);
  });

  it('is off until the games file turns it on, and stays off for a game that is not a daily one', () => {
    expect(dailyGameEnabled('daily', env)).toBe(false);
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'games-')), 'games.json');
    writeFileSync(file, JSON.stringify({ daily: { enabled: true }, rps: { enabled: true } }));
    expect(dailyGameEnabled('daily', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(true);
    expect(dailyGameEnabled('rps', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(false);
    expect(dailyGameEnabled('nothing', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(false);
    writeFileSync(file, JSON.stringify({ daily: { enabled: false } }));
    expect(dailyGameEnabled('daily', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(false);
  });

  it('gives each prompt twelve seconds unless the games file sets another clock', () => {
    expect(dailyPromptSeconds('daily', env)).toBe(12);
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'games-')), 'games.json');
    writeFileSync(file, JSON.stringify({ daily: { enabled: true, seconds: 15 } }));
    expect(dailyPromptSeconds('daily', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(15);
    writeFileSync(file, JSON.stringify({ daily: { enabled: true, seconds: 1 } }));
    expect(dailyPromptSeconds('daily', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(12);
  });
});
