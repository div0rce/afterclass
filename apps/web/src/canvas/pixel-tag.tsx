// apps/web — the tag of a picked pixel: which one it is, what color it is, and everyone who painted it,
// newest first. It stands on the board beside the pixel and nothing in it waits for another press.
// Sanitized server-side: DC2 (the public handle and the time), and rolled-back placements are left out.
import { useEffect, useState } from 'react';
import type { dto } from '@quad/core';
import { ago } from '@/lib/ago';
import { Sprite } from '@/platform/pixels';
import type { TagSpot } from './gestures';
import { colorHex, colorName, fetchPixelHistory } from './inspector-client';

/** Your own name is not news to you. */
function painter(handle: string | undefined, me: string | null): string {
  const name = handle?.replace(/^@/, '');
  if (!name) return 'Someone';
  return name === me ? 'You' : `@${name}`;
}

/** `children` (the report button) shows only under a pixel that has something to report. */
export function PixelTag({
  x,
  y,
  color,
  palette,
  spot,
  gliding,
  me,
  onClose,
  children,
}: {
  readonly x: number;
  readonly y: number;
  /** The color on the board right now, or null while the pixel is empty. */
  readonly color: number | null;
  readonly palette: string;
  readonly spot: TagSpot;
  readonly gliding: boolean;
  /** Whoever is signed in: their own pixels say You. */
  readonly me: string | null;
  readonly onClose: () => void;
  readonly children?: React.ReactNode;
}): React.ReactElement {
  // undefined = loading, null = could not be read.
  const [story, setStory] = useState<{ readonly data: dto.PixelHistoryListResponse | null; readonly at: number } | undefined>(undefined);

  // Asked again when the pixel changes color under the tag: somebody else just painted it.
  useEffect(() => {
    let active = true;
    void fetchPixelHistory(x, y).then((data) => {
      if (active) setStory({ data, at: Date.now() });
    });
    return () => {
      active = false;
    };
  }, [x, y, color]);

  const placed = story?.data ? [...story.data.data].reverse() : [];
  return (
    <section
      className={gliding ? 'quad-tag quad-glide' : 'quad-tag'}
      aria-label={`Pixel ${x}, ${y}`}
      data-side={spot.side}
      style={{ left: spot.left, width: spot.width, top: spot.edge, maxHeight: spot.maxHeight, '--tail': `${spot.tail}px` } as React.CSSProperties}
    >
      <header className="quad-tag__head">
        {color !== null && <span aria-hidden className="quad-tag__swatch" style={{ background: colorHex(palette, color) }} />}
        <b className="quad-tag__color">{color === null ? 'Empty' : colorName(palette, color)}</b>
        <span className="quad-tag__at">
          {x}, {y}
        </span>
        <button type="button" className="quad-tag__close" aria-label="Cancel selection" onClick={onClose}>
          <Sprite name="cross" size={14} />
        </button>
      </header>
      {story?.data === null && !spot.brief && <p className="quad-tag__none">Could not load who painted it.</p>}
      {placed.length > 0 && !spot.brief && (
        <div className="quad-tag__story">
          <ol aria-label="Who painted it, newest first">
            {placed.map((e) => (
              <li key={e.seq}>
                <span role="img" aria-label={colorName(palette, e.color)} className="quad-tag__swatch" style={{ background: colorHex(palette, e.color) }} />
                <span className="quad-tag__who">{painter(e.owner?.handle, me)}</span>
                <time dateTime={e.placedAt}>{ago(e.placedAt, story?.at ?? 0)}</time>
              </li>
            ))}
          </ol>
          {children}
        </div>
      )}
    </section>
  );
}
