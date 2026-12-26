// apps/web — titles, descriptions and link-preview tags for the host a page is on: Afterclass on the
// platform root, Quad on a game host. The images themselves come from app/opengraph-image.tsx.
import type { Metadata } from 'next';
import { isTrustedHost, resolveTenantByHost } from '@quad/config';
import { schemeFor } from '@/platform/routes';
import { CLIP } from './clip';

// `shared` is the title a message app prints over the link's own address: the page's name alone,
// since the site's goes out as og:site_name and saying it twice is how a preview reads as spam
// (Apple TN3156).
//
// `title.default` is empty on Afterclass on purpose. Most of its pages name themselves with a <title>
// of their own (`Room`, platform/ui.tsx), and the browser shows the first <title> it finds, so a
// default here put the homepage's name on every one of them. Only the homepage says HOME_TITLE.
export const HOME_TITLE = 'Afterclass · New game every week';
const AFTERCLASS = {
  title: { default: '', template: '%s · Afterclass' },
  shared: 'New game every week',
  description: 'Afterclass is the campus arcade: a new game every week, one account for all of them. First up: Quad.',
};
const QUAD = {
  title: { default: 'Quad · Afterclass', template: '%s · Quad' },
  shared: 'Quad',
  description: 'One campus. One canvas. Place your pixel on the live Quad canvas, the first Afterclass game.',
};

/** This host as a URL base, only when the Host header is nothing but a host (`a.lol:1@evil.example` is not). */
function baseFor(host: string, forwardedProto: string | null): Pick<Metadata, 'metadataBase'> {
  try {
    const url = new URL(`${schemeFor(host, forwardedProto)}://${host}`);
    return url.host === host.toLowerCase() ? { metadataBase: url } : {};
  } catch {
    return {};
  }
}

/**
 * Previews need absolute URLs (iMessage, Discord and the rest will not resolve a relative one), so
 * metadataBase is this host, but only a host we serve: a forged Host header never becomes a link.
 */
export function siteMetadata(host: string, forwardedProto: string | null): Metadata {
  const site = resolveTenantByHost(host) ? QUAD : AFTERCLASS;
  const base = isTrustedHost(host) ? baseFor(host, forwardedProto) : {};
  // Next resolves a picture against metadataBase and leaves a video's address as written, so the clip
  // is made absolute here: on a host we do not serve there is no base, and so no clip.
  const clip = site === AFTERCLASS && base.metadataBase instanceof URL ? [{ url: new URL(CLIP.url, base.metadataBase).href, type: CLIP.type, width: CLIP.width, height: CLIP.height }] : null;
  return {
    ...base,
    title: site.title,
    description: site.description,
    applicationName: 'Afterclass',
    // On an iPhone's Home Screen it opens as its own app, without Safari's bars (app/manifest.ts).
    appleWebApp: { capable: true, title: resolveTenantByHost(host) ? 'Quad' : 'Afterclass', statusBarStyle: 'black' },
    // The clip is the Afterclass card in motion, so only the platform root names it; a page with a card
    // of its own replaces this openGraph whole and so never carries it.
    openGraph: { siteName: 'Afterclass', type: 'website', title: site.shared, description: site.description, ...(clip ? { videos: clip } : {}) },
    twitter: { card: 'summary_large_image', title: site.shared, description: site.description },
  };
}
