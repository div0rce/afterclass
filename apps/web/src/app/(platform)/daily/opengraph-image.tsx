// The daily game's own link preview, so a shared result shows the game and not the generic card.
import { CARD, cardResponse, dailyCard } from '@/og/cards';

export const alt = 'Afterclass Daily: say what nobody else says';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(dailyCard());
}
