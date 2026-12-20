import { Suspense } from 'react';
import { DailyRoom } from '@/platform/daily';

// The room reads the campus a guest's link names from the address, so it renders inside a boundary.
export default function DailyPage() {
  return (
    <Suspense fallback={<p className="ac-loading" role="status">Loading…</p>}>
      <DailyRoom />
    </Suspense>
  );
}
