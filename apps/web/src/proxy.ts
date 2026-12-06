// apps/web — runs before every page: sends each path to the host it belongs on (platform root or
// game host, see platform/routes.ts) and turns an invite link into a first-party cookie.
import { NextResponse, type NextRequest } from 'next/server';
import { platformRootFor } from '@quad/config';
import { parseInvite, routePage, schemeFor, siteOrigins } from '@/platform/routes';

/** Who invited this visitor. HttpOnly: only the API reads it, when the visitor signs up. */
const REFERRAL_COOKIE = 'ac_ref';
const THIRTY_DAYS = 60 * 60 * 24 * 30;

export function proxy(request: NextRequest) {
  const host = request.headers.get('host');
  const proto = schemeFor(host, request.headers.get('x-forwarded-proto'));
  const { pathname, search } = request.nextUrl;

  const invite = host ? parseInvite(pathname) : null;
  if (host && invite) {
    const site = siteOrigins(host, proto);
    // A game invite lands on that game; a platform invite on the homepage, marked so its link preview
    // reads "You're invited" (app/(platform)/page.tsx).
    const response = NextResponse.redirect(invite.gameId ? `${site.game(invite.gameId)}/` : `${site.platform}/?invited=1`, 307);
    const domain = platformRootFor(host);
    response.cookies.set(REFERRAL_COOKIE, invite.ref, {
      httpOnly: true,
      secure: proto === 'https',
      sameSite: 'lax',
      path: '/',
      maxAge: THIRTY_DAYS,
      ...(domain ? { domain } : {}),
    });
    return response;
  }

  const routed = routePage(host, pathname, search, proto);
  // Safe to echo: routePage only builds URLs on the platform root, a registered game host, or this host.
  return routed.kind === 'redirect' ? NextResponse.redirect(routed.to, 307) : NextResponse.next();
}

export const config = {
  // Static assets (the email art in public/mail included), the icons, the root link-preview images and
  // API calls never need this check.
  matcher: ['/((?!_next/|api/|mail/|icon|apple-icon|opengraph-image|twitter-image|favicon.ico).*)'],
};
