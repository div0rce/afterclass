import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DailyRoom } from '@/platform/daily';
import { Bones } from '@/platform/bones';

const title = 'Daily';
const description = 'Five prompts, a few seconds each. The fewer people on your campus who say your answer, the more it is worth.';

export const metadata: Metadata = {
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

// The room reads the campus a guest's link names from the address, so it renders inside a boundary.
export default function DailyPage() {
  return (
    <Suspense fallback={<Bones />}>
      <DailyRoom />
    </Suspense>
  );
}
