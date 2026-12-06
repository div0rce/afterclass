// The root route. On the Afterclass platform host it is the platform homepage; on every game /
// university tenant host it is the canvas, for players and visitors alike (visitors sign in from it);
// an unknown host gets a 404.
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { resolveCurrentTenant } from '@/lib/tenant';
import { isPlatformHost } from '@/platform/host';
import { lineup, loadGames } from '@/platform/games';
import { Landing } from '@/platform/landing';
import { schemeFor, siteOrigins } from '@/platform/routes';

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
  if (!(await onPlatform())) {
    // An unknown host has no tenant and no default (TENANT-INV-1): nothing to show.
    if (!(await resolveCurrentTenant())) notFound();
    redirect('/canvas');
  }
  const now = requestTime();
  const head = await headers();
  // Game links follow the address this page was reached on (scheme and port included).
  const host = head.get('host') ?? '';
  const site = siteOrigins(host, schemeFor(host, head.get('x-forwarded-proto')));
  return <Landing lineup={lineup(loadGames(process.env, site.game), now)} now={now} />;
}
