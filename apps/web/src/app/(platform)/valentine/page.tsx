// Valentine's room (docs/VALENTINE.md). Until the game is built it says that it is coming, from
// December to the fourteenth of February, and that it is closed the rest of the year.
import type { Metadata } from 'next';
import { ValentineRoom } from '@/platform/valentine';

const title = 'Valentine · Afterclass';
const description = 'Fourteen small games before the fourteenth of February, to find a match on your campus. Coming soon.';

// What the room says depends on the day, so it is read per request.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Valentine',
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description },
  twitter: { card: 'summary_large_image', title, description },
};

/** Request time, read once per render (kept out of the component body for render purity). */
function requestTime(): number {
  return Date.now();
}

export default function ValentinePage() {
  return <ValentineRoom now={requestTime()} />;
}
