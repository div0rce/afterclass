// A profile's card: the player's mark and username, drawn from the address alone.
import { CARD, cardHandle, cardResponse, homeCard, profileCard } from '@/og/cards';

export const alt = 'A player on Afterclass';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image({ params }: { readonly params: Promise<{ handle: string }> }) {
  const handle = cardHandle((await params).handle);
  return cardResponse(handle ? profileCard({ handle }) : await homeCard());
}
