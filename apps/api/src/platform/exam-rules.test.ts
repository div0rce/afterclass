// Eyes Down's rules (docs/EYES_DOWN.md), on the pure machine in @quad/core: what a look costs, what each
// thing to cheat with does, what a friend in front is worth, how a paper is marked, and that the phone
// and the server always agree.
import { describe, expect, it } from 'vitest';
import { exam, runs } from '@quad/core';

const { DO } = exam;
const [CALC, SHEET, PHONE] = [0, 1, 2] as const;
const S = runs.TPS;

/** An exam just begun, its clock running and nobody in the room but these. Null: the people it comes with. */
function sit(no: number, watchers: exam.Watcher[] | null = [], seed = 5): exam.State {
  const s = exam.start(seed);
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
/** Somebody who looks at one thing and does not stop. */
const eyes = (kind: exam.WatcherKind, over: Partial<exam.Watcher> = {}): exam.Watcher => {
  const at = kind === 'prof' ? { x: 400, y: 70 } : kind === 'ta' ? { x: 400, y: 430 } : { x: 200, y: 640 };
  const d = Math.hypot(exam.ME.x - at.x, exam.ME.y - at.y);
  return { id: 1, kind, ...at, dx: (exam.ME.x - at.x) / d, dy: (exam.ME.y - at.y) / d, tx: exam.ME.x, ty: exam.ME.y, mode: 'look', hold: 1e9, lane: 0, way: 1, ...over };
};
const run = (s: exam.State, ticks: number): exam.State => {
  for (let i = 0; i < ticks; i += 1) exam.step(s);
  return s;
};
const wrongOf = (s: exam.State): number => ((exam.current(s) as exam.Question).right + 1) % (exam.current(s) as exam.Question).choices.length;
const answer = (s: exam.State, right: boolean): void => {
  s.pen = 0;
  expect(exam.touch(s, [DO.answer, right ? (exam.current(s) as exam.Question).right : wrongOf(s)])).toBe(true);
};

describe('being looked at', () => {
  it('always raises suspicion with something out, and never does outside a cone or with empty hands', () => {
    // Two thousand ticks of each exam, with its own people doing whatever they happen to do.
    for (const no of [1, 2, 3, 4]) {
      const s = sit(no, null, 31 * no);
      const { items } = exam.levelOf(s);
      const seen = { in: 0, out: 0, empty: 0 };
      for (let i = 0; i < 2000; i += 1) {
        Object.assign(s, { marks: [], suspicion: 300 });
        const item = exam.ITEMS.indexOf(items[Math.trunc(i / 120) % items.length] as exam.Item);
        exam.touch(s, [Math.trunc(i / 40) % 3 === 0 ? DO.hide : DO.use, item]);
        const out = exam.anyOut(s);
        exam.step(s);
        if (!out) expect(s.suspicion).toBe(300 - exam.COOL);
        else if (exam.watched(s)) expect(s.suspicion).toBeGreaterThan(300);
        else expect(s.suspicion).toBe(300);
        seen[!out ? 'empty' : exam.watched(s) ? 'in' : 'out'] += 1;
      }
      for (const n of Object.values(seen)) expect(n).toBeGreaterThan(20);
    }
  });

  it('comes from everybody: the professor, a TA and the one beside you', () => {
    for (const kind of ['prof', 'ta', 'snitch'] as const) {
      const s = sit(2, [eyes(kind)]);
      s.stand = 0;
      exam.touch(s, [DO.use, SHEET]);
      exam.step(s);
      expect(s.suspicion, kind).toBe(exam.HEAT.sheet);
      // Turned away, or on their own paper, they see nothing.
      const off = sit(2, [eyes(kind, kind === 'snitch' ? { mode: 'stir' } : { mode: 'away' })]);
      exam.touch(off, [DO.use, SHEET]);
      expect(exam.sees(off, off.watchers[0] as exam.Watcher)).toBe(false);
    }
  });

  it('goes only as far and as wide as the cone that is drawn', () => {
    const s = sit(2);
    expect(exam.SIGHT).toEqual({ prof: { far: 760, cos: 0.986 }, ta: { far: 270, cos: 0.906 }, snitch: { far: 260, cos: 0.94 } });
    expect(exam.sees(s, eyes('ta', { x: 400, y: 369, dx: 0, dy: 1 }))).toBe(false);
    expect(exam.sees(s, eyes('ta', { x: 400, y: 371, dx: 0, dy: 1 }))).toBe(true);
    const aside = (cos: number): exam.Watcher => eyes('prof', { dx: Math.sqrt(1 - cos * cos), dy: cos });
    expect(exam.sees(s, aside(0.987))).toBe(true);
    expect(exam.sees(s, aside(0.985))).toBe(false);
  });

  it('wears off while nothing is out, and not while something is', () => {
    const s = sit(1);
    s.suspicion = 500;
    exam.touch(s, [DO.use, CALC]);
    run(s, 10);
    expect(s.suspicion).toBe(500);
    exam.touch(s, [DO.hide, CALC]);
    run(s, 10);
    expect(s.suspicion).toBe(500 - 10 * exam.COOL);
    run(s, 1000);
    expect(s.suspicion).toBe(0);
  });

  it('takes the paper when suspicion is full, and says who did it', () => {
    const s = sit(2, [eyes('ta', { hold: 1e9 })]);
    s.grades = [exam.gradeOf(10)];
    exam.touch(s, [DO.use, SHEET]);
    run(s, Math.ceil(exam.FULL / exam.HEAT.sheet));
    expect(s).toMatchObject({ phase: 'caught', by: 'ta', suspicion: exam.FULL });
    expect(exam.touch(s, [DO.answer, 0])).toBe(false);
    run(s, exam.CAUGHT);
    expect(s.phase).toBe('over');
    // The exams before it still count.
    expect(exam.RULES.score(s)).toBe(100);
  });
});

describe('what there is to cheat with', () => {
  it('is a new thing in every exam', () => {
    expect(exam.LEVELS.map((l) => [l.id, l.items])).toEqual([['quiz', ['calc']], ['midterm', ['sheet']], ['second', ['calc', 'sheet']], ['final', ['phone']]]);
    expect([exam.EXAMS, exam.QUESTIONS, exam.EXAM / S]).toEqual([4, 10, 75]);
    for (const l of exam.LEVELS) expect(l.needs).toHaveLength(exam.QUESTIONS);
    const quiz = sit(1);
    expect(exam.touch(quiz, [DO.use, SHEET])).toBe(false);
    expect(exam.touch(quiz, [DO.use, PHONE])).toBe(false);
  });

  it('answers while it is held, and keeps what it got when it is let go', () => {
    const s = sit(1);
    exam.touch(s, [DO.use, CALC]);
    run(s, 2 * S);
    exam.touch(s, [DO.hide, CALC]);
    run(s, 50);
    expect(exam.filled(s)).toBe(0.5);
    exam.touch(s, [DO.use, CALC]);
    run(s, exam.FILL.calc - 2 * S);
    expect(s.marks).toEqual(['cheat']);
    expect([exam.FILL.calc, exam.FILL.sheet].map((t) => t / S)).toEqual([4, 2.6]);
  });

  it('lets a calculator be seen for a second, and not for long', () => {
    const s = sit(1, [eyes('ta')]);
    exam.touch(s, [DO.use, CALC]);
    run(s, exam.LONG_LOOK);
    const short = s.suspicion;
    expect(short).toBe(exam.LONG_LOOK * exam.HEAT.calc);
    // Down and up again under the same look is the same look.
    exam.touch(s, [DO.hide, CALC]);
    exam.step(s);
    exam.touch(s, [DO.use, CALC]);
    run(s, 10);
    expect(s.suspicion).toBe(short - exam.COOL + 10 * exam.HEAT.calcLong);
  });

  it('keeps a cheat sheet in sight for a moment after it is let go', () => {
    const s = sit(2, [eyes('ta')]);
    exam.touch(s, [DO.use, SHEET]);
    exam.step(s);
    exam.touch(s, [DO.hide, SHEET]);
    run(s, exam.TUCK);
    expect(s.suspicion).toBe((1 + exam.TUCK) * exam.HEAT.sheet);
    exam.step(s);
    expect(s.suspicion).toBe((1 + exam.TUCK) * exam.HEAT.sheet - exam.COOL);
  });

  it('doubles the suspicion with two things out at once, and answers a question that wants both', () => {
    const s = sit(3, [eyes('ta')]);
    exam.touch(s, [DO.use, CALC]);
    exam.touch(s, [DO.use, SHEET]);
    exam.step(s);
    expect(s.suspicion).toBe(2 * (exam.HEAT.calc + exam.HEAT.sheet));

    const quiet = sit(3);
    quiet.marks = ['right', 'right'];
    expect(exam.current(quiet)?.needs).toBe('both');
    exam.touch(quiet, [DO.use, CALC]);
    run(quiet, exam.FILL.calc);
    expect(quiet.marks).toHaveLength(2);
    expect(exam.wants(quiet)).toEqual({ calc: 0, sheet: exam.FILL.sheet / 2 });
    exam.touch(quiet, [DO.use, SHEET]);
    run(quiet, exam.FILL.sheet / 2);
    expect(quiet.marks).toEqual(['right', 'right', 'cheat']);
  });

  it('gets a picture of two answers from a phone lined up and held still for two seconds', () => {
    const s = sit(4);
    expect([exam.PHOTO / S, exam.PER_PHOTO]).toEqual([2, 2]);
    exam.touch(s, [DO.use, PHONE]);
    run(s, 300);
    expect(s.marks).toEqual([]); // out, and lined up with nothing
    const first = { ...s.spot };
    exam.touch(s, [DO.aim, first.x, first.y]);
    run(s, exam.PHOTO);
    exam.touch(s, [DO.aim, first.x + exam.STILL + 1, first.y]); // a shake: start over
    run(s, exam.PHOTO);
    expect(s.marks).toEqual([]);
    exam.step(s);
    expect(s.marks).toEqual(['cheat', 'cheat']);
    // And the next one has to be lined up again.
    expect(exam.linedUp(s)).toBe(false);
  });

  it('cannot have the phone seen at all', () => {
    const s = sit(4, [eyes('ta', { x: 399 })]);
    s.friends = [];
    exam.touch(s, [DO.use, PHONE]);
    run(s, S / 2);
    expect(s.phase).toBe('caught');
  });
});

describe('a friend in front', () => {
  it('stands in the way of one side for three seconds, twice', () => {
    const s = sit(4, [eyes('prof')]);
    const prof = s.watchers[0] as exam.Watcher;
    expect(exam.sees(s, prof)).toBe(true);
    expect(exam.touch(s, [DO.ask, 1])).toBe(true);
    expect(exam.sees(s, prof)).toBe(false);
    expect(exam.touch(s, [DO.ask, 1])).toBe(false); // already there
    run(s, exam.BLOCK);
    expect(exam.BLOCK / S).toBe(3);
    expect(exam.sees(s, prof)).toBe(true);
    expect(exam.touch(s, [DO.ask, 1])).toBe(true);
    run(s, exam.BLOCK);
    expect(exam.touch(s, [DO.ask, 1])).toBe(false);
    expect(s.friends.map((f) => f.left)).toEqual([2, 0, 2]);
  });

  it('only blocks the side they lean to, and never the one beside you', () => {
    const s = sit(4);
    exam.touch(s, [DO.ask, 0]);
    expect([150, 400, 650].map((x) => exam.sees(s, eyes('prof', { x, dx: (400 - x) / Math.hypot(400 - x, 570), dy: 570 / Math.hypot(400 - x, 570) })))).toEqual([false, true, true]);
    exam.touch(s, [DO.ask, 1]);
    expect(exam.sees(s, eyes('snitch'))).toBe(true);
  });

  it('gets the professor on their feet when two move at once', () => {
    const s = sit(4, [eyes('prof', { dx: 1, dy: 0, mode: 'away' })]);
    exam.touch(s, [DO.ask, 1]);
    expect(s.stand).toBe(0);
    exam.touch(s, [DO.ask, 2]);
    expect(s.stand).toBe(exam.STAND);
    run(s, 2 * S);
    expect(exam.sees(s, s.watchers[0] as exam.Watcher)).toBe(true); // over everybody's head
    run(s, exam.STAND);
    expect(s.stand).toBe(0);
  });

  it('is there in the final only', () => {
    expect([1, 2, 3, 4].map((n) => sit(n).friends.length)).toEqual([0, 0, 0, 3]);
  });
});

describe('the paper', () => {
  it('can be answered honestly, one at a time, and a wrong one stays wrong', () => {
    const s = sit(1);
    answer(s, true);
    expect(exam.touch(s, [DO.answer, 0])).toBe(false); // still writing
    run(s, exam.WRITE);
    answer(s, false);
    expect(s.marks).toEqual(['right', 'wrong']);
    expect(exam.touch(s, [DO.answer, 7])).toBe(false);
  });

  it('has more wrong choices the more of the last one was cheated', () => {
    expect([0, 1, 3, 5, 8, 10].map(exam.choicesAfter)).toEqual([4, 4, 5, 6, 7, 8]);
    const next = (marks: exam.Mark[]): exam.State => {
      const s = sit(1);
      s.marks = marks;
      s.phase = 'graded';
      s.wait = 1;
      exam.step(s);
      return s;
    };
    for (const q of next(Array<exam.Mark>(10).fill('right')).questions) expect(q.choices).toHaveLength(4);
    for (const q of next(Array<exam.Mark>(10).fill('cheat')).questions) expect(q.choices).toHaveLength(8);
  });

  it('is handed in when it is full, or at the bell', () => {
    const s = sit(1);
    for (let i = 0; i < 10; i += 1) answer(s, i > 1);
    exam.step(s);
    expect(s).toMatchObject({ phase: 'graded', grades: [{ letter: 'B', points: 300 }] });
    const late = sit(1);
    answer(late, true);
    run(late, exam.EXAM);
    expect(late).toMatchObject({ phase: 'graded', grades: [{ letter: 'F', points: 0 }] });
  });

  it('is marked out of ten, and the GPA is over all four exams', () => {
    expect([10, 9, 8, 7, 6, 5, 0].map((n) => [exam.gradeOf(n).letter, exam.gradeOf(n).points])).toEqual([['A', 400], ['A-', 370], ['B', 300], ['C', 200], ['D', 100], ['F', 0], ['F', 0]]);
    expect(exam.gpaOf([])).toBe(0);
    expect(exam.gpaOf([10, 9, 8, 7].map(exam.gradeOf))).toBe(317);
    expect([0, 5, 92, 317, 400].map(exam.gpaText)).toEqual(['0.00', '0.05', '0.92', '3.17', '4.00']);
  });

  it('moves on by itself, or with a tap once the mark has been seen', () => {
    const s = sit(1);
    for (let i = 0; i < 10; i += 1) answer(s, true);
    exam.step(s);
    expect(exam.touch(s, [DO.next])).toBe(false);
    run(s, exam.SEEN_GRADE);
    expect(exam.touch(s, [DO.next])).toBe(true);
    exam.step(s);
    expect(s).toMatchObject({ exam: 2, phase: 'ready' });
  });

  it('asks questions with one right answer, seven wrong ones, and none twice in a run', () => {
    for (const [ask, ...choices] of exam.FACTS) {
      expect(choices, ask).toHaveLength(8);
      expect(new Set(choices).size, ask).toBe(8);
      // What fits a phone: two lines of question, one of answer.
      expect(ask.length, ask).toBeLessThanOrEqual(50);
      for (const c of choices) expect(c.length, c).toBeLessThanOrEqual(14);
    }
    expect(new Set(exam.FACTS.map((f) => f[0])).size).toBe(exam.FACTS.length);
    for (let seed = 1; seed < 40; seed += 1) {
      const s = exam.start(seed * 7919);
      const asked: string[] = [];
      for (let no = 1; no <= 4; no += 1) {
        for (const q of s.questions) {
          asked.push(q.ask);
          expect(new Set(q.choices).size, q.ask).toBe(q.choices.length);
          expect(q.choices[q.right]).toBeDefined();
          const sum = /^(\d+)(²)? ([×−]) (\d+)(²)?(?: \+ (\d+))?$/.exec(q.ask);
          if (sum) {
            const [a, b, c] = [Number(sum[1]), Number(sum[4]), Number(sum[6] ?? 0)];
            expect(q.choices[q.right]?.replace(/,/g, '')).toBe(String(sum[2] ? a * a - b * b : a * b + c));
          }
        }
        s.phase = 'graded';
        s.wait = 1;
        exam.step(s);
      }
      const facts = asked.filter((a) => exam.FACTS.some((f) => f[0] === a));
      expect(new Set(facts).size).toBe(facts.length);
    }
  });
});

describe('a whole run', () => {
  it('is the same run on the server, touch for touch', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const { log, state } = exam.botRun(seed * 7919, 3 + (seed % 12), (seed % 7) / 100);
      const again = runs.replay(exam.RULES, seed * 7919, JSON.parse(JSON.stringify(log)) as runs.Log);
      expect(again.finished).toBe(true);
      expect(again.state, `seed ${seed}`).toEqual(state);
      expect(runs.readLog(exam.RULES, log)).not.toBeNull();
    }
  });

  it('knows a touch of this game from anything else', () => {
    for (const ok of [[0, 0], [1, 2], [2, 7], [3, 0, 100], [4], [5, 2]]) expect(exam.isTouch(ok), String(ok)).toBe(true);
    for (const no of [[], [0], [1, 3], [2, 8], [2, -1], [3, 0], [3, 101, 0], [4, 1], [5, 3], [6], [1, 0, 0]]) expect(exam.isTouch(no), String(no)).toBe(false);
  });

  it('fits what the server takes, however fast the thumb', () => {
    // The longest log there can be, at the widest each touch gets.
    const most = JSON.stringify({ log: Array.from({ length: exam.RULES.maxTouches }, (_, i) => (i < exam.EXAM ? [9999, 3, 100, 100] : [9999, 1, 0])) });
    expect(most.length).toBeLessThan(128 * 1024);
  });

  it('comes to these numbers', () => {
    // Pinned: a change here scores old runs differently, so it goes with a new RULES.version.
    expect(exam.RULES.version).toBe(1);
    expect([11, 222, 3333].map((seed) => {
      const { state } = exam.botRun(seed);
      return [state.grades.map((g) => g.letter).join(' '), exam.gpaOf(state.grades), state.cheated, state.by, state.at];
    })).toMatchInlineSnapshot(`
      [
        [
          "A- A- F A",
          285,
          32,
          null,
          8293,
        ],
        [
          "A A D A",
          325,
          36,
          null,
          7399,
        ],
        [
          "D A A D",
          250,
          32,
          null,
          9223,
        ],
      ]
    `);
  });

  it('is won by nerve: too slow is caught, too careful runs out of time, and nobody guesses their way through', () => {
    const over = (every: number, nerve: number): exam.State[] => Array.from({ length: 40 }, (_, i) => exam.botRun((i + 1) * 104729, every, nerve).state);
    const gpa = (list: exam.State[]): number => list.reduce((n, s) => n + exam.gpaOf(s.grades), 0) / list.length;
    const good = over(6, 0.03);
    const careful = over(6, 0.08);
    const slow = over(15, 0);
    expect(gpa(good)).toBeGreaterThan(260);
    expect(gpa(careful)).toBeLessThan(gpa(good) - 40);
    expect(gpa(slow)).toBeLessThan(gpa(good) - 80);
    expect(slow.filter((s) => s.by !== null).length).toBeGreaterThan(20);
    // Never cheating is a guess in four: an F.
    expect(gpa(over(1e9, 0))).toBe(0);
    expect(good.filter((s) => exam.gpaOf(s.grades) === 400).length).toBeLessThan(5);
  });
});
