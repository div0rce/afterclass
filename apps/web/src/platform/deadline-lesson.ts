// apps/web — what Drunk Deadline's practice round teaches, and when (docs/DEADLINE.md §4). The round is
// `deadline.PRACTICE` in @quad/core: the clock waits at each step and nothing in it can be lost, so every
// step here is a live one. The arms need the round running to get anywhere.
import { deadline as dl, runs } from '@quad/core';
import type { Lesson, Step } from './first-play';

type S = dl.State;
type Spot = { readonly x: number; readonly y: number };

const at = (x: number, y: number): Spot => ({ x, y });
const gripped = (s: S, grip: dl.Grip): boolean => s.hands.some((h) => h.grip === grip);
const past = (s: S, step: dl.Step): boolean => s.phase !== 'play' || dl.STEPS.indexOf(s.step) > dl.STEPS.indexOf(step);
// The coach's card hangs 16 pixels off the point, over it in the lower half of the desk and under it in the
// upper half: so a point is on the near edge of a thing, and the card never lies on what has to be touched.
const corner = (): Spot => { const [x, y] = dl.CORNERS[0]!; return at(x, y - 60); };
const edge = (s: S): Spot => { const y = dl.lidY(s.lid); return at(400, y > 780 ? y - 60 : y + 50); };
/** The top of the keyboard: every key is free under it. */
const keys = (): Spot => at(dl.KEYS.x + dl.KEYS.w * 1.5, dl.KEYS.y);
const tile = (i: number): Spot => at(dl.TILES.x + ((i % dl.TILES.cols) + 0.5) * dl.TILES.w, dl.TILES.y + (Math.floor(i / dl.TILES.cols) + 1) * dl.TILES.h);

/** The steps, each with where it is on the desk, in the desk's own units (800 by 1420). */
const STEPS: ReadonlyArray<Omit<Step<S>, 'point'> & { readonly point: (s: S) => Spot }> = [
  { id: 'corner', live: true, say: 'Hold the corner down', point: corner, until: (s) => gripped(s, 'corner') || past(s, 'lid') },
  {
    id: 'lid', live: true, say: 'Pull the lid up with your other hand',
    // A corner let go of has to be held again first.
    point: (s) => (gripped(s, 'corner') ? edge(s) : corner()),
    until: (s) => past(s, 'lid'),
  },
  { id: 'key', live: true, say: 'Slap a key: touch it, let go', point: keys, until: (s) => s.typed > 0 },
  { id: 'head', live: true, say: 'Your head is sinking. Tap it', point: (s) => at(dl.headX(s), dl.headY(s) - dl.HEAD_R), until: (s) => s.liftAt > 0 },
  {
    id: 'page', live: true, say: 'Finish typing, then open History 101',
    point: (s) => (s.step === 'tabs' ? tile(s.tabs.indexOf(0)) : keys()),
    until: (s) => past(s, 'tabs'),
  },
  {
    id: 'submit', live: true, say: 'Drop the file in, then press Submit',
    point: (s) => (s.step === 'submit' ? at(dl.BUTTON.x, dl.BUTTON.y + dl.BUTTON.halfH) : gripped(s, 'file') ? at(s.boxX, dl.BOX.y + dl.BOX.halfH) : at(s.file.x, Math.min(640, s.file.y + 60))),
    until: (s) => s.left !== null,
  },
];

/** The lesson on a page that draws the desk its own size: `place` turns the desk's units into the stage's pixels. */
export const lessonOn = (place: (x: number, y: number) => Spot): Lesson<S> & { readonly seed: number } => ({
  game: 'deadline', version: 1, seed: 7,
  steps: STEPS.map((step) => ({ ...step, point: (s: S) => { const spot = step.point(s); return place(spot.x, spot.y); } })),
});
export const LESSON = lessonOn(at);

/** What the shared test plays it with. */
export const DRILL = {
  start: (): S => dl.PRACTICE.start(LESSON.seed),
  step(s: S, ms: number): void {
    for (let n = Math.max(1, Math.round(ms / runs.TICK_MS)); n > 0; n -= 1) dl.PRACTICE.step(s);
  },
  answer(s: S): void {
    for (const did of dl.bot(s)) dl.PRACTICE.touch(s, did);
  },
  over: (s: S): boolean => dl.PRACTICE.over(s),
};
