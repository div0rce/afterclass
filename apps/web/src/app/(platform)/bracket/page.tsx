import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BracketRoom } from '@/platform/bracket';

const title = 'The Bracket · Afterclass';
const description = 'Thirty-two things from your campus. Vote one out of every matchup, a round a day, until one is left.';

export const metadata: Metadata = {
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

// The room reads the campus a visitor's link names from the address, so it renders inside a boundary.
export default function BracketPage() {
  return (
    <Suspense fallback={<p className="ac-loading" role="status">Loading…</p>}>
      <BracketRoom />
    </Suspense>
  );
}
