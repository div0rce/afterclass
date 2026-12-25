// A crew's link preview. The card is the same for every crew: a crew's name and emblem are its
// members' to show, so nothing is read from the server for a link anyone can paste.
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { shared } from '@/og/shared';

export const metadata: Metadata = shared('Join the crew', 'A crew on Afterclass: one roster, one emblem, one score. See if there is room for you.');

export default function CrewLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
