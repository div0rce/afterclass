// apps/api — verification + session issuance (the auth front-door). The magic-link flow:
//   request → validate the email domain against the university allowlist (AUTH-INV-4) → single-use
//   token (and a six-digit code only the asking browser may type) → confirm → find/create the account + participant membership → issue a session, but only
//   if the membership is ACTIVE (a suspended/banned email never gets a session).
// One account signs a player into every game (ADR-0011). All collaborators are injected, so the
// logic is unit-testable and tenant-neutral.
import type { SessionStore } from './session-store.js';
import { CODE_PATTERN, HANDLE_PATTERN, newCodeHandle, newVerificationCode, newVerificationToken, type VerificationStore } from './verification-store.js';
import type { MailTransport } from './mail.js';

export interface AuthRepository {
  /** `synthetic` creates a load-test account, and must refuse (throw for) an existing real one. */
  findOrCreateUserByEmail(email: string, synthetic?: boolean): Promise<{ id: string; created?: boolean }>;
  ensureActiveMembership(tenantId: string, userId: string, role: string): Promise<void>;
  findActiveMembership(tenantId: string, userId: string): Promise<{ role: string } | null>;
}

export interface AuthTenant {
  readonly id: string;
  readonly domains: readonly string[];
}

/** A completed sign-in, handed to the platform (invite attribution, account defaults). */
export interface SignInEvent {
  readonly userId: string;
  readonly tenantId: string;
  /** The verified address. Private: used to derive the account's identity key, never stored again or logged. */
  readonly email: string;
  /** True when this sign-in created the account. */
  readonly created: boolean;
  readonly ref?: string;
  /** Campaign tags the browser arrived with: source/medium/campaign. */
  readonly src?: string;
}

export interface AuthServiceDeps {
  readonly verifications: VerificationStore;
  /** Sign-in needs only the link mail; the transport's general `send` belongs to other flows. */
  readonly mail: Pick<MailTransport, 'sendVerificationLink'>;
  readonly repo: AuthRepository;
  readonly sessions: SessionStore;
  readonly verificationTtlSeconds: number;
  readonly sessionTtlSeconds: number;
  /** Injectable token generator (tests). */
  readonly newToken?: () => string;
  /** Injectable code generator (tests). */
  readonly newCode?: () => string;
  /** Runs after the account exists and before the session is issued. A failure here never blocks sign-in. */
  readonly onSignIn?: (event: SignInEvent) => Promise<void>;
}

export type RequestVerificationResult =
  /** `handle` goes to the asking browser alone (an HttpOnly cookie): the mailed code works only with it. */
  | { readonly ok: true; readonly handle: string }
  | { readonly ok: false; readonly reason: 'INVALID_EMAIL' | 'DOMAIN_NOT_ALLOWED' };

export interface RequestVerificationOptions {
  /** Already validated with safeReturnUrl. */
  readonly next?: string;
  readonly ref?: string;
  readonly src?: string;
  /** Asked from the iPhone app: mail the code with no link, which would open the browser instead. */
  readonly codeOnly?: boolean;
}

export interface ConfirmedSignIn {
  readonly sessionId: string;
  readonly userId: string;
  readonly tenantId: string;
  readonly created: boolean;
  readonly next?: string;
}

/** Load-test accounts' addresses: `.invalid` is reserved (RFC 2606) and never a university's. */
export const SYNTHETIC_EMAIL_DOMAIN = 'synthetic.invalid';

/** Canonicalize an email so case/whitespace variants map to one account. */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function emailDomain(email: string): string | null {
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return null;
  return email.slice(at + 1);
}

export class AuthService {
  readonly #deps: AuthServiceDeps;

  constructor(deps: AuthServiceDeps) {
    this.#deps = deps;
  }

  get verificationTtlSeconds(): number {
    return this.#deps.verificationTtlSeconds;
  }

  get sessionTtlSeconds(): number {
    return this.#deps.sessionTtlSeconds;
  }

  /** Validate the email domain against the tenant allowlist, then issue + send a single-use token. */
  async requestVerification(rawEmail: string, tenant: AuthTenant, options: RequestVerificationOptions = {}): Promise<RequestVerificationResult> {
    const email = normalizeEmail(rawEmail);
    const domain = emailDomain(email);
    if (domain === null) return { ok: false, reason: 'INVALID_EMAIL' };
    const allowed = tenant.domains.some((d) => d.toLowerCase() === domain);
    if (!allowed) return { ok: false, reason: 'DOMAIN_NOT_ALLOWED' };

    const token = (this.#deps.newToken ?? newVerificationToken)();
    await this.#deps.verifications.create(
      {
        email,
        tenantId: tenant.id,
        ...(options.next ? { next: options.next } : {}),
        ...(options.ref ? { ref: options.ref } : {}),
        ...(options.src ? { src: options.src } : {}),
      },
      token,
      this.#deps.verificationTtlSeconds,
    );
    // The code is a second way to spend the same token: for a player whose mail opens somewhere the
    // sign-in was not asked from (the iPhone app, another browser). It is useless without the handle.
    const code = (this.#deps.newCode ?? newVerificationCode)();
    const handle = newCodeHandle();
    await this.#deps.verifications.createCode(handle, code, token, this.#deps.verificationTtlSeconds);
    await this.#deps.mail.sendVerificationLink(email, token, code, options.codeOnly === true);
    return { ok: true, handle };
  }

  /** Confirm with the typed code. Same result as the link; null for a wrong, spent or expired code. */
  async confirmSignInByCode(handle: string, code: string, expectedTenantId?: string): Promise<ConfirmedSignIn | null> {
    if (!HANDLE_PATTERN.test(handle) || !CODE_PATTERN.test(code)) return null;
    const token = await this.#deps.verifications.tryCode(handle, code);
    return token === null ? null : this.confirmSignIn(token, expectedTenantId);
  }

  /**
   * Confirm a token: ensure the account + participant membership, then issue a session — unless the
   * membership is not active, or the caller pins a tenant (a university's own host) and the token
   * belongs to another one. Returns the session, or null.
   */
  async confirmSignIn(token: string, expectedTenantId?: string): Promise<ConfirmedSignIn | null> {
    const pending = await this.#deps.verifications.consume(token);
    if (!pending) return null;
    if (expectedTenantId !== undefined && pending.tenantId !== expectedTenantId) return null; // bound to another tenant
    const user = await this.#deps.repo.findOrCreateUserByEmail(pending.email);
    await this.#deps.repo.ensureActiveMembership(pending.tenantId, user.id, 'participant');
    // Never hand out a session to a suspended/banned member (ensure* leaves an existing one as-is).
    const membership = await this.#deps.repo.findActiveMembership(pending.tenantId, user.id);
    if (!membership) return null;
    const created = user.created === true;
    if (this.#deps.onSignIn) {
      // Attribution and defaults are best-effort: a failure there must not lock a player out.
      await this.#deps
        .onSignIn({ userId: user.id, tenantId: pending.tenantId, email: pending.email, created, ...(pending.ref ? { ref: pending.ref } : {}), ...(pending.src ? { src: pending.src } : {}) })
        .catch(() => undefined);
    }
    const sessionId = await this.#deps.sessions.create({ userId: user.id, tenantId: pending.tenantId }, this.#deps.sessionTtlSeconds);
    return { sessionId, userId: user.id, tenantId: pending.tenantId, created, ...(pending.next ? { next: pending.next } : {}) };
  }

  /**
   * Sign in a load-test account (docs/TESTING.md "Synthetic accounts"): `<name>+<tenant>@synthetic.invalid`,
   * a domain no university has and no mail reaches, so no real student can ever be one. No invite
   * attribution and no sign-in follow-ups. The caller has already refused production hosts and
   * checked the operator's secret. Returns null when the membership is not active.
   */
  async signInSynthetic(name: string, tenantId: string): Promise<{ sessionId: string; userId: string } | null> {
    const user = await this.#deps.repo.findOrCreateUserByEmail(`${name}+${tenantId}@${SYNTHETIC_EMAIL_DOMAIN}`, true);
    await this.#deps.repo.ensureActiveMembership(tenantId, user.id, 'participant');
    if (!(await this.#deps.repo.findActiveMembership(tenantId, user.id))) return null;
    const sessionId = await this.#deps.sessions.create({ userId: user.id, tenantId }, this.#deps.sessionTtlSeconds);
    return { sessionId, userId: user.id };
  }

  /** Session id only (kept for callers that need nothing else). */
  async confirm(token: string, expectedTenantId: string): Promise<string | null> {
    return (await this.confirmSignIn(token, expectedTenantId))?.sessionId ?? null;
  }
}
