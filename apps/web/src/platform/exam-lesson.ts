// Eyes Down's practice round (docs/EYES_DOWN.md §7): the first minute of a freshman's quiz, from one seed, on the
// game's own rules. It teaches the one thing every cheat shares, which is when to let go.
import { exam, runs } from '@quad/core';
import type { Lesson, Step } from './first-play';

const { DO } = exam;
/** The paper's clock stands at this while somebody learns, and nobody gets sure enough of them to come over. */
const SPENT = 10 * runs.TPS;
const SURE = exam.FULL * 0.7;

/** The real rules, with no bell to beat and nobody to be caught by. */
export const PRACTICE: runs.RunRules<exam.State> = {
  ...exam.RULES,
  start: (seed) => {
    const s = exam.start(seed, {});
    while (s.phase === 'ready') exam.step(s);
    return s;
  },
  step: (s) => {
    exam.step(s);
    s.t = Math.min(s.t, SPENT);
    s.suspicion = Math.min(s.suspicion, SURE);
  },
};

const moved = (s: exam.State): boolean => {
  const arm = s.arms[s.side] as exam.Arm;
  return s.act === 'peek' && s.down >= exam.LEAN && arm.open && arm.hold * 2 <= exam.yearOf(s).open;
};

export const LESSON: Lesson<exam.State> & { readonly seed: number } = {
  game: 'exam',
  version: 1,
  // A seed whose neighbor moves an arm early and whose professor looks over soon after.
  seed: 942561,
  steps: [
    { id: 'peek', say: 'Hold Peek to copy your neighbor.', point: 'peek1', until: (s) => s.act === 'peek' },
    { id: 'go', say: 'Let go when the arm moves.', point: 'peek1', when: moved, until: (s) => s.points > 0 },
    { id: 'again', say: 'Got one. Hold Peek again.', point: 'peek1', until: (s) => s.act === 'peek' },
    { id: 'seen', say: 'Desk goes red? Let go.', point: 'peek1', when: (s) => s.act !== 'none' && s.look > 0, until: (s) => s.act === 'none' },
    { id: 'know', say: 'Know it? Tap it. That calms them.', point: 'choices', until: (s) => s.pen > 0 },
  ],
};

export const DRILL = {
  start: (): exam.State => PRACTICE.start(LESSON.seed),
  step(s: exam.State, ms: number): void {
    for (let n = Math.round(ms / runs.TICK_MS); n > 0; n -= 1) PRACTICE.step(s);
  },
  answer(s: exam.State, step: Step<exam.State>): void {
    if (step.id === 'know') exam.touch(s, [DO.answer, s.question.right]);
    else exam.touch(s, step.id === 'go' || step.id === 'seen' ? [DO.up] : [DO.peek, 1]);
  },
  over: (s: exam.State): boolean => s.phase !== 'write',
};
