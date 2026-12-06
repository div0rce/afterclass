'use client';

// apps/web — counts an arrival, once per tab (docs/ANALYTICS.md §13). It sends the link's campaign
// tags and nothing else; the API adds one to a day's count and keeps nothing about the visitor. The
// tab remembers it already counted (sessionStorage), which is never sent anywhere. The tags are then
// taken off the address, so a copied link does not carry them on.
import { useEffect } from 'react';

const SEEN = 'ac_arrived';
const TAGS = ['utm_source', 'utm_medium', 'utm_campaign'] as const;

export function Arrival(): null {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(SEEN)) return;
      sessionStorage.setItem(SEEN, '1');
    } catch {
      return; // storage refused: better uncounted than counted on every page
    }
    const url = new URL(window.location.href);
    const [source, medium, campaign] = TAGS.map((t) => url.searchParams.get(t) ?? undefined);
    void fetch('/api/v1/visits', {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source, medium, campaign }),
    }).catch(() => undefined);
    if (TAGS.some((t) => url.searchParams.has(t))) {
      for (const t of TAGS) url.searchParams.delete(t);
      window.history.replaceState(null, '', url); // Next folds native replaceState into its router
    }
  }, []);
  return null;
}
