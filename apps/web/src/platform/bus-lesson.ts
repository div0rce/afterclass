// apps/web — the practice round that teaches Last Bus (docs/LAST_BUS.md §4, docs/FRONTEND.md): one real stop,
// by the real rules, with the clock stopped while the coach waits for a move. The player arrives with the
// stress bar well up, so the first crowd is enough to be too much. Nothing here is scored or kept.
import { bus, runs } from '@quad/core';
import type { Lesson, Step } from './first-play';

/** The game's own rules, begun a little further in. */
export const LESSON_RULES: runs.RunRules<bus.State> = {
  ...bus.RULES,
  start: (seed) => {
    const s = bus.start(seed, {});
    // One shove from full, and a few steps from the crowd.
    s.stress = bus.FULL - 3;
    s.me.y = 760;
    return s;
  },
};

/** Near enough to somebody that a shove lands. */
const inReach = (s: bus.State): boolean => s.people.some((p) => p.pose === 'up' && p.y < s.me.y && s.me.y - p.y < 115 && Math.abs(p.x - s.me.x) < 70);

export const LESSON: Lesson<bus.State> & { readonly seed: number } = {
  game: 'bus',
  version: 2,
  seed: 12,
  steps: [
    { id: 'shove', say: 'Swipe up to shove.', when: inReach, until: (s) => s.me.shoveAt >= 0 },
    { id: 'crowd', say: 'Shove people into people.', ms: 1600 },
    { id: 'full', say: 'Too much. Swipe to let it out.', when: (s) => s.raged > 0 || bus.canLetOut(s), until: (s) => s.raged > 0 },
    { id: 'breathe', say: 'Press and hold to breathe in.', until: (s) => s.rage === null || s.rage.n >= 0 },
    { id: 'scream', say: 'Now let go.', when: (s) => s.rage === null || s.rage.done || s.rage.n >= bus.BREATH, until: (s) => s.rage === null || s.rage.done },
    { id: 'doors', say: 'Get on. Tap if the doors close.', ms: 4200 },
  ],
};

const MOVE: Readonly<Record<string, readonly number[]>> = { shove: [0, -95], full: [0, -95], breathe: [1], scream: [2] };
let owed = 0;
/** What the shared test plays the lesson with. */
export const DRILL = {
  start(): bus.State {
    owed = 0;
    return LESSON_RULES.start(LESSON.seed);
  },
  step(s: bus.State, ms: number): void {
    for (owed += ms; owed >= runs.TICK_MS; owed -= runs.TICK_MS) bus.step(s);
  },
  answer(s: bus.State, step: Step<bus.State>): void {
    const move = MOVE[step.id];
    if (move) bus.touch(s, move);
  },
  over: (s: bus.State): boolean => s.phase === 'missed' || s.phase === 'over',
};
