import type { Metadata } from 'next';
import { DropRoom } from '@/platform/drop';

// A drop's address is on a sticker, not in a search result: a code is for the people who were there.
export const metadata: Metadata = { title: 'Drop', robots: { index: false, follow: false } };

export default function DropPage() {
  return <DropRoom />;
}
