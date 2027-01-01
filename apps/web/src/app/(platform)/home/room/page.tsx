import type { Metadata } from 'next';
import { HouseholdRoomPage } from '@/platform/household-room';

export const metadata: Metadata = { title: 'Home', robots: { index: false, follow: false } };

export default function Page() {
  return <HouseholdRoomPage />;
}
