// A drop's link preview. The code in the address is for the people who were there, so the card and
// the words are the same for every drop and say nothing of which one or where.
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { shared } from '@/og/shared';

export const metadata: Metadata = shared('A drop on campus', 'Somebody found a sticker. Tap it yourself to keep its item on Afterclass.');

export default function DropLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
