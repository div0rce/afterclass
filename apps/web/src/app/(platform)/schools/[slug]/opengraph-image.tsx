// A school page's card carries the school's name (the only thing about the school the server reads).
import { CARD, cardResponse, homeCard, schoolCard } from '@/og/cards';
import { schoolName } from '@/platform/school-name';

export const alt = 'Afterclass is coming to this campus';
export const size = CARD;
export const contentType = 'image/png';

export default async function Image({ params }: { readonly params: Promise<{ slug: string }> }) {
  const name = await schoolName((await params).slug);
  return cardResponse(name ? await schoolCard({ name }) : await homeCard());
}
