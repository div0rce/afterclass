import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { FeedRoom } from '@/platform/feed';
import { lineup, loadGames } from '@/platform/games';
import { schemeFor, siteOrigins } from '@/platform/routes';

const title = 'Afterclass Feed';
const description = 'What your campus did since you last looked: who finished today, who got knocked out, who found a drop.';

export const metadata: Metadata = {
  title: 'Feed',
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

/** Request time, read once per render (kept out of the component body for render purity). */
function requestTime(): number {
  return Date.now();
}

// The room reads the campus a visitor's link names from the address, so it renders inside a boundary.
// The link to Quad follows the address this page was reached on, as the home page's does.
export default async function FeedPage() {
  const head = await headers();
  const host = head.get('host') ?? '';
  const site = siteOrigins(host, schemeFor(host, head.get('x-forwarded-proto')));
  const games = lineup(loadGames(process.env, site.game, site.platform), requestTime());
  const quad = games.games.find((g) => g.id === 'quad' && g.playable);
  // This week's game is a card of its own, only while it can be played.
  const on = games.featured?.playable ? games.featured : null;
  const week = on ? { id: on.id, name: on.name, tagline: on.tagline, url: on.url, endsAt: on.status === 'live' && on.run ? on.run.endsAt : on.endsAt } : null;
  return (
    <Suspense fallback={<p className="ac-loading" role="status">Loading…</p>}>
      <FeedRoom quadUrl={quad?.url ?? null} week={week} />
    </Suspense>
  );
}
