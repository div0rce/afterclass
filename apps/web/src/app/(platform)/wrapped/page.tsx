import type { Metadata } from 'next';
import { WrappedRoom } from '@/platform/wrapped';

const title = 'Semester Wrapped';
const description = 'Your semester on Afterclass, one number at a time.';

// A player's own page: nothing here is for a search result.
export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

export default function WrappedPage() {
  return <WrappedRoom />;
}
