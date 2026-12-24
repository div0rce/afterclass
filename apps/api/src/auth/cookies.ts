// apps/api — the session cookie. One cookie signs a player into the platform root and every game
// subdomain: when the request host sits under the platform root the cookie is set for that root
// (`Domain=afterclass.lol`), otherwise it stays host-only. It is always HttpOnly (no script can read
// it), SameSite=Lax (browsers do not attach it to cross-site POSTs) and Secure outside local dev.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sessionCookieDomain } from '@quad/config';

export const SESSION_COOKIE = 'ac_session';
/** The host-only cookie Quad issued before the platform existed. Read once, then replaced. */
export const LEGACY_SESSION_COOKIE = 'quad_session';
/** Who invited this visitor (set by the web app on an invite link). Value: CODE or CODE.game. */
export const REFERRAL_COOKIE = 'ac_ref';
/** The campaign tags of the first tagged link this browser opened (set by the web app). Value: source/medium/campaign. */
export const SOURCE_COOKIE = 'ac_src';

/** This browser already counted as a visit (docs/ANALYTICS.md §13). Value `1`; a browser-session cookie. */
export const VISIT_COOKIE = 'ac_visit';

/**
 * The asking browser's right to type the mailed sign-in code (docs/AUTHENTICATION.md §8a). Host-only,
 * HttpOnly, sent to the sign-in endpoints alone, and gone when the code is.
 */
export const VERIFY_COOKIE = 'ac_verify';
const VERIFY_PATH = '/api/v1/auth/verify';

export function setVerifyCookie(reply: FastifyReply, handle: string, opts: SessionCookieOptions): void {
  void reply.setCookie(VERIFY_COOKIE, handle, { httpOnly: true, secure: opts.secure, sameSite: 'lax', path: VERIFY_PATH, maxAge: opts.maxAgeSeconds });
}

export function clearVerifyCookie(reply: FastifyReply): void {
  void reply.clearCookie(VERIFY_COOKIE, { path: VERIFY_PATH });
}

export interface SessionCookieOptions {
  readonly secure: boolean;
  readonly maxAgeSeconds: number;
}

function domainFor(request: FastifyRequest): { domain?: string } {
  const domain = sessionCookieDomain(request.headers.host);
  return domain ? { domain } : {};
}

export function setSessionCookie(reply: FastifyReply, request: FastifyRequest, sessionId: string, opts: SessionCookieOptions): void {
  void reply.setCookie(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: opts.secure,
    sameSite: 'lax',
    path: '/',
    maxAge: opts.maxAgeSeconds,
    ...domainFor(request),
  });
}

/** Drop the legacy host-only cookie (after its session moved to the shared cookie). */
export function clearLegacyCookie(reply: FastifyReply): void {
  void reply.clearCookie(LEGACY_SESSION_COOKIE, { path: '/' });
}

/** Sign-out: clear the shared cookie, any host-only copy of it, and the legacy cookie. */
export function clearSessionCookies(reply: FastifyReply, request: FastifyRequest): void {
  const scoped = domainFor(request);
  void reply.clearCookie(SESSION_COOKIE, { path: '/', ...scoped });
  if (scoped.domain) void reply.clearCookie(SESSION_COOKIE, { path: '/' });
  clearLegacyCookie(reply);
}

export function clearReferralCookie(reply: FastifyReply, request: FastifyRequest): void {
  void reply.clearCookie(REFERRAL_COOKIE, { path: '/', ...domainFor(request) });
}

/**
 * Mark this browser as counted until it closes. Set for the platform root, so a visit that moves
 * from afterclass.lol to a game's host is still one visit. No Max-Age: the browser drops it on exit.
 */
export function setVisitCookie(reply: FastifyReply, request: FastifyRequest, secure: boolean): void {
  void reply.setCookie(VISIT_COOKIE, '1', { httpOnly: true, secure, sameSite: 'lax', path: '/', ...domainFor(request) });
}

export function clearSourceCookie(reply: FastifyReply, request: FastifyRequest): void {
  void reply.clearCookie(SOURCE_COOKIE, { path: '/', ...domainFor(request) });
}

/** The session id a request presents, and whether it came from the legacy cookie. */
export function presentedSession(request: FastifyRequest): { id: string; legacy: boolean } | null {
  const current = request.cookies?.[SESSION_COOKIE];
  if (current) return { id: current, legacy: false };
  const legacy = request.cookies?.[LEGACY_SESSION_COOKIE];
  return legacy ? { id: legacy, legacy: true } : null;
}
