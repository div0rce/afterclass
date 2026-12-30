// apps/api — `?as=reel`: the feed as the iPhone app reads it (docs/FEED.md §12). The site is sent what
// a card is about and draws it; the app is sent the card finished (`reelOf`, `reelMixOf` in
// @quad/core): its words, the drawing in its scene and what its key opens. The same reads fill both, so
// the two never show a reader different cards. What a finished card leads to outside the platform,
// Quad's canvas and this week's game, is read from the lineup the site and the arcade read.
import type { FastifyRequest } from 'fastify';
import type { feed as rules } from '@quad/core';
import { platformOrigin } from '@quad/config';
import { loadGames } from '@quad/config/games';
import { endOf, lineup } from '@quad/config/lineup';
import { query } from './http.js';
import { campusZone } from './streaks.js';

/** The app asked for finished cards, or for the words of what a played card did. */
export const asReel = (request: FastifyRequest): boolean => query(request)['as'] === 'reel';

/** What the cards of one request need besides themselves, on the host it was asked on. */
export function reelContext(request: FastifyRequest, tenantId: string, now: Date): { readonly ctx: rules.FaceContext; readonly week: rules.ReelWeek | null } {
  const origin = (slug?: string): string => {
    const own = platformOrigin(request.headers.host, slug);
    return request.protocol === 'https' ? own.replace(/^http:/, 'https:') : own;
  };
  const games = lineup(loadGames(process.env, origin, origin()), now.getTime());
  const quad = games.games.find((g) => g.id === 'quad' && g.playable);
  const on = games.featured?.playable ? games.featured : null;
  return {
    ctx: { now: now.getTime(), zone: campusZone(tenantId), quadUrl: quad?.url ?? null },
    week: on ? { id: on.id, name: on.name, tagline: on.tagline, url: on.url, endsAt: endOf(on) } : null,
  };
}
