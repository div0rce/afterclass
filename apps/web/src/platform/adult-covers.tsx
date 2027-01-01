'use client';

// apps/web — the covers the public arcade leaves out (ADR-0050). The arcade page is the same for everyone who
// opens it, so it cannot name a game that is only for players who said they are 18 or over. This asks the
// server for those covers once it knows who is here, and only then fetches their drawings. For anyone else
// it asks nothing and adds nothing.
import './adult-covers.css';
import { lazy, Suspense, type ComponentType, type CSSProperties, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { useApi } from './api';
import { usePlayer } from './player';

const DRAWN: Readonly<Record<string, { readonly color: string; readonly Art: ComponentType }>> = {
  deadline: { color: '#b8c4ff', Art: lazy(() => import('./deadline-cover')) },
};

export function AdultCovers(): ReactElement | null {
  const { player } = usePlayer();
  const { data } = useApi<platform.ArcadeAdultsResponse>(player?.details.age === 'adult' ? '/api/v1/arcade/adults' : null);
  return <AdultShelf shelf={data?.shelf ?? []} />;
}

export function AdultShelf({ shelf }: platform.ArcadeAdultsResponse): ReactElement {
  return (
    <>
      {shelf.map((game) => {
        const drawn = DRAWN[game.cover];
        if (!drawn || !game.url) return null;
        const { color, Art } = drawn;
        return (
          <li key={game.key} className="ac-game" data-adult="" style={{ '--game': color, '--game-ink': '#0b0d1c' } as CSSProperties}>
            <a href={game.url} className="ac-cover" aria-label={`Play ${game.name}`}>
              <Suspense fallback={null}>
                <Art />
              </Suspense>
            </a>
            <h3 className="ac-sr">{game.name}</h3>
            <p className="ac-when">{game.when}</p>
            <p className="ac-tagline">{game.tagline}</p>
          </li>
        );
      })}
    </>
  );
}
