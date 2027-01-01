'use client';

// apps/web — the arcade's shelf. Up to eight covers stand beside the game on top, in two rows; past eight the
// rest stand under both, in rows across the page (@quad/config/shelf). It counts in the browser as well as on
// the server, because a cover for players of 18 or over joins once the player is known: the games for later
// make room, or fill the row it opens.
import type { CSSProperties, ReactElement } from 'react';
import { laterCount, shelfRows } from '@quad/config/shelf';
import { useAdultCovers } from './adult-covers';
import { ArcadeMotion } from './arcade-motion';

export interface ShelfProps {
  /** The season's covers, in order. */
  readonly season: readonly ReactElement[];
  /** Every game for later: as many are shown as fill the rows. */
  readonly later: readonly ReactElement[];
  /** What the page shows, by key. */
  readonly shown: string;
}

export function ArcadeShelf(props: ShelfProps): ReactElement {
  return <ShelfOf {...props} adults={useAdultCovers()} />;
}

export function ShelfOf({ season, later, shown, adults }: ShelfProps & { readonly adults: readonly ReactElement[] }): ReactElement {
  const own = [...season, ...adults];
  const covers = [...own, ...later.slice(0, laterCount(own.length, later.length))];
  const { first, more, across } = shelfRows(covers.length);
  return (
    <>
      {/* Two rows at any width past a phone's. The page reads how many stand in each from here (arcade.css):
          the stage takes what they leave, also once a cover has joined. */}
      <ol className="ac-shelf" aria-label="This season's games" data-across={Math.max(1, Math.ceil(first / 2))}>
        {covers.slice(0, first)}
      </ol>
      {more > 0 ? (
        <ol className="ac-shelf ac-shelf--more" aria-label="More games" style={{ '--shelf': across / 2 } as CSSProperties}>
          {covers.slice(first)}
        </ol>
      ) : null}
      {/* Keyed by what is shown, so a cover that arrives when a week turns over is given turns too. */}
      <ArcadeMotion key={`${shown},${adults.length}`} />
    </>
  );
}
