import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SeasonRoom } from '@/platform/hunt';
import { Bones } from '@/platform/bones';

const description = 'The spots on campus this season, each with its own dated item, and the one you get for finding them all.';

export const metadata: Metadata = {
  title: 'Drops',
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title: 'Drops', description },
  twitter: { card: 'summary_large_image', title: 'Drops', description },
};

// The room reads the campus a visitor's link names from the address, so it renders inside a boundary.
export default function DropsPage() {
  return (
    <Suspense fallback={<Bones />}>
      <SeasonRoom hunt={false} />
    </Suspense>
  );
}
