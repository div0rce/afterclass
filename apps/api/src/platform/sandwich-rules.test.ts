// Fat Sandwich's rules (docs/SANDWICH.md), on the machine in @quad/sandwich: what a drop does, what grease
// and each prize are worth, that the cooks get better one by one, and that the phone and the server always agree,
// real weight and all.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { runs } from '@quad/core';
import * as sw from '@quad/sandwich';

const ROOT = new URL('../../../../', import.meta.url);
const read = (file: string): string => readFileSync(new URL(file, ROOT), 'utf8');
const abs = Math.abs;
/** Whole runs take seconds here. A worker that answers nobody for a minute fails the suite with every test in it green. */
const breathe = (): Promise<void> => new Promise((done) => setImmediate(done));

/** A run whose cook keeps their hands to themselves. */
function quiet(seed = 5, rung = 0): sw.State {
  const s = sw.start(seed, rung);
  s.sides[1].throwIn = 1e9;
  return s;
}
const me = (s: sw.State): sw.Side => s.sides[0];
/** Let time go by with nothing dropped. */
function wait(s: sw.State, seconds: number): void {
  for (let i = 0; i < seconds * sw.TPS; i += 1) {
    me(s).pause = Math.max(me(s).pause, 0.1);
    sw.step(s);
  }
}
/** Put the food down `off` units from the middle of the sandwich, and say what came of it. */
function drop(s: sw.State, off: number): sw.Fx['t'][] {
  const side = me(s);
  Object.assign(side, { pause: 0 });
  Object.assign(side.cur, { x: sw.topOf(side).x + off, y: sw.height(side), drop: true, v: 1, age: 1 });
  const from = s.at;
  sw.step(s);
  return s.fx.filter((f) => f.seat === 0 && f.at > from).map((f) => f.t);
}
function stack(s: sw.State, n: number, off: (i: number) => number = () => 0): void {
  for (let i = 0; i < n; i += 1) {
    drop(s, off(i));
    wait(s, 0.2);
  }
}
/** Grease from the other side, landed. */
function grease(s: sw.State): void {
  s.blobs.push({ from: 1, t: 0 });
  wait(s, 0.6);
}

describe('a drop', () => {
  it('counts one, clean or not, and earns grease only dead center', () => {
    const s = quiet();
    expect(drop(s, 0)).toContain('clean');
    expect([sw.count(me(s)), me(s).grease, me(s).streak]).toEqual([1, 1, 1]);
    expect(drop(s, 6)).toContain('land');
    expect([sw.count(me(s)), me(s).grease, me(s).streak]).toEqual([2, 1, 0]);
  });
  it('misses past the edge of what it lands on', () => {
    const s = quiet();
    drop(s, 0);
    expect(drop(s, sw.T.width * sw.T.miss + 1)).toEqual(['miss']);
    expect(sw.count(me(s))).toBe(1);
    expect(me(s).pause).toBeGreaterThan(0.5);
  });
  it('carries no more than three greases', () => {
    const s = quiet();
    stack(s, 6);
    expect(me(s).grease).toBe(sw.T.maxGrease);
  });
  it('has to be closer, and quicker, the longer the run, and is never impossible', () => {
    const s = quiet();
    const at = (streak: number): [number, number] => {
      me(s).streak = streak;
      return [sw.cleanFor(me(s)), sw.speedFor(s, me(s))];
    };
    const [[w0, v0], [w3, v3], [w30, v30]] = [at(0), at(3), at(30)];
    expect(w0).toBeGreaterThan(w3);
    expect(w3).toBeGreaterThan(w30);
    expect(w30).toBe(sw.T.cleanLeast);
    expect(v3).toBeGreaterThan(v0);
    expect(v30).toBeCloseTo(v0 * sw.T.streakSpeedMost, 9);
  });
  it('has weight: a stack built to one side comes down by itself', () => {
    const s = quiet();
    stack(s, 9, () => 9);
    wait(s, 2);
    expect(s.fx.some((f) => f.seat === 0 && f.t === 'fell') || sw.count(me(s)) < 9).toBe(true);
    const straight = quiet();
    stack(straight, 9);
    wait(straight, 2);
    expect(sw.count(me(straight))).toBe(9);
  });
  it('is asked for only when there is something on the rope to drop, and never after the bell', () => {
    const s = quiet();
    expect(sw.touch(s, sw.DROP)).toBe(false); // it has only just come on
    for (let i = 0; i < 20; i += 1) sw.step(s);
    expect(sw.touch(s, sw.DROP)).toBe(true);
    expect(sw.touch(s, sw.DROP)).toBe(false);
    s.left = 0;
    me(s).grease = 1;
    expect([sw.canDrop(s, 0), sw.touch(s, sw.TOSS)]).toEqual([false, false]);
  });
});

describe('grease', () => {
  it('is soaked up dead center, and otherwise costs the greasy layer and the one dropped on it', () => {
    const clean = quiet();
    stack(clean, 5);
    grease(clean);
    expect(sw.topOf(me(clean)).greased).toBe(true);
    expect(drop(clean, 0)).toEqual(expect.arrayContaining(['soaked', 'clean']));
    wait(clean, 1);
    expect(sw.count(me(clean))).toBe(6);
    for (const off of [8, -8, 15, -15]) {
      const s = quiet();
      stack(s, 5);
      grease(s);
      expect(drop(s, off)).toContain('slip');
      wait(s, 2);
      expect(sw.count(me(s)), `off by ${off}`).toBeLessThan(6);
      expect(sw.count(me(s)), `off by ${off}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('runs off a sandwich that was pressed, and off a bare slice', () => {
    const s = quiet();
    grease(s);
    expect(sw.topOf(me(s)).greased).toBe(false);
    stack(s, 4);
    me(s).prizes = 1;
    sw.touch(s, sw.useOf('press'));
    wait(s, 1);
    grease(s);
    expect(sw.topOf(me(s)).greased).toBe(false);
    expect(s.fx.at(-1)?.t).toBe('blocked');
  });
  it('is thrown one at a time, and only if there is any', () => {
    const s = quiet();
    expect(sw.touch(s, sw.TOSS)).toBe(false);
    drop(s, 0);
    expect(sw.touch(s, sw.TOSS)).toBe(true);
    expect([me(s).grease, s.blobs.length]).toEqual([0, 1]);
  });
});

describe('a prize', () => {
  it('comes at three in a row, then four more, then five', () => {
    expect([1, 2, 3, 4, 7, 8, 12].map((n) => Object.values(sw.toPrize({ streak: n, special: null })).join('/'))).toEqual(['1/3', '2/3', '3/3', '1/4', '4/4', '1/5', '5/5']);
    const s = quiet();
    stack(s, 2);
    expect([me(s).prizes, sw.touch(s, sw.useOf('press'))]).toEqual([0, false]);
    stack(s, 1);
    expect(me(s).prizes).toBe(1);
    stack(s, 4);
    expect(me(s).prizes, 'one is kept at a time').toBe(1);
  });
  it('press: squashes the whole sandwich straight and flat, and nothing moves it again', () => {
    const s = quiet();
    stack(s, 8, (i) => (i % 2 ? 6 : -5));
    const n = me(s).stack.length;
    const before = sw.height(me(s));
    me(s).prizes = 1;
    expect(sw.touch(s, sw.useOf('press'))).toBe(true);
    wait(s, 1);
    expect(sw.height(me(s))).toBeLessThan(before * 0.8);
    expect(me(s).stack.every((l) => abs(l.x) < 0.01 && abs(l.a) < 0.001)).toBe(true);
    for (let i = 0; i < 6; i += 1) {
      drop(s, 20);
      wait(s, 0.5);
    }
    expect(me(s).stack.slice(0, n).every((l) => abs(l.x) < 0.01)).toBe(true);
  });
  it('giant: takes the place of what is on the rope, where it is, and counts three', () => {
    const s = quiet();
    stack(s, 2);
    Object.assign(me(s), { pause: 0, prizes: 1 });
    for (let i = 0; i < 20; i += 1) sw.step(s);
    const { x, y } = me(s).cur;
    const wide = sw.cleanFor(me(s));
    expect(sw.touch(s, sw.useOf('giant'))).toBe(true);
    expect(me(s).cur).toMatchObject({ k: 'burger', x, y });
    drop(s, 0);
    expect(sw.count(me(s))).toBe(5);
    expect(sw.cleanFor(me(s)), 'and is easier to hit').toBeGreaterThan(wide * 1.6);
  });
  it('rush: clean counts two for five seconds, and the rope does not slow', () => {
    const s = quiet();
    stack(s, 1);
    me(s).prizes = 1;
    const v = sw.speedFor(s, me(s));
    expect(sw.touch(s, sw.useOf('rush'))).toBe(true);
    expect(sw.speedFor(s, me(s))).toBe(v);
    drop(s, 0);
    expect(sw.count(me(s))).toBe(3);
    drop(s, 5);
    expect(sw.count(me(s))).toBe(4);
    wait(s, 5.1);
    drop(s, 0);
    expect(sw.count(me(s))).toBe(5);
  });
});

describe('the cooks', () => {
  it('stack higher from the first, whom most people beat, to the last', async () => {
    const average = async (rung: number): Promise<number> => {
      let sum = 0;
      for (let seed = 1; seed <= 12; seed += 1) {
        await breathe();
        const s = sw.start((seed * 2654435761) >>> 0, rung); // as spread out as the seeds the server deals
        while (!sw.over(s)) sw.step(s);
        sum += sw.count(s.sides[1]);
      }
      return sum / 12;
    };
    const [first, last] = [await average(0), await average(sw.COOKS.length - 1)];
    expect(first).toBeLessThan(15);
    expect(last).toBeGreaterThan(first + 5);
  }, 60_000);
  it('never run out: past the last one, the same cook comes back a little better', () => {
    expect([0, 6, 7, 8].map(sw.cookName)).toEqual(['First Shift', 'The Owner', 'The Owner 2', 'The Owner 3']);
    const waits = [6, 7, 8, 20, sw.RUNGS - 1].map((rung) => sw.start(9, rung).sides[1].cur).map((c) => [c.wait, abs(c.err)]);
    for (const [i, [wait, err]] of waits.entries()) {
      if (i === 0) continue;
      expect(wait).toBeLessThan((waits[i - 1] as number[])[0] as number);
      expect(err).toBeLessThan((waits[i - 1] as number[])[1] as number);
      expect(wait, 'a person can still keep up').toBeGreaterThan(0.08);
      expect(err, 'never perfect').toBeGreaterThan(0);
    }
  });
  it('are beaten by more layers, not by as many', () => {
    const s = quiet();
    stack(s, 2);
    const theirs = s.sides[1];
    Object.assign(theirs, { stack: me(s).stack });
    expect(sw.beaten(s)).toBe(false);
    expect(sw.RULES.cleared?.(s)).toBe(false);
  });
});

describe('the special of the day', () => {
  const NAMES = Object.keys(sw.SPECIALS) as sw.Special[];
  const days = (n: number): string[] => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));
  const special = (what: sw.Special | null): sw.State => {
    const s = sw.start(5, 0, false, what);
    s.sides[1].throwIn = 1e9;
    return s;
  };

  it('is the same for everybody, never twice running, and every one comes round', () => {
    const all = days(800).map(sw.specialOf);
    for (const [i, one] of all.entries()) expect(one, days(800)[i]).not.toBe(all[i - 1]);
    // Anyone who plays for two weeks has met them all, wherever they started.
    for (let i = 0; i + 15 <= all.length; i += 1) expect(new Set(all.slice(i, i + 15)).size).toBe(NAMES.length);
    expect(new Set(Array.from({ length: 50 }, (_, i) => all.slice(i * 8, i * 8 + 8).join())).size, 'not a timetable').toBeGreaterThan(40);
    for (const bad of ['', '2027-1-1', '2027-13-01', 'today']) expect(sw.specialOf(bad)).toBeNull();
  });
  it('is what the server replays a run by, and a run without a day is a plain one', () => {
    for (const day of days(8)) {
      const what = sw.specialOf(day);
      expect(sw.RULES.start(7, { rung: 0, day })).toMatchObject({ special: what, sides: [{ special: what }, { special: what }] });
    }
    expect(sw.RULES.start(7, { rung: 0 }).special).toBeNull();
    const day = days(8).find((d) => sw.specialOf(d) === 'giants') as string;
    const { log, state } = sw.botRun(99, 1, 2, 'giants');
    const sent = { seed: 99, version: sw.RULES.version, beganMs: 0, rung: 1 };
    expect(runs.judge(sw.RULES, { ...sent, day }, log, 60_000)).toMatchObject({ score: sw.count(state.sides[0]) });
  });
  it('changes one thing each, as its line says', () => {
    const grease = special('grease');
    drop(grease, 0);
    expect(me(grease).grease).toBe(2);

    const prizes = special('prizes');
    stack(prizes, 2);
    expect(me(prizes).prizes).toBe(1);
    expect(sw.toPrize({ streak: 3, special: 'prizes' })).toEqual({ has: 1, need: 3 });

    const giants = special('giants');
    const seen: string[] = [me(giants).cur.k];
    for (let i = 0; i < 20; i += 1) {
      drop(giants, 0);
      seen.push(me(giants).cur.k);
    }
    expect(seen.flatMap((k, i) => (k === 'burger' ? [i + 1] : []))).toEqual([10, 20]);

    const foods = (what: sw.Special): string[] => {
      const s = special(what);
      stack(s, 30);
      return [...new Set(me(s).stack.slice(1).map((l) => l.k))].sort();
    };
    expect(foods('thin')).toEqual(['cheese', 'egg', 'lettuce', 'tomato']);
    expect(foods('tall')).toEqual(['chicken', 'fries', 'steak', 'sticks']);

    const [plain, lunch] = [special(null), special('lunch')];
    expect(sw.speedFor(lunch, me(lunch))).toBeGreaterThan(sw.speedFor(plain, me(plain)) * 1.2);

    const steady = special('steady');
    me(steady).streak = 20;
    expect(sw.cleanFor(me(steady))).toBe(sw.T.clean);

    const grip = (s: sw.State): number => me(s).stack[0]?.body?.getFixtureList()?.getFriction() ?? 0;
    expect(grip(special('slick'))).toBeLessThan(grip(plain) * 0.6);
  });
  it.each([null, ...NAMES])('leaves a run worth about what it is on any other day, so the best still means something: %s', async (what) => {
    let sum = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      await breathe();
      const s = sw.start((seed * 2654435761) >>> 0, 3, true, what);
      while (!sw.over(s)) sw.step(s);
      sum += sw.count(s.sides[0]) + sw.count(s.sides[1]);
    }
    const layers = sum / 24;
    expect(layers, `${layers} layers`).toBeGreaterThan(10);
    expect(layers, `${layers} layers`).toBeLessThan(21);
  }, 60_000);
  it('says itself in a few words', () => {
    for (const { name, line } of Object.values(sw.SPECIALS)) {
      expect(name.length, name).toBeLessThanOrEqual(13);
      expect(line.split(' ').length, line).toBeLessThanOrEqual(9);
    }
  });
});

describe('the phone and the server', () => {
  it('always come to the same sandwich', () => {
    for (const [seed, rung, sloppy] of [[3, 0, 4], [1234567, 2, 1], [0xfffffffe, 6, 6], [99, 4, 0]] as const) {
      const { log, state } = sw.botRun(seed, rung, sloppy);
      const sent = runs.readLog(sw.RULES, JSON.parse(JSON.stringify(log)));
      expect(sent).not.toBeNull();
      const again = runs.replay(sw.RULES, seed, sent as runs.Log, undefined, { rung });
      expect(again.finished).toBe(true);
      const shape = (s: sw.State): unknown => s.sides.map((side) => [sw.count(side), side.best, side.stack.map((l) => [l.k, l.x, l.y, l.a])]);
      expect(shape(again.state)).toEqual(shape(state));
      expect(again.score).toBe(sw.count(state.sides[0]));
    }
  });
  it('play the runs that were played before this change the same way', () => {
    // A change that moves these numbers scores old runs differently: raise RULES.version with it.
    expect([1, 2, 3, 4, 5, 6].map((seed) => sw.botRun(seed, seed, 3).state.sides.map(sw.count))).toMatchInlineSnapshot(`
      [
        [
          3,
          12,
        ],
        [
          17,
          14,
        ],
        [
          41,
          12,
        ],
        [
          8,
          12,
        ],
        [
          12,
          22,
        ],
        [
          6,
          12,
        ],
      ]
    `);
    expect(sw.RULES.version).toBe(1);
  });
  it('never ask the engine for a sine: planck is patched to work its own out', () => {
    // Without the patch the two would agree here, in one engine, and part on a phone with another.
    for (const file of ['planck.mjs', 'planck.js']) expect(read(`packages/sandwich/node_modules/planck/dist/${file}`), file).not.toMatch(/= Math\.(sin|cos|atan2);/);
    expect(read('packages/sandwich/src/index.ts').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')).not.toMatch(/Math\.(sin|cos|tan|atan2?|pow|hypot|exp|log|random)\b|Date\./);
    const { Rot } = createRequire(new URL('packages/sandwich/package.json', ROOT))('planck') as { Rot: { neo: (a: number) => { s: number; c: number } } };
    for (let a = -50; a < 50; a += 0.0137) {
      const { s, c } = Rot.neo(a);
      expect(abs(s - Math.sin(a)) + abs(c - Math.cos(a))).toBeLessThan(1e-12);
    }
  });
  it('have the patch wherever the packages are installed', () => {
    expect((JSON.parse(read('package.json')) as { pnpm: { patchedDependencies: Record<string, string> } }).pnpm.patchedDependencies['planck@1.4.2']).toBe('patches/planck@1.4.2.patch');
    for (const app of ['api', 'web']) {
      const file = read(`apps/${app}/Dockerfile`);
      const [copied, installed] = [file.indexOf('COPY patches'), file.indexOf('pnpm install')];
      expect(copied, app).toBeGreaterThan(-1);
      expect(copied, app).toBeLessThan(installed);
    }
  });
  it('take only touches that exist, and no more than hands can make', () => {
    for (const ok of [[0], [1], [2, 0], [2, 2]]) expect(sw.RULES.isTouch(ok)).toBe(true);
    for (const bad of [[], [0, 1], [1, 1], [2], [2, 3], [2, -1], [3], [2, 0, 0]]) expect(sw.RULES.isTouch(bad), JSON.stringify(bad)).toBe(false);
    expect(sw.botRun(8, 0, 0).log.length).toBeLessThan(sw.RULES.maxTouches);
  });
});
