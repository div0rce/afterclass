// apps/web — the first play of Squirrels: what it teaches, and that it cannot be got wrong.
import { squirrels as sq } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { Coach } from './first-play';
import { Drill, DRILL, LESSON, type Drilled } from './squirrels-lesson';

/** Play the lesson a frame at a time; `slow` is how long the player takes over each thing it asks. */
function playThrough(slow: number): { readonly ids: readonly string[]; readonly state: Drilled; readonly ms: number; readonly phase: string } {
  const coach: Coach<Drilled> = new Coach(LESSON);
  const state = DRILL.start();
  const ids: string[] = [];
  let waited = 0;
  let now = 0;
  while (coach.phase === 'teaching' && now < 300_000) {
    const step = coach.step;
    if (step && ids.at(-1) !== step.id) ids.push(step.id);
    if (!coach.holding) DRILL.step(state, 16);
    else if ((waited += 16) >= slow && step) {
      DRILL.answer(state, step);
      waited = 0;
    }
    now += 16;
    coach.see(state, now);
  }
  return { ids, state, ms: now, phase: coach.phase };
}

describe('the first play', () => {
  it('teaches tapping, sending, the student, guarding and burying, in that order, inside ninety seconds', () => {
    const { ids, ms, phase, state } = playThrough(1_500);
    expect(phase).toBe('done');
    expect(ids).toEqual(['tap', 'send', 'steal', 'student', 'guard', 'bury']);
    expect(ms).toBeLessThan(60_000);
    expect(state.outcome).toBeNull();
    // The send it asked for got through, so the player has seen what acorns are for.
    expect(state.sides[1].fries).toBeLessThan(sq.FRIES);
  });

  it('says each thing in eight words or fewer', () => {
    for (const step of LESSON.steps) expect(step.say.split(/\s+/).length, step.say).toBeLessThanOrEqual(8);
  });

  it('waits for a player who does nothing, with every fry still in the tray', () => {
    const coach: Coach<Drilled> = new Coach(LESSON);
    let now = 0;
    const drill = new Drill(() => coach.holding, () => now);
    for (; now < 60_000; now += 16) coach.see(drill.frame(), now);
    expect(coach.step?.id).toBe('tap');
    expect(drill.state.sides[0].fries).toBe(sq.FRIES);
  });

  it('goes on for a player who taps the student', () => {
    const coach: Coach<Drilled> = new Coach(LESSON);
    let now = 0;
    const drill = new Drill(() => coach.holding, () => now);
    for (; now < 120_000 && coach.phase === 'teaching'; now += 16) {
      const state = drill.frame();
      const student = state.squirrels.find((q) => q.field === 0 && q.kind === 'hoodie' && !q.out && q.bornAt <= state.at);
      if (student) drill.act({ t: 'tap', id: student.id });
      else if (coach.holding && coach.step) DRILL.answer(state, coach.step);
      coach.see(state, now);
    }
    expect(coach.phase).toBe('done');
  });

  it('takes no move that would spend what the next step needs', () => {
    const drill = new Drill(() => false, () => 0);
    drill.state.sides[0].acorns = 99;
    expect(drill.act({ t: 'bury' })).toBe(false);
    expect(drill.act({ t: 'play', card: 'chonk' })).toBe(false);
    expect(drill.act({ t: 'play', card: 'beagle', pad: 1 })).toBe(false);
    expect(drill.act({ t: 'forfeit' })).toBe(false);
    expect(drill.act({ t: 'play', card: 'sprinter' })).toBe(true);
    expect(drill.act({ t: 'play', card: 'hoodie' })).toBe(false);
  });

  it('never ends by itself, however long the last key is left', () => {
    const { state } = playThrough(0);
    DRILL.step(state, 600_000);
    expect(DRILL.over(state)).toBe(false);
  });
});
