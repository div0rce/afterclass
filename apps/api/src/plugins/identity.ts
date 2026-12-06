// apps/api — request identity. On every request the opaque session cookie is validated against the
// server-side session store and the user's ACTIVE membership (BE-INV-6 / PRIN-NO-ANON). The result is
// `request.account` (the Afterclass account, on any trusted host) and `request.principal` (the same
// account, only on its own university's game host). Anything short of a valid session leaves both
// null, so writes are rejected with 401: no anonymous writes, no header-trust bypass. With no session
// store wired, both are always null.
import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import { isTrustedHost } from '@quad/config';
import type { SessionStore } from '../auth/session-store.js';
import { resolveAccount, type MembershipLookup } from '../auth/principal.js';
import { clearLegacyCookie, presentedSession, setSessionCookie, type SessionCookieOptions } from '../auth/cookies.js';

export { SESSION_COOKIE } from '../auth/cookies.js';

export interface IdentityResolver {
  readonly store: SessionStore;
  readonly memberships: MembershipLookup;
}

export function makeIdentityPlugin(resolver?: IdentityResolver, cookie?: SessionCookieOptions): FastifyPluginAsync {
  return fp(
    async (app) => {
      app.decorateRequest('principal', null);
      app.decorateRequest('account', null);
      if (!resolver) return; // no auth wired → both stay null (writes 401)
      app.addHook('onRequest', async (request, reply) => {
        request.account = null;
        request.principal = null;
        // The cookie is only honored on hosts the platform serves.
        if (!request.tenant && !isTrustedHost(request.headers.host)) return;
        const presented = presentedSession(request);
        if (!presented) return;
        const account = await resolveAccount(resolver.store, resolver.memberships, presented.id);
        if (!account) return;
        request.account = account;
        if (request.tenant?.id === account.tenantId) request.principal = account;
        // A sign-in from before the platform: move it onto the shared cookie, once.
        if (presented.legacy && cookie) {
          setSessionCookie(reply, request, presented.id, cookie);
          clearLegacyCookie(reply);
        }
      });
    },
    { name: 'identity' },
  );
}
