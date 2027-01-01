// apps/api — games for players who have said they are 18 or over (ADR-0050). The registry marks one
// with `adults`; everything that would name it, list it or deal it asks here first, so a player who
// has not said so is never shown that it exists. Nobody is asked anything here: the answer is the one
// the account already holds.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { platform as contracts, runs } from '@quad/core';
import { campusOffers, forAdults } from '@quad/config';
import { adultCovers } from '@quad/config/lineup';
import { noStore } from './http.js';
import type { Platform } from './platform.js';

/** The iPhone app. Its store listing has to declare what such a game is about before the app may open one, so until then it has none. */
export const fromApp = (request: FastifyRequest): boolean => /\bAfterclassApp\//.test(request.headers['user-agent'] ?? '');

/** What an account has said about its age. */
export async function ageStanding(platform: Platform, userId: string): Promise<runs.Standing> {
  const age = (await platform.repo.accounts.get(userId))?.age ?? null;
  return age === 'adult' ? 'player' : age === 'minor' ? 'minor' : 'age';
}

/** Whether this reader may be told about a game at all. Asks the database only for a game that is marked. */
export async function mayKnow(platform: Platform, game: string, reader: { readonly userId: string | null; readonly inApp: boolean }): Promise<boolean> {
  if (!forAdults(game)) return true;
  return !reader.inApp && reader.userId !== null && (await ageStanding(platform, reader.userId)) === 'player';
}

/** The ids, out of these, of the games a reader may not be told about. */
export async function unknownTo(platform: Platform, games: Iterable<string>, reader: { readonly userId: string | null; readonly inApp: boolean }): Promise<ReadonlySet<string>> {
  const marked = [...new Set(games)].filter(forAdults);
  if (marked.length === 0) return new Set();
  return (await mayKnow(platform, marked[0] as string, reader)) ? new Set() : new Set(marked);
}

/**
 * GET /api/v1/arcade/adults: the covers the public arcade leaves out, for a reader who may see them.
 * Anyone else is sent an empty list, which says nothing about why.
 */
export function makeAdultArcadeRoutes(platform: Platform): FastifyPluginAsync {
  const read = { preHandler: platform.limit('arcade-adults', 120, 60) };
  return async (app) => {
    app.get('/api/v1/arcade/adults', read, async (request, reply) => {
      const { account } = request;
      const covers = account ? adultCovers().filter((c) => campusOffers(account.tenantId, c.key)) : [];
      const hidden = account ? await unknownTo(platform, covers.map((c) => c.key), { userId: account.userId, inApp: fromApp(request) }) : new Set<string>();
      noStore(reply);
      return reply.send({ shelf: covers.filter((c) => !hidden.has(c.key)) } satisfies contracts.ArcadeAdultsResponse);
    });
  };
}
