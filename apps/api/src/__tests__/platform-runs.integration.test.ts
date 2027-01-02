// Solo runs over the real routes and tables (docs/RUNS.md), with Last Bus as the game, and Eyes Down and Fat Sandwich beside it: who may play,
// that the server works the score out itself, that a run counts once and only for its player, today's
// board, and the card a score leaves in the feed.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus, exam, runs, type feed, type moments, type platform } from '@quad/core';
import * as sandwich from '@quad/sandwich';
import { LOG_DAYS, sweepRuns } from '../platform/runs.js';
import { call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, TENANT_ID, type Player, type World } from './harness.js';

const NOW = '2026-11-04T17:00:00Z'; // a Wednesday noon in New Jersey
const gamesFile = join(mkdtempSync(join(tmpdir(), 'runs-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ bus: { enabled: true }, exam: { enabled: true }, sandwich: { enabled: true } }));

let world: World;
let ana: Player;
const home = (p: Player | null, game = 'bus') => call<runs.RunHome>(world, p, 'GET', `/api/v1/runs/${game}`);
/** The seed every run here is played from, so the players always do equally well: 14 beats 24, which beats 40, and doing nothing scores nothing. */
const SEED = 3;
const deal = (p: Player | null, game = 'bus') => call<runs.RunDeal>(world, p, 'POST', `/api/v1/runs/${game}`, {});
const send = (p: Player | null, id: string, log: unknown, game = 'bus') => call<runs.RunDone>(world, p, 'POST', `/api/v1/runs/${game}/${id}`, { log });
const dealt = async (p: Player, game = 'bus'): Promise<runs.RunDeal> => {
  const { body } = await deal(p, game);
  await prisma.soloRun.update({ where: { id: body.id }, data: { seed: SEED } });
  return { ...body, seed: SEED };
};
/** Deal and play a whole run, as well as somebody who thinks every `every` ticks. */
async function play(p: Player, every = 14): Promise<{ id: string; score: number; done: runs.RunDone }> {
  const body = await dealt(p);
  const { log, state } = bus.botRun(body.seed, every);
  world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
  const out = await send(p, body.id, log);
  expect(out.status).toBe(200);
  expect(out.body.score).toBe(state.banked);
  return { id: body.id, score: state.banked, done: out.body };
}

/** How long a run lasts when the player never touches the phone. */
function idle(seed: number): number {
  const s = bus.start(seed);
  while (s.phase !== 'over') bus.step(s);
  return s.at;
}

beforeEach(async () => {
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 86_400 });
  ana = await signIn(world, 'ana');
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
});
afterEach(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  await world.app.close();
});
afterAll(() => prisma.$disconnect());

describe('solo runs', () => {
  it('are closed until an operator turns the game on, and need an account', async () => {
    // Off, its board is not on the scores page either: an empty board would announce a game nobody can play.
    const boards = async () => (await call<platform.ScoreBoardsResponse>(world, null, 'GET', '/api/v1/scores/boards')).body.boards.map((b) => b.id);
    const board = () => call(world, ana, 'GET', '/api/v1/scores?board=bus.best');
    delete process.env['AFTERCLASS_GAMES_FILE'];
    expect(await boards()).not.toContain('bus.best');
    expect((await board()).status).toBe(404);
    expect((await home(ana)).body).toMatchObject({ open: false, best: null, today: null, top: [], color: '#CC0033' });
    expect((await deal(ana)).status).toBe(404);
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
    expect(await boards()).toContain('bus.best');
    expect((await board()).status).toBe(200);
    expect((await home(ana)).body).toMatchObject({ open: true, words: { lastBus: expect.any(String) as string } });
    expect((await home(null)).status).toBe(401);
    expect((await deal(null)).status).toBe(401);
    expect((await send(null, 'x', [])).status).toBe(401);
    for (const game of ['chess', 'constructor', 'squirrels']) {
      expect((await home(ana, game)).status).toBe(404);
      expect((await deal(ana, game)).status).toBe(404);
      expect((await send(ana, 'x', [], game)).status).toBe(404);
    }
  });

  it('are scored by the server from what was done, and counted once', async () => {
    const { id, score, done } = await play(ana);
    expect(score).toBeGreaterThan(0);
    expect(done).toEqual({ score, before: null, place: 1, of: 1 });
    const row = await prisma.soloRun.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ tenantId: TENANT_ID, userId: ana.userId, game: 'bus', version: bus.RULES.version, day: '2026-11-04', score });
    expect(runs.replay(bus.RULES, Number(row.seed), row.log as unknown as runs.Log).score).toBe(score);
    expect((await platformRepo.progress.gamesPlayed(ana.userId)).map((g) => g.gameId)).toEqual(['bus']);
    // The same run again is no second score, and no second play.
    expect((await send(ana, id, row.log)).status).toBe(409);
    expect(await prisma.soloRun.count()).toBe(1);
  });

  it('count once when the same run is sent twice at the same moment', async () => {
    const body = await dealt(ana);
    const { log, state } = bus.botRun(body.seed);
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    const both = await Promise.all([send(ana, body.id, log), send(ana, body.id, log)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.moment.count()).toBe(1);
  });

  it('refuse what could not have been played', async () => {
    const ben = await signIn(world, 'ben');
    const body = await dealt(ana);
    const { log, state } = bus.botRun(body.seed);
    const early = await call<{ error: { details: unknown } }>(world, ana, 'POST', `/api/v1/runs/bus/${body.id}`, { log });
    expect([early.status, early.body.error.details]).toEqual([422, { reason: 'early' }]);
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    expect((await send(ben, body.id, log)).status).toBe(404); // hers, not theirs
    expect((await send(ana, body.id, { score: 99_999 })).status).toBe(422);
    expect((await call(world, ana, 'POST', `/api/v1/runs/bus/${body.id}`, { log: 'x', score: 99_999 })).status).toBe(422);
    expect(await prisma.soloRun.count({ where: { score: { not: null } } })).toBe(0);
    // Dealing again ends the run that was out.
    await deal(ana);
    expect((await send(ana, body.id, log)).status).toBe(404);
  });

  it('rank today by each player’s best, and the board too', async () => {
    const [ben, cat] = [await signIn(world, 'ben'), await signIn(world, 'cat')];
    const first = await play(ana, 14);
    const slow = await play(ben, 40);
    const again = await play(ana, 24);
    expect(again.done.before).toBe(first.score);
    const best = Math.max(first.score, again.score);
    expect(best).toBeGreaterThan(slow.score);
    const { body } = await home(ben);
    expect(body).toMatchObject({ best: slow.score, today: slow.score });
    expect(body.top.map((r) => [r.place, r.player.handle, r.score, r.you])).toEqual([[1, 'ana', best, false], [2, 'ben', slow.score, true]]);
    const board = await call<platform.ScoresResponse>(world, cat, 'GET', '/api/v1/scores?board=bus.best&period=week');
    expect(board.body.rows.map((r) => r.score)[0]).toBe(best);

    // Blocked, she is not shown to him; off the board, she has no place.
    await platformRepo.social.block(TENANT_ID, ben.userId, ana.userId, new Date(world.clock.now));
    expect((await home(ben)).body.top.some((r) => r.player.handle === 'ana')).toBe(false);
    expect((await home(cat)).body.top[0]).toMatchObject({ place: 1, player: { handle: 'ana' } });
    await platformRepo.scores.exclude({ tenantId: TENANT_ID, userId: ana.userId, boardId: 'bus.best', reason: 'test', byUserId: cat.userId });
    expect((await home(cat)).body.top.some((r) => r.player.handle === 'ana')).toBe(false);
    expect((await play(ana)).done.place).toBeNull();

    // Tomorrow starts over; the best does not.
    world.clock.now += 86_400_000;
    expect((await home(ana)).body).toMatchObject({ today: null, top: [] });
    expect((await home(ana)).body.best).toBeGreaterThanOrEqual(best);
  });

  it('keep the day’s run on the day it was dealt, though it ends after midnight', async () => {
    world.clock.now = Date.parse('2026-11-05T04:59:00Z'); // a minute before midnight in New Jersey
    const body = await dealt(ana);
    world.clock.now += 120_000;
    const { log } = bus.botRun(body.seed, 14);
    const { body: done } = await send(ana, body.id, log);
    expect(done).toMatchObject({ place: 1, of: 1 });
    expect((await prisma.soloRun.findUniqueOrThrow({ where: { id: body.id } })).day).toBe('2026-11-04');
    expect((await home(ana)).body).toMatchObject({ today: null, top: [], best: done.score });
    // And a run of the new day is not in the old day's places.
    const ben = await signIn(world, 'ben');
    expect((await play(ben, 24)).done).toMatchObject({ place: 1, of: 1 });
  });

  it('leave a score made by older rules on the all-time board alone', async () => {
    const { id, score } = await play(ana);
    await prisma.soloRun.update({ where: { id }, data: { version: bus.RULES.version - 1 } });
    const board = async (period: string) => (await call<platform.ScoresResponse>(world, ana, 'GET', `/api/v1/scores?board=bus.best&period=${period}`)).body.rows.map((r) => r.score);
    expect((await home(ana)).body).toMatchObject({ today: null, top: [] });
    expect(await board('week')).toEqual([]);
    expect(await board('all')).toEqual([score]);
  });

  it('leave a score for the next player to beat, decided by the next run they play', async () => {
    const hers = await play(ana, 40);
    const cat = await signIn(world, 'cat');
    const cards = async (p: Player): Promise<feed.MomentMixCard[]> => {
      const out: feed.MomentMixCard[] = [];
      let from: number | null = 0;
      while (from !== null && from < 200) {
        const { body }: { body: feed.MixResponse } = await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`);
        out.push(...body.cards.filter((c): c is feed.MomentMixCard => c.kind === 'moment' && c.game === 'bus'));
        from = body.next;
      }
      return out;
    };
    const [card] = await cards(cat);
    expect(card).toMatchObject({ type: 'beat', owner: { handle: 'ana' }, facts: { score: hers.score } });
    expect(await cards(ana)).toEqual([]);
    // A worse run the same day is counted and changes nothing for anybody else.
    const poor = await dealt(ana);
    const nothing = idle(poor.seed);
    world.clock.now += Math.ceil((nothing * 1000) / runs.TPS);
    expect((await send(ana, poor.id, [])).body).toMatchObject({ score: 0, before: hers.score });
    expect((await cards(cat))[0]).toMatchObject({ facts: { score: hers.score } });
    expect((await call<moments.TryResponse>(world, cat, 'POST', `/api/v1/moments/${card?.moment}/try`, {})).body).toMatchObject({ outcome: 'open' });
    world.clock.now += 1000;
    const his = await play(cat, 14);
    expect(his.score).toBeGreaterThan(hers.score);
    await expect.poll(async () => (await prisma.momentTry.findFirstOrThrow()).outcome).toBe('beat');
    // Turned off, nobody is sent to a game that is closed.
    delete process.env['AFTERCLASS_GAMES_FILE'];
    expect(await cards(await signIn(world, 'dan'))).toEqual([]);
  });

  it('mark an exam themselves, on a board of its own, in grade points', async () => {
    const body = await dealt(ana, 'exam');
    const { log, state } = exam.botRun(body.seed);
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    // What was done in one game is no run of another.
    expect((await send(ana, body.id, log, 'bus')).status).toBe(404);
    const out = await send(ana, body.id, log, 'exam');
    const gpa = exam.RULES.score(state);
    expect(gpa).toBeGreaterThan(0);
    expect(out.body).toMatchObject({ score: gpa, before: null, place: 1, of: 1 });
    expect((await home(ana, 'exam')).body).toMatchObject({ open: true, best: gpa });
    expect((await home(ana)).body).toMatchObject({ best: null, top: [] });
    const board = await call<platform.ScoresResponse>(world, ana, 'GET', '/api/v1/scores?board=exam.best&period=week');
    expect(board.body).toMatchObject({ rows: [{ score: gpa }] });
    expect(await prisma.moment.findFirst()).toMatchObject({ game: 'exam', type: 'beat', facts: { score: gpa } });
    // A paper nobody wrote on is three Fs, and nothing for anybody to beat.
    const blank = await dealt(ana, 'exam');
    world.clock.now += Math.ceil((exam.RULES.maxTicks * 1000) / runs.TPS);
    expect((await send(ana, blank.id, [], 'exam')).body).toMatchObject({ score: 0, before: gpa });
    expect(await prisma.moment.count()).toBe(1);
  });

  it('pay credits for an exam in the room a player is in, with what they bought, and rank it nowhere', async () => {
    await prisma.$executeRaw`INSERT INTO solo_progress(user_id, game, earned, kit) VALUES (${ana.userId}, 'exam', 200, '{"year":1,"lens":1}')`;
    const { body } = await call<runs.RunDeal>(world, ana, 'POST', '/api/v1/runs/exam', { kind: 'kit' });
    expect(body).toMatchObject({ kind: 'kit', kit: { year: 1, lens: 1 } });
    const { log, state } = exam.botRun(body.seed, body.kit);
    expect(state.bag).toMatchObject({ year: 1, lens: 1 });
    world.clock.now += Math.ceil((state.at * 1000) / runs.TPS);
    const out = await send(ana, body.id, log, 'exam');
    const earned = exam.creditsOf(state);
    expect(out.body).toMatchObject({ score: exam.RULES.score(state), place: null, earned, gear: { coins: 200 - 60 - 30 + earned, kit: { year: 1, lens: 1 } } });
    expect((await home(ana, 'exam')).body).toMatchObject({ today: null, top: [] });
    expect(await prisma.moment.count()).toBe(0);
    const spent = await call<runs.GearResponse>(world, ana, 'POST', '/api/v1/runs/exam/gear', { item: 'cover' });
    expect(spent.body.gear).toMatchObject({ coins: 200 - 60 - 30 - 40 + earned, kit: { year: 1, lens: 1, cover: 1 } });
  });

  it('climb a ladder one cook at a time, decided by the server, and start over each month', async () => {
    /** A seed on which a careful player beats this cook, or on which one who does nothing does not. */
    const special = sandwich.specialOf('2026-11-04');
    const seedFor = (rung: number): number => {
      for (let seed = 1; ; seed += 1) if (sandwich.beaten(sandwich.botRun(seed, rung, 0, special).state)) return seed;
    };
    /** Deal, play it well or not at all, and send it. */
    const stack = async (rung: number, well: boolean): Promise<runs.RunDone> => {
      const { body: run } = await deal(ana, 'sandwich');
      expect(run, 'the cook and the day dealt').toMatchObject({ rung, day: '2026-11-04' });
      const seed = well ? seedFor(rung) : 1;
      await prisma.soloRun.update({ where: { id: run.id }, data: { seed } });
      const log = well ? sandwich.botRun(seed, rung, 0, special).log : [];
      world.clock.now += Math.ceil((sandwich.RULES.maxTicks * 1000) / sandwich.TPS);
      const out = await send(ana, run.id, log, 'sandwich');
      expect(out.status).toBe(200);
      return out.body;
    };
    const at = async (): Promise<number | undefined> => (await home(ana, 'sandwich')).body.rung;

    expect((await home(ana)).body, 'a game without a ladder says nothing of one').not.toHaveProperty('rung');
    expect((await home(ana, 'sandwich')).body.day, 'which names the special').toBe('2026-11-04');
    expect((await home(ana)).body, 'and a game without one names no day').not.toHaveProperty('day');
    expect(await at()).toBe(0);
    // Doing nothing beats nobody, and the same cook is dealt again.
    expect(await stack(0, false)).toMatchObject({ score: 0 });
    expect(await at()).toBe(0);
    const first = await stack(0, true);
    expect(first.score).toBeGreaterThan(0);
    expect(await at()).toBe(1);
    expect(await prisma.moment.findFirst({ where: { game: 'sandwich' } })).toMatchObject({ type: 'beat', facts: { score: first.score }, play: { cook: 0, beaten: true } });
    await stack(1, true);
    expect(await at()).toBe(2);
    // The day of a run decides its month, so the rest of the ladder is stood up here instead of played.
    const last = sandwich.COOKS.length - 1;
    await prisma.soloRun.updateMany({ where: { game: 'sandwich', rung: 1 }, data: { rung: last } });
    expect(await at()).toBe(last + 1);
    // With every cook beaten, the last one wants a rematch, and another.
    expect((await deal(ana, 'sandwich')).body.rung).toBe(last + 1);
    // A run is judged by the special of the day it was dealt on, also when it ends after midnight.
    world.clock.now = Date.parse('2026-11-05T04:59:50Z');
    const late = (await deal(ana, 'sandwich')).body;
    expect(late.day).toBe('2026-11-04');
    const { log, state } = sandwich.botRun(late.seed, late.rung, 2, special);
    world.clock.now += 50_000;
    expect((await send(ana, late.id, log, 'sandwich')).body.score).toBe(sandwich.count(state.sides[0]));
    expect((await prisma.soloRun.findUniqueOrThrow({ where: { id: late.id } })).day, 'and stays on that day').toBe('2026-11-04');
    expect((await home(ana, 'sandwich')).body).toMatchObject({ day: '2026-11-05', today: null, top: [] });
    world.clock.now = Date.parse('2026-12-01T17:00:00Z');
    expect(await at()).toBe(0);
    expect((await home(ana, 'sandwich')).body.best, 'the best stays').toBeGreaterThanOrEqual(first.score);
  });

  it('keep the score and drop the touches after a week, and sweep runs nobody finished', async () => {
    const { id, score } = await play(ana);
    await deal(ana);
    const at = (ms: number) => sweepRuns({ repo: platformRepo, now: () => new Date(world.clock.now + ms) } as never);
    await at(runs.DEAL_MS);
    expect(await prisma.soloRun.count()).toBe(2);
    await at(2 * runs.DEAL_MS + 1);
    expect(await prisma.soloRun.findMany({ select: { id: true } })).toEqual([{ id }]);
    await at((LOG_DAYS + 1) * 86_400_000);
    expect(await prisma.soloRun.findUniqueOrThrow({ where: { id } })).toMatchObject({ score, log: null });
  });
});
