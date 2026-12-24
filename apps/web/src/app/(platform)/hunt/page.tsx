import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SeasonRoom } from '@/platform/hunt';

const title = 'The Hunt · Afterclass';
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
    <Suspense fallback={<p className="ac-loading" role="status">Loading…</p>}>
      <SeasonRoom hunt />
    </Suspense>
  );
}
