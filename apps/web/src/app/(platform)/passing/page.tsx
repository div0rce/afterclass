// Passing (docs/PASSING.md §9) in a browser: what it is, who you passed, and off in one tap.
import type { Metadata } from 'next';
import { shared } from '@/og/shared';
import { PassingRoom } from '@/platform/passing';

const description = 'Walk past another player on campus and you both get a pass.';

export const metadata: Metadata = {
  title: 'Passing',
  ...shared('Passing', description),
};

export default function PassingPage() {
  return <PassingRoom />;
}
