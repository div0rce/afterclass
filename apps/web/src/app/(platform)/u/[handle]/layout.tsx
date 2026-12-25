// A profile's link preview: the username its address already carries, and nothing the server knows.
import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { cardHandle } from '@/og/cards';
import { shared } from '@/og/shared';

export async function generateMetadata({ params }: { readonly params: Promise<{ handle: string }> }): Promise<Metadata> {
  const handle = cardHandle((await params).handle);
  return handle ? shared(`@${handle}`, `@${handle} plays on Afterclass, the campus arcade. Add them.`) : {};
}

export default function ProfileLayout({ children }: { readonly children: ReactNode }) {
  return children;
}
