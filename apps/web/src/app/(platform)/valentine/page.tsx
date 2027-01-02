// Valentine's room (docs/VALENTINE.md). Until the game is built it says that it is coming, from
// December to the fourteenth of February, and that it is closed the rest of the year.
import type { Metadata } from 'next';
import { shared } from '@/og/shared';
import { ValentineRoom } from '@/platform/valentine';

const description = 'A dating sim in fourteen days. How you play it finds your match on campus, on the fourteenth of February.';

// What the room says depends on the day, so it is read per request.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Valentine',
  ...shared('Valentine', description),
};

/** Request time, read once per render (kept out of the component body for render purity). */
function requestTime(): number {
  return Date.now();
}

export default function ValentinePage() {
  return <ValentineRoom now={requestTime()} />;
}
