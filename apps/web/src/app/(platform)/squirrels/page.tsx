import type { Metadata } from 'next';
import { shared } from '@/og/shared';
import { duelGameEnabled } from '@/platform/games';
import { SquirrelsRoom } from '@/platform/squirrels';

export const metadata: Metadata = shared('Squirrels', 'Guard your fries. Send squirrels. A ninety-second match against another student.');

// The operator's switch is read on every request, so turning the game on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function SquirrelsPage() {
  return <SquirrelsRoom open={duelGameEnabled('squirrels')} />;
}
