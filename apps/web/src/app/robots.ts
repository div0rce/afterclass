// robots.txt for the host that asked (og/site-map.ts): public pages open, a player's own rooms and the
// staff pages closed, and the sitemap's address. A host we do not serve is told to index nothing.
import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { siteFor } from '@/og/site-map';

export default async function robots(): Promise<MetadataRoute.Robots> {
  const head = await headers();
  const site = siteFor(head.get('host') ?? '', head.get('x-forwarded-proto'));
  if (!site) return { rules: { userAgent: '*', disallow: '/' } };
  return { rules: { userAgent: '*', allow: '/', disallow: [...site.closed] }, sitemap: `${site.origin}/sitemap.xml` };
}
