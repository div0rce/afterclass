import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';
import { makeArcadeRoutes } from './arcade.js';

const games = path.join(mkdtempSync(path.join(tmpdir(), 'arcade-')), 'games.json');

async function asked(now: string, headers: Record<string, string> = { host: 'afterclass.lol' }) {
  const app = Fastify({ trustProxy: 'loopback' });
  await app.register(makeArcadeRoutes(() => Date.parse(now)));
  const res = await app.inject({ method: 'GET', url: '/api/v1/arcade', headers });
  expect(res.statusCode).toBe(200);
  expect(res.headers['cache-control']).toBe('public, max-age=5');
  return res.json<platform.ArcadeResponse>();
}

describe('GET /api/v1/arcade', () => {
  beforeEach(() => {
    vi.stubEnv('AFTERCLASS_GAMES_FILE', '');
    vi.stubEnv('AFTERCLASS_WEEK1_AT', '');
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('before launch: Quad on top in early access, the weeks by number, no date and nothing to count down to', async () => {
    const page = await asked('2026-12-25T20:00:00Z');
    expect(page.now).toBe(Date.parse('2026-12-25T20:00:00Z'));
    expect(page.top).toEqual({ key: 'quad', cover: 'quad', name: 'QUAD', tagline: 'One campus. One canvas.', when: 'Early access', url: 'https://quad.afterclass.lol', endsAt: null });
    expect(page.daily).toBe(false);
    expect(page.shelf.map((c) => c.when)).toEqual(['Week 2', 'Week 3', 'Week 4', 'Week 5', 'Coming soon', 'Later', 'Later', 'Later']);
    expect(page.shelf.filter((c) => c.url ?? c.startsAt ?? c.opensAt)).toEqual([]);
  });

  it('reads the schedule and the games file on every request, and says when the week closes', async () => {
    vi.stubEnv('AFTERCLASS_WEEK1_AT', '2027-01-19T14:00:00Z');
    writeFileSync(games, JSON.stringify({ rps: { enabled: true }, daily: { enabled: true } }));
    vi.stubEnv('AFTERCLASS_GAMES_FILE', games);
    const page = await asked('2027-01-26T15:00:00Z');
    // A game with a page on the platform root is linked there, one with a host of its own to that.
    expect(page.top).toMatchObject({ cover: 'rps', when: null, url: 'https://afterclass.lol/rps', endsAt: '2027-01-30T05:00:00.000Z' });
    expect(page.daily).toBe(true);
    expect(page.shelf[0]).toMatchObject({ cover: 'quad', when: 'Still open', url: 'https://quad.afterclass.lol' });
    expect(page.shelf[1]).toMatchObject({ cover: 'bracket', when: 'Feb 1', startsAt: '2027-02-01T05:00:00.000Z', opensAt: '2027-02-01T05:00:00.000Z' });
  });

  it('makes a seasonal game a way into its room once it is switched on and open, and only names it before', async () => {
    writeFileSync(games, JSON.stringify({ valentine: { enabled: true } }));
    vi.stubEnv('AFTERCLASS_GAMES_FILE', games);
    const seen = async (now: string) => (await asked(now)).shelf.find((c) => c.cover === 'valentine');
    expect(await seen('2027-01-20T12:00:00Z')).toEqual({ key: 'valentine', cover: 'valentine', name: 'VALENTINE', tagline: 'Fourteen games to find a match.', when: 'Coming soon' });
    expect(await seen('2027-02-01T12:00:00Z')).toMatchObject({ when: 'Out now', url: '/valentine' });
    expect(await seen('2027-02-14T16:00:00Z')).toMatchObject({ when: 'Matches are out', url: '/valentine' });
  });

  it('puts a head-to-head game on the shelf once it is switched on, on whichever host the app is', async () => {
    const seen = async () => (await asked('2026-12-25T20:00:00Z')).shelf;
    expect((await seen()).map((c) => c.cover)).not.toContain('squirrels');
    writeFileSync(games, JSON.stringify({ squirrels: { enabled: true } }));
    vi.stubEnv('AFTERCLASS_GAMES_FILE', games);
    const shelf = await seen();
    expect(shelf.find((c) => c.cover === 'squirrels')).toMatchObject({ name: 'SQUIRRELS', when: '1v1', url: '/squirrels' });
    expect(shelf.length % 2).toBe(0);
  });

  it('links a game on the host it was asked on when that is ours, and never on a stranger\'s', async () => {
    const now = '2026-12-25T20:00:00Z';
    const url = async (headers: Record<string, string>) => (await asked(now, headers)).top?.url;
    expect(await url({ host: 'quad.afterclass.lol' })).toBe('https://quad.afterclass.lol');
    expect(await url({ host: 'evil.example' })).toBe('https://quad.afterclass.lol');
    expect(await url({ host: 'afterclass.localhost:3133' })).toBe('http://quad.afterclass.localhost:3133');
    // The app speaks https alone, on a Mac's own stack too.
    expect(await url({ host: 'afterclass.localhost', 'x-forwarded-proto': 'https' })).toBe('https://quad.afterclass.localhost');
  });
});
