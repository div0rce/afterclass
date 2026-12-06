// The site icon: Afterclass's mark on the platform root, Quad's on a game host (og/cards.tsx). A crisp
// 32px tab icon, and a 192px one (a multiple of 48, the size Google Search asks for).
import { headers } from 'next/headers';
import { resolveTenantByHost } from '@quad/config';
import { cardResponse, siteIcon } from '@/og/cards';

const SIZES = [32, 192] as const;

export function generateImageMetadata() {
  return SIZES.map((px) => ({ id: String(px), size: { width: px, height: px }, contentType: 'image/png' }));
}

export default async function Icon({ id }: { readonly id: Promise<string> }) {
  const px = (await id) === '192' ? 192 : 32;
  const quad = Boolean(resolveTenantByHost((await headers()).get('host') ?? ''));
  return cardResponse(siteIcon({ quad, px, rounded: true }), { width: px, height: px });
}
