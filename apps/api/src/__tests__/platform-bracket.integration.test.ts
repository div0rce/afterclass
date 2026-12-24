// The campus bracket through the real app and database (docs/BRACKET.md): the release flag, a field
// written and put on by staff, a week voted over HTTP on the campus clock, one vote a matchup, the
// split shown only after voting, the nightly close (more votes, then the better seed), load-test
// votes kept out of the counts, the stored result, that a vote pays nothing, and one campus never
// seeing another's bracket.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { vote } from '@quad/core';
import { TENANT_ID, call, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'bracket-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ bracket: { enabled: true } }));
const release = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};

// Sunday Jan 31, 2027, 10:00 in New York (the campus clock). The week under test starts Monday Feb 1.
const SUNDAY = '2027-01-31T15:00:00.000Z';
const MONDAY = '2027-02-01';
/** 10:00 campus time on the nth day of the week (0 is Monday). */
const morning = (n: number): number => Date.parse('2027-02-01T15:00:00.000Z') + n * 86_400_000;

let world: World;
let staff: Player;

const field = (n: number): Array<{ name: string }> => Array.from({ length: n }, (_, i) => ({ name: `Thing ${i + 1}` }));
const get = async (p: Player | null, q = ''): Promise<vote.BracketView> => (await call<vote.BracketView>(world, p, 'GET', `/api/v1/bracket${q}`)).body;
const cast = (p: Player | null, id: string, round: number, slot: number, entry: string) => call<vote.BracketVoteResponse>(world, p, 'POST', '/api/v1/bracket/vote', { id, round, slot, entry });
const sweep = async (): Promise<void> => world.app.runBracket?.();

/** Write a field of `n` starting on `startDay` and put it on. Returns its id and the entry ids by seed (index 0 is seed 1). */
async function putOn(n = 4, startDay = MONDAY): Promise<{ id: string; seeds: string[] }> {
  const made = await call<vote.StaffBracket>(world, staff, 'POST', '/api/v1/staff/bracket', { title: 'Best of campus', startDay, entries: field(n) });
  expect(made.status, made.raw).toBe(201);
  const live = await call<vote.StaffBracket>(world, staff, 'POST', `/api/v1/staff/bracket/${made.body.id}/publish`);
  expect(live.status, live.raw).toBe(200);
  return { id: made.body.id, seeds: live.body.entries.map((e) => e.id) };
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  release(true);
  world = await makeWorld({ at: SUNDAY, sessionTtlSeconds: 14 * 24 * 60 * 60 });
  staff = await signIn(world, 'staffer');
  await promote(staff, 'admin');
});
afterEach(() => release(false));
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the release flag', () => {
  it('answers 404 on the player routes and closes nothing while the bracket is off', async () => {
    const { id, seeds } = await putOn();
    release(false);
    const ana = await signIn(world, 'ana');
    world.clock.now = morning(0);
    expect((await call(world, ana, 'GET', '/api/v1/bracket')).status).toBe(404);
    expect((await cast(ana, id, 1, 0, seeds[0]!)).status).toBe(404);
    expect((await call(world, null, 'GET', '/api/v1/bracket?campus=rutgers')).status).toBe(404);
    world.clock.now = morning(3);
    await sweep();
    expect((await platformRepo.bracket.byId(id))?.matches.every((m) => m.reportedAt === null)).toBe(true);
  });
});

describe('writing the field', () => {
  it('is an admin’s call, and takes only a full field of distinct names that fits Monday to Friday', async () => {
    const mod = await signIn(world, 'dana');
    await promote(mod, 'moderator');
    const ana = await signIn(world, 'ana');
    const draft = { title: 'Best of campus', startDay: MONDAY, entries: field(4) };
    expect((await call(world, ana, 'POST', '/api/v1/staff/bracket', draft)).status).toBe(403);
    expect((await call(world, mod, 'POST', '/api/v1/staff/bracket', draft)).status).toBe(403);
    expect((await call(world, mod, 'GET', '/api/v1/staff/bracket')).status).toBe(200);
    expect((await call(world, ana, 'GET', '/api/v1/staff/bracket')).status).toBe(403);
    for (const bad of [
      { ...draft, title: '' },
      { ...draft, startDay: 'Monday' },
      { ...draft, entries: field(5) },
      { ...draft, entries: field(32), startDay: '2027-02-02' },
      { ...draft, entries: [{ name: 'Same' }, { name: 'same' }, { name: 'C' }, { name: 'D' }] },
      { ...draft, entries: [{ name: 'A', color: 'red' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] },
    ]) {
      expect((await call(world, staff, 'POST', '/api/v1/staff/bracket', bad)).status, JSON.stringify(bad).slice(0, 80)).toBe(422);
    }
    const made = await call<vote.StaffBracket>(world, staff, 'POST', '/api/v1/staff/bracket', { ...draft, entries: field(32) });
    expect(made.status, made.raw).toBe(201);
    expect(made.body.entries).toHaveLength(32);
    expect(made.body.entries[0]).toMatchObject({ seed: 1, name: 'Thing 1', color: '#51e9f4' });
    expect(made.body.status).toBe('draft');
    // A draft is nobody's bracket yet.
    expect((await get(ana)).state).toBe('none');
  });

  it('runs one at a time, refuses a first day that has passed, and lets a bracket go only before it starts', async () => {
    const { id } = await putOn();
    const second = await call<vote.StaffBracket>(world, staff, 'POST', '/api/v1/staff/bracket', { title: 'Another', startDay: '2027-02-08', entries: field(4) });
    expect((await call(world, staff, 'POST', `/api/v1/staff/bracket/${second.body.id}/publish`)).status).toBe(409);
    expect((await call(world, staff, 'POST', `/api/v1/staff/bracket/${id}/publish`)).status).toBe(409);
    expect((await call(world, staff, 'DELETE', `/api/v1/staff/bracket/${id}`)).status).toBe(204);
    world.clock.now = morning(8);
    const late = await call(world, staff, 'POST', `/api/v1/staff/bracket/${second.body.id}/publish`);
    expect(late.status).toBe(409);
    world.clock.now = Date.parse(SUNDAY);
    const { id: again } = await putOn();
    world.clock.now = morning(0);
    expect((await call(world, staff, 'DELETE', `/api/v1/staff/bracket/${again}`)).status).toBe(409);
    expect((await call(world, staff, 'DELETE', `/api/v1/staff/bracket/${second.body.id}`)).status).toBe(204);
  });
});

describe('a week of voting', () => {
  it('opens a round a day, takes one vote a matchup, shows a split only after voting, and closes each night', async () => {
    const { id, seeds } = await putOn(4); // round 1: seed 1 v 4 (slot 0), seed 2 v 3 (slot 1)
    const [s1, s2, s3, s4] = seeds as [string, string, string, string];
    const [ana, ben, cal] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cal')];

    // Sunday: published, not started. Nothing takes a vote.
    const soon = await get(ana);
    expect(soon).toMatchObject({ state: 'soon', title: 'Best of campus', rounds: 2, at: '2027-02-01T05:00:00.000Z' });
    expect((await cast(ana, id, 1, 0, s1)).status).toBe(409);

    world.clock.now = morning(0);
    const open = await get(ana);
    expect(open).toMatchObject({ state: 'voting', round: 1, at: '2027-02-02T05:00:00.000Z' });
    expect(open.matchups?.filter((m) => m.round === 1).map((m) => [m.a, m.b])).toEqual([[s1, s4], [s2, s3]]);
    expect(open.matchups?.every((m) => m.votesA === undefined && m.pick === undefined)).toBe(true);

    // Bad votes: nobody signed in, an entry not in the matchup, a round that is not today's, junk.
    expect((await cast(null, id, 1, 0, s1)).status).toBe(401);
    expect((await cast(ana, id, 1, 0, s2)).status).toBe(409);
    expect((await cast(ana, id, 2, 0, s1)).status).toBe(409);
    expect((await cast(ana, 'nope', 1, 0, s1)).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/bracket/vote', { id, round: '1', slot: 0, entry: s1 })).status).toBe(422);

    // Slot 0: the lower seed wins on votes. Slot 1: nobody votes but ana, for seed 3.
    const first = await cast(ana, id, 1, 0, s4);
    expect(first.status, first.raw).toBe(200);
    expect(first.body).toEqual({ matchup: { round: 1, slot: 0, a: s1, b: s4, winner: null, votesA: 0, votesB: 1, pick: s4 }, left: 1 });
    const again = await cast(ana, id, 1, 0, s1);
    expect(again.status).toBe(409);
    expect((again.body as unknown as { error: { details: { reason: string } } }).error.details.reason).toBe('voted');
    expect((await cast(ben, id, 1, 0, s4)).status).toBe(200);
    expect((await cast(cal, id, 1, 0, s1)).status).toBe(200);
    expect((await cast(ana, id, 1, 1, s3)).body.left).toBe(0);

    // ana has voted on both and sees both splits; ben sees only the one he voted on; a visitor sees none.
    const mine = await get(ana);
    expect(mine.matchups?.filter((m) => m.round === 1).map((m) => [m.votesA, m.votesB, m.pick])).toEqual([[1, 2, s4], [0, 1, s3]]);
    expect((await get(ben)).matchups?.filter((m) => m.round === 1).map((m) => [m.votesA, m.pick])).toEqual([[1, s4], [undefined, undefined]]);
    const visitor = await get(null, '?campus=rutgers');
    expect(visitor.state).toBe('voting');
    expect(visitor.called).toBeUndefined();
    expect(visitor.matchups?.every((m) => m.votesA === undefined)).toBe(true);

    // The pass does nothing while the day is still on.
    await sweep();
    expect((await get(ana)).round).toBe(1);

    // Tuesday: round 1 is closed by its votes, the final is open.
    world.clock.now = morning(1);
    await sweep();
    const final = await get(ana);
    expect(final).toMatchObject({ state: 'voting', round: 2, called: { right: 2, of: 2 } });
    expect(final.matchups?.filter((m) => m.round === 1).map((m) => [m.winner, m.votesA, m.votesB])).toEqual([[s4, 1, 2], [s3, 0, 1]]);
    expect(final.matchups?.find((m) => m.round === 2)).toMatchObject({ a: s4, b: s3, winner: null });
    expect((await get(cal)).called).toEqual({ right: 0, of: 1 });
    // Yesterday's matchups are shut.
    expect((await cast(ben, id, 1, 1, s2)).status).toBe(409);

    // The final ties 1 to 1: the better seed (3, over 4) takes it.
    expect((await cast(ana, id, 2, 0, s4)).status).toBe(200);
    expect((await cast(ben, id, 2, 0, s3)).status).toBe(200);
    world.clock.now = morning(2);
    await sweep();
    const done = await get(ana);
    expect(done).toMatchObject({ state: 'done', winner: s3, votes: 6, voters: 3, called: { right: 2, of: 3 } });
    expect(await platformRepo.bracket.result(TENANT_ID)).toMatchObject({ id, title: 'Best of campus', winner: 'Thing 3', votes: 6, voters: 3 });
    expect((await platformRepo.bracket.result(TENANT_ID))?.settledAt.toISOString()).toBe(new Date(morning(2)).toISOString());
    expect((await cast(ana, id, 2, 0, s3)).status).toBe(409);
    // A second pass changes nothing.
    await sweep();
    expect((await get(ana)).votes).toBe(6);
  });

  it('closes every round that is due in one pass when the pass was late, the better seed taking the ones nobody voted in', async () => {
    const { id, seeds } = await putOn(8);
    world.clock.now = morning(5);
    await sweep();
    expect(await platformRepo.bracket.result(TENANT_ID)).toMatchObject({ id, winner: 'Thing 1', votes: 0, voters: 0 });
    expect((await platformRepo.bracket.byId(id))?.winnerEntryId).toBe(seeds[0]);
  });

  it('pays nothing for a vote, counts the first vote of a day as one play, and keeps a load-test vote out of the count', async () => {
    const { id, seeds } = await putOn(4);
    const ana = await signIn(world, 'ana');
    const bot = await signIn(world, 'bot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    world.clock.now = morning(0);
    expect((await cast(ana, id, 1, 0, seeds[0]!)).status).toBe(200);
    expect((await cast(ana, id, 1, 1, seeds[1]!)).status).toBe(200);
    expect((await cast(bot, id, 1, 0, seeds[3]!)).body.matchup).toMatchObject({ votesA: 1, votesB: 0 });
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: { contains: 'bracket' } } })).toBe(0);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, refId: 'bracket' } })).toBe(0);
    expect(await prisma.gameDay.count({ where: { userId: ana.userId, gameId: 'bracket' } })).toBe(1);
    expect((await prisma.gameDay.findFirst({ where: { userId: ana.userId, gameId: 'bracket' } }))?.score).toBe(1);
    world.clock.now = morning(2);
    await sweep();
    expect(await platformRepo.bracket.result(TENANT_ID)).toMatchObject({ votes: 2, voters: 1 });
  });

  it('keeps one campus out of another’s bracket', async () => {
    const { id, seeds } = await putOn(4);
    await outsider('faraway');
    world.clock.now = morning(0);
    expect((await platformRepo.bracket.current('ten_other'))).toBeNull();
    expect(await platformRepo.bracket.result('ten_other')).toBeNull();
    const made = await platformRepo.bracket.create({ tenantId: 'ten_other', title: 'Theirs', startDay: MONDAY, entries: field(4).map((e) => ({ ...e, color: '#ffd635' })), by: staff.userId, now: new Date(morning(0)) });
    const ana = await signIn(world, 'ana');
    expect((await cast(ana, made.id, 1, 0, made.entries[0]!.id)).status).toBe(404);
    expect((await call(world, staff, 'POST', `/api/v1/staff/bracket/${made.id}/publish`)).status).toBe(404);
    expect((await call(world, staff, 'DELETE', `/api/v1/staff/bracket/${made.id}`)).status).toBe(404);
    expect((await get(ana)).id).toBe(id);
    expect((await cast(ana, id, 1, 0, seeds[0]!)).status).toBe(200);
  });
});
