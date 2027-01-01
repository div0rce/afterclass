// The first play (docs/FRONTEND.md §9b-4): the coach's own rules, and every game's lesson played start to
// finish by a player who does what each line says.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { runs } from '@quad/core';
import { Coach, Practice, type Lesson, type Step } from './first-play';

interface Drill<S> {
  start(): S;
  step(state: S, ms: number): void;
  answer(state: S, step: Step<S>): void;
  over(state: S): boolean;
}
interface Module {
  readonly LESSON: Lesson<unknown>;
  readonly DRILL: Drill<unknown>;
}
const FRAME = 1000 / 30;
const files = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('-lesson.ts'));
const lessons = await Promise.all(files.map(async (f) => [f.replace('-lesson.ts', ''), (await import(`./${f.slice(0, -3)}.ts`)) as Module] as const));

describe.each(lessons)('the first play of %s', (game, { LESSON, DRILL }) => {
  it('is short, and starts with something to do', () => {
    expect(LESSON.game).toBe(game);
    expect(LESSON.steps.length).toBeGreaterThanOrEqual(3);
    expect(LESSON.steps.length).toBeLessThanOrEqual(6);
    expect(LESSON.steps[0]?.until).toBeDefined();
    expect(new Set(LESSON.steps.map((s) => s.id)).size).toBe(LESSON.steps.length);
    for (const s of LESSON.steps) {
      expect(s.say.split(/\s+/).length, s.say).toBeLessThanOrEqual(8);
      if (s.live) expect([!!s.until, !!s.when], s.say).toEqual([true, false]);
    }
  });
  it('ends with every step met, by a player who does as each says', () => {
    const state = DRILL.start();
    const coach = new Coach(LESSON);
    let played = 0;
    for (let now = 0; coach.phase === 'teaching' && now < 300_000; now += FRAME) {
      const { step } = coach;
      if (step && (coach.holding || step.live)) DRILL.answer(state, step);
      if (!coach.holding) {
        DRILL.step(state, FRAME);
        played += FRAME;
      }
      expect(DRILL.over(state) && coach.step !== LESSON.steps.at(-1), `the round ended at "${coach.step?.say}"`).toBe(false);
      coach.see(state, now);
    }
    expect(coach.phase).toBe('done');
    expect(played).toBeLessThan(90_000);
  });
  it('cannot be lost by somebody who only reads', () => {
    const state = DRILL.start();
    const coach = new Coach(LESSON);
    for (let now = 0; now < 20_000; now += FRAME) {
      if (!coach.holding) DRILL.step(state, FRAME);
      coach.see(state, now);
    }
    expect(DRILL.over(state)).toBe(false);
  });
});

describe('the coach', () => {
  interface Toy { t: number; hit: number }
  const steps: readonly Step<Toy>[] = [
    { id: 'a', say: 'Hit it', until: (s) => s.hit > 0 },
    { id: 'b', say: 'Now, at three', when: (s) => s.t >= 3, until: (s) => s.hit > 1 },
    { id: 'c', say: 'Let it run', live: true, until: (s) => s.t >= 6 },
    { id: 'd', say: 'Watch', ms: 500 },
  ];
  const lesson = { game: 'toy', version: 1, seed: 1, steps };
  const rules = {
    id: 'bus', version: 1, maxTicks: 1000, maxTouches: 10, tps: 10,
    start: () => ({ t: 0, hit: 0 }), step: (s: Toy) => void (s.t += 1), isTouch: (n: readonly number[]) => n.length === 1,
    touch: (s: Toy) => { s.hit += 1; return true; }, over: () => false, score: (s: Toy) => s.hit,
  } as unknown as runs.RunRules<Toy>;

  it('stops the round where a step waits, on the very tick, and never on a live one', () => {
    let changes = 0;
    const p = new Practice(rules, lesson, () => (changes += 1));
    let now = 0;
    const pass = (ms: number): void => { for (const end = now + ms; now < end;) p.frame((now += 50)); };
    pass(1000);
    expect([p.state.t, p.coach.holding, p.coach.step?.id]).toEqual([0, true, 'a']);
    expect(p.act([1, 2])).toBe(false);
    p.act([1]);
    pass(1000);
    expect([p.state.t, p.coach.holding, p.coach.step?.id]).toEqual([3, true, 'b']);
    p.act([1]);
    pass(300);
    expect(p.coach.holding).toBe(false);
    pass(200);
    expect([p.state.t >= 6, p.coach.step?.id]).toEqual([true, 'd']);
    pass(700);
    expect([p.coach.phase, p.coach.step, changes]).toEqual(['done', null, 4]);
  });
  it('does not catch up on a page that was out of sight', () => {
    const p = new Practice(rules, { ...lesson, steps: [{ id: 'z', say: 'Wait', ms: 1e9 }] });
    p.frame(0);
    p.frame(60_000);
    expect(p.state.t).toBe(1);
  });
  it('can be left at any step, once', () => {
    let changes = 0;
    const c = new Coach(lesson, () => (changes += 1));
    c.see({ t: 0, hit: 0 }, 0);
    c.skip();
    c.skip();
    expect([c.phase, c.step, c.holding, changes]).toEqual(['skipped', null, false, 1]);
  });
});
