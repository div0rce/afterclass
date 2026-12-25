// A room's card: the door with its owner's mark on it, drawn from the address alone.
import { CARD, cardHandle, cardResponse, homeCard, roomCard } from '@/og/cards';

export const alt = 'The door of a dorm room on Afterclass';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image({ params }: { readonly params: Promise<{ handle: string }> }) {
  const handle = cardHandle((await params).handle);
  return cardResponse(handle ? roomCard({ handle }) : await homeCard());
}
