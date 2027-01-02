'use client';

// apps/web — how the feed sounds and feels in the hand (docs/FEED.md §7.10). Every sound is made
// here from two or three notes, so nothing is downloaded and nothing plays before the reader has
// touched the page (a browser allows no sound before that). A phone ticks where its browser lets a
// page do so. Both switches are the reader's own and are kept on the device.
import { useSyncExternalStore } from 'react';
import { feel as feelInApp, inShell, type Feel } from './native';

/** The reader's own switches for the reel, kept on this device. Both start on. */
export type Pref = 'sound' | 'auto';
const KEY = (name: Pref): string => `ac.feed.${name}`;
const listeners = new Set<() => void>();

/** What the reader last chose this visit, for a browser that keeps nothing: the switch still works until the page is closed. */
const chosen = new Map<Pref, boolean>();

/**
 * The calm reel (docs/FEED.md §7.13), for a player who said they are under 18: the next card does not
 * come by itself unless they turn it on, and no run is counted. Set by the feed page once it knows who reads.
 */
let calm = false;
export function setCalm(on: boolean): void {
  if (calm === on) return;
  calm = on;
  listeners.forEach((f) => f());
}
export const isCalm = (): boolean => calm;
/** What a switch is before the reader has touched it: on, except "Next card by itself" on the calm reel. */
export const prefDefault = (name: Pref): boolean => !(calm && name === 'auto');

export function pref(name: Pref): boolean {
  const here = chosen.get(name);
  if (here !== undefined) return here;
  try {
    const kept = window.localStorage.getItem(KEY(name));
    return kept === 'on' ? true : kept === 'off' ? false : prefDefault(name);
  } catch {
    return prefDefault(name);
  }
}

export function setPref(name: Pref, on: boolean): void {
  chosen.set(name, on);
  try {
    window.localStorage.setItem(KEY(name), on ? 'on' : 'off');
  } catch {
    // A browser that keeps nothing still plays; the switch then lasts for the visit only.
  }
  listeners.forEach((f) => f());
}

const subscribe = (f: () => void): (() => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** One switch as it stands. On the server, and until the page is read on the device, it is on. */
/** Whether this is the calm reel, as it stands. */
export function useCalm(): boolean {
  return useSyncExternalStore(subscribe, isCalm, () => false);
}

export function usePref(name: Pref): boolean {
  return useSyncExternalStore(subscribe, () => pref(name), () => true);
}

/** What the reel can say: a card turned, a key pressed, a call that was right or wrong, a mark reached. */
export type Sound = 'turn' | 'tap' | 'right' | 'wrong' | 'mark';

export interface Note {
  /** Hz at the start and at the end of the note. */
  readonly from: number;
  readonly to?: number;
  /** Seconds after the sound starts, and how long the note lasts. */
  readonly at: number;
  readonly for: number;
  readonly wave: OscillatorType;
  readonly gain: number;
}

/** Each sound as its notes (docs/FEED.md §7.10). Square and triangle waves: the arcade's own voice. */
export const SOUNDS: Readonly<Record<Sound, readonly Note[]>> = {
  turn: [{ from: 240, to: 180, at: 0, for: 0.04, wave: 'triangle', gain: 0.05 }],
  tap: [{ from: 520, at: 0, for: 0.03, wave: 'square', gain: 0.04 }],
  right: [
    { from: 523, at: 0, for: 0.07, wave: 'square', gain: 0.05 },
    { from: 659, at: 0.07, for: 0.07, wave: 'square', gain: 0.05 },
    { from: 784, at: 0.14, for: 0.12, wave: 'square', gain: 0.05 },
  ],
  wrong: [{ from: 196, to: 131, at: 0, for: 0.2, wave: 'sawtooth', gain: 0.05 }],
  mark: [
    { from: 523, at: 0, for: 0.06, wave: 'square', gain: 0.05 },
    { from: 659, at: 0.06, for: 0.06, wave: 'square', gain: 0.05 },
    { from: 784, at: 0.12, for: 0.06, wave: 'square', gain: 0.05 },
    { from: 1047, at: 0.18, for: 0.22, wave: 'triangle', gain: 0.07 },
  ],
};

/** How a phone that can vibrate is asked to, for each sound: milliseconds on, off, on. */
export const BUZZ: Readonly<Record<Sound, readonly number[]>> = { turn: [], tap: [8], right: [12, 40, 12], wrong: [40], mark: [12, 40, 12, 40, 24] };

let audio: AudioContext | null = null;
let touched = false;

/** A browser plays nothing until the page has been touched. The first touch anywhere opens the sound. */
function arm(): void {
  if (touched || typeof window === 'undefined') return;
  const open = (): void => {
    touched = true;
    window.removeEventListener('pointerdown', open, true);
    window.removeEventListener('keydown', open, true);
  };
  window.addEventListener('pointerdown', open, true);
  window.addEventListener('keydown', open, true);
}

function context(): AudioContext | null {
  if (!touched) return null;
  if (!audio) {
    const Make = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Make) return null;
    try {
      audio = new Make();
    } catch {
      return null;
    }
  }
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  return audio;
}

/** Plays one sound when the reader's switch is on and the page has been touched. Never throws. */
export function play(sound: Sound): void {
  playNotes(SOUNDS[sound]);
}

/** A sound of a game's own, under the same switch and the same rule. */
export function playNotes(notes: readonly Note[]): void {
  if (typeof window === 'undefined') return;
  arm();
  if (!pref('sound')) return;
  const ctx = context();
  if (!ctx) return;
  const t0 = ctx.currentTime + 0.01;
  for (const note of notes) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = note.wave;
    osc.frequency.setValueAtTime(note.from, t0 + note.at);
    if (note.to !== undefined) osc.frequency.linearRampToValueAtTime(note.to, t0 + note.at + note.for);
    amp.gain.setValueAtTime(0, t0 + note.at);
    amp.gain.linearRampToValueAtTime(note.gain, t0 + note.at + 0.005);
    amp.gain.linearRampToValueAtTime(0, t0 + note.at + note.for);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0 + note.at);
    osc.stop(t0 + note.at + note.for + 0.02);
  }
}

/** The iPhone app's own feel for each sound. A press is not here: the app already answers every one. */
export const IN_APP: Readonly<Partial<Record<Sound, Feel>>> = { right: 'win', wrong: 'fail', mark: 'win' };

let tick: HTMLLabelElement | null = null;

/**
 * A tick in the hand. In the iPhone app it is the phone's own (native.ts). Where a browser can vibrate, it is asked to. An iPhone's cannot; since
 * Safari 18 it ticks once when a switch control is flipped inside a tap, so one that is never seen
 * is flipped. Anywhere else nothing happens. It follows the sound switch: one switch, one meaning.
 */
export function buzz(sound: Sound): void {
  if (typeof window === 'undefined' || !pref('sound')) return;
  const pattern = BUZZ[sound];
  if (pattern.length === 0) return;
  if (inShell()) {
    const own = IN_APP[sound];
    if (own) feelInApp(own);
    return;
  }
  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate([...pattern]);
    return;
  }
  if (!tick) {
    tick = document.createElement('label');
    tick.setAttribute('aria-hidden', 'true');
    tick.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    tick.append(input);
    document.body.append(tick);
  }
  tick.click();
}

/** A sound and its tick together: what a press or a result is. */
export function feel(sound: Sound): void {
  play(sound);
  buzz(sound);
}

if (typeof window !== 'undefined') arm();
