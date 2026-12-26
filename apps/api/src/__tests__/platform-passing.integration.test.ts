// Passing, end to end (docs/PASSING.md): turning it on, the codes a phone broadcasts, what a report
// of heard codes makes, who is never passed, and when a pass is first shown.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { passing, type feed } from '@quad/core';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-02-01T15:07:00.000Z'; // 10:07 in the morning at Rutgers
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let world: World;
let ana: Player;
let ben: Player;

const adult = (p: Player) => prisma.user.update({ where: { id: p.userId }, data: { adultAttestedAt: new Date(NOW), minorSaidAt: null } });
const turnOn = (p: Player) => call<passing.PassingState>(world, p, 'POST', '/api/v1/passing', {});
const turnOff = (p: Player) => call<passing.PassingState>(world, p, 'DELETE', '/api/v1/passing');
const codes = (p: Player) => call<passing.CodesResponse>(world, p, 'POST', '/api/v1/passing/codes', {});
const report = (p: Player | null, heard: unknown) => call(world, p, 'POST', '/api/v1/passing/heard', { heard });
const passed = async (p: Player) => (await call<passing.PassedResponse>(world, p, 'GET', '/api/v1/passing/passed')).body.passed;
const later = (ms: number): void => {
  world.clock.now += ms;
};
const at = () => new Date(world.clock.now).toISOString();
const ready = async (name: string): Promise<Player> => {
  const p = await signIn(world, name);
  await adult(p);
  expect((await turnOn(p)).status).toBe(200);
  return p;
};
/** The code `p` broadcasts right now. */
const codeOf = async (p: Player): Promise<string> => (await codes(p)).body.codes[0]!.code;
const hears = async (p: Player, other: Player) => report(p, [{ code: await codeOf(other), at: at() }]);

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 365 * 24 * 3600 });
  ana = await ready('ana');
  ben = await ready('ben');
});

afterEach(async () => {
  await world.app.close();
});

afterAll(async () => {
  await reset();
});

describe('turning it on', () => {
  it('is off for a new account, and refused until the player has said they are 18 or older', async () => {
    const cat = await signIn(world, 'cat');
    expect((await call(world, cat, 'GET', '/api/v1/passing')).body).toEqual({ on: false, needs: 'age' });
    const refused = await turnOn(cat);
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { details: { reason: 'age' } } });
    await adult(cat);
    expect((await call(world, cat, 'GET', '/api/v1/passing')).body).toEqual({ on: false, needs: null });
    expect((await turnOn(cat)).body).toEqual({ on: true, needs: null });
  });

  it('needs an account on every route', async () => {
    for (const [method, url] of [['GET', ''], ['POST', ''], ['DELETE', ''], ['POST', '/codes'], ['POST', '/heard'], ['GET', '/passed']] as const) {
      expect((await call(world, null, method, `/api/v1/passing${url}`, method === 'POST' ? {} : undefined)).status, `${method} ${url}`).toBe(401);
    }
  });

  it('off deletes the codes, so one heard before cannot name the player', async () => {
    const code = await codeOf(ben);
    expect((await turnOff(ben)).body).toEqual({ on: false, needs: null });
    expect(await prisma.passingCode.count({ where: { userId: ben.userId } })).toBe(0);
    expect((await codes(ben)).status).toBe(409);
    expect((await report(ana, [{ code, at: at() }])).status).toBe(204);
    expect(await prisma.pass.count()).toBe(0);
  });
});

describe('codes', () => {
  it('are a day of 15-minute codes, the same ones when asked again', async () => {
    const first = (await codes(ana)).body;
    expect(first.codes).toHaveLength(96);
    expect(first.codes[0]).toMatchObject({ from: '2027-02-01T15:00:00.000Z', until: '2027-02-01T15:15:00.000Z' });
    expect(new Set(first.codes.map((c) => c.code)).size).toBe(96);
    expect(first.service).toBe(passing.SERVICE_UUID);
    later(HOUR);
    const again = (await codes(ana)).body;
    expect(again.codes.slice(0, 92)).toEqual(first.codes.slice(4));
  });
});

describe('hearing someone', () => {
  it('makes one pass for both, whoever heard and however often', async () => {
    expect((await hears(ana, ben)).status).toBe(204);
    expect((await hears(ana, ben)).status).toBe(204);
    expect((await hears(ben, ana)).status).toBe(204);
    const rows = await prisma.pass.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: TENANT_ID, day: '2027-02-01', source: 'beacon' });
    later(3 * HOUR);
    expect((await passed(ana)).map((p) => p.player.handle)).toEqual(['ben']);
    expect((await passed(ben)).map((p) => p.player.handle)).toEqual(['ana']);
  });

  it('is not shown until its bell, and never says where or when', async () => {
    await hears(ana, ben); // 15:07, so the 18:00 bell
    later(2 * HOUR);
    expect(await passed(ana)).toEqual([]);
    expect(await platformRepo.passing.passedAmong(TENANT_ID, ana.userId, [ben.userId], new Date(world.clock.now))).toEqual([]);
    later(53 * MIN);
    const [pass] = await passed(ana);
    expect(Object.keys(pass!).sort()).toEqual(['day', 'days', 'player']);
    expect(pass).toMatchObject({ day: '2027-02-01', days: 1 });
    expect(await platformRepo.passing.passedAmong(TENANT_ID, ana.userId, [ben.userId, 'nobody'], new Date(world.clock.now))).toEqual([ben.userId]);
  });

  it('answers the same whether or not anything matched', async () => {
    const hit = await hears(ana, ben);
    const miss = await report(ana, [{ code: 'f'.repeat(32), at: at() }]);
    expect([hit.status, hit.body]).toEqual([miss.status, miss.body]);
    expect((await report(ana, 'nope')).status).toBe(422);
  });

  it('takes a report made hours later, but not a code replayed after its slot', async () => {
    const code = await codeOf(ben);
    const heardAt = at();
    later(5 * HOUR);
    await report(ana, [{ code, at: at() }]);
    expect(await prisma.pass.count()).toBe(0);
    await report(ana, [{ code, at: heardAt }]);
    expect(await prisma.pass.count()).toBe(1);
  });

  it('files the pass under the campus day, not the UTC one', async () => {
    world.clock.now = Date.parse('2027-02-02T03:30:00.000Z'); // 22:30 on Feb 1 at Rutgers
    await hears(ana, ben);
    expect((await prisma.pass.findFirstOrThrow()).day).toBe('2027-02-01');
  });

  it('counts the days two players have passed, once a day', async () => {
    await hears(ana, ben);
    later(DAY);
    await hears(ben, ana);
    later(3 * HOUR);
    expect(await passed(ana)).toMatchObject([{ day: '2027-02-02', days: 2 }]);
    later(2 * DAY);
    expect(await passed(ana)).toEqual([]); // older than yesterday
  });
});

describe('the feed', () => {
  const offer = (owner: Player) => platformRepo.moments.offer({
    tenantId: TENANT_ID, game: 'quick', type: 'ghost', ownerUserId: owner.userId, about: 'a', facts: { streak: 3 }, play: {}, expiresAt: new Date(world.clock.now + 2 * DAY),
  });
  const relations = async (p: Player): Promise<unknown[]> => {
    const res = await call<feed.MixResponse>(world, p, 'GET', '/api/v1/feed/mix?from=0');
    expect(res.status, res.raw).toBe(200);
    return res.body.cards.flatMap((c) => (c.kind === 'moment' ? [c.relation] : []));
  };

  it('says nothing of a pass before its bell', async () => {
    await offer(ben);
    await hears(ana, ben);
    expect(await relations(ana)).toEqual([null]);
  });

  it('says "You passed @ben." on his moment after it, and stops the moment he turns passing off', async () => {
    await offer(ben);
    await hears(ana, ben);
    later(3 * HOUR);
    expect(await relations(ana)).toEqual(['passed']);
    expect(await relations(ana)).toEqual(['passed']);
    await turnOff(ben);
    expect(await relations(ana)).not.toContain('passed');
  });
});

describe('who is never passed', () => {
  it('yourself, someone under 18, someone hidden, someone blocked', async () => {
    await hears(ana, ana);
    await prisma.user.update({ where: { id: ben.userId }, data: { minorSaidAt: new Date(NOW) } });
    const cat = await ready('cat');
    const code = await codeOf(cat);
    await prisma.block.create({ data: { blockerUserId: cat.userId, blockedUserId: ana.userId } });
    await report(ana, [{ code, at: at() }]);
    expect((await codes(ben)).status).toBe(409);
    expect(await prisma.pass.count()).toBe(0);
  });

  it('is decided again on every read: a block, hiding or an under-18 answer takes a shown pass away', async () => {
    await hears(ana, ben);
    later(3 * HOUR);
    const both = async () => [(await passed(ana)).length, (await passed(ben)).length];
    const among = async () => (await platformRepo.passing.passedAmong(TENANT_ID, ana.userId, [ben.userId], new Date(world.clock.now))).length;
    expect([await both(), await among()]).toEqual([[1, 1], 1]);
    await prisma.block.create({ data: { blockerUserId: ben.userId, blockedUserId: ana.userId } });
    expect([await both(), await among()]).toEqual([[0, 0], 0]);
    await prisma.block.deleteMany();
    await turnOff(ben);
    expect([await both(), await among()]).toEqual([[0, 0], 0]);
    await turnOn(ben);
    await prisma.user.update({ where: { id: ben.userId }, data: { minorSaidAt: new Date(NOW) } });
    // For both of them: the one who said it reads no passes from before either.
    expect([await both(), await among()]).toEqual([[0, 0], 0]);
  });

  it('a load-test account, or a player of another campus', async () => {
    await prisma.tenant.create({ data: { id: 'ten_other', slug: 'other', publicTitle: 'Other', status: 'active' } });
    const code = await codeOf(ben);
    await prisma.membership.updateMany({ where: { userId: ben.userId }, data: { tenantId: 'ten_other' } });
    await report(ana, [{ code, at: at() }]);
    await prisma.membership.updateMany({ where: { userId: ben.userId }, data: { tenantId: TENANT_ID } });
    await prisma.user.update({ where: { id: ben.userId }, data: { isSynthetic: true } });
    await report(ana, [{ code, at: at() }]);
    expect(await prisma.pass.count()).toBe(0);
  });
});

describe('a room of players', () => {
  it('passes everyone with everyone, up to the daily cap', async () => {
    const day = '2027-02-01';
    const crowd = Array.from({ length: 45 }, (_, i) => ({ id: `crowd_${String(i).padStart(2, '0')}`, email: `c${i}@rutgers.edu`, status: 'active', publicHandle: `crowd${i}`, handleKey: `crowd${i}`, adultAttestedAt: new Date(NOW) }));
    await prisma.user.createMany({ data: crowd });
    await prisma.membership.createMany({ data: crowd.map((u) => ({ tenantId: TENANT_ID, userId: u.id, role: 'student', status: 'active' })) });
    await prisma.passingPref.createMany({ data: crowd.map((u) => ({ userId: u.id, onAt: new Date(NOW) })) });
    const three = crowd.slice(0, 3).map((u) => u.id);
    const together = (userIds: string[]) => platformRepo.passing.together({ tenantId: TENANT_ID, userIds, source: 'party', day, at: new Date(NOW) });
    expect(await together(three)).toBe(3);
    expect(await together(three)).toBe(0);
    for (const u of crowd) await together([ana.userId, u.id]);
    expect(await prisma.pass.count({ where: { OR: [{ lowUserId: ana.userId }, { highUserId: ana.userId }] } })).toBe(passing.DAILY_CAP);
  });

  it('two phones reporting each other at once make one pass and neither fails', async () => {
    const [a, b] = [await codeOf(ana), await codeOf(ben)];
    const done = await Promise.all([report(ana, [{ code: b, at: at() }]), report(ben, [{ code: a, at: at() }])]);
    expect(done.map((r) => r.status)).toEqual([204, 204]);
    expect(await prisma.pass.count()).toBe(1);
  });
});

describe('what is kept', () => {
  it('deletes codes after two days and passes after their keep, on the timed pass', async () => {
    await hears(ana, ben);
    later(4 * DAY);
    await world.app.runEvents?.();
    expect(await prisma.passingCode.count()).toBe(0);
    expect(await prisma.pass.count()).toBe(1);
    later(passing.PASS_KEEP_DAYS * DAY);
    await world.app.runEvents?.();
    expect(await prisma.pass.count()).toBe(0);
  });

  it('nothing of an account once its player deletes it, and the other player no longer sees it', async () => {
    await hears(ana, ben);
    later(4 * HOUR);
    expect(await passed(ana)).toHaveLength(1);
    expect((await call(world, ben, 'DELETE', '/api/v1/account', { confirm: 'ben' })).status).toBe(204);
    expect(await prisma.pass.count()).toBe(0);
    expect(await prisma.passingPref.count({ where: { userId: ben.userId } })).toBe(0);
    expect(await prisma.passingCode.count({ where: { userId: ben.userId } })).toBe(0);
    expect(await passed(ana)).toEqual([]);
    expect(await prisma.passingPref.count({ where: { userId: ana.userId } })).toBe(1);
  });
});
