import './globals.css';

import type { CSSProperties, ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Press_Start_2P, VT323 } from 'next/font/google';
import { resolveCurrentTenant, FALLBACK_PRIMARY } from '@/lib/tenant';
import { TenantProvider } from '@/components/tenant-provider';
import { siteMetadata } from '@/og/site-metadata';
import { Arrival } from '@/components/arrival';
import { SurfaceView } from '@/platform/surface-view';
import { Installed } from '@/platform/app';
import { APP_COLOR } from '@/platform/app-color';
import { textFont } from '@/platform/text-font';

// Two faces reach every screen: Quad's pixel face for its own name, numbers and keys, and the
// Afterclass text face for everything a player reads (docs/DESIGN.md §7). Loaded at build time
// (self-hosted, no render-blocking request) and exposed as CSS variables that globals.css consumes.
const pixelFont = Press_Start_2P({ subsets: ['latin'], weight: '400', variable: '--font-pixel', display: 'swap' });
// The terminal face sets one thing: the six digits of a mailed sign-in code (.ac-input--code, rooms.css).
const monoFont = VT323({ subsets: ['latin'], weight: '400', variable: '--font-mono', display: 'swap' });

/** Titles and link previews for this host (og/site-metadata.ts). */
export async function generateMetadata(): Promise<Metadata> {
  const head = await headers();
  return siteMetadata(head.get('host') ?? '', head.get('x-forwarded-proto'));
}

/** The phone's status bar takes the night color, in a browser tab and in the installed app. */
export const viewport: Viewport = { themeColor: APP_COLOR };

export default async function RootLayout({ children }: { readonly children: ReactNode }) {
  // Tenant is resolved on the SERVER; only the DC2-safe PublicTenant crosses into the client.
  const tenant = await resolveCurrentTenant();
  const themeStyle = {
    '--tenant-primary': tenant?.themePrimary ?? FALLBACK_PRIMARY,
  } as CSSProperties;

  return (
    <html lang="en" className={`${pixelFont.variable} ${textFont.variable} ${monoFont.variable}`}>
      <body style={themeStyle}>
        <TenantProvider tenant={tenant}>{children}</TenantProvider>
        <Arrival />
        <SurfaceView />
        <Installed />
      </body>
    </html>
  );
}
