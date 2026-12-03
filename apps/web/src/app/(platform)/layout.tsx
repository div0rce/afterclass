// The Afterclass rooms (everything shared across games) all live inside one shell.
import '@/platform/platform.css';
import '@/platform/rooms.css';
import '@/platform/social.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { platformFonts } from '@/platform/fonts';
import { Shell } from '@/platform/shell';

export const metadata: Metadata = {
  title: 'Afterclass',
  description: 'One account, one wallet and one friends list for every Afterclass game.',
};

export default function PlatformLayout({ children }: { readonly children: ReactNode }) {
  return <Shell fonts={platformFonts}>{children}</Shell>;
}
