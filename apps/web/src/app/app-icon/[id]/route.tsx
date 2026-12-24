// The icons an installed app uses (app/manifest.ts): the site's mark at 512px, and a square
// "maskable" one whose mark sits inside the middle four fifths, because Android cuts its own shape
// out of it. Their own address, not app/icon.tsx, so a browser tab never picks one of them.
import { resolveTenantByHost } from '@quad/config';
import { cardResponse, siteIcon } from '@/og/cards';

const PX = 512;
const ICONS: Readonly<Record<string, { readonly rounded: boolean; readonly inset: number }>> = { '512': { rounded: true, inset: 0 }, maskable: { rounded: false, inset: 0.1 } };

export async function GET(request: Request, { params }: { readonly params: Promise<{ readonly id: string }> }): Promise<Response> {
  const icon = ICONS[(await params).id];
  if (!icon) return new Response(null, { status: 404 });
  const quad = Boolean(resolveTenantByHost(request.headers.get('host') ?? ''));
  return cardResponse(siteIcon({ quad, px: PX, ...icon }), { width: PX, height: PX });
}
