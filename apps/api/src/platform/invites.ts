// apps/api — invitations (docs/INVITES.md). An invite link is the inviter's code, alone
// (/r/CODE: "come to Afterclass") or with a game (/r/CODE/quad: "come play this with me"). The web
// app turns the link into the HttpOnly `ac_ref` cookie; everything after that is decided here.
//
//   a visitor   keeps the cookie until they sign in. The sign-in carries it (routes/auth.ts) and
//               `inviteSignIn` credits a new account to its inviter, and the game invite if any.
//   a player    already signed in: the first API request that presents the cookie records the game
//               invite before the request itself runs, and clears the cookie.
//
// The API reads the cookie itself rather than waiting for a page to call a claim endpoint: no game
// has to remember to do it, and a link followed on the way to a first move is on record before that
// move is. The cookie is only ever a claim about the player presenting it, checked against what the
// database knows; it cannot credit a play that already happened (see `qualifyGame` in @quad/db).
import { createHash } from 'node:crypto';
import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type art } from '@quad/core';
import { currentGame, platformOrigin } from '@quad/config';
import type { GameReward } from '@quad/db';
import type { SignInEvent } from '../auth/auth-service.js';
import { clearReferralCookie, REFERRAL_COOKIE } from '../auth/cookies.js';
import { cleanRef } from '../routes/auth.js';
import type { Platform } from './platform.js';
import type { Play } from './play.js';
import { checkAchievements } from './achievements.js';
import { cardsOf, fail, noStore, requireAccount } from './http.js';

/**
 * One value per person per university: the mailbox name before any "+tag", lowercased. A Rutgers
 * student is netid@rutgers.edu and netid@scarletmail.rutgers.edu at once and may add +anything; all
 * of those are one key. It is hashed so the table holds no second copy of the address, it is only
 * ever compared, and it is never returned or logged. The invites migration computes the same value
 * in SQL for accounts that already existed.
 */
export function identityKey(tenantId: string, email: string): string {
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf('@');
  const mailbox = (at < 0 ? address : address.slice(0, at)).split('+')[0] ?? '';
  return createHash('sha256').update(`${tenantId}:${mailbox}`).digest('hex');
}

/** The cookie's value, as the web proxy writes it: "CODE" or "CODE.game". */
export function parseRef(raw: unknown): { readonly code: string; readonly gameId: string | null } | null {
  const ref = cleanRef(raw);
  if (!ref) return null;
  const [code = '', gameId] = ref.split('.');
  return { code, gameId: gameId ?? null };
}

/**
 * What "Invite three friends. Unlock a reward." means in each game. A new game adds one entry: how
 * to find the season open right now (invites count per season), and the reward its own rules read
 * from `game_buffs` once a player reaches the goal.
 */
interface Campaign {
  /** The id of the season open at a university, or null between seasons. */
  readonly season: (deps: Pick<Platform, 'quad'>, tenantId: string) => Promise<string | null>;
  readonly reward: GameReward & { readonly label: string };
}

// A Map, not an object: the game id in a cookie is a stranger's text, and "constructor" is not a game.
export const CAMPAIGNS: ReadonlyMap<string, Campaign> = new Map<string, Campaign>([
  // Quad: a season is a canvas.
  ['quad', { season: async ({ quad }, tenantId) => (await quad.findCurrentCanvas(tenantId))?.id ?? null, reward: { kind: 'rally', value: 1, label: 'Rally' } }],
]);

type Deps = Pick<Platform, 'repo' | 'quad' | 'now'>;

/** A player followed an inviter's link to a game. Nothing is recorded when it cannot count. */
async function claimGame(deps: Deps, invited: { readonly userId: string; readonly tenantId: string }, inviterId: string, gameId: string): Promise<void> {
  const instanceId = await CAMPAIGNS.get(gameId)?.season(deps, invited.tenantId);
  if (!instanceId) return; // not a game with invites, or no season open to count toward
  await deps.repo.invites.claimGame({ inviterId, invitedId: invited.userId, gameId, instanceId, now: deps.now() });
}

/**
 * Runs at every sign-in, before the session exists: gives the account its defaults and its identity
 * key, then credits whoever's link brought it here. A code that does not exist, or belongs to a
 * player of another university, is ignored and the sign-in goes ahead.
 */
export function inviteSignIn(deps: Deps): (event: SignInEvent) => Promise<void> {
  return async (event) => {
    await deps.repo.accounts.ensureDefaults(event.userId);
    await deps.repo.invites.setIdentity(event.userId, identityKey(event.tenantId, event.email));
    // How a new account arrived, for the staff Growth report (docs/ANALYTICS.md §13).
    const tags = event.created ? contracts.decodeTags(event.src) : null;
    if (tags) await deps.repo.growth.setSource(event.userId, tags);
    const ref = parseRef(event.ref);
    const inviterId = ref ? await deps.repo.invites.inviterByCode(event.tenantId, ref.code) : null;
    if (!ref || !inviterId) return;
    // Only the sign-in that created an account can credit its inviter. A game invite is open to any
    // player who has not played this season; a new account arriving on a game link is both.
    if (event.created) await deps.repo.invites.claimPlatform({ inviterId, invitedId: event.userId, now: deps.now() });
    if (ref.gameId) await claimGame(deps, event, inviterId, ref.gameId);
  };
}

/** A follow-up to every reported play (play.ts): settle the invites that were waiting on it. */
export async function qualifyInvites(platform: Platform, play: Play): Promise<void> {
  const reward = CAMPAIGNS.get(play.gameId)?.reward;
  const inviters = await platform.repo.invites.qualify({
    tenantId: play.tenantId,
    userId: play.userId,
    gameId: play.gameId,
    instanceId: play.instanceId,
    now: play.at,
    rewards: { ...platform.rewards.referral, ambassador: platform.rewards.ambassador },
    ...(reward ? { reward } : {}),
  });
  // The play follow-up checks the player; an invite moves the inviter's numbers instead.
  for (const inviter of inviters) await checkAchievements(platform, play.tenantId, inviter);
}

const day = (at: Date): string => at.toISOString().slice(0, 10);

export function makeInviteRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const read = { preHandler: platform.limit('invites', 60, 60) };

  // On the root (fp), so the hook stands in front of every route of every game.
  return fp(
    async (app) => {
      app.addHook('onRequest', async (request, reply) => {
        const presented = request.cookies?.[REFERRAL_COOKIE];
        const account = request.account;
        if (!presented || !account) return; // a visitor keeps it until they sign in
        clearReferralCookie(reply, request); // one use, whatever it turns out to say
        const ref = parseRef(presented);
        if (!ref?.gameId) return; // a plain Afterclass link changes nothing for an existing account
        try {
          const inviterId = await repo.invites.inviterByCode(account.tenantId, ref.code);
          if (inviterId) await claimGame(platform, account, inviterId, ref.gameId);
        } catch (err) {
          platform.warn('an invite link could not be recorded', err); // never the player's problem
        }
      });

      app.get('/api/v1/invites', read, async (request, reply) => {
        const account = requireAccount(request, reply);
        if (!account) return reply;
        const me = await repo.accounts.get(account.userId);
        if (!me) return fail(reply, request, 404, 'NOT_FOUND', 'No such account.');
        const game = currentGame();
        const campaign = CAMPAIGNS.get(game.id);
        const instanceId = campaign ? await campaign.season(platform, account.tenantId) : null;
        const overview = await repo.invites.overview(account.userId, instanceId ? { gameId: game.id, instanceId } : null);
        const [cards, items] = await Promise.all([
          repo.accounts.cards(overview.people.map((p) => p.userId)),
          Promise.all(rewards.referral.milestones.map((m) => (m.itemId ? repo.economy.getItem(m.itemId) : null))),
        ]);
        // Links stand on the platform's own host, taken from configuration: never from the client.
        const link = `${platformOrigin(request.headers.host)}/r/${me.referralCode}`;
        const response: contracts.InvitesResponse = {
          links: { platform: link, ...(campaign ? { game: `${link}/${game.slug}` } : {}) },
          lifetime: { qualified: overview.qualified, waiting: overview.waiting, perFriend: rewards.referral.referrer, welcome: rewards.referral.referred },
          milestones: rewards.referral.milestones.map((m, index) => {
            const item = items[index];
            return {
              count: m.count,
              tickets: m.tickets,
              ...(item && item.status !== 'removed' ? { item: { id: item.id, name: item.name, kind: item.kind, art: item.art as art.ItemArt } } : {}),
              reached: overview.qualified >= m.count,
            };
          }),
          ...(campaign
            ? {
                game: {
                  gameId: game.id,
                  name: game.name,
                  open: instanceId !== null,
                  have: overview.season?.have ?? 0,
                  waiting: overview.season?.waiting ?? 0,
                  goal: rewards.referral.gameGoal,
                  unlocked: overview.season?.unlocked ?? false,
                  reward: { tickets: rewards.referral.gameTickets, label: campaign.reward.label },
                },
              }
            : {}),
          friends: cardsOf(overview.people, cards).map((p) => ({
            card: p.card,
            since: day(p.at),
            ...(p.lifetime ? { lifetime: p.lifetime } : {}),
            ...(p.season ? { season: p.season } : {}),
          })),
        };
        noStore(reply);
        return reply.send(response);
      });
    },
    { name: 'invites' },
  );
}
