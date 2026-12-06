// One school's page. The server only needs the school's name (platform/school-name.ts), so a shared
// link unfurls with it and with a card that carries it (opengraph-image.tsx next to this file).
import type { Metadata } from 'next';
import { SchoolPage } from '@/platform/schools';
import { schoolName } from '@/platform/school-name';

type Props = { readonly params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = await schoolName((await params).slug);
  const title = name ? `Afterclass at ${name}` : 'Add your school · Afterclass';
  const description = name
    ? `Want Afterclass at ${name}? Add yourself with your university email. A new campus game every week.`
    : 'Find your school and add yourself with your university email.';
  return {
    // The tab title matches the one the room itself sets; the preview gets the fuller sentence.
    title: name ?? 'Add your school',
    description,
    openGraph: { title, description, type: 'website', siteName: 'Afterclass' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function SchoolRoute({ params }: Props) {
  const { slug } = await params;
  return <SchoolPage slug={slug} name={await schoolName(slug)} />;
}
