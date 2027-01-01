// What's on has its own link preview. It names no club and no event: those belong to a campus.
import { CARD, cardResponse, whatsOnCard } from '@/og/cards';

export const alt = "What's on, on Afterclass: a row of event posters";
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(whatsOnCard());
}
