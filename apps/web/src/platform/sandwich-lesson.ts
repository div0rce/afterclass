// apps/web — Fat Sandwich's first play (docs/SANDWICH.md §7): a practice round on the real rules that stops
// at the moment each thing is worth doing and waits for it. A tap when the food hangs dead center, grease on
// the other sandwich, two more dead center, and the prize that earns.
import * as sw from '@quad/sandwich';
import type { Lesson, Step } from './first-play';

type S = sw.State;
const mine = (s: S): sw.Side => s.sides[0];
/** The food hangs over the middle of the sandwich, ready to drop. */
const centered = (s: S): boolean => sw.canDrop(s, 0) && mine(s).pause <= 0 && Math.abs(mine(s).cur.x - sw.topOf(mine(s)).x) < 0.95;
const dropped = (s: S): boolean => mine(s).cur.drop;
/** Nobody is held up for good: a player who would rather play on is let through before the bell. */
const late = (s: S): boolean => s.left < 10;

const STEPS: readonly Step<S>[] = [
  { id: 'drop', say: 'Tap now to drop it', when: centered, until: dropped },
  { id: 'throw', say: 'Dead center earns grease. Throw it.', point: 'throw', when: (s) => mine(s).grease > 0 && s.sides[1].stack.length > 2 && !sw.topOf(s.sides[1]).held, until: (s) => mine(s).grease === 0 },
  { id: 'again', say: 'Dead center again. Tap.', when: centered, until: dropped },
  { id: 'third', say: 'Three in a row wins a prize', when: (s) => (centered(s) && sw.toPrize(mine(s).streak).has === 2) || late(s), until: (s) => dropped(s) || late(s) },
  { id: 'prize', say: 'Pick your prize', point: 'prizes', when: (s) => mine(s).prizes > 0 || late(s), until: (s) => mine(s).prizes === 0 },
  { id: 'win', say: 'Most layers at the bell wins', ms: 2_400 },
];

export const LESSON: Lesson<S> & { readonly seed: number } = { game: 'sandwich', version: 1, seed: 34, steps: STEPS };

/** How the shared test plays the lesson (first-play.test.ts). */
export const DRILL = {
  start: (): S => sw.start(LESSON.seed),
  step(s: S, ms: number): void {
    for (let n = Math.round((ms * sw.TPS) / 1000); n > 0 && !sw.over(s); n -= 1) sw.step(s);
  },
  answer(s: S, step: Step<S>): void {
    if (step.id === 'throw') sw.touch(s, sw.TOSS);
    else if (step.id === 'prize') sw.touch(s, sw.useOf('giant'));
    else sw.touch(s, sw.DROP);
  },
  over: sw.over,
};
