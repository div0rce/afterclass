// apps/api — scoreboards. A board is one entry in BOARDS: what it counts, over which periods, and
// one grouped query that returns every scorer of a university. Everything else is the same for
// every board and happens here: who may appear, scope, ranking, ties, blocks, paging, "you".
//
// A board counts one thing in one game, or one platform-wide number. Two games' numbers are never
// added together; the only score that spans games is achievement points, which each achievement
// sets explicitly (see achievements.ts). Scores are read from stored activity on every request.
//
// ponytail: the whole board is ranked per request (one grouped query plus an in-memory sort), which
// is fine to tens of thousands of scorers; past that, cache the ranked list per board for a few
// seconds or move ranking into SQL.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { platform as contracts } from '@quad/core';
import { currentGame, forAdults, getGame, getTenantBySlug, nameOf, titleOf } from '@quad/config';
import { arcadeGameEnabled } from '@quad/config/games';
import type { ScoreRow } from '@quad/db';
import type { Platform } from './platform.js';
import { fromApp, mayKnow } from './adults.js';
import { campusZone } from './streaks.js';
import { body, cleanText, fail, intParam, noStore, param, query, requireStaff, toCard, weekStart } from './http.js';
import { ACHIEVEMENT_POINTS } from './achievements.js';
import { nextCursor, readCursor } from './economy.js';
import { guildSummaries } from './guilds.js';
import { decodeCursor, page, rank } from './ranking.js';
import { RUN_RULES } from './runs.js';

const PLAYER_SCOPES: readonly contracts.ScoreScope[] = ['university', 'friends', 'guild'];

export interface Board {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly kind: 'players' | 'guilds';
  /** The one game this board counts. Absent for a platform-wide number. */
  readonly gameId?: () => string;
  /** Absent for a board that is always there. A game nobody can play yet has none. */
  readonly on?: () => boolean;
  readonly periods: readonly contracts.ScorePeriod[];
  readonly scopes: readonly contracts.ScoreScope[];
  /** Signed-out visitors may read the university scope. */
  readonly public: boolean;
  /** Every scorer of the university (player ids, or guild ids on a guild board) in the period. */
  readonly scores: (platform: Platform, tenantId: string, period: contracts.ScorePeriod) => Promise<readonly ScoreRow[]>;
}

/** Quad's season is its newest canvas, open or not: a finished term keeps its final board. */
async function quadSeason(platform: Platform, tenantId: string): Promise<string | null> {
  return (await platform.quad.findViewableCanvas(tenantId))?.id ?? null;
}

/**
 * The points a game reports through `recordPlay`, by week, season and all time. A new game gets its
 * board with one entry: its id, what a point is called, and how to find its current season.
 */
function playsBoard(gameId: string, id: string, name: string, unit: string, season: (platform: Platform, tenantId: string) => Promise<string | null>, isPublic = true): Board {
  return {
    id, name, unit, kind: 'players', gameId: () => gameId, periods: ['week', 'season', 'all'], scopes: PLAYER_SCOPES, public: isPublic,
    scores: async (platform, tenantId, period) => {
      if (period === 'week') return platform.repo.scores.game(tenantId, gameId, { since: weekStart(platform.now(), campusZone(tenantId)), campus: true });
      if (period === 'all') return platform.repo.scores.game(tenantId, gameId, null);
      const instanceId = await season(platform, tenantId);
      return instanceId ? platform.repo.scores.game(tenantId, gameId, { instanceId }) : [];
    },
  };
}

/** A solo game's best run a player, by campus week and all time (docs/RUNS.md §5). A game for adults has no public board. */
function runBoard(gameId: string, name: string, unit = 'points'): Board {
  return {
    id: `${gameId}.best`, name, unit, kind: 'players', gameId: () => gameId, on: () => arcadeGameEnabled(gameId), periods: ['week', 'all'], scopes: PLAYER_SCOPES, public: !forAdults(gameId),
    scores: (platform, tenantId, period) => platform.repo.runs.bests(tenantId, gameId, period === 'week' ? { version: RUN_RULES[gameId]?.version ?? 1, from: weekStart(platform.now(), campusZone(tenantId)).toISOString().slice(0, 10) } : null),
  };
}

export const BOARDS: readonly Board[] = [
  playsBoard('quad', 'quad.placed', 'Pixels placed', 'pixels', quadSeason),
  {
    id: 'quad.standing', name: 'Still standing', unit: 'pixels', kind: 'players', gameId: () => 'quad', periods: ['season'], scopes: PLAYER_SCOPES, public: true,
    scores: async (platform, tenantId) => {
      const canvasId = await quadSeason(platform, tenantId);
      return canvasId ? platform.quad.countStanding(tenantId, canvasId) : [];
    },
  },
  runBoard('bus', 'Last Bus'),
  runBoard('exam', 'Eyes Down', contracts.GPA_UNIT),
  runBoard('sandwich', 'Fat Sandwich', 'layers'),
  runBoard('deadline', 'Drunk Deadline'),
  {
    id: 'points', name: 'Achievement points', unit: 'points', kind: 'players', periods: ['all'], scopes: PLAYER_SCOPES, public: false,
    scores: (platform, tenantId) => platform.repo.scores.points(tenantId, ACHIEVEMENT_POINTS),
  },
  {
    id: 'invites', name: 'Invites', unit: 'invites', kind: 'players', periods: ['all'], scopes: PLAYER_SCOPES, public: false,
    scores: (platform, tenantId) => platform.repo.scores.invites(tenantId),
  },
  {
    // Each guild's best scorers this week in the current game, each capped, so headcount cannot win.
    id: 'guilds', name: 'Crews', unit: 'points', kind: 'guilds', gameId: () => currentGame().id, periods: ['week'], scopes: ['university'], public: false,
    scores: async (platform, tenantId) => {
      const { scoreTop, scoreMemberCap } = platform.rewards.guild;
      const scores = await platform.repo.guilds.scores(tenantId, currentGame().id, weekStart(platform.now(), campusZone(tenantId)), scoreTop, scoreMemberCap, { campus: true });
      return [...scores].map(([id, s]) => ({ id, score: s.score }));
    },
  },
];

/** The board of each game that counts a player's week: what a board card in the feed reads (docs/FEED.md §7.16). Quad's is its pixels. */
export const weekBoards = (): readonly Board[] => BOARDS.filter((b) => b.kind === 'players' && b.gameId !== undefined && b.periods.includes('week') && b.on?.() !== false);

/** A board as the reader's side names it: the iPhone app has a name of its own for some games (ADR-0062). */
export function describe(board: Board, inApp: boolean): contracts.ScoreBoard {
  const gameId = board.gameId?.();
  return {
    id: board.id, name: gameId && inApp && getGame(gameId)?.appName ? titleOf(gameId, true) : board.name, unit: board.unit, kind: board.kind,
    ...(gameId ? { game: { id: gameId, name: nameOf(gameId, inApp) ?? gameId } } : {}),
    periods: board.periods, scopes: board.scopes, public: board.public,
  };
}

export function makeScoreRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('scores', 120, 60) };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  return async (app) => {
    /** A board of a game that is off is not there, and one of a game for adults is not there for anyone who may not see the game (ADR-0050). */
    const mayRead = async (request: FastifyRequest, board: Board): Promise<boolean> => {
      if (board.on?.() === false) return false;
      const game = board.gameId?.();
      return !game || mayKnow(platform, game, { userId: request.account?.userId ?? null, inApp: fromApp(request) });
    };

    app.get('/api/v1/scores/boards', read, async (request, reply) => {
      const may = await Promise.all(BOARDS.map((b) => mayRead(request, b)));
      return reply.send({ boards: BOARDS.filter((_, i) => may[i]).map((b) => describe(b, fromApp(request))) } satisfies contracts.ScoreBoardsResponse);
    });

    app.get('/api/v1/scores', read, async (request, reply) => {
      const q = query(request);
      const board = BOARDS.find((b) => b.id === q['board']);
      if (!board || !(await mayRead(request, board))) return fail(reply, request, 404, 'NOT_FOUND', 'No such board.');
      const scope = (q['scope'] ?? 'university') as contracts.ScoreScope;
      const period = (q['period'] ?? board.periods[0]) as contracts.ScorePeriod;
      if (!board.scopes.includes(scope) || !board.periods.includes(period)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'This board does not have that scope or period.');
      }
      const cursor = q['cursor'] ? decodeCursor(q['cursor']) : null;
      if (q['cursor'] && !cursor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That cursor is not valid.');
      const limit = intParam(q['limit'], 25, 1, 100);

      const account = request.account;
      if (!account && !(board.public && scope === 'university')) return fail(reply, request, 401, 'UNAUTHENTICATED', 'Sign in to see this board.');
      // A signed-in player always reads their own university. A visitor reads the university of the
      // game host they are on, or names one on the platform host, which has none of its own.
      const named = q['university'] ? getTenantBySlug(q['university']) : undefined;
      const tenantId = account?.tenantId ?? request.tenant?.id ?? (named?.status === 'active' ? named.id : undefined);
      if (!tenantId) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say which university: ?university=<slug>.');

      const all = await board.scores(platform, tenantId, period);
      const header = { board: describe(board, fromApp(request)), scope, period };
      if (account) noStore(reply);
      else void reply.header('Cache-Control', 'public, max-age=30').header('Vary', 'Cookie');

      if (board.kind === 'guilds') {
        const byId = new Map(all.map((r) => [r.id, r.score]));
        const guilds = (await repo.guilds.byIds([...byId.keys()])).filter((g) => g.status === 'active');
        const ranked = rank(guilds.map((g) => ({ id: g.id, key: g.slug, score: byId.get(g.id) ?? 0 })));
        const mine = account ? await repo.guilds.membership(tenantId, account.userId) : null;
        const own = mine ? ranked.find((r) => r.id === mine.guildId) : undefined;
        const { rows, nextCursor } = page(ranked, cursor, limit);
        const shown = new Set([...rows.map((r) => r.id), ...(own ? [own.id] : [])]);
        const summaries = await guildSummaries(platform, guilds.filter((g) => shown.has(g.id)), new Map(ranked.map((r) => [r.id, { score: r.score }])));
        const toRow = (r: (typeof ranked)[number]): contracts.ScoreRow[] => {
          const guild = summaries.get(r.id);
          return guild ? [{ rank: r.rank, score: r.score, guild }] : [];
        };
        return reply.send({ ...header, rows: rows.flatMap(toRow), you: (own ? toRow(own)[0] : undefined) ?? null, nextCursor, total: ranked.length } satisfies contracts.ScoresResponse);
      }

      let pool = all;
      if (account && scope === 'friends') {
        const ids = new Set([account.userId, ...(await repo.social.friendIds(tenantId, account.userId))]);
        pool = all.filter((r) => ids.has(r.id));
      } else if (account && scope === 'guild') {
        const mine = await repo.guilds.membership(tenantId, account.userId);
        if (!mine) return fail(reply, request, 404, 'NOT_FOUND', 'You are not in a crew.');
        const ids = new Set((await repo.guilds.roster(mine.guildId)).map((m) => m.userId));
        pool = all.filter((r) => ids.has(r.id));
      }
      const keys = await repo.scores.eligible(tenantId, board.id, pool.map((r) => r.id));
      const ranked = rank(pool.flatMap((r) => {
        const key = keys.get(r.id);
        return key ? [{ ...r, key }] : [];
      }));
      const own = account ? ranked.find((r) => r.id === account.userId) : undefined;
      // A block hides two players from each other. Ranks stay as computed for everyone.
      const hidden = account ? await repo.social.blockedWith(account.userId) : new Set<string>();
      const { rows, nextCursor } = page(hidden.size > 0 ? ranked.filter((r) => !hidden.has(r.id)) : ranked, cursor, limit);
      const cards = await repo.accounts.cards([...rows.map((r) => r.id), ...(own ? [own.id] : [])]);
      const toRow = (r: (typeof ranked)[number]): contracts.ScoreRow[] => {
        const card = cards.get(r.id);
        return card ? [{ rank: r.rank, score: r.score, card: toCard(card) }] : [];
      };
      return reply.send({ ...header, rows: rows.flatMap(toRow), you: (own ? toRow(own)[0] : undefined) ?? null, nextCursor, total: ranked.length } satisfies contracts.ScoresResponse);
    });

    // ---- Staff: take a player off one board or all of them, and put them back. Both need a reason,
    // and the row that records the removal is kept when it is lifted. ----

    for (const method of ['PUT', 'DELETE'] as const) {
      app.route({
        method,
        url: '/api/v1/staff/scores/exclusions/:handle',
        ...act,
        handler: async (request, reply) => {
          const account = requireStaff(request, reply);
          if (!account) return reply;
          const input = body(request);
          const boardId = input['board'] === undefined ? '*' : input['board'];
          const reason = cleanText(input['reason'], 300);
          if (typeof boardId !== 'string' || (boardId !== '*' && !BOARDS.some((b) => b.id === boardId))) {
            return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown board.');
          }
          if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
          const target = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
          if (!target) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
          const change = { tenantId: account.tenantId, userId: target.userId, boardId, reason, byUserId: account.userId };
          const record = (action: string) =>
            ({ tenantId: account.tenantId, actorId: account.userId, action, targetType: 'player', targetId: target.userId, details: { label: `@${target.handle}`, board: boardId, reason } });
          if (method === 'PUT') {
            // Already removed is not an error, and leaves no second record.
            await repo.scores.exclude(change, record('scores.exclude'));
            return reply.send({ excluded: true, board: boardId });
          }
          if (!(await repo.scores.lift({ ...change, now: platform.now() }, record('scores.restore')))) {
            return fail(reply, request, 404, 'NOT_FOUND', 'That player is not removed from that board.');
          }
          return reply.send({ excluded: false, board: boardId });
        },
      });
    }

    // Everyone currently removed from a board of this university, newest first.
    app.get('/api/v1/staff/scores/exclusions', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const q = query(request);
      const limit = intParam(q['limit'], 100, 1, 200);
      const before = q['before'] ? readCursor(q['before']) : undefined;
      if (before === null) return fail(reply, request, 422, 'VALIDATION_ERROR', '`before` must be a cursor from an earlier page.');
      const found = await repo.scores.exclusions(account.tenantId, limit + 1, before);
      const rows = found.slice(0, limit);
      const cards = await repo.accounts.cards(rows.flatMap((r) => [r.userId, r.createdByUserId]));
      noStore(reply);
      return reply.send({
        exclusions: rows.flatMap((r) => {
          const handle = cards.get(r.userId)?.handle;
          const by = cards.get(r.createdByUserId)?.handle;
          return handle ? [{ handle, board: r.boardId, reason: r.reason, ...(by ? { by } : {}), at: r.createdAt.toISOString() }] : [];
        }),
        nextCursor: nextCursor(found, limit),
      } satisfies contracts.StaffExclusionsResponse);
    });
  };
}
