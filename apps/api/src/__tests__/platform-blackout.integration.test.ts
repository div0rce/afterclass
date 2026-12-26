// Blackout through the real app and database (docs/BLACKOUT.md): off by default, the first night lit by
// accounts, every other night by whoever is active, nobody owning a window, one pick of a side, the
// result kept once the last night has ended, load-test and closed accounts left out, and the feed's card.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { blackout, feed } from '@quad/core';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'blackout-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ blackout: { enabled: true } }));
const turnOn = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};

/** 6 PM in New York on the nth night (0 is Tuesday Jan 19, 2027). */
const evening = (n: number): number => Date.parse('2027-01-19T23:00:00.000Z') + n * 86_400_000;
const DAYS = ['2027-01-19', '2027-01-20', '2027-01-21', '2027-01-22'] as const;

let world: World;
const see = async (p: Player | null, q = ''): Promise<blackout.BlackoutView> => (await call<blackout.BlackoutView>(world, p, 'GET', `/api/v1/blackout${q}`)).body;
const pick = (p: Player | null, zone: unknown) => call<blackout.BlackoutView & { error?: { details?: { reason?: string } } }>(world, p, 'POST', '/api/v1/blackout/side', { zone });
/** Some game was played on this campus day. */
const play = (p: { userId: string }, n: number, at = evening(n)): Promise<void> =>
  platformRepo.progress.played({ tenantId: TENANT_ID, userId: p.userId, gameId: 'daily', instanceId: DAYS[n]!, score: 1, now: new Date(at), localDay: DAYS[n]! });
const lit = (v: blackout.BlackoutView): number => v.sides.reduce((sum, s) => sum + s.halls.reduce((x, h) => x + h.lit, 0), 0);
const side = (v: blackout.BlackoutView, zone: string): blackout.Side => v.sides.find((s) => s.zone === zone)!;

/** `n` more accounts on the campus, straight into the tables, all lighting `zone`. */
async function crowd(n: number, zone: string, name = 'c'): Promise<Array<{ userId: string }>> {
  const ids = Array.from({ length: n }, (_, i) => `${name}_${i}`);
  await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@rutgers.edu`, status: 'active' })) });
  await prisma.membership.createMany({ data: ids.map((userId) => ({ tenantId: TENANT_ID, userId, role: 'participant', status: 'active' })) });
  await prisma.blackoutSide.createMany({ data: ids.map((userId) => ({ tenantId: TENANT_ID, firstDay: DAYS[0], userId, zone, at: new Date(evening(0)) })) });
  return ids.map((userId) => ({ userId }));
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  turnOn(true);
  world = await makeWorld({ at: new Date(evening(0)).toISOString(), sessionTtlSeconds: 14 * 24 * 60 * 60 });
});
afterEach(() => turnOn(false));
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the switch', () => {
  it('answers 404 everywhere and puts nothing on the feed while Blackout is off', async () => {
    const ana = await signIn(world, 'ana');
    turnOn(false);
    expect((await call(world, ana, 'GET', '/api/v1/blackout')).status).toBe(404);
    expect((await call(world, null, 'GET', '/api/v1/blackout?campus=rutgers')).status).toBe(404);
    expect((await pick(ana, 'busch')).status).toBe(404);
    const cards = (await call<feed.FeedResponse>(world, ana, 'GET', '/api/v1/feed')).body.cards;
    expect(cards.some((c) => c.kind === 'blackout')).toBe(false);
  });

  it('shows a visitor the campus they name and nothing about themselves, and has no default campus', async () => {
    const seen = await see(null, '?campus=rutgers');
    expect(seen.sides.map((s) => s.zone)).toEqual(['busch', 'livi', 'cac', 'cook']);
    expect(seen).not.toHaveProperty('mine');
    expect((await call(world, null, 'GET', '/api/v1/blackout')).status).toBe(404);
    expect((await call(world, null, 'GET', '/api/v1/blackout?campus=nowhere')).status).toBe(404);
  });
});

describe('who lights a window', () => {
  it('is dark before the first night, however many accounts there are', async () => {
    world.clock.now = evening(-1);
    const ana = await signIn(world, 'ana');
    const seen = await see(ana);
    expect(seen).toMatchObject({ state: 'soon', night: 1, at: '2027-01-19T05:00:00.000Z', winners: [], mine: { lit: false, spot: null } });
    expect(lit(seen)).toBe(0);
  });

  it('is everyone with an account on the first night, without playing', async () => {
    const [ana] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const seen = await see(ana);
    expect(seen).toMatchObject({ state: 'on', night: 1, day: DAYS[0], mine: { lit: true } });
    expect(lit(seen)).toBe(2);
  });

  it('is only whoever was active on every other night, in any game', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    world.clock.now = evening(1);
    expect(lit(await see(ana))).toBe(0);
    await play(ana, 1);
    await play(ana, 1); // Playing twice lights one window.
    const seen = await see(ana);
    expect(lit(seen)).toBe(1);
    expect(seen.mine).toMatchObject({ lit: true, spot: { hall: 0, window: 0 } });
    expect((await see(ben)).mine).toMatchObject({ lit: false, spot: null });
    // The next night starts dark again.
    world.clock.now = evening(2);
    expect(lit(await see(ana))).toBe(0);
  });

  it('gives the windows to whoever is there: a full hall stays full when its first players stay home', async () => {
    const first = await crowd(37, 'livi', 'tue');
    const second = await crowd(37, 'livi', 'wed');
    expect(side(await see(null, '?campus=rutgers'), 'livi')).toMatchObject({ players: 74, halls: [{ windows: 37, lit: 37 }] });
    world.clock.now = evening(1);
    for (const p of second) await play(p, 1);
    expect(side(await see(null, '?campus=rutgers'), 'livi')).toMatchObject({ players: 37, halls: [{ windows: 37, lit: 37 }] });
    world.clock.now = evening(2);
    for (const p of first.slice(0, 7)) await play(p, 2);
    expect(side(await see(null, '?campus=rutgers'), 'livi')).toMatchObject({ players: 7, halls: [{ lit: 7 }] });
  });

  it('counts a player past the last window without promising them one', async () => {
    const ana = await signIn(world, 'ana');
    await pick(ana, 'livi');
    const others = await crowd(37, 'livi');
    world.clock.now = evening(1);
    for (const p of others) await play(p, 1, evening(1) - 60_000);
    await play(ana, 1);
    const seen = await see(ana);
    expect(side(seen, 'livi').players).toBe(38);
    expect(seen.mine).toEqual({ zone: 'livi', picked: true, lit: true, spot: null });
  });

  it('leaves out load-test accounts, closed accounts, and accounts made after the first night', async () => {
    const [bot, gone, late] = await crowd(3, 'livi');
    await prisma.user.update({ where: { id: bot!.userId }, data: { isSynthetic: true } });
    await prisma.membership.updateMany({ where: { userId: gone!.userId }, data: { status: 'deleted' } });
    await prisma.membership.updateMany({ where: { userId: late!.userId }, data: { createdAt: new Date('2027-01-20T05:00:00.000Z') } });
    expect(side(await see(null, '?campus=rutgers'), 'livi').players).toBe(0);
    await prisma.membership.updateMany({ where: { userId: late!.userId }, data: { createdAt: new Date('2027-01-20T04:59:59.000Z') } });
    expect(side(await see(null, '?campus=rutgers'), 'livi').players).toBe(1);
  });
});

describe('the side a player lights', () => {
  it('is given to them until they pick, and a pick is made once', async () => {
    const ana = await signIn(world, 'ana');
    const given = (await see(ana)).mine!;
    expect(given.picked).toBe(false);
    expect(side(await see(ana), given.zone).players).toBe(1);
    const other = ['busch', 'livi', 'cac', 'cook'].find((z) => z !== given.zone)!;
    const picked = await pick(ana, other);
    expect(picked.status, picked.raw).toBe(200);
    expect(picked.body.mine).toMatchObject({ zone: other, picked: true, lit: true });
    expect([side(picked.body, given.zone).players, side(picked.body, other).players]).toEqual([0, 1]);
    const again = await pick(ana, given.zone);
    expect([again.status, again.body.error?.details?.reason]).toEqual([409, 'picked']);
    expect((await see(ana)).mine?.zone).toBe(other);
  });

  it('takes one of two picks sent at the same moment', async () => {
    const ana = await signIn(world, 'ana');
    const sent = await Promise.all([pick(ana, 'busch'), pick(ana, 'cook'), pick(ana, 'cac')]);
    expect(sent.map((r) => r.status).sort()).toEqual([200, 409, 409]);
  });

  it('needs an account, a real side, and an event that is not over', async () => {
    const ana = await signIn(world, 'ana');
    expect((await pick(null, 'busch')).status).toBe(401);
    for (const bad of ['tinsley', '', 3, null, ['busch']]) expect((await pick(ana, bad)).status, String(bad)).toBe(422);
    world.clock.now = evening(4);
    expect((await pick(ana, 'busch')).status).toBe(409);
  });

  it('spreads players who never pick over every side', async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `spread_${i}`);
    await prisma.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@rutgers.edu`, status: 'active' })) });
    await prisma.membership.createMany({ data: ids.map((userId) => ({ tenantId: TENANT_ID, userId, role: 'participant', status: 'active' })) });
    const seen = await see(null, '?campus=rutgers');
    expect(seen.sides.reduce((n, s) => n + s.players, 0)).toBe(200);
    for (const s of seen.sides) expect(s.players, s.zone).toBeGreaterThan(30);
  });
});

describe('the end', () => {
  it('is decided by the last night alone, and kept: nothing after it changes who won', async () => {
    const busch = await crowd(5, 'busch', 'b');
    const cook = await crowd(3, 'cook', 'k');
    world.clock.now = evening(2);
    for (const p of busch) await play(p, 2);
    world.clock.now = evening(3);
    for (const p of cook) await play(p, 3);
    await play(busch[0]!, 3);
    world.clock.now = Date.parse('2027-01-23T05:05:00.000Z'); // five minutes past midnight: counted, not kept yet
    expect(await see(null, '?campus=rutgers')).toMatchObject({ state: 'over', night: 4, winners: ['cook'], at: '2027-01-23T05:10:00.000Z' }); // an open page asks again then
    expect(await platformRepo.blackout.result(TENANT_ID, DAYS[0])).toBeNull();
    world.clock.now = Date.parse('2027-01-23T05:10:00.000Z');
    const done = await see(null, '?campus=rutgers');
    expect(done).toMatchObject({ state: 'over', winners: ['cook'] });
    expect(done).not.toHaveProperty('at');
    expect(done).not.toHaveProperty('settledAt');
    await prisma.activeDay.deleteMany({ where: { userId: { in: cook.map((p) => p.userId) } } });
    const later = await see(null, '?campus=rutgers');
    expect([later.winners, side(later, 'cook').players]).toEqual([['cook'], 3]);
  });

  it('has no winner when nobody showed up on the last night', async () => {
    await crowd(5, 'busch');
    world.clock.now = evening(5);
    expect(await see(null, '?campus=rutgers')).toMatchObject({ state: 'over', winners: [] });
  });
});

describe('the feed', () => {
  const card = async (p: Player | null, q = ''): Promise<feed.BlackoutCard | undefined> =>
    (await call<feed.FeedResponse>(world, p, 'GET', `/api/v1/feed${q}`)).body.cards.find((c): c is feed.BlackoutCard => c.kind === 'blackout');

  it('carries tonight’s halls while it is on, for a visitor too, and none before it', async () => {
    const ana = await signIn(world, 'ana');
    const seen = await card(ana);
    expect(seen).toMatchObject({ id: 'blackout:2027-01-19', over: false, night: 1, winners: [] });
    expect(seen!.sides.reduce((n, s) => n + s.players, 0)).toBe(1);
    expect(await card(null, '?campus=rutgers')).toBeDefined();
    world.clock.now = evening(-1);
    expect(await card(null, '?campus=rutgers')).toBeUndefined();
  });

  it('tells the result once', async () => {
    const ana = await signIn(world, 'ana');
    world.clock.now = evening(3);
    await play(ana, 3);
    world.clock.now = evening(4);
    const told = await call<feed.FeedResponse>(world, ana, 'GET', '/api/v1/feed');
    expect(told.body.cards.find((c) => c.kind === 'blackout')).toMatchObject({ id: 'blackout:over', over: true });
    world.clock.now += 60_000;
    const after = await call<feed.FeedResponse>(world, ana, 'GET', '/api/v1/feed');
    expect((await call(world, ana, 'POST', '/api/v1/feed/seen', { until: after.body.until })).status).toBeLessThan(300);
    world.clock.now += 60_000;
    expect(await card(ana)).toBeUndefined();
  });
});
