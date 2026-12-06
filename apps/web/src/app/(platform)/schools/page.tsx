import type { Metadata } from 'next';
import { SchoolSearch } from '@/platform/schools';

const title = 'Bring Afterclass to your campus';
const description = "Don't see your school? Find it and add yourself with your university email. No account needed.";

// Setting openGraph here replaces the root's whole openGraph, its card included, so name the card again.
export const metadata: Metadata = {
  title: 'Add your school',
  description,
  openGraph: { title, description, type: 'website', siteName: 'Afterclass', images: '/opengraph-image' },
  twitter: { card: 'summary_large_image', title, description, images: '/twitter-image' },
};

export default function SchoolsPage() {
  return <SchoolSearch />;
}
