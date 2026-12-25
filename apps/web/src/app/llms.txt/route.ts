// llms.txt: a plain-text summary of the host that asked, for tools that read sites on someone's behalf.
import { headers } from 'next/headers';
import { llmsText, siteFor } from '@/og/site-map';

export async function GET(): Promise<Response> {
  const head = await headers();
  const site = siteFor(head.get('host') ?? '', head.get('x-forwarded-proto'));
  if (!site) return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(llmsText(site), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
