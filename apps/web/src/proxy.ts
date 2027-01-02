// apps/web — runs before every page: sends each path to the host it belongs on (platform root or
// game host, see platform/routes.ts) and turns an invite link, or a link with campaign tags, into a
// first-party cookie. Every page it lets through carries a Content-Security-Policy with a fresh nonce
// (security/csp.ts).
import { NextResponse, type NextRequest } from 'next/server';
import { platform } from '@quad/core';
import { isTrustedHost, platformRootFor } from '@quad/config';
import { chalkLanding, inviteLanding, parseInvite, routePage, schemeFor, siteOrigins } from '@/platform/routes';
import { contentSecurityPolicy, newNonce } from '@/security/csp';

/** Who invited this visitor. HttpOnly: only the API reads it, when the visitor signs up. */
const REFERRAL_COOKIE = 'ac_ref';
/** The campaign tags of the first tagged link this browser opened (docs/ANALYTICS.md §13). Read by the API at sign-up. */
const SOURCE_COOKIE = 'ac_src';
const THIRTY_DAYS = 60 * 60 * 24 * 30;

export function proxy(request: NextRequest) {
  const host = request.headers.get('host');
  const proto = schemeFor(host, request.headers.get('x-forwarded-proto'));
  const { pathname, search, searchParams } = request.nextUrl;
  const domain = host ? platformRootFor(host) : null;
  const cookie = { httpOnly: true, secure: proto === 'https', sameSite: 'lax', path: '/', maxAge: THIRTY_DAYS, ...(domain ? { domain } : {}) } as const;

  const invite = host ? parseInvite(pathname) : null;
  if (host && invite) {
    const site = siteOrigins(host, proto);
    // A game invite lands on that game; a platform invite on the homepage, marked `invited` so its
    // link preview reads "You're invited" (app/(platform)/page.tsx). The utm tag tells the landing
    // page's visit count that this one came through an invite link (it counts one open of it).
    const landing = new URL(invite.gameId ? inviteLanding(site, invite.gameId) : `${site.platform}/`);
    landing.search = invite.gameId ? 'utm_source=invite&utm_medium=link' : 'invited=1&utm_source=invite&utm_medium=link';
    const response = NextResponse.redirect(landing, 307);
    response.cookies.set(REFERRAL_COOKIE, invite.ref, cookie);
    return response;
  }

  // A chalk address: on to today's game. The landing's own tags would set the cookie on the next
  // request; setting it here too keeps the zone when a browser drops the query on the way.
  const chalk = chalkLanding(host, pathname, proto);
  if (chalk) {
    const response = NextResponse.redirect(chalk.to, 307);
    if (!request.cookies.has(SOURCE_COOKIE)) response.cookies.set(SOURCE_COOKIE, platform.encodeTags(chalk.tags), cookie);
    return response;
  }

  const routed = routePage(host, pathname, search, proto);
  // Safe to echo: routePage only builds URLs on the platform root, a registered game host, or this host.
  const response = routed.kind === 'redirect' ? NextResponse.redirect(routed.to, 307) : withPolicy(request, host, proto);
  // First touch: the first tagged link wins until sign-up. Only clean tags are ever stored.
  const tags = platform.cleanTags(searchParams.get('utm_source'), searchParams.get('utm_medium'), searchParams.get('utm_campaign'));
  if (tags && !request.cookies.has(SOURCE_COOKIE)) response.cookies.set(SOURCE_COOKIE, platform.encodeTags(tags), cookie);
  return response;
}

/** Lets the page through with its policy: on the request, where Next reads the nonce for its own scripts, and on the response, where the browser enforces it. */
function withPolicy(request: NextRequest, host: string | null, proto: string): NextResponse {
  const policy = contentSecurityPolicy({
    nonce: newNonce(),
    // Only a host we serve is ever written into the policy; a forged Host header gets 'self' alone.
    ...(host && isTrustedHost(host) ? { origin: `${proto}://${host}` } : {}),
    ...(process.env['NEXT_PUBLIC_API_BASE'] ? { apiBase: process.env['NEXT_PUBLIC_API_BASE'].replace(/\/+$/, '') } : {}),
    dev: process.env['NODE_ENV'] === 'development',
  });
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  // Static assets (the email art in public/mail, shops' logos in public/sponsors and the link preview's clip in public/og included), the icons, the root link-preview images, the
  // web app manifest, the service worker and API calls never need this check.
  matcher: ['/((?!_next/|api/|mail/|sponsors/|og/|icon|apple-icon|apple-touch-icon|app-icon/|opengraph-image|twitter-image|favicon.ico|robots.txt|sitemap.xml|llms.txt|manifest.webmanifest|sw.js).*)'],
};
