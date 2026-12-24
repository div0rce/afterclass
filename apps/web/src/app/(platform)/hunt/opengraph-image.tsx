// The Hunt's own link preview: the street of plinths, so a shared link shows the game and not the generic card.
import { CARD, cardResponse, huntCard } from '@/og/cards';

export const alt = 'The Hunt on Afterclass: find the tags around campus';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(huntCard());
}
