import { describe, expect, it } from 'vitest';
import { deadline as dl } from '@quad/core';
import { DRILL, LESSON } from './deadline-lesson';

const TICK = 1000 / 30;

describe("Deadline's practice round", () => {
  it('teaches its six steps in order, one at a time, to a player who does what it says', () => {
    const s = DRILL.start();
    const took: number[] = [];
    for (const step of LESSON.steps) {
      expect(step.until?.(s), `${step.id} is done before it is asked for`).toBe(false);
      let ticks = 0;
      while (!step.until?.(s) && ticks < 90 * 30) {
        DRILL.answer(s);
        DRILL.step(s, TICK);
        ticks += 1;
      }
      took.push(ticks / 30);
      expect(step.until?.(s), step.id).toBe(true);
      expect(DRILL.over(s), step.id).toBe(false);
    }
    expect(took.reduce((a, b) => a + b, 0)).toBeLessThan(60);
  });

  it('is never lost, however long a player looks at it', () => {
    const s = DRILL.start();
    DRILL.step(s, 120_000);
    expect(DRILL.over(s)).toBe(false);
    expect(s.asleep).toBe(false);
    expect(LESSON.steps[0]?.until?.(s)).toBe(false);
  });

  it('points at the desk at every moment of the round, in few words', () => {
    const s = DRILL.start();
    for (const step of LESSON.steps) {
      expect(step.say.split(' ').length).toBeLessThanOrEqual(8);
      for (let n = 0; n < 2700 && !step.until?.(s); n += 1) {
        const spot = typeof step.point === 'function' ? step.point(s) : null;
        // Not on a key, a tile or the button it asks for: the card would lie on it, Skip and all (2027-01-02).
        if (spot && s.step === 'write' && step.id !== 'head') expect(dl.keyAt(spot.x, spot.y)?.inside ?? false, step.id).toBe(false);
        if (spot && s.step === 'tabs') expect(dl.tileAt(spot.x, spot.y)?.inside ?? false, step.id).toBe(false);
        if (spot && s.step === 'submit') expect(spot.y).toBeGreaterThanOrEqual(dl.BUTTON.y + dl.BUTTON.halfH);
        expect(spot && spot.x >= 0 && spot.x <= 800 && spot.y >= 0 && spot.y <= 1420, step.id).toBe(true);
        DRILL.answer(s);
        DRILL.step(s, TICK);
      }
    }
  });
});
