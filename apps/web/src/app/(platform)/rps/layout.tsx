// Rock Paper Scissors' link preview, for the game's page and for any one bracket of it.
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { shared } from '@/og/shared';

export const metadata: Metadata = shared('Rock Paper Scissors', 'One throw at a time, one winner on campus. Get in the bracket on Afterclass.');

export default function RpsLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
