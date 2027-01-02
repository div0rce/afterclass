'use client';

// apps/web — somebody in the scene first run happens in (first-scene.tsx, docs/FRONTEND.md §9b): a player's own
// character, in the flat picture they have everywhere else. The place round them has depth and light in it, and the
// people do not: shaded to match it, they looked frightening.
import type { CSSProperties, ReactElement } from 'react';
import type { character } from '@quad/core';
import { NobodyWhole, Whole, type Over } from './character';

/** A picture of somebody, in the drawing's pixels: 40 cells by 54, three pixels to a cell. */
export const PERSON = { w: 120, h: 162 } as const;
/** The row their seat is on, and the row their soles are on. */
const ROW: Readonly<Record<character.Pose, number>> = { sit: 46, play: 46, laugh: 46, cheer: 46, stand: 53 };

export interface SomebodyProps {
  /** A look, or 'nobody' for somebody without a name yet. */
  readonly who: string;
  /** Where they sit or stand, from the middle of the drawing. */
  readonly at: readonly [number, number];
  readonly pose: character.Pose;
  readonly over?: Over | undefined;
  readonly className?: string;
}

export function Somebody({ who, at, pose, over, className }: SomebodyProps): ReactElement {
  const place = { '--x': at[0] - PERSON.w / 2, '--y': at[1] - ROW[pose] * 3, '--w': PERSON.w, '--h': PERSON.h } as CSSProperties;
  return (
    <span className={className ? `fs-at fs-person ${className}` : 'fs-at fs-person'} style={place} data-who={who} data-pose={pose}>
      {who === 'nobody' ? <NobodyWhole pose={pose} /> : <Whole look={who} pose={pose} {...(over ? { over } : {})} />}
    </span>
  );
}
