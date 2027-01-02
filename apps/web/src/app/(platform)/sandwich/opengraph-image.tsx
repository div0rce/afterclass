// The game's own link preview, so a pasted link shows the game and not the generic card.
import { CARD, cardResponse, sandwichCard } from '@/og/cards';

export const alt = 'Fat Sandwich on Afterclass: a sandwich taller than it should be, and the next patty coming down on its rope';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(sandwichCard());
}
