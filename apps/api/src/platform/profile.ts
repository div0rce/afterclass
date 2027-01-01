// apps/api — a player's profile as another player of the same university sees it, and the inbox.
//
// Who sees a profile is decided here and nowhere else:
//   the owner and staff ......... everything on it
//   visibility "public" ......... every player of the university
//   visibility "friends" ........ friends
//   anyone else ................. the card only (name, avatar, guild tag), marked `limited`
// A block in either direction makes the profile not exist for the other player.
// Tickets, inventory, the email address and the phone number are not on a profile at all.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type art } from '@quad/core';
import { colorHexForValue, colorNameForValue, getGame, listTenants, nameOf, universityName } from '@quad/config';
import type { Platform } from './platform.js';
import { body, fail, intParam, isStaff, noStore, param, query, requireAccount, toCard } from './http.js';
import { fromApp, unknownTo } from './adults.js';
import { achievementSummary } from './achievements.js';

/** The headline numbers each game puts on a profile. A game with no entry shows only its dates. */
const GAME_STATS: Readonly<Record<string, (platform: Platform, tenantId: string, userId: string) => Promise<contracts.GameStat[]>>> = {
  quad: async (platform, tenantId, userId) => {
    const row = await platform.quad.getProfileByUserId(tenantId, userId);
    if (!row) return [];
    const s = row.lifetimeStats;
    const palette = listTenants().find((t) => t.id === tenantId)?.palette ?? 'default';
    return [
      { label: 'Pixels placed', value: s.pixelsPlaced.toLocaleString('en-US') },
      { label: 'Still standing', value: s.survivingPixels.toLocaleString('en-US') },
      { label: 'Longest streak', value: `${s.longestStreakDays} ${s.longestStreakDays === 1 ? 'day' : 'days'}` },
      ...(s.favoriteColor !== null
        ? [{ label: 'Favorite color', value: colorNameForValue(palette, s.favoriteColor), color: colorHexForValue(palette, s.favoriteColor) }]
        : []),
    ];
  },
};

const day = (at: Date): string => at.toISOString().slice(0, 10);

export function makeProfileRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('profile', 120, 60) };

  return async (app) => {
    app.get('/api/v1/players/:handle', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const found = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
      const self = found?.userId === account.userId;
      if (!found || (!self && (await repo.social.blockedEither(account.userId, found.userId)))) {
        return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      }
      const [row, cards, relations] = await Promise.all([
        repo.accounts.get(found.userId),
        repo.accounts.cards([found.userId]),
        repo.social.relations(account.tenantId, account.userId, [found.userId]),
      ]);
      const card = cards.get(found.userId);
      if (!row || !card) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      const relation: contracts.Relation = self ? 'self' : (relations.get(found.userId) ?? 'none');
      const open = self || isStaff(account) || row.profileVisibility === 'public' || (row.profileVisibility === 'friends' && relation === 'friend');
      noStore(reply);
      if (!open) return reply.send({ card: toCard(card), relation, limited: true } satisfies contracts.PlayerProfile);

      const [friends, played, unlocked, ambassador, plus, spent] = await Promise.all([
        repo.social.friendIds(account.tenantId, found.userId), repo.progress.gamesPlayed(found.userId), repo.progress.unlocked(found.userId),
        repo.ambassadors.activeAt(account.tenantId, found.userId, platform.now()),
        repo.plus.isPlus(found.userId, platform.now()),
        repo.catalogue.ticketsSpent(found.userId),
      ]);
      // RPS prediction accuracy (docs/RPS.md §7): the owner's own, never shown to anyone else.
      const predictions = self ? await repo.rps.record(found.userId) : null;
      // The prestige ladder (docs/ECONOMY.md §9): others see the rank once one is reached; the owner
      // also sees what they spent and the next rank. The amount is never shown to anyone else.
      const prestige = contracts.prestigeOf(spent);
      // "Last played" is activity: the owner sees their own, friends see it only when it is shared.
      const showLast = self || (row.activityVisibility === 'friends' && relation === 'friend');
      // A game for adults is not named to a reader who may not see it (ADR-0050).
      const hidden = await unknownTo(platform, played.map((g) => g.gameId), { userId: account.userId, inApp: fromApp(request) });
      const games = await Promise.all(
        played
          // A removed game (Avalanche) keeps its stored plays, but is no longer shown.
          .filter((g) => getGame(g.gameId) && !hidden.has(g.gameId))
          .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime())
          .map(async (g): Promise<contracts.ProfileGame> => ({
            gameId: g.gameId,
            name: nameOf(g.gameId, fromApp(request)) ?? g.gameId,
            firstPlayed: day(g.firstAt),
            ...(showLast ? { lastPlayed: day(g.lastAt) } : {}),
            seasons: g.seasons,
            daysPlayed: g.days,
            stats: (await GAME_STATS[g.gameId]?.(platform, account.tenantId, found.userId)) ?? [],
          })),
      );
      const look = contracts.profileLookFor({ color: row.profileColor, card: row.profileCard }, plus);
      const tenant = listTenants().find((t) => t.id === account.tenantId);
      const banner = card.banner && typeof card.banner === 'object' ? (card.banner as art.ItemArt) : undefined;
      const response: contracts.PlayerProfile = {
        card: toCard(card),
        relation,
        limited: false,
        ...(banner ? { banner } : {}),
        ...(tenant ? { university: universityName(tenant) } : {}),
        joinedAt: day(row.joinedAt),
        ...(row.bio ? { bio: row.bio } : {}),
        ...(card.guild
          ? { guild: { slug: card.guild.slug, name: card.guild.name, role: card.guild.role as contracts.GuildRole, ...(card.guild.tag ? { tag: card.guild.tag } : {}) } }
          : {}),
        friends: friends.length,
        // The badge lasts as long as the ambassadorship: an ended or removed one shows nothing.
        ...(ambassador ? { ambassador: { term: contracts.termByLabel(ambassador.term)?.name ?? ambassador.term } } : {}),
        // Afterclass+ shows while it is paid up, and on the same terms as the rest of the profile.
        ...(plus ? { plus: true as const } : {}),
        ...(self ? { prestige } : prestige.rank ? { prestige: { rank: prestige.rank, level: prestige.level } } : {}),
        games,
        achievements: achievementSummary(unlocked),
        ...(predictions && predictions.history.length ? { predictions } : {}),
        // An Instagram handle is opt-in and 18 and over (docs/PROFILES.md "Details"). The age is read
        // again here, so a handle stored before an "under 18" answer is never sent.
        ...(row.instagram && contracts.mayShowInstagram(row.age) ? { instagram: row.instagram } : {}),
        // The look is Afterclass+'s: it shows while the subscription is paid up and waits, stored, when it is not.
        ...(look ? { look } : {}),
      };
      return reply.send(response);
    });

    // ---- The inbox: what happened while you were away. Always the caller's own. ----

    app.get('/api/v1/notifications', async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { items, unread } = await repo.progress.notifications(account.userId, intParam(query(request)['limit'], 50, 1, 100));
      const response: contracts.NotificationsResponse = {
        items: items.map((n) => {
          const data = withoutSender(n.data) as contracts.NotificationEntry['data'];
          return { id: n.id, type: n.type, at: n.createdAt.toISOString(), read: n.read, data, line: contracts.inboxLine(n.type, data) };
        }),
        unread,
      };
      noStore(reply);
      return reply.send(response);
    });

    // Mark some, or with no ids all, of your notifications read.
    app.post('/api/v1/notifications/read', async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const raw = body(request)['ids'];
      if (raw !== undefined && !(Array.isArray(raw) && raw.length <= 100 && raw.every((id) => typeof id === 'string'))) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'ids must be a list of up to 100 notification ids.');
      }
      await repo.progress.markRead(account.userId, platform.now(), raw as string[] | undefined);
      noStore(reply);
      return reply.send({ unread: await repo.progress.unreadCount(account.userId) });
    });
  };
}

/** A notice's data as a browser gets it: `from` (the sender's account id, kept for deletion) stays here. */
function withoutSender(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const rest = { ...(data as Record<string, unknown>) };
  delete rest['from'];
  return rest;
}
