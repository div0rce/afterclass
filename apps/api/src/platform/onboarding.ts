// apps/api — first run and tutorials: things a player does once and is paid for once.
//
//   GET  /api/v1/account/onboarding            what first run offers: its reward, the starter avatars
//   POST /api/v1/account/onboarding/avatar     start with one of the free avatars
//   POST /api/v1/account/onboarding/complete   finished: mark it, pay once, say where to go (needs a verified phone where texts
//                                              work, and a graduation year and an age answer, saved through PATCH /api/v1/account)
//   GET  /api/v1/tutorials/:gameId             the game's current tutorial, and whether it is done
//   POST /api/v1/tutorials/:gameId/complete    done: recorded and paid once per game and version
//
// "Once" is never a check-then-pay here: each payment has its own ledger key, so a second tab, a
// retry or ten requests at the same instant all land on the same entry.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type art, type domain } from '@quad/core';
import { GAMES, currentGame, platformOrigin, platformRootFor, safeReturnUrl } from '@quad/config';
import type { Platform } from './platform.js';
import { body, fail, noStore, param, requireAccount } from './http.js';
import { checkAchievements } from './achievements.js';

/**
 * Each game's current tutorial version, from its registry entry (`GameSeed.tutorialVersion`, shared
 * with the game's own page). A Map because the game id comes from the URL.
 */
export const TUTORIALS: ReadonlyMap<string, number> = new Map(GAMES.flatMap((g) => (g.tutorialVersion ? [[g.id, g.tutorialVersion] as const] : [])));
/** One tutorial per game so far; the table has room for more. */
const TUTORIAL_ID = 'main';
const STARTERS_MAX = 8;

/**
 * The free avatars in the catalog: what a new player may start with.
 * ponytail: reads the whole shop to pick them out. Filter in the query once the catalog is large.
 */
async function starters(platform: Platform, account: domain.Account) {
  const shop = await platform.repo.economy.listShop(account.tenantId, account.userId, platform.now());
  return shop.filter((item) => item.kind === 'avatar' && item.price === 0).slice(0, STARTERS_MAX);
}

/** Where a player with nowhere else to be starts: the current game. */
function frontDoor(host: string | undefined): string {
  // A university host outside the platform is the game itself.
  return platformRootFor(host) ? `${platformOrigin(host, currentGame().slug)}/` : '/';
}

export function makeOnboardingRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const write = { preHandler: platform.limit('onboarding', 30, 60) };

  return async (app) => {
    app.get('/api/v1/account/onboarding', async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const response: contracts.OnboardingResponse = {
        reward: rewards.onboarding,
        starters: (await starters(platform, account)).map((item) => ({ id: item.id, name: item.name, art: item.art as art.ItemArt })),
        years: contracts.graduationYears(platform.now()),
      };
      noStore(reply);
      return reply.send(response);
    });

    app.post('/api/v1/account/onboarding/avatar', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const itemId = body(request)['itemId'];
      // Only a starter can be taken here; everything else in the catalog is the shop's business.
      if (typeof itemId !== 'string' || !(await starters(platform, account)).some((item) => item.id === itemId)) {
        return fail(reply, request, 404, 'NOT_FOUND', 'That is not a starter avatar.');
      }
      await repo.economy.grant(account.userId, itemId, 'grant'); // the locker reads this as a gift
      await repo.economy.equip(account.userId, itemId, 'avatar');
      return reply.send({ status: 'equipped' });
    });

    app.post('/api/v1/account/onboarding/complete', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      // First run cannot end on the name the account was created with: nobody picked it.
      if (await repo.accounts.nameless(account.userId)) {
        return fail(reply, request, 409, 'CONFLICT', 'Pick your name to finish setting up.', { reason: contracts.NAME_REQUIRED });
      }
      // An account needs its own verified phone number before first run can end. Where no text
      // provider is configured no code can be sent, so there the rule cannot apply.
      const phone = await platform.texts.preferences(account.userId);
      if (phone.available && !phone.phone.verified) {
        return fail(reply, request, 409, 'CONFLICT', 'Verify your phone number to finish setting up.', { reason: 'phone_required' });
      }
      // First run asks two things every account answers: graduation year and 18 or older
      // (docs/PROFILES.md "Details"). An account that finished first run before they were asked is let through.
      const row = await repo.accounts.get(account.userId);
      if (row && !row.onboarded && (row.graduationYear === null || row.age === null)) {
        return fail(reply, request, 409, 'CONFLICT', 'Pick your graduation year and say if you are 18 or older to finish setting up.', { reason: 'details_required' });
      }
      const now = platform.now();
      await repo.accounts.markOnboarded(account.userId, now);
      const paid =
        rewards.onboarding > 0
          ? await repo.economy.apply({ userId: account.userId, delta: rewards.onboarding, kind: 'onboarding', idempotencyKey: 'onboarding', memo: 'Welcome to Afterclass' }, undefined, now)
          : null;
      await checkAchievements(platform, account.tenantId, account.userId);
      // The page was handed a checked destination, but a request is not the page: check it again.
      const wanted = body(request)['next'];
      const response: contracts.CompleteOnboardingResponse = {
        onboarded: true,
        granted: paid?.kind === 'applied' ? paid.delta : 0,
        next: (typeof wanted === 'string' ? safeReturnUrl(wanted) : null) ?? frontDoor(request.headers.host),
      };
      noStore(reply);
      return reply.send(response);
    });

    app.get('/api/v1/tutorials/:gameId', async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const gameId = param(request, 'gameId');
      const version = TUTORIALS.get(gameId);
      if (version === undefined) return fail(reply, request, 404, 'NOT_FOUND', 'That game has no tutorial.');
      const completed = await repo.tutorials.completed({ userId: account.userId, gameId, tutorialId: TUTORIAL_ID, version });
      noStore(reply);
      return reply.send({ gameId, version, completed } satisfies contracts.TutorialResponse);
    });

    app.post('/api/v1/tutorials/:gameId/complete', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const gameId = param(request, 'gameId');
      const version = TUTORIALS.get(gameId);
      if (version === undefined) return fail(reply, request, 404, 'NOT_FOUND', 'That game has no tutorial.');
      const sent = body(request)['version'];
      if (!Number.isInteger(sent)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'version is required.');
      // Only the tutorial a player can actually see is completable: an old page is not paid for the new one.
      if (sent !== version) return fail(reply, request, 409, 'CONFLICT', 'That tutorial has been replaced. Reload to take the new one.');
      const granted = await repo.tutorials.complete({ userId: account.userId, gameId, tutorialId: TUTORIAL_ID, version, tickets: rewards.tutorial, now: platform.now() });
      await checkAchievements(platform, account.tenantId, account.userId);
      noStore(reply);
      return reply.send({ gameId, version, completed: true, granted } satisfies contracts.CompleteTutorialResponse);
    });
  };
}
