// The web app manifest: what "Add to Home Screen" installs (docs/FRONTEND.md §9g). Afterclass on the
// platform root, Quad on a game host. Every address in it is relative, so it installs the host it was
// asked on and never names another. The icons are the site's mark at home-screen sizes (app/icon.tsx, app/app-icon).
import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { resolveTenantByHost } from '@quad/config';
import { APP_COLOR } from '@/platform/app-color';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const quad = Boolean(resolveTenantByHost((await headers()).get('host') ?? ''));
  return {
    id: '/',
    name: quad ? 'Quad · Afterclass' : 'Afterclass',
    short_name: quad ? 'Quad' : 'Afterclass',
    description: quad ? 'One campus. One canvas.' : 'The campus arcade: a new game every week.',
    // Tagged, so a visit that opened from a Home Screen is counted as one (docs/ANALYTICS.md, Visit).
    start_url: '/?utm_source=app&utm_medium=homescreen',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: APP_COLOR,
    theme_color: APP_COLOR,
    icons: [
      { src: '/icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/app-icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/app-icon/maskable', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
