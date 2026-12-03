// apps/web — the browser's client for the Afterclass API. Always same-origin (the edge routes /api
// on every host), so the HttpOnly session cookie rides along and no token ever touches script.
import { useCallback, useEffect, useState } from 'react';

export interface ApiResult<T> {
  readonly ok: boolean;
  readonly status: number;
  readonly data: T | null;
  /** A message fit to show a player when `ok` is false. */
  readonly message: string;
  /** What the server said about a refusal (`error.details`), when it said anything. */
  readonly details?: Record<string, unknown>;
}

const FALLBACK: Readonly<Record<number, string>> = {
  401: 'Sign in to do that.',
  403: "You can't do that.",
  404: "We couldn't find that.",
  429: 'Too many tries. Give it a moment.',
};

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
    if (res.ok) return { ok: true, status: res.status, data: parsed as T, message: '' };
    return {
      ok: false,
      status: res.status,
      data: null,
      message: parsed?.error?.message ?? FALLBACK[res.status] ?? 'Something went wrong. Try again.',
      ...(parsed?.error?.details ? { details: parsed.error.details } : {}),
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

/** Load a GET endpoint and keep it; `path === null` waits (e.g. until the player is known). */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string; data: T | null; error: string; status: number } | null>(null);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (path === null) return undefined;
    let active = true;
    void api<T>('GET', path).then((res) => {
      // The page may have moved on to another path; a stale answer is dropped.
      if (active) setState({ path, data: res.ok ? res.data : null, error: res.ok ? '' : res.message, status: res.status });
    });
    return () => {
      active = false;
    };
  }, [path, turn]);

  const reload = useCallback(() => setTurn((t) => t + 1), []);
  const fresh = state && state.path === path ? state : null;
  return { data: fresh ? fresh.data : undefined, error: fresh?.error ?? '', status: fresh?.status ?? 0, reload };
}
