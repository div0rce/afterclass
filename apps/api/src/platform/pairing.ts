// apps/api — pairing (docs/PAIRING.md). Guild recruiting: a player says they are looking for a guild,
// guilds with an open seat see them, and they see those guilds, each list ranked by how their play
// days and games line up. The duo queue: pairs two waiting players for a future duo mode, off until
// the reward table turns it on. Every list is one university's, real players only.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts, type domain } from '@quad/core';
import { currentGame, getGame } from '@quad/config';
import type { DuoRow } from '@quad/db';
import type { Platform } from './platform.js';
import { campusZone } from './streaks.js';
import { body, fail, noStore, param, requireAccount, toCard, weekStart } from './http.js';
import { guildSummaries, permissionsOf } from './guilds.js';

const DAY_MS = 86_400_000;

/** The first day of the look-back window, as a UTC date. */
function lookbackStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (contracts.PAIRING_LOOKBACK_DAYS - 1) * DAY_MS);
}

/** The timed pass (docs/PAIRING.md §3): lapsed places in the duo queue and old pairs are deleted. */
export async function runPairingSweep(platform: Platform): Promise<void> {
  const { duoWaitSeconds, duoRepeatHours } = platform.rewards.pairing;
  await platform.repo.pairing.duoSweep({ now: platform.now(), waitMs: duoWaitSeconds * 1000, repeatMs: duoRepeatHours * 3_600_000 });
}

export function makePairingRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const read = { preHandler: platform.limit('pairing-read', 60, 60) };
  const write = { preHandler: platform.limit('pairing', 30, 60) };
  const duoOn = (): boolean => rewards.pairing.duo === 1;
  const waitMs = (): number => rewards.pairing.duoWaitSeconds * 1000;
  const empty: contracts.PlaySignals = { days: [], games: [] };

  /** Guilds with an open seat, best match for the player's schedule first. */
  async function seeking(account: domain.Account): Promise<contracts.GuildSeekingResponse> {
    const lookbackDays = contracts.PAIRING_LOOKBACK_DAYS;
    const on = await repo.pairing.seeking(account.tenantId, account.userId);
    if (!on) return { on, lookbackDays };
    if (await repo.guilds.membership(account.tenantId, account.userId)) return { on, guilds: [], lookbackDays };
    const now = platform.now();
    const open = await repo.pairing.openGuilds(account.tenantId, account.userId, rewards.guild.maxMembers);
    const signals = await repo.pairing.signals(account.tenantId, [account.userId, ...open.flatMap((g) => g.members)], lookbackStart(now));
    const mine = signals.get(account.userId) ?? empty;
    const scored = open.map((g) => ({ id: g.id, fit: contracts.affinity(mine, contracts.mergeSignals(g.members.map((m) => signals.get(m) ?? empty))) }));
    const top = contracts.rankByAffinity(scored, (g) => g.fit, (g) => g.id).slice(0, rewards.pairing.suggestions);
    const [rows, scores] = await Promise.all([
      repo.guilds.byIds(top.map((g) => g.id)),
      repo.guilds.scores(account.tenantId, currentGame().id, weekStart(now, campusZone(account.tenantId)), rewards.guild.scoreTop, rewards.guild.scoreMemberCap, { campus: true }),
    ]);
    const summaries = await guildSummaries(platform, rows, scores);
    return {
      on,
      guilds: top.flatMap((g) => {
        const guild = summaries.get(g.id);
        return guild ? [{ guild, sharedDays: g.fit.sharedDays, sharedGames: g.fit.sharedGames }] : [];
      }),
      lookbackDays,
    };
  }

  async function duoView(row: DuoRow): Promise<contracts.DuoStatus> {
    if (row.state === 'idle') return row.timedOut ? { state: 'idle', timedOut: true } : { state: 'idle' };
    if (row.state === 'waiting') return { state: 'waiting', mode: row.mode, since: row.since.toISOString(), expiresAt: new Date(row.since.getTime() + waitMs()).toISOString() };
    const card = (await repo.accounts.cards([row.partnerId])).get(row.partnerId);
    return card ? { state: 'paired', mode: row.mode, at: row.at.toISOString(), partner: toCard(card) } : { state: 'idle' };
  }

  function refuseDuo(reply: FastifyReply, request: FastifyRequest): FastifyReply {
    return fail(reply, request, 404, 'NOT_FOUND', 'Duo pairing is not open.');
  }

  return async (app) => {
    app.get('/api/v1/pairing/guild', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send(await seeking(account));
    });

    app.put('/api/v1/pairing/guild', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const on = body(request)['on'];
      if (typeof on !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say on or off.');
      if (on && (await repo.guilds.membership(account.tenantId, account.userId))) return fail(reply, request, 409, 'CONFLICT', 'You are in a guild already.');
      await repo.pairing.setSeeking(account.tenantId, account.userId, on, platform.now());
      noStore(reply);
      return reply.send(await seeking(account));
    });

    // Players looking for a guild, for a member who may invite, while the guild has an open seat.
    app.get('/api/v1/guilds/:slug/recruits', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const g = await repo.guilds.bySlug(account.tenantId, param(request, 'slug'));
      const mine = await repo.guilds.membership(account.tenantId, account.userId);
      if (!g || g.status !== 'active' || mine?.guildId !== g.id) return fail(reply, request, 404, 'NOT_FOUND', 'No such guild.');
      if (!contracts.guildCan(mine.role as contracts.GuildRole, permissionsOf(g.permissions), 'invite')) return fail(reply, request, 403, 'FORBIDDEN', 'You cannot invite players to this guild.');
      const lookbackDays = contracts.PAIRING_LOOKBACK_DAYS;
      noStore(reply);
      if (g.members >= rewards.guild.maxMembers) return reply.send({ recruits: [], lookbackDays } satisfies contracts.GuildRecruitsResponse);
      const roster = await repo.guilds.roster(g.id);
      const owner = roster.find((m) => m.role === 'owner')?.userId;
      const ids = await repo.pairing.seekers(account.tenantId, g.id, [account.userId, ...(owner ? [owner] : [])]);
      const signals = await repo.pairing.signals(account.tenantId, [...ids, ...roster.map((m) => m.userId)], lookbackStart(platform.now()));
      const theirs = contracts.mergeSignals(roster.map((m) => signals.get(m.userId) ?? empty));
      const scored = ids.map((id) => ({ id, fit: contracts.affinity(signals.get(id) ?? empty, theirs) }));
      const top = contracts.rankByAffinity(scored, (s) => s.fit, (s) => s.id).slice(0, rewards.pairing.suggestions);
      const cards = await repo.accounts.cards(top.map((s) => s.id));
      const recruits = top.flatMap((s) => {
        const card = cards.get(s.id);
        return card ? [{ card: toCard(card), sharedDays: s.fit.sharedDays, sharedGames: s.fit.sharedGames }] : [];
      });
      return reply.send({ recruits, lookbackDays } satisfies contracts.GuildRecruitsResponse);
    });

    app.get('/api/v1/pairing/duo', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      if (!duoOn()) return reply.send({ state: 'off' } satisfies contracts.DuoStatus);
      return reply.send(await duoView(await repo.pairing.duoStatus(account.userId, platform.now(), waitMs())));
    });

    app.post('/api/v1/pairing/duo', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!duoOn()) return refuseDuo(reply, request);
      const mode = body(request)['mode'];
      if (typeof mode !== 'string' || !getGame(mode)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown game.');
      const row = await repo.pairing.duoJoin({
        tenantId: account.tenantId, userId: account.userId, mode, now: platform.now(), waitMs: waitMs(), repeatMs: rewards.pairing.duoRepeatHours * 3_600_000,
      });
      noStore(reply);
      return reply.send(await duoView(row));
    });

    app.delete('/api/v1/pairing/duo', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!duoOn()) return refuseDuo(reply, request);
      await repo.pairing.duoLeave(account.userId);
      return reply.send({ state: 'idle' } satisfies contracts.DuoStatus);
    });
  };
}
