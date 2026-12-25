// apps/api — sign-in endpoints (the magic-link front-door), per the API.md catalog:
// POST /auth/verify/request, POST /auth/verify/confirm, POST /auth/verify/code, POST /auth/signout, POST /auth/signout-all.
//
// One sign-in covers the platform and every game (ADR-0011). A request may arrive on the platform
// root (the university is then read from the email's domain) or on a university's own game host (the
// email must belong to that university). The session cookie is opaque and HttpOnly; the UI never
// sees the token. CSRF: SameSite=Lax plus the origin checks in plugins/csrf.ts.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts, type dto } from '@quad/core';
import { isPlatformHost, isProductionHost, resolveTenantByEmailDomain, safeReturnUrl } from '@quad/config';
import type { AuthService, ConfirmedSignIn } from '../auth/auth-service.js';
import { MailUnavailableError } from '../auth/mail.js';
import type { SessionStore } from '../auth/session-store.js';
import { clearReferralCookie, clearSessionCookies, clearSourceCookie, clearVerifyCookie, presentedSession, REFERRAL_COOKIE, setSessionCookie, setVerifyCookie, SOURCE_COOKIE, VERIFY_COOKIE } from '../auth/cookies.js';

/** A preHandler hook (e.g. the rate limiter). */
type PreHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

export interface AuthRouteOptions {
  readonly sessionTtlSeconds: number;
  /** Set Secure on the cookie (true in production; false only for local http dev). */
  readonly cookieSecure: boolean;
  /** Optional anti-spam/anti-brute-force limiter applied to the verify endpoints. */
  readonly rateLimit?: PreHandler;
  /** Whether a signed-in account has finished first-run onboarding (platform wiring). */
  readonly isOnboarded?: (userId: string) => Promise<boolean>;
  /** The operator's secret for load-test sign-ins (SYNTHETIC_SIGNIN_SECRET). Unset: the endpoint answers 404. */
  readonly syntheticSecret?: string;
  /** Runs when an account signs out of every device, before its sessions go (push leaves with them). */
  readonly onSignOutEverywhere?: (userId: string) => Promise<void>;
}

/** A load-test account's name: short, lowercase, and nothing an address could be built from. */
const SYNTHETIC_NAME = /^[a-z0-9-]{1,32}$/;

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/** An invite reference: the inviter's code, optionally followed by ".<game id>". */
const REF_PATTERN = /^[0-9A-Z]{6,16}(\.[a-z0-9]{2,24})?$/;

export function cleanRef(raw: unknown): string | undefined {
  return typeof raw === 'string' && REF_PATTERN.test(raw) ? raw : undefined;
}

function err(reply: FastifyReply, request: FastifyRequest, status: number, code: dto.ErrorCode, message: string): FastifyReply {
  const body: dto.ErrorResponse = { error: { code, message, requestId: request.id } };
  return reply.status(status).send(body);
}

/** The iPhone app names itself at the end of its user agent (docs/IOS.md). It only picks the mail's wording. */
const fromApp = (request: FastifyRequest): boolean => /\bAfterclassApp\//.test(request.headers['user-agent'] ?? '');

export function makeAuthRoutes(service: AuthService, sessions: SessionStore, opts: AuthRouteOptions): FastifyPluginAsync {
  // Throttle the unauthenticated verify endpoints (keyed by IP) — anti-spam on the email-sending
  // request and anti-brute-force on token confirmation.
  const verifyOpts = opts.rateLimit ? { preHandler: opts.rateLimit } : {};
  const cookie = { secure: opts.cookieSecure, maxAgeSeconds: opts.sessionTtlSeconds };
  return async (app) => {
    app.post('/api/v1/auth/verify/request', verifyOpts, async (request, reply) => {
      const onPlatform = isPlatformHost(request.headers.host);
      if (!request.tenant && !onPlatform) return err(reply, request, 404, 'NOT_FOUND', 'No tenant for this host.');
      const body = (request.body ?? {}) as { email?: unknown; next?: unknown; ref?: unknown };
      if (typeof body.email !== 'string') return err(reply, request, 422, 'VALIDATION_ERROR', 'email is required.');
      // On a university's own host the email must belong to it; on the platform root the email's
      // domain picks the university. Either way an unlisted domain is refused.
      const tenant = request.tenant ?? resolveTenantByEmailDomain(body.email);
      if (!tenant) {
        if (!body.email.includes('@')) return err(reply, request, 422, 'VALIDATION_ERROR', 'Invalid email.');
        return err(reply, request, 403, 'FORBIDDEN', 'This email is not from a university on Afterclass yet.');
      }
      // A return URL is only ever stored after validation: an unchecked one is an open redirect.
      const next = typeof body.next === 'string' ? safeReturnUrl(body.next) : null;
      const ref = cleanRef(body.ref) ?? cleanRef(request.cookies?.[REFERRAL_COOKIE]);
      const tags = contracts.decodeTags(request.cookies?.[SOURCE_COOKIE]);
      const src = tags ? contracts.encodeTags(tags) : undefined;
      let result: Awaited<ReturnType<AuthService['requestVerification']>>;
      try {
        result = await service.requestVerification(
          body.email,
          { id: tenant.id, domains: tenant.domains },
          { ...(next ? { next } : {}), ...(ref ? { ref } : {}), ...(src ? { src } : {}), ...(fromApp(request) ? { codeOnly: true } : {}) },
        );
      } catch (error) {
        // No provider means no email: say so rather than answering "sent" for a link nobody gets.
        if (error instanceof MailUnavailableError) {
          return err(reply, request, 503, 'INTERNAL', 'Sign-in email is not available right now. Try again later.');
        }
        throw error;
      }
      if (!result.ok && result.reason === 'INVALID_EMAIL') return err(reply, request, 422, 'VALIDATION_ERROR', 'Invalid email.');
      if (!result.ok && result.reason === 'DOMAIN_NOT_ALLOWED') {
        return err(reply, request, 403, 'FORBIDDEN', 'This email domain is not eligible for this tenant.');
      }
      // Only this browser may type the mailed code: the handle never reaches a script or the mail.
      if (result.ok) setVerifyCookie(reply, result.handle, { secure: opts.cookieSecure, maxAgeSeconds: service.verificationTtlSeconds });
      return reply.status(202).send({ status: 'sent' });
    });

    const signedInReply = async (request: FastifyRequest, reply: FastifyReply, signedIn: ConfirmedSignIn): Promise<FastifyReply> => {
      setSessionCookie(reply, request, signedIn.sessionId, cookie);
      clearVerifyCookie(reply);
      clearReferralCookie(reply, request); // attribution is recorded; the cookie has done its job
      clearSourceCookie(reply, request);
      const onboarded = opts.isOnboarded ? await opts.isOnboarded(signedIn.userId) : true;
      const response: contracts.ConfirmSignInResponse & { status: 'authenticated' } = {
        status: 'authenticated',
        authenticated: true,
        created: signedIn.created,
        onboarded,
        next: signedIn.next ?? null,
      };
      void reply.header('Cache-Control', 'no-store');
      return reply.status(200).send(response);
    };

    // The mailed code, typed in the browser that asked for it. Five tries per request, then the code
    // is gone and only a new mail helps; the per-IP budget above applies as well.
    app.post('/api/v1/auth/verify/code', verifyOpts, async (request, reply) => {
      if (!request.tenant && !isPlatformHost(request.headers.host)) {
        return err(reply, request, 404, 'NOT_FOUND', 'No tenant for this host.');
      }
      const body = (request.body ?? {}) as { code?: unknown };
      if (typeof body.code !== 'string') return err(reply, request, 422, 'VALIDATION_ERROR', 'code is required.');
      const handle = request.cookies?.[VERIFY_COOKIE];
      const signedIn = typeof handle === 'string' ? await service.confirmSignInByCode(handle, body.code.replace(/\s/g, ''), request.tenant?.id) : null;
      if (signedIn === null) return err(reply, request, 409, 'CONFLICT', 'Wrong, expired, or already-used code.');
      return signedInReply(request, reply, signedIn);
    });

    app.post('/api/v1/auth/verify/confirm', verifyOpts, async (request, reply) => {
      if (!request.tenant && !isPlatformHost(request.headers.host)) {
        return err(reply, request, 404, 'NOT_FOUND', 'No tenant for this host.');
      }
      const body = (request.body ?? {}) as { token?: unknown };
      if (typeof body.token !== 'string') return err(reply, request, 422, 'VALIDATION_ERROR', 'token is required.');
      // On a university's own host, confirmation stays bound to it: a token for another one is rejected.
      const signedIn = await service.confirmSignIn(body.token, request.tenant?.id);
      if (signedIn === null) return err(reply, request, 409, 'CONFLICT', 'Invalid, expired, or already-used token.');
      return signedInReply(request, reply, signedIn);
    });

    // Load-test sign-in (docs/TESTING.md "Synthetic accounts"). Refused on every production host
    // before anything else is looked at, absent unless the operator set a secret, and only on a
    // university's own game host. The account it signs in is marked synthetic for good. Not behind
    // the per-IP sign-in budget: one load runner signs in hundreds of accounts, and the secret (32+
    // characters, compared in constant time) is what keeps everyone else out.
    app.post('/api/v1/auth/synthetic', async (request, reply) => {
      if (isProductionHost(request.headers.host)) return err(reply, request, 403, 'FORBIDDEN', 'Load-test sign-in is never available on production.');
      if (!opts.syntheticSecret) return err(reply, request, 404, 'NOT_FOUND', 'Not found.');
      const presented = request.headers['x-synthetic-secret'];
      if (typeof presented !== 'string' || !timingSafeEqual(digest(presented), digest(opts.syntheticSecret))) {
        return err(reply, request, 403, 'FORBIDDEN', 'Wrong or missing load-test secret.');
      }
      if (!request.tenant) return err(reply, request, 404, 'NOT_FOUND', 'No tenant for this host.');
      const name = (request.body as { name?: unknown } | undefined)?.name;
      if (typeof name !== 'string' || !SYNTHETIC_NAME.test(name)) return err(reply, request, 422, 'VALIDATION_ERROR', 'name must match [a-z0-9-]{1,32}.');
      const signedIn = await service.signInSynthetic(name, request.tenant.id);
      if (!signedIn) return err(reply, request, 403, 'FORBIDDEN', 'That load-test account is not active here.');
      setSessionCookie(reply, request, signedIn.sessionId, cookie);
      void reply.header('Cache-Control', 'no-store');
      return reply.status(200).send({ status: 'authenticated' });
    });

    // Sign out of this browser: the server-side session is destroyed, so the cookie is dead on every
    // subdomain at once, and the cookie itself is cleared for the whole platform.
    app.post('/api/v1/auth/signout', async (request, reply) => {
      const presented = presentedSession(request);
      if (!request.account || !presented) return err(reply, request, 401, 'UNAUTHENTICATED', 'Not signed in.');
      await sessions.revoke(presented.id);
      clearSessionCookies(reply, request);
      return reply.status(200).send({ status: 'signed-out' });
    });

    // Sign out everywhere: every session of this account, on every device.
    app.post('/api/v1/auth/signout-all', async (request, reply) => {
      if (!request.account) return err(reply, request, 401, 'UNAUTHENTICATED', 'Not signed in.');
      // Signing out never waits on, or fails with, anything else that leaves with the sessions.
      await opts.onSignOutEverywhere?.(request.account.userId).catch((cause: unknown) => request.log.warn({ err: cause }, 'cleanup on sign out everywhere failed'));
      await sessions.revokeAllForUser(request.account.userId);
      clearSessionCookies(reply, request);
      return reply.status(200).send({ status: 'signed-out' });
    });
  };
}
