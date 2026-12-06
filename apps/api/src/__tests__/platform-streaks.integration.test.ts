// Streaks, freezes, dailies and the comeback bonus, end to end: real placements on Quad move the
// streak on the campus clock (America/New_York for Rutgers), every ticket lands once in the ledger,
// and a freeze is bought once per key even when the requests race.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { platform as p } from '@quad/core';
import type { platform } from '@quad/core';
import { recordPlay } from '../platform/play.js';
import { mergeRewards } from '../platform/rewards.js';
import { TENANT_ID, call, give, makeWorld, place, platformRepo, prisma, quad, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

// Achievements pay tickets of their own (platform-achievements); here only the streak's count.
vi.mock('../platform/achievements.js', async (original) => ({ ...(await original<object>()), checkAchievements: async () => undefined }));

/** One daily in the pool, so every day draws it: score 3 points, 40 tickets. Quad pays nothing per pixel here. */
const REWARDS = { quad: { placement: 0, firstOfDay: 0, dailyCap: 0 }, retention: { dailies: [{ count: 3, tickets: 40 }], comeback: 150 } };

let world: World;
let canvasId: string;
let ana: Player;
let x = 0;

async function open(rewards: unknown = REWARDS): Promise<void> {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld({ rewards, at: '2026-12-01T17:00:00Z', sessionTtlSeconds: 365 * 24 * 60 * 60 }); // noon in New Brunswick
  ana = await signIn(world, 'ana');
}

/** Place `n` pixels at the clock's time. */
async function play(n = 1): Promise<void> {
  for (let i = 0; i < n; i += 1) expect(await place(world, ana, x++ % 20, Math.floor(x / 20) % 20)).toBe(201);
}
const at = (iso: string): void => {
  world.clock.now = Date.parse(iso);
};
const streak = async (who: Player = ana) => (await call<platform.StreakResponse>(world, who, 'GET', '/api/v1/streak')).body;
const kinds = async (kind: string) => prisma.ledgerEntry.findMany({ where: { userId: ana.userId, kind }, select: { delta: true, idempotencyKey: true } });
const balance = async () => (await prisma.wallet.findUnique({ where: { userId: ana.userId } }))?.balance ?? 0;
const buy = (key: string) => call<platform.BuyFreezeResponse & { error?: { details?: { reason?: string } } }>(world, ana, 'POST', '/api/v1/streak/freezes', undefined, { 'idempotency-key': key });

beforeEach(() => open());
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('the streak', () => {
  it('counts campus days: 11:30 pm and 12:30 am are two days, though both are one UTC day', async () => {
    at('2026-12-02T04:30:00Z'); // Dec 1, 11:30 pm in New Brunswick
    await play();
    at('2026-12-02T05:30:00Z'); // Dec 2, 12:30 am
    await play();
    const s = await streak();
    expect(s).toMatchObject({ current: 2, best: 2, playedToday: true, day: '2026-12-02', timeZone: 'America/New_York' });
    expect(s.endsAt).toBe('2026-12-03T05:00:00.000Z');
  });

  it('holds across the fall DST change, a 25-hour day', async () => {
    at('2026-10-31T16:00:00Z');
    await play();
    at('2026-11-01T16:00:00Z');
    await play();
    expect((await streak()).endsAt).toBe('2026-11-02T05:00:00.000Z');
    at('2026-11-02T16:00:00Z');
    await play();
    expect((await streak()).current).toBe(3);
  });

  it('reads 0 for a player who never played, and needs an account', async () => {
    expect(await streak()).toMatchObject({ current: 0, best: 0, freezes: 0, playedToday: false });
    expect((await call(world, null, 'GET', '/api/v1/streak')).status).toBe(401);
  });

  it('does not let two plays reported together both extend it', async () => {
    at('2026-12-01T17:00:00Z');
    await play();
    at('2026-12-02T17:00:00Z');
    const placed = await Promise.all(Array.from({ length: 8 }, (_, i) => place(world, ana, i, 19)));
    expect(placed.every((s) => s === 201)).toBe(true);
    expect((await streak()).current).toBe(2);
    // Plays reported at once, straight to the follow-ups (no canvas lock in between): every point
    // lands, because each one waits for the streak row the one before it holds.
    const platformLike = { repo: platformRepo, quad, rewards: mergeRewards(REWARDS), now: () => new Date(world.clock.now), warn: () => undefined, limit: () => () => Promise.resolve() } as unknown as Parameters<typeof recordPlay>[0];
    await Promise.all(Array.from({ length: 8 }, (_, i) => recordPlay(platformLike, { tenantId: TENANT_ID, userId: ana.userId, gameId: 'quad', instanceId: canvasId, key: `race:${i}`, score: 1, at: new Date(world.clock.now) })));
    expect((await prisma.streak.findUnique({ where: { userId: ana.userId } }))?.dayScore).toBe(16);
  });
});

describe('a load-test account', () => {
  it('gets no streak, no daily and no comeback from its plays', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    at('2026-12-01T17:00:00Z');
    await play(4);
    at('2026-12-09T17:00:00Z');
    await play(4);
    expect(await prisma.streak.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await streak()).toMatchObject({ current: 0, best: 0, comebackDue: false });
  });
});

describe('freezes', () => {
  it('are earned at 7 days, spent automatically on a missed day, and said so', async () => {
    for (let d = 1; d <= 7; d += 1) {
      at(`2026-12-0${d}T17:00:00Z`);
      await play();
    }
    expect(await streak()).toMatchObject({ current: 7, freezes: 1 });
    at('2026-12-09T17:00:00Z'); // missed Dec 8
    expect(await streak()).toMatchObject({ current: 7, freezesNeeded: 1, playedToday: false });
    await play();
    expect(await streak()).toMatchObject({ current: 8, freezes: 0 });
    const notes = await prisma.notification.findMany({ where: { userId: ana.userId, type: { startsWith: 'streak.' } }, select: { type: true, data: true } });
    expect(notes).toEqual(expect.arrayContaining([
      { type: 'streak.earned', data: { days: 7, held: 1 } },
      { type: 'streak.freeze', data: { used: 1, days: 8, left: 0 } },
    ]));
  });

  it('are bought with tickets once per key, up to two, even when the requests race', async () => {
    await give(ana, 1000);
    const raced = await Promise.all(Array.from({ length: 5 }, () => buy('same-key')));
    expect(raced.every((r) => r.status === 201)).toBe(true);
    expect(await kinds('streak.freeze')).toEqual([{ delta: -200, idempotencyKey: 'freeze:same-key' }]);
    expect(await balance()).toBe(800);

    const two = await Promise.all([buy('a'), buy('b'), buy('c')]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(two.find((r) => r.status === 409)?.body.error?.details?.reason).toBe('full');
    expect(await balance()).toBe(600);
    expect((await streak()).freezes).toBe(2);
    // A replay of an earlier purchase answers as it did, and charges nothing.
    expect((await buy('same-key')).body).toMatchObject({ balance: 800 });
    expect(await balance()).toBe(600);
  });

  it('are refused without enough tickets, charging nothing', async () => {
    await give(ana, 50);
    const res = await buy('poor');
    expect(res.status).toBe(409);
    expect(res.body.error?.details).toMatchObject({ reason: 'insufficient', balance: 50, price: 200 });
    expect((await streak()).freezes).toBe(0);
    expect((await call(world, ana, 'POST', '/api/v1/streak/freezes')).status).toBe(422); // no key
  });

  it('are refused, charging nothing, when the player confirmed a price other than the one in force', async () => {
    await give(ana, 1000);
    const priced = (key: string, expectedPrice: unknown) =>
      call<{ error?: { details?: { reason?: string; price?: number } } }>(world, ana, 'POST', '/api/v1/streak/freezes', { expectedPrice }, { 'idempotency-key': key });
    const stale = await priced('old-price', 150);
    expect(stale.status).toBe(409);
    expect(stale.body.error?.details).toMatchObject({ reason: 'price_changed', price: 200 });
    expect(await balance()).toBe(1000);
    expect((await priced('bad', 'cheap')).status).toBe(422);
    expect((await priced('shown', 200)).status).toBe(201);
    expect(await balance()).toBe(800);
    // A replay of a finished purchase answers as it did, whatever price it names.
    expect((await priced('shown', 150)).status).toBe(201);
    expect(await balance()).toBe(800);
  });
});

describe('dailies', () => {
  it('pay once when reached, expire at campus midnight, and show true progress', async () => {
    at('2026-12-01T17:00:00Z');
    await play(2);
    let s = await streak();
    expect(s.dailies).toEqual([{ id: '2026-12-01:3', label: 'Score 3 points today on any game', goal: 3, progress: 2, tickets: 40, done: false }]);
    expect(s.endsAt).toBe('2026-12-02T05:00:00.000Z');
    await Promise.all([place(world, ana, 0, 18), place(world, ana, 1, 18), place(world, ana, 2, 18)]);
    expect(await kinds('streak.daily')).toEqual([{ delta: 40, idempotencyKey: 'daily:2026-12-01:3' }]);
    at('2026-12-02T04:59:00Z'); // still Dec 1
    await play();
    expect(await kinds('streak.daily')).toHaveLength(1);
    at('2026-12-02T05:00:00Z'); // Dec 2: a new day, nothing carried over
    s = await streak();
    expect(s.dailies[0]).toMatchObject({ progress: 0, done: false });
  });

  it('pay nothing again when a play is reported twice', async () => {
    const platformLike = { repo: platformRepo, quad, rewards: mergeRewards(REWARDS), now: () => new Date(world.clock.now), warn: () => undefined, limit: () => () => Promise.resolve() } as unknown as Parameters<typeof recordPlay>[0];
    const report = { tenantId: TENANT_ID, userId: ana.userId, gameId: 'quad', instanceId: canvasId, key: `quad:${canvasId}:1`, score: 3, at: new Date(world.clock.now) };
    await Promise.all([recordPlay(platformLike, report), recordPlay(platformLike, report)]);
    expect(await kinds('streak.daily')).toHaveLength(1);
  });
});

describe('the comeback bonus', () => {
  it('pays the first play after 7 days away, once', async () => {
    at('2026-12-01T17:00:00Z');
    await play();
    at('2026-12-08T17:00:00Z');
    expect((await streak()).comebackDue).toBe(true);
    await Promise.all([place(world, ana, 5, 17), place(world, ana, 6, 17)]);
    await play();
    expect(await kinds('streak.comeback')).toEqual([{ delta: 150, idempotencyKey: 'comeback:2026-12-01' }]);
    expect(await streak()).toMatchObject({ comebackDue: false, current: 1, best: 1 });
  });
});

it('states the rules with the numbers in force', () => {
  const rules = p.streakRules(mergeRewards(REWARDS).retention);
  expect(rules.join(' ')).toContain('200 tickets');
});
