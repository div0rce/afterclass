// apps/api — the money ledger (ADR-0033, docs/PAYMENTS.md §15): every payment received or taken
// back, as one event tied to the offer its payer was last shown.
//
//   the timed pass            posts what the records say was paid and has no event yet
//   GET /api/v1/staff/money  totals by source, and whether the ledger and the records agree
//   GET /api/v1/staff/leaks  money that nearly came in and did not, ranked (ADR-0038)
//
// Nothing here talks to Stripe and nothing is written on a request. The webhook keeps the records
// (a paid purchase, a paid invoice, a subscription's paid period); this reads them.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { intParam, noStore, query, requireStaff } from './http.js';
import { plusPrice } from './plus.js';

/** How often the timed pass posts. A payment is in the ledger within this of being on record. */
export const POST_EVERY_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** The longest window the staff read takes. */
export const MONEY_MAX_DAYS = 400;

/** The timed pass: post at most once every POST_EVERY_MS. A failure is logged and tried again. */
export function createMoneyPass(platform: Pick<Platform, 'repo' | 'now' | 'warn'>): () => Promise<void> {
  let postedAt = 0;
  return async () => {
    const now = platform.now();
    if (now.getTime() - postedAt < POST_EVERY_MS) return;
    postedAt = now.getTime();
    try {
      await platform.repo.money.post(now);
    } catch (err) {
      postedAt = 0;
      platform.warn('money: could not post', err);
    }
  };
}

/** Money that nearly came in, ranked, for one campus or (null) all. */
export async function findLeaks(platform: Platform, now: Date, tenantId: string | null): Promise<contracts.Leak[]> {
  const price = await plusPrice(platform);
  return contracts.rankLeaks(await platform.repo.leaks.find({ now, tenantId, plusCents: price?.currency === 'usd' ? price.amountCents : null }));
}

export function makeMoneyRoutes(platform: Platform): FastifyPluginAsync {
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  return async (app) => {
    app.get('/api/v1/staff/money', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const q = query(request);
      const days = intParam(q['days'], 30, 1, MONEY_MAX_DAYS);
      // An admin sees their own campus whatever they ask for; only the operator sees others.
      const operator = account.role === 'operator';
      const tenantId = operator ? (q['campus'] ? q['campus'] : null) : account.tenantId;
      const since = new Date(platform.now().getTime() - days * DAY_MS);
      const [rows, audit] = await Promise.all([platform.repo.money.totals(since, tenantId), platform.repo.money.audit(platform.now(), tenantId)]);
      noStore(reply);
      return reply.send({ since: since.toISOString(), days, campus: tenantId, lines: contracts.moneyLines(rows), audit } satisfies contracts.StaffMoneyResponse);
    });

    app.get('/api/v1/staff/leaks', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const campus = query(request)['campus'];
      const tenantId = account.role === 'operator' ? (campus ? campus : null) : account.tenantId;
      const now = platform.now();
      const leaks = await findLeaks(platform, now, tenantId);
      noStore(reply);
      return reply.send({ at: now.toISOString(), campus: tenantId, leaks } satisfies contracts.StaffLeaksResponse);
    });
  };
}
