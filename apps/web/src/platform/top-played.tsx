'use client';

// apps/web — the games most of this campus played this week (docs/CLUBS.md): the arcade's own covers, in the
// order of how many different people played each. The server sends nothing until three games have twenty
// players each, and then there is no row, no heading and no gap.
import type { CSSProperties, ReactElement } from 'react';
import type { clubs } from '@quad/core';
import { getGame } from '@quad/config';
import { useApi } from './api';
import { coverOf, type Cover } from './covers';
import { DailyScene } from './daily-art';

// The daily game has a band of its own on the arcade and no cover; in this row it stands beside ones that do.
const DAILY: Cover = {
  color: '#7cf29a',
  ink: '#0b0d1c',
  Art: () => (
    <span className="ar-daily">
      <span className="ar-daily-name">Daily</span>
      <DailyScene />
    </span>
  ),
};

export function TopPlayed({ urls }: { /** Where each game that can be played now is. */ readonly urls: Readonly<Record<string, string>> }): ReactElement | null {
  const { data } = useApi<{ games: readonly clubs.Played[] }>('/api/v1/arcade/top');
  const games = (data?.games ?? []).flatMap((g) => {
    const cover = g.id === 'daily' ? DAILY : coverOf(g.id);
    const name = getGame(g.id)?.name;
    return cover && name ? [{ ...g, ...cover, name, url: urls[g.id] }] : [];
  });
  if (games.length === 0) return null;
  return (
    <section className="ar-top" aria-labelledby="ar-top-name">
      <h2 id="ar-top-name">Top played this week</h2>
      <ol className="ar-top-row">
        {games.map(({ id, players, name, url, color, ink = '#fff', Art }) => (
          <li key={id} style={{ '--game': color, '--game-ink': ink } as CSSProperties}>
            {url ? (
              <a href={url} className="ac-cover" aria-label={`Play ${name}`}>
                <Art />
              </a>
            ) : (
              <div className="ac-cover" role="img" aria-label={name}>
                <Art />
              </div>
            )}
            <p className="ar-top-players">{players.toLocaleString('en-US')} played</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
