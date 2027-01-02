// apps/web — what the friends in first run do, and the beat they do it on (docs/FRONTEND.md §9b). Everything in
// the scene (first-scene.tsx) steps on one slow beat, like a sprite sheet; with less motion asked for, or the tab
// hidden, the beat stops on a frame that already says it all.
import { useSyncExternalStore } from 'react';
import type { Over } from './character';
import { BLINK, GRIN, LAUGH, OOPS } from './regulars';

/** How long a beat lasts, and the one a still picture shows. */
const BEAT_MS = 380;
export const STILL = 9;

/**
 * What somebody beside you is doing. They sit, with a phone in their hands or without one, and the rest is
 * in the face: nobody here puts a hand up, gets up or jumps.
 */
export interface Act {
  readonly pose: 'sit' | 'play';
  readonly over?: Over;
  /** Laughing out loud: it is spelled out beside whoever is at an end of the row. */
  readonly ha?: boolean;
}

const play: Act = { pose: 'play' };
const blink: Act = { pose: 'play', over: BLINK };
const smirk: Act = { pose: 'play', over: { mouth: 7 } };
const smile: Act = { pose: 'play', over: { mouth: 0 } };
const oops: Act = { pose: 'play', over: OOPS };
const grin: Act = { pose: 'play', over: GRIN };
const hehe: Act = { pose: 'play', over: LAUGH };
const haha: Act = { pose: 'play', over: LAUGH, ha: true };
const look: Act = { pose: 'sit', over: { mouth: 0 } };
const lookBlink: Act = { pose: 'sit', over: { ...BLINK, mouth: 0 } };

/**
 * What the three do, beat by beat, over and over: they play on their phones, one gets the other, everybody
 * cracks up, they look up for a moment, and the phones come out again.
 */
export const SCRIPT: readonly (readonly [Act, Act, Act])[] = [
  [play, look, play],
  [play, look, blink],
  [play, play, play],
  [blink, play, play],
  [play, play, play],
  [play, blink, smirk],
  [oops, play, smirk],
  [oops, smile, grin],
  [oops, hehe, haha],
  [hehe, hehe, grin],
  [haha, grin, hehe],
  [grin, hehe, grin],
  [hehe, grin, haha],
  [grin, hehe, grin],
  [smile, smile, smile],
  [look, smile, smile],
  [look, look, lookBlink],
  [lookBlink, look, look],
  [play, look, look],
  [play, lookBlink, play],
  [play, play, play],
  [smirk, play, blink],
  [smirk, play, oops],
  [grin, smile, oops],
  [haha, hehe, oops],
  [grin, haha, hehe],
  [hehe, grin, haha],
  [smile, smile, smile],
];

/** Everybody laughing at once: you did something, or you are in. */
export const PARTY: readonly (readonly [Act, Act, Act])[] = [
  [haha, grin, hehe],
  [grin, hehe, haha],
  [hehe, grin, grin],
];
export const PARTY_BEATS = 5;

/** You, in the seat: laughing at your own phone once you are in, grinning along with the others before that. */
export function yoursAt(beat: number, happy: boolean, party: boolean): Act {
  if (party) return beat % 4 < 2 ? hehe : grin;
  if (happy) return { pose: 'sit', over: GRIN };
  return beat % 12 === 0 ? { pose: 'sit', over: BLINK } : { pose: 'sit' };
}

// One beat for everything that keeps time with the scene (the line over it says where we are). It
// counts while the page is looked at and motion is welcome; otherwise it stays on the still frame.
let beatNow = STILL;
let halt: (() => void) | null = null;
const listeners = new Set<() => void>();

function keepTime(): () => void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = (): void => {
    beatNow += 1;
    listeners.forEach((changed) => changed());
  };
  const settle = (): void => {
    clearInterval(timer);
    if (calm.matches) {
      beatNow = STILL;
      listeners.forEach((changed) => changed());
    } else if (!document.hidden) timer = setInterval(tick, BEAT_MS);
  };
  settle();
  calm.addEventListener('change', settle);
  document.addEventListener('visibilitychange', settle);
  return () => {
    clearInterval(timer);
    calm.removeEventListener('change', settle);
    document.removeEventListener('visibilitychange', settle);
  };
}

function watch(changed: () => void): () => void {
  listeners.add(changed);
  halt ??= keepTime();
  return () => {
    listeners.delete(changed);
    if (listeners.size > 0) return;
    halt?.();
    halt = null;
    beatNow = STILL;
  };
}

export const useBeat = (): number => useSyncExternalStore(watch, () => beatNow, () => STILL);

/** The places first run passes through, in the order you get to them: the stop, the bus, your room. */
export const PLACES = ['stop', 'bus', 'room'] as const;
export type Place = (typeof PLACES)[number];
/** How many beats the opening stays in one place. */
export const PLACE_BEATS = 10;

/** Where the opening is at a beat, and how far into it. It starts on the first place and goes round. */
export function placeAt(beat: number): { readonly place: Place; readonly into: number } {
  const since = Math.max(0, beat - STILL);
  return { place: PLACES[Math.floor(since / PLACE_BEATS) % PLACES.length]!, into: since % PLACE_BEATS };
}

/** What can be put in a room here: the pieces a new room is given, as the API names them. */
export const PIECE_KEYS = ['desk', 'whiteboard', 'fern'] as const;
export type Piece = (typeof PIECE_KEYS)[number];
/** What is in the room this far into the opening's look at it. */
export const piecesBy = (into: number): readonly Piece[] => PIECE_KEYS.slice(0, Math.floor(into / 2));

const calmly = (): MediaQueryList => window.matchMedia('(prefers-reduced-motion: reduce)');
/** Whether this player asked for less motion. */
export const useCalm = (): boolean =>
  useSyncExternalStore(
    (changed) => {
      const calm = calmly();
      calm.addEventListener('change', changed);
      return () => calm.removeEventListener('change', changed);
    },
    () => calmly().matches,
    () => false,
  );
