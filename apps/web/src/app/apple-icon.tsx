// The home-screen icon (180x180, square: iOS rounds the corners itself).
import { headers } from 'next/headers';
import { resolveTenantByHost } from '@quad/config';
import { cardResponse, siteIcon } from '@/og/cards';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default async function AppleIcon() {
  const quad = Boolean(resolveTenantByHost((await headers()).get('host') ?? ''));
  return cardResponse(siteIcon({ quad, px: 180, rounded: false }), size);
}
