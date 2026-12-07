// Avalanche: Afterclass's mancala, always on, on the platform root (docs/AVALANCHE.md). The Daily
// Chain needs an account; practice against the bot runs in the browser for anyone.
import type { Metadata } from 'next';
import { Avalanche } from '@/platform/avalanche';

export const metadata: Metadata = {
  description: 'Mancala where one pick can keep going. A new Daily Chain puzzle for your campus every day.',
};

export default function AvalanchePage() {
  return <Avalanche />;
}
