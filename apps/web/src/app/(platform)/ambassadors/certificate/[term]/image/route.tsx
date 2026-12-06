// An ambassador's certificate for one finished term, as a PNG to download or print. It is the
// player's own: the API is asked with their session, and only answers for an ended term with at least
// one student who played (docs/AMBASSADORS.md §6). Never cached by anyone else.
import type { platform } from '@quad/core';
import { CERTIFICATE, certificateCard, fonts } from '@/og/cards';
import { getJsonAs } from '@/lib/server-api';
import { ImageResponse } from 'next/og';

export async function GET(request: Request, { params }: { params: Promise<{ term: string }> }) {
  const term = (await params).term;
  const cookie = request.headers.get('cookie') ?? '';
  const host = request.headers.get('host') ?? '';
  const cert = /^[SUF]\d{2}$/.test(term) && cookie ? ((await getJsonAs(host, `/api/v1/ambassadors/certificate/${term}`, 3000, cookie)) as platform.AmbassadorCertificate | null) : null;
  if (!cert) return new Response('No certificate here.', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  const name = cert.card.displayName ?? `@${cert.card.handle}`;
  return new ImageResponse(certificateCard({ name, termName: cert.termName, university: cert.university, from: cert.from, to: cert.to, numbers: cert.numbers }), {
    ...CERTIFICATE,
    fonts: await fonts(),
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `inline; filename="afterclass-ambassador-${term}.png"`,
    },
  });
}
