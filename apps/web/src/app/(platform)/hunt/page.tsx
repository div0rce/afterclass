import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SeasonRoom } from '@/platform/hunt';
import { Bones } from '@/platform/bones';

const title = 'The Hunt';
const description = 'Tags are out around campus for one week. Find one, tap it, and its item is yours. Find them all for the set.';

export const metadata: Metadata = {
  title: 'The Hunt',
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

// The room reads the campus a visitor's link names from the address, so it renders inside a boundary.
export default function HuntPage() {
  return (
    <Suspense fallback={<Bones />}>
      <SeasonRoom hunt />
    </Suspense>
  );
}
