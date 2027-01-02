import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RUTGERS_NB_2026_27, TENANTS, titleOf } from '@quad/config';
import type { tenant } from '@quad/core';
import { inAppToo, valentineStatus } from '@quad/config/games';
import { adultCovers, announced, arcade, dailyGameEnabled, dailyPromptSeconds, isEarlyAccess, lineup, loadGames, loadWeeks, openArcade, openDuels, openRooms, readArcade, shelf, valentineAnnounced, weekSlots, withStatus, type ShelfEntry } from './games';
import { countdownParts } from './countdown';
import { coverOf } from './covers';

const WEEK1 = '2026-12-01T22:00:00.000Z';
const env = { AFTERCLASS_WEEK1_AT: WEEK1, AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };
const at = (iso: string) => Date.parse(iso);
const DAY = 86_400_000;

describe('loadGames', () => {
  it('opens Week 01 at launch and every later week on a Monday at campus midnight, skipping winter break', () => {
    const games = loadGames(env);
    expect(games.map((g) => [g.id, g.week, g.releaseAt, g.endsAt])).toEqual([
      // Launch is a Tuesday at 5 pm; the week closes when Friday ends on campus (05:00Z is midnight in New York).
      ['quad', 1, '2026-12-01T22:00:00.000Z', '2026-12-05T05:00:00.000Z'],
      ['rps', 2, '2026-12-07T05:00:00.000Z', '2026-12-12T05:00:00.000Z'],
      ['bracket', 3, '2026-12-14T05:00:00.000Z', '2026-12-19T05:00:00.000Z'],
      // The Hunt is staged: staff open it, so it has no release date of its own (its planned week is on the schedule).
    ]);
  });

  it('follows the spring plan from a Jan 19 launch: Jan 25, Feb 1, Feb 8, Feb 15, and no week in spring recess', () => {
    const day = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: RUTGERS_NB_2026_27.timeZone }).format(new Date(ms));
    const slots = weekSlots(at('2027-01-19T05:00:00Z'), 9);
    expect(slots.map((s) => day(s.startsAt))).toEqual(['2027-01-19', '2027-01-25', '2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22', '2027-03-01', '2027-03-08', '2027-03-22']);
    // Every week closes as its Friday ends: the last day in it is a Friday.
    for (const s of slots) expect(new Date(s.endsAt - 1).toLocaleDateString('en-US', { timeZone: RUTGERS_NB_2026_27.timeZone, weekday: 'long' })).toBe('Friday');
  });

  it('runs a launch on a weekend through the following Friday, and starts Week 02 the Monday after', () => {
    const day = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: RUTGERS_NB_2026_27.timeZone }).format(new Date(ms));
    for (const launch of ['2027-01-23T17:00:00Z', '2027-01-24T17:00:00Z']) {
      const [one, two] = weekSlots(at(launch), 2);
      expect([day(one!.endsAt - 1), day(two!.startsAt)]).toEqual(['2027-01-29', '2027-02-01']);
    }
  });

  it('puts no release inside the Rutgers winter break', () => {
    // The window from the calendar itself: after fall's last final exam day, before spring's first class day.
    const fall = RUTGERS_NB_2026_27.terms.find((t) => t.code === '2026FA')!;
    const spring = RUTGERS_NB_2026_27.terms.find((t) => t.code === '2027SP')!;
    const lastFinal = fall.finals!.endsOn;
    const localDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: RUTGERS_NB_2026_27.timeZone }).format(new Date(iso));
    // Every Week 01 a Tuesday from Nov to Jan, so each lands a different set of weeks on the break.
    for (let week1 = at('2026-11-03T22:00:00Z'); week1 <= at('2027-01-12T22:00:00Z'); week1 += 7 * DAY) {
      // Week 01 is wherever the operator put it; every week after it is the schedule's own.
      const days = loadWeeks({ ...env, AFTERCLASS_WEEK1_AT: new Date(week1).toISOString() }).slice(1).map((w) => localDay(w.startsAt!));
      for (const day of days) expect(day > lastFinal && day < spring.startsOn, `${day} is in winter break`).toBe(false);
    }
  });

  it('keeps a re-run week open until an operator names its game, and takes only a registered weekly game', () => {
    expect(loadWeeks(env).map((w) => [w.week, w.gameId, w.rerun])).toEqual([[1, 'quad', false], [2, 'rps', false], [3, 'bracket', false], [4, null, true], [5, 'hunt', false]]);
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ schedule: { 4: 'rps', 6: 'quad', 7: 'daily', 8: 'nope', 3: 'quad' } }));
    const weeks = loadWeeks({ ...env, AFTERCLASS_GAMES_FILE: file });
    // Week 3 stays the bracket's own; the daily game and an unknown id fill nothing.
    expect(weeks.map((w) => [w.week, w.gameId, w.rerun])).toEqual([[1, 'quad', false], [2, 'rps', false], [3, 'bracket', false], [4, 'rps', true], [5, 'hunt', false], [6, 'quad', true]]);
    const rps = loadGames({ ...env, AFTERCLASS_GAMES_FILE: file }).find((g) => g.id === 'rps')!;
    expect(rps.runs.map((r) => [r.week, r.releaseAt])).toEqual([[2, '2026-12-07T05:00:00.000Z'], [4, '2026-12-21T05:00:00.000Z']]);
    // The schedule entry is not a game: the registry is as long as it was.
    expect(loadGames({ ...env, AFTERCLASS_GAMES_FILE: file })).toHaveLength(3);
  });

  it('enables only Quad by default', () => {
    expect(loadGames(env).filter((g) => g.enabled).map((g) => g.id)).toEqual(['quad']);
  });

  it('puts each game on its own subdomain of the platform host', () => {
    expect(loadGames(env).map((g) => g.url)).toContain('https://quad.afterclass.lol');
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
    // A pinned start with no pinned end runs five days, as a Monday to Friday week does.
    expect(rps).toMatchObject({ releaseAt: '2026-12-09T22:00:00.000Z', endsAt: '2026-12-14T22:00:00.000Z', enabled: true });
  });

  it('ignores an unreadable games file', () => {
    expect(loadGames({ ...env, AFTERCLASS_GAMES_FILE: '/nonexistent/games.json' })).toHaveLength(3);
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
    const later = at(WEEK1) + 20 * DAY; // past the RPS and bracket release dates
    const byId = Object.fromEntries(withStatus(loadGames(env), later).map((g) => [g.id, g]));
    expect(byId['rps']).toMatchObject({ status: 'upcoming', playable: false });
    expect(byId['bracket']).toMatchObject({ status: 'upcoming', playable: false });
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
    expect(l.next?.id).toBe('bracket');
  });

  it('skips a delayed (disabled, past-date) game when picking the next release', () => {
    const l = lineup(loadGames(env), at(WEEK1) + 8 * DAY); // Dec 9: RPS date passed but RPS still disabled
    expect(l.next?.id).toBe('bracket');
  });

  it('is live again in a re-run week and ended between its weeks, playable throughout', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ schedule: { 4: 'quad' } }));
    const games = loadGames({ ...env, AFTERCLASS_GAMES_FILE: file });
    const quadAt = (iso: string) => withStatus(games, at(iso)).find((g) => g.id === 'quad')!;
    expect(quadAt('2026-12-03T12:00:00Z')).toMatchObject({ status: 'live', playable: true, run: { week: 1 } });
    // The Saturday after week 1: over, still open, and week 4 is the one ahead.
    expect(quadAt('2026-12-05T12:00:00Z')).toMatchObject({ status: 'ended', playable: true, run: { week: 4 } });
    expect(quadAt('2026-12-22T12:00:00Z')).toMatchObject({ status: 'live', playable: true, run: { week: 4 } });
    expect(quadAt('2026-12-27T12:00:00Z')).toMatchObject({ status: 'ended', playable: true, run: null });
  });

  it('lists the weeks ahead soonest first, four at most, and the games already played latest first', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ rps: { enabled: true }, bracket: { enabled: true }, schedule: { 4: 'rps', 6: 'quad', 7: 'rps', 8: 'quad', 9: 'rps' } }));
    const e = { ...env, AFTERCLASS_GAMES_FILE: file };
    const early = lineup(loadGames(e), at('2026-12-02T12:00:00Z'), loadWeeks(e));
    expect(early.coming.map((w) => [w.week, w.game?.id, w.rerun])).toEqual([[2, 'rps', false], [3, 'bracket', false], [4, 'rps', true], [5, 'hunt', false]]);
    expect(early.past).toEqual([]);
    // Tuesday of week 4: RPS is back and featured, the bracket and Quad are behind it, the bracket more recently.
    const later = lineup(loadGames(e), at('2026-12-22T12:00:00Z'), loadWeeks(e));
    expect(later.featured?.id).toBe('rps');
    expect(later.past.map((g) => g.id)).toEqual(['bracket', 'quad']);
    expect(later.coming.map((w) => w.week)).toEqual([5, 6, 7, 8]);
  });

  it('keeps a game that came back on top over the weekend after its week', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ rps: { enabled: true }, bracket: { enabled: true }, schedule: { 4: 'quad' } }));
    const e = { ...env, AFTERCLASS_GAMES_FILE: file };
    // Saturday after week 4: Quad's second run ended last, so Quad stays on top and the bracket is behind it.
    const weekend = lineup(loadGames(e), at('2026-12-26T12:00:00Z'), loadWeeks(e));
    expect(weekend.featured?.id).toBe('quad');
    expect(weekend.past.map((g) => g.id)).toEqual(['bracket', 'rps']);
  });

  it('moves a week to its pinned date, so the arcade lists the game until the day it opens', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ rps: { enabled: true, releaseAt: '2026-12-09T05:00:00.000Z' } }));
    const e = { ...env, AFTERCLASS_GAMES_FILE: file };
    expect(loadWeeks(e).find((w) => w.week === 2)).toMatchObject({ startsAt: '2026-12-09T05:00:00.000Z', endsAt: '2026-12-14T05:00:00.000Z' });
    // Dec 8: the unpinned slot would have opened yesterday, but RPS opens tomorrow and is still ahead.
    expect(lineup(loadGames(e), at('2026-12-08T12:00:00Z'), loadWeeks(e)).coming[0]).toMatchObject({ week: 2, startsAt: '2026-12-09T05:00:00.000Z' });
  });

  it('lists a week moved past the next one after it, and never brings a game back before its first week', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify({ rps: { enabled: true, releaseAt: '2026-12-16T05:00:00.000Z' }, schedule: { 4: 'hunt' } }));
    const e = { ...env, AFTERCLASS_GAMES_FILE: file };
    const l = lineup(loadGames(e), at('2026-12-02T12:00:00Z'), loadWeeks(e));
    expect(l.coming.map((w) => w.week)).toEqual([3, 2, 4, 5]);
    // The Hunt first runs in week 5, so week 4 stays a re-run week with no game named.
    expect(l.coming[2]).toMatchObject({ week: 4, game: null, rerun: true });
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

  it('names the weeks ahead by number, with no date, and calls nothing played', () => {
    const l = lineup(games, at(WEEK1) + DAY, loadWeeks({ AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' }));
    expect(l.coming.map((w) => [w.week, w.startsAt])).toEqual([[2, null], [3, null], [4, null], [5, null]]);
    expect(l.past).toEqual([]);
  });

  it('turns early access into a normal release once launch is set', () => {
    expect(lineup(loadGames(env), at(WEEK1) + DAY).games.filter(isEarlyAccess)).toEqual([]);
  });
});

describe('shelf', () => {
  const file = (games: object): string => {
    const at = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(at, JSON.stringify(games));
    return at;
  };
  /** Each cover as the page reads it: what it is, and which game or week. */
  const read = (entries: readonly ShelfEntry[]) => entries.map((e) => (e.kind === 'week' ? `week ${e.week.week}: ${e.week.game?.id ?? 'encore'}` : `${e.kind}: ${e.game.id}`));

  it('lists the weeks ahead beside Quad in its first week, and never Quad itself', () => {
    const l = lineup(loadGames(env), at(WEEK1) + DAY, loadWeeks(env));
    expect(l.featured?.id).toBe('quad');
    expect(read(shelf(l))).toEqual(['week 2: rps', 'week 3: bracket', 'week 4: encore', 'week 5: hunt']);
  });

  it('does not repeat the week of a game that is still counting down on top', () => {
    const l = lineup(loadGames(env), at(WEEK1) - 2 * DAY, loadWeeks(env));
    expect(l.featured).toBeNull();
    expect(l.next?.id).toBe('quad');
    expect(read(shelf(l))).toEqual(['week 2: rps', 'week 3: bracket', 'week 4: encore']);
  });

  it('puts a second game in early access on the shelf as a game to open, not as its week', () => {
    // The private test site before launch: Quad and RPS are both open. Quad is Week 1's, so it is on top.
    const e = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol', AFTERCLASS_GAMES_FILE: file({ quad: { enabled: true }, rps: { enabled: true } }) };
    const l = lineup(loadGames(e), at(WEEK1) + DAY, loadWeeks(e));
    expect(l.featured?.id).toBe('quad');
    expect(read(shelf(l))).toEqual(['open: rps', 'week 3: bracket', 'week 4: encore', 'week 5: hunt']);
  });

  it('keeps Quad on top until launch however many games are open, then gives each week its own', () => {
    const open = { quad: { enabled: true }, rps: { enabled: true }, bracket: { enabled: true } };
    const before = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol', AFTERCLASS_GAMES_FILE: file(open) };
    expect(lineup(loadGames(before), at('2026-12-15T12:00:00Z'), loadWeeks(before)).featured?.id).toBe('quad');
    // With Quad switched off, the earliest week's game that is open.
    const without = { ...before, AFTERCLASS_GAMES_FILE: file({ ...open, quad: { enabled: false } }) };
    expect(lineup(loadGames(without), at('2026-12-15T12:00:00Z'), loadWeeks(without)).featured?.id).toBe('rps');
    // Launched, the same three games take their weeks in turn.
    const after = { ...env, AFTERCLASS_GAMES_FILE: file(open) };
    const top = (day: string) => lineup(loadGames(after), at(day), loadWeeks(after)).featured?.id;
    expect([top('2026-12-02T12:00:00Z'), top('2026-12-08T12:00:00Z'), top('2026-12-15T12:00:00Z')]).toEqual(['quad', 'rps', 'bracket']);
  });

  it('stands the games already played first, in the order their weeks ran, then the weeks ahead', () => {
    const e = { ...env, AFTERCLASS_GAMES_FILE: file({ rps: { enabled: true }, bracket: { enabled: true } }) };
    // Tuesday of the bracket's week.
    const l = lineup(loadGames(e), at('2026-12-15T12:00:00Z'), loadWeeks(e));
    expect(l.featured?.id).toBe('bracket');
    expect(read(shelf(l))).toEqual(['played: quad', 'played: rps', 'week 4: encore', 'week 5: hunt']);
  });

  it('still lists the week that brings a game back, even the game on top', () => {
    const e = { ...env, AFTERCLASS_GAMES_FILE: file({ rps: { enabled: true }, schedule: { 4: 'rps' } }) };
    // Tuesday of RPS's own week: it is on top, and week 4 says it comes back.
    const l = lineup(loadGames(e), at('2026-12-08T12:00:00Z'), loadWeeks(e));
    expect(l.featured?.id).toBe('rps');
    expect(read(shelf(l))).toEqual(['played: quad', 'week 3: bracket', 'week 4: rps', 'week 5: hunt']);
  });

  it('is only the weeks ahead when no schedule is known', () => {
    expect(shelf(lineup(loadGames(env), at(WEEK1) + DAY))).toEqual([]);
  });

  it('stands a seasonal game that is announced after the weeks ahead, and nowhere else in the lineup', () => {
    const now = at('2026-12-15T12:00:00Z');
    const e = { ...env, AFTERCLASS_GAMES_FILE: file({ rps: { enabled: true }, bracket: { enabled: true } }) };
    const l = lineup(loadGames(e), now, loadWeeks(e), announced(now, e));
    expect(read(shelf(l))).toEqual(['played: quad', 'played: rps', 'week 4: encore', 'week 5: hunt', 'soon: valentine']);
    expect(l.featured?.id).toBe('bracket');
    expect(l.next).toBeNull();
    for (const list of [l.games, l.past]) expect(list.map((g) => g.id)).not.toContain('valentine');
    expect(l.coming.map((w) => w.game?.id)).not.toContain('valentine');
    // With no schedule at all it is still announced: the season is the calendar's, not the lineup's.
    expect(read(shelf(lineup(loadGames(env), now, [], announced(now, env))))).toEqual(['soon: valentine']);
  });
});

describe('arcade: the page in the server\'s words, for the site and the iPhone app', () => {
  const week1 = Date.parse(WEEK1);
  const page = (now: number, on: readonly string[] = ['quad'], env: Record<string, string> = { AFTERCLASS_WEEK1_AT: WEEK1 }) =>
    arcade(lineup(loadGames(env).map((g) => ({ ...g, enabled: on.includes(g.id) })), now, loadWeeks(env), announced(now, env)), now, false);
  /** From two weeks before launch to well past the last week, twice a week. */
  const season = Array.from({ length: 60 }, (_, i) => week1 + (i * 3.5 - 14) * 86_400_000);

  it('names a drawing the site has for every cover, whatever the week', () => {
    for (const now of season) for (const on of [['quad'], ['quad', 'rps', 'bracket']]) {
      const shown = page(now, on);
      for (const c of [...(shown.top ? [shown.top] : []), ...shown.shelf]) expect(coverOf(c.cover)?.Art, c.cover).toBeDefined();
      expect(new Set(shown.shelf.map((c) => c.key)).size).toBe(shown.shelf.length);
    }
  });

  it('counts down to one thing at most: the game on top while it is not out, else the first week ahead', () => {
    for (const now of season) {
      const shown = page(now);
      const counted = [shown.top?.opensAt, ...shown.shelf.map((c) => c.opensAt)].filter(Boolean);
      expect(counted.length).toBeLessThanOrEqual(1);
      for (const day of counted) expect(Date.parse(day!)).toBeGreaterThan(now);
    }
    expect(page(week1 - 1000).top).toMatchObject({ cover: 'quad', opensAt: WEEK1 });
    expect(page(week1 + 1000).shelf.findIndex((c) => c.opensAt)).toBe(0);
  });

  it('gives an address only to a game that can be played, and never says "out" before launch', () => {
    expect(page(week1 - 1000).top).not.toHaveProperty('url');
    const early = page(week1, ['quad', 'rps'], {});
    expect(early.top).toMatchObject({ cover: 'quad', when: 'Early access' });
    expect(early.shelf[0]).toMatchObject({ cover: 'rps', when: 'Early access' });
    expect(early.shelf[0]).toHaveProperty('url');
    for (const c of early.shelf.slice(1)) expect(c, c.key).not.toHaveProperty('url');
  });

  it('says where each game stands', () => {
    const later = page(at('2027-03-30T12:00:00Z'), ['quad', 'rps', 'bracket']);
    expect(new Set(later.shelf.filter((c) => c.url).map((c) => c.when))).toEqual(new Set(['Still open']));
    expect(page(at('2027-03-30T12:00:00Z'), []).shelf.filter((c) => c.when === 'Still open')).toEqual([]);
    const encore = page(week1 + 1000).shelf.find((c) => c.cover === 'encore');
    expect(encore).toMatchObject({ name: 'ENCORE', tagline: 'One of these comes back.' });
  });
});

describe('head-to-head games', () => {
  const on = (games: object) => {
    const at = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(at, JSON.stringify(games));
    return { ...env, AFTERCLASS_GAMES_FILE: at };
  };

  it('are off until an operator turns one on, and only the switch of a duel counts', () => {
    expect(openDuels(env)).toEqual([]);
    expect(openDuels(on({ squirrels: { enabled: false }, daily: { enabled: true } }))).toEqual([]);
    expect(openDuels(on({ squirrels: { enabled: true } })).map((g) => [g.id, g.path])).toEqual([['squirrels', '/squirrels']]);
  });

  it('stand on the shelf between the games already played and the weeks ahead, and nowhere else in the lineup', () => {
    const e = on({ rps: { enabled: true }, bracket: { enabled: true }, squirrels: { enabled: true } });
    const l = lineup(loadGames(e), at('2026-12-15T12:00:00Z'), loadWeeks(e), [], openDuels(e));
    expect(shelf(l).map((s) => (s.kind === 'week' ? `week ${s.week.week}` : `${s.kind}: ${s.game.id}`))).toEqual(['played: quad', 'played: rps', 'duel: squirrels', 'week 4', 'week 5']);
    expect(l.featured?.id).toBe('bracket');
    for (const list of [l.games, l.past]) expect(list.map((g) => g.id)).not.toContain('squirrels');
  });

  it('are a cover that opens the game, in the words the site and the iPhone app share', () => {
    const e = on({ squirrels: { enabled: true } });
    const shown = (duels: ReturnType<typeof openDuels>) => arcade(lineup(loadGames(e), at('2026-12-15T12:00:00Z'), loadWeeks(e), [], duels), at('2026-12-15T12:00:00Z'), false).shelf;
    expect(shown(openDuels(e)).find((c) => c.cover === 'squirrels')).toEqual({ key: 'squirrels', cover: 'squirrels', name: 'SQUIRRELS', tagline: 'Guard your fries. Send squirrels.', when: '1v1', url: '/squirrels' });
    expect(coverOf('squirrels')?.Art).toBeDefined();
    // It stands in a full row like any other, and a game for later makes room.
    for (const shelf of [shown(openDuels(e)), shown([])]) expect(shelf.length % 2).toBe(0);
    expect(shown([]).map((c) => c.cover)).not.toContain('squirrels');
  });

  it('say "2 players" on a game for two that is not a match', () => {
    const e = on({ ground: { enabled: true } });
    const shelf = arcade(lineup(loadGames(e), at('2026-12-15T12:00:00Z'), loadWeeks(e), [], openDuels(e)), at('2026-12-15T12:00:00Z'), false).shelf;
    expect(shelf.find((c) => c.cover === 'ground')).toEqual({ key: 'ground', cover: 'ground', name: 'COMMON GROUND', tagline: 'Promise first. Find out after.', when: '2 players', url: '/ground' });
    expect(coverOf('ground')?.Art).toBeDefined();
    expect(openDuels(on({ ground: { enabled: false } }))).toEqual([]);
  });
});

describe('the party room on the arcade', () => {
  const on = (games: object) => {
    const at = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(at, JSON.stringify(games));
    return { ...env, AFTERCLASS_GAMES_FILE: at };
  };

  it('has a cover only while rooms are on and hold a game to play', () => {
    expect(openRooms(env)).toEqual([]);
    expect(openRooms(on({ party: { enabled: true } }))).toEqual([]);
    expect(openRooms(on({ kitchen: { enabled: true } }))).toEqual([]);
    expect(openRooms(on({ party: { enabled: true }, kitchen: { enabled: true } })).map((g) => g.id)).toEqual(['party']);
  });

  it('says how many it takes and opens the room, and the games in it have no cover of their own', () => {
    const e = on({ party: { enabled: true }, kitchen: { enabled: true } });
    const shown = readArcade(at('2026-12-15T12:00:00Z'), (slug) => `https://${slug}.afterclass.lol`, 'https://afterclass.lol', e).shelf;
    expect(shown.find((c) => c.cover === 'party')).toEqual({ key: 'party', cover: 'party', name: 'PREGAME', tagline: 'Every phone in the room. One game.', when: 'In one room', url: '/party' });
    expect(shown.map((c) => c.cover)).not.toContain('kitchen');
    expect(shown.length % 2).toBe(0);
    expect(coverOf('party')?.Art).toBeDefined();
    const off = readArcade(at('2026-12-15T12:00:00Z'), (slug) => `https://${slug}.afterclass.lol`, 'https://afterclass.lol', env).shelf;
    expect(off.map((c) => c.cover)).not.toContain('party');
  });
});

describe('Valentine, announced', () => {
  const file = (games: object): string => {
    const at = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(at, JSON.stringify(games));
    return at;
  };

  it('is announced from December 1 until the fourteenth of February, on the campus clock', () => {
    // Midnight in New York is 05:00Z in winter.
    expect(valentineAnnounced(at('2026-12-01T04:59:00Z'), env)).toBe(false);
    expect(valentineAnnounced(at('2026-12-01T05:00:00Z'), env)).toBe(true);
    expect(valentineAnnounced(at('2026-12-24T23:00:00Z'), env)).toBe(true);
    expect(valentineAnnounced(at('2027-01-31T12:00:00Z'), env)).toBe(true);
    expect(valentineAnnounced(at('2027-02-14T04:59:00Z'), env)).toBe(true);
    // The fourteenth has come and the room was never opened: nothing says it is coming any more.
    expect(valentineAnnounced(at('2027-02-14T05:00:00Z'), env)).toBe(false);
    expect(valentineAnnounced(at('2027-02-20T12:00:00Z'), env)).toBe(false);
    expect(valentineAnnounced(at('2027-07-04T12:00:00Z'), env)).toBe(false);
    // The next winter it is announced again.
    expect(valentineAnnounced(at('2027-12-02T12:00:00Z'), env)).toBe(true);
  });

  it('keeps the calendar\'s days while it is switched off, whatever days an operator has pinned', () => {
    const pins = { firstDay: '2027-01-29', revealAt: '2027-02-12T22:00:00Z' };
    const off = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { enabled: false, ...pins } }) };
    expect(valentineAnnounced(at('2027-02-12T23:00:00Z'), off)).toBe(true);
    expect(valentineAnnounced(at('2027-02-13T23:00:00Z'), off)).toBe(true);
    expect(valentineAnnounced(at('2027-02-14T05:00:00Z'), off)).toBe(false);
    // Switched on, the pinned days are the game's own: its matches are out, and nothing is still coming.
    const on = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { enabled: true, ...pins } }) };
    expect(announced(at('2027-02-12T23:00:00Z'), on)).toEqual([expect.objectContaining({ href: '/valentine', when: 'Matches are out' })]);
  });

  it('names the game from the registry, with nothing that could be taken for a day or a link', () => {
    expect(announced(at('2026-12-24T12:00:00Z'), env)).toEqual([expect.objectContaining({ id: 'valentine', name: 'VALENTINE', tagline: 'Fourteen games to find a match.' })]);
    expect(announced(at('2027-03-01T12:00:00Z'), env)).toEqual([]);
  });

  it('reads the season off the calendar: games from January 31, matches on the fourteenth at ten, open through the month', () => {
    const s = valentineStatus(at('2026-12-24T12:00:00Z'), env);
    expect(s).toMatchObject({ enabled: false, today: '2026-12-24', phase: 'soon' });
    expect(s.season).toEqual({ id: 20270131, firstDay: '2027-01-31', lastDay: '2027-02-13', revealAt: '2027-02-14T15:00:00.000Z', endsDay: '2027-02-28' });
    expect(valentineStatus(at('2027-02-01T12:00:00Z'), env).phase).toBe('open');
    expect(valentineStatus(at('2027-02-14T14:59:00Z'), env).phase).toBe('matching');
    expect(valentineStatus(at('2027-02-14T15:00:00Z'), env).phase).toBe('revealed');
    expect(valentineStatus(at('2027-03-01T12:00:00Z'), env).phase).toBe('away');
  });

  it('is off until an operator turns it on, and keeps an operator\'s pinned days', () => {
    expect(valentineStatus(at('2027-02-01T12:00:00Z'), env).enabled).toBe(false);
    const on = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { enabled: true, firstDay: '2027-01-29', revealAt: '2027-02-12T22:00:00Z' } }) };
    const s = valentineStatus(at('2027-01-29T12:00:00Z'), on);
    expect(s).toMatchObject({ enabled: true, phase: 'open' });
    expect(s.season).toMatchObject({ firstDay: '2027-01-29', lastDay: '2027-02-11', revealAt: '2027-02-12T22:00:00.000Z' });
    // A pinned first day moves the whole season to any dates: a test site can play it in December.
    const trial = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { enabled: true, firstDay: '2026-12-20' } }) };
    expect(valentineStatus(at('2026-12-24T12:00:00Z'), trial)).toMatchObject({ enabled: true, phase: 'open', season: { id: 20261220, lastDay: '2027-01-02', revealAt: '2027-01-03T15:00:00.000Z', endsDay: '2027-01-17' } });
    // Once it has ended, the pin is spent and the calendar's season is the one coming.
    expect(valentineStatus(at('2027-01-18T12:00:00Z'), trial)).toMatchObject({ phase: 'soon', season: { id: 20270131 } });
    // A pin that is not a day, or a reveal before the games end, is not kept.
    const bad = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { firstDay: 'soon', revealAt: '2027-02-01T00:00:00Z' } }) };
    expect(valentineStatus(at('2027-01-29T12:00:00Z'), bad).season).toMatchObject({ firstDay: '2027-01-31', revealAt: '2027-02-14T15:00:00.000Z' });
    // Another campus's clock moves its midnight, not its days.
    expect(valentineStatus(at('2027-02-14T07:30:00Z'), env, 'America/Los_Angeles')).toMatchObject({ today: '2027-02-13', phase: 'open' });
  });

  it('is only announced while it is switched off, and until its games open when it is on', () => {
    const on = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { enabled: true } }) };
    // Announced: a cover with no link and no line of its own, whether or not it is switched on.
    expect(announced(at('2026-12-24T12:00:00Z'), env)).toEqual([{ id: 'valentine', name: 'VALENTINE', tagline: 'Fourteen games to find a match.' }]);
    expect(announced(at('2026-12-24T12:00:00Z'), on)).toEqual(announced(at('2026-12-24T12:00:00Z'), env));
    // Switched off, the days its games would run change nothing: there is no room to walk into.
    expect(announced(at('2027-02-01T12:00:00Z'), env)).toEqual(announced(at('2026-12-24T12:00:00Z'), env));
    expect(announced(at('2027-02-14T12:00:00Z'), env)).toEqual([]);
    // It is never one of the weekly games.
    expect(loadGames(on).map((g) => g.id)).not.toContain('valentine');
  });

  it('is a way into its room from the day its games open until its season ends, and says where the season stands', () => {
    const on = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { enabled: true } }) };
    const entry = (iso: string) => announced(at(iso), on).map((g) => [g.href, g.when]);
    expect(entry('2027-01-31T04:59:00Z')).toEqual([[undefined, undefined]]);
    expect(entry('2027-01-31T05:00:00Z')).toEqual([['/valentine', 'Out now']]);
    expect(entry('2027-02-13T23:00:00Z')).toEqual([['/valentine', 'Out now']]);
    // The night between the last game and the reveal, then the two weeks a match stays up.
    expect(entry('2027-02-14T05:00:00Z')).toEqual([['/valentine', 'Matches soon']]);
    expect(entry('2027-02-14T15:00:00Z')).toEqual([['/valentine', 'Matches are out']]);
    expect(entry('2027-02-28T12:00:00Z')).toEqual([['/valentine', 'Matches are out']]);
    expect(entry('2027-03-01T05:00:00Z')).toEqual([]);
    // A season moved to other dates is on the shelf on those dates.
    const trial = { ...env, AFTERCLASS_GAMES_FILE: file({ valentine: { enabled: true, firstDay: '2026-12-20' } }) };
    expect(announced(at('2026-12-24T12:00:00Z'), trial).map((g) => [g.href, g.when])).toEqual([['/valentine', 'Out now']]);
    // On the shelf it is still one entry, in the same place.
    const now = at('2027-02-01T12:00:00Z');
    expect(shelf(lineup(loadGames(on), now, [], announced(now, on))).filter((e) => e.kind === 'soon')).toHaveLength(1);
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

  it('gives each prompt ten seconds unless the games file sets another clock', () => {
    expect(dailyPromptSeconds('daily', env)).toBe(10);
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'games-')), 'games.json');
    writeFileSync(file, JSON.stringify({ daily: { enabled: true, seconds: 15 } }));
    expect(dailyPromptSeconds('daily', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(15);
    writeFileSync(file, JSON.stringify({ daily: { enabled: true, seconds: 1 } }));
    expect(dailyPromptSeconds('daily', { ...env, AFTERCLASS_GAMES_FILE: file })).toBe(10);
  });
});

describe('quick arcade games', () => {
  const on = (games: object) => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-')), 'games.json');
    writeFileSync(file, JSON.stringify(games));
    return { ...env, AFTERCLASS_GAMES_FILE: file };
  };

  it('are off until an operator turns one on, and only the switch of a quick game counts', () => {
    expect(openArcade(env)).toEqual([]);
    expect(openArcade(on({ list: { enabled: false }, squirrels: { enabled: true } }))).toEqual([]);
    expect(openArcade(on({ list: { enabled: true } })).map((g) => [g.id, g.path])).toEqual([['list', '/list']]);
  });

  it('stand on the shelf after the head-to-head games, with a cover that opens them', () => {
    const e = on({ squirrels: { enabled: true }, list: { enabled: true } });
    const now = at('2026-12-15T12:00:00Z');
    const l = lineup(loadGames(e), now, loadWeeks(e), [], openDuels(e), openArcade(e));
    const kinds = shelf(l).map((s) => s.kind);
    expect(kinds.indexOf('quick')).toBe(kinds.indexOf('duel') + 1);
    const shown = arcade(l, now, false).shelf;
    expect(shown.find((c) => c.cover === 'list')).toEqual({ key: 'list', cover: 'list', name: 'NOT ON THE LIST', tagline: 'Talk your way into the party.', when: 'Play anytime', url: '/list' });
    expect(coverOf('list')?.Art).toBeDefined();
    expect(shown.length % 2).toBe(0);
    for (const list of [l.games, l.past]) expect(list.map((g) => g.id)).not.toContain('list');
  });

  it('hold Eyes Down, off until its own switch is on', () => {
    expect(openArcade(on({ exam: { enabled: true } }))).toEqual([{ id: 'exam', name: 'EYES DOWN', tagline: "Cheat the exam. Don't get caught.", path: '/exam' }]);
    expect(coverOf('exam')?.Art).toBeDefined();
    expect(openArcade(on({ sandwich: { enabled: true } }))).toEqual([{ id: 'sandwich', name: 'FAT SANDWICH', tagline: 'Stack it higher than the cook.', path: '/sandwich' }]);
    expect(coverOf('sandwich')?.Art).toBeDefined();
  });

  it('only for players who said 18 or over are on no public shelf, and are their own list', () => {
    const e = on({ list: { enabled: true }, deadline: { enabled: true } });
    const now = at('2026-12-15T12:00:00Z');
    expect(openArcade(e).map((g) => g.id)).toEqual(['list']);
    expect(JSON.stringify(arcade(lineup(loadGames(e), now, loadWeeks(e), [], openDuels(e), openArcade(e)), now, false))).not.toMatch(/deadline|drunk/i);
    expect(adultCovers(e).map((c) => [c.cover, c.url])).toEqual([['deadline', '/deadline']]);
    expect(adultCovers(on({ deadline: { enabled: false } }))).toEqual([]);
    // The app has a name of its own for it, and a switch of its own that only a plain `true` turns on (ADR-0062).
    expect([adultCovers(e), adultCovers(e, true)].map((c) => c.map((g) => g.name))).toEqual([['DRUNK DEADLINE'], ['DEADLINE']]);
    for (const app of [undefined, false, 'yes', 1]) expect(inAppToo('deadline', on({ deadline: { enabled: true, app } })), String(app)).toBe(false);
    expect(inAppToo('deadline', on({ deadline: { enabled: true, app: true } }))).toBe(true);
    expect(inAppToo('bus', on({}))).toBe(true);
    expect([titleOf('deadline', false), titleOf('deadline', true), titleOf('bus', true), titleOf('rps', false)]).toEqual(['Drunk Deadline', 'Deadline', 'Last Bus', 'RPS']);
  });
});
