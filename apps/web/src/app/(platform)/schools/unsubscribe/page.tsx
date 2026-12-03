import type { Metadata } from 'next';
import { UnsubscribeSchool } from '@/platform/schools';

// The address carries a personal token: keep the page out of search indexes.
export const metadata: Metadata = { title: 'Stop the email · Afterclass', robots: { index: false, follow: false } };

export default function UnsubscribeSchoolPage() {
  return <UnsubscribeSchool />;
}
