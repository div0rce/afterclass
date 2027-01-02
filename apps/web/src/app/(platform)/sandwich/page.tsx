import type { Metadata } from 'next';
import { shared } from '@/og/shared';
import { SandwichRoom } from '@/platform/sandwich';
import { arcadeGameEnabled } from '@/platform/games';

export const metadata: Metadata = shared('Fat Sandwich', 'Stack it higher than the cook in 45 seconds.');

// The operator's switch is read on every request, so turning the game on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function SandwichPage() {
  return <SandwichRoom open={arcadeGameEnabled('sandwich')} />;
}
