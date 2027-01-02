// apps/web — Drunk Deadline's hands (docs/DEADLINE.md §2): where each is wanted, and what there is to do with them, for
// the game's own page and its round in the feed (round-deadline.ts). And when the page itself takes them off the desk:
// A finger that lifts tells the round so. When the page forgets its fingers for a reason of its own (the
// quit question opens), the round is told the same way. Otherwise a hand goes on holding a corner, the
// lid or the file with no finger down, and nothing lets it go until that side is touched again.
import { deadline as dl } from '@quad/core';
import type { Solo } from './run-client';

/** Both hands come off the desk, in the round itself. Said before the clock is held: a held round takes no touch. */
export function handsOff(round: Pick<Solo<dl.State>, 'act'> | null | undefined): void {
  for (const hand of [0, 1] as const) round?.act([1, hand]);
}

/** What to do now, in a few words beside the thing to do it to. */
export function cueOf(s: dl.State): string {
  if (s.phase === 'email') return s.caught.length === 0 ? 'Email the professor: grab five nice words' : `${s.caught.map((w) => dl.WORDS[w]?.text).join(' ')} ${'_ '.repeat(dl.CATCH - s.caught.length)}`.trim();
  if (s.phase !== 'play') return '';
  if (s.asleep) return dl.NUDGES - s.nudges === 1 ? 'Once more' : 'Tap your head. Wake up';
  if (s.drop > 62) return 'Tap your head';
  if (s.ring > 0) return 'Slap the phone quiet';
  if (s.step === 'lid') {
    if (s.hands.some((h) => h.grip === 'lid')) return s.hands.some((h) => h.grip === 'corner') ? 'Keep pulling' : 'Hold the corner down too';
    return s.hands.some((h) => h.grip === 'corner') ? 'Now pull the lid up' : 'Hold the corner down';
  }
  if (s.step === 'write') return s.typed === 0 ? (s.trouble === 'cat' ? 'Slap eight keys around the cat' : 'Slap any eight keys') : `${dl.keysOf(s) - s.typed} more`;
  if (s.step === 'tabs') return 'Find History 101';
  if (s.step === 'file') return s.hands.some((h) => h.grip === 'file') ? 'Let go over the box' : 'Drag the file into the box';
  return 'Press Submit';
}

export interface Held {
  readonly hand: 0 | 1;
  x: number;
  y: number;
}
export const KEYS: Readonly<Record<string, readonly [hand: 0 | 1, dx: number, dy: number]>> = {
  KeyW: [0, 0, -1], KeyA: [0, -1, 0], KeyS: [0, 0, 1], KeyD: [0, 1, 0],
  ArrowUp: [1, 0, -1], ArrowLeft: [1, -1, 0], ArrowDown: [1, 0, 1], ArrowRight: [1, 1, 0],
};
export const LET_GO: Readonly<Record<string, 0 | 1>> = { KeyE: 0, Enter: 1, NumpadEnter: 1 };
/** Units of the desk a second, for a hand moved by keys. */
const KEY_SPEED = 760;

export interface Aim {
  x: number;
  y: number;
  on: boolean;
}

/** Tell the round where each hand is wanted now. The rules take as many of these as a hand can follow. */
export function reach(solo: Pick<Solo<dl.State>, 'act'>, held: Iterable<Held>, keys: Iterable<string>, aim: readonly [Aim, Aim], passed: number): void {
  for (const p of held) solo.act([0, p.hand, p.x, p.y]);
  for (const code of keys) {
    const key = KEYS[code];
    if (!key) continue;
    const a = aim[key[0]];
    a.on = true;
    a.x = Math.max(0, Math.min(dl.WIDE, a.x + key[1] * KEY_SPEED * passed));
    a.y = Math.max(0, Math.min(dl.DEEP, a.y + key[2] * KEY_SPEED * passed));
  }
  for (const i of [0, 1] as const) if (aim[i].on) solo.act([0, i, Math.round(aim[i].x), Math.round(aim[i].y)]);
}
