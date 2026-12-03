// apps/api — what a game tells the platform when a player plays. This one call is the whole
// interface a game needs to appear on profiles, guild scores and scoreboards: make it after the
// game's own rules have accepted the move, once per move.
//
// Everything that follows a play is best-effort and safe to repeat. A failure here is logged and
// never undoes or fails the move itself, which the game has already committed.
import { qualifyInvites } from './invites.js';
import type { Platform } from './platform.js';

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

/** Seasons joined and the day's score: what profiles, guild scores and scoreboards read. */
const countIt: FollowUp = (platform, play) =>
  platform.repo.progress.played({ tenantId: play.tenantId, userId: play.userId, gameId: play.gameId, instanceId: play.instanceId, score: play.score, now: play.at });

/** In order. Add a step here when a system needs to hear about plays. Invites read what `countIt` wrote. */
const FOLLOW_UPS: readonly FollowUp[] = [countIt, qualifyInvites];

export async function recordPlay(platform: Platform, play: Play): Promise<void> {
  for (const step of FOLLOW_UPS) {
    try {
      await step(platform, play);
    } catch (err) {
      platform.warn('a follow-up to a play failed', err);
    }
  }
}
