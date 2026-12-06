import type { Metadata } from 'next';
import { Invite } from '@/platform/invite';
import { INVITED } from '@/og/invited';

export const metadata: Metadata = {
  openGraph: INVITED.openGraph,
  twitter: INVITED.twitter,
};

export default function InvitePage() {
  return <Invite />;
}
