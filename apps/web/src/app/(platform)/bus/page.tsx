import type { Metadata } from 'next';
import { shared } from '@/og/shared';
import { BusRoom } from '@/platform/bus';
import { arcadeGameEnabled } from '@/platform/games';

export const metadata: Metadata = shared('Last Bus', 'Shove your way on before the doors shut.');

// The operator's switch is read on every request, so turning the game on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function BusPage() {
  return <BusRoom open={arcadeGameEnabled('bus')} />;
}
