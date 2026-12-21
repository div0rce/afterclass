import type { Metadata } from 'next';
import { Suspense } from 'react';
import { FeedRoom } from '@/platform/feed';

const title = 'Afterclass Feed';
const description = 'What your campus did since you last looked: who finished today, who got knocked out, who found a drop.';

export const metadata: Metadata = {
  title: 'Feed',
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

// The room reads the campus a visitor's link names from the address, so it renders inside a boundary.
export default function FeedPage() {
  return (
    <Suspense fallback={<p className="ac-loading" role="status">Loading…</p>}>
      <FeedRoom />
    </Suspense>
  );
}
