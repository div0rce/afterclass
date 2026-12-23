// The arcade at its own address: today's game, this week's game and what came before. A visitor
// sees the same page at `/`; a signed-in player's `/` is the feed, so the Arcade tab points here.
import type { Metadata } from 'next';
import { Arcade } from '@/platform/arcade';

// The schedule is read per request, so a config change never needs a rebuild.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Arcade',
  description: 'Every Afterclass game: today\'s five, this week\'s game and the ones that came before.',
  alternates: { canonical: '/' },
};

export default function ArcadePage() {
  return <Arcade />;
}
