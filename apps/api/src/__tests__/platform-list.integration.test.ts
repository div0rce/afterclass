// Not on the List through the real app and database (docs/HOUSE.md): off by default, what each side is
// sent, who may have a door, the clock, the score, tries on a card, the weekly tally and the sweep.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { house as rules, type feed, type moments } from '@quad/core';
import { TENANT_ID, call, give, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'list-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ list: { enabled: true }, clubs: { enabled: true } }));
const turnOn = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};

const MADE_UP = 'kappa-lambda-something';
type DoorRun = rules.HouseView & { readonly id: string };
let world: World;
const list = async (p: Player) => (await call<rules.ListResponse>(world, p, 'GET', '/api/v1/list')).body;
const begin = (p: Player, house: string) => call<rules.ListRun>(world, p, 'POST', '/api/v1/list/runs', { house });
const look = (p: Player, id: string) => call<rules.ListRun>(world, p, 'GET', `/api/v1/list/runs/${id}`);
const pick = (p: Player, id: string, spot: unknown, choice: unknown) => call<rules.ListRun>(world, p, 'POST', `/api/v1/list/runs/${id}/pick`, { spot, choice });
const door = (p: Player) => call<rules.DoorResponse>(world, p, 'GET', '/api/v1/list/door');
const at = (p: Player, id: string, what: string, payload: unknown = {}) => call<DoorRun>(world, p, 'POST', `/api/v1/list/door/${id}/${what}`, payload);
const later = (ms: number): void => void (world.clock.now += ms);

/** A real house with its door on, and the id it has in the game. */
async function house(owner: Player, name = 'Porch Light Society', tag = 'pls'): Promise<string> {
  await give(owner, 100);
  const { slug } = (await call<{ slug: string }>(world, owner, 'POST', '/api/v1/guilds', { name, tag })).body;
  const row = await prisma.guild.update({ where: { tenantId_slug: { tenantId: TENANT_ID, slug } }, data: { kind: 'house', doorOpen: true } });
  return `crew:${row.id}`;
}

/** The way to take so a spot goes the way the test wants, or null when its dice allow none. */
const wayTo = (run: rules.Run, win: boolean, now: number): number | null => rules.openChoices(run).find((c) => (rules.pick(run, c, now)!.result === 'caught') !== win) ?? null;
/** A run that can end that way. Not every throw of the dice can be won, and a try at a card is decided by the first run. */
function dice(run: rules.Run, win: boolean, now: number): rules.Run {
  for (let seed = 1; ; seed++) {
    const fresh = rules.start({ seed, nerve: run.nerve, member: false, now });
    let at = fresh;
    for (let way = wayTo(at, win, now); at.result === null && way !== null; way = at.result === null ? wayTo(at, win, now) : null) at = rules.pick(at, way, now)!;
    if (at.result === (win ? 'in' : 'caught')) return fresh;
  }
}

/** Play a made-up house to the end in one run, won or lost on purpose. */
async function play(p: Player, win: boolean, where = MADE_UP): Promise<rules.ListRun> {
  let run = (await begin(p, where)).body;
  const stored = async () => (await prisma.houseRun.findUniqueOrThrow({ where: { id: run.id } })).run as unknown as rules.Run;
  const run0 = dice(await stored(), win, world.clock.now);
  await prisma.houseRun.update({ where: { id: run.id }, data: { run: run0 as object } });
  while (run.result === null) {
    run = (await pick(p, run.id, run.spot, wayTo(await stored(), win, world.clock.now))).body;
    later(1000);
  }
  return run;
}

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  turnOn(true);
  world = await makeWorld({ at: '2027-02-10T23:00:00.000Z', sessionTtlSeconds: 90 * 24 * 60 * 60 });
});
afterEach(() => turnOn(false));
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the switch', () => {
  it('answers 404 on every route while the game is off, and 401 signed out', async () => {
    const ana = await signIn(world, 'ana');
    const run = (await begin(ana, MADE_UP)).body;
    for (const [method, url, payload] of [
      ['GET', '/api/v1/list'], ['POST', '/api/v1/list/runs', { house: MADE_UP }], ['GET', `/api/v1/list/runs/${run.id}`], ['POST', `/api/v1/list/runs/${run.id}/pick`, { spot: 0, choice: 0 }],
      ['GET', '/api/v1/list/door'], ['POST', `/api/v1/list/door/${run.id}/take`, {}],
    ] as const) {
      turnOn(true);
      expect((await call(world, null, method, url, payload)).status, url).toBe(401);
      turnOn(false);
      expect((await call(world, ana, method, url, payload)).status, url).toBe(404);
    }
  });
});

describe('a visitor at a made-up house', () => {
  it('starts at once against the Computer, and is sent neither the seed nor where it watches', async () => {
    const ana = await signIn(world, 'ana');
    const res = await begin(ana, MADE_UP);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ phase: 'pick', guard: 'computer', spot: 0, tries: 1, result: null, house: { id: MADE_UP, name: 'Kappa Lambda Something' } });
    for (const raw of [res.raw, (await look(ana, res.body.id)).raw, (await call(world, ana, 'GET', '/api/v1/list')).raw]) expect(raw).not.toMatch(/"(seed|post|pick|nerve|spent|guardUserId|guard_user_id)":/);
  });

  it('gets the same run back instead of a second one, and nobody else can see or play it', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const [one, two] = await Promise.all([begin(ana, MADE_UP), begin(ana, 'theta-nu-couch')]);
    expect(one.body.id).toBe(two.body.id);
    expect((await look(ben, one.body.id)).status).toBe(404);
    expect((await pick(ben, one.body.id, 0, 0)).status).toBe(404);
    expect((await begin(ben, 'no-such-house')).status).toBe(404);
    expect((await begin(ben, 'crew:nope')).status).toBe(404);
  });

  it('cannot send a score, a spot twice, a spot ahead or a way that is not there', async () => {
    const ana = await signIn(world, 'ana');
    const { id } = (await begin(ana, MADE_UP)).body;
    for (const [spot, choice] of [[0, 3], [0, -1], [0, '1'], [0, null], [1, 0], [4, 0], [undefined, 0]]) expect((await pick(ana, id, spot, choice)).status, `${spot} ${choice}`).toBe(409);
    const res = await call<rules.ListRun>(world, ana, 'POST', `/api/v1/list/runs/${id}/pick`, { spot: 0, choice: 0, score: 1000, result: 'in' });
    expect(res.body.score).toBeLessThanOrEqual(100);
    // The second tap of a double tap is for a spot already settled: refused, or, when that spot ended the
    // run, answered with the same finished run. Either way nothing is played or scored again.
    const twice = await pick(ana, id, 0, 0);
    expect(twice.status).toBe(res.body.result === null ? 409 : 200);
    expect((await look(ana, id)).body).toMatchObject({ score: res.body.score, trail: res.body.trail, result: res.body.result });
  });

  it('is sent home after ten seconds at one spot, and the late tap does nothing', async () => {
    const ana = await signIn(world, 'ana');
    const { id } = (await begin(ana, MADE_UP)).body;
    later(rules.PICK_MS + rules.GRACE_MS + 1);
    expect((await pick(ana, id, 0, 0)).status).toBe(409);
    expect((await look(ana, id)).body).toMatchObject({ result: 'slow', phase: 'over' });
  });

  it('counts tries until the night they get in, keeps the best, and the house its week', async () => {
    const ana = await signIn(world, 'ana');
    expect((await play(ana, false)).result).toBe('caught');
    const out = await prisma.houseRun.count({ where: { userId: ana.userId, NOT: { result: 'in' } } });
    const mine = (await list(ana)).houses.find((h) => h.id === MADE_UP)!;
    expect(mine).toMatchObject({ keptOut: out, tries: out, yours: false, real: false });
    const win = await play(ana, true);
    expect(win).toMatchObject({ result: 'in', score: 1000, best: 1000 });
    expect((await list(ana)).houses.find((h) => h.id === MADE_UP)).toMatchObject({ tries: 0, best: 1000 });
    later(8 * 86_400_000);
    expect((await list(ana)).houses.find((h) => h.id === MADE_UP)!.keptOut).toBe(0);
    expect(await prisma.campusDay.count({ where: { userId: ana.userId, gameId: 'list' } })).toBeGreaterThan(0);
  });

  it('ends runs nobody came back to, and deletes runs 30 days after they end but not the standing', async () => {
    const ana = await signIn(world, 'ana');
    await begin(ana, MADE_UP);
    later(60_000);
    await world.app.runEvents!();
    expect(await prisma.houseRun.findFirstOrThrow({ where: { userId: ana.userId } })).toMatchObject({ result: 'slow', score: 0 });
    later(31 * 86_400_000);
    await world.app.runEvents!();
    expect(await prisma.houseRun.count()).toBe(0);
    expect(await prisma.houseMark.count()).toBe(1);
  });
});

describe('a member at their own door', () => {
  it("A house can't see your pick before it has chosen.", async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const id = await house(ana);
    let heardWrong = 0;
    // A hint is wrong one time in three and the dice are the server's, so this plays on until one was, up to the 30 runs a
    // minute a player may start: twelve rounds alone all hear the truth about once in 130 runs.
    for (let round = 0; round < 12 || (heardWrong === 0 && round < 30); round++) {
      await door(ana);
      const run = (await begin(ben, id)).body;
      expect(run).toMatchObject({ phase: 'door', guard: null });
      // Two doors open to everyone else: only the visitor's own answers hold what the visitor did.
      expect((await door(ana)).body.waiting).toMatchObject({ id: run.id });
      expect((await at(ana, run.id, 'take')).body).toMatchObject({ phase: 'post', spot: 0 });
      const visitor = await look(ben, run.id);
      expect(visitor.raw).not.toContain('"post":');
      expect((await at(ana, run.id, 'post', { spot: 0, choice: round % 3 })).body).toMatchObject({ phase: 'pick', post: round % 3, hint: null });
      const seen = (await look(ben, run.id)).raw;
      expect(seen).not.toMatch(/"(post|seed|nerve)":/);

      const took = (round + 1) % 3;
      expect((await pick(ben, run.id, 0, took)).body).toMatchObject({ phase: 'move', trail: [] });
      // The house hears one way, true two times of three, and nothing in the whole answer says which.
      const before = await door(ana);
      expect(before.body.run).toMatchObject({ phase: 'move', trail: [], post: round % 3 });
      expect(before.raw).not.toMatch(/"(pick|seed|nerve)":/);
      if (before.body.run!.hint !== took) heardWrong++;
      const after = await at(ana, run.id, 'move', { spot: 0, choice: null });
      expect(after.body.trail[0]).toEqual({ pick: took, guard: round % 3, moved: false });
      later(60_000);
      await world.app.runEvents!();
    }
    expect(heardWrong).toBeGreaterThan(0);
  });

  it('is never told who the visitor is, nor the visitor who has the door', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const id = await house(ana);
    await door(ana);
    const run = (await begin(ben, id)).body;
    const raws = [(await door(ana)).raw, (await at(ana, run.id, 'take')).raw, (await door(ana)).raw];
    for (const raw of raws) for (const secret of ['ben', ben.userId]) expect(raw).not.toContain(secret);
    const theirs = (await look(ben, run.id)).raw;
    for (const secret of ['"ana"', ana.userId]) expect(theirs).not.toContain(secret);
    expect(JSON.parse(theirs)).toMatchObject({ guard: 'member' });
  });

  it('has six seconds, then the Computer has the door and says so', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const id = await house(ana);
    await door(ana);
    const run = (await begin(ben, id)).body;
    later(rules.DOOR_MS + 1);
    expect((await at(ana, run.id, 'take')).status).toBe(409);
    expect((await look(ben, run.id)).body).toMatchObject({ phase: 'pick', guard: 'computer' });
    expect((await door(ana)).body.waiting).toBeNull();
  });

  it('is not waited for when nobody has the page open, or only someone who blocked the visitor', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const id = await house(ana);
    expect((await begin(ben, id)).body).toMatchObject({ phase: 'pick', guard: 'computer' });
    later(60_000);
    await call(world, ana, 'PUT', '/api/v1/blocks/ben');
    await door(ana);
    const run = (await begin(ben, id)).body;
    expect(run).toMatchObject({ guard: 'computer' });
    expect((await door(ana)).body.waiting).toBeNull();
    expect((await at(ana, run.id, 'take')).status).toBe(404);
  });

  it('can have only their own door, one visitor at a time, and never walks their own house', async () => {
    const [ana, ben, cat, dan] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat'), await signIn(world, 'dan')];
    const [id, other] = [await house(ana), await house(dan, 'Side Door Club', 'sdc')];
    expect((await begin(ana, id)).status).toBe(409);
    expect((await list(ana)).houses.find((h) => h.id === id)).toMatchObject({ yours: true, real: true, name: 'Porch Light Society' });
    await door(ana);
    await door(dan);
    const [one, two] = [(await begin(ben, id)).body, (await begin(cat, id)).body];
    expect((await at(dan, one.id, 'take')).status).toBe(404);
    expect((await at(ben, one.id, 'take')).status).toBe(404);
    expect((await at(ana, one.id, 'take')).status).toBe(200);
    expect((await at(ana, two.id, 'take')).status).toBe(409);
    expect((await at(dan, one.id, 'post', { spot: 0, choice: 1 })).status).toBe(404);
    expect((await door(ben)).status).toBe(404);
    expect((await begin(dan, other)).status).toBe(409);
  });

  it('is gone from the list the moment its officers shut the door', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const id = await house(ana);
    expect((await list(ben)).houses[0]!.id).toBe(id);
    expect((await call(world, ana, 'PUT', '/api/v1/clubs/porch-light-society/door', { on: false })).status).toBe(200);
    expect((await list(ben)).houses.some((h) => h.id === id)).toBe(false);
    expect((await begin(ben, id)).status).toBe(404);
  });
});

describe('the card', () => {
  const cards = async (p: Player) => (await call<feed.MixResponse>(world, p, 'GET', '/api/v1/feed/mix?from=0')).raw;

  it('says how it went, can be tried once by going to the same house, and is beaten by getting in', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    await play(ana, true);
    const made = await prisma.moment.findFirstOrThrow({ where: { ownerUserId: ana.userId, game: 'list', endedAt: null } });
    expect(made.facts).toMatchObject({ score: 1000 });
    expect(made.play).toMatchObject({ house: MADE_UP, in: true, name: 'Kappa Lambda Something' });
    expect(await cards(ben)).toContain(made.id);
    expect((await call<moments.TryResponse>(world, ben, 'POST', `/api/v1/moments/${made.id}/try`, {})).status).toBe(200);
    later(1000);
    await play(ben, true);
    expect(await prisma.momentTry.findFirstOrThrow({ where: { momentId: made.id, userId: ben.userId } })).toMatchObject({ outcome: 'beat' });
  });

  it('is not made for a run that ended in the street', async () => {
    const ana = await signIn(world, 'ana');
    await begin(ana, MADE_UP);
    later(60_000);
    await world.app.runEvents!();
    expect(await prisma.moment.count({ where: { game: 'list' } })).toBe(0);
  });
});

describe('deleting an account', () => {
  it('takes the runs and standings with it, and leaves no trace on a door they had', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    const id = await house(ana);
    await door(ana);
    const run = (await begin(ben, id)).body;
    await at(ana, run.id, 'take');
    await prisma.guildMember.deleteMany({});
    expect(await platformRepo.erasure.erase(ana.userId, new Date(world.clock.now), [])).toBe('ok');
    expect(await prisma.houseRun.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ guardUserId: null, userId: ben.userId });
    expect(await platformRepo.erasure.erase(ben.userId, new Date(world.clock.now), [])).toBe('ok');
    expect(await prisma.houseRun.count()).toBe(0);
    expect(await prisma.houseMark.count()).toBe(0);
  });
});
