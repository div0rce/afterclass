// apps/web — titles, descriptions and link-preview tags for the host a page is on: Afterclass on the
// platform root, Quad on a game host. The images themselves come from app/opengraph-image.tsx.
import type { Metadata } from 'next';
import { isTrustedHost, resolveTenantByHost } from '@quad/config';
import { schemeFor } from '@/platform/routes';

const AFTERCLASS = {
  title: { default: 'Afterclass · New game every week', template: '%s · Afterclass' },
  description: 'Afterclass is the campus arcade: a new game every week, one account for all of them. First up: Quad.',
};
const QUAD = {
  title: { default: 'Quad · Afterclass', template: '%s · Quad' },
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
  return {
    ...(isTrustedHost(host) ? baseFor(host, forwardedProto) : {}),
    title: site.title,
    description: site.description,
    applicationName: 'Afterclass',
    // On an iPhone's Home Screen it opens as its own app, without Safari's bars (app/manifest.ts).
    appleWebApp: { capable: true, title: resolveTenantByHost(host) ? 'Quad' : 'Afterclass', statusBarStyle: 'black' },
    openGraph: { siteName: 'Afterclass', type: 'website', title: site.title.default, description: site.description },
    twitter: { card: 'summary_large_image', title: site.title.default, description: site.description },
  };
}
