// apps/web — Valentine's first play (docs/VALENTINE.md §3d): a minute at the bus stop with somebody who is
// not in the story, on the story's own keys. You do one thing, see how they take it, and do another. None
// of it is kept or sent.
import type { valentine } from '@quad/core';
import type { Lesson, Step } from './first-play';

export interface Practice {
  /** What was done in each moment so far, and whether the last of it is still being looked at. */
  picks: number[];
  after: boolean;
}

const choice = (means: string, mood: valentine.Mood, say: string, then: string): valentine.Choice => ({ means, told: say, mood, warm: 1, say, then });
/** The two moments at the stop. They are no cards of the bank. */
export const STOP: readonly valentine.Moment[] = [
  {
    card: 'stop-late',
    told: 'The bus stop.',
    at: '“Did I miss the bus?” says somebody, out of breath.',
    choices: [choice('tell', 'grin', '“Two minutes.”', 'They sit down like they ran a marathon.'), choice('tease', 'laugh', '“It missed you.”', 'They laugh. They needed that.'), choice('nod', 'smile', 'Shake your head', 'They breathe out. They look at you again.')],
  },
  {
    card: 'stop-coffee',
    told: 'Two coffees.',
    at: 'They bought two coffees. “They got my order wrong.”',
    choices: [choice('take', 'grin', 'Take one', 'It’s terrible. You both drink it.'), choice('trade', 'laugh', '“What do I owe you?”', '“A seat on the bus.” Deal.'), choice('pass', 'smile', '“I’m good, thanks.”', 'They drink both. The bus turns the corner.')],
  },
];

// None of them points: a note with its tail on a key or on the picture would lie over the line being read.
const STEPS: readonly Step<Practice>[] = [
  { id: 'do', say: 'Do what you would really do.', until: (s) => s.picks.length > 0 },
  { id: 'see', say: 'This is how they took it.', until: (s) => s.picks.length > 0 && !s.after },
  { id: 'again', say: 'No wrong answers. They find your match.', until: (s) => s.picks.length > 1 },
];
// Version 1 was the three cards this takes the place of.
export const LESSON: Lesson<Practice> = { game: 'valentine', version: 2, steps: STEPS };

export const startPractice = (): Practice => ({ picks: [], after: false });
export function pick(s: Practice, option: number): void {
  if (s.after || s.picks.length >= STOP.length) return;
  s.picks.push(option);
  s.after = true;
}
export function goOn(s: Practice): void {
  if (s.picks.length < STOP.length) s.after = false;
}

/** How the shared test plays the lesson (first-play.test.ts). Nothing here moves by itself. */
export const DRILL = {
  start: startPractice,
  step: (): void => undefined,
  answer: (s: Practice, step: Step<Practice>): void => (step.id === 'see' ? goOn(s) : pick(s, 0)),
  over: (): boolean => false,
};
