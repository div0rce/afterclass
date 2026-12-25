'use client';

// apps/web — what makes the arcade's art move by itself. A cover answers a pointer in CSS alone
// (platform.css), but a phone has no pointer, so there the covers on screen take turns: this marks one
// at a time with `data-play` and platform.css plays its move. The week's game does the same on its
// stage, on any device. Nothing runs between moves; a piece off screen, a hidden tab and a player who
// asked for less motion are given no turn.
import { useEffect } from 'react';

/** A move, start to rest. The longest in platform.css is 1.5 s. */
export const PLAY_MS = 1500;
const FIRST_MS = 700;

/** Whose turn it is: the one after `last` on the page, round and round. */
export function nextToPlay<T>(onScreen: readonly T[], last: T | null): T | null {
  if (onScreen.length === 0) return null;
  return onScreen[(last === null ? -1 : onScreen.indexOf(last)) + 1] ?? onScreen[0]!;
}

/** From one move's start to the next: two seconds with a shelf to go round, longer for one alone. */
export function beatMs(onScreen: number): number {
  return Math.max(2000, 5000 / Math.max(1, onScreen));
}

export function ArcadeMotion() {
  useEffect(() => {
    const noPointer = window.matchMedia('(hover: none)');
    const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Quad's mural already moves on its own, so its stage takes no turn.
    const pieces = [...document.querySelectorAll<HTMLElement>('.ar-page .ac-hero, .ar-page .ac-shelf > .ac-game')].filter(
      (el) => el.classList.contains('ac-game') || el.querySelector('[class^="ac-st-"]'),
    );
    const seen = new Set<HTMLElement>();
    let last: HTMLElement | null = null;
    let playedAt = -Infinity;
    let turn = 0;
    let rest = 0;

    const stop = () => window.clearTimeout(turn);
    // In page order. Where there is a pointer the covers wait for it, and only the stage plays.
    const onScreen = () => pieces.filter((el) => seen.has(el) && (noPointer.matches || el.classList.contains('ac-hero')));
    const play = () => {
      const now = onScreen();
      const next = document.hidden || lessMotion.matches ? null : nextToPlay(now, last);
      if (!next) return;
      last?.removeAttribute('data-play');
      last = next;
      playedAt = performance.now();
      next.setAttribute('data-play', '');
      window.clearTimeout(rest);
      rest = window.setTimeout(() => next.removeAttribute('data-play'), PLAY_MS);
      turn = window.setTimeout(play, beatMs(now.length));
    };
    // What is on screen changed: the next turn is due a beat after the last one, but never at once.
    const start = () => {
      stop();
      turn = window.setTimeout(play, Math.max(FIRST_MS, playedAt + beatMs(onScreen().length) - performance.now()));
    };
    const onVisible = () => (document.hidden ? stop() : start());

    const watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) seen.add(e.target as HTMLElement);
          else seen.delete(e.target as HTMLElement);
        }
        start();
      },
      { threshold: 0.6 },
    );
    pieces.forEach((el) => watcher.observe(el));
    document.addEventListener('visibilitychange', onVisible);
    lessMotion.addEventListener('change', start);
    // A tablet can lose its trackpad, or gain one, with the page open.
    noPointer.addEventListener('change', start);
    return () => {
      stop();
      window.clearTimeout(rest);
      last?.removeAttribute('data-play');
      watcher.disconnect();
      document.removeEventListener('visibilitychange', onVisible);
      lessMotion.removeEventListener('change', start);
      noPointer.removeEventListener('change', start);
    };
  }, []);
  return null;
}
