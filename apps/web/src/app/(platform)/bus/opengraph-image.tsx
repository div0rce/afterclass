// The game's own link preview, so a pasted link shows the game and not the generic card.
import { busCard, CARD, cardResponse } from '@/og/cards';

export const alt = 'Last Bus on Afterclass: a student going through a crowd, and the bus doors closing';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(busCard());
}
