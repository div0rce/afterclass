// apps/api — verification email transport. The flow is identical regardless of delivery, so the
// transport is injected: dev/tests use the logger/capture below; production wires the real provider
// at the composition root. Email is DC3 — never log the full address.
import { Resend, type CreateEmailOptions, type CreateEmailResponse } from 'resend';
import { renderEmail } from './email-layout.js';
import { MAIL_ART } from './mail-art.js';

/** A message the caller wrote. `to` is DC3: a transport delivers it and never logs it. */
export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /** Extra headers, such as List-Unsubscribe. */
  readonly headers?: Readonly<Record<string, string>>;
}

/**
 * The pictures an email's HTML names by `cid:`, as attachments shown in place. They ride inside the
 * email, so no mail app has to fetch them from the site. An email that names none gets none.
 */
export function inlineArt(html: string): Array<{ filename: string; content: Buffer; contentId: string; contentType: string }> {
  return MAIL_ART.filter((art) => html.includes(`cid:${art.contentId}`)).map((art) => ({
    filename: art.filename,
    content: Buffer.from(art.base64, 'base64'),
    contentId: art.contentId,
    contentType: 'image/png',
  }));
}

export interface MailTransport {
  /** `code` is the six digits the asking browser may type instead of opening the link. */
  sendVerificationLink(email: string, token: string, code?: string, codeOnly?: boolean): Promise<void>;
  /** Any mail that is not a sign-in link (a school request to confirm, a launch notice). */
  send(message: MailMessage): Promise<void>;
}

interface ResendEmailClient {
  readonly emails: {
    send(payload: CreateEmailOptions): Promise<CreateEmailResponse>;
  };
}

export interface ResendMailTransportOptions {
  readonly apiKey?: string;
  readonly baseUrl: string;
  readonly from: string;
  readonly client?: ResendEmailClient;
  readonly log?: (message: string) => void;
}

/** Mask an email to its domain for safe logging (DC3 local-part is hidden). */
function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at >= 0 ? `*@${email.slice(at + 1)}` : '*';
}

function verificationUrl(baseUrl: URL, token: string): string {
  const url = new URL('/signin/confirm', baseUrl);
  url.searchParams.set('token', token);
  return url.toString();
}

/** Every email comes from "Afterclass", whatever name the configured sender carries: only its address is used. */
export function afterclassSender(from: string): string {
  const address = /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from;
  return `Afterclass <${address.trim()}>`;
}

/** Production transport: sends a magic-link email via Resend. Requires a verified sender domain in
 *  production; `onboarding@resend.dev` should only be used for provider smoke tests. */
export class ResendMailTransport implements MailTransport {
  readonly #client: ResendEmailClient;
  readonly #baseUrl: URL;
  readonly #from: string;
  readonly #log: (message: string) => void;

  constructor(options: ResendMailTransportOptions) {
    if (!options.client && !options.apiKey) {
      throw new Error('ResendMailTransport requires either a Resend client or apiKey');
    }
    this.#client = options.client ?? new Resend(options.apiKey);
    this.#baseUrl = new URL(options.baseUrl);
    this.#from = afterclassSender(options.from);
    this.#log = options.log ?? (() => undefined);
  }

  async sendVerificationLink(email: string, token: string, code?: string, codeOnly?: boolean): Promise<void> {
    const link = verificationUrl(this.#baseUrl, token);
    const reason = "You got this because someone asked to sign in with this address. If it wasn't you, ignore it.";
    // Asked from the iPhone app: the code alone. A link would open the browser, not the app.
    const appOnly = codeOnly === true && code !== undefined;
    const subject = appOnly ? `${code} is your Afterclass code` : 'Sign in to Afterclass';
    const content = appOnly
      ? {
          preheader: 'Type it in Afterclass. It works once and expires soon.',
          heading: 'Your sign-in code',
          lead: ['Type this code in Afterclass.'],
          code: { value: code },
          after: ['It works once and expires soon.'],
        }
      : code
        ? {
            preheader: `Your code is ${code}. It works once and expires soon.`,
            heading: 'Sign in to Afterclass',
            lead: ['Type this code where you asked to sign in.'],
            code: { value: code },
            button: { label: 'Or sign in with this link', href: link },
            after: ['It signs you in to every Afterclass game. The code and the link expire soon and work once.'],
            fallback: true,
          }
        : {
            preheader: 'Your sign-in link. It works once and expires soon.',
            heading: 'Sign in to Afterclass',
            lead: ['Use this link to sign in to Afterclass.'],
            button: { label: 'Sign in to Afterclass', href: link },
            after: ['It signs you in to every Afterclass game. This link expires soon and can only be used once.'],
            fallback: true,
          };
    const rendered = renderEmail({ siteUrl: this.#baseUrl.origin, subject, reason, ...content });
    const { data, error } = await this.#client.emails.send({
      from: this.#from,
      to: email,
      subject,
      ...rendered,
      attachments: inlineArt(rendered.html),
      tags: [{ name: 'category', value: 'auth_verification' }],
    });

    if (error) {
      throw new Error(`Resend verification email failed: ${error.message}`);
    }
    this.#log(`verification email submitted for ${maskEmail(email)} (resend id ${data?.id ?? 'unknown'})`);
  }

  async send(message: MailMessage): Promise<void> {
    const art = inlineArt(message.html);
    const { data, error } = await this.#client.emails.send({ from: this.#from, ...message, ...(art.length ? { attachments: art } : {}) });
    if (error) {
      throw new Error(`Resend email failed: ${error.message}`);
    }
    this.#log(`email "${message.subject}" submitted (resend id ${data?.id ?? 'unknown'})`);
  }
}

/** Dev-only transport: logs the token + masked recipient so a developer can complete the flow with no
 *  mail provider. NEVER wire this in production — the token is a bearer credential (it alone mints a
 *  session). The composition root gates it behind an explicit opt-in (see runtime.ts). */
export class LogMailTransport implements MailTransport {
  readonly #log: (message: string) => void;

  constructor(log: (message: string) => void = () => undefined) {
    this.#log = log;
  }

  sendVerificationLink(email: string, token: string, code?: string, codeOnly?: boolean): Promise<void> {
    this.#log(`verification link issued for ${maskEmail(email)} (token ${token})${code ? ` code ${code}` : ''}${codeOnly ? ' (code only)' : ''}`);
    return Promise.resolve();
  }

  // The body carries the link a developer needs to finish the flow locally; it has no address in it.
  send(message: MailMessage): Promise<void> {
    this.#log(`email "${message.subject}" for ${maskEmail(message.to)}:\n${message.text}`);
    return Promise.resolve();
  }
}

/** Safe default when no real provider is configured: records that a link was requested (masked
 *  recipient only) WITHOUT ever logging the token. The link is not delivered; this avoids leaking a
 *  session-granting credential to logs in production. Wire a real provider for actual delivery. */
/** Thrown when a sign-in link is requested but no mail provider is configured, so the caller can say
 *  so instead of reporting a link that was never sent. */
export class MailUnavailableError extends Error {
  constructor() {
    super('No mail provider is configured.');
    this.name = 'MailUnavailableError';
  }
}

export class NullMailTransport implements MailTransport {
  readonly #log: (message: string) => void;

  constructor(log: (message: string) => void = () => undefined) {
    this.#log = log;
  }

  sendVerificationLink(email: string, token: string, code?: string): Promise<void> {
    void token;
    void code;
    this.#log(`verification link requested for ${maskEmail(email)} (no mail provider configured; not delivered)`);
    return Promise.reject(new MailUnavailableError());
  }

  send(message: MailMessage): Promise<void> {
    this.#log(`email "${message.subject}" requested for ${maskEmail(message.to)} (no mail provider configured; not delivered)`);
    return Promise.resolve();
  }
}

/** The addresses a deployment may write to, from a comma-separated setting. */
export function parseOnlyTo(raw: string | undefined): ReadonlySet<string> {
  return new Set((raw ?? '').split(',').map((a) => a.trim().toLowerCase()).filter((a) => a.includes('@')));
}

/**
 * What AFTERCLASS_MAIL_ONLY_TO asks for. Unset or blank: null, no limit. Anything else limits mail
 * to the addresses it names, so a setting that names none (a typo, a missing @) sends to nobody.
 */
export function onlyToSetting(raw: string | undefined): ReadonlySet<string> | null {
  return raw === undefined || raw.trim() === '' ? null : parseOnlyTo(raw);
}

/**
 * A deployment that may write to a few addresses only (a private test site: AFTERCLASS_MAIL_ONLY_TO).
 * Mail for anyone else never reaches the provider. A sign-in link for another address fails the way
 * a missing provider does, so the page says no link was sent; any other mail is dropped and logged
 * with the recipient masked.
 */
export class OnlyToMailTransport implements MailTransport {
  readonly #inner: MailTransport;
  readonly #allowed: ReadonlySet<string>;
  readonly #log: (message: string) => void;

  constructor(inner: MailTransport, allowed: ReadonlySet<string>, log: (message: string) => void = () => undefined) {
    this.#inner = inner;
    this.#allowed = allowed;
    this.#log = log;
  }

  #allows(address: string): boolean {
    return this.#allowed.has(address.trim().toLowerCase());
  }

  sendVerificationLink(email: string, token: string, code?: string, codeOnly?: boolean): Promise<void> {
    if (this.#allows(email)) return this.#inner.sendVerificationLink(email, token, code, codeOnly);
    this.#log(`verification link for ${maskEmail(email)} not sent: this site only writes to the addresses in AFTERCLASS_MAIL_ONLY_TO`);
    return Promise.reject(new MailUnavailableError());
  }

  send(message: MailMessage): Promise<void> {
    if (this.#allows(message.to)) return this.#inner.send(message);
    this.#log(`email "${message.subject}" for ${maskEmail(message.to)} not sent: this site only writes to the addresses in AFTERCLASS_MAIL_ONLY_TO`);
    return Promise.resolve();
  }
}
