import type { Metadata } from 'next';
import { arcadeGameEnabled } from '@quad/config/games';
import { shared } from '@/og/shared';
import { ListRoom } from '@/platform/house';

export const metadata: Metadata = shared('Not on the List', 'Talk your way into the party.');

// The operator's switch is read on every request, so turning the game on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function ListPage() {
  return <ListRoom open={arcadeGameEnabled('list')} />;
}
