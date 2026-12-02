// GET /live/quad — the landing page's refresh feed: Quad's real snapshot + counts (platform host only).
import { isPlatformHost } from '@/platform/host';
import { loadGames, withStatus } from '@/platform/games';
import { fetchQuadLive } from '@/platform/quad-live';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  if (!isPlatformHost(request.headers.get('host'))) return new Response(null, { status: 404 });
  const quad = withStatus(loadGames(), Date.now()).find((g) => g.id === 'quad');
  const live = quad?.playable ? await fetchQuadLive(quad.url) : null;
  if (!live) return Response.json({ error: 'unavailable' }, { status: 503 });
  return Response.json(live, { headers: { 'Cache-Control': 'no-store' } });
}
