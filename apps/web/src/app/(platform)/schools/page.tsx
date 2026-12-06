import type { Metadata } from 'next';
import { SchoolSearch } from '@/platform/schools';

const description = "Don't see your school? Find it and add yourself with your university email. No account needed.";

export const metadata: Metadata = {
  title: 'Add your school',
  description,
  openGraph: { title: 'Bring Afterclass to your campus', description, type: 'website', siteName: 'Afterclass' },
};

export default function SchoolsPage() {
  return <SchoolSearch />;
}
