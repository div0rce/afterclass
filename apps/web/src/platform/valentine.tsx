// apps/web — Valentine's room (docs/VALENTINE.md). The games, joining and the match are not built
// yet, so the room is one picture and one true line: it is coming, or it is closed. Art first
// (docs/DESIGN.md): the heart in two halves on the room's pink, standing on an ink counter.
import './valentine.css';
import type { CSSProperties, ReactElement } from 'react';
import { getGame } from '@quad/config';
import { valentine } from '@quad/core';
import { valentineAnnounced } from './games';
import { ROOMS } from './rooms';
import { ValentineHeart } from './valentine-art';

/** The one line the room says at `now`. */
export function valentineLine(now: number, env: Record<string, string | undefined> = process.env): string {
  return valentineAnnounced(now, env) ? 'Coming soon.' : 'Closed for now.';
}

export function ValentineRoom({ now }: { readonly now: number }): ReactElement {
  const style = { '--room': ROOMS.valentine.color, '--room-ink': ROOMS.valentine.ink } as CSSProperties;
  return (
    <div className="ac-room vl" style={style}>
      <section className="vl-stage">
        <h1 className="vl-name">Valentine</h1>
        <div className="vl-art">
          <ValentineHeart />
        </div>
        <div className="vl-front">
          <p className="vl-line">{valentineLine(now)}</p>
          <p className="vl-small">{getGame(valentine.VALENTINE_GAME)?.tagline}</p>
        </div>
      </section>
    </div>
  );
}
