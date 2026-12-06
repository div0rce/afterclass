// The Afterclass rooms (everything shared across games) all live inside one shell.
import '@/platform/platform.css';
import '@/platform/rooms.css';
import '@/platform/social.css';
import type { ReactNode } from 'react';
import { platformFonts } from '@/platform/fonts';
import { Shell } from '@/platform/shell';

export default function PlatformLayout({ children }: { readonly children: ReactNode }) {
  return <Shell fonts={platformFonts}>{children}</Shell>;
}
