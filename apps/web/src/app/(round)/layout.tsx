// A round on its own (docs/IOS.md §1n): the picture the iPhone app's feed card holds. It has the players and the
// type of every Afterclass page, and no bar, tabs or footer: the card round it is the app's.
import '@/platform/platform.css';
import '@/platform/rooms.css';
import '@/platform/feed.css';
import type { ReactNode } from 'react';
import { platformFonts } from '@/platform/fonts';
import { PlayerProvider } from '@/platform/player';

export default function RoundLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className={`ac-root ${platformFonts}`}>
      <PlayerProvider>{children}</PlayerProvider>
    </div>
  );
}
