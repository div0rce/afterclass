// Rock Paper Scissors' card: its cover, a letter and a hand to each band.
import { CARD, cardResponse, rpsCard } from '@/og/cards';

export const alt = 'Rock Paper Scissors on Afterclass';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(rpsCard());
}
