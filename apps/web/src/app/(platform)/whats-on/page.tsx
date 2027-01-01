import type { Metadata } from 'next';
import { campusPartEnabled } from '@quad/config/games';
import { shared } from '@/og/shared';
import { WhatsOn } from '@/platform/clubs';

export const metadata: Metadata = shared("What's on", 'Everything your campus has on, today first.');

// The operator's switches are read on every request, so turning a part on needs no rebuild.
export const dynamic = 'force-dynamic';

export default function WhatsOnPage() {
  return <WhatsOn open={campusPartEnabled('clubs') || campusPartEnabled('halls')} />;
}
