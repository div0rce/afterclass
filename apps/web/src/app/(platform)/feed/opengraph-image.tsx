// The feed's own link preview, so a shared link to it shows the reel and not the generic card.
import { CARD, cardResponse, feedCard } from '@/og/cards';

export const alt = 'Afterclass Feed: what your campus did since you last looked';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image() {
  return cardResponse(feedCard());
}
