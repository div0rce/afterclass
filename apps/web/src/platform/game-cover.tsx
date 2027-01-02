'use client';

// apps/web — any game's cover by its id, the ones the public arcade leaves out included: for the places the
// server has already decided this player may be told about a game (a feed card, the "what next" band).
import { Suspense, type CSSProperties, type ReactElement } from 'react';
import { DRAWN } from './adult-covers';
import { COVERS } from './covers';

/** What the site draws for a game: its cover, its color and the type on it. Null for a game it has no cover for. */
export function gameCover(id: string, name: string): { readonly color: string; readonly ink: string; readonly art: ReactElement } | null {
  const cover = Object.hasOwn(COVERS, id) ? COVERS[id] : undefined;
  if (cover) return { color: cover.color, ink: cover.ink ?? '#fff', art: <cover.Art /> };
  const late = Object.hasOwn(DRAWN, id) ? DRAWN[id] : undefined;
  return late ? { color: late.color, ink: '#0b0d1c', art: <Suspense fallback={null}><late.Art name={name} /></Suspense> } : null;
}

export const roomOf = (c: { readonly color: string; readonly ink: string }): CSSProperties => ({ '--room': c.color, '--room-ink': c.ink }) as CSSProperties;
