import type { Metadata } from 'next';
import { DeadlineRoom } from '@/platform/deadline';
import { arcadeGameEnabled } from '@/platform/games';

// Nothing here says what is behind the door: this much is sent to everyone who asks (ADR-0050).
export const metadata: Metadata = { title: '18 and over', robots: { index: false, follow: false } };

// The operator's switch is read on every request, so turning the game on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function DeadlinePage() {
  return <DeadlineRoom open={arcadeGameEnabled('deadline')} />;
}
