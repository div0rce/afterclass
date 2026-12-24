import type { Metadata } from 'next';
import { ShopPlanRoom } from '@/platform/shop-plan';

// A shop's address is its key: it is never indexed, and no page it links to is told where the visitor came from.
export const metadata: Metadata = { title: 'Your plan', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function ShopPlanPage() {
  return <ShopPlanRoom />;
}
