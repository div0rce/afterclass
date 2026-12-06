// The "You're invited" link-preview card, at a fixed address (/invite/card) so the homepage can point
// an invite link's preview at it: a platform invite (/r/CODE) lands on /?invited=1 (app/(platform)/page.tsx).
import { cardResponse, homeCard } from '@/og/cards';

export async function GET() {
  return cardResponse(await homeCard({ invited: true }));
}
