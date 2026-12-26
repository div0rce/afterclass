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
import { feed as news, moments, platform as contracts, quick as rules } from '@quad/core';
import type { Platform } from './platform.js';
import { noteFeed } from './feed-events.js';
import { endMoments, offerMoment } from './moments.js';
import { body, fail, noStore, requireAccount, toCard } from './http.js';
import { asReel } from './reel.js';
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

/** How one locked hand went. `full`: every hand for today is used. `gone`: the named hand can no longer be met. */
export type Locked =
  | { readonly state: 'full' }
  | { readonly state: 'gone' }
  | { readonly state: 'waiting'; readonly left: number }
  | { readonly state: 'played'; readonly theirs: rules.Hand; readonly opponentId: string; readonly score: rules.Score; readonly left: number };

/** A quick-match streak is a moment for this long after the win that made it (docs/MOMENTS.md §5.2). */
const STREAK_DAYS = 3;
/** Matches read to count a streak: more wins in a row than this are told as this many. */
const STREAK_LOOK = 50;
/** Times one follow-up reads a run again before it leaves it to the next. */
const STREAK_LOOKS = 5;

/**
 * What a judged match leaves behind for the next player (docs/MOMENTS.md §5.2): a player on a run of
 * wins is a hand to meet, "End @ana's 4-win streak", for as long as the run stands and that hand is
 * the one others meet. A run that broke takes its moment with it.
 *
 * Two matches against one player can be followed up at once, and the one that read the run before it
 * broke must not be the last word. So a run is read again after it is written, until what was written
 * is what stands: whichever follow-up writes last has read every match before its last look.
 */
async function streakMoments(platform: Platform, tenantId: string, userIds: readonly string[], now: Date): Promise<void> {
  for (const userId of userIds) {
    const read = async (): Promise<{ streak: number; hand: string | null }> => {
      const streak = moments.winStreak(await platform.repo.moments.quickOutcomes(userId, STREAK_LOOK));
      return streak >= moments.STREAK_MIN ? { streak, hand: await platform.repo.moments.newestHand(userId) } : { streak: 0, hand: null };
    };
    let run = await read();
    for (let look = 0; look < STREAK_LOOKS; look++) {
      const { streak, hand } = run;
      await endMoments(platform, { tenantId, game: 'quick', type: 'ghost', ownerUserId: userId, ...(hand ? { keepAbout: hand } : {}), now });
      if (hand) await offerMoment(platform, { tenantId, game: 'quick', type: 'ghost', ownerId: userId, about: hand, facts: { streak }, play: {}, expiresAt: new Date(now.getTime() + STREAK_DAYS * DAY_MS) }, now);
      run = await read();
      if (run.streak === streak && run.hand === hand) break;
    }
  }
}

/**
 * Lock a hand and judge it: against the newest stored hand of another real player, or against the
 * one hand `targetPlayId` names (a moment's). Everything a match leaves behind is written here, so
 * a hand locked from a moment is the same match as one locked from a quick-match card.
 */
export async function lockHand(platform: Platform, input: { tenantId: string; userId: string; moves: rules.Hand; targetPlayId?: string }): Promise<Locked> {
  const { repo } = platform;
  const { tenantId, userId, moves } = input;
  const perDay = quickPerDay(platform);
  const now = platform.now();
  const day = contracts.localDay(now, campusZone(tenantId));
  const locked = await repo.quick.lock({
    tenantId, userId, day, moves: rules.packHand(moves), perDay, now,
    judge: (stored) => {
      const theirs = rules.unpackHand(stored);
      return theirs ? rules.judge(moves, theirs).outcome : null;
    },
    ...(input.targetPlayId !== undefined ? { targetPlayId: input.targetPlayId } : {}),
  });
  if (locked === null) return { state: 'full' };
  if (locked === 'gone') return { state: 'gone' };
  const left = rules.handsLeft(perDay, locked.playedToday);
  const counted = !(await repo.accounts.isSynthetic(userId));
  const count = (key: string): Promise<unknown> => (counted ? repo.growth.count(day, tenantId, QUICK_METRIC, key).catch((err: unknown) => platform.warn('a quick match counter failed', err)) : Promise.resolve());
  const theirs = locked.match ? rules.unpackHand(locked.match.defenderMoves) : null;
  if (!locked.match || !theirs) {
    await count('waiting');
    // A new hand is now the one others meet: a streak's moment moves to it.
    await streakMoments(platform, tenantId, [userId], now).catch((err: unknown) => platform.warn('a quick match moment was not made', err));
    return { state: 'waiting', left };
  }
  const score = rules.judge(moves, theirs);
  if (score.outcome !== 'drew') {
    const [winner, loser] = score.outcome === 'won' ? [userId, locked.match.defenderUserId] : [locked.match.defenderUserId, userId];
    await noteFeed(platform, { tenantId, kind: 'quick.won', actorUserId: winner, subjectUserId: loser, ref: news.quickRef(day, locked.match.id), at: now });
  }
  await count('played');
  await streakMoments(platform, tenantId, [userId, locked.match.defenderUserId], now).catch((err: unknown) => platform.warn('a quick match moment was not made', err));
  return { state: 'played', theirs, opponentId: locked.match.defenderUserId, score, left };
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
      if (quickPerDay(platform) <= 0) return fail(reply, request, 404, 'NOT_FOUND', "Quick matches aren't on yet.");
      const { moves } = body(request);
      if (!rules.isHand(moves)) return fail(reply, request, 422, 'VALIDATION_ERROR', `A hand is ${rules.HAND} throws: rock, paper or scissors.`);
      const locked = await lockHand(platform, { tenantId: account.tenantId, userId: account.userId, moves });
      if (locked.state === 'full' || locked.state === 'gone') return fail(reply, request, 409, 'CONFLICT', "That's every hand for today.");
      noStore(reply);
      // The app is sent the words of it too (docs/FEED.md §12).
      const told = (result: rules.QuickResponse): rules.QuickResponse & { told?: news.Told } => (asReel(request) ? { ...result, told: news.matchTold(result) } : result);
      const row = locked.state === 'played' ? (await repo.accounts.cards([locked.opponentId])).get(locked.opponentId) : undefined;
      if (locked.state === 'waiting' || !row) return reply.send(told({ state: 'waiting', mine: moves, left: locked.left }));
      // By handle only, as everything the feed shows (ADR-0030).
      return reply.send(told({ state: 'played', mine: moves, theirs: locked.theirs, opponent: toCard({ ...row, displayName: null }), score: locked.score, left: locked.left }));
    });
  };
}
