import { headers } from 'next/headers';
import { lineup, loadGames } from '@/platform/games';
import { schemeFor, siteOrigins } from '@/platform/routes';
import { ScoresRoom } from '@/platform/scores';

/** Request time, read once per render (kept out of the component body for render purity). */
function requestTime(): number {
  return Date.now();
}

// An empty board leads straight to the game it counts. The link to Quad follows the address this page
// was reached on, as the feed's does.
export default async function ScoresPage() {
  const head = await headers();
  const host = head.get('host') ?? '';
  const site = siteOrigins(host, schemeFor(host, head.get('x-forwarded-proto')));
  const quad = lineup(loadGames(process.env, site.game, site.platform), requestTime()).games.find((g) => g.id === 'quad' && g.playable);
  return <ScoresRoom quadUrl={quad?.url ?? null} />;
}
