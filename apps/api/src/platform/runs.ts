// apps/api — solo games (docs/RUNS.md): a game one player plays alone for a score.
//
//   GET  /api/v1/runs/:game               whether it is open, the reader's best and today's board
//   POST /api/v1/runs/:game { kind }      deal a run: an id, a seed and, for a kit run, what the player brought.
//                                         `kind: 'round'` is a short go in the feed (docs/FEED.md §7.17), and
//                                         `moment` the other player's round it is played against
//   POST /api/v1/runs/:game/gear { item } one level more of an upgrade, paid in what the game's own runs earned (ADR-0060)
//   POST /api/v1/runs/:game/:id { log }   finish it with what the player did; the answer is the score
//
// The phone never sends a score. It sends its touches, and the server plays the same seed with them
// (`runs.judge` in @quad/core). A run is finished once, by the player it was dealt to, and never
// sooner than it takes to play. A run that failed the check is not stored and its deal stays out.
import { createHmac, randomInt } from 'node:crypto';
import { setImmediate as breathe } from 'node:timers/promises';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { bus, exam, deadline, moments, platform as contracts, rounds, runs as rules } from '@quad/core';
import * as sandwich from '@quad/sandwich';
import { campusOffers, forAdults, getTenantById, titleOf } from '@quad/config';
import { arcadeGameEnabled, inAppToo } from '@quad/config/games';
import { ageStanding, fromApp } from './adults.js';
import { body, fail, noStore, param, requireAccount, toCard } from './http.js';
import { scored } from './moments.js';
import type { SoloGear } from '@quad/db';
import type { Platform } from './platform.js';
import { recordPlay } from './play.js';
import { rank } from './ranking.js';
import { ROUND_RULES, roundDone, roundMoment, roundOpen } from './rounds.js';
import { campusZone } from './streaks.js';

type Rules = rules.RunRules<unknown>;

/** Every solo game, by its registry id. Adding one is a line here, its rules in @quad/core and its board in scores.ts. */
export const RUN_RULES: Readonly<Record<string, Rules>> = {
  // Nothing here looks inside a game's state, so each game's own type ends here.
  bus: bus.RULES as unknown as Rules,
  exam: exam.RULES as unknown as Rules,
  deadline: deadline.RULES as unknown as Rules,
  sandwich: sandwich.RULES as unknown as Rules,
};

/** What a game's feed card says besides the score, read off the server's own copy of the finished run. */
const STORY: Readonly<Record<string, (state: unknown) => moments.Play>> = {
  deadline: (state) => ({ clock: deadline.clockText(state as deadline.State) }),
  sandwich: (state) => ({ cook: (state as sandwich.State).rung, beaten: sandwich.beaten(state as sandwich.State) }),
};

/** Players on today's short board. */
const TOP = 5;
/** The touches of a run are kept this long, for a score somebody questions. */
export const LOG_DAYS = 7;
const DAY_MS = 86_400_000;

const isRun = (game: string): boolean => Object.hasOwn(RUN_RULES, game);
export const runOpen = (game: string, tenantId: string): boolean => isRun(game) && arcadeGameEnabled(game) && campusOffers(tenantId, game);

const REFUSED: Readonly<Record<rules.Refusal, string>> = {
  early: 'That run ended sooner than it could have.',
  late: 'That run was left too long to count.',
  log: 'That run could not be read.',
  version: 'The game changed while you were playing. Reload to play the new one.',
  unfinished: 'That run was not finished.',
};

/** The seed everybody on a campus plays on one day, in a game with a shop. Signed, so nobody can work out tomorrow's. */
export function daySeed(secret: string, game: string, tenantId: string, day: string): number {
  return (createHmac('sha256', secret).update(`run:${game}:${tenantId}:${day}`).digest().readUInt32BE(0) % rules.SEED_MAX) + 1;
}

/** What a player has to spend and wear, from what is stored. */
function gearOf(shop: rules.Shop<unknown>, { earned, kit: raw, reach }: SoloGear): rules.Gear {
  const kit = rules.readKit(shop, raw);
  return { coins: Math.max(0, earned - rules.kitCost(shop, kit)), kit, reach };
}

/** How many rungs of a game's ladder a player has beaten this campus month. Null in a game with no ladder. */
async function rungOf(platform: Platform, game: string, userId: string, day: string): Promise<number | null> {
  if (!(RUN_RULES[game] as Rules).rungs) return null;
  const top = await platform.repo.runs.climbed(userId, game, `${day.slice(0, 7)}-01`);
  return top === null ? 0 : top + 1;
}

/** The timed pass: runs left open, and the touches of old ones. */
export async function sweepRuns(platform: Platform): Promise<void> {
  const now = platform.now().getTime();
  await platform.repo.runs.sweep({ dealtBefore: new Date(now - 2 * rules.DEAL_MS), logsBefore: new Date(now - LOG_DAYS * DAY_MS) });
}

/** One day's best run of each player the campus's board may show, in order. */
async function standing(platform: Platform, game: string, tenantId: string, day: string) {
  const all = await platform.repo.runs.bests(tenantId, game, { version: (RUN_RULES[game] as Rules).version, from: day, to: day });
  const keys = await platform.repo.scores.eligible(tenantId, `${game}.best`, all.map((r) => r.id));
  return rank(all.flatMap((r) => {
    const key = keys.get(r.id);
    return key ? [{ ...r, key }] : [];
  }));
}

export function makeRunRoutes(platform: Platform, onPlay: (who: { tenantId: string; userId: string }, game: string) => void = () => undefined): FastifyPluginAsync {
  const { repo } = platform;
  const reads = { preHandler: platform.limit('run-read', 120, 60) };
  const deals = { preHandler: platform.limit('run-deal', 30, 60) };
  // A log is a few kilobytes; the longest a game allows is well under this.
  const buys = { preHandler: platform.limit('run-gear', 30, 60) };
  const sends = { preHandler: platform.limit('run-send', 30, 60), bodyLimit: 128 * 1024 };
  const today = (tenantId: string): string => contracts.localDay(platform.now(), campusZone(tenantId));

  /** Why this player may not have a game for adults, or null when they may (ADR-0050). */
  const refusedFor = async (game: string, userId: string): Promise<Exclude<rules.Standing, 'player'> | null> => {
    const standing = forAdults(game) ? await ageStanding(platform, userId) : 'player';
    return standing === 'player' ? null : standing;
  };
  const openFor = (request: FastifyRequest, game: string, tenantId: string): boolean => runOpen(game, tenantId) && (!fromApp(request) || inAppToo(game));
  const ADULTS_ONLY = 'That game is for players 18 or older.';

  /** Deal a round. Nothing about the player goes into it: a seed, or the seed of the round they are having a go at. */
  async function dealRound(request: FastifyRequest, reply: FastifyReply, { tenantId, userId }: { tenantId: string; userId: string }, game: string, moment: unknown): Promise<FastifyReply> {
    if (!rounds.isRoundGame(game) || !roundOpen(game, tenantId) || (fromApp(request) && !inAppToo(game))) return fail(reply, request, 404, 'NOT_FOUND', "That game isn't open.");
    const shut = await refusedFor(game, userId);
    if (shut) return fail(reply, request, 403, 'FORBIDDEN', ADULTS_ONLY, { reason: shut });
    if (moment !== undefined && typeof moment !== 'string') return fail(reply, request, 400, 'VALIDATION_ERROR', 'No such round.');
    const now = platform.now();
    const met = moment === undefined ? null : await roundMoment(platform, { tenantId, userId, game, id: moment, now });
    if (moment !== undefined && !met) return fail(reply, request, 409, 'CONFLICT', 'That one is gone, or you have had your go.', { reason: 'gone' });
    const { version } = ROUND_RULES[game];
    const seed = met?.seed ?? randomInt(1, rules.SEED_MAX);
    const id = await repo.runs.deal({ tenantId, userId, game, seed, version, rung: null, now, round: { momentId: met?.row.id ?? null } });
    noStore(reply);
    return reply.status(201).send({ id, seed, version, kind: 'round', kit: {} } satisfies rules.RunDeal);
  }

  return async (app) => {
    app.get('/api/v1/runs/:game', reads, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const game = param(request, 'game');
      if (!isRun(game)) return fail(reply, request, 404, 'NOT_FOUND', 'No such game.');
      const { tenantId, userId } = account;
      const shut = await refusedFor(game, userId);
      if (shut) {
        noStore(reply);
        // Whether it is on is all they are told, so the page can ask an age nobody gave. Not a name, a score or a word of it.
        const open = openFor(request, game, tenantId);
        return reply.send({ open: false, ...(open ? { standing: shut } : {}), best: null, today: null, color: null, words: null, top: [] } satisfies rules.RunHome);
      }
      const day = today(tenantId);
      const campus = getTenantById(tenantId);
      const { shop, version, daily, nights } = RUN_RULES[game] as Rules;
      const [best, ranked, hidden, gear, rung, beaten] = await Promise.all([
        repo.runs.best(userId, game, version, day), standing(platform, game, tenantId, day), repo.social.blockedWith(userId),
        shop ? repo.runs.gear(userId, game) : null, rungOf(platform, game, userId, day),
        nights ? repo.runs.nightsBeaten(userId, game, version, nights, `${day.slice(0, 7)}-01`) : [],
      ]);
      // A block hides two players from each other. Places stay as they are.
      const shown = ranked.filter((r) => !hidden.has(r.id)).slice(0, TOP);
      const cards = await repo.accounts.cards(shown.map((r) => r.id));
      noStore(reply);
      const open = openFor(request, game, tenantId);
      return reply.send({
        open, ...(open ? { name: titleOf(game, fromApp(request)), ...(nights ? { nights: { tonight: rules.nightOf(nights, day), beaten } } : {}) } : {}), best: best.ever, today: best.today, color: campus?.theme.primary ?? null, words: campus?.words ?? null,
        ...(shop && gear ? { gear: gearOf(shop, gear) } : {}),
        ...(rung === null ? {} : { rung }), ...(daily ? { day } : {}),
        top: shown.flatMap((r) => {
          const card = cards.get(r.id);
          return card ? [{ place: r.rank, player: toCard({ ...card, displayName: null }), score: r.score, you: r.id === userId }] : [];
        }),
      } satisfies rules.RunHome);
    });

    app.post('/api/v1/runs/:game', deals, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const game = param(request, 'game');
      const wanted = body(request);
      if (wanted['kind'] === 'round') return dealRound(request, reply, account, game, wanted['moment']);
      if (!openFor(request, game, account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', "That game isn't open.");
      const shut = await refusedFor(game, account.userId);
      if (shut) return fail(reply, request, 403, 'FORBIDDEN', ADULTS_ONLY, { reason: shut });
      const { version, shop, daily, rungs, nights } = RUN_RULES[game] as Rules;
      const { tenantId, userId } = account;
      const asked = wanted['kind'] ?? 'plain';
      if (asked !== 'plain' && !(asked === 'kit' && shop)) return fail(reply, request, 400, 'VALIDATION_ERROR', 'No such run.');
      // One reading of the clock: the day the page is told is the one the run is judged by.
      const now = platform.now();
      const day = contracts.localDay(now, campusZone(tenantId));
      // What they bring is read here and kept on the run: an upgrade bought halfway changes the next one.
      const kit = shop && asked === 'kit' ? rules.readKit(shop, (await repo.runs.gear(userId, game)).kit) : null;
      // With a shop, a ranked run is the campus's one run of the day. Without, every run is its own.
      const any = shop && !kit ? daySeed(platform.hashSecret ?? '', game, tenantId, day) : randomInt(1, rules.SEED_MAX);
      const seed = nights ? rules.seedFor(nights, any, rules.nightOf(nights, day)) : any;
      // The next rung up, or the last one again.
      const up = await rungOf(platform, game, userId, day);
      const rung = up === null ? null : Math.min((rungs ?? 1) - 1, up);
      const id = await repo.runs.deal({ tenantId, userId, game, seed, version, kit, rung, now });
      noStore(reply);
      return reply.status(201).send({ id, seed, version, kind: kit ? 'kit' : 'plain', kit: kit ?? {}, ...(rung === null ? {} : { rung }), ...(daily ? { day } : {}) } satisfies rules.RunDeal);
    });

    app.post('/api/v1/runs/:game/gear', buys, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const game = param(request, 'game');
      const { shop } = (isRun(game) ? RUN_RULES[game] : undefined) ?? {};
      if (!shop || !openFor(request, game, account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', "That game isn't open.");
      const shut = await refusedFor(game, account.userId);
      if (shut) return fail(reply, request, 403, 'FORBIDDEN', ADULTS_ONLY, { reason: shut });
      const item = body(request)['item'];
      let out: ReturnType<typeof rules.upgrade> = 'unknown';
      if (typeof item === 'string') {
        await repo.runs.setKit(account.userId, game, ({ earned, kit }) => {
          out = rules.upgrade(shop, earned, rules.readKit(shop, kit), item);
          return typeof out === 'string' ? null : out;
        });
      }
      if (typeof out === 'string') return out === 'unknown' ? fail(reply, request, 400, 'VALIDATION_ERROR', 'No such upgrade.') : fail(reply, request, 409, 'CONFLICT', out === 'full' ? 'You have all of that one.' : 'Not enough yet.', { reason: out });
      noStore(reply);
      return reply.send({ gear: gearOf(shop, await repo.runs.gear(account.userId, game)) } satisfies rules.GearResponse);
    });

    app.post('/api/v1/runs/:game/:id', sends, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const game = param(request, 'game');
      const { tenantId, userId } = account;
      const run = isRun(game) || rounds.isRoundGame(game) ? await repo.runs.get(param(request, 'id'), userId) : null;
      // A run dealt before the game was switched off still counts: it was open when they pressed Play.
      if (!run || run.game !== game || run.tenantId !== tenantId) return fail(reply, request, 404, 'NOT_FOUND', 'No such run.');
      const shut = await refusedFor(game, userId);
      if (shut) return fail(reply, request, 403, 'FORBIDDEN', ADULTS_ONLY, { reason: shut });
      if (run.finished) return fail(reply, request, 409, 'CONFLICT', 'That run has been counted.');
      const now = platform.now();
      if (run.kind === 'round') {
        const judged = await rules.judgeGently(ROUND_RULES[game as rounds.RoundGame], { seed: run.seed, version: run.version, beganMs: run.beganAt.getTime(), rung: null }, body(request)['log'], now.getTime(), () => breathe());
        if ('refused' in judged) return fail(reply, request, 422, 'VALIDATION_ERROR', REFUSED[judged.refused], { reason: judged.refused });
        if (!(await repo.runs.finish({ id: run.id, userId, score: judged.score, ticks: judged.ticks, log: judged.log, cleared: null, day: today(tenantId), now }))) return fail(reply, request, 409, 'CONFLICT', 'That run has been counted.');
        // It counts as having played that day and nothing else: no board, no coins, no try at a score made in the whole game.
        await recordPlay(platform, { tenantId, userId, gameId: game, instanceId: game, key: `run:${run.id}`, score: 1, at: now });
        onPlay({ tenantId, userId }, game);
        const before = await repo.runs.bestRound(userId, game, run.version, run.id);
        const round = await roundDone(platform, run, userId, judged.score, now);
        noStore(reply);
        return reply.send({ score: judged.score, before, place: null, of: 0, round } satisfies rules.RunDone);
      }
      const played = RUN_RULES[game] as Rules;
      const { shop } = played;
      const kitRun = shop !== undefined && run.kind === 'kit';
      const judged = await rules.judgeGently(played, {
        seed: run.seed, version: run.version, beganMs: run.beganAt.getTime(), rung: run.rung,
        ...(kitRun ? { kit: rules.readKit(shop, run.kit) } : {}), ...(played.daily ? { day: contracts.localDay(run.beganAt, campusZone(tenantId)) } : {}),
      }, body(request)['log'], now.getTime(), () => breathe());
      if ('refused' in judged) return fail(reply, request, 422, 'VALIDATION_ERROR', REFUSED[judged.refused], { reason: judged.refused });
      // What the day itself decides, the campus's one run or the rule it is played by, stays on the day it was dealt: after
      // midnight everybody else has another, and a cook beaten on the last night of a month is that month's.
      const day = (shop && !kitRun) || played.daily ? contracts.localDay(run.beganAt, campusZone(tenantId)) : today(tenantId);
      const credit = kitRun ? { game, earned: shop.earned(judged.state), reach: shop.reach(judged.state) } : null;
      const cleared = played.cleared?.(judged.state) ?? null;
      if (!(await repo.runs.finish({ id: run.id, userId, score: judged.score, ticks: judged.ticks, log: judged.log, cleared, day, now, ...(credit ? { credit } : {}) }))) return fail(reply, request, 409, 'CONFLICT', 'That run has been counted.');

      await recordPlay(platform, { tenantId, userId, gameId: game, instanceId: game, key: `run:${run.id}`, score: 1, at: now });
      if (credit && shop) {
        // Nobody else started level with it, so it is ranked nowhere and leaves nobody a score to beat.
        onPlay({ tenantId, userId }, game);
        noStore(reply);
        return reply.send({ score: judged.score, before: null, place: null, of: 0, earned: credit.earned, gear: gearOf(shop, await repo.runs.gear(userId, game)) } satisfies rules.RunDone);
      }
      const before = await repo.runs.best(userId, game, run.version, day, run.id);
      // What others are left to beat is the best of the day: a poor run after a good one decides tries and leaves the good one up.
      await scored(platform, { tenantId, userId, game, about: run.id, score: judged.score, min: Math.max(1, before.today ?? 1), play: STORY[game]?.(judged.state) ?? {}, began: run.beganAt, expiresAt: new Date(now.getTime() + moments.DUEL_DAYS * DAY_MS), now });
      onPlay({ tenantId, userId }, game);

      const ranked = await standing(platform, game, tenantId, day);
      noStore(reply);
      return reply.send({ score: judged.score, before: before.ever, place: ranked.find((r) => r.id === userId)?.rank ?? null, of: ranked.length, ...(cleared === null ? {} : { cleared }) } satisfies rules.RunDone);
    });
  };
}
