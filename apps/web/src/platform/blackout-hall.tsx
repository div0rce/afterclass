'use client';

// apps/web — one of Blackout's halls (docs/BLACKOUT.md §5): the dark picture, and over it the windows
// that are lit tonight. Which window lights first is the same for everyone (`lightOrder`), so the one a
// player is told is theirs is the one their friends see too. The pictures are baked from the same
// drawing as a player's own hall (scripts/build-blackout-art.mjs).
import './blackout-hall.css';
import { useEffect, useRef, type CSSProperties, type ReactElement } from 'react';
import { blackout as rules } from '@quad/core';
import list from './blackout-halls.json';

/** One lit window: where it goes on the picture, its size, and where it is on the sheet. */
export type Pane = readonly [x: number, y: number, w: number, h: number, sheetX: number, sheetY: number];
export interface Drawn {
  readonly name: string;
  readonly w: number;
  readonly h: number;
  /** Where the building stands in the picture. */
  readonly hall: readonly [x: number, y: number, w: number, h: number];
  readonly windows: readonly Pane[];
  /** The door and any sliver of a window: they come on once every window is lit. */
  readonly rest: readonly Pane[];
}

const HALLS = list as unknown as Readonly<Record<string, Drawn>>;
export const drawnHall = (art: string): Drawn | null => HALLS[art] ?? null;

/** The panes lit on a hall tonight, in the order they came on. */
export function litPanes(drawn: Drawn, art: string, day: string, lit: number): Pane[] {
  const panes = rules
    .lightOrder(drawn.windows.length, `${art}:${day}`)
    .slice(0, lit)
    .map((n) => drawn.windows[n]!);
  return lit >= drawn.windows.length ? [...panes, ...drawn.rest] : panes;
}

/** The `window`th to light tonight, for the marker over a player's own. */
export function paneOf(drawn: Drawn, art: string, day: string, window: number): Pane | null {
  const n = rules.lightOrder(drawn.windows.length, `${art}:${day}`)[window];
  return n === undefined ? null : (drawn.windows[n] ?? null);
}

/** Longest a hall takes to come on, however many windows it has. */
const COMING_ON_MS = 1400;
/** The most between two windows, so three of them don't take the whole time. */
const APART_MS = 90;

const picture = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });

export function HallPicture({
  art,
  day,
  lit,
  yours = null,
}: {
  readonly art: string;
  readonly day: string;
  readonly lit: number;
  /** Which of tonight's lit windows the reader turned on. */
  readonly yours?: number | null;
}): ReactElement | null {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** What is on the canvas already, so more people coming adds windows instead of starting over. */
  const on = useRef({ key: '', count: 0 });
  const drawn = drawnHall(art);
  const key = `${art}:${day}`;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!drawn || !el || !ctx) return undefined;
    let live = true;
    let frame = 0;
    void Promise.all([picture(`/blackout/${art}.png`), picture(`/blackout/${art}-lit.png`)]).then(
      ([dark, sheet]) => {
        if (!live) return;
        const panes = litPanes(drawn, art, day, lit);
        let done = on.current.key === key && on.current.count <= panes.length ? on.current.count : 0;
        const light = ([x, y, w, h, sx, sy]: Pane): void => ctx.drawImage(sheet, sx, sy, w, h, x, y, w, h);
        if (done === 0) {
          ctx.clearRect(0, 0, drawn.w, drawn.h);
          ctx.drawImage(dark, 0, 0);
        }
        on.current = { key, count: done };
        el.dataset['drawn'] = String(done);
        const from = done;
        const wait = Math.min(APART_MS, COMING_ON_MS / Math.max(1, panes.length - from));
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let start: number | null = null;
        const step = (now: number): void => {
          if (!live) return;
          start ??= now;
          const upTo = still ? panes.length : Math.min(panes.length, from + Math.floor((now - start) / wait) + 1);
          for (; done < upTo; done++) light(panes[done]!);
          on.current = { key, count: done };
          el.dataset['drawn'] = String(done);
          if (done < panes.length) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      },
      // Without its pictures the hall stays a dark sky: the counts around it still say everything.
      () => undefined,
    );
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [drawn, art, day, lit, key]);

  if (!drawn) return null;
  const mine = yours === null ? null : paneOf(drawn, art, day, yours);
  return (
    <div className="bo-lot">
      <div className="bo-hall" style={{ '--w': drawn.w, '--h': drawn.h, '--hx': drawn.hall[0], '--hy': drawn.hall[1], '--hw': drawn.hall[2], '--hh': drawn.hall[3] } as CSSProperties}>
        <canvas ref={canvas} width={drawn.w} height={drawn.h} role="img" aria-label={`${drawn.name}, ${lit} of ${drawn.windows.length} windows lit`} />
        {mine ? (
          <span className="bo-mark" style={{ left: `${((mine[0] + mine[2] / 2) / drawn.w) * 100}%`, top: `${(mine[1] / drawn.h) * 100}%` }}>
            You
          </span>
        ) : null}
      </div>
    </div>
  );
}
