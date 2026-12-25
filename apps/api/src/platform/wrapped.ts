// apps/api — Semester Wrapped (docs/WRAPPED.md): what the signed-in player did this term, one number
// to a card.
//
//   GET /api/v1/wrapped   the player's own cards, once the term's last day of classes has come.
//
// The campus calendar decides the term and the day it opens (`wrapped.wrappedAt`). Every number is
// counted here from stored rows, over a span that closed before the cards opened, so a card reads the
// same each time it is drawn. Nothing is stored and nobody else's numbers are ever read: there is no
// address that shows one player's Wrapped to another.
import type { FastifyPluginAsync } from 'fastify';
import { wrapped as rules } from '@quad/core';
import { WRAPPED_SINCE, campusCalendar, getTenantById, universityName } from '@quad/config';
import type { Platform } from './platform.js';
import { noStore, requireAccount } from './http.js';

function campusName(tenantId: string): string {
  const campus = getTenantById(tenantId as Parameters<typeof getTenantById>[0]);
  return campus ? universityName(campus) : '';
}

/** The term whose Wrapped is open at this campus at `now`, read from the calendar alone: no row is counted. Null before it opens. */
export function wrappedOpen(tenantId: string, now: Date): Pick<rules.WrappedTerm, 'code' | 'title' | 'opensOn'> | null {
  const at = rules.wrappedAt(campusCalendar(tenantId), now.getTime(), WRAPPED_SINCE[tenantId]);
  return at.state === 'open' ? { code: at.term.code, title: at.term.title, opensOn: at.term.opensOn } : null;
}

/** One player's Wrapped at `now`. Cards only once it is open. */
export async function wrappedFor(platform: Platform, account: { readonly userId: string; readonly tenantId: string }, now: Date): Promise<rules.WrappedResponse> {
  const campus = campusName(account.tenantId);
  // A campus with no calendar has no terms, so it has no Wrapped: never another campus's dates.
  const at = rules.wrappedAt(campusCalendar(account.tenantId), now.getTime(), WRAPPED_SINCE[account.tenantId]);
  if (at.state === 'none') return { state: 'none', campus, term: null, cards: [] };
  const { term } = at;
  const shown = { code: term.code, title: term.title, opensOn: term.opensOn };
  if (at.state === 'early') return { state: 'early', campus, term: shown, cards: [] };
  const stats = await platform.repo.wrapped.stats({
    userId: account.userId, tenantId: account.tenantId,
    from: new Date(term.from), to: new Date(term.to), startsOn: term.startsOn, opensOn: term.opensOn,
  });
  return { state: 'open', campus, term: shown, cards: rules.cardsOf(stats) };
}

export function makeWrappedRoutes(platform: Platform): FastifyPluginAsync {
  // Eight counts a read; a page and its share images ask a handful of times.
  const read = { preHandler: platform.limit('wrapped', 60, 60) };

  return async (app) => {
    app.get('/api/v1/wrapped', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send(await wrappedFor(platform, account, platform.now()));
    });
  };
}
