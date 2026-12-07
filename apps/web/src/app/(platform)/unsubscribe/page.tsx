import type { Metadata } from 'next';
import { UnsubscribeEmail } from '@/platform/rivalry';

// The address carries a personal token: keep the page out of search indexes.
export const metadata: Metadata = { title: 'Unsubscribe', robots: { index: false, follow: false } };

export default function UnsubscribePage() {
  return <UnsubscribeEmail />;
}
