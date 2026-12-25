// apps/web — Valentine's room (docs/VALENTINE.md). Until an operator switches the game on, the room
// is one picture and one true line: it is coming, or it is closed. Switched on and in season, the
// stage is handed to the room itself (valentine-room.tsx), which asks the server who is looking.
// Art first (docs/DESIGN.md): the heart in two halves on the room's pink, standing on an ink counter.
import './valentine.css';
import type { CSSProperties, ReactElement } from 'react';
import { getGame } from '@quad/config';
import { valentineStatus } from '@quad/config/games';
import { valentine } from '@quad/core';
import { valentineAnnounced } from './games';
import { ROOMS } from './rooms';
import { ValentineHeart } from './valentine-art';
import { ValentinePlay } from './valentine-room';

/** The one line the room says at `now` while the game is off. */
export function valentineLine(now: number, env: Record<string, string | undefined> = process.env): string {
  return valentineAnnounced(now, env) ? 'Coming soon.' : 'Closed for now.';
}

/** Switched on and in season: the room is played, not announced. The server still decides it for each campus. */
export function valentineLive(now: number, env: Record<string, string | undefined> = process.env): boolean {
  const status = valentineStatus(now, env);
  return status.enabled && status.phase !== 'away';
}

export function ValentineRoom({ now }: { readonly now: number }): ReactElement {
  const style = { '--room': ROOMS.valentine.color, '--room-ink': ROOMS.valentine.ink } as CSSProperties;
  const tagline = getGame(valentine.VALENTINE_GAME)?.tagline ?? '';
  return (
    <div className="ac-room vl" style={style}>
      {valentineLive(now) ? (
        <ValentinePlay tagline={tagline} />
      ) : (
        <section className="vl-stage">
          <h1 className="vl-name">Valentine</h1>
          <div className="vl-art">
            <ValentineHeart />
          </div>
          <div className="vl-front">
            <p className="vl-line">{valentineLine(now)}</p>
            <p className="vl-small">{tagline}</p>
          </div>
        </section>
      )}
    </div>
  );
}
