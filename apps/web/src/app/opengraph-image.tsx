// The link preview for every page without its own: Afterclass's card on the platform root, and on a
// game host Quad's card with the live canvas in it (or Quad's cover, when the canvas is empty or the
// API cannot be reached). Never a broken image.
import { headers } from 'next/headers';
import { resolveTenantByHost } from '@quad/config';
import { CARD, QUAD_FRAME, cardResponse, homeCard, quadCard } from '@/og/cards';
import { liveCanvasDataUrl } from '@/og/canvas-art';

export const alt = 'Afterclass: a new campus game every week';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  const host = (await headers()).get('host') ?? '';
  // Only a configured game host is ever asked for its canvas (and so is ever cached).
  if (!resolveTenantByHost(host)) return cardResponse(await homeCard());
  return cardResponse(quadCard({ canvas: await liveCanvasDataUrl(host, QUAD_FRAME) }));
}
