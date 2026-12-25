// Valentine's own link preview, so a pasted link shows the game and not the generic card.
import { CARD, cardResponse, valentineCard } from '@/og/cards';

export const alt = 'Valentine on Afterclass: half a heart, and a dashed half with a question mark';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(valentineCard());
}
