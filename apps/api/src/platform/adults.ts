// apps/api — games for players who have said they are 18 or over (ADR-0050). The registry marks one
// with `adults`; everything that would name it, list it or deal it asks here first, so a player who
// has not said so is never shown that it exists. Nobody is asked anything here: the answer is the one
// the account already holds.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { platform as contracts, runs } from '@quad/core';
import { campusOffers, forAdults } from '@quad/config';
import { inAppToo } from '@quad/config/games';
import { adultCovers } from '@quad/config/lineup';
import { noStore } from './http.js';
import type { Platform } from './platform.js';

/** The iPhone app. It has a game for adults only once an operator has switched it on there too (`inAppToo`, ADR-0062). */
export const fromApp = (request: FastifyRequest): boolean => /\bAfterclassApp\//.test(request.headers['user-agent'] ?? '');

/** What an account has said about its age. */
export async function ageStanding(platform: Platform, userId: string): Promise<runs.Standing> {
  const age = (await platform.repo.accounts.get(userId))?.age ?? null;
  return age === 'adult' ? 'player' : age === 'minor' ? 'minor' : 'age';
}

export interface AdultReader {
  readonly userId: string | null;
  readonly inApp: boolean;
}

/** Whether this reader may be told about a game at all. */
export async function mayKnow(platform: Platform, game: string, reader: AdultReader): Promise<boolean> {
  return !(await unknownTo(platform, [game], reader)).has(game);
}

/** The ids, out of these, of the games a reader may not be told about. Asks the database only when one is marked and could be told. */
export async function unknownTo(platform: Platform, games: Iterable<string>, reader: AdultReader): Promise<ReadonlySet<string>> {
  const marked = [...new Set(games)].filter(forAdults);
  const kept = marked.filter((id) => reader.inApp && !inAppToo(id));
  if (kept.length === marked.length) return new Set(kept);
  const adult = reader.userId !== null && (await ageStanding(platform, reader.userId)) === 'player';
  return new Set(adult ? kept : marked);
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
      const covers = account ? adultCovers(process.env, fromApp(request)).filter((c) => campusOffers(account.tenantId, c.key)) : [];
      const hidden = account ? await unknownTo(platform, covers.map((c) => c.key), { userId: account.userId, inApp: fromApp(request) }) : new Set<string>();
      noStore(reply);
      return reply.send({ shelf: covers.filter((c) => !hidden.has(c.key)) } satisfies contracts.ArcadeAdultsResponse);
    });
  };
}
