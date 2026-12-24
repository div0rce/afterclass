import type { Metadata } from 'next';
import { VisitRoom } from '@/platform/room';

// Who may see a room is its owner's choice, so its address is never one to index.
export const metadata: Metadata = { title: 'Room', robots: { index: false, follow: false } };

export default function Page() {
  return <VisitRoom />;
}
