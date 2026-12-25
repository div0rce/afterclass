// A room's link preview: its door, never the room. Who may see inside stays its owner's choice.
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { cardHandle } from '@/og/cards';
import { shared } from '@/og/shared';

export async function generateMetadata({ params }: { readonly params: Promise<{ handle: string }> }): Promise<Metadata> {
  const handle = cardHandle((await params).handle);
  return handle ? shared(`@${handle}'s room`, 'Knock. See how they set up their dorm on Afterclass.') : {};
}

export default function VisitLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
