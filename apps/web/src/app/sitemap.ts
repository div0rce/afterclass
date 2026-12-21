// The sitemap for the host that asked: only pages anyone can read signed out (og/site-map.ts).
import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { siteFor } from '@/og/site-map';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const head = await headers();
  const site = siteFor(head.get('host') ?? '', head.get('x-forwarded-proto'));
  return (site?.open ?? []).map((path) => ({ url: `${site?.origin ?? ''}${path}` }));
}
