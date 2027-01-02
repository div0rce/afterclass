// apps/web — small pure helpers for sign-in, plus the game pages' session read. The token never sits
// in the UI's own state beyond the confirm call; the session is an HttpOnly cookie the browser
// carries automatically.
import { isSessionResponse } from '@/lib/api-response';
import { apiPath } from '@/lib/api-base';
import { leaveHere } from '@/platform/app-install';
import { openBeforeSetup, setupAddress, unfinished } from '@/platform/setup';

/** Loose shape check — the server is the authority on which universities may join. */
export function isLikelyEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Keep the first URL token across React Strict Mode's development effect setup/cleanup replay. */
export function retainSignInToken(captured: string | null | undefined, search: string): string | null {
  return captured === undefined ? new URLSearchParams(search).get('token') : captured;
}

/** What to tell the player after asking for a sign-in link. */
export function requestMessage(status: number): string {
  switch (status) {
    case 202:
      return 'Check your email for your sign-in code.';
    case 422:
      return 'Enter a valid email address.';
    case 403:
      return "That address isn't from a university on Afterclass yet. Use your university email.";
    case 429:
      return 'Too many tries. Wait a minute, then ask again.';
    case 503:
      return "Sign-in email isn't working right now, so no code was sent. Try again later.";
    case 0:
      return "Can't reach Afterclass. Check your connection and try again.";
    default:
      return "We couldn't send the code. Try again.";
  }
}

/** What to tell the player when a sign-in link did not work. */
/**
 * That this tab asked for a sign-in mail, and when. Kept for the tab only (sessionStorage), with no
 * address in it, so a reload (or the iPhone app coming back from Mail) still shows the code field.
 */
export const PENDING_KEY = 'signin:pending';
/** As long as the code can still work (the API's VERIFICATION_TTL_SECONDS). */
export const PENDING_MS = 15 * 60 * 1000;

export function pendingSince(raw: string | null, now: number): boolean {
  const at = Number(raw);
  return raw !== null && Number.isFinite(at) && at <= now && now - at < PENDING_MS;
}

/** What the player typed, as the six digits it should be, or null. Spaces and dashes are how a phone shows a code. */
export function cleanCode(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

export function codeMessage(status: number): string {
  switch (status) {
    case 409:
      return "That code didn't work. Check the newest email, or send a new one.";
    case 422:
      return 'Type the six digits from the email.';
    case 429:
      return 'Too many tries. Wait a minute, then try again.';
    case 0:
      return "Can't reach Afterclass. Check your connection and try again.";
    default:
      return "We couldn't sign you in. Send a new code.";
  }
}

export function confirmMessage(status: number): string {
  switch (status) {
    case 409:
      return 'This link has expired or was already used. Links work once.';
    case 422:
      return 'This link is missing its code. Open it straight from the email.';
    case 429:
      return 'Too many tries. Wait a minute, then open the link again.';
    case 0:
      return "Can't reach Afterclass. Check your connection and try again.";
    default:
      return "We couldn't sign you in. Ask for a new link.";
  }
}

/** Where a player lands after signing in: straight on, or through first-run setup. */
export function afterSignIn(result: { readonly onboarded: boolean; readonly next: string | null }, fallback: string): string {
  const next = result.next ?? fallback;
  return result.onboarded ? next : `/start?next=${encodeURIComponent(next)}`;
}

export interface SessionInfo {
  readonly authenticated: boolean;
  readonly handle?: string;
  readonly role?: string;
  /** Whether first run is finished. Absent when the API does not say. */
  readonly onboarded?: boolean;
  /** Whether it has gone past the line that Afterclass is 18 and over. Absent when the API does not say. */
  readonly ageLine?: boolean;
}

/**
 * Where a game's page sends this session, if anywhere: an account that left first run unfinished
 * goes back to it and returns to `here` (a path with its query) when it is done. Null for a
 * visitor, a finished account, a page that stays open, and an API that does not say.
 */
export function setupFor(session: SessionInfo, here: string): string | null {
  if (!session.authenticated || session.onboarded === undefined) return null;
  if (!unfinished({ onboarded: session.onboarded, handle: session.handle ?? '', ageLine: session.ageLine ?? true })) return null;
  return openBeforeSetup(here.split('?')[0] ?? '') ? null : setupAddress(here);
}

/**
 * Take an account that left first run unfinished back to it, from the page that is open. Whatever a
 * game's page asks to learn who is here (the session, or the account its corner draws) goes through
 * this, so no page of a game stays open to an account that quit halfway (docs/FRONTEND.md §9b).
 */
export function resumeSetup(session: SessionInfo): void {
  if (typeof window === 'undefined') return;
  const setup = setupFor(session, `${window.location.pathname}${window.location.search}`);
  if (setup) window.location.replace(setup);
}

export async function fetchSession(): Promise<SessionInfo> {
  try {
    const res = await fetch(apiPath('/api/v1/session'), { credentials: 'include', cache: 'no-store' });
    if (!res.ok) return { authenticated: false };
    const body = (await res.json()) as unknown;
    if (!isSessionResponse(body)) return { authenticated: false };
    const session: SessionInfo = {
      authenticated: body.authenticated,
      ...(body.user?.handle ? { handle: body.user.handle } : {}),
      ...(body.role ? { role: body.role } : {}),
      ...(typeof body.onboarded === 'boolean' ? { onboarded: body.onboarded } : {}),
      ...(typeof body.ageLine === 'boolean' ? { ageLine: body.ageLine } : {}),
    };
    resumeSetup(session);
    return session;
  } catch {
    return { authenticated: false };
  }
}

export async function signOut(): Promise<void> {
  // Push leaves this browser with the session (docs/NOTIFICATIONS.md §14).
  await leaveHere();
  await fetch(apiPath('/api/v1/auth/signout'), { method: 'POST', credentials: 'include' });
}
