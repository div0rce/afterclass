// The game's own link preview, so a pasted link shows the game and not the generic card.
import { CARD, cardResponse, groundCard } from '@/og/cards';

export const alt = 'Common Ground on Afterclass: two campfires in a dark wood, and somebody at each';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(groundCard());
}
