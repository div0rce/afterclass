// apps/web — what an invite link unfurls into: the invite room's own link, and the homepage an invite
// (/r/CODE) lands on as /?invited=1. The card is served by app/(platform)/invite/card/route.tsx.
import type { Metadata } from 'next';

const title = "You're invited to Afterclass";
const description = 'A new campus game every week, with your friends. First up: Quad. One campus, one canvas.';
const images = [{ url: '/invite/card', width: 1200, height: 630, alt: title, type: 'image/png' }];

export const INVITED = {
  title,
  description,
  openGraph: { siteName: 'Afterclass', type: 'website', title, description, images },
  twitter: { card: 'summary_large_image', title, description, images },
} as const satisfies Metadata & { title: string };
