// apps/web — Valentine's artwork (docs/VALENTINE.md), drawn in code as flat shapes with ink outlines,
// like the covers in covers.tsx. The heart is the game's mark: a heart in two halves. The left half
// is the player's, cut into fourteen bands, one for each day of the story. The right half is the match's,
// and until the fourteenth it is only a dashed outline that casts no shadow.
import { useId, type ReactElement } from 'react';
import { valentine } from '@quad/core';
import { ROOMS } from './rooms';

const INK = '#0b0d1c';
/** The cover's field is the room's color: the pink of a paper valentine. */
const PINK = ROOMS.valentine.color;
const RED = '#e8112d';
const RED_DEEP = '#c20e26';

/** The two halves of a heart 200 wide and 170 tall, meeting on the line x = 100. */
const LEFT = 'M100 36C92 14 74 0 50 0C22 0 0 20 0 50C0 92 44 128 100 170Z';
const RIGHT = 'M100 36C108 14 126 0 150 0C178 0 200 20 200 50C200 92 156 128 100 170Z';
const TALL = 170;
const BAND = TALL / valentine.GAME_DAYS;

/** A band the player has not earned yet: the paper showing through. */
const BLANK = '#ffd3df';
/** A band for a day of which only the short version is played: colored in, not yet inked. */
const BEGUN = '#ff6b8a';

/**
 * What the picture says about the other half. `unknown`: a dashed outline and a question mark, until
 * matches are out. `none`: no second half. A match is shown as the two of you on the bus (valentine-room.tsx).
 */
export type OtherHalf = 'unknown' | 'none';

interface Heart {
  readonly done?: readonly number[];
  readonly begun?: readonly number[];
  readonly other?: OtherHalf;
}

/**
 * The heart itself, in its own 200 by 170 space. The caller places and scales it. `done` names the
 * days (1 to 14) whose band is filled; left out, every band is, as on the cover. `begun` names
 * the days of which only the short version is played, which get a lighter band.
 *
 * Plain shapes and no hooks, so the link card can draw it too: `clip` is the id of its clip path, one of
 * its own for every heart on a page, and `lettered` is off where the question mark is set by the card
 * (`og/cards.tsx`).
 */
export function heartHalves(clip: string, { done, begun = [], other = 'unknown', lettered = true }: Heart & { readonly lettered?: boolean } = {}): ReactElement {
  const filled = (day: number): boolean => done === undefined || done.includes(day);
  const fill = (day: number): string => (filled(day) ? (day % 2 === 1 ? RED : RED_DEEP) : begun.includes(day) ? BEGUN : BLANK);
  return (
    <g>
      <path d={LEFT} fill={INK} transform="translate(6 6)" />
      <clipPath id={clip}>
        <path d={LEFT} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {Array.from({ length: valentine.GAME_DAYS }, (_, i) => (
          <rect key={i} x="0" y={TALL - (i + 1) * BAND} width="100" height={BAND + 0.5} fill={fill(i + 1)} {...(done === undefined ? {} : { 'data-day': i + 1, 'data-done': filled(i + 1) ? '' : undefined, 'data-begun': !filled(i + 1) && begun.includes(i + 1) ? '' : undefined })} />
        ))}
      </g>
      <path d={LEFT} fill="none" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      {other === 'unknown' ? (
        // On the arcade's shelf this half leans in to meet the other (platform.css).
        <g className="ac-v-half">
          <g transform="translate(20 4) rotate(7 100 170)">
            <path d={RIGHT} fill="none" stroke={INK} strokeWidth="5" strokeDasharray="2 12" strokeLinecap="round" />
            {lettered ? (
              <text className="ac-art-display" x="152" y="96" fontSize="60" textAnchor="middle" fill={INK}>
                ?
              </text>
            ) : null}
          </g>
        </g>
      ) : null}
    </g>
  );
}

/** The heart on the room's stage. The dashed half leans out to the right. */
export function ValentineHeart(heart: Heart): ReactElement {
  const clip = useId();
  return (
    <svg className="vl-heart" viewBox="0 0 252 192" aria-hidden="true" focusable="false">
      <g transform="translate(8 8)">{heartHalves(clip, heart)}</g>
    </svg>
  );
}

/** The arcade cover: a 3:4 poster like every other game's. */
export function ValentineCover(): ReactElement {
  const clip = useId();
  return (
    <svg className="ac-art" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill={PINK} />
      <text className="ac-art-display" x="22" y="48" fontSize="22" fill={INK}>
        FEB 14
      </text>
      <text className="ac-art-display" x="21" y="96" fontSize="40" fill={INK} textLength="258" lengthAdjust="spacingAndGlyphs">
        VALENTINE
      </text>
      <g transform="translate(18 156) scale(1.16)">{heartHalves(clip)}</g>
    </svg>
  );
}
