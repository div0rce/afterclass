// The bracket's own link preview, so a shared result shows the game and not the generic card.
import { CARD, bracketCard, cardResponse } from '@/og/cards';

export const alt = 'The Bracket on Afterclass: thirty-two go in, you vote one out';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(bracketCard());
}
