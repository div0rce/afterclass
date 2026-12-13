'use client';

// apps/web — counts a page or card being shown (docs/ANALYTICS.md §13.1, ADR-0024). It sends a fixed
// surface id and nothing else; the API adds one to that surface's day count and keeps nothing about
// who looked. With no `id` it follows the page: one count each time the path lands on another page
// (the root layout mounts it once for every page). With an `id` it counts that card once per mount.
// A count that fails is dropped; it is never the visitor's problem.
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
  return null;
}
