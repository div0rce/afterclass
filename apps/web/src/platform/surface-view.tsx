'use client';

// apps/web — counts a page or card being shown (docs/ANALYTICS.md §13.1, ADR-0024). It sends a fixed
// surface id and nothing else; the API adds one to that surface's day count and keeps nothing about
// who looked. With no `id` it follows the page: one count each time the path lands on another page
// (the root layout mounts it once for every page). With an `id` it counts that card once per mount.
// A count that fails is dropped; it is never the visitor's problem.
//
// Following the page, it also says how long the page was in front (docs/ANALYTICS.md §13.9,
// ADR-0032): when the tab is hidden or the path moves on, it sends the surface and the milliseconds
// it was visible. The API adds that to a signed-in player's visit and ignores everyone else's.
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { platform } from '@quad/core';
import { api } from './api';

export function SurfaceView({ id }: { readonly id?: platform.ViewSurface }): null {
  const pathname = usePathname();
  const surface = id ?? platform.surfaceOf(pathname ?? '');
  // A card counts once per mount; a page once per path (two guilds are two views of `guild`).
  const shown = id ?? pathname;
  useEffect(() => {
    if (surface) void api('POST', '/api/v1/views', { surface });
  }, [surface, shown]);
  useEffect(() => {
    if (id || !surface) return undefined;
    let since = document.visibilityState === 'visible' ? Date.now() : 0;
    // `keepalive` lets the report finish when the tab is closing.
    const tell = (): void => {
      if (!since) return;
      const ms = Date.now() - since;
      since = 0;
      if (ms < 1000) return;
      void fetch('/api/v1/views/left', {
        method: 'POST', credentials: 'include', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ surface, ms }),
      }).catch(() => undefined);
    };
    let hiddenAt = 0;
    const onVisibility = (): void => {
      if (document.visibilityState !== 'visible') {
        hiddenAt = Date.now();
        tell();
        return;
      }
      // Back after the idle window: the visit that was open is over, so the page is shown again and a
      // new one opens. A shorter absence is the same visit.
      if (hiddenAt && Date.now() - hiddenAt >= platform.SITTING_IDLE_MS) void api('POST', '/api/v1/views', { surface });
      since = Date.now();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', tell);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', tell);
      tell();
    };
  }, [id, surface, shown]);
  return null;
}
