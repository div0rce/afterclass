// The root route. On the Afterclass platform host a signed-in player is sent to the feed, which is
// where Afterclass opens (docs/FRONTEND.md), and a visitor gets the arcade as the front door; on every
// game / university tenant host it is the canvas, for players and visitors alike (visitors sign in
// from it); an unknown host gets a 404.
import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { resolveCurrentTenant } from '@/lib/tenant';
import { isPlatformHost } from '@/platform/host';
import { Arcade } from '@/platform/arcade';
import { INVITED } from '@/og/invited';

// The schedule is read per request, so a config change never needs a rebuild.
export const dynamic = 'force-dynamic';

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

/** The sign-in cookie the API sets (apps/api/src/auth/cookies.ts). Its being there is all this page reads. */
const SESSION_COOKIE = 'ac_session';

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
  const params = await searchParams;
  // The cookie is only a hint that somebody is signed in: the feed asks the API who they are. An
  // invite link keeps its landing, so the invited visitor sees what they were invited to.
  if (params['invited'] !== '1' && (await cookies()).has(SESSION_COOKIE)) redirect('/feed');
  return <Arcade />;
}
