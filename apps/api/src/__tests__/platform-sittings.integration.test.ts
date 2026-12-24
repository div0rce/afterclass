// Sittings, end to end (docs/ANALYTICS.md §13.9, ADR-0032): signals read off real requests, nothing
// written while a player plays, one stored row per sitting once it is over, and the staff report.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { TENANT_ID, call, makeWorld, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-19T15:00:00.000Z';
const MIN = 60_000;

let world: World;
let ana: Player;

const view = (p: Player | null, surface: string) => call(world, p, 'POST', '/api/v1/views', { surface });
const left = (p: Player | null, surface: unknown, ms: unknown) => call(world, p, 'POST', '/api/v1/views/left', { surface, ms });
const later = (ms: number): void => {
  world.clock.now += ms;
};
const pass = async (): Promise<void> => {
  await world.app.runEvents?.();
};
const rows = () => prisma.sitting.findMany({ orderBy: { startedAt: 'asc' } });

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW });
  ana = await signIn(world, 'ana');
  // Signing in is not part of the sitting under test.
  later(0);
});

afterEach(async () => {
  await world.app.close();
});

afterAll(async () => {
  await reset();
});

describe('a sitting', () => {
  it('is held in memory while open and written once, after half an hour of quiet', async () => {
    await view(ana, 'feed');
    later(2 * MIN);
    expect((await call(world, ana, 'POST', '/api/v1/shares', { surface: 'session' })).status).toBe(204);
    later(1 * MIN);
    await view(ana, 'daily');
    later(1 * MIN);
    expect((await left(ana, 'daily', 45_000)).status).toBe(204);
    await pass();
    expect(await rows()).toEqual([]); // still open: nothing stored

    later(31 * MIN);
    await pass();
    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      tenantId: TENANT_ID, userId: ana.userId, views: 2, did: 1, reached: ['feed', 'daily'], didOn: ['invite'],
      firstSurface: 'feed', lastSurface: 'daily', lastDid: 'share', activeMs: 45_000,
    });
    expect(stored[0]!.startedAt.toISOString()).toBe(NOW);
    expect(stored[0]!.endedAt.getTime() - stored[0]!.startedAt.getTime()).toBe(4 * MIN);

    await pass(); // a second pass stores nothing more
    expect(await rows()).toHaveLength(1);
  });

  it('counts nothing for a request that was refused, or for a route that is not on the list', async () => {
    await view(ana, 'feed');
    expect((await call(world, ana, 'POST', '/api/v1/shares', { surface: 'nope' })).status).toBe(422);
    expect((await view(ana, '/u/someone')).status).toBe(422);
    await call(world, ana, 'GET', '/api/v1/account');
    later(31 * MIN);
    await pass();
    expect(await rows()).toMatchObject([{ views: 1, did: 0, reached: ['feed'], didOn: [], lastDid: null }]);
  });

  it('keeps nothing for a visitor who is signed out', async () => {
    await view(null, 'feed');
    expect((await left(null, 'feed', 5_000)).status).toBe(204);
    later(31 * MIN);
    await pass();
    expect(await rows()).toEqual([]);
  });

  it('is two sittings when the player comes back after the idle window', async () => {
    await view(ana, 'feed');
    later(40 * MIN);
    await view(ana, 'room');
    await pass();
    expect((await rows()).map((r) => r.lastSurface)).toEqual(['feed']); // the first closed when the second opened
    later(31 * MIN);
    await pass();
    expect((await rows()).map((r) => r.lastSurface)).toEqual(['feed', 'room']);
  });

  it('is stored when the API stops, so a restart loses none', async () => {
    await view(ana, 'arcade');
    await world.app.close();
    expect(await rows()).toMatchObject([{ userId: ana.userId, reached: ['arcade'] }]);
    world = await makeWorld({ at: NOW });
  });

  it('is dropped for a load-test account, and belongs to nobody for an account that said it is under 18', async () => {
    const kid = await signIn(world, 'kid');
    const bot = await signIn(world, 'bot');
    await prisma.user.update({ where: { id: kid.userId }, data: { minorSaidAt: new Date(NOW) } });
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await view(kid, 'daily');
    await view(bot, 'daily');
    later(31 * MIN);
    await pass();
    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ userId: null, reached: ['daily'] });
    expect(JSON.stringify(stored)).not.toContain(kid.userId);
  });

  it('goes with the account, and after 30 days', async () => {
    const bo = await signIn(world, 'bea');
    await view(ana, 'feed');
    await view(bo, 'feed');
    later(31 * MIN);
    await pass();
    expect(await rows()).toHaveLength(2);
    await prisma.user.delete({ where: { id: bo.userId } });
    expect((await rows()).map((r) => r.userId)).toEqual([ana.userId]);
    later(31 * 24 * 60 * MIN);
    await pass();
    expect(await rows()).toEqual([]);
  });

  it('refuses a leave report that is not a known page and a number', async () => {
    expect((await left(ana, 'not-a-page', 100)).status).toBe(422);
    expect((await left(ana, 'feed', -1)).status).toBe(422);
    expect((await left(ana, 'feed', 'long')).status).toBe(422);
  });
});

describe('the staff report', () => {
  const report = (p: Player | null, qs = '') => call<platform.StaffSittingsResponse>(world, p, 'GET', `/api/v1/staff/sittings${qs}`);

  it('is for admins and the operator only', async () => {
    expect((await report(null)).status).toBe(401);
    expect((await report(ana)).status).toBe(403);
    await promote(ana, 'moderator');
    expect((await report(ana)).status).toBe(403);
    await promote(ana, 'admin');
    expect((await report(ana)).status).toBe(200);
  });

  it('says per page how many sittings reached it, did something there and ended there, and moves with the data', async () => {
    const bo = await signIn(world, 'bea');
    const cy = await signIn(world, 'cyd');
    await promote(ana, 'admin');
    // bo: feed, then daily, shares there... a share is counted on the invite page.
    await view(bo, 'feed');
    await view(bo, 'invite');
    await call(world, bo, 'POST', '/api/v1/shares', { surface: 'invite' });
    // cy: feed only, nothing done.
    await view(cy, 'feed');
    later(31 * MIN);
    await pass();

    const first = (await report(ana)).body;
    expect(first.sittings).toBe(2);
    expect(first.idle).toMatchObject({ k: 1, n: 2 });
    expect(first.campus).toBe(TENANT_ID);
    const feed = first.surfaces.find((s) => s.surface === 'feed')!;
    const invite = first.surfaces.find((s) => s.surface === 'invite')!;
    expect(feed).toMatchObject({ reached: 2, did: { k: 0, n: 2 }, ended: { k: 1, n: 2 } });
    expect(invite).toMatchObject({ reached: 1, did: { k: 1, n: 1 }, ended: { k: 1, n: 2 } });
    expect(JSON.stringify(first)).not.toContain(bo.userId);

    // One more sitting that ends on the feed: the feed's numbers move.
    await view(cy, 'feed');
    later(31 * MIN);
    await pass();
    // A staff session does not outlast the hour that has now gone by: a second admin reads it.
    const dee = await signIn(world, 'dee');
    await promote(dee, 'admin');
    const second = (await report(dee)).body;
    expect(second.sittings).toBe(3);
    expect(second.surfaces.find((s) => s.surface === 'feed')).toMatchObject({ reached: 3, ended: { k: 2, n: 3 } });
  });
});

describe('two writers and a share from elsewhere', () => {
  it('writes each sitting once when the timed pass and the shutdown meet', async () => {
    await view(ana, 'feed');
    later(31 * MIN);
    await Promise.all([pass(), world.app.close()]);
    expect(await rows()).toHaveLength(1);
  });

  it('counts a thing done on a page only for a sitting that reached that page', async () => {
    const bea = await signIn(world, 'bea');
    const dee = await signIn(world, 'dee');
    await promote(dee, 'admin');
    // ana looks at the invite page and does nothing; bea shares from another page and never sees it.
    await view(ana, 'invite');
    await view(bea, 'feed');
    await call(world, bea, 'POST', '/api/v1/shares', { surface: 'start' });
    later(31 * MIN);
    await pass();
    const report = (await call<platform.StaffSittingsResponse>(world, dee, 'GET', '/api/v1/staff/sittings')).body;
    expect(report.surfaces.find((s) => s.surface === 'invite')).toMatchObject({ reached: 1, did: { k: 0, n: 1 } });
  });
});

describe('the list of things done', () => {
  it('names only routes the API serves', () => {
    for (const row of platform.DID_ROUTES) {
      expect(world.app.hasRoute({ method: row.method, url: row.route }), `${row.method} ${row.route}`).toBe(true);
    }
  });
});
