// The root route. On the Afterclass platform host it is the platform homepage; on every game /
// university tenant host it is the existing Quad router (signed-in → /home, visitors → /welcome).
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { RootRouter } from '@/home/root-router';
import { isPlatformHost } from '@/platform/host';
import { lineup, loadGames } from '@/platform/games';
import { Landing } from '@/platform/landing';

// The schedule is read per request, so a config change never needs a rebuild.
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
    title: 'Afterclass',
    description: 'A new campus-wide game every week. Out now: Quad. One campus, one canvas.',
  };
}

export default async function RootPage() {
  if (!(await onPlatform())) return <RootRouter />;
  const now = requestTime();
  return <Landing lineup={lineup(loadGames(), now)} now={now} />;
}
