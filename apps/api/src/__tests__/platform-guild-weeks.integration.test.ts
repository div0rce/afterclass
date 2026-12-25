// Guild progression: each closed week of the guild board is stored once, from real plays, and a
// guild's experience, level, streak, weekly podiums and emblem unlocks are read from those rows.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ZONES, TENANT_ID, call, give, makeWorld, outsider, platformRepo, prisma, promote, quad, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

// A Wednesday. The current week began Monday 2026-12-07; the last closed week began 2026-11-30.
const AT = '2026-12-09T12:00:00.000Z';
const THIS_WEEK = new Date('2026-12-07T00:00:00.000Z');
const LAST_WEEK = new Date('2026-11-30T00:00:00.000Z');
const daysAfter = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

let world: World;
let ana: Player, ben: Player, cat: Player, dan: Player, eve: Player;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: AT });
  [ana, ben, cat, dan, eve] = await Promise.all(['ana', 'ben', 'cat', 'dan', 'eve'].map((n) => signIn(world, n)));
  // Big Crowd: three members, one plays a little. Small Act: two members who both play.
  await found(ana, 'Big Crowd', 'BIG');
  for (const p of [ben, cat]) expect((await call(world, p, 'POST', '/api/v1/guilds/big-crowd/join')).status).toBe(200);
  await found(dan, 'Small Act', 'SML');
  expect((await call(world, eve, 'POST', '/api/v1/guilds/small-act/join')).status).toBe(200);
  // Everyone was in their guild before the weeks under test.
  await prisma.guildMember.updateMany({ data: { joinedAt: new Date('2026-01-01T00:00:00Z') } });
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

async function found(owner: Player, name: string, tag: string, emblem?: unknown): Promise<number> {
  await give(owner, 100);
  return (await call(world, owner, 'POST', '/api/v1/guilds', { name, tag, ...(emblem ? { emblem } : {}) })).status;
}
// Both day tallies, as a play writes them; guild boards read the campus one.
const play = async (userId: string, day: Date, score: number, tenantId = TENANT_ID): Promise<void> => {
  const data = { userId, gameId: 'quad', day, tenantId, score };
  await prisma.$transaction([prisma.gameDay.create({ data }), prisma.campusDay.create({ data })]);
};
const guildId = async (slug: string) => (await prisma.guild.findFirstOrThrow({ where: { slug }, select: { id: true } })).id;
const stored = () => prisma.guildWeek.findMany({ orderBy: [{ weekStart: 'asc' }, { rank: 'asc' }], select: { guildId: true, weekStart: true, score: true, activeMembers: true, rank: true, challengeMet: true, tenantId: true } });

interface Detail {
  trophies: Array<{ kind: string; rank: number; at: string }>;
  progression: { xp: number; level: number; nextLevelXp: number; streak: number; challenge: { target: number; members: number; met: boolean }; weeks: Array<{ weekStart: string; score: number; rank: number; challengeMet: boolean }>; podiums: number };
}
const detail = async (p: Player, slug: string) => (await call<Detail>(world, p, 'GET', `/api/v1/guilds/${slug}`)).body;

describe('closing a week', () => {
  it('stores a closed week once, however many passes and servers run it', async () => {
    await play(cat.userId, daysAfter(LAST_WEEK, 1), 10);
    await play(dan.userId, daysAfter(LAST_WEEK, 2), 50);
    const other = await makeWorld({ at: AT });
    await Promise.all([world.app.runEvents?.(), world.app.runEvents?.(), other.app.runEvents?.()]);
    await world.app.runEvents?.();
    await other.app.close();
    const rows = await stored();
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.weekStart.getTime() === LAST_WEEK.getTime())).toBe(true);
  });

  it('stores the live capped score for exactly that week, and a big quiet guild does not outrank a small active one', async () => {
    // Small Act: 500 (capped to 200) + 100. Big Crowd: one member with 10. Plays either side of the week stay out.
    await Promise.all([
      play(dan.userId, daysAfter(LAST_WEEK, 0), 500),
      play(eve.userId, daysAfter(LAST_WEEK, 6), 100),
      play(cat.userId, daysAfter(LAST_WEEK, 3), 10),
      play(ana.userId, daysAfter(LAST_WEEK, -1), 900),
      play(ben.userId, THIS_WEEK, 900),
    ]);
    const live = await platformRepo.guilds.scores(TENANT_ID, 'quad', LAST_WEEK, 10, 200, { until: daysAfter(LAST_WEEK, 6) });
    await world.app.runEvents?.();
    const [small, big] = [await guildId('small-act'), await guildId('big-crowd')];
    // Ana's play the Sunday before is in a week before the first close, which is never ranked.
    const rows = await stored();
    expect(rows.map((r) => [r.guildId, r.score, r.activeMembers, r.rank, r.challengeMet])).toEqual([
      [small, 300, 2, 1, true],
      [big, 10, 1, 2, false],
    ]);
    expect(rows.map((r) => r.score)).toEqual([live.get(small)?.score, live.get(big)?.score]);
  });

  it('writes each row once: a second save of the same week inserts only what is new, and does not fail', async () => {
    const [small, big] = [await guildId('small-act'), await guildId('big-crowd')];
    const row = (guildId: string, score: number) => ({ tenantId: TENANT_ID, guildId, weekStart: LAST_WEEK, score, activeMembers: 1, rank: 1, challengeMet: false });
    expect(await platformRepo.guilds.saveWeek([row(small, 20)])).toBe(1);
    expect(await platformRepo.guilds.saveWeek([row(small, 99), row(big, 5)])).toBe(1);
    expect((await stored()).map((r) => [r.guildId, r.score])).toEqual([[small, 20], [big, 5]]);
  });

  it('stores nothing for a week that has not ended, never ranks weeks from before the first close, and makes up a missed week after it', async () => {
    await play(dan.userId, daysAfter(THIS_WEEK, 1), 50);
    await play(dan.userId, daysAfter(LAST_WEEK, -14), 40);
    await world.app.runEvents?.();
    // A university's first close is the last closed week only: nobody played in it, so nothing is
    // stored, and the week of the 40 points is not ranked after the fact.
    expect(await prisma.guildWeek.count()).toBe(0);
    // Once a week is stored, a week the pass missed after it is made up from real plays.
    await prisma.guildWeek.create({ data: { tenantId: TENANT_ID, guildId: await guildId('small-act'), weekStart: daysAfter(LAST_WEEK, -21), score: 5, activeMembers: 1, rank: 1, challengeMet: false } });
    await world.app.runEvents?.();
    const rows = await stored();
    expect(rows.map((r) => [r.weekStart.toISOString().slice(0, 10), r.score])).toEqual([['2026-11-09', 5], ['2026-11-16', 40]]);
    // A week where nobody played has no row: nothing is written for a guild that did not score.
    expect(await prisma.guildWeek.count({ where: { weekStart: LAST_WEEK } })).toBe(0);
  });

  it('recounts a stored week when staff remove a player from the guild board after it closed, and again when they lift it', async () => {
    await promote(ana, 'moderator');
    await play(dan.userId, daysAfter(LAST_WEEK, 1), 50);
    await play(eve.userId, daysAfter(LAST_WEEK, 1), 10);
    await play(cat.userId, daysAfter(LAST_WEEK, 2), 30);
    await world.app.runEvents?.();
    const [small, big] = [await guildId('small-act'), await guildId('big-crowd')];
    const ranks = async () => (await stored()).map((r) => [r.guildId, r.score, r.rank]);
    expect(await ranks()).toEqual([[small, 60, 1], [big, 30, 2]]);

    const url = '/api/v1/staff/scores/exclusions/dan';
    // A removal from another board does not touch the guild weeks.
    expect((await call(world, ana, 'PUT', url, { board: 'quad.placed', reason: 'botting' })).status).toBe(200);
    expect(await prisma.guildWeek.count({ where: { recount: true } })).toBe(0);
    expect((await call(world, ana, 'PUT', url, { board: 'guilds', reason: 'botting' })).status).toBe(200);
    await world.app.runEvents?.();
    expect(await ranks()).toEqual([[big, 30, 1], [small, 10, 2]]);
    expect((await detail(eve, 'small-act')).progression).toMatchObject({ xp: 10, podiums: 1 });

    // A guild suspended since the week closed keeps its stored place in a recount.
    await prisma.guild.updateMany({ where: { slug: 'big-crowd' }, data: { status: 'suspended' } });
    expect((await call(world, ana, 'DELETE', url, { board: 'guilds', reason: 'mistake' })).status).toBe(200);
    await world.app.runEvents?.();
    expect(await ranks()).toEqual([[small, 60, 1], [big, 30, 2]]);
    expect(await prisma.guildWeek.count({ where: { recount: true } })).toBe(0);
  });

  it('recounts stored weeks after a suspension and after a repair of the play tallies', async () => {
    await play(dan.userId, daysAfter(LAST_WEEK, 1), 50);
    await play(eve.userId, daysAfter(LAST_WEEK, 1), 10);
    await world.app.runEvents?.();
    expect((await stored()).map((r) => r.score)).toEqual([60]);
    // Only active accounts count: Eve's suspension takes her points out of the week.
    const applied = await quad.applyMemberModeration({ tenantId: TENANT_ID, actorUserId: ana.userId, targetUserId: eve.userId, actionType: 'suspend_member', status: 'suspended', reason: 'test', idempotencyKey: 'guild-week-suspend' });
    expect(applied.kind).toBe('applied');
    await world.app.runEvents?.();
    expect((await stored()).map((r) => r.score)).toEqual([50]);
    // Dan's tally has no placement behind it: the recount removes it, and the week with it.
    await platformRepo.scores.recountQuad(ZONES);
    await world.app.runEvents?.();
    expect(await prisma.guildWeek.count()).toBe(0);
  });

  it("keeps another university's guilds out of the ranks and the payloads", async () => {
    const zed = await outsider('zed');
    const theirs = await prisma.guild.create({ data: { tenantId: 'ten_other', slug: 'small-act', name: 'Elsewhere', tag: 'ELS', createdByUserId: zed } });
    await prisma.guildMember.create({ data: { tenantId: 'ten_other', guildId: theirs.id, userId: zed, role: 'owner', joinedAt: new Date('2026-01-01T00:00:00Z') } });
    await play(zed, daysAfter(LAST_WEEK, 1), 200, 'ten_other');
    await play(dan.userId, daysAfter(LAST_WEEK, 1), 20);
    await world.app.runEvents?.();
    const rows = await stored();
    // Each ranked only among its own university's guilds.
    expect(rows.map((r) => [r.tenantId, r.rank, r.score]).sort()).toEqual([['ten_other', 1, 200], [TENANT_ID, 1, 20]]);
    const page = await detail(dan, 'small-act');
    expect(page.progression.weeks).toEqual([{ weekStart: LAST_WEEK.toISOString(), score: 20, rank: 1, challengeMet: false }]);
    expect(page.progression.xp).toBe(20);
  });
});

describe('progression on the guild page', () => {
  const week = async (slug: string, weekStart: Date, score: number, rank: number, challengeMet: boolean) =>
    prisma.guildWeek.create({ data: { tenantId: TENANT_ID, guildId: await guildId(slug), weekStart, score, activeMembers: 2, rank, challengeMet } });

  it('reads experience, level, streak and podiums from the stored weeks, and the challenge from this week', async () => {
    await week('small-act', LAST_WEEK, 700, 1, true);
    await week('small-act', daysAfter(LAST_WEEK, -7), 600, 4, true);
    await week('small-act', daysAfter(LAST_WEEK, -14), 300, 2, false);
    await week('small-act', daysAfter(LAST_WEEK, -21), 50, 5, true);
    // Plays this week count for the challenge, never for experience until the week closes.
    await play(dan.userId, daysAfter(THIS_WEEK, 1), 999);

    const page = await detail(eve, 'small-act');
    expect(page.progression).toMatchObject({ xp: 1650, level: 3, nextLevelXp: 3000, streak: 2, podiums: 2, challenge: { target: 2, members: 1, met: false } });
    expect(page.progression.weeks.map((w) => [w.weekStart.slice(0, 10), w.rank])).toEqual([['2026-11-30', 1], ['2026-11-23', 4], ['2026-11-16', 2], ['2026-11-09', 5]]);
    expect(page.trophies.filter((t) => t.kind === 'week').map((t) => [t.rank, t.at.slice(0, 10)])).toEqual([[1, '2026-11-30'], [2, '2026-11-16']]);

    await play(eve.userId, daysAfter(THIS_WEEK, 2), 5);
    expect((await detail(eve, 'small-act')).progression.challenge).toEqual({ target: 2, members: 2, met: true });
    // Nothing about the players behind it is in the progression.
    expect(JSON.stringify(page.progression)).not.toMatch(/@|userId|email/);
  });

  it('refuses a locked emblem color until the guild reaches its level', async () => {
    const bronze = { shape: 'shield', fg: '#b0703c', bg: '#0b0d1c', pattern: 'solid' };
    const royal = { ...bronze, fg: '#5b2a86' };
    expect(await found(await signIn(world, 'fay'), 'New Folk', 'NEW', bronze)).toBe(422);
    const patch = (emblem: unknown) => call(world, dan, 'PATCH', '/api/v1/guilds/small-act', { emblem });
    expect((await patch(bronze)).status).toBe(422);
    await week('small-act', LAST_WEEK, 1500, 1, true);
    expect((await patch(bronze)).status).toBe(200);
    expect((await patch(royal)).status).toBe(422);
    await week('small-act', daysAfter(LAST_WEEK, -7), 3500, 1, true);
    expect((await patch(royal)).status).toBe(200);
  });
});
