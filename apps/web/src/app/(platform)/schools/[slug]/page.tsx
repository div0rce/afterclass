// One school's page. The server only needs the school's name, so a shared link unfurls with it;
// the count is loaded in the browser and never written into the preview.
import { cache } from 'react';
import type { Metadata } from 'next';
import { SCHOOLS } from '@quad/config';
import type { platform } from '@quad/core';
import { SchoolPage } from '@/platform/schools';

type Props = { readonly params: Promise<{ slug: string }> };

const schoolName = cache(async (slug: string): Promise<string | null> => {
  const listed = SCHOOLS.find((s) => s.slug === slug);
  if (listed) return listed.name;
  // A school a student typed in exists only in the database, so ask the API where this server
  // reaches it: API_PROXY_ORIGIN in development, the edge's upstream on the host.
  const upstream = process.env['QUAD_API_UPSTREAM'];
  const origin = process.env['API_PROXY_ORIGIN'] || (upstream ? `http://${upstream}` : '');
  if (!origin || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  try {
    // ponytail: every preview shares this server's rate-limit budget at the API; a miss just means a plain title.
    const res = await fetch(`${origin.replace(/\/+$/, '')}/api/v1/schools/${slug}`, { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    return res.ok ? ((await res.json()) as platform.SchoolResponse).school.name : null;
  } catch {
    return null;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = await schoolName((await params).slug);
  const title = name ? `Afterclass at ${name}` : 'Add your school · Afterclass';
  const description = name
    ? `Want Afterclass at ${name}? Add yourself with your university email. A new campus game every week.`
    : 'Find your school and add yourself with your university email.';
  return {
    // The tab title matches the one the room itself sets; the preview gets the fuller sentence.
    title: name ? `${name} · Afterclass` : title,
    description,
    openGraph: { title, description, type: 'website' },
    twitter: { card: 'summary', title, description },
  };
}

export default async function SchoolRoute({ params }: Props) {
  const { slug } = await params;
  // The wrapper sets a school's name a size down (rooms.css): names run longer than room titles.
  return (
    <div className="ac-school-name">
      <SchoolPage slug={slug} name={await schoolName(slug)} />
    </div>
  );
}
