// apps/api — the HTTP side of push (docs/NOTIFICATIONS.md §14): whether it is on, turning it on in
// this browser, turning it off everywhere, and the one counter an installed app reports.
import type { FastifyPluginAsync } from 'fastify';
import { platform as core, push as rules } from '@quad/core';
import type { Platform } from '../platform.js';
import { body, fail, noStore, requireAccount } from '../http.js';
import { campusZone } from '../streaks.js';

export function makePushRoutes(platform: Platform): FastifyPluginAsync {
  const { push } = platform;
  const read = { preHandler: platform.limit('push', 120, 60) };
  const write = { preHandler: platform.limit('push-write', 20, 3600) };
  const today = (tenantId: string): string => core.localDay(platform.now(), campusZone(tenantId));

  return async (app) => {
    app.get('/api/v1/push', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send((await push.state(account.userId)) satisfies rules.PushState);
    });

    // The browser has already asked the player and made the subscription; this keeps it.
    app.post('/api/v1/push', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const keys = (input['keys'] && typeof input['keys'] === 'object' ? input['keys'] : {}) as Record<string, unknown>;
      const problem = rules.endpointProblem(input['endpoint']) ?? rules.keysProblem(keys['p256dh'], keys['auth']);
      if (problem) return fail(reply, request, 422, 'VALIDATION_ERROR', problem);
      const result = await push.subscribe(
        { userId: account.userId, tenantId: account.tenantId, day: today(account.tenantId) },
        { endpoint: input['endpoint'] as string, keys: { p256dh: keys['p256dh'] as string, auth: keys['auth'] as string } },
      );
      if (result === 'unavailable') return fail(reply, request, 503, 'INTERNAL', 'Notifications are not available yet.');
      if (result === 'not_yet') return fail(reply, request, 409, 'CONFLICT', 'Finish a daily game first.', { reason: 'not_yet' });
      noStore(reply);
      return reply.send((await push.state(account.userId)) satisfies rules.PushState);
    });

    // Off: one request, every device, no questions.
    app.delete('/api/v1/push', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await push.off({ userId: account.userId, tenantId: account.tenantId, day: today(account.tenantId) });
      noStore(reply);
      return reply.send((await push.state(account.userId)) satisfies rules.PushState);
    });

    // This browser is signing out: it stops being one of the account's devices. The page calls this
    // just before it signs out, with the subscription the browser itself holds.
    app.post('/api/v1/push/leave', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const endpoint = body(request)['endpoint'];
      if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > rules.ENDPOINT_MAX) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That is not a subscription.');
      await push.signedOut(account.userId, endpoint);
      return reply.status(204).send();
    });

    // A browser that holds a subscription asks whether the account still has it: off on another
    // device took it away, and this one is then offered the key again. A POST, so the address is
    // never in a URL or a log. It changes nothing and a page asks it on opening, so it spends the
    // read budget: looking at Settings can never use up what turning push off needs.
    app.post('/api/v1/push/here', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const endpoint = body(request)['endpoint'];
      if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > rules.ENDPOINT_MAX) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That is not a subscription.');
      return reply.send({ here: await push.here(account.userId, endpoint) });
    });

    // A browser saw Afterclass open from a Home Screen for the first time: one more for the day.
    app.post('/api/v1/app/installed', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!(await platform.repo.accounts.isSynthetic(account.userId))) push.count(today(account.tenantId), account.tenantId, 'installed');
      return reply.status(204).send();
    });
  };
}
