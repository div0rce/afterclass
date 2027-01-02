// Last Bus's rules (docs/LAST_BUS.md), on the pure machine in @quad/core: what a shove does to each
// kind of person, what falling people do to others, when the doors shut, what counts, and that the
// phone and the server always agree.
import { describe, expect, it } from 'vitest';
import { bus, runs } from '@quad/core';

const person = (over: Partial<bus.Person>): bus.Person => ({ id: 1, kind: 'student', look: 1, x: 400, y: 500, vx: 0, vy: 0, pose: 'up', hold: 0, link: 0, counted: false, cross: false, left: 1, ...over });
/** A stop with just these people on it and the player standing in the middle of it. */
function stop(people: bus.Person[], me: Partial<bus.State['me']> = {}, kit: runs.Kit = {}): bus.State {
  const s = bus.start(5, kit);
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
    const s = stop([person({ id: 1 }), person({ id: 2, y: 395 }), person({ id: 3, y: 290 })], { y: 610 }, { arms: 5 });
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
  it('shut sooner the further along the line, and never in less than a walk takes', () => {
    const shut = bus.LINE.map((at) => bus.shutsAt(at));
    expect([...shut].sort((a, b) => b - a)).toEqual(shut);
    expect((shut.at(-1) as number) / runs.TPS).toBe(11);
  });

  it('bank the points of everybody floored, and five for each second to spare', () => {
    const s = stop([], { x: 400, y: 60 });
    s.doorX = 400;
    s.points = 40;
    s.t = bus.shutsAt(bus.stopOf(s)) - 10 * runs.TPS;
    run(s, 10);
    expect(s).toMatchObject({ phase: 'ride', caught: 1 });
    expect(s.banked).toBe(40 + 9 * bus.PTS.second);
  });

  it('have to be squeezed through once they are closing, one tap at a time', () => {
    const s = stop([], { x: 400, y: 50 });
    s.doorX = 400;
    s.t = bus.shutsAt(bus.stopOf(s)) - runs.TPS;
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
    s.t = bus.shutsAt(bus.stopOf(s)) - 1;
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

describe('letting it out', () => {
  const crowd = (n: number): bus.Person[] => Array.from({ length: n }, (_, i) => person({ id: i + 1, x: 250 + (i % 3) * 150, y: 500 - Math.floor(i / 3) * 110 }));
  const full = (move: bus.Move, people = crowd(9), kit: runs.Kit = {}): bus.State => {
    const s = stop(people, {}, kit);
    Object.assign(s, { stress: bus.FULL, raged: bus.MOVES.indexOf(move) });
    return s;
  };

  it('comes of being stuck, of shoving and of being shoved, and is said once when it is full', () => {
    const s = stop([person({ x: 400, y: 520 })]);
    run(s, 5);
    expect(s.stress).toBeGreaterThan(0);
    const floored = stop([person({})]);
    floored.stress = bus.FULL - 1;
    bus.touch(floored, UP);
    expect(floored.stress).toBe(bus.FULL);
    expect(floored.fx.filter((f) => f.t === 'full')).toHaveLength(1);
  });
  it('takes the place of the next shove, and the bus waits for it', () => {
    const s = full('scream');
    const { t } = s;
    expect(bus.touch(s, UP)).toBe(true);
    expect(s).toMatchObject({ phase: 'rage', stress: 0, rage: { move: 'scream', done: false } });
    run(s, 20);
    expect(s.t).toBe(t);
    // Nobody else moves either, and a swipe is no scream.
    expect(s.people.every((p) => p.pose === 'up')).toBe(true);
    expect(bus.touch(s, UP)).toBe(false);
  });
  it('is louder for a full breath, and a wasted one is worth less', () => {
    const after = (held: number): bus.State => {
      const s = full('scream');
      bus.touch(s, UP);
      expect(bus.touch(s, [2])).toBe(false);
      bus.touch(s, [1]);
      run(s, held);
      bus.touch(s, [2]);
      return run(s, bus.RAGE_AFTER);
    };
    expect(after(bus.BREATH).worst).toBeGreaterThan(after(4).worst);
    expect(bus.breath(bus.BREATH_OUT + 1)).toBeLessThan(bus.breath(bus.BREATH));
    expect(after(bus.BREATH)).toMatchObject({ phase: 'board', rage: null, raged: 1 });
  });
  it('swings both ways, and charges on taps', () => {
    const s = full('swing');
    bus.touch(s, UP);
    expect(bus.touch(s, [90, 0])).toBe(true);
    expect(bus.touch(s, [-90, 0])).toBe(false);
    run(s, 12);
    expect(s.people.some((p) => p.counted)).toBe(true);
    bus.touch(s, [-90, 0]);
    run(s, 12);
    bus.touch(s, [90, 0]);
    expect(s.rage?.done).toBe(true);

    const c = full('charge');
    const from = c.me.y;
    bus.touch(c, UP);
    for (let i = 0; i < 40; i += 1) {
      if (i % 4 === 0) bus.touch(c, []);
      bus.step(c);
    }
    expect(c.me.y).toBeLessThan(from - 200);
    expect(c.rage?.hit).toBeGreaterThan(2);
  });
  it('ends by itself when nothing is done, whichever it is', () => {
    for (const move of bus.MOVES) {
      const s = full(move);
      bus.touch(s, UP);
      run(s, bus.RAGE_FOR + bus.RAGE_AFTER + 2);
      expect(s.phase, move).toBe('board');
    }
  });
  it('comes twice a stop at the most', () => {
    const s = full('scream');
    s.ragedHere = 1;
    bus.touch(s, UP);
    expect(s.phase).toBe('rage');
    run(s, bus.RAGE_FOR + bus.RAGE_AFTER + 2);
    s.people.splice(0, s.people.length, person({ x: s.me.x, y: s.me.y - 90 }));
    run(s, 60);
    expect(s.stress).toBe(0);
  });
  it('waits for somebody to let it out on', () => {
    const s = full('scream', crowd(2));
    expect(bus.canLetOut(s)).toBe(false);
    expect(bus.touch(s, UP)).toBe(true);
    expect(s).toMatchObject({ phase: 'board', stress: bus.FULL, raged: 0 });
    // Behind the player is not in front of them.
    const back = full('scream', crowd(6).map((p) => ({ ...p, y: p.y + 500 })));
    expect(bus.canLetOut(back)).toBe(false);
  });
});

describe('the line', () => {
  const at = (name: string, kit: runs.Kit = {}): bus.State => {
    const s = bus.start(5, kit);
    s.bus = bus.LINE.findIndex((l) => l.name === name);
    s.phase = 'ride';
    s.wait = 1;
    bus.step(s);
    expect(bus.stopOf(s).name).toBe(name);
    return s;
  };

  it('is the same twelve stops every time, each with what it says it has', () => {
    expect(bus.start(1, {}).route).toEqual(bus.LINE.map((_, i) => i));
    for (const l of bus.LINE.slice(1)) {
      const s = at(l.name);
      expect(s.people).toHaveLength(l.crowd);
      for (const [kind, n] of Object.entries(l.some)) expect(s.people.filter((p) => p.kind === kind), `${l.name}: ${kind}`).toHaveLength(n);
    }
  });
  it('has a bus that pulls up again, at the other half of the stop', () => {
    const s = at('Hill');
    const from = s.doorX;
    run(s, 200);
    expect(Math.abs(s.doorX - from)).toBeGreaterThan(50);
    expect(s.doorX).toBe(s.doorTo);
  });
  it('has scooters that knock down whoever is in the way, and the player gets nothing for it', () => {
    const s = at('Bike path');
    s.me.y = 1040;
    run(s, 200);
    expect(s.people.some((p) => p.kind === 'rider')).toBe(true);
    expect(s.people.some((p) => p.pose === 'down' || p.pose === 'fly')).toBe(true);
    expect(s).toMatchObject({ floored: 0, points: 0 });
  });
  it('has a mascot who takes three', () => {
    const s = stop([person({ kind: 'mascot', left: 3 })]);
    for (let i = 0; i < 3; i += 1) {
      expect(s.points).toBe(0);
      Object.assign(s.people[0] as bus.Person, { x: s.me.x, y: s.me.y - 105 });
      expect(bus.touch(s, UP)).toBe(true);
      if (i < 2) run(s, bus.SHOVE_EVERY);
    }
    expect(s.points).toBe(bus.PTS.mascot);
  });
});

describe('the upgrades', () => {
  const line = (kit: runs.Kit, every = 24): bus.State[] => Array.from({ length: 24 }, (_, i) => bus.botRun((i + 1) * 7919, every, kit).state);
  const mean = (all: number[]): number => all.reduce((a, b) => a + b, 0) / all.length;
  const far = (kit: runs.Kit): number => mean(line(kit).map((s) => s.caught));
  const ALL = Object.fromEntries(bus.SHOP.map((i) => [i.id, i.costs.length]));

  it('each get a player further', () => {
    const none = far({});
    for (const { id, costs } of bus.SHOP) expect(far({ [id]: costs.length }), id).toBeGreaterThan(none);
  });
  it('are needed for the end of the line, and get there', () => {
    expect(line({}).some((s) => s.caught === bus.LINE.length)).toBe(false);
    expect(far(ALL)).toBeGreaterThan(bus.LINE.length - 3);
  });
  it('do nothing to a plain run', () => {
    expect(bus.start(7).kit).toBeNull();
    expect(runs.replay(bus.RULES, 7, []).state.route).toHaveLength(bus.BUSES);
  });
  it('cost more at every level, and a first run nearly buys one', () => {
    for (const { costs } of bus.SHOP) expect([...costs].sort((a, b) => a - b)).toEqual(costs);
    const first = mean(line({}, 40).map(bus.earned));
    expect(first).toBeGreaterThan(Math.min(...bus.SHOP.map((i) => i.costs[0] as number)));
    // A run nobody played earns nothing.
    const s = bus.start(7, {});
    while (s.phase !== 'over') bus.step(s);
    expect(bus.earned(s)).toBe(0);
  });
});

describe('a whole run', () => {
  it('is the same run on the server, touch for touch', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const kit = seed % 2 ? undefined : { arms: seed % 6, bag: seed % 5, shoes: seed % 4, nerve: seed % 3 };
      const { log, state } = bus.botRun(seed * 7919, 14 + (seed % 20), kit);
      const again = runs.replay(bus.RULES, seed * 7919, JSON.parse(JSON.stringify(log)) as runs.Log, undefined, { kit });
      expect(again.finished).toBe(true);
      expect(again.state, `seed ${seed}`).toEqual(state);
      expect(runs.readLog(bus.RULES, log)).not.toBeNull();
      expect(again.ticks).toBeLessThanOrEqual(bus.RULES.maxTicks);
    }
  });

  it('comes to these numbers', () => {
    // Pinned: a change here scores old runs differently, so it goes with a new RULES.version.
    expect(bus.RULES.version).toBe(2);
    expect([[11], [222], [3333], [11, {}], [222, { arms: 3, bag: 2, shoes: 3, nerve: 1 }]].map(([seed, kit]) => {
      const { state } = bus.botRun(seed as number, 14, kit as runs.Kit | undefined);
      return [state.route.length, state.banked, state.caught, state.floored, state.chain, state.raged, state.worst, state.at].join(' ');
    })).toMatchInlineSnapshot(`
      [
        "5 265 1 17 5 1 1 817",
        "5 220 1 18 4 1 1 844",
        "5 190 1 19 3 1 9 823",
        "12 2010 7 96 5 4 15 2844",
        "12 4925 12 181 5 7 13 3404",
      ]
    `);
  });

  it('is hard to win, and impossible without shoving', () => {
    const caught = (every: number): number[] => Array.from({ length: 30 }, (_, i) => bus.botRun((i + 1) * 104729, every).state.caught);
    const good = caught(14);
    const slow = caught(60);
    expect(caught(1e9).reduce((a, b) => a + b, 0)).toBeLessThan(3);
    expect(good.filter((n) => n === bus.BUSES).length).toBeGreaterThan(1);
    expect(slow.reduce((a, b) => a + b, 0)).toBeLessThan(good.reduce((a, b) => a + b, 0));
    expect(new Set(good).size).toBeGreaterThan(3);
  });
});
