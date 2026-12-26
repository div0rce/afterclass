// The game's own link preview, so a pasted link shows the game and not the generic card.
import { CARD, cardResponse, squirrelsCard } from '@/og/cards';

export const alt = 'Squirrels on Afterclass: a gray squirrel with a mouthful of your fries';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(squirrelsCard());
}
