// Eyes Down's rules (docs/EYES_DOWN.md), on the pure machine in @quad/core: what a dive is worth and when it is
// kept, what being seen costs, what each year's professor does, what the bookbag changes, and that the phone
// and the server always agree.
import { describe, expect, it } from 'vitest';
import { exam, runs } from '@quad/core';

const { DO } = exam;
const S = runs.TPS;

/** An exam just begun, its clock running and nobody in the room but these. Null: the people it comes with. */
function sit(no: number, watchers: exam.Watcher[] | null = [], kit: runs.Kit = {}, seed = 5): exam.State {
  const s = exam.start(seed, kit);
  for (let n = 1; n < no; n += 1) {
    s.phase = 'graded';
    s.wait = 1;
    exam.step(s);
  }
  s.wait = 1;
  exam.step(s);
  expect([s.exam, s.phase]).toEqual([no, 'write']);
  if (watchers) s.watchers = watchers;
  return s;
}
/** Somebody who looks at you and does not stop. */
const eyes = (kind: exam.WatcherKind, over: Partial<exam.Watcher> = {}): exam.Watcher => {
  const at = kind === 'prof' ? { x: 400, y: 70 } : kind === 'snitch' ? { x: 200, y: 640 } : { x: 400, y: 430 };
  const d = Math.hypot(exam.ME.x - at.x, exam.ME.y - at.y);
  return { id: 1, kind, ...at, dx: (exam.ME.x - at.x) / d, dy: (exam.ME.y - at.y) / d, tx: exam.ME.x, ty: exam.ME.y, mode: 'look', hold: 1e9, lane: 0, way: 1, sly: false, ...over };
};
const run = (s: exam.State, ticks: number): exam.State => {
  for (let i = 0; i < ticks; i += 1) exam.step(s);
  return s;
};
/** Film with the phone held exactly on the line, for so many ticks. */
const film = (s: exam.State, ticks: number): void => {
  for (let i = 0; i < ticks; i += 1) {
    s.aim = s.line;
    exam.step(s);
  }
};
const said = (s: exam.State): string[] => s.fx.map((e) => e.t);
const open = (s: exam.State, side: 0 | 1, hold: number): void => {
  s.arms[side] = { open: true, hold };
};

describe('a dive', () => {
  it('is one at a time, and letting go always ends it', () => {
    const s = sit(3);
    expect(exam.touch(s, [DO.peek, 0])).toBe(true);
    for (const other of [[DO.peek, 1], [DO.film], [DO.note], [DO.answer, 0], [DO.cover, 0], [DO.take]]) expect(exam.touch(s, other), String(other)).toBe(false);
    expect(exam.touch(s, [DO.up])).toBe(true);
    expect(s.act).toBe('none');
    expect(exam.touch(s, [DO.up])).toBe(false);
  });

  it('a peek pays when it is let go with the arm away, and double when dead on', () => {
    const { open: ticks } = exam.YEAR[0] as (typeof exam.YEAR)[number];
    const peek = (hold: number, held = exam.LEAN): exam.State => {
      const s = sit(1);
      exam.touch(s, [DO.peek, 1]);
      run(s, held);
      open(s, 1, hold);
      exam.touch(s, [DO.up]);
      return s;
    };
    expect([peek(ticks).points, peek(Math.round(ticks / 2)).points, peek(2).points]).toEqual([exam.PEEK, exam.CLEAN, exam.PEEK]);
    expect(said(peek(Math.round(ticks / 2))).at(-1)).toBe('clean');
    // Too quick to have leaned over, and nothing is read.
    expect(peek(ticks, 2).points).toBe(0);
    const covered = sit(1);
    exam.touch(covered, [DO.peek, 1]);
    run(covered, exam.LEAN);
    covered.arms[1] = { open: false, hold: 30 };
    exam.touch(covered, [DO.up]);
    expect([covered.points, said(covered).at(-1)]).toEqual([0, 'missed']);
  });

  it('a neighbor who was read from covers up for a while', () => {
    const s = sit(1);
    exam.touch(s, [DO.peek, 0]);
    run(s, exam.LEAN);
    open(s, 0, 11);
    exam.touch(s, [DO.up]);
    expect(s.arms[0].open).toBe(false);
    expect(s.arms[0].hold).toBeGreaterThanOrEqual(70);
  });

  it('a film is worth more every shot, and nothing until the phone is down', () => {
    const s = sit(2);
    exam.touch(s, [DO.film]);
    film(s, 3 * exam.SHOT);
    expect([s.shots, s.pot, s.points]).toEqual([3, 1 + 2 + 3, 0]);
    exam.touch(s, [DO.up]);
    expect([s.points, s.pot, s.cheated]).toEqual([6, 0, 6]);
    expect(exam.touch(s, [DO.film])).toBe(false); // it has to go away first
    run(s, exam.REST);
    expect(exam.touch(s, [DO.film])).toBe(true);
    expect([0, 1, 2, 3, 4, 9].map(exam.shotWorth)).toEqual([1, 2, 3, 4, 5, 5]);
  });

  it('a film off the line gets nothing', () => {
    const s = sit(2);
    exam.touch(s, [DO.film]);
    for (let i = 0; i < 100; i += 1) {
      s.aim = s.line + exam.NEAR + 3;
      exam.step(s);
    }
    expect([s.film, s.pot]).toEqual([0, 0]);
  });

  it('the last eight seconds pay double', () => {
    const s = sit(1);
    s.t = exam.paperOf(s).ticks - exam.RUSH - 1;
    expect(exam.rushing(s)).toBe(false);
    exam.step(s);
    expect([exam.rushing(s), said(s).at(-1)]).toEqual([true, 'rush']);
    exam.touch(s, [DO.answer, s.question.right]);
    expect(s.points).toBe(2 * exam.HONEST);
  });

  it('the bell keeps what a hand still has', () => {
    const s = sit(2);
    exam.touch(s, [DO.film]);
    film(s, exam.SHOT);
    s.t = exam.paperOf(s).ticks - 1;
    exam.step(s);
    expect([s.phase, s.act]).toEqual(['graded', 'none']);
    expect(s.points).toBe(2); // one shot, in the rush
  });
});

describe('being seen', () => {
  it('costs something only while a thumb is down or a note lies there, and wears off with eyes up', () => {
    for (const no of [1, 2, 3]) {
      const s = sit(no, null, {}, 31 * no);
      const seen = { in: 0, out: 0, up: 0 };
      for (let i = 0; i < 700; i += 1) {
        Object.assign(s, { suspicion: 300, t: 10, arms: [{ open: false, hold: 99 }, { open: false, hold: 99 }] });
        if (Math.trunc(i / 40) % 3 === 0) exam.touch(s, [DO.up]);
        else exam.touch(s, [DO.peek, 0]);
        const down = s.act !== 'none';
        exam.step(s);
        if (!down) expect(s.suspicion).toBe(300 - exam.COOL);
        else expect(s.suspicion).toBe(exam.watched(s) ? 300 + exam.HEAT.peek : 300);
        seen[!down ? 'up' : exam.watched(s) ? 'in' : 'out'] += 1;
      }
      for (const n of Object.values(seen)) expect(n).toBeGreaterThan(20);
    }
  });

  it('loses what the dive was worth, unless the hand was quick', () => {
    for (const [late, kept] of [[exam.GRACE, 1], [exam.GRACE + 1, 0]] as const) {
      const s = sit(2);
      exam.touch(s, [DO.film]);
      film(s, exam.SHOT);
      s.watchers = [eyes('ta')];
      run(s, late);
      exam.touch(s, [DO.up]);
      expect(s.points, `${late} ticks`).toBe(kept);
      expect(said(s).at(-1)).toBe(kept ? 'film' : 'lost');
    }
  });

  it('goes only as far and as wide as the cone that is drawn', () => {
    const s = sit(1);
    expect(exam.sees(s, eyes('ta', { x: 400, y: 369, dx: 0, dy: 1 }))).toBe(false);
    expect(exam.sees(s, eyes('ta', { x: 400, y: 371, dx: 0, dy: 1 }))).toBe(true);
    const aside = (cos: number): exam.Watcher => eyes('prof', { dx: Math.sqrt(1 - cos * cos), dy: cos });
    expect(exam.sees(s, aside(exam.SIGHT.prof.cos + 0.001))).toBe(true);
    expect(exam.sees(s, aside(exam.SIGHT.prof.cos - 0.001))).toBe(false);
    expect(exam.sees(s, eyes('snitch', { mode: 'stir' }))).toBe(false);
  });

  it('falls as a shadow on the desk first, which is all a player in a dive can see', () => {
    expect(exam.shadow(sit(1))).toBe(0);
    expect(exam.shadow(sit(1, [eyes('snitch', { mode: 'stir' })]))).toBe(1);
    expect(exam.shadow(sit(1, [eyes('snitch')]))).toBe(2);
    // And nobody beside you looks up without it, in any year.
    for (const year of [0, 1, 2, 3]) {
      const s = sit(3, null, { year }, 77 + year);
      let before = 1;
      let looks = 0;
      for (let i = 0; i < 1100; i += 1) {
        const was = s.watchers.map((w) => w.mode);
        exam.step(s);
        if (s.phase !== 'write') break;
        s.watchers.forEach((w, n) => {
          if (w.kind !== 'snitch' || w.mode !== 'look' || was[n] === 'look') return;
          looks += 1;
          expect(before, `year ${year}, tick ${s.t}`).toBeGreaterThan(0);
        });
        before = exam.shadow(s);
      }
      expect(looks).toBeGreaterThan(0);
    }
  });
});

describe('the straight face', () => {
  const faced = (kit: runs.Kit = {}): exam.State => {
    const s = sit(1, [eyes('ta')], kit);
    exam.touch(s, [DO.peek, 0]);
    run(s, Math.ceil(exam.FULL / exam.HEAT.peek));
    return s;
  };

  it('is what full suspicion brings, and says who came', () => {
    const s = faced();
    expect(s).toMatchObject({ phase: 'face', by: 'ta', saw: 'peek', act: 'none', faces: 1 });
    expect(exam.touch(s, [DO.peek, 0])).toBe(false);
    expect(exam.touch(s, [DO.lean, 80])).toBe(true);
  });

  it('kept, sends them off and pays; dropped, takes the paper', () => {
    const kept = faced();
    while (kept.phase === 'face') {
      kept.slip = 0;
      exam.step(kept);
    }
    expect(kept).toMatchObject({ phase: 'write', by: null, points: exam.NERVE });
    expect(kept.suspicion).toBeLessThan(exam.FULL / 2);
    expect(exam.watched(kept)).toBe(false);

    const dropped = faced();
    dropped.grades = [exam.gradeOf(26, 26)];
    while (dropped.phase === 'face') exam.step(dropped); // no thumb on it at all
    expect(dropped).toMatchObject({ phase: 'caught', by: 'ta' });
    run(dropped, exam.CAUGHT);
    expect(dropped.phase).toBe('over');
    expect(exam.RULES.score(dropped)).toBe(133); // the papers before it still count
  });

  it('works twice a paper, and not a third time', () => {
    const s = faced();
    for (let n = 1; n <= exam.FACES; n += 1) {
      expect(s).toMatchObject({ phase: 'face', faces: n });
      while (s.phase === 'face') {
        s.slip = 0;
        exam.step(s);
      }
      s.suspicion = exam.FULL + exam.COOL;
      exam.step(s);
    }
    expect(s.phase).toBe('caught');
  });

  it('is easier with a poker face', () => {
    const pulls = (poker: number): number => {
      const s = faced({ poker });
      let most = 0;
      for (let i = 0; i < 100; i += 1) {
        s.slip = 0;
        exam.step(s);
        most = Math.max(most, Math.abs(s.pull));
      }
      return most;
    };
    expect(pulls(1)).toBeLessThan(pulls(0) * 0.9);
    expect(pulls(2)).toBeLessThan(pulls(1) * 0.9);
  });
});

describe('a note', () => {
  const thrown = (x: number, y: number, watchers: exam.Watcher[] = []): exam.State => {
    const s = sit(3, watchers);
    exam.touch(s, [DO.note]);
    s.shake = { x: 0, y: 0 };
    exam.touch(s, [DO.toss, x, y]);
    return s;
  };
  const friend = exam.SEATS[1];

  it('comes back with an answer, which has to be picked up', () => {
    const s = thrown(friend.x + 30, friend.y);
    run(s, exam.FLIGHT);
    expect(s.friends[1]?.busy).toBeGreaterThan(0);
    run(s, exam.WRITING + exam.FLIGHT - 1); // thrown back the tick it is written
    expect(s.mail).toBe(exam.MAIL);
    expect(s.points).toBe(0);
    expect(exam.touch(s, [DO.take])).toBe(true);
    expect([s.points, s.mail]).toEqual([exam.NOTE, 0]);
    expect(exam.touch(s, [DO.note])).toBe(false); // that is enough for now
    run(s, exam.ENOUGH);
    expect(exam.touch(s, [DO.note])).toBe(true);
  });

  it('left on the desk is seen, and is gone after five seconds', () => {
    const s = thrown(friend.x, friend.y);
    run(s, exam.FLIGHT + exam.WRITING + exam.FLIGHT);
    s.watchers = [eyes('ta')];
    run(s, 10);
    expect(s.suspicion).toBe(10 * exam.HEAT.mail);
    run(s, exam.MAIL);
    expect(exam.touch(s, [DO.take])).toBe(false);
  });

  it('on the floor makes a noise, and into a look is taken', () => {
    const floor = thrown(700, 300);
    run(floor, exam.FLIGHT);
    expect([said(floor).at(-1), floor.suspicion]).toEqual(['floor', exam.DROPPED - exam.COOL]);
    const seen = thrown(friend.x, friend.y, [eyes('prof')]);
    run(seen, exam.FLIGHT);
    expect([said(seen).at(-1), seen.suspicion, seen.saw]).toEqual(['lost', exam.SPOTTED - exam.COOL, 'note']);
  });

  it('shakes more the longer it is held', () => {
    const s = sit(3);
    exam.touch(s, [DO.note]);
    let early = 0;
    let late = 0;
    for (let i = 0; i < 120; i += 1) {
      exam.step(s);
      const far = Math.max(Math.abs(s.shake.x), Math.abs(s.shake.y));
      if (i < 8) early = Math.max(early, far);
      else late = Math.max(late, far);
    }
    expect(early).toBeLessThan(10);
    expect(late).toBeGreaterThan(25);
    expect(late).toBeLessThanOrEqual(exam.SHAKE);
  });
});

describe('the bookbag', () => {
  it('reads a kit safely, whatever is in it', () => {
    expect(exam.bagOf({ year: 99, lens: -1, cover: 1.5, cough: 2, hat: 4 })).toEqual({ year: 3, lens: 0, cover: 0, cough: 2, poker: 0 });
  });

  it('has a camera that is quicker every level', () => {
    expect([0, 1, 2, 3].map((lens) => exam.shotTicks(sit(2, [], { lens })))).toEqual([26, 23, 20, 17]);
  });

  it('has friends who block a side for three seconds, as often as they were asked to', () => {
    const s = sit(1, [eyes('prof')], { cover: 1 });
    const prof = s.watchers[0] as exam.Watcher;
    expect(exam.sees(s, prof)).toBe(true);
    expect(exam.touch(s, [DO.cover, 1])).toBe(true);
    expect(exam.sees(s, prof)).toBe(false);
    expect(exam.sees(s, eyes('snitch'))).toBe(true); // never the one beside you
    run(s, exam.BLOCK);
    expect(exam.sees(s, prof)).toBe(true);
    expect(exam.touch(s, [DO.cover, 1])).toBe(false);
    expect(exam.touch(sit(1), [DO.cover, 1])).toBe(false);
    // Two at once, and the professor sees over everybody.
    const two = sit(1, [eyes('prof')], { cover: 1 });
    exam.touch(two, [DO.cover, 1]);
    exam.touch(two, [DO.cover, 2]);
    expect(two.stand).toBe(exam.STAND);
    expect(exam.sees(two, two.watchers[0] as exam.Watcher)).toBe(true);
  });

  it('has a cough that turns every head but yours, and works in a dive', () => {
    const s = sit(1, [eyes('prof'), eyes('snitch')], { cough: 1 });
    exam.touch(s, [DO.peek, 0]);
    expect(exam.touch(s, [DO.cough])).toBe(true);
    run(s, exam.FUSS - 1);
    expect([s.suspicion, exam.watched(s)]).toEqual([0, false]);
    run(s, 2);
    expect(exam.watched(s)).toBe(true);
    expect(exam.touch(s, [DO.cough])).toBe(false);
  });

  it('pays more in a harder year, and something for a zero', () => {
    const grades = [exam.gradeOf(26, 26), exam.gradeOf(26, 26), exam.gradeOf(26, 26)];
    expect([0, 1, 2, 3].map((year) => exam.creditsOf({ grades, bag: exam.bagOf({ year }) }))).toEqual([44, 57, 70, 84]);
    expect(exam.creditsOf({ grades: [], bag: exam.bagOf({}) })).toBe(exam.SHOWED_UP);
    expect(exam.RULES.shop?.items).toBe(exam.GEAR);
  });

  it('makes today\'s exam the same for everybody, with nothing of their own in it', () => {
    for (const seed of [1, 2, 3, 999]) expect(exam.start(seed).bag).toEqual({ year: 1 + (seed % 3), lens: 0, cover: 1, cough: 1, poker: 0 });
  });
});

describe('the four years', () => {
  it('each bring more to cheat with or a professor of their own', () => {
    expect([1, 2, 3].map((no) => exam.cheatsOf(sit(no)))).toEqual([['peek'], ['peek', 'film'], ['peek', 'film', 'note']]);
    for (const year of [1, 2, 3]) expect(exam.cheatsOf(sit(1, [], { year }))).toEqual(['peek', 'film', 'note']);
    expect(exam.YEAR.map((y) => y.quirk)).toEqual(['plain', 'double', 'ear', 'news']);
    expect(exam.touch(sit(1), [DO.film])).toBe(false);
  });

  it('junior year has somebody who hears a shutter, and sees nothing', () => {
    const s = sit(1, null, { year: 2 });
    expect(s.watchers.some((w) => w.kind === 'ear')).toBe(true);
    const near = sit(1, [eyes('ear')], { year: 2 });
    exam.touch(near, [DO.film]);
    film(near, exam.SHOT - 1);
    expect(near.suspicion).toBe(0);
    film(near, 1);
    expect(near.suspicion).toBe(exam.HEARD);
    const far = sit(1, [eyes('ear', { y: 300 })], { year: 2 });
    exam.touch(far, [DO.film]);
    film(far, exam.SHOT);
    expect([far.shots, far.suspicion]).toEqual([1, 0]);
  });

  it('sophomore and senior professors come straight back round, and never without a stir', () => {
    for (const year of [1, 3]) {
      let sly = 0;
      for (let seed = 1; seed < 12; seed += 1) {
        const s = sit(3, null, { year }, seed * 7919);
        const prof = s.watchers[0] as exam.Watcher;
        for (let was = prof.mode; s.phase === 'write'; was = prof.mode) {
          const due = prof.sly;
          exam.step(s);
          if (was !== 'look' && prof.mode === 'look') expect(was).toBe('stir');
          if (was === 'stir' && prof.mode === 'look' && due) sly += 1;
        }
      }
      expect(sly, `year ${year}`).toBeGreaterThan(5);
    }
  });
});

describe('the paper', () => {
  it('can be answered honestly, which is dull, safe, and looks like work', () => {
    const s = sit(1, [eyes('prof')]);
    s.suspicion = 500;
    expect(exam.touch(s, [DO.answer, s.question.right])).toBe(true);
    expect([s.points, s.cheated, s.suspicion]).toEqual([exam.HONEST, 0, 500 - exam.CALM]);
    expect(exam.touch(s, [DO.answer, 0])).toBe(false); // still writing
    run(s, exam.WRITE);
    const wrong = (s.question.right + 1) % s.question.choices.length;
    expect(exam.touch(s, [DO.answer, wrong])).toBe(true);
    expect([s.points, s.pen]).toEqual([exam.HONEST, exam.CROSSED]);
  });

  it('is marked against what the year asks, and extra credit goes past a 4.00', () => {
    expect([0, 7, 13, 20, 24, 26, 28, 39].map((n) => [exam.gradeOf(n, 26).letter, exam.gradeOf(n, 26).points])).toEqual([
      ['F', 0], ['D', 107], ['C', 200], ['B', 307], ['B+', 369], ['A', 400], ['A+', 430], ['A+', 600],
    ]);
    expect([0, 1, 2, 3].map((year) => exam.targetOf(sit(1, [], { year })))).toEqual([26, 34, 34, 40]);
    expect(exam.gpaOf([exam.gradeOf(26, 26)])).toBe(133);
    expect([0, 5, 317, 400, 512].map(exam.gpaText)).toEqual(['0.00', '0.05', '3.17', '4.00', '5.12']);
  });

  it('moves on by itself, or with a tap once the mark has been seen', () => {
    const s = sit(1);
    run(s, exam.paperOf(s).ticks);
    expect(s.phase).toBe('graded');
    expect(exam.touch(s, [DO.next])).toBe(false);
    run(s, exam.SEEN_GRADE);
    expect(exam.touch(s, [DO.next])).toBe(true);
    exam.step(s);
    expect(s).toMatchObject({ exam: 2, phase: 'ready', points: 0, suspicion: 0 });
  });

  it('asks questions with one right answer, seven wrong ones, and none twice before all were asked', () => {
    for (const [ask, ...choices] of exam.FACTS) {
      expect(choices, ask).toHaveLength(8);
      expect(new Set(choices).size, ask).toBe(8);
      // What fits a phone: two lines of question, one of answer.
      expect(ask.length, ask).toBeLessThanOrEqual(50);
      for (const c of choices) expect(c.length, c).toBeLessThanOrEqual(14);
    }
    expect(new Set(exam.FACTS.map((f) => f[0])).size).toBe(exam.FACTS.length);
    for (let seed = 1; seed < 40; seed += 1) {
      const s = sit(1, [], {}, seed * 7919);
      const asked = new Set<string>();
      for (let i = 0; i < 30; i += 1) {
        const fact = exam.FACTS.find((f) => f[0] === s.question.ask) as readonly string[];
        expect([s.question.choices.length, new Set(s.question.choices).size, s.question.choices[s.question.right]]).toEqual([exam.CHOICES, exam.CHOICES, fact[1]]);
        asked.add(s.question.ask);
        s.pen = 0;
        exam.touch(s, [DO.answer, 0]);
      }
      expect(asked.size).toBe(30);
    }
  });
});

describe('a whole run', () => {
  const kits: readonly (runs.Kit | undefined)[] = [undefined, {}, { year: 1, lens: 1 }, { year: 2, cough: 2, cover: 1 }, { year: 3, lens: 3, cover: 2, cough: 2, poker: 2 }];

  it('is the same run on the server, touch for touch, with any kit', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const kit = kits[seed % kits.length];
      const { log, state } = exam.botRun(seed * 7919, kit, { every: 2 + (seed % 6), slow: 2 + (seed % 12), greed: 3 + (seed % 20) });
      const again = runs.replay(exam.RULES, seed * 7919, JSON.parse(JSON.stringify(log)) as runs.Log, exam.RULES.maxTicks, { kit });
      expect(again.finished).toBe(true);
      expect(again.state, `seed ${seed}`).toEqual(state);
      expect(runs.readLog(exam.RULES, log)).not.toBeNull();
    }
  });

  it('knows a touch of this game from anything else', () => {
    for (const ok of [[0], [1, 1], [2], [3, 100], [4], [5, 800, 700], [6], [7, 3], [8, 2], [9], [10, 0], [11]]) expect(exam.isTouch(ok), String(ok)).toBe(true);
    for (const no of [[], [0, 0], [1], [1, 2], [2, 1], [3, 101], [3, -1], [5, 801, 0], [5, 1], [7, 4], [8, 3], [10, 101], [12]]) expect(exam.isTouch(no), String(no)).toBe(false);
  });

  it('fits what the server takes, however fast the thumb', () => {
    const most = JSON.stringify({ log: Array.from({ length: exam.RULES.maxTouches }, () => [exam.RULES.maxTicks, 5, 800, 700]) });
    expect(most.length).toBeLessThan(128 * 1024);
  });

  it('comes to these numbers', () => {
    // Pinned: a change here scores old runs differently, so it goes with a new RULES.version.
    expect(exam.RULES.version).toBe(2);
    expect([11, 222, 3333].map((seed) => {
      const { state } = exam.botRun(seed, seed === 11 ? undefined : { year: seed % 4 });
      return [state.grades.map((g) => g.letter).join(' '), exam.gpaOf(state.grades), state.cheated, state.by, state.at];
    })).toMatchInlineSnapshot(`
      [
        [
          "A+ A+ A+",
          600,
          217,
          null,
          3183,
        ],
        [
          "A+ A+ A-",
          547,
          156,
          null,
          3183,
        ],
        [
          "A+ A C+",
          412,
          104,
          null,
          3183,
        ],
      ]
    `);
  });

  it('is won by cheating well: greed is caught, honesty is a C, and guessing fails', () => {
    const over = (habits: Partial<exam.Habits>, kit?: runs.Kit): exam.State[] => Array.from({ length: 40 }, (_, i) => exam.botRun((i + 1) * 104729, kit, habits).state);
    const gpa = (list: exam.State[]): number => list.reduce((n, s) => n + exam.gpaOf(s.grades), 0) / list.length;
    for (const year of [0, 1, 2, 3]) expect(gpa(over({}, { year })), `year ${year}`).toBeGreaterThan(380);
    const good = gpa(over({}));
    expect(good).toBeGreaterThan(380);
    expect(gpa(over({ honest: true, knows: 100 }))).toBeLessThan(good * 0.75);
    expect(gpa(over({ honest: true, knows: 0 }))).toBeLessThan(120);
    const greedy = over({ slow: 1e6, greed: 1e6 });
    expect(greedy.filter((s) => s.phase === 'over' && s.by !== null).length).toBeGreaterThan(30);
    // Minutes, not an evening.
    expect(Math.max(...over({}).map((s) => s.at)) / S).toBeLessThan(140);
  });
});
