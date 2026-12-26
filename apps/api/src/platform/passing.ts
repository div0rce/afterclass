// apps/api — passing (docs/PASSING.md): two players who were near each other get one pass for the day.
//
//   GET    /api/v1/passing         whether it is on, and what stands in the way of turning it on
//   POST   /api/v1/passing         turn it on (the player said yes on its own screen)
//   DELETE /api/v1/passing         turn it off: the codes are deleted and nobody sees this player again
//   POST   /api/v1/passing/codes   the codes this player's phone broadcasts, a day of them
//   POST   /api/v1/passing/heard   the codes the phone heard. Always 204: it never says what matched,
//                                  or a phone could be used to ask who is standing here
//   GET    /api/v1/passing/passed  who the player passed today and yesterday, once their bell has rung
import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { passing as rules, platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { registerMomentRelation } from './moments.js';
import { body, cardsOf, fail, noStore, requireAccount } from './http.js';
import { campusZone } from './streaks.js';

const DAY_MS = 86_400_000;
const PASSED_MAX = rules.DAILY_CAP * rules.PASSED_DAYS;
const SWEEP_EVERY_MS = 60 * 60_000;

const daysBefore = (platform: Platform, tenantId: string, days: number): string => {
  const today = contracts.localDay(platform.now(), campusZone(tenantId));
  return new Date(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);
};

/**
 * Everyone in `userIds` was together just now: a pass between each two of them, under the same rules
 * as a heard code. A game that ends in one room calls this (docs/PASSING.md §1). Never throws.
 */
export async function passTogether(platform: Platform, input: { readonly tenantId: string; readonly userIds: readonly string[]; readonly source: rules.PassSource }): Promise<void> {
  const at = platform.now();
  try {
    await platform.repo.passing.together({ ...input, at, day: contracts.localDay(at, campusZone(input.tenantId)) });
  } catch (err) {
    platform.warn('passes for a room could not be stored', err);
  }
}

/** The timed pass: delete codes nobody can still report and passes past their keep, at most once an hour. */
export function createPassingSweep(platform: Platform): () => Promise<void> {
  let sweptAt = Number.NEGATIVE_INFINITY;
  return async () => {
    const now = platform.now().getTime();
    if (now - sweptAt < SWEEP_EVERY_MS) return;
    await platform.repo.passing.sweep({
      codesBefore: new Date(now - rules.CODE_KEEP_MS),
      passesBefore: new Date(now - rules.PASS_KEEP_DAYS * DAY_MS).toISOString().slice(0, 10),
    });
    sweptAt = now;
  };
}

export function makePassingRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  // The feed's "You passed @ana." (docs/MOMENTS.md §4): only a pass whose bell has rung.
  registerMomentRelation('passed', async ({ tenantId, readerId, ownerIds }) => new Set(await repo.passing.passedAmong(tenantId, readerId, ownerIds, platform.now())));
  const read = { preHandler: platform.limit('passing', 120, 60) };
  const write = { preHandler: platform.limit('passing-write', 20, 3600) };
  const codes = { preHandler: platform.limit('passing-codes', 30, 3600) };
  const heard = { preHandler: platform.limit('passing-heard', 120, 3600) };

  const stateOf = async (userId: string): Promise<rules.PassingState> => {
    const { on, adult } = await repo.passing.state(userId);
    return { on, needs: adult ? null : 'age' };
  };

  return async (app) => {
    app.get('/api/v1/passing', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send(await stateOf(account.userId));
    });

    app.post('/api/v1/passing', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!(await repo.passing.turnOn(account.userId, platform.now()))) {
        return fail(reply, request, 409, 'CONFLICT', 'Passing is for players who are 18 or older.', { reason: 'age' });
      }
      noStore(reply);
      return reply.send(await stateOf(account.userId));
    });

    app.delete('/api/v1/passing', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await repo.passing.turnOff(account.userId);
      noStore(reply);
      return reply.send(await stateOf(account.userId));
    });

    app.post('/api/v1/passing/codes', codes, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const fresh = rules.issueSlots(platform.now()).map((slot) => ({ slot, code: rules.codeFrom(randomBytes(rules.CODE_BYTES)) }));
      const held = await repo.passing.issue(account.userId, fresh);
      if (!held) return fail(reply, request, 409, 'CONFLICT', 'Passing is off.', { reason: 'off' });
      noStore(reply);
      return reply.send({
        service: rules.SERVICE_UUID,
        characteristic: rules.CODE_UUID,
        codes: held.map((c) => ({ code: c.code, from: c.slot.toISOString(), until: new Date(c.slot.getTime() + rules.ROTATE_MS).toISOString() })),
      } satisfies rules.CodesResponse);
    });

    app.post('/api/v1/passing/heard', heard, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const list = rules.cleanHeard(body(request)['heard'], platform.now());
      if (!list) return fail(reply, request, 422, 'VALIDATION_ERROR', 'heard is a list of codes and when each was heard.');
      const zone = campusZone(account.tenantId);
      await repo.passing.heard({ tenantId: account.tenantId, userId: account.userId, heard: list, dayOf: (at) => contracts.localDay(at, zone) });
      return reply.status(204).send();
    });

    app.get('/api/v1/passing/passed', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const rows = await repo.passing.passed({
        tenantId: account.tenantId, userId: account.userId, since: daysBefore(platform, account.tenantId, rules.PASSED_DAYS - 1), now: platform.now(), limit: PASSED_MAX,
      });
      const cards = await repo.accounts.cards(rows.map((r) => r.userId));
      noStore(reply);
      return reply.send({ passed: cardsOf(rows, cards).map((r) => ({ player: r.card, day: r.day, days: r.days })) } satisfies rules.PassedResponse);
    });
  };
}
