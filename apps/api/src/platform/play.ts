// apps/api — what a game tells the platform when a player plays. This one call is the whole
// interface a game needs to appear on profiles, guild scores and scoreboards: make it after the
// game's own rules have accepted the move, once per move.
//
// Everything that follows a play is best-effort and safe to repeat. A failure here is logged and
// never undoes or fails the move itself, which the game has already committed.
import { platform as contracts } from '@quad/core';
import { campusOffers } from '@quad/config';
import { qualifyInvites } from './invites.js';
import type { Platform } from './platform.js';
import { checkAchievements, playCouldUnlock } from './achievements.js';
import type { RewardsConfig } from './rewards.js';
import { campusZone, trackStreak } from './streaks.js';

export interface Play {
  readonly tenantId: string;
  readonly userId: string;
  readonly gameId: string;
  /** The season of the game this belongs to (for Quad, the canvas). */
  readonly instanceId: string;
  /** Names this one move for good (Quad: canvas and sequence number), so a reward for it is paid once. */
  readonly key: string;
  /** Points this play adds to the player's day. Quad: 1 per pixel placed. */
  readonly score: number;
  readonly at: Date;
}

type FollowUp = (platform: Platform, play: Play) => Promise<void>;

/** The campus-clock day a play falls on: the day it counts toward DAU (docs/ANALYTICS.md §13.5). */
export const playDay = (play: Pick<Play, 'tenantId' | 'at'>): string => contracts.localDay(play.at, campusZone(play.tenantId));

/** Seasons joined, the day's score and the campus day played: what profiles, boards and DAU read. */
const countIt: FollowUp = (platform, play) =>
  platform.repo.progress.played({ tenantId: play.tenantId, userId: play.userId, gameId: play.gameId, instanceId: play.instanceId, score: play.score, now: play.at, localDay: playDay(play) });

/** The achievement check, on the plays that could unlock something (see `playCouldUnlock`). */
const checkIt: FollowUp = async (platform, play) => {
  const tally = await platform.repo.progress.playTotals(play.userId, play.gameId, play.at);
  if (playCouldUnlock(play.score, tally)) await checkAchievements(platform, play.tenantId, play.userId);
};

/** What a play pays in each game: the amounts come from the reward table. A game with no entry pays nothing. */
const PAY: Readonly<Record<string, { readonly amounts: (rewards: RewardsConfig) => RewardsConfig['quad']; readonly way: string; readonly memo: string; readonly first: string }>> = {
  quad: { amounts: (rewards) => rewards.quad, way: 'Place a pixel on Quad', memo: 'Placed a pixel on Quad', first: 'First pixel of the day on Quad' },
};

/** The ledger kinds of a game's play rewards. They share that game's daily cap. */
const playKinds = (gameId: string): readonly [string, string] => [`${gameId}.place`, `${gameId}.first_of_day`];

/**
 * Tickets for the move: so much per play, more for the first one of the UTC day, and never more than
 * the daily cap from both together. The move's own key names its entry and the day names the bonus,
 * so a repeat of either pays nothing. The day is the one the move was made on, whenever this runs.
 */
const payForPlay: FollowUp = async (platform, play) => {
  const pay = PAY[play.gameId];
  if (!pay) return;
  const { placement, firstOfDay, dailyCap } = pay.amounts(platform.rewards);
  const [place, first] = playKinds(play.gameId);
  const cap = { kinds: [place, first], limit: dailyCap };
  const entry = { userId: play.userId, refType: 'game', refId: play.gameId };
  const { apply } = platform.repo.economy;
  if (placement > 0) await apply({ ...entry, delta: placement, kind: place, idempotencyKey: `play:${play.key}`, memo: pay.memo }, cap, play.at);
  if (firstOfDay > 0) await apply({ ...entry, delta: firstOfDay, kind: first, idempotencyKey: `first:${play.gameId}:${play.at.toISOString().slice(0, 10)}`, memo: pay.first }, cap, play.at);
};

/** What the wallet says about earning by playing: the ways and their amounts, and the day's limit. */
export function earnByPlaying(rewards: RewardsConfig): { readonly ways: readonly contracts.EarnWay[]; readonly kinds: readonly string[]; readonly cap: number } {
  const ways: contracts.EarnWay[] = [];
  const kinds: string[] = [];
  let cap = 0;
  for (const [gameId, pay] of Object.entries(PAY)) {
    const { placement, firstOfDay, dailyCap } = pay.amounts(rewards);
    const [place, first] = playKinds(gameId);
    kinds.push(place, first);
    // ponytail: one cap for the day because one game pays; when a second does, report each game's on its own.
    cap += dailyCap;
    ways.push({ id: place, label: pay.way, tickets: placement }, { id: first, label: pay.first, tickets: firstOfDay });
  }
  return { ways: ways.filter((w) => w.tickets > 0), kinds, cap };
}

/** In order. Add a step here when a system needs to hear about plays. Invites read what `countIt` wrote; keep `checkIt` last: it judges what the earlier steps wrote. */
const FOLLOW_UPS: readonly FollowUp[] = [countIt, payForPlay, trackStreak, qualifyInvites, checkIt];

export async function recordPlay(platform: Platform, play: Play): Promise<void> {
  // A campus that does not list the game earns nothing from it and puts nothing on its boards.
  if (!campusOffers(play.tenantId, play.gameId)) return platform.warn('a play of a game this campus does not offer', new Error(`${play.tenantId}/${play.gameId}`));
  // A load-test account's play lands on the canvas and nowhere else: no score, tickets, invite
  // credit or achievement (docs/TESTING.md "Synthetic accounts").
  try {
    if (await platform.repo.accounts.isSynthetic(play.userId)) return;
  } catch (err) {
    return platform.warn('a follow-up to a play failed', err);
  }
  for (const step of FOLLOW_UPS) {
    try {
      await step(platform, play);
    } catch (err) {
      platform.warn('a follow-up to a play failed', err);
    }
  }
}
