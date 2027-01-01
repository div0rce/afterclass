// apps/api — guilds. One guild per player, shared by every game, inside one university.
//
// The route decides WHAT is being asked and validates it; the repository decides WHETHER it may
// happen, inside a transaction that holds the guild's row lock (so a role read here is never trusted
// for a write). There is no guild chat: a guild is a roster, an emblem and a score.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts, type domain, type dto } from '@quad/core';
import { currentGame, rejectName } from '@quad/config';
import type { GuildAllow, GuildResult, GuildRow } from '@quad/db';
import type { Platform } from './platform.js';
import { campusZone } from './streaks.js';
import { body, cardsOf, campusMidnight, cleanText, fail, isStaff, noStore, param, query, requireAccount, toCard, weekStart } from './http.js';
import { guildInvite } from './texts/messages.js';
import { ACHIEVEMENTS, checkAchievements } from './achievements.js';
import type { Clubs } from './clubs.js';
import { fileFlag, prescreen, type Checked } from './prescreen.js';

const {
  DEFAULT_GUILD_EMBLEM, DEFAULT_GUILD_PERMISSIONS, GUILD_COLORS, GUILD_PATTERNS, GUILD_SHAPES, GUILD_UNLOCK_COLORS,
  guildCan, guildChallengeTarget, guildColorLevel, guildLevel, guildLevelXp, guildStreak,
} = contracts;
const EMBLEM_COLORS: readonly string[] = [...GUILD_COLORS, ...GUILD_UNLOCK_COLORS.map((u) => u.color)];

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** A week is closed this long after it ends, so a play in flight at midnight is in it. */
const CLOSE_GRACE_MS = 10 * 60_000;
/** How far back a missed close is made up, and a correction recounts, from the stored plays. */
const BACKFILL_WEEKS = 8;
/** Start of the newest week that is closed at `now` on a campus clock (UTC when none is given). */
export const lastClosedWeek = (now: Date, zone = 'UTC'): Date => new Date(weekStart(new Date(now.getTime() - CLOSE_GRACE_MS), zone).getTime() - WEEK_MS);
/** Weeks known closed by this app (stored, or nobody scored), so its pass asks for each once. */
const closedBy = new WeakMap<Platform, Set<string>>();

/**
 * Close every guild week that has ended: store each scoring guild's capped score (the same count as
 * the live board, for exactly [weekStart, next weekStart)), its rank among the university's active
 * scoring guilds (ties share a rank: one more than the guilds strictly ahead), its members who scored
 * (counted among its top scorers), and whether it met the weekly challenge.
 * Called by the timed pass. Idempotent: a stored week is written again only when a score correction
 * flagged it (`recount`). Weeks older than a university's newest stored week are never made up, and a
 * university with none stored starts at the last closed week: no week is ranked long after the fact.
 */
export async function closeGuildWeeks(platform: Platform): Promise<void> {
  const { repo, rewards } = platform;
  const { scoreTop: top, scoreMemberCap: cap, challengeMembers } = rewards.guild;
  const gameId = currentGame().id;
  const closed = closedBy.get(platform) ?? new Set<string>();
  closedBy.set(platform, closed);
  for (const tenantId of await repo.guilds.weekTenants()) {
    // A week ends at Monday 00:00 on the campus clock, so each campus closes its own.
    const zone = campusZone(tenantId);
    const last = lastClosedWeek(platform.now(), zone).getTime();
    const oldest = new Date(last - (BACKFILL_WEEKS - 1) * WEEK_MS);
    const stored = await repo.guilds.storedWeeks(tenantId, oldest);
    const newest = [...stored.keys()].sort().at(-1);
    const from = newest ? new Date(newest).getTime() + WEEK_MS : last;
    for (let at = oldest.getTime(); at <= last; at += WEEK_MS) {
      const start = new Date(at);
      const day = start.toISOString().slice(0, 10);
      const key = `${tenantId}:${day}`;
      const recount = stored.get(day)?.recount ? stored.get(day) : undefined;
      if (!recount && (at < from || closed.has(key))) continue;
      try {
        // Members who joined after the week ended do not count for it.
        const week = await repo.guilds.scores(tenantId, gameId, start, top, cap, { until: new Date(at + WEEK_MS - DAY_MS), joinedBy: campusMidnight(new Date(at + WEEK_MS), zone), campus: true });
        // As the guild board ranks them: a suspended guild is out of it. A recount keeps the guilds it stored.
        const kept = new Set(recount?.guildIds);
        const rosters = new Map((await repo.guilds.byIds([...week.keys()])).filter((g) => g.status === 'active' || kept.has(g.id)).map((g) => [g.id, g.members]));
        const scored = [...week].filter(([id]) => rosters.has(id));
        // ponytail: rosters are read when the week is written; a recount or a late close counts the members still in the guild.
        const rows = scored.map(([guildId, s]) => ({
          tenantId, guildId, weekStart: start, score: s.score, activeMembers: s.active,
          rank: scored.filter(([, o]) => o.score > s.score).length + 1,
          challengeMet: s.active >= guildChallengeTarget(challengeMembers, rosters.get(guildId) ?? 0, top),
        }));
        if (recount) await repo.guilds.replaceWeek(tenantId, start, rows);
        else await repo.guilds.saveWeek(rows);
        closed.add(key);
      } catch (err) {
        platform.warn('closing a crew week failed', err);
        break; // the next pass retries from here, so no week after it is stored first
      }
    }
  }
}

/** A guild's progression, from its stored weeks and this week's live count. */
function progressionOf(
  stored: ReadonlyArray<{ weekStart: Date; score: number; rank: number; challengeMet: boolean }>,
  now: Date,
  live: { target: number; members: number },
  zone: string,
): contracts.GuildProgression {
  const weeks = stored.map((w) => ({ weekStart: w.weekStart.toISOString(), score: w.score, rank: w.rank, challengeMet: w.challengeMet }));
  const xp = weeks.reduce((sum, w) => sum + w.score, 0);
  const level = guildLevel(xp);
  return {
    xp, level, nextLevelXp: guildLevelXp(level + 1),
    streak: guildStreak(weeks, lastClosedWeek(now, zone)),
    challenge: { ...live, met: live.members >= live.target },
    weeks: weeks.slice(0, 12),
    podiums: weeks.filter((w) => w.rank <= 3).length,
  };
}

const NAME = /^[\p{L}\p{N}][\p{L}\p{N} '&.!-]{1,30}[\p{L}\p{N}.!]$/u;
const TAG = /^[A-Z0-9]{2,5}$/;
const VISIBILITY: readonly string[] = ['public', 'request', 'invite'];
/** Page addresses the site itself uses under /guilds. */
const RESERVED_SLUGS = new Set(['new', 'leave', 'create', 'mine', 'invites', 'requests']);

export function permissionsOf(raw: unknown): contracts.GuildPermissions {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = (key: keyof contracts.GuildPermissions): boolean => (typeof p[key] === 'boolean' ? p[key] : DEFAULT_GUILD_PERMISSIONS[key]);
  return { invite: pick('invite'), approve: pick('approve'), kick: pick('kick'), edit: pick('edit') };
}

/** The permission rule handed to the repository, which applies it under the guild's lock. */
const may = (action: contracts.GuildAction): GuildAllow => (role, permissions) =>
  guildCan(role as contracts.GuildRole | null, permissionsOf(permissions), action);

export function emblemOf(raw: unknown): contracts.GuildEmblem {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const one = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
  return {
    shape: one(e['shape'], GUILD_SHAPES, DEFAULT_GUILD_EMBLEM.shape),
    fg: one(e['fg'], EMBLEM_COLORS, DEFAULT_GUILD_EMBLEM.fg),
    bg: one(e['bg'], EMBLEM_COLORS, DEFAULT_GUILD_EMBLEM.bg),
    pattern: one(e['pattern'], GUILD_PATTERNS, DEFAULT_GUILD_EMBLEM.pattern),
    ...(typeof e['itemId'] === 'string' ? { itemId: e['itemId'] } : {}),
  };
}

function slugOf(name: string): string {
  return name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

const REFUSALS: Record<Exclude<GuildResult, 'ok'>, readonly [number, dto.ErrorCode, string]> = {
  not_found: [404, 'NOT_FOUND', 'No such crew.'],
  forbidden: [403, 'FORBIDDEN', 'Your role in this crew does not allow that.'],
  in_guild: [409, 'CONFLICT', 'A player can be in one crew at a time.'],
  full: [409, 'CONFLICT', 'This crew is full.'],
  closed: [409, 'CONFLICT', 'This crew is not open to walk into.'],
  already: [409, 'CONFLICT', 'That is already done.'],
  too_many: [409, 'CONFLICT', 'Too many are waiting. Clear some first.'],
  owner_must_transfer: [409, 'CONFLICT', 'Hand the crew to another member before you leave.'],
  not_member: [404, 'NOT_FOUND', 'That player is not in this crew.'],
  name_taken: [409, 'CONFLICT', 'That crew name is taken.'],
  tag_taken: [409, 'CONFLICT', 'That tag is taken.'],
  // The same answer for "not friends" and "blocked": nobody learns which.
  not_friends: [403, 'FORBIDDEN', 'You can invite friends, or players looking for a crew.'],
};

/** Guilds as lists show them: name, tag, emblem (with shop art resolved), size and this week's score. */
export async function guildSummaries(platform: Platform, rows: readonly GuildRow[], scores: ReadonlyMap<string, { score: number }>): Promise<Map<string, contracts.GuildSummary>> {
  const emblems = rows.map((g) => emblemOf(g.emblem));
  const art = await platform.repo.guilds.emblemArt(emblems.flatMap((e) => (e.itemId ? [e.itemId] : [])));
  return new Map(
    rows.map((g, i) => {
      const { itemId, ...preset } = emblems[i] ?? DEFAULT_GUILD_EMBLEM;
      // An emblem item taken down by moderation falls back to the preset shape.
      const shown = itemId && art.has(itemId) ? { ...preset, itemId, art: art.get(itemId) as contracts.GuildEmblem['art'] } : preset;
      return [
        g.id,
        {
          slug: g.slug,
          name: g.name,
          ...(g.tag ? { tag: g.tag } : {}),
          emblem: shown as contracts.GuildEmblem,
          ...(g.description ? { description: g.description } : {}),
          visibility: g.visibility as contracts.GuildVisibility,
          members: g.members,
          capacity: platform.rewards.guild.maxMembers,
          weekScore: scores.get(g.id)?.score ?? 0,
        },
      ];
    }),
  );
}

export function makeGuildRoutes(platform: Platform, clubs?: Pick<Clubs, 'standing'>): FastifyPluginAsync {
  const { repo, rewards } = platform;
  // Both guild reads rank the whole university's guilds, so they get a budget like the scoreboards.
  const read = { preHandler: platform.limit('guild-read', 120, 60) };
  const write = { preHandler: platform.limit('guild', 60, 60) };
  const found = { preHandler: platform.limit('guild-create', 5, 86_400) };
  const invite = { preHandler: platform.limit('guild-invite', 30, 3600) };
  const ask = { preHandler: platform.limit('guild-request', 10, 3600) };

  /** A new name's U-01 exposure is stored, and a name UCompute flagged goes to the staff report queue (prescreen.ts). */
  async function flagGuild(account: domain.Account, slug: string, screen: Checked): Promise<void> {
    if (screen.verdict !== 'flag' && !screen.arm) return;
    const g = await repo.guilds.bySlug(account.tenantId, slug);
    if (g) await fileFlag(platform, screen, { tenantId: account.tenantId, userId: account.userId, targetType: 'guild', targetId: g.id });
  }

  function answer(reply: FastifyReply, request: FastifyRequest, result: GuildResult, ok: Record<string, unknown> = { ok: true }, status = 200): FastifyReply {
    if (result === 'ok') return reply.status(status).send(ok);
    const [code, error, message] = REFUSALS[result];
    return fail(reply, request, code, error, message);
  }

  async function player(request: FastifyRequest, reply: FastifyReply, account: domain.Account, handle: unknown): Promise<{ userId: string; handle: string } | null> {
    const target = typeof handle === 'string' ? await repo.accounts.findByHandle(account.tenantId, handle) : null;
    if (target) return target;
    void fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
    return null;
  }

  /** This week's guild scores for the current game. ponytail: recomputed per request; cache per week-minute when a campus has thousands of guilds. */
  function scoresOf(tenantId: string, since: Date | null) {
    // Guild boards count days on the campus clock; over all time the two tallies hold the same points.
    return repo.guilds.scores(tenantId, currentGame().id, since, rewards.guild.scoreTop, rewards.guild.scoreMemberCap, { campus: true });
  }

  const summaries = (rows: readonly GuildRow[], scores: ReadonlyMap<string, { score: number }>) => guildSummaries(platform, rows, scores);

  /** A new member may have earned something, and at a size some achievement names, so has everyone. */
  async function afterJoin(tenantId: string, userId: string): Promise<void> {
    const mine = await repo.guilds.membership(tenantId, userId);
    const roster = mine ? await repo.guilds.roster(mine.guildId) : [];
    const everyone = ACHIEVEMENTS.some((a) => a.stat === 'guildSize' && a.need === roster.length);
    for (const id of everyone ? roster.map((m) => m.userId) : [userId]) await checkAchievements(platform, tenantId, id);
  }

  /** Validate the editable fields of a create or update. Returns the patch, or a message to refuse with. */
  async function fields(input: Record<string, unknown>, owner: domain.Account, creating: boolean, level = 1, currentName?: string): Promise<{ patch: Record<string, unknown>; screen: Checked } | { error: string }> {
    const patch: Record<string, unknown> = {};
    let screen: Checked = { verdict: 'allow' };
    if (input['name'] !== undefined || creating) {
      const name = cleanText(input['name'], 32)?.replace(/\s+/g, ' ') ?? '';
      if (!NAME.test(name)) return { error: 'Crew names are 3-32 letters, numbers and spaces.' };
      if (rejectName(name) || RESERVED_SLUGS.has(slugOf(name)) || slugOf(name).length < 3) return { error: 'That crew name is not allowed.' };
      // Only a new name is screened: re-saving the same one must not reopen a flag staff already closed.
      if (name.toLowerCase() !== currentName?.toLowerCase()) {
        screen = await prescreen(platform, 'guild_name', name, owner);
        if (screen.verdict === 'refuse') return { error: screen.reason };
      }
      patch['name'] = name;
    }
    if (input['tag'] !== undefined || creating) {
      const tag = typeof input['tag'] === 'string' ? input['tag'].trim().toUpperCase() : '';
      if (!TAG.test(tag)) return { error: 'Tags are 2-5 letters or numbers.' };
      if (rejectName(tag)) return { error: 'That tag is not allowed.' };
      patch['tag'] = tag;
    }
    if (input['description'] !== undefined) {
      const description = cleanText(input['description'], 200);
      if (description && rejectName(description) === 'blocked') return { error: 'That description is not allowed.' };
      patch['description'] = description;
    }
    if (input['visibility'] !== undefined) {
      if (typeof input['visibility'] !== 'string' || !VISIBILITY.includes(input['visibility'])) return { error: 'Unknown crew privacy setting.' };
      patch['visibility'] = input['visibility'];
    }
    if (input['emblem'] !== undefined || creating) {
      const raw = (input['emblem'] && typeof input['emblem'] === 'object' ? input['emblem'] : {}) as Record<string, unknown>;
      const emblem = emblemOf(raw);
      if (emblem.fg === emblem.bg) return { error: 'Pick two different emblem colors.' };
      // Unlocked colors are earned by the guild's level, checked here and not only on the page.
      const needs = Math.max(guildColorLevel(emblem.fg), guildColorLevel(emblem.bg));
      if (needs > level) return { error: `That color unlocks at crew level ${needs}.` };
      // A shop emblem can be flown only by a guild whose owner holds it.
      if (emblem.itemId && (await repo.economy.ownedKind(owner.userId, emblem.itemId)) !== 'emblem') return { error: 'You do not own that emblem.' };
      patch['emblem'] = emblem;
    }
    if (input['permissions'] !== undefined) patch['permissions'] = permissionsOf(input['permissions']);
    return { patch, screen };
  }

  return async (app) => {
    app.get('/api/v1/guilds', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const q = cleanText(query(request)['q'], 32);
      const [listed, mine, waiting, scores] = await Promise.all([
        repo.guilds.discover(account.tenantId, q, 50),
        repo.guilds.membership(account.tenantId, account.userId),
        repo.guilds.waitingFor(account.userId),
        scoresOf(account.tenantId, weekStart(platform.now(), campusZone(account.tenantId))),
      ]);
      const invites = waiting.filter((w) => w.kind === 'invite');
      const extra = await repo.guilds.byIds([...(mine ? [mine.guildId] : []), ...invites.map((w) => w.guildId)]);
      const [byId, cards] = await Promise.all([
        summaries([...listed, ...extra], scores),
        repo.accounts.cards(invites.flatMap((w) => (w.actorUserId ? [w.actorUserId] : []))),
      ]);
      const own = mine ? byId.get(mine.guildId) : undefined;
      const response: contracts.GuildsResponse = {
        ...(own && mine ? { mine: { ...own, role: mine.role as contracts.GuildRole } } : {}),
        invites: invites.flatMap((w) => {
          const guild = byId.get(w.guildId);
          const from = w.actorUserId ? cards.get(w.actorUserId) : undefined;
          return guild ? [{ guild, ...(from ? { from: toCard(from) } : {}), at: w.at.toISOString() }] : [];
        }),
        guilds: listed.flatMap((g) => byId.get(g.id) ?? []).sort((a, b) => b.weekScore - a.weekScore || b.members - a.members),
        createCost: rewards.guild.createCost,
        scoring: { top: rewards.guild.scoreTop, memberCap: rewards.guild.scoreMemberCap },
      };
      noStore(reply);
      return reply.send(response);
    });

    app.post('/api/v1/guilds', found, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const checked = await fields(body(request), account, true);
      if ('error' in checked) return fail(reply, request, 422, 'VALIDATION_ERROR', checked.error);
      const { name, tag, description, visibility, emblem } = checked.patch as { name: string; tag: string; description?: string | null; visibility?: string; emblem: unknown };
      const result = await repo.guilds.create({
        tenantId: account.tenantId, userId: account.userId, name, slug: slugOf(name), tag, description: description ?? null,
        visibility: visibility ?? 'public', emblem, cost: rewards.guild.createCost,
      });
      if (result.kind === 'insufficient') return fail(reply, request, 409, 'CONFLICT', `Founding a crew costs ${rewards.guild.createCost} tickets.`);
      if (result.kind !== 'ok') return answer(reply, request, result.kind);
      await flagGuild(account, result.slug, checked.screen);
      await checkAchievements(platform, account.tenantId, account.userId);
      return reply.status(201).send({ slug: result.slug });
    });

    app.get('/api/v1/guilds/:slug', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const g = await repo.guilds.bySlug(account.tenantId, param(request, 'slug'));
      const mine = await repo.guilds.membership(account.tenantId, account.userId);
      const role = g && mine?.guildId === g.id ? (mine.role as contracts.GuildRole) : undefined;
      // A suspended guild is out of sight for everyone but its own members and staff.
      if (!g || g.status === 'disbanded' || (g.status === 'suspended' && !role && !isStaff(account))) {
        return fail(reply, request, 404, 'NOT_FOUND', 'No such crew.');
      }
      const since = weekStart(platform.now(), campusZone(account.tenantId));
      const permissions = permissionsOf(g.permissions);
      const canApprove = guildCan(role, permissions, 'approve');
      const canInvite = guildCan(role, permissions, 'invite');
      const [roster, week, allTime, trophies, waiting, mineWaiting, log, stored] = await Promise.all([
        repo.guilds.roster(g.id),
        scoresOf(account.tenantId, since),
        scoresOf(account.tenantId, null),
        repo.guilds.trophies(g.id),
        canApprove || canInvite ? repo.guilds.waiting(g.id) : Promise.resolve([]),
        role ? Promise.resolve([]) : repo.guilds.waitingFor(account.userId),
        role ? repo.guilds.log(g.id, 30) : Promise.resolve([]),
        repo.guilds.weeks(g.id),
      ]);
      const ids = new Set([...roster.map((m) => m.userId), ...waiting.map((w) => w.userId)]);
      for (const e of log) for (const id of [e.actorUserId, e.targetUserId]) if (id) ids.add(id);
      const [cards, memberWeek, byId] = await Promise.all([
        repo.accounts.cards([...ids]),
        repo.guilds.memberScores(account.tenantId, currentGame().id, since, roster.map((m) => m.userId)),
        summaries([g], week),
      ]);
      const summary = byId.get(g.id);
      if (!summary) return fail(reply, request, 404, 'NOT_FOUND', 'No such crew.');
      const order = { owner: 0, officer: 1, member: 2 } as Record<string, number>;
      const ranked = [...week.entries()].filter(([, s]) => s.score > 0).sort((a, b) => b[1].score - a[1].score);
      const score = week.get(g.id)?.score ?? 0;
      // Ties share a rank: a guild's rank is one more than the number of guilds strictly ahead of it.
      const rank = score > 0 ? ranked.filter(([, s]) => s.score > score).length + 1 : null;
      const pending = mineWaiting.find((w) => w.guildId === g.id)?.kind;
      const handleOf = (id: string | null): string | undefined => (id ? cards.get(id)?.handle : undefined);
      const waitingCards = (kind: string): contracts.FriendRequestEntry[] =>
        cardsOf(waiting.filter((w) => w.kind === kind), cards).map((w) => ({ card: w.card, at: w.at.toISOString() }));
      const badges: Array<Omit<contracts.GuildBadge, 'earned'> & { earned: boolean }> = [
        // ponytail: badges are read off the guild's present facts. Store them once they should outlive those facts.
        { id: 'squad', name: 'Squad', description: 'Five members.', earned: g.members >= 5 },
        { id: 'full-house', name: 'Full house', description: 'Twenty-five members.', earned: g.members >= 25 },
        { id: 'on-the-board', name: 'On the board', description: 'Scored this week.', earned: score > 0 },
        { id: 'front-runners', name: 'Front runners', description: 'Top three this week.', earned: rank !== null && rank <= 3 },
        { id: 'silverware', name: 'Silverware', description: 'Finished on an event podium.', earned: trophies.length > 0 },
      ];
      const club = await clubs?.standing(account, g.id, role);
      const response: contracts.GuildDetail = {
        ...summary,
        ...(club ? { club } : {}),
        status: g.status as contracts.GuildDetail['status'],
        foundedAt: g.createdAt.toISOString(),
        roster: cardsOf(roster, cards)
          .map((m) => ({ card: m.card, role: m.role as contracts.GuildRole, joinedAt: m.joinedAt.toISOString(), weekScore: memberWeek.get(m.userId) ?? 0 }))
          .sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9) || b.weekScore - a.weekScore),
        permissions,
        stats: { allTimeScore: allTime.get(g.id)?.score ?? 0, activeThisWeek: week.get(g.id)?.active ?? 0, rank },
        scoring: { gameId: currentGame().id, top: rewards.guild.scoreTop, memberCap: rewards.guild.scoreMemberCap },
        badges,
        trophies: [
          ...trophies.map((t) => ({ kind: 'event' as const, event: t.slug, title: t.title, rank: t.rank, at: t.at.toISOString() })),
          ...stored.filter((w) => w.rank <= 3).map((w) => ({ kind: 'week' as const, rank: w.rank, at: w.weekStart.toISOString() })),
        ].sort((a, b) => b.at.localeCompare(a.at)),
        progression: progressionOf(stored, platform.now(), {
          target: guildChallengeTarget(rewards.guild.challengeMembers, g.members, rewards.guild.scoreTop),
          members: week.get(g.id)?.active ?? 0,
        }, campusZone(account.tenantId)),
        viewer: {
          ...(role ? { role } : {}),
          ...(pending === 'invite' || pending === 'request' ? { pending } : {}),
          inAnotherGuild: mine !== null && mine.guildId !== g.id,
        },
        ...(role
          ? {
              log: log.map((e) => {
                const actor = handleOf(e.actorUserId);
                const target = handleOf(e.targetUserId);
                return { type: e.type, at: e.at.toISOString(), ...(actor ? { actor } : {}), ...(target ? { target } : {}) };
              }),
            }
          : {}),
        ...(canApprove ? { requests: waitingCards('request') } : {}),
        ...(canInvite ? { invites: waitingCards('invite') } : {}),
      };
      noStore(reply);
      return reply.send(response);
    });

    app.patch('/api/v1/guilds/:slug', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const slug = param(request, 'slug');
      // The level that unlocks emblem colors. ponytail: read outside the guild's lock; a level never goes down.
      const guild = input['emblem'] !== undefined || input['name'] !== undefined ? await repo.guilds.bySlug(account.tenantId, slug) : null;
      const level = guild && input['emblem'] !== undefined ? guildLevel((await repo.guilds.weeks(guild.id)).reduce((sum, w) => sum + w.score, 0)) : 1;
      const checked = await fields(input, account, false, level, guild?.name);
      if ('error' in checked) return fail(reply, request, 422, 'VALIDATION_ERROR', checked.error);
      // Officers with the edit permission change how the guild looks and reads. Its name, tag, who
      // can join and what officers may do are the owner's alone.
      const ownerOnly = ['name', 'tag', 'visibility', 'permissions'].some((key) => key in checked.patch);
      const result = await repo.guilds.update({ tenantId: account.tenantId, actorId: account.userId, slug, patch: checked.patch, allow: may(ownerOnly ? 'manage' : 'edit') });
      if (result === 'ok') await flagGuild(account, slug, checked.screen);
      return answer(reply, request, result);
    });

    app.delete('/api/v1/guilds/:slug', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      return answer(reply, request, await repo.guilds.disband({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), allow: may('manage'), now: platform.now() }));
    });

    app.post('/api/v1/guilds/leave', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const result = await repo.guilds.leave({ tenantId: account.tenantId, userId: account.userId, now: platform.now() });
      if (result === 'not_member') return fail(reply, request, 404, 'NOT_FOUND', 'You are not in a crew.');
      if (result === 'ok') await checkAchievements(platform, account.tenantId, account.userId);
      return answer(reply, request, result);
    });

    // Walk into a public guild, or accept an invitation to any guild.
    app.post('/api/v1/guilds/:slug/join', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const result = await repo.guilds.join({ tenantId: account.tenantId, userId: account.userId, slug: param(request, 'slug'), max: rewards.guild.maxMembers, now: platform.now() });
      if (result === 'ok') await afterJoin(account.tenantId, account.userId);
      return answer(reply, request, result);
    });

    app.post('/api/v1/guilds/:slug/requests', ask, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const me = await repo.accounts.get(account.userId);
      const result = await repo.guilds.requestJoin({ tenantId: account.tenantId, userId: account.userId, handle: me?.handle ?? '', slug: param(request, 'slug'), now: platform.now() });
      return answer(reply, request, result, { status: 'pending' }, 201);
    });

    // Take back your own request to join.
    app.delete('/api/v1/guilds/:slug/requests', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      return answer(reply, request, await repo.guilds.closeRequest({
        tenantId: account.tenantId, slug: param(request, 'slug'), userId: account.userId, kind: 'request', status: 'cancelled', actorId: account.userId, now: platform.now(),
      }));
    });

    app.post('/api/v1/guilds/:slug/requests/:handle/accept', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await player(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      const result = await repo.guilds.decide({
        tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), targetId: target.userId, accept: true,
        max: rewards.guild.maxMembers, allow: may('approve'), now: platform.now(),
      });
      if (result === 'ok') await afterJoin(account.tenantId, target.userId);
      return answer(reply, request, result);
    });

    app.delete('/api/v1/guilds/:slug/requests/:handle', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await player(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      return answer(reply, request, await repo.guilds.decide({
        tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), targetId: target.userId, accept: false,
        max: rewards.guild.maxMembers, allow: may('approve'), now: platform.now(),
      }));
    });

    app.post('/api/v1/guilds/:slug/invites', invite, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await player(request, reply, account, body(request)['handle']);
      if (!target) return reply;
      const me = await repo.accounts.get(account.userId);
      const result = await repo.guilds.invite({
        tenantId: account.tenantId, actorId: account.userId, actorHandle: me?.handle ?? '', slug: param(request, 'slug'), targetId: target.userId,
        allow: may('invite'), now: platform.now(),
      });
      if (result === 'ok' && me) {
        const guild = await repo.guilds.bySlug(account.tenantId, param(request, 'slug'));
        await platform.texts.social(target.userId, guildInvite(guild?.name ?? ''), { id: account.userId, handle: me.handle });
      }
      return answer(reply, request, result, { status: 'invited' }, 201);
    });

    // The invited player says no.
    app.delete('/api/v1/guilds/:slug/invites', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      return answer(reply, request, await repo.guilds.closeRequest({
        tenantId: account.tenantId, slug: param(request, 'slug'), userId: account.userId, kind: 'invite', status: 'declined', actorId: account.userId, now: platform.now(),
      }));
    });

    // An officer takes an invitation back.
    app.delete('/api/v1/guilds/:slug/invites/:handle', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await player(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      return answer(reply, request, await repo.guilds.closeRequest({
        tenantId: account.tenantId, slug: param(request, 'slug'), userId: target.userId, kind: 'invite', status: 'cancelled', actorId: account.userId,
        allow: may('invite'), now: platform.now(),
      }));
    });

    app.delete('/api/v1/guilds/:slug/members/:handle', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await player(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      return answer(reply, request, await repo.guilds.kick({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), targetId: target.userId, allow: may('kick') }));
    });

    app.put('/api/v1/guilds/:slug/members/:handle/role', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const role = body(request)['role'];
      if (role !== 'officer' && role !== 'member') return fail(reply, request, 422, 'VALIDATION_ERROR', 'A role is "officer" or "member". To change the owner, transfer the crew.');
      const target = await player(request, reply, account, param(request, 'handle'));
      if (!target) return reply;
      return answer(reply, request, await repo.guilds.setRole({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), targetId: target.userId, role }));
    });

    app.post('/api/v1/guilds/:slug/transfer', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const target = await player(request, reply, account, body(request)['handle']);
      if (!target) return reply;
      const result = await repo.guilds.transfer({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), targetId: target.userId });
      if (result === 'ok') await checkAchievements(platform, account.tenantId, target.userId);
      return answer(reply, request, result);
    });
  };
}
