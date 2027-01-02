// apps/api — achievements: the list, the check that unlocks them, and the page's data.
//
// An achievement is data: one number from a player's real activity (`stat`) and how much of it is
// needed (`need`). To add one, add a line here; if nothing already counts what it asks for, add
// that number to `PlayerStats` in @quad/db. The check never trusts a client: it reads the numbers
// from the database, and the (player, achievement) primary key lets each unlock happen once.
import type { FastifyPluginAsync } from 'fastify';
import type { art, platform as contracts } from '@quad/core';
import type { PlayerStats } from '@quad/db';
import type { Platform } from './platform.js';
import { noStore, requireAccount } from './http.js';

export const ACHIEVEMENT_GROUPS = [
  { id: 'quad', name: 'Quad' },
  { id: 'social', name: 'Friends and crews' },
  { id: 'invites', name: 'Invites' },
  { id: 'shop', name: 'Shop and locker' },
  { id: 'events', name: 'Events' },
  { id: 'squirrels', name: 'Squirrels' },
  { id: 'platform', name: 'Afterclass' },
] as const;

export interface Achievement {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly group: (typeof ACHIEVEMENT_GROUPS)[number]['id'];
  /** Tickets paid once, when it unlocks. */
  readonly tickets: number;
  /** What it is worth on the achievement points board, the one score that spans games. */
  readonly points: number;
  /** A catalog item granted with it. */
  readonly itemId?: string;
  /** Shown only as "Secret" until the player unlocks it. */
  readonly secret?: true;
  /** The number it is judged on. A yes/no stat counts as 0 or 1. */
  readonly stat: keyof PlayerStats;
  readonly need: number;
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'quad.first-pixel', group: 'quad', name: 'First pixel', description: 'Place your first pixel in Quad.', stat: 'placements', need: 1, tickets: 25, points: 5, itemId: 'col_first_pixel' },
  { id: 'quad.ten', group: 'quad', name: 'Getting the hang of it', description: 'Place 10 pixels.', stat: 'placements', need: 10, tickets: 25, points: 5 },
  { id: 'quad.hundred', group: 'quad', name: 'Hundred club', description: 'Place 100 pixels.', stat: 'placements', need: 100, tickets: 100, points: 20 },
  { id: 'quad.thousand', group: 'quad', name: 'Thousand strong', description: 'Place 1,000 pixels.', stat: 'placements', need: 1000, tickets: 500, points: 100 },
  { id: 'quad.streak3', group: 'quad', name: 'Three in a row', description: 'Place a pixel three days in a row.', stat: 'quadStreak', need: 3, tickets: 50, points: 10 },
  { id: 'quad.streak7', group: 'quad', name: 'Full week', description: 'Place a pixel seven days in a row.', stat: 'quadStreak', need: 7, tickets: 200, points: 40, itemId: 'col_week_one' },
  { id: 'quad.days10', group: 'quad', name: 'Regular', description: 'Play Quad on 10 different days.', stat: 'quadDays', need: 10, tickets: 100, points: 20 },
  { id: 'quad.standing25', group: 'quad', name: 'Holding ground', description: 'Have 25 of your pixels standing at once.', stat: 'surviving', need: 25, tickets: 75, points: 15 },
  { id: 'quad.landlord', group: 'quad', name: 'Landlord', description: 'Have 100 of your pixels standing at once.', stat: 'surviving', need: 100, tickets: 250, points: 50, secret: true },
  { id: 'quad.pioneer', group: 'quad', name: 'Original Quad', description: 'You placed a pixel on the very first canvas.', stat: 'pioneer', need: 1, tickets: 100, points: 25, itemId: 'col_original_quad' },

  { id: 'social.first-friend', group: 'social', name: 'Plus one', description: 'Make your first friend.', stat: 'friends', need: 1, tickets: 25, points: 5 },
  { id: 'social.five-friends', group: 'social', name: 'Study group', description: 'Have five friends.', stat: 'friends', need: 5, tickets: 100, points: 20 },
  { id: 'guild.join', group: 'social', name: 'Signed up', description: 'Join a crew.', stat: 'inGuild', need: 1, tickets: 50, points: 10 },
  { id: 'guild.own', group: 'social', name: 'Crew master', description: 'Lead a crew as its owner.', stat: 'guildOwner', need: 1, tickets: 100, points: 20 },
  { id: 'guild.ten', group: 'social', name: 'Full table', description: 'Be in a crew of ten or more.', stat: 'guildSize', need: 10, tickets: 150, points: 30 },

  { id: 'invite.one', group: 'invites', name: 'Word of mouth', description: 'Invite someone who becomes a player.', stat: 'referrals', need: 1, tickets: 50, points: 10 },
  { id: 'invite.three', group: 'invites', name: 'Recruiter', description: 'Invite three people who become players.', stat: 'referrals', need: 3, tickets: 150, points: 30 },
  { id: 'invite.ten', group: 'invites', name: 'Campus legend', description: 'Invite ten people who become players.', stat: 'referrals', need: 10, tickets: 500, points: 100 },
  { id: 'invite.game', group: 'invites', name: 'Bring a crowd', description: 'Bring three players into a game with your invite.', stat: 'gameInvites', need: 3, tickets: 100, points: 20 },

  { id: 'shop.first-buy', group: 'shop', name: 'Treat yourself', description: 'Buy your first item.', stat: 'purchases', need: 1, tickets: 25, points: 5 },
  { id: 'shop.collector', group: 'shop', name: 'Collector', description: 'Own 10 items.', stat: 'itemsOwned', need: 10, tickets: 100, points: 20 },
  { id: 'shop.published', group: 'shop', name: 'On the shelf', description: 'Get an item you made published in the workshop.', stat: 'itemsPublished', need: 1, tickets: 150, points: 30 },

  { id: 'event.enter', group: 'events', name: 'In the bracket', description: 'Enter an event.', stat: 'eventsEntered', need: 1, tickets: 50, points: 10 },
  { id: 'event.win', group: 'events', name: 'Champion', description: 'Win an event.', stat: 'eventWins', need: 1, tickets: 300, points: 60 },

  // The ratings are the lobbies' own (packages/core/src/duel: TIERS); achievements.test.ts holds them equal.
  { id: 'squirrels.junior', group: 'squirrels', name: 'Bronze acorn', description: 'Reach the Junior lobby in Squirrels.', stat: 'squirrelsPeak', need: 1250, tickets: 75, points: 15, itemId: 'col_acorn_bronze' },
  { id: 'squirrels.senior', group: 'squirrels', name: 'Silver acorn', description: 'Reach the Senior lobby in Squirrels.', stat: 'squirrelsPeak', need: 1400, tickets: 150, points: 30, itemId: 'col_acorn_silver' },
  { id: 'squirrels.super', group: 'squirrels', name: 'Gold acorn', description: 'Reach the Super Senior lobby in Squirrels.', stat: 'squirrelsPeak', need: 1600, tickets: 300, points: 60, itemId: 'col_acorn_gold' },

  { id: 'platform.setup', group: 'platform', name: 'All set', description: 'Finish setting up your account.', stat: 'onboarded', need: 1, tickets: 25, points: 5 },
  { id: 'platform.tutorial', group: 'platform', name: 'Quick study', description: 'Finish a tutorial.', stat: 'tutorials', need: 1, tickets: 25, points: 5 },
  { id: 'platform.two-games', group: 'platform', name: 'Double major', description: 'Play two different games.', stat: 'gamesPlayed', need: 2, tickets: 75, points: 15 },
  { id: 'platform.five-games', group: 'platform', name: 'Overachiever', description: 'Play five different games.', stat: 'gamesPlayed', need: 5, tickets: 250, points: 50 },
  { id: 'platform.tickets-1k', group: 'platform', name: 'Pocket money', description: 'Earn 1,000 tickets in total.', stat: 'lifetimeTickets', need: 1000, tickets: 50, points: 10 },
  { id: 'platform.tickets-10k', group: 'platform', name: 'High roller', description: 'Earn 10,000 tickets in total.', stat: 'lifetimeTickets', need: 10000, tickets: 300, points: 60 },
];

/** What each achievement adds to the points board, by id. */
export const ACHIEVEMENT_POINTS: ReadonlyMap<string, number> = new Map(ACHIEVEMENTS.map((a) => [a.id, a.points]));

/** How far a player is toward one achievement. Unlocked when `have >= need`. */
export function progressOf(a: Achievement, stats: PlayerStats): { have: number; need: number } {
  return { have: Math.min(Number(stats[a.stat]), a.need), need: a.need };
}

/** Counts, points and the newest few of what a player holds: the block a profile shows. */
export function achievementSummary(unlocked: ReadonlyMap<string, Date>): NonNullable<contracts.PlayerProfile['achievements']> {
  const held = ACHIEVEMENTS.flatMap((a) => {
    const at = unlocked.get(a.id);
    return at ? [{ a, at }] : [];
  });
  return {
    unlocked: held.length,
    total: ACHIEVEMENTS.length,
    points: held.reduce((sum, h) => sum + h.a.points, 0),
    recent: held
      .sort((x, y) => y.at.getTime() - x.at.getTime() || (x.a.id < y.a.id ? -1 : 1))
      .slice(0, 6)
      .map((h) => ({ id: h.a.id, name: h.a.name, at: h.at.toISOString() })),
  };
}

/** Unlocking pays tickets and items, which can earn the next one; this many re-reads, then the next check takes over. */
const MAX_PASSES = 3;

/** Unlock everything the player has earned and not yet been given. Returns what they hold after. */
async function settle(platform: Platform, tenantId: string, userId: string): Promise<{ stats: PlayerStats; unlocked: ReadonlyMap<string, Date> }> {
  const { progress } = platform.repo;
  // A load-test account never unlocks anything (docs/TESTING.md "Synthetic accounts").
  const synthetic = await platform.repo.accounts.isSynthetic(userId);
  for (let pass = 1; ; pass++) {
    const [stats, unlocked] = await Promise.all([progress.stats(tenantId, userId), progress.unlocked(userId)]);
    const earned = synthetic ? [] : ACHIEVEMENTS.filter((a) => !unlocked.has(a.id) && Number(stats[a.stat]) >= a.need);
    if (earned.length === 0 || pass > MAX_PASSES) {
      // Reward items that were not in the catalog when their achievement unlocked.
      await progress.grantOwed(userId, ACHIEVEMENTS.flatMap((a) => (a.itemId && unlocked.has(a.id) ? [{ achievementId: a.id, itemId: a.itemId }] : [])));
      return { stats, unlocked };
    }
    for (const a of earned) {
      await progress.unlock({ userId, achievementId: a.id, name: a.name, tickets: a.tickets, ...(a.itemId ? { itemId: a.itemId } : {}) });
    }
  }
}

/**
 * Give a player what they have earned. Call it after anything that moves a number in `PlayerStats`.
 * Best-effort: a failure is logged and never fails the action that triggered it.
 */
export async function checkAchievements(platform: Platform, tenantId: string, userId: string): Promise<void> {
  try {
    await settle(platform, tenantId, userId);
  } catch (err) {
    platform.warn('an achievement check failed', err);
  }
}

/** Every number some achievement asks for. */
const NEEDS: readonly number[] = [...new Set(ACHIEVEMENTS.map((a) => a.need))];

/**
 * After a play, is a full check (about twenty queries) worth running? Yes when it is the player's
 * first play of the UTC day in that game (streaks, days played, games played), when their lifetime
 * score in the game crossed a number some achievement asks for, and on every tenth point, which
 * picks up the numbers a play moves without a threshold of its own here (pixels standing, tickets
 * earned). Anything missed in between is settled when the player opens their achievements.
 */
export function playCouldUnlock(score: number, tally: { readonly today: number; readonly total: number }): boolean {
  const before = tally.total - score;
  return tally.today <= score || NEEDS.some((n) => before < n && n <= tally.total) || Math.floor(before / 10) < Math.floor(tally.total / 10);
}

export function makeAchievementRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('achievements', 60, 60) };

  return async (app) => {
    app.get('/api/v1/achievements', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      // Settling here means a full progress bar is never still locked, whatever trigger was missed.
      const { stats, unlocked } = await settle(platform, account.tenantId, account.userId);
      const [holders, players, items] = await Promise.all([
        repo.progress.unlockCounts(account.tenantId),
        repo.progress.activePlayers(account.tenantId),
        Promise.all(ACHIEVEMENTS.flatMap((a) => (a.itemId ? [repo.economy.getItem(a.itemId)] : []))),
      ]);
      let secrets = 0;
      const achievements = ACHIEVEMENTS.map((a): contracts.AchievementEntry => {
        const at = unlocked.get(a.id);
        if (a.secret && !at) return { id: `secret-${++secrets}`, group: a.group, name: 'Secret', secret: true };
        const item = a.itemId ? items.find((i) => i?.id === a.itemId) : undefined;
        return {
          id: a.id,
          group: a.group,
          name: a.name,
          ...(a.secret ? { secret: true as const } : {}),
          description: a.description,
          tickets: a.tickets,
          points: a.points,
          ...(a.itemId ? { item: { id: a.itemId, ...(item ? { name: item.name, art: item.art as art.ItemArt } : {}) } } : {}),
          ...(at ? { unlockedAt: at.toISOString() } : { progress: progressOf(a, stats) }),
          holders: holders.get(a.id) ?? 0,
        };
      });
      const summary = achievementSummary(unlocked);
      const response: contracts.AchievementsResponse = {
        groups: ACHIEVEMENT_GROUPS,
        achievements,
        unlocked: summary.unlocked,
        total: summary.total,
        points: summary.points,
        // The caller is an active player, so this is at least one.
        players: Math.max(1, players),
      };
      noStore(reply);
      return reply.send(response);
    });
  };
}
