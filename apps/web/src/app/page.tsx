// The root route. On the Afterclass platform host it is the platform landing page; on every game /
// university tenant host it is the existing Quad router (signed-in → /home, visitors → /welcome).
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { RootRouter } from '@/home/root-router';
import { isPlatformHost } from '@/platform/host';
import { lineup, loadGames } from '@/platform/games';
import { fetchQuadLive } from '@/platform/quad-live';
import { Landing } from '@/platform/landing';

// The schedule and live preview are read per request, so a config change never needs a rebuild.
export const dynamic = 'force-dynamic';

/** Request time, read once per render (kept out of the component body for render purity). */
function requestTime(): number {
  return Date.now();
}

async function onPlatform(): Promise<boolean> {
  return isPlatformHost((await headers()).get('host'));
}

export async function generateMetadata(): Promise<Metadata> {
  if (!(await onPlatform())) return {};
  return {
    title: 'Afterclass — college has a multiplayer mode',
    description: 'A new campus-wide game for Rutgers every week. Week 01 is Quad: one campus, one canvas.',
  };
}

export default async function RootPage() {
  if (!(await onPlatform())) return <RootRouter />;
  const now = requestTime();
  const games = lineup(loadGames(), now);
  const quad = games.games.find((g) => g.id === 'quad');
  const live = quad?.playable ? await fetchQuadLive(quad.url) : null;
  return <Landing lineup={games} live={live} now={now} />;
}
