// The game's own link preview, so a pasted link shows the game and not the generic card.
import { CARD, cardResponse, examCard } from '@/og/cards';

export const alt = "Eyes Down on Afterclass: a student looking at somebody else's paper";
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(examCard());
}
