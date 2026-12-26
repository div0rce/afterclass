// apps/api — streaks, freezes, dailies and the comeback bonus (docs/RETENTION.md). The server keeps
// the streak: a play moves it (`trackStreak`, a follow-up in play.ts), a player only reads it and
// buys freezes. Every ticket goes through the ledger under a key naming what paid it, so nothing is
// paid twice however often a play is reported. Tickets only: no money is taken here (ADR-0015).
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type tenant } from '@quad/core';
import { listTenants } from '@quad/config';
import type { LedgerInput } from '@quad/db';
import { readIdempotencyKey } from '../routes/idempotency.js';
import { fail, noStore, requireAccount } from './http.js';
import type { Platform } from './platform.js';
import type { Play } from './play.js';

/** The campus clock a university's day follows. A tenant that names none runs on UTC. */
export function campusZone(tenantId: string): string {
  return listTenants().find((t) => t.id === tenantId)?.timeZone ?? 'UTC';
}

/** Where the campus is, for its sunrise and sunset. A tenant that says nothing is put on the zero meridian, 40 degrees north. */
export function campusPlace(tenantId: string): tenant.CampusPlace {
  return listTenants().find((t) => t.id === tenantId)?.place ?? { lat: 40, lon: 0 };
}

const dailyLabel = (count: number): string => (count === 1 ? 'Play any Afterclass game' : `Score ${count} points today on any game`);

/** A play moves the streak and pays any daily it completes and a comeback bonus it earns. */
export async function trackStreak(platform: Platform, play: Play): Promise<void> {
  if (play.score <= 0) return;
  const rules = platform.rewards.retention;
  const today = contracts.localDay(play.at, campusZone(play.tenantId));
  const todays = contracts.dailiesFor(rules, play.tenantId, today);
  let outcome: contracts.PlayOutcome | null = null;
  await platform.repo.streaks.play(play.userId, play.at, (row) => {
    outcome = contracts.onPlay(row, today, play.score, rules, todays);
    if (!outcome) return null;
    const ref = { userId: play.userId, refType: 'streak' } as const;
    const pay: LedgerInput[] = outcome.completed
      .filter((d) => d.tickets > 0)
      .map((d) => ({ ...ref, delta: d.tickets, kind: 'streak.daily', idempotencyKey: `daily:${today}:${d.count}`, refId: today, memo: `Daily: ${dailyLabel(d.count)}` }));
    if (outcome.comebackFrom) {
      pay.push({ ...ref, delta: rules.comeback, kind: 'streak.comeback', idempotencyKey: `comeback:${outcome.comebackFrom}`, refId: outcome.comebackFrom, memo: 'Welcome back' });
    }
    return { next: outcome.next, pay };
  });
  const done = outcome as contracts.PlayOutcome | null;
  if (!done) return;
  const { notify } = platform.repo.progress;
  if (done.froze > 0) await notify(play.userId, 'streak.freeze', { used: done.froze, days: done.next.current, left: done.next.freezes });
  if (done.earnedFreeze) await notify(play.userId, 'streak.earned', { days: done.next.current, held: done.next.freezes });
  if (done.comebackFrom) await notify(play.userId, 'streak.comeback', { tickets: rules.comeback });
}

/** What the streak card shows: the true count, today's dailies with progress, and the rules. */
export function streakView(row: contracts.StreakState, tenantId: string, now: Date, rules: contracts.StreakRules): contracts.StreakResponse {
  const zone = campusZone(tenantId);
  const day = contracts.localDay(now, zone);
  const view = contracts.viewStreak(row, day, rules);
  return {
    ...view,
    maxFreezes: rules.maxFreezes,
    freezePrice: rules.freezePrice,
    freezeEvery: rules.freezeEvery,
    comebackTickets: rules.comeback,
    comebackAfterDays: rules.comebackAfterDays,
    comebackCooldownDays: rules.comebackCooldownDays,
    day,
    endsAt: contracts.nextMidnight(now, zone).toISOString(),
    timeZone: zone,
    dailies: contracts.dailiesFor(rules, tenantId, day).map((d) => ({
      id: `${day}:${d.count}`,
      label: dailyLabel(d.count),
      goal: d.count,
      progress: Math.min(view.todayScore, d.count),
      tickets: d.tickets,
      done: view.todayScore >= d.count,
    })),
    rules: contracts.streakRules(rules),
    freezeRule: contracts.FREEZE_RULE,
    standing: contracts.streakStanding(view),
  };
}

export function makeStreakRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('streak', 240, 60) };
  const buy = { preHandler: platform.limit('streak-buy', 30, 60) };
  return async (app) => {
    app.get('/api/v1/streak', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const row = await repo.streaks.get(account.userId);
      noStore(reply);
      return reply.send(streakView(row, account.tenantId, platform.now(), platform.rewards.retention));
    });

    // The charge is the reward table's price, never a client's. `expectedPrice` only lets a player
    // refuse a price they were not shown (the table can change on a restart while the shop is open).
    app.post('/api/v1/streak/freezes', buy, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const key = readIdempotencyKey(request);
      if (!key.ok) return fail(reply, request, 422, 'VALIDATION_ERROR', key.message);
      const expected = (request.body as Record<string, unknown> | null | undefined)?.['expectedPrice'];
      if (expected !== undefined && !(typeof expected === 'number' && Number.isInteger(expected) && expected >= 0)) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'expectedPrice must be a whole number of tickets.');
      }
      const { freezePrice: price, maxFreezes: max } = platform.rewards.retention;
      const result = await repo.streaks.buyFreeze({ userId: account.userId, key: key.key, price, max, now: platform.now(), ...(expected !== undefined ? { expectedPrice: expected } : {}) });
      noStore(reply);
      switch (result.kind) {
        case 'ok':
          return reply.status(201).send({ freezes: result.freezes, balance: result.balance, price } satisfies contracts.BuyFreezeResponse);
        case 'full':
          return fail(reply, request, 409, 'CONFLICT', `You already hold ${max} freezes, the most you can.`, { reason: 'full', freezes: result.freezes });
        case 'insufficient':
          return fail(reply, request, 409, 'CONFLICT', `Not enough tickets: you need ${price - result.balance} more.`, { reason: 'insufficient', balance: result.balance, price });
        case 'price_changed':
          return fail(reply, request, 409, 'CONFLICT', `The price changed. It is ${result.price} tickets now.`, { reason: 'price_changed', price: result.price });
      }
    });
  };
}
