// apps/web — Common Ground's first play (docs/GROUND.md §8a): one practice day beside the computer. Walk for
// wood, answer before you can see what you will be able to do, then keep the word or break it, and ask for
// something back. The day itself is ground-practice.ts.
import { ground as g } from '@quad/core';
import type { Lesson, Step } from './first-play';
import { move, nearestPile, passTime, startPractice, steerTo, stepNow, type Practice } from './ground-practice';

const STEPS: readonly Step<Practice>[] = [
  { id: 'walk', say: 'Drag anywhere to walk to the wood', point: (p) => p.mark, live: true, until: (p) => !p.evening || p.evening.run.carrying.wood > 0 },
  { id: 'home', say: 'Carry it back to your fire', point: (p) => p.mark, live: true, until: (p) => !p.evening },
  { id: 'answer', say: 'Answer first. Your options come after.', until: (p) => stepNow(p) !== 'answer' },
  { id: 'choose', say: "Now keep your word. Or don't.", until: (p) => stepNow(p) !== 'choose' },
  { id: 'ask', say: 'Now ask them for something', until: (p) => p.slept },
  { id: 'morning', say: 'They kept their word. Their lantern is lit.', ms: 4_000 },
];

export const LESSON: Lesson<Practice> = { game: 'ground', version: 1, steps: STEPS };

/** What the walk is for now: the nearest wood with empty arms, the fire with something in them. */
export const aimOf = (p: Practice): { readonly x: number; readonly y: number } | null => (!p.evening ? null : p.evening.run.carrying.wood > 0 ? g.FIRE : nearestPile(p));

/** How the shared test plays the lesson (first-play.test.ts). */
export const DRILL = {
  start: startPractice,
  step: passTime,
  answer(p: Practice, step: Step<Practice>): void {
    const aim = aimOf(p);
    if (aim && p.evening) steerTo(p, g.headingTo(Math.round(aim.x - p.evening.run.x), Math.round(aim.y - p.evening.run.y)));
    else if (step.id === 'answer') move(p, 'answer', { answer: 'okay' });
    else if (step.id === 'choose') move(p, 'choose', { pick: 0 });
    else if (step.id === 'ask') move(p, 'ask', { ask: { good: 'food', n: 2 } });
  },
  over: (p: Practice): boolean => p.camp.seats.some((s) => s.health <= 0),
};
