// apps/web — the browser's client for the Afterclass API. Always same-origin (the edge routes /api
// on every host), so the HttpOnly session cookie rides along and no token ever touches script.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { WAKE } from './native';

export interface ApiResult<T> {
  readonly ok: boolean;
  readonly status: number;
  readonly data: T | null;
  /** A message fit to show a player when `ok` is false. */
  readonly message: string;
  /** What the server said about a refusal (`error.details`), when it said anything. */
  readonly details?: Record<string, unknown>;
  /** Asked too often: how many seconds until the server answers again. */
  readonly wait?: number;
}

const FALLBACK: Readonly<Record<number, string>> = {
  401: 'Sign in to do that.',
  403: "You can't do that.",
  404: "We couldn't find that.",
  429: 'Too many tries. Give it a moment.',
};

/**
 * Writes that can unlock nothing and pay nothing: counters, reading marks, sign-in, the staff desk.
 * After any other write that worked, the account is read again (player.tsx), so tickets and an
 * unlock show on the screen where they were earned.
 */
const QUIET = ['/api/v1/staff', '/api/v1/auth', '/api/v1/account', '/api/v1/views', '/api/v1/notifications', '/api/v1/feed', '/api/v1/slots', '/api/v1/push', '/api/v1/next', '/api/v1/app', '/api/v1/tutorials'];
export const isEarning = (method: string, path: string): boolean => method !== 'GET' && !QUIET.some((p) => path === p || path.startsWith(`${p}/`));

const earners = new Set<() => void>();
/** Hear about every write that worked and could have earned something. Returns the way to stop. */
export function onEarning(tell: () => void): () => void {
  earners.add(tell);
  return () => void earners.delete(tell);
}

export async function api<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  headers: Readonly<Record<string, string>> = {},
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const parsed = (await res.json().catch(() => null)) as { error?: { message?: string; details?: Record<string, unknown> } } | null;
    if (res.ok) {
      if (isEarning(method, path)) for (const tell of earners) tell();
      return { ok: true, status: res.status, data: parsed as T, message: '' };
    }
    return {
      ok: false,
      status: res.status,
      data: null,
      message: parsed?.error?.message ?? FALLBACK[res.status] ?? 'Something went wrong. Try again.',
      ...(parsed?.error?.details ? { details: parsed.error.details } : {}),
      ...(res.status === 429 ? { wait: Math.min(60, Math.max(1, Number(res.headers.get('retry-after')) || 5)) } : {}),
    };
  } catch {
    return { ok: false, status: 0, data: null, message: "Can't reach Afterclass. Check your connection." };
  }
}

export interface Loaded<T> {
  /** undefined while the first load is in flight. */
  readonly data: T | null | undefined;
  readonly error: string;
  readonly status: number;
  /** Fetch again (after a change the page just made). */
  readonly reload: () => void;
}

/**
 * The last answer each GET gave, kept while the page is open. Coming back to a room draws what was
 * known at once and asks again behind it, so a tab never opens on a blank. It holds only what this
 * browser was already shown; `forget` empties it when the player changes.
 */
const kept = new Map<string, unknown>();
const KEEP = 60;

/** Goes up when the player changes: an answer asked for before that belongs to the last player. */
let sitting = 0;
export const sittingNow = (): number => sitting;

const seats = new Set<() => void>();
const onSitting = (tell: () => void): (() => void) => {
  seats.add(tell);
  return () => seats.delete(tell);
};

/** Another player (or nobody) is here now: what was kept goes, and every screen still open asks again as them. */
export function forget(): void {
  sitting += 1;
  kept.clear();
  for (const tell of seats) tell();
}

/**
 * Paths that are always waited for. A staff queue is never drawn from memory, and opening the inbox
 * marks it read, which must never happen on the strength of an old list.
 */
const NEVER_KEPT = ['/api/v1/staff', '/api/v1/notifications'];

/** Keep an answer for the next visit to its path, unless the player has changed since it was asked for. */
export function remember(path: string, data: unknown, askedIn: number = sitting): void {
  if (askedIn !== sitting || NEVER_KEPT.some((p) => path.startsWith(p))) return;
  kept.delete(path);
  kept.set(path, data);
  // The oldest goes first: a long sitting never grows without end.
  if (kept.size > KEEP) for (const first of kept.keys()) { kept.delete(first); break; }
}

/** Paths that are not asked again when a tab comes back: the feed stays on the card it was left on. */
const HOLDS = ['/api/v1/feed'];

/** What one request to `path` brought, for the player it was asked as. */
interface Answered<T> {
  readonly path: string;
  readonly askedIn: number;
  readonly data: T | null;
  readonly error: string;
  readonly status: number;
}

/**
 * What a screen shows once an answer is in. A connection lost while asking again unprompted keeps what
 * is on screen, but only when something is: a page still waiting for its first answer has to say why.
 * Being asked to slow down says nothing about what is on screen, so that stays however it was asked.
 */
export function settle<T>(now: Answered<T> | null, next: Answered<T>, unprompted: boolean): Answered<T> | null {
  if (next.status !== 429 && (!unprompted || next.status !== 0)) return next;
  const same = now !== null && now.path === next.path && now.askedIn === next.askedIn;
  return (same ? now.data !== null : kept.has(next.path)) ? now : next;
}

/** Load a GET endpoint and keep it; `path === null` waits (e.g. until the player is known). */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<Answered<T> | null>(null);
  const [turn, setTurn] = useState(0);
  /** True while asking again unprompted: a lost connection then keeps what is on screen. */
  const quiet = useRef(false);
  const askedIn = useSyncExternalStore(onSitting, sittingNow, sittingNow);

  useEffect(() => {
    if (path === null) return undefined;
    let active = true;
    let later: ReturnType<typeof setTimeout> | undefined;
    const quietly = quiet.current;
    quiet.current = false;
    void api<T>('GET', path).then((res) => {
      if (res.ok) remember(path, res.data, askedIn);
      // A refusal is never papered over with an old answer: what was kept for this path goes.
      else if (res.status !== 0 && res.status !== 429) kept.delete(path);
      // The page may have moved on to another path; a stale answer is dropped.
      if (!active) return;
      const next = { path, askedIn, data: res.ok ? res.data : null, error: res.ok ? '' : res.message, status: res.status };
      setState((now) => settle(now, next, quietly));
      // Asked too often: once more when the server said it would answer, so what is on screen does not stay old.
      if (res.wait === undefined) return;
      later = setTimeout(() => {
        quiet.current = true;
        setTurn((t) => t + 1);
      }, res.wait * 1000);
    });
    return () => {
      active = false;
      clearTimeout(later);
    };
  }, [path, turn, askedIn]);

  // In the iPhone app a tab keeps its page while the player is elsewhere, buying the very thing it lists.
  useEffect(() => {
    if (path === null || HOLDS.some((p) => path.startsWith(p))) return undefined;
    const again = (): void => {
      quiet.current = true;
      setTurn((t) => t + 1);
    };
    window.addEventListener(WAKE, again);
    return () => window.removeEventListener(WAKE, again);
  }, [path]);

  const reload = useCallback(() => setTurn((t) => t + 1), []);
  // An answer the last player was given is not this one's, on a screen that stayed open through the change.
  const fresh = state && state.path === path && state.askedIn === askedIn ? state : null;
  if (fresh) return { data: fresh.data, error: fresh.error, status: fresh.status, reload };
  // Not answered yet this visit: what the last visit knew, when there is any.
  const known = path !== null && kept.has(path) ? (kept.get(path) as T) : undefined;
  return { data: known, error: '', status: known === undefined ? 0 : 200, reload };
}
