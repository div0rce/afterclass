// apps/web — the platform root host only serves the landing page (and its live feed). Any other path
// there (e.g. /canvas, a tenant route) goes back to "/", since tenant pages need a game/campus host.
import { NextResponse, type NextRequest } from 'next/server';
import { isPlatformHost } from '@/platform/host';

export function platformRedirect(host: string | null, pathname: string): boolean {
  return isPlatformHost(host) && pathname !== '/' && pathname !== '/live/quad';
}

export function proxy(request: NextRequest) {
  const host = request.headers.get('host');
  if (!platformRedirect(host, request.nextUrl.pathname)) return NextResponse.next();
  // Behind the edge/tunnel the internal URL is plain http, so use the forwarded scheme. The host is
  // safe to echo: platformRedirect only passes the configured platform host(s).
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' ? 'https' : 'http';
  return NextResponse.redirect(`${proto}://${host}/`, 307);
}

export const config = {
  // Static assets, the icon and API calls never need this check.
  matcher: ['/((?!_next/|api/|icon|favicon.ico).*)'],
};
