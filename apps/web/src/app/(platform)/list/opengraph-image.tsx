// The game's own link preview, so a pasted link shows the game and not the generic card.
import { CARD, cardResponse, listCard } from '@/og/cards';

export const alt = 'Not on the List on Afterclass: a party house at night with two eyes in the door';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(listCard());
}
