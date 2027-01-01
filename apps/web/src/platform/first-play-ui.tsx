'use client';

// apps/web — what a first play looks like (docs/FRONTEND.md §9b-4): the coach's one line over the game's
// stage, pointing at what it is about, and the "?" that plays the round again. The lesson is first-play.ts.
import './howto.css';
import './first-play.css';
import { useLayoutEffect, useState, useSyncExternalStore, type ReactElement, type RefObject } from 'react';
import type { Coach } from './first-play';

const KEPT = 'ac:first-play';
const keyOf = (game: string, version: number): string => `ac.how.${game}.${version}`;
const listen = (told: () => void): (() => void) => {
  window.addEventListener(KEPT, told);
  return () => window.removeEventListener(KEPT, told);
};
/** Has this browser played it? Where it can't be remembered, nobody is made to play it every time. */
export function playedOn(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return true;
  }
}

/** Whether to open on the practice round. Seen is the how-to's own mark, `ac.how.<game>.<version>`. */
export function useFirstPlay(lesson: { game: string; version: number }, can: boolean): { readonly due: boolean; readonly seen: () => void } {
  const key = keyOf(lesson.game, lesson.version);
  const played = useSyncExternalStore(listen, () => playedOn(key), () => true);
  return {
    due: can && !played,
    seen: () => {
      try {
        window.localStorage.setItem(key, '1');
      } catch {
        /* nothing to keep it in: the "?" still plays it */
      }
      window.dispatchEvent(new Event(KEPT));
    },
  };
}

/** Where the line goes: over or under the thing it is about, its tail on the middle of it. */
export interface Spot {
  readonly side: 'over' | 'under';
  /** From the stage's foot when it is over the thing, from its head when under. */
  readonly y: number;
  /** How far across the stage the tail is, 0 to 1. */
  readonly tail: number;
}
export function spotOf(stage: { readonly clientWidth: number; readonly clientHeight: number }, at: { readonly x: number; readonly top: number; readonly bottom: number }): Spot {
  const over = at.top > stage.clientHeight / 2;
  return { side: over ? 'over' : 'under', y: over ? stage.clientHeight - at.top : at.bottom, tail: at.x / stage.clientWidth };
}

/** The coach's line, the word "Practice" and the Skip key, over the game's stage. After the last step: one key, which calls `onPlay` inside the press. */
export function CoachMark<S>({ coach, state, stage, last = 'Play', onPlay, onSkip }: { readonly coach: Coach<S>; readonly state: S | null; readonly stage: RefObject<HTMLElement | null>; readonly last?: string; readonly onPlay: () => void; readonly onSkip: () => void }): ReactElement {
  const { step } = coach;
  const point = step?.point;
  const [spot, setSpot] = useState<Spot | null>(null);
  useLayoutEffect(() => {
    const el = stage.current;
    const find = (): void => {
      if (!el || !point || !el.clientWidth) return setSpot(null);
      const box = el.getBoundingClientRect();
      if (typeof point === 'function') {
        const at = state && point(state);
        return setSpot(at ? spotOf(el, { x: at.x, top: at.y, bottom: at.y }) : null);
      }
      const it = el.querySelector(`[data-teach="${point}"]`)?.getBoundingClientRect();
      setSpot(it ? spotOf(el, { x: it.left - box.left + it.width / 2, top: it.top - box.top, bottom: it.bottom - box.top }) : null);
    };
    find();
    window.addEventListener('resize', find);
    return () => window.removeEventListener('resize', find);
  }, [stage, point, state]);
  const style = spot ? { [spot.side === 'over' ? 'bottom' : 'top']: `${spot.y + 16}px`, ['--fp-tail' as string]: `${Math.round(spot.tail * 1000) / 10}%` } : undefined;
  return (
    <div className="fp" data-step={step?.id ?? 'end'} data-at={spot?.side} style={style}>
      <div className="fp-card">
        <small>Practice</small>
        {step ? <p role="status">{step.say}</p> : null}
        {step ? (
          <button type="button" className="fp-skip" onClick={onSkip}>
            Skip
          </button>
        ) : (
          <button type="button" className="fp-play" onClick={onPlay}>
            {last}
          </button>
        )}
      </div>
      {spot ? <i className="fp-tail" aria-hidden="true" /> : null}
    </div>
  );
}

/** The "?" in the corner of a stage, as the how-tos draw it. Plays the practice round again. */
export function ReplayKey({ title, onReplay }: { readonly title: string; readonly onReplay: () => void }): ReactElement {
  return (
    <button type="button" className="ht-key ht-key--corner" aria-label={title} onClick={onReplay}>
      <span aria-hidden="true">?</span>
    </button>
  );
}
