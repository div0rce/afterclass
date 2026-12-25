// The drops' card: the season's stickers, three found and one still out there.
import { CARD, cardResponse, dropsCard } from '@/og/cards';

export const alt = 'Drops: stickers hidden around campus, on Afterclass';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(dropsCard());
}
