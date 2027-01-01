// apps/api — friends, blocks and finding players. All of it belongs to the Afterclass account
// (`request.account`), so it works the same on the platform and inside every game.
//
// What this deliberately is not: there is no chat, no feed, no follower counts, no "online now".
// A friend who opted in shows the game they last played, to their friends, by day.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { domain, platform as contracts } from '@quad/core';
import { getGame } from '@quad/config';
import type { Platform } from './platform.js';
import { body, cardsOf, fail, noStore, param, query, requireAccount, toCard } from './http.js';
import { fromApp, unknownTo } from './adults.js';
import { friendRequest } from './texts/messages.js';
import { checkAchievements } from './achievements.js';

const SEARCH = /^[a-zA-Z0-9_ -]{2,24}$/;

export function makeSocialRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const write = { preHandler: platform.limit('social', 120, 60) };
  const ask = { preHandler: platform.limit('friend-request', 30, 3600) };
  const find = { preHandler: platform.limit('player-search', 60, 60) };
  const nudge = { preHandler: platform.limit('game-invite', 30, 3600) };

  /** The other player a request names (by `handle`), or null with the answer already sent. */
  async function other(request: FastifyRequest, reply: FastifyReply, account: domain.Account, handle: string): Promise<{ userId: string; handle: string } | null> {
    const found = await repo.accounts.findByHandle(account.tenantId, handle);
    if (found && found.userId !== account.userId) return found;
    void fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
    return null;
  }

  async function myHandle(account: domain.Account): Promise<string> {
    return (await repo.accounts.get(account.userId))?.handle ?? '';
  }

  /** A new friendship can earn both players something. */
  async function befriended(tenantId: string, a: string, b: string): Promise<void> {
    await Promise.all([checkAchievements(platform, tenantId, a), checkAchievements(platform, tenantId, b)]);
  }

  return async (app) => {
    app.get('/api/v1/friends', async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const view = await repo.social.overview(account.tenantId, account.userId);
      const cards = await repo.accounts.cards([
        ...view.friends.map((f) => f.userId), ...view.incoming.map((r) => r.userId), ...view.outgoing.map((r) => r.userId), ...view.blocked,
      ]);
      const hidden = await unknownTo(platform, view.friends.flatMap((f) => (f.lastPlayed ? [f.lastPlayed.gameId] : [])), { userId: account.userId, inApp: fromApp(request) });
      const response: contracts.FriendsResponse = {
        friends: cardsOf(view.friends, cards).map((f) => ({
          card: f.card,
          since: f.at.toISOString(),
          // The day, not the minute: enough to say "played Quad today", not enough to track anyone.
          ...(f.lastPlayed && !hidden.has(f.lastPlayed.gameId) ? { lastPlayed: { gameId: f.lastPlayed.gameId, at: f.lastPlayed.at.toISOString().slice(0, 10) } } : {}),
        })),
        incoming: cardsOf(view.incoming, cards).map((r) => ({ card: r.card, at: r.at.toISOString() })),
        outgoing: cardsOf(view.outgoing, cards).map((r) => ({ card: r.card, at: r.at.toISOString() })),
        blocked: cardsOf(view.blocked.map((userId) => ({ userId })), cards).map((b) => b.card),
      };
      noStore(reply);
      return reply.send(response);
    });

    app.get('/api/v1/players', find, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const q = (query(request)['q'] ?? '').trim().replace(/^@/, '');
      noStore(reply);
      if (!SEARCH.test(q)) return reply.send({ players: [] } satisfies contracts.PlayerSearchResponse);
      const ids = await repo.social.search(account.tenantId, account.userId, q, 20);
      const [cards, relations] = await Promise.all([repo.accounts.cards(ids), repo.social.relations(account.tenantId, account.userId, ids)]);
      const response: contracts.PlayerSearchResponse = {
        players: ids.flatMap((id) => {
          const card = cards.get(id);
          return card ? [{ card: toCard(card), relation: relations.get(id) ?? 'none' }] : [];
        }),
      };
      return reply.send(response);
    });

    app.post('/api/v1/friends/requests', ask, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const handle = body(request)['handle'];
      if (typeof handle !== 'string') return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say who: { handle }.');
      const target = await other(request, reply, account, handle);
      if (!target) return reply;
      const from = await myHandle(account);
      const result = await repo.social.request({ tenantId: account.tenantId, fromId: account.userId, fromHandle: from, toId: target.userId });
      switch (result) {
        case 'sent':
          // A text as well, only if they chose social texts and have been away a while. Never fails the request.
          await platform.texts.social(target.userId, friendRequest(), { id: account.userId, handle: from });
          return reply.status(201).send({ status: 'pending' });
        case 'already_sent':
          return reply.send({ status: 'pending' });
        case 'accepted':
          await befriended(account.tenantId, account.userId, target.userId);
          return reply.send({ status: 'friends' });
        case 'already_friends':
          return fail(reply, request, 409, 'CONFLICT', 'You are already friends.');
        case 'too_many':
          return fail(reply, request, 409, 'CONFLICT', 'Too many requests are waiting. Clear some first.');
        default:
          // The same answer whether they turned requests off or a block is in place: nobody learns which.
          return fail(reply, request, 403, 'FORBIDDEN', "This player isn't taking friend requests.");
      }
    });

    app.post('/api/v1/friends/requests/:handle/accept', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await other(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      const result = await repo.social.accept({ tenantId: account.tenantId, userId: account.userId, handle: await myHandle(account), fromId: target.userId });
      if (result === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'That request is gone.');
      if (result === 'too_many') return fail(reply, request, 409, 'CONFLICT', 'One of you has a full friends list.');
      await befriended(account.tenantId, account.userId, target.userId);
      return reply.send({ status: 'friends' });
    });

    // Decline a request you received or take back one you sent: either way it is gone.
    app.delete('/api/v1/friends/requests/:handle', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await other(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      const gone = await repo.social.drop(account.tenantId, account.userId, target.userId, 'pending');
      return gone ? reply.send({ status: 'none' }) : fail(reply, request, 404, 'NOT_FOUND', 'That request is gone.');
    });

    app.delete('/api/v1/friends/:handle', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await other(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      const gone = await repo.social.drop(account.tenantId, account.userId, target.userId, 'accepted');
      return gone ? reply.send({ status: 'none' }) : fail(reply, request, 404, 'NOT_FOUND', 'You are not friends with that player.');
    });

    // "Come play": a nudge to a friend about a game, carrying your invite link. One a day per friend
    // and game, so it can never become a way to pester someone.
    app.post('/api/v1/friends/:handle/invite', nudge, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const game = getGame(typeof body(request)['gameId'] === 'string' ? (body(request)['gameId'] as string) : '');
      if (!game) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown game.');
      const target = await other(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      if (!(await repo.social.areFriends(account.tenantId, account.userId, target.userId))) {
        return fail(reply, request, 403, 'FORBIDDEN', 'You can invite friends only.');
      }
      const me = await repo.accounts.get(account.userId);
      if (!me) return fail(reply, request, 401, 'UNAUTHENTICATED', 'Sign in to do that.');
      // Matched on the invite code, which a player keeps for good: a new username is not a new sender.
      const match = { code: me.referralCode, gameId: game.id };
      const since = new Date(platform.now().getTime() - 24 * 60 * 60 * 1000);
      if (await repo.progress.notifiedSince(target.userId, 'game.invite', match, since)) return reply.send({ status: 'already' });
      await repo.progress.notify(target.userId, 'game.invite', { ...match, handle: me.handle, game: game.name });
      return reply.status(201).send({ status: 'sent' });
    });

    app.put('/api/v1/blocks/:handle', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await other(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      await repo.social.block(account.tenantId, account.userId, target.userId, platform.now());
      return reply.send({ blocked: true });
    });

    app.delete('/api/v1/blocks/:handle', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await other(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      await repo.social.unblock(account.userId, target.userId);
      return reply.send({ blocked: false });
    });
  };
}
