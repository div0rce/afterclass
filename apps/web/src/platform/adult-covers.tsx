'use client';

// apps/web — the covers the public arcade leaves out (ADR-0050). The arcade page is the same for everyone who
// opens it, so it cannot name a game that is only for players who count as 18 or over. This asks the
// server for those covers once it knows who is here, and only then fetches their drawings. For anyone else
// it asks nothing and adds nothing.
import './adult-covers.css';
import { lazy, Suspense, type ComponentType, type CSSProperties, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { useApi } from './api';
import { usePlayer } from './player';

/** Drawn only when one is shown: the public arcade's bundle does not carry them. */
export const DRAWN: Readonly<Record<string, { readonly color: string; readonly Art: ComponentType<{ readonly name: string }> }>> = {
  deadline: { color: '#b8c4ff', Art: lazy(() => import('./deadline-cover')) },
};

/** The covers for the player who is here: none until the server has sent some. */
export function useAdultCovers(): readonly ReactElement[] {
  const { player } = usePlayer();
  const { data } = useApi<platform.ArcadeAdultsResponse>(player?.details.age === 'adult' ? '/api/v1/arcade/adults' : null);
  return adultCovers(data?.shelf ?? []);
}

export function adultCovers(shelf: platform.ArcadeAdultsResponse['shelf']): readonly ReactElement[] {
  return shelf.flatMap((game) => {
    const drawn = DRAWN[game.cover];
    if (!drawn || !game.url) return [];
    const { color, Art } = drawn;
    return [
      <li key={game.key} className="ac-game" data-adult="" style={{ '--game': color, '--game-ink': '#0b0d1c' } as CSSProperties}>
        <a href={game.url} className="ac-cover" aria-label={`Play ${game.name}`}>
          <Suspense fallback={null}>
            <Art name={game.name} />
          </Suspense>
        </a>
        <h3 className="ac-sr">{game.name}</h3>
        <p className="ac-when">{game.when}</p>
        <p className="ac-tagline">{game.tagline}</p>
      </li>,
    ];
  });
}
