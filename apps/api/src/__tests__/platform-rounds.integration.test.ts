// A game played in the feed's card, over the real routes and tables (docs/FEED.md §7.17, ADR-0067): who is
// offered which rounds, that the server works each one out itself, that it counts for a day played and for
// nothing else, and that a good one is left for the next player, who gets the same go once.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus, rounds, runs, type feed, type platform } from '@quad/core';
import { call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2026-11-04T17:00:00Z'; // a Wednesday noon in New Jersey
const dir = mkdtempSync(join(tmpdir(), 'rounds-'));
const file = (name: string, games: object): string => {
  const path = join(dir, `${name}.json`);
  writeFileSync(path, JSON.stringify(games));
  return path;
};
const on = { enabled: true };
const ALL = file('all', { bus: on, squirrels: on, sandwich: on, exam: on, deadline: on });
const TWO = file('two', { bus: on, exam: on });
const APP_TOO = file('app', { bus: on, deadline: { enabled: true, app: true } });
const NONE = file('none', {});
const APP = { 'user-agent': 'Mozilla/5.0 (iPhone) AfterclassApp/1.0' };

let world: World;
let ana: Player;
let ben: Player;
type Refused = { error: { details?: { reason?: string } } };
const games = (path: string): void => void (process.env['AFTERCLASS_GAMES_FILE'] = path);
const deal = (p: Player | null, game = 'bus', body: object = {}, headers = {}) => call<runs.RunDeal & Refused>(world, p, 'POST', `/api/v1/runs/${game}`, { kind: 'round', ...body }, headers);
const send = (p: Player | null, id: string, log: unknown, game = 'bus') => call<runs.RunDone & Refused>(world, p, 'POST', `/api/v1/runs/${game}/${id}`, { log });
const reel = async (p: Player | null, headers = {}) => (await call<feed.FeedResponse>(world, p, 'GET', `/api/v1/feed${p ? '' : '?campus=rutgers'}`, undefined, headers)).body;
const offered = async (p: Player | null, headers = {}) => (await reel(p, headers)).rounds.map((r) => r.game).sort();
const mix = async (p: Player, from = 0, headers = {}) => (await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`, undefined, headers)).body;
async function mixed(p: Player, pages = 4): Promise<feed.MixCard[]> {
  const out: feed.MixCard[] = [];
  for (let from: number | null = 0, page = 0; from !== null && page < pages; page += 1) {
    const body: feed.MixResponse = await mix(p, from);
    out.push(...body.cards);
    from = body.next;
  }
  return out;
}
const left = async (p: Player): Promise<feed.MomentMixCard | undefined> => (await mixed(p)).find((c): c is feed.MomentMixCard => c.kind === 'moment' && c.type === 'ghost' && c.game === 'bus');

/** What a player who thinks every `every` ticks does on one bus, and what it comes to. */
function played(seed: number, every: number): { log: runs.Log; score: number; ticks: number } {
  const s = rounds.BUS.start(seed, {});
  const log: number[][] = [];
  let ticks = 0;
  for (; !rounds.BUS.over(s) && ticks < rounds.BUS.maxTicks; ticks += 1) {
    const did = every ? bus.bot(s, every) : null;
    if (did && rounds.BUS.touch(s, did)) log.push([ticks, ...did]);
    rounds.BUS.step(s);
  }
  return { log: log as unknown as runs.Log, score: rounds.BUS.score(s), ticks };
}
/** A bus on which a quick player does well, a slow one worse, and nobody at all gets nothing. */
const SEED = Array.from({ length: 200 }, (_, i) => i + 1).find((seed) => {
  const [quick, slow] = [played(seed, 14), played(seed, 40)];
  return quick.score > slow.score && slow.score > 0 && quick.score >= rounds.ROUND_WORDS.bus.good;
}) as number;
async function round(p: Player, every = 14, body: object = {}): Promise<{ id: string; seed: number; done: runs.RunDone; score: number }> {
  const out = await deal(p, 'bus', body);
  expect(out.status).toBe(201);
  let { seed } = out.body;
  if (!('moment' in body)) {
    seed = SEED;
    await prisma.soloRun.update({ where: { id: out.body.id }, data: { seed } });
  }
  const { log, score, ticks } = played(seed, every);
  world.clock.now += Math.ceil((ticks * 1000) / runs.TPS);
  const done = await send(p, out.body.id, log);
  expect(done.status).toBe(200);
  expect(done.body.score).toBe(score);
  return { id: out.body.id, seed, done: done.body, score };
}

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 86_400 });
  [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
  games(ALL);
});
afterEach(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  await world.app.close();
});
afterAll(() => prisma.$disconnect());

describe('the rounds in the feed', () => {
  it('are the games that are on here, and none that is for adults unless the reader said they are one', async () => {
    const four = ['bus', 'exam', 'sandwich', 'squirrels'];
    expect(await offered(ana)).toEqual(four);
    expect(await offered(null)).toEqual(four);
    await call(world, ana, 'PATCH', '/api/v1/account', { adult: true });
    expect(await offered(ana)).toEqual(['bus', 'deadline', 'exam', 'sandwich', 'squirrels']);
    games(TWO);
    expect(await offered(ana)).toEqual(['bus', 'exam']);
    games(NONE);
    expect(await offered(ana)).toEqual([]);
    expect((await mixed(ana)).some((c) => c.kind === 'round')).toBe(false);
  });

  it('in the iPhone app are the ones switched on for it, under the name they have there', async () => {
    games(APP_TOO);
    await call(world, ana, 'PATCH', '/api/v1/account', { adult: true });
    const names = Object.fromEntries((await reel(ana, APP)).rounds.map((r) => [r.game, r.name]));
    expect(names['deadline']).toBe('Deadline');
    expect(Object.fromEntries((await reel(ana)).rounds.map((r) => [r.game, r.name]))['deadline']).toBe('Drunk Deadline');
    games(ALL);
    expect(await offered(ana, APP)).not.toContain('deadline');
    expect((await deal(ana, 'deadline', {}, APP)).status).toBe(404);
  });

  it('take every other card of the mix, never the same game twice running, and do not run out', async () => {
    const cards = await mixed(ana, 8);
    expect(cards.length).toBeGreaterThan(20);
    expect(cards[0]?.kind).toBe('round');
    const got = cards.flatMap((c) => (c.kind === 'round' ? [c.game] : []));
    expect(got.length).toBeGreaterThanOrEqual(Math.floor(cards.length / 2));
    expect(new Set(got).size).toBe(4);
    cards.forEach((c, i) => {
      const before = cards[i - 1];
      if (c.kind === 'round' && before?.kind === 'round') expect(c.game).not.toBe(before.game);
    });
  });

  it('come less often once the reader asks to see less of that game', async () => {
    const first = (await mix(ana)).cards.find((c) => c.kind === 'round');
    if (first?.kind !== 'round') throw new Error('no round');
    expect((await call(world, ana, 'POST', `/api/v1/feed/mix/${first.id}`, { less: true })).status).toBe(204);
    expect(await prisma.feedMute.findMany({ where: { userId: ana.userId }, select: { kind: true } })).toEqual([{ kind: `game:${first.game}` }]);
    world.clock.now += 24 * 3_600_000;
    expect((await mixed(ana, 6)).filter((c) => c.kind === 'round' && c.game === first.game)).toEqual([]);
  });
});

describe('a round', () => {
  it('needs an account, a game that is on, and an age for the one for adults', async () => {
    expect((await deal(null)).status).toBe(401);
    expect((await deal(ana, 'daily')).status).toBe(404);
    expect((await deal(ana, 'constructor')).status).toBe(404);
    expect((await deal(ana, 'deadline')).body.error.details).toEqual({ reason: 'age' });
    games(TWO);
    expect((await deal(ana, 'squirrels')).status).toBe(404);
    expect((await deal(ana, 'bus', { moment: 7 })).status).toBe(400);
    expect(await prisma.soloRun.count()).toBe(0);
  });

  it('can be dealt in every game that has one, and is over when nobody touches it', async () => {
    await call(world, ana, 'PATCH', '/api/v1/account', { adult: true });
    for (const game of rounds.ROUND_GAMES) {
      const { status, body } = await deal(ana, game);
      expect([game, status, body.kind]).toEqual([game, 201, 'round']);
      world.clock.now += 60_000;
      const done = await send(ana, body.id, [], game);
      expect([game, done.status]).toEqual([game, 200]);
      expect(done.body.round).toEqual({ left: false });
    }
    expect(await prisma.moment.count()).toBe(0);
  });

  it('is scored by the server, once, and never sooner than it takes', async () => {
    const { body } = await deal(ana);
    await prisma.soloRun.update({ where: { id: body.id }, data: { seed: SEED } });
    const { log, score, ticks } = played(SEED, 14);
    expect((await send(ana, body.id, log)).body.error.details).toEqual({ reason: 'early' });
    world.clock.now += Math.ceil((ticks * 1000) / runs.TPS);
    expect((await send(ben, body.id, log)).status).toBe(404);
    expect((await send(ana, body.id, [[0, 'x']])).status).toBe(422);
    const both = await Promise.all([send(ana, body.id, log), send(ana, body.id, log)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 200)?.body).toEqual({ score, before: null, place: null, of: 0, round: { left: true } });
    expect(await prisma.moment.count()).toBe(1);
  });

  it('counts as a game played that day, and is on no board and pays nothing', async () => {
    await round(ana);
    expect((await platformRepo.progress.gamesPlayed(ana.userId)).map((g) => g.gameId)).toEqual(['bus']);
    expect((await call<runs.RunHome>(world, ana, 'GET', '/api/v1/runs/bus')).body).toMatchObject({ best: null, today: null, top: [] });
    expect((await call<platform.ScoresResponse>(world, ana, 'GET', '/api/v1/scores?board=bus.best')).body).toMatchObject({ rows: [] });
    expect(await platformRepo.runs.gear(ana.userId, 'bus')).toMatchObject({ earned: 0 });
  });

  it('leaves the run that is open on the game’s own page alone', async () => {
    const whole = (await call<runs.RunDeal>(world, ana, 'POST', '/api/v1/runs/bus', {})).body;
    await round(ana);
    expect(await platformRepo.runs.get(whole.id, ana.userId)).toMatchObject({ finished: false, kind: 'plain' });
    const { body } = await deal(ana);
    await call(world, ana, 'POST', '/api/v1/runs/bus', {});
    expect(await platformRepo.runs.get(body.id, ana.userId)).toMatchObject({ finished: false, kind: 'round' });
  });

  it('remembers the best one before it', async () => {
    const first = await round(ana, 14);
    expect((await round(ana, 40)).done.before).toBe(first.score);
  });
});

describe('a good round is left in the feed', () => {
  it('for somebody else, who gets the same bus, once, and both sides hear how it went', async () => {
    const hers = await round(ana, 40).then(async (slow) => (slow.done.round?.left ? slow : round(ana, 14)));
    const card = await left(ben);
    expect(card).toMatchObject({ owner: { handle: 'ana' }, facts: { score: hers.score }, tally: { tried: 0, beat: 0 } });
    expect(await left(ana), 'not her own').toBeUndefined();
    const moment = card?.moment ?? '';
    const dealt = await deal(ben, 'bus', { moment });
    expect(dealt.body.seed).toBe(hers.seed);
    // Swiped away: nothing was had, and it can be tried again.
    const his = await round(ben, 14, { moment });
    const outcome = his.score > hers.score ? 'beat' : his.score === hers.score ? 'level' : 'missed';
    expect(his.done.round?.against).toEqual({ handle: 'ana', outcome, score: hers.score, tried: 1, beat: outcome === 'beat' ? 1 : 0 });
    expect(await prisma.momentTry.findFirst({ where: { userId: ben.userId } })).toMatchObject({ outcome });
    const again = await deal(ben, 'bus', { moment });
    expect([again.status, again.body.error.details]).toEqual([409, { reason: 'gone' }]);
    expect((await left(ben))?.moment).not.toBe(moment);
    world.clock.now += 60_000;
    expect((await reel(ana)).cards.find((c) => c.kind === 'held')).toMatchObject({ game: 'bus', type: 'ghost', tried: 1 });
  });

  it('only when it is good, and one a player', async () => {
    const { id } = (await deal(ana)).body;
    await prisma.soloRun.update({ where: { id }, data: { seed: SEED } });
    world.clock.now += 60_000;
    expect((await send(ana, id, [])).body).toMatchObject({ score: 0, round: { left: false } });
    await round(ana);
    await round(ana);
    expect(await prisma.moment.count({ where: { ownerUserId: ana.userId, endedAt: null } })).toBe(1);
  });

  it('and cannot be claimed through the route for tries, or for another game, or by who left it', async () => {
    await round(ana);
    const moment = (await left(ben))?.moment ?? '';
    expect(moment).not.toBe('');
    const tried = await call(world, ben, 'POST', `/api/v1/moments/${moment}/try`, {});
    expect(tried.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.momentTry.count()).toBe(0);
    expect((await deal(ben, 'exam', { moment })).body.error.details).toEqual({ reason: 'gone' });
    expect((await deal(ana, 'bus', { moment })).body.error.details).toEqual({ reason: 'gone' });
  });

  it('and is taken back when the rules of its game change', async () => {
    await round(ana);
    const moment = (await left(ben))?.moment ?? '';
    await prisma.moment.update({ where: { id: moment }, data: { about: `round:${SEED}:${rounds.BUS.version + 1}` } });
    expect((await deal(ben, 'bus', { moment })).body.error.details).toEqual({ reason: 'gone' });
  });
});
