// The practice day (docs/GROUND.md §8a): it teaches the same day every time, by the game's own rules, and
// nobody can lose it, whatever they do or do not do.
import { describe, expect, it } from 'vitest';
import { ground as g } from '@quad/core';
import { DUSK, lightGone, move, nearestPile, passTime, practiceView, startPractice, steerTo, stepNow, type Practice } from './ground-practice';

/** To the nearest pile and home again, thirty frames a second. */
function walkIt(p: Practice): number {
  let ms = 0;
  while (p.evening && ms < 60_000) {
    const { run } = p.evening;
    const to = run.carrying.wood + run.carrying.food > 0 ? g.FIRE : nearestPile(p)!;
    steerTo(p, g.headingTo(Math.round(to.x - run.x), Math.round(to.y - run.y)));
    passTime(p, 1000 / 30);
    ms += 1000 / 30;
  }
  return ms;
}

describe('a practice day', () => {
  it('goes from the clearing to the next morning, and shows a word kept', () => {
    const p = startPractice();
    expect(practiceView(p).camp!.partner).toEqual({ card: null, computer: true });
    expect(walkIt(p)).toBeLessThan(15_000);
    expect(stepNow(p)).toBe('answer');
    expect(practiceView(p).camp!.options).toBeNull();
    const had = practiceView(p).me!.wood;
    expect(had).toBeGreaterThan(g.START.wood);
    move(p, 'answer', { answer: 'okay' });
    expect(practiceView(p).camp!.options).toEqual([{ do: 'send', good: 'wood', n: 3 }, { do: 'rest' }]);
    move(p, 'choose', { pick: 0 });
    expect(practiceView(p).me!.wood).toBe(had - 3);
    move(p, 'ask', { ask: { good: 'food', n: 2 } });
    const { camp, me } = practiceView(p);
    expect(p.slept).toBe(true);
    expect(camp).toMatchObject({ day: 2, sky: 'clear', morning: { answer: 'okay', kept: true }, word: { mine: ['kept'], theirs: ['kept'] } });
    expect(me).toMatchObject({ day: 2, health: g.FULL_HEALTH });
  });

  it('lives through the night whatever is answered, picked and asked for', () => {
    for (const answer of g.ANSWERS) for (const pick of [0, 1]) for (const ask of [{ good: 'wood', n: g.MOST_ASKED }, { good: 'food', n: 1 }]) {
      const p = startPractice();
      walkIt(p);
      move(p, 'answer', { answer });
      move(p, 'choose', { pick });
      move(p, 'ask', { ask });
      expect(p.slept).toBe(true);
      expect(practiceView(p).me!.health).toBe(g.FULL_HEALTH);
    }
  });

  it('never gets dark on somebody who stands still, and takes no move before its time', () => {
    const p = startPractice();
    passTime(p, 120_000);
    expect(p.evening).not.toBeNull();
    expect(lightGone(p.evening!.run)).toBe(DUSK);
    for (const [what, input] of [['answer', { answer: 'okay' }], ['choose', { pick: 0 }], ['ask', { ask: { good: 'wood', n: 1 } }], ['leave', {}]] as const) move(p, what, input);
    expect(stepNow(p)).toBe('gather');
  });
});
