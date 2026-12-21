'use client';

// apps/web — one card of the feed (docs/FEED.md §7.7): a whole screen. The top is the scene, lit in
// the color of the game the card is about, with a word set big behind it like a poster. The bottom is
// the ink counter the scene stands on: one line, and the one thing to press. The players a card names
// sit down its right edge, each a way to their profile.
import type { CSSProperties, HTMLAttributes, ReactElement, ReactNode, Ref } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { Avatar } from './pixels';
import type { RoomKey } from './rooms';
import { roomStyle } from './ui';

/** The light of a card that is about nothing in particular: the room's own. */
export const NIGHT = { '--room': '#2a3070', '--room-ink': '#f7f4ea' } as CSSProperties;

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  readonly room: RoomKey;
  readonly kind: string;
  /** The scene's poster word. It is artwork: the line under the scene says the same in plain type. */
  readonly word?: string;
  readonly scene: ReactNode;
  /** The scene carries something to read (a number, a split), so it is not hidden from a screen reader. */
  readonly sceneRead?: boolean;
  /** The players the card names, for the rail. */
  readonly people?: readonly platform.PlayerCard[];
  /** A control for the rail, under the players. */
  readonly tool?: ReactNode;
  readonly cardRef?: Ref<HTMLElement>;
  readonly children: ReactNode;
}

export function Card({ room, kind, word, scene, sceneRead = false, people = [], tool, cardRef, children, style, ...rest }: CardProps): ReactElement {
  return (
    <article ref={cardRef} className="fd-card" data-kind={kind} style={{ ...roomStyle(room), ...style } as CSSProperties} {...rest}>
      <div className="fd-scene" {...(sceneRead ? {} : { 'aria-hidden': true })}>
        {word ? (
          <span className="fd-word" aria-hidden="true">
            {word}
          </span>
        ) : null}
        {scene}
      </div>
      {people.length > 0 || tool ? (
        <div className="fd-rail">
          {people.map((p) => (
            <Link key={p.handle} className="fd-who" href={`/u/${encodeURIComponent(p.handle)}`} aria-label={`@${p.handle}`}>
              <Avatar card={p} size={44} />
            </Link>
          ))}
          {tool}
        </div>
      ) : null}
      <div className="fd-info">{children}</div>
    </article>
  );
}
