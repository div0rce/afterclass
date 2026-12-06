// apps/api — Avalanche's Daily Chain (docs/AVALANCHE.md). One puzzle per campus day, the same board for
// everyone, one attempt each. The player sends picks one at a time; the server replays them on the
// day's board with the same engine the page runs (@quad/core `avalanche`) and stores the score it
// works out. A score from the player is never read. A finished attempt is a play (`recordPlay`): its
// stones go on the day tally, so streaks, dailies and the weekly board count it.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { avalanche as engine, platform as contracts } from '@quad/core';
import { campusOffers } from '@quad/config';
import type { domain } from '@quad/core';
import { body, fail, noStore, requireAccount, toCard } from './http.js';
import type { Platform } from './platform.js';
import { recordPlay } from './play.js';
import { rank } from './ranking.js';
import { campusZone } from './streaks.js';

export const AVALANCHE = 'avalanche';
/** The Daily Chain is one long season: every day's attempts are plays in it. */
export const CHAIN_SEASON = 'chain';
/** Staff remove a player from this board (or from every board) to keep them off the day's list. */
export const CHAIN_BOARD = 'avalanche.chain';
/** Rows on the day's list. */
const TOP = 20;

// The puzzle is a pure function of the day; a few days are kept so midnight never recomputes one twice.
const puzzles = new Map<string, engine.ChainPuzzle>();
export function puzzleFor(day: string): engine.ChainPuzzle {
  let p = puzzles.get(day);
  if (!p) {
    p = engine.chainPuzzle(day);
    puzzles.set(day, p);
    // ponytail: insertion order is day order here, so dropping the first keeps the newest few.
    if (puzzles.size > 4) puzzles.delete(puzzles.keys().next().value as string);
  }
  return p;
}

/** The campus day now, and when it ends. */
function today(platform: Platform, tenantId: string): { day: string; endsAt: string } {
  const zone = campusZone(tenantId);
  const now = platform.now();
  return { day: contracts.localDay(now, zone), endsAt: contracts.nextMidnight(now, zone).toISOString() };
}

async function view(platform: Platform, account: domain.Account, day: string, endsAt: string): Promise<engine.ChainResponse> {
  const { repo } = platform;
  const puzzle = puzzleFor(day);
  const [row, finished, hidden] = await Promise.all([
    repo.avalanche.get(account.userId, day),
    repo.avalanche.day(account.tenantId, day),
    repo.social.blockedWith(account.userId),
  ]);
  const keys = await repo.scores.eligible(account.tenantId, CHAIN_BOARD, finished.map((r) => r.userId));
  const ranked = rank(finished.flatMap((r) => {
    const key = keys.get(r.userId);
    return key ? [{ ...r, key }] : [];
  }));
  const own = ranked.find((r) => r.userId === account.userId);
  // A block hides two players from each other. Ranks stay as computed for everyone.
  const shown = ranked.filter((r) => !hidden.has(r.userId)).slice(0, TOP);
  const cards = await repo.accounts.cards([...shown.map((r) => r.userId), ...(own ? [own.userId] : [])]);
  const toRow = (r: (typeof ranked)[number]): engine.ChainRow[] => {
    const card = cards.get(r.userId);
    return card ? [{ rank: r.rank, score: r.score, picks: r.picks, card: toCard(card) }] : [];
  };
  const done = row?.score !== null && row?.score !== undefined;
  const attempt = row && row.picks.length > 0 ? { picks: row.picks, score: row.score ?? engine.replayChain(puzzle.board, row.picks)?.score ?? 0, done } : null;
  return {
    day,
    endsAt,
    board: puzzle.board,
    best: puzzle.best,
    attempt,
    ...(done ? { solution: puzzle.solution } : {}),
    top: shown.flatMap(toRow),
    you: (own ? toRow(own)[0] : undefined) ?? null,
    players: ranked.length,
  };
}

/** A whole number in a range, or null. */
const whole = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);

export function makeAvalancheRoutes(platform: Platform): FastifyPluginAsync {
  const read = { preHandler: platform.limit('avalanche', 240, 60) };
  // A long chain is dozens of picks; this leaves room for the longest and stops a script.
  const write = { preHandler: platform.limit('avalanche-pick', 180, 60) };

  const signedIn = (request: FastifyRequest, reply: FastifyReply): domain.Account | null => {
    const account = requireAccount(request, reply);
    if (!account) return null;
    if (campusOffers(account.tenantId, AVALANCHE)) return account;
    void fail(reply, request, 404, 'NOT_FOUND', 'Avalanche is not offered at your school.');
    return null;
  };

  return async (app) => {
    app.get('/api/v1/avalanche/chain', read, async (request, reply) => {
      const account = signedIn(request, reply);
      if (!account) return reply;
      const { day, endsAt } = today(platform, account.tenantId);
      noStore(reply);
      return reply.send(await view(platform, account, day, endsAt));
    });

    // One pick of today's attempt: `{ day, index, pit }`. `index` is the pick's place in the turn
    // (0 for the first), so a retried request lands once and two tabs cannot both play pick 3.
    app.post('/api/v1/avalanche/chain/picks', write, async (request, reply) => {
      const account = signedIn(request, reply);
      if (!account) return reply;
      const b = body(request);
      const index = whole(b['index'], 0, 10_000);
      const pit = whole(b['pit'], 1, engine.PITS);
      if (index === null || pit === null || typeof b['day'] !== 'string') {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'Send the day, the pick number and a pit from 1 to 6.');
      }
      const { day, endsAt } = today(platform, account.tenantId);
      noStore(reply);
      // The puzzle changed at campus midnight while the page was open.
      if (b['day'] !== day) return fail(reply, request, 409, 'CONFLICT', "That puzzle has ended. Today's is ready.", { reason: 'day_over', day });
      const puzzle = puzzleFor(day);
      const now = platform.now();
      const result = await platform.repo.avalanche.pick({
        userId: account.userId,
        tenantId: account.tenantId,
        day,
        index,
        pit,
        now,
        judge: (picks) => {
          const r = engine.replayChain(puzzle.board, picks);
          return r === null ? null : r.done ? r.score : undefined;
        },
      });
      if (result.kind === 'illegal') return fail(reply, request, 422, 'VALIDATION_ERROR', `Pit ${pit} is empty.`, { reason: 'illegal' });
      if (result.kind === 'out_of_turn') {
        return fail(reply, request, 409, 'CONFLICT', result.row.score !== null ? 'You already played today.' : 'That pick is out of order. Reload to carry on.', {
          reason: result.row.score !== null ? 'done' : 'out_of_turn',
        });
      }
      if (result.finished && result.row.score !== null) {
        await recordPlay(platform, { tenantId: account.tenantId, userId: account.userId, gameId: AVALANCHE, instanceId: CHAIN_SEASON, key: `avalanche:chain:${day}`, score: result.row.score, at: now });
      }
      return reply.status(201).send(await view(platform, account, day, endsAt));
    });
  };
}
