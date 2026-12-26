import type { Metadata } from 'next';
import { cardHandle } from '@/og/cards';
import { VisitRoom } from '@/platform/room';

// Who may see a room is its owner's choice, so its address is never one to index.
export const metadata: Metadata = { title: 'Room', robots: { index: false, follow: false } };

export default async function Page({ params }: { readonly params: Promise<{ handle: string }> }) {
  return <VisitRoom name={cardHandle((await params).handle)} />;
}
