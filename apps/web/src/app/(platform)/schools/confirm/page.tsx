import type { Metadata } from 'next';
import { ConfirmSchool } from '@/platform/schools';

// The address carries a one-time token: keep the page out of search indexes.
export const metadata: Metadata = { title: 'Confirm your request · Afterclass', robots: { index: false, follow: false } };

export default function ConfirmSchoolPage() {
  return <ConfirmSchool />;
}
