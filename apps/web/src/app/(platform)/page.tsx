// The root route. On the Afterclass platform host it is the platform homepage; on every game /
// university tenant host it is the canvas, for players and visitors alike (visitors sign in from it);
// an unknown host gets a 404.
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { resolveCurrentTenant } from '@/lib/tenant';
import { isPlatformHost } from '@/platform/host';
import { dailyGameEnabled, lineup, loadGames } from '@/platform/games';
import { Landing } from '@/platform/landing';
import { INVITED } from '@/og/invited';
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

type Props = { readonly searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  if (!(await onPlatform())) return {};
  // An invite link (/r/CODE) lands here with ?invited=1: its preview says so.
  if ((await searchParams)['invited'] === '1') {
    return { ...INVITED, title: { absolute: INVITED.title } };
  }
  return {};
}

/** The campaign tags an invite or campaign link landed with, kept through the redirect to the game. */
const TAGS = ['utm_source', 'utm_medium', 'utm_campaign'] as const;

export default async function RootPage({ searchParams }: Props) {
  if (!(await onPlatform())) {
    // An unknown host has no tenant and no default (TENANT-INV-1): nothing to show.
    if (!(await resolveCurrentTenant())) notFound();
    const params = await searchParams;
    const kept = new URLSearchParams();
    for (const t of TAGS) if (typeof params[t] === 'string') kept.set(t, params[t]);
    // Arrival on /canvas reads these, so a game invite's open is counted (docs/ANALYTICS.md §13).
    redirect(kept.size ? `/canvas?${kept}` : '/canvas');
  }
  const now = requestTime();
  const head = await headers();
  // Game links follow the address this page was reached on (scheme and port included).
  const host = head.get('host') ?? '';
  const site = siteOrigins(host, schemeFor(host, head.get('x-forwarded-proto')));
  return <Landing lineup={lineup(loadGames(process.env, site.game, site.platform), now)} now={now} daily={dailyGameEnabled('daily')} />;
}
