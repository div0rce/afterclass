// apps/web — the head tags of a page that has a card of its own. A page's openGraph replaces the root
// layout's whole, so each one says the site name and the large card again; the picture itself is the
// opengraph-image file beside the page. A title here is the page's own name and never the site's:
// Messages and the rest print the site under it (Apple TN3156).
import type { Metadata } from 'next';

export function shared(title: string, description: string): Pick<Metadata, 'description' | 'openGraph' | 'twitter'> {
  return {
    description,
    openGraph: { siteName: 'Afterclass', type: 'website', title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}
