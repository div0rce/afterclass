import type { Metadata } from 'next';
import { shared } from '@/og/shared';
import { pairGameEnabled } from '@/platform/games';
import { GroundRoom } from '@/platform/ground';

export const metadata: Metadata = shared('Common Ground', 'Two of you, one camp in the woods. Promise first, and find out after what you can do.');

// The operator's switch is read on every request, so turning the game on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function GroundPage() {
  return <GroundRoom open={pairGameEnabled('ground')} />;
}
