// Semester Wrapped's own link preview. It carries nobody's numbers: a card with numbers on it is a
// picture its player shares themselves.
import { CARD, cardResponse } from '@/og/cards';
import { wrappedCard } from '@/og/wrapped';

export const alt = 'Afterclass Semester Wrapped';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(wrappedCard());
}
