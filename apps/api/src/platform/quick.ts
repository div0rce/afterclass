// apps/api — the quick match (docs/FEED.md §7.6): rock paper scissors played in a feed card.
//
//   GET  /api/v1/quick                               whether it is on, and the hands left today.
//   POST /api/v1/quick   { moves: [three throws] }   lock a hand; the answer is how it went.
//
// The hand is judged against the stored hand of another real player of the campus. When no hand is
// there to meet, the answer is `waiting`: the hand is stored, and the next player who locks one meets
// it. A match that someone won is news on the feed, which is how a waiting player hears. No tickets
// are paid for a quick match and nothing is staked.
import type { FastifyPluginAsync } from 'fastify';
import { feed as news, platform as contracts, quick as rules } from '@quad/core';
import type { Platform } from './platform.js';
import { noteFeed } from './feed-events.js';
import { body, fail, noStore, requireAccount, toCard } from './http.js';
import { campusZone } from './streaks.js';

const DAY_MS = 86_400_000;
/** The counter the Feb 15 read uses (docs/ANALYTICS.md §13.1): hands locked, per campus day. */
export const QUICK_METRIC = 'quick';

/** Hands a player may lock in a campus day. Zero: the quick match is off. */
export const quickPerDay = (platform: Platform): number => platform.rewards.quick.perDay;

/** The timed pass: hands and matches older than KEEP_DAYS are deleted. */
export async function sweepQuick(platform: Platform): Promise<void> {
  await platform.repo.quick.sweep(new Date(platform.now().getTime() - rules.KEEP_DAYS * DAY_MS));
}

export function makeQuickRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('quick-read', 120, 60) };
  const write = { preHandler: platform.limit('quick', 30, 60) };

  return async (app) => {
    app.get('/api/v1/quick', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const perDay = quickPerDay(platform);
      const played = perDay > 0 ? await repo.quick.playedOn(account.userId, contracts.localDay(platform.now(), campusZone(account.tenantId))) : 0;
      noStore(reply);
      return reply.send({ open: perDay > 0, left: perDay > 0 ? rules.handsLeft(perDay, played) : 0 } satisfies rules.QuickHome);
    });

    app.post('/api/v1/quick', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const perDay = quickPerDay(platform);
      if (perDay <= 0) return fail(reply, request, 404, 'NOT_FOUND', "Quick matches aren't on yet.");
      const { moves } = body(request);
      if (!rules.isHand(moves)) return fail(reply, request, 422, 'VALIDATION_ERROR', `A hand is ${rules.HAND} throws: rock, paper or scissors.`);
      const { tenantId, userId } = account;
      const now = platform.now();
      const day = contracts.localDay(now, campusZone(tenantId));

      const locked = await repo.quick.lock({
        tenantId, userId, day, moves: rules.packHand(moves), perDay, now,
        judge: (stored) => {
          const theirs = rules.unpackHand(stored);
          return theirs ? rules.judge(moves, theirs).outcome : null;
        },
      });
      if (!locked) return fail(reply, request, 409, 'CONFLICT', "That's every hand for today.");
      const left = rules.handsLeft(perDay, locked.playedToday);
      const counted = !(await repo.accounts.isSynthetic(userId));
      const count = (key: string): Promise<unknown> => (counted ? repo.growth.count(day, tenantId, QUICK_METRIC, key).catch((err: unknown) => platform.warn('a quick match counter failed', err)) : Promise.resolve());

      noStore(reply);
      const theirs = locked.match ? rules.unpackHand(locked.match.defenderMoves) : null;
      const row = locked.match ? (await repo.accounts.cards([locked.match.defenderUserId])).get(locked.match.defenderUserId) : undefined;
      if (!locked.match || !theirs || !row) {
        await count('waiting');
        return reply.send({ state: 'waiting', mine: moves, left } satisfies rules.QuickResponse);
      }
      const score = rules.judge(moves, theirs);
      if (score.outcome !== 'drew') {
        const [winner, loser] = score.outcome === 'won' ? [userId, locked.match.defenderUserId] : [locked.match.defenderUserId, userId];
        await noteFeed(platform, { tenantId, kind: 'quick.won', actorUserId: winner, subjectUserId: loser, ref: news.quickRef(day, locked.match.id), at: now });
      }
      await count('played');
      // By handle only, as everything the feed shows (ADR-0030).
      return reply.send({ state: 'played', mine: moves, theirs, opponent: toCard({ ...row, displayName: null }), score, left } satisfies rules.QuickResponse);
    });
  };
}
