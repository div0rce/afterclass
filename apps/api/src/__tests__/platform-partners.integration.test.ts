// The public media kit (docs/SPONSORS.md §8): real counts from the growth tables, load-test accounts
// left out, the small-number floor applied before anything leaves the server, and one read cached.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { PLATFORM_HOST, TENANT_ID, makeWorld, prisma, reset, seedWorld, type World } from './harness.js';

const NOW = '2026-12-10T15:00:00.000Z';
const day = (back: number): Date => new Date(Date.parse('2026-12-10T00:00:00Z') - back * 86_400_000);

let world: World;

const kit = async () => {
  const res = await world.app.inject({ method: 'GET', url: '/api/v1/partners/kit', headers: { host: PLATFORM_HOST } });
  return { status: res.statusCode, cache: res.headers['cache-control'], body: res.json<platform.MediaKitResponse>() };
};

/** `n` accounts, each with one play on each of `days` (days back from today). */
async function players(prefix: string, n: number, days: readonly number[], synthetic = false): Promise<void> {
  const ids = Array.from({ length: n }, (_, i) => `${prefix}${i}`);
  await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@kit.test`, status: 'active', isSynthetic: synthetic })) });
  await prisma.gameParticipation.createMany({ data: ids.map((userId) => ({ userId, gameId: 'quad', instanceId: 'kit', tenantId: TENANT_ID })) });
  await prisma.gameDay.createMany({ data: ids.flatMap((userId) => days.map((back) => ({ userId, gameId: 'quad', day: day(back), tenantId: TENANT_ID }))) });
}

async function counter(metric: string, back: number, n: number, key = 'house.invite'): Promise<void> {
  await prisma.dailyCounter.create({ data: { day: day(back), tenantId: '', metric, key, n } });
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW });
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('GET /api/v1/partners/kit', () => {
  it('reads real counts, leaves load-test accounts out, and keeps each window', async () => {
    await players('wk', 55, [0, 3]); // this week, twice each
    await players('old', 5, [20, 40]); // played 20 days ago (in the window) and 40 (out of it)
    await players('bot', 30, [0], true); // a load run: counted nowhere
    await counter('sponsor_view', 0, 100);
    await counter('sponsor_view', 29, 20, 'p1');
    await counter('sponsor_view', 30, 999); // a day before the 30-day window
    await counter('sponsor_click', 1, 7);

    const res = await kit();
    expect(res.status).toBe(200);
    expect(res.cache).toBe('public, max-age=600');
    expect(res.body).toEqual({
      asOf: NOW, floor: 50, windowDays: 30,
      players: { exact: 60 },
      weeklyActives: { exact: 55 },
      playDays: { exact: 115 },
      slotViews: { exact: 120 },
      slotClicks: { under: 50 },
    });
  });

  it('says "under the floor" for a small campus, never the number', async () => {
    await players('few', 4, [0]);
    const { body } = await kit();
    for (const f of [body.players, body.weeklyActives, body.playDays, body.slotViews, body.slotClicks]) expect(f).toEqual({ under: 50 });
    expect(JSON.stringify(body)).not.toMatch(/"exact"/);
  });

  it('serves one read for ten minutes', async () => {
    await players('wk', 50, [0]);
    expect((await kit()).body.players).toEqual({ exact: 50 });
    await players('late', 10, [0]);
    expect((await kit()).body.players).toEqual({ exact: 50 });
  });
});
