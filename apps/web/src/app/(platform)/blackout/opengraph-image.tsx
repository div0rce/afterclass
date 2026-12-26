// Blackout's own link preview, so a shared hall shows the event and not the generic card.
import { CARD, blackoutCard, cardResponse } from '@/og/cards';

export const alt = 'Blackout on Afterclass: a dark hall with some of its windows lit';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(await blackoutCard());
}
