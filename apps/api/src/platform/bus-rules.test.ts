// Last Bus's rules (docs/LAST_BUS.md), on the pure machine in @quad/core: what a shove does to each
// kind of person, what falling people do to others, when the doors shut, what counts, and that the
// phone and the server always agree.
import { describe, expect, it } from 'vitest';
import { bus, runs } from '@quad/core';

const person = (over: Partial<bus.Person>): bus.Person => ({ id: 1, kind: 'student', look: 1, x: 400, y: 500, vx: 0, vy: 0, pose: 'up', hold: 0, link: 0, counted: false, cross: false, ...over });
/** A stop with just these people on it and the player standing in the middle of it. */
function stop(people: bus.Person[], me: Partial<bus.State['me']> = {}): bus.State {
  const s = bus.start(5);
  s.people = people;
  s.puddles = [];
  Object.assign(s.me, { x: 400, y: 620, ...me });
  return s;
}
const run = (s: bus.State, ticks: number): bus.State => {
  for (let i = 0; i < ticks; i += 1) bus.step(s);
  return s;
};
const UP = [0, -100] as const;
const fell = (s: bus.State): bus.Person[] => s.people.filter((p) => p.counted);

describe('a shove', () => {
  it('puts the person in front on the floor, and they get up again', () => {
    const s = stop([person({})]);
    expect(bus.touch(s, UP)).toBe(true);
    run(s, 30);
    expect(s.people[0]).toMatchObject({ pose: 'down', counted: true });
    expect(s).toMatchObject({ points: bus.PTS.down, floored: 1, chain: 1 });
    run(s, 70);
    expect(s.people[0]?.pose).not.toBe('down');
  });

  it('only reaches what it is aimed at, and only so often', () => {
    const s = stop([person({})]);
    bus.touch(s, [0, 100]);
    run(s, 5);
    expect(s.points).toBe(0);
    expect(bus.touch(s, UP)).toBe(false);
    run(s, bus.SHOVE_EVERY);
    expect(bus.touch(s, UP)).toBe(true);
  });

  it('pays more for a chain, and for nobody twice', () => {
    const s = stop([person({ id: 1 }), person({ id: 2, y: 395 }), person({ id: 3, y: 290 })]);
    bus.touch(s, UP);
    run(s, 25);
    expect(s.chain).toBeGreaterThan(1);
    expect(fell(s)).toHaveLength(3);
    const { points } = s;
    expect(points).toBe(3 * bus.PTS.down + 2 * bus.PTS.more + (1 + 2) * bus.PTS.link);
    for (const p of s.people) Object.assign(p, { pose: 'up', hold: 0, x: s.me.x, y: s.me.y - 110, vx: 0, vy: 0 });
    expect(bus.touch(s, UP)).toBe(true);
    run(s, 30);
    expect(s.points).toBe(points);
  });

  it('pays what each kind of person is worth', () => {
    const of = (kind: bus.Kind): bus.State => {
      const s = stop([person({ kind })]);
      bus.touch(s, UP);
      return run(s, 30);
    };
    expect(of('student').points).toBe(bus.PTS.down);
    expect(of('prof').points).toBe(bus.PTS.prof);
    expect(of('crutches').points).toBe(bus.PTS.crutches);
    expect(of('coffee').points).toBe(bus.PTS.coffee);
    expect(of('coffee').puddles.length).toBe(1);
    // An athlete shoves back first, and goes down the second time.
    const s = of('athlete');
    expect(s.points).toBe(0);
    expect(s.people[0]).toMatchObject({ pose: 'up', cross: true });
    expect(s.fx.some((f) => f.t === 'back')).toBe(true);
    run(s, 40);
    Object.assign(s.people[0] as bus.Person, { x: s.me.x, y: s.me.y - 110 });
    bus.touch(s, UP);
    run(s, 15);
    expect(s.points).toBe(bus.PTS.athlete);
  });
});

describe('the doors', () => {
  it('shut sooner for every bus', () => {
    expect(Array.from({ length: bus.BUSES }, (_, i) => [bus.closesAt(i + 1), bus.shutsAt(i + 1)].map((t) => t / runs.TPS))).toEqual([[20, 25], [17, 22], [14, 19], [11, 16], [8, 13]]);
  });

  it('bank the points of everybody floored, and five for each second to spare', () => {
    const s = stop([], { x: 400, y: 60 });
    s.doorX = 400;
    s.points = 40;
    s.t = bus.shutsAt(1) - 10 * runs.TPS;
    run(s, 10);
    expect(s).toMatchObject({ phase: 'ride', caught: 1 });
    expect(s.banked).toBe(40 + 9 * bus.PTS.second);
  });

  it('have to be squeezed through once they are closing, one tap at a time', () => {
    const s = stop([], { x: 400, y: 50 });
    s.doorX = 400;
    s.t = bus.shutsAt(1) - runs.TPS;
    bus.step(s);
    expect(s.phase).toBe('board');
    const taps = bus.tapsLeft(s);
    expect(taps).toBeGreaterThan(0);
    for (let i = 0; i < bus.SQUEEZE && s.phase === 'board'; i += 1) {
      bus.touch(s, []);
      bus.step(s);
    }
    expect(s.phase).toBe('ride');
    expect(bus.touch(s, [])).toBe(false);
  });

  it('leave without you: that bus is worth nothing, the ones before it still count', () => {
    const s = stop([], { x: 400, y: 1100 });
    s.bus = 2;
    s.banked = 90;
    s.points = 200;
    s.t = bus.shutsAt(2) - 1;
    run(s, 1);
    expect(s.phase).toBe('missed');
    run(s, bus.MISSED);
    expect(s.phase).toBe('over');
    expect(bus.RULES.score(s)).toBe(90);
  });

  it('never take away points that were earned', () => {
    const s = stop([], { x: 400, y: 60 });
    s.doorX = 400;
    s.banked = 90;
    s.points = -300;
    run(s, 10);
    expect(s).toMatchObject({ phase: 'ride', banked: 90 });
  });
});

describe('a whole run', () => {
  it('is the same run on the server, touch for touch', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const { log, state } = bus.botRun(seed * 7919, 14 + (seed % 20));
      const again = runs.replay(bus.RULES, seed * 7919, JSON.parse(JSON.stringify(log)) as runs.Log);
      expect(again.finished).toBe(true);
      expect(again.state, `seed ${seed}`).toEqual(state);
      expect(runs.readLog(bus.RULES, log)).not.toBeNull();
      expect(again.ticks).toBeLessThanOrEqual(bus.RULES.maxTicks);
    }
  });

  it('comes to these numbers', () => {
    // Pinned: a change here scores old runs differently, so it goes with a new RULES.version.
    expect(bus.RULES.version).toBe(1);
    expect([11, 222, 3333].map((seed) => {
      const { state } = bus.botRun(seed);
      return [state.banked, state.caught, state.floored, state.chain, state.at];
    })).toMatchInlineSnapshot(`
      [
        [
          4245,
          5,
          154,
          6,
          1318,
        ],
        [
          4485,
          5,
          168,
          5,
          1437,
        ],
        [
          4875,
          5,
          174,
          6,
          1377,
        ],
      ]
    `);
  });

  it('is hard to win, and impossible without shoving', () => {
    const caught = (every: number): number[] => Array.from({ length: 30 }, (_, i) => bus.botRun((i + 1) * 104729, every).state.caught);
    const good = caught(14);
    const slow = caught(40);
    expect(caught(1e9).every((n) => n === 0)).toBe(true);
    expect(good.filter((n) => n === bus.BUSES).length).toBeGreaterThan(15);
    expect(slow.reduce((a, b) => a + b, 0)).toBeLessThan(good.reduce((a, b) => a + b, 0));
    expect(new Set(slow).size).toBeGreaterThan(3);
  });
});
