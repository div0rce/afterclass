// Avalanche's Daily Chain end to end: the server scores an attempt only by replaying its picks on the
// day's board, one attempt per player per campus day, a finished attempt lands on the day tally and
// the streak, and load-test accounts never reach the day's list.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { avalanche as engine } from '@quad/core';
import { TENANT_ID, call, makeWorld, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();
vi.mock('../platform/achievements.js', async (original) => ({ ...(await original<object>()), checkAchievements: async () => undefined }));

type Chain = engine.ChainResponse & { error?: { details?: { reason?: string } } };

let world: World;
let ana: Player;
const NOON = '2026-12-06T17:00:00Z'; // Dec 6, noon in New Brunswick
const DAY = '2026-12-06';
const puzzle = engine.chainPuzzle(DAY);

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOON, sessionTtlSeconds: 30 * 24 * 60 * 60 });
  ana = await signIn(world, 'ana');
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

const chain = async (who: Player | null = ana) => call<Chain>(world, who, 'GET', '/api/v1/avalanche/chain');
const pick = (who: Player, index: number, pit: unknown, extra: Record<string, unknown> = {}) =>
  call<Chain>(world, who, 'POST', '/api/v1/avalanche/chain/picks', { day: DAY, index, pit, ...extra });

/** Play a whole line of picks, each answered 201. */
async function playLine(who: Player, picks: readonly number[]): Promise<Chain> {
  let last: Chain | null = null;
  for (const [i, p] of picks.entries()) {
    const r = await pick(who, i, p);
    expect(r.status).toBe(201);
    last = r.body;
  }
  return last as Chain;
}

/** A line that ends the turn early: the first pick that does not bank. */
function shortLine(): number[] {
  for (const p of engine.legalPits(puzzle.board, 0)) if (!engine.sow(puzzle.board, 0, p).again) return [p];
  throw new Error('every first pick banks on this board');
}

describe('the day\'s puzzle', () => {
  it('needs an account, and is the same board for everyone with the solver\'s best as the target', async () => {
    expect((await chain(null)).status).toBe(401);
    const bo = await signIn(world, 'bob');
    const [a, b] = [(await chain()).body, (await chain(bo)).body];
    expect(a).toMatchObject({ day: DAY, board: puzzle.board, best: puzzle.best, attempt: null, top: [], you: null, players: 0 });
    expect(a.endsAt).toBe('2026-12-07T05:00:00.000Z');
    expect(b.board).toEqual(a.board);
    expect(a.solution).toBeUndefined();
  });

  it('is replaced at campus midnight, and a pick for the old day is refused', async () => {
    world.clock.now = Date.parse('2026-12-07T05:30:00Z'); // 12:30 am, Dec 7
    const next = (await chain()).body;
    expect(next.day).toBe('2026-12-07');
    expect(next.board).toEqual(engine.chainPuzzle('2026-12-07').board);
    const r = await pick(ana, 0, 1);
    expect(r.status).toBe(409);
    expect(r.body.error?.details?.reason).toBe('day_over');
  });
});

describe('scoring', () => {
  it('replays the picks on the server and stores what they bank: the best line scores the best', async () => {
    const done = await playLine(ana, puzzle.solution);
    expect(done.attempt).toEqual({ picks: puzzle.solution, score: puzzle.best, done: true });
    expect(done.solution).toEqual(puzzle.solution);
    expect(done.you).toMatchObject({ rank: 1, score: puzzle.best, picks: puzzle.solution.length });
    expect(done.players).toBe(1);
  });

  it('ignores a score the player sends: only the picks count', async () => {
    const line = shortLine();
    const r = await pick(ana, 0, line[0], { score: 999, best: 999, done: true });
    const truth = engine.replayChain(puzzle.board, line)!;
    expect(r.status).toBe(201);
    expect(r.body.attempt).toEqual({ picks: line, score: truth.score, done: true });
    expect((await prisma.avalancheChain.findFirstOrThrow({ where: { userId: ana.userId } })).score).toBe(truth.score);
  });

  it('refuses a pick the rules do not allow, and stores nothing for it', async () => {
    expect((await pick(ana, 0, 7)).status).toBe(422);
    expect((await pick(ana, 0, '3')).status).toBe(422);
    // An empty pit part-way through the best line.
    let board = puzzle.board;
    let at = -1;
    for (const [i, p] of puzzle.solution.entries()) {
      if (engine.legalPits(board, 0).length < 6) {
        at = i;
        break;
      }
      board = engine.sow(board, 0, p).board;
    }
    if (at < 0) return; // every pit stays full along the line: nothing to try here
    await playLine(ana, puzzle.solution.slice(0, at));
    const empty = [1, 2, 3, 4, 5, 6].find((p) => !engine.legalPits(board, 0).includes(p))!;
    const r = await pick(ana, at, empty);
    expect(r.status).toBe(422);
    expect(r.body.error?.details?.reason).toBe('illegal');
    expect((await chain()).body.attempt?.picks).toEqual(puzzle.solution.slice(0, at));
  });

  it('takes picks in order: a skipped or doubled slot is refused, a retried one lands once', async () => {
    const first = puzzle.solution[0]!;
    expect((await pick(ana, 1, first)).body.error?.details?.reason).toBe('out_of_turn');
    expect((await pick(ana, 0, first)).status).toBe(201);
    // The same pick again (a retry): answered, not added twice.
    expect((await pick(ana, 0, first)).status).toBe(201);
    expect((await chain()).body.attempt?.picks).toEqual([first]);
    // Pick 0 again but a different pit: someone else's tab, refused.
    const other = engine.legalPits(puzzle.board, 0).find((p) => p !== first)!;
    expect((await pick(ana, 0, other)).status).toBe(409);
  });
});

describe('one attempt a day', () => {
  it('refuses any pick after the turn ended, and counts the play once', async () => {
    const line = shortLine();
    await playLine(ana, line);
    const after = await pick(ana, line.length, engine.legalPits(puzzle.board, 0)[0]);
    expect(after.status).toBe(409);
    expect(after.body.error?.details?.reason).toBe('done');
    // A retry of the last pick changes nothing and reports nothing twice.
    expect((await pick(ana, line.length - 1, line.at(-1))).status).toBe(201);
    const days = await prisma.gameDay.findMany({ where: { userId: ana.userId, gameId: 'avalanche' } });
    expect(days.map((d) => d.score)).toEqual([engine.replayChain(puzzle.board, line)!.score]);
  });

  it('feeds the day tally and the streak', async () => {
    await playLine(ana, puzzle.solution);
    const tally = await prisma.gameDay.findMany({ where: { userId: ana.userId }, select: { gameId: true, score: true } });
    expect(tally).toEqual([{ gameId: 'avalanche', score: puzzle.best }]);
    const streak = (await call<{ current: number; todayScore: number }>(world, ana, 'GET', '/api/v1/streak')).body;
    expect(streak.current).toBe(1);
    expect(streak.todayScore).toBe(puzzle.best);
  });
});

describe('the day\'s list', () => {
  it('ranks finished attempts best first and leaves load-test accounts off it', async () => {
    const bo = await signIn(world, 'bob');
    const bot = await signIn(world, 'loadbot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await playLine(bot, puzzle.solution);
    await playLine(ana, puzzle.solution);
    await playLine(bo, shortLine());
    const view = (await chain(bo)).body;
    expect(view.top.map((r) => [r.card.handle, r.rank])).toEqual([['ana', 1], ['bob', 2]]);
    expect(view.players).toBe(2);
    expect(view.you).toMatchObject({ rank: 2 });
    // The load-test account's play put nothing on the day tally either.
    expect(await prisma.gameDay.count({ where: { userId: bot.userId } })).toBe(0);
    expect((await chain(bot)).body.you).toBeNull();
  });

  it('leaves a player staff removed from the board off it, and hides blocked players from each other', async () => {
    const bo = await signIn(world, 'bob');
    const cy = await signIn(world, 'cyd');
    await playLine(ana, puzzle.solution);
    await playLine(bo, shortLine());
    await playLine(cy, shortLine());
    await prisma.leaderboardExclusion.create({ data: { tenantId: TENANT_ID, userId: bo.userId, boardId: 'avalanche.chain', reason: 'test', createdByUserId: ana.userId } });
    const seen = (await chain(cy)).body;
    expect(seen.top.map((r) => r.card.handle)).toEqual(['ana', 'cyd']);
    expect(seen.players).toBe(2);
    expect((await chain(bo)).body.you).toBeNull();
    expect((await call(world, cy, 'PUT', '/api/v1/blocks/ana')).status).toBe(200);
    expect((await chain(cy)).body.top.map((r) => r.card.handle)).toEqual(['cyd']);
    expect((await chain(ana)).body.top.map((r) => r.card.handle)).toEqual(['ana']);
  });
});
