// apps/api — GET /api/v1/arcade: the arcade page as data, for the iPhone app, which draws it in Swift
// (docs/IOS.md §1g). The website renders the same answer itself: the order, the words and which game can
// be opened come from one place (`@quad/config/lineup`), so the two never disagree. Public, and about the
// schedule alone: nothing in it is about who asks.
import type { FastifyPluginAsync } from 'fastify';
import { platformOrigin } from '@quad/config';
import { readArcade } from '@quad/config/lineup';

export function makeArcadeRoutes(now: () => number = Date.now): FastifyPluginAsync {
  return async (app) => {
    app.get('/api/v1/arcade', async (request, reply) => {
      const origin = (slug?: string): string => {
        const own = platformOrigin(request.headers.host, slug);
        // A local host is plain http unless it was asked over https (the app's pictures, docs/IOS.md §4).
        return request.protocol === 'https' ? own.replace(/^http:/, 'https:') : own;
      };
      return reply.header('Cache-Control', 'public, max-age=5').send(readArcade(now(), origin, origin()));
    });
  };
}
