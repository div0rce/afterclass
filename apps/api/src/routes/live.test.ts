import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { platform } from '@quad/core';
import tenantPlugin from '../plugins/tenant.js';
import { makeLiveRoutes } from './live.js';

const NY = 'America/New_York';
const NIGHTS: readonly platform.LiveWindowRule[] = [{ days: [0, 1, 2, 3, 4], startHour: 21, endHour: 22 }];
const at = (iso: string): number => Date.parse(iso);

describe('shownCount', () => {
  it('shows the true count at or above the minimum and nothing below it', () => {
    expect(platform.shownCount(5, 5)).toBe(5);
    expect(platform.shownCount(37, 5)).toBe(37);
    expect(platform.shownCount(4, 5)).toBeNull();
    expect(platform.shownCount(0, 1)).toBeNull(); // never "0 here"
    expect(platform.shownCount(0, 0)).toBeNull();
    expect(platform.shownCount(1, 0)).toBe(1);
  });
});

describe('liveWindow', () => {
  it('picks tonight before it starts, and marks it live inside it', () => {
    // Monday 2026-12-07, 6 pm EST = 23:00Z. 9-10 pm EST = 02:00Z-03:00Z on the 8th.
    expect(platform.liveWindow(NIGHTS, NY, at('2026-12-07T23:00:00Z'))).toEqual({ startsAt: '2026-12-08T02:00:00.000Z', endsAt: '2026-12-08T03:00:00.000Z', live: false });
    expect(platform.liveWindow(NIGHTS, NY, at('2026-12-08T02:30:00Z'))?.live).toBe(true);
    // The end is exclusive: at 10 pm the next one is tomorrow's.
    expect(platform.liveWindow(NIGHTS, NY, at('2026-12-08T03:00:00Z'))).toEqual({ startsAt: '2026-12-09T02:00:00.000Z', endsAt: '2026-12-09T03:00:00.000Z', live: false });
  });

  it('skips the days without a window: after Thursday the next is Sunday', () => {
    // Thursday 2026-12-10, 11 pm EST.
    expect(platform.liveWindow(NIGHTS, NY, at('2026-12-11T04:00:00Z'))?.startsAt).toBe('2026-12-14T02:00:00.000Z');
  });

  it('follows the wall clock across daylight saving', () => {
    // Spring forward on Sunday 2026-03-08: 9 pm is EDT (UTC-4) that night, EST (UTC-5) the Thursday before.
    expect(platform.liveWindow(NIGHTS, NY, at('2026-03-05T12:00:00Z'))?.startsAt).toBe('2026-03-06T02:00:00.000Z');
    expect(platform.liveWindow(NIGHTS, NY, at('2026-03-08T12:00:00Z'))?.startsAt).toBe('2026-03-09T01:00:00.000Z');
    // Fall back on Sunday 2026-11-01: 9 pm is EST again that night.
    expect(platform.liveWindow(NIGHTS, NY, at('2026-10-29T12:00:00Z'))?.startsAt).toBe('2026-10-30T01:00:00.000Z');
    expect(platform.liveWindow(NIGHTS, NY, at('2026-11-01T12:00:00Z'))?.startsAt).toBe('2026-11-02T02:00:00.000Z');
  });

  it('reads the campus zone, not the server one', () => {
    // 9 pm in Los Angeles on Monday 2026-12-07 is 05:00Z on the 8th.
    expect(platform.liveWindow(NIGHTS, 'America/Los_Angeles', at('2026-12-07T23:00:00Z'))?.startsAt).toBe('2026-12-08T05:00:00.000Z');
    // Already Tuesday 1 am in Kolkata: Tuesday's 9 pm IST (15:30Z).
    expect(platform.liveWindow(NIGHTS, 'Asia/Kolkata', at('2026-12-07T20:00:00Z'))?.startsAt).toBe('2026-12-08T15:30:00.000Z');
  });

  it('has no window without rules or with a malformed one', () => {
    expect(platform.liveWindow([], NY, at('2026-12-07T23:00:00Z'))).toBeNull();
    expect(platform.liveWindow([{ days: [1], startHour: 22, endHour: 21 }], NY, at('2026-12-07T23:00:00Z'))).toBeNull();
  });
});

async function appWith(users: Record<string, string[]>, synthetic: ReadonlySet<string>, now = at('2026-12-07T23:00:00Z')) {
  const app = Fastify();
  await app.register(tenantPlugin);
  const reads: string[][] = [];
  await app.register(
    makeLiveRoutes({
      quadUsers: (tenantId) => new Set(tenantId ? (users[tenantId] ?? []) : Object.values(users).flat()),
      countReal: async (ids) => {
        reads.push([...ids]);
        return ids.filter((id) => !synthetic.has(id)).length;
      },
      now: () => now,
    }),
  );
  return { app, reads };
}

describe('GET /api/v1/games/live', () => {
  const users = { ten_rutgers: ['u1', 'u2', 'u3', 'u4', 'u5', 'bot1'], ten_other: ['u6'] };

  it('counts a campus on its own host, leaving load-test accounts out', async () => {
    const { app } = await appWith(users, new Set(['bot1']));
    const res = await app.inject({ method: 'GET', url: '/api/v1/games/live', headers: { host: 'rutgers.localhost' } });
    expect(res.statusCode).toBe(200);
    const quad = (res.json() as platform.LiveGamesResponse).games.find((g) => g.id === 'quad');
    expect(quad).toEqual({ id: 'quad', here: 5, minPlayers: 5, window: { startsAt: '2026-12-08T02:00:00.000Z', endsAt: '2026-12-08T03:00:00.000Z', live: false } });
    await app.close();
  });

  it('hides a count the synthetic accounts would have lifted over the minimum', async () => {
    const { app } = await appWith({ ten_rutgers: ['u1', 'u2', 'u3', 'u4', 'bot1'] }, new Set(['bot1']));
    const res = await app.inject({ method: 'GET', url: '/api/v1/games/live', headers: { host: 'rutgers.localhost' } });
    expect((res.json() as platform.LiveGamesResponse).games.find((g) => g.id === 'quad')?.here).toBeNull();
    await app.close();
  });

  it('during finals, sends the calendar study break with its reason (docs/LIVEOPS.md)', async () => {
    // Fri Dec 11 2026, a reading day (no school-night window): 9 pm EST study break.
    const { app } = await appWith(users, new Set(['bot1']), at('2026-12-11T17:00:00Z'));
    const res = await app.inject({ method: 'GET', url: '/api/v1/games/live', headers: { host: 'rutgers.localhost' } });
    expect((res.json() as platform.LiveGamesResponse).games.find((g) => g.id === 'quad')?.window).toEqual({
      startsAt: '2026-12-12T02:00:00.000Z',
      endsAt: '2026-12-12T03:00:00.000Z',
      live: false,
      reason: 'Finals week study break',
      reasonShort: 'study break',
    });
    await app.close();
  });

  it('sums every campus on the platform host and reads the database at most once per few seconds', async () => {
    const { app, reads } = await appWith(users, new Set(['bot1']));
    const get = () => app.inject({ method: 'GET', url: '/api/v1/games/live', headers: { host: 'afterclass.localhost' } });
    const first = (await get()).json() as platform.LiveGamesResponse;
    await get();
    expect(first.games.find((g) => g.id === 'quad')?.here).toBe(6);
    expect(reads).toHaveLength(1);
    await app.close();
  });
});
