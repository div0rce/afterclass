// A crew's card: three flags on the pink.
import { CARD, cardResponse, crewCard } from '@/og/cards';

export const alt = 'A crew on Afterclass';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(crewCard());
}
