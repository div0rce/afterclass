'use client';

// apps/web — what to play after a round (docs/FEED.md §7.15): one line about another game and its key, at
// the foot of the result. The server picks it (GET /api/v1/next/game) from every game that is open to this
// player, so a game switched on tomorrow is offered here with no change to any page. It never stands in
// front of the round's own keys, it never opens by itself, and nothing on it is for sale.
import './next-game.css';
import { useEffect, useState, type ReactElement } from 'react';
import Link from 'next/link';
import type { turns } from '@quad/core';
import { api } from './api';
import { usePlayer } from './player';

/** The line: nothing to say keeps its room, so the keys above it stand still. */
export function NextGameView({ next }: { readonly next: turns.NextGameResponse['next'] }): ReactElement {
  if (!next) return <p className="ng-next" data-wait="" aria-hidden="true" />;
  return (
    <Link className="ng-next" href={next.href} data-game={next.game} data-look="live">
      <span>
        <small>{next.name}</small>
        {next.line}
      </span>
      <b>Play</b>
    </Link>
  );
}

/** `after` is the game whose round just ended. A visitor's results are kept nowhere, so they are offered nothing. */
export function NextGame({ after }: { readonly after: string }): ReactElement | null {
  const signedIn = usePlayer().player !== null;
  const [next, setNext] = useState<turns.NextGameResponse['next']>(null);
  useEffect(() => {
    if (!signedIn) return;
    let here = true;
    void api<turns.NextGameResponse>('GET', `/api/v1/next/game?after=${encodeURIComponent(after)}`).then((res) => {
      if (here && res.ok) setNext(res.data?.next ?? null);
    });
    return () => {
      here = false;
    };
  }, [after, signedIn]);
  return signedIn ? <NextGameView next={next} /> : null;
}
