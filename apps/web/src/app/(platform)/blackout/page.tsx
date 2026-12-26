import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BlackoutRoom } from '@/platform/blackout';

const title = 'Blackout';
const description = 'Every hall starts dark. Show up and light a window for your campus.';

export const metadata: Metadata = {
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

// The room reads the campus a visitor's link names from the address, so it renders inside a boundary.
export default function BlackoutPage() {
  return (
    <Suspense fallback={<p className="ac-loading" role="status">Loading…</p>}>
      <BlackoutRoom />
    </Suspense>
  );
}
