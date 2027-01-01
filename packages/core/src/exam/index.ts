// @quad/core — Eyes Down (docs/EYES_DOWN.md): cheat four exams without getting caught. Pure rules, one
// tick at a time, played the same by the phone and the server (docs/RUNS.md). Every number that decides
// a run is in this file; the questions are in `questions.ts`.
//
// The room is 800 wide and 700 deep. The professor is at the front, y = 0; the player sits at ME, near
// the bottom, with somebody on each side and three classmates in front. Nobody here is a real person.
import { roll, TPS, type Dice, type Log, type RunRules, type Touch } from '../runs/index.js';
import { paper, shuffled, type Needs, type Question } from './questions.js';

export { gpaText } from '../platform/index.js';
export { FACTS, type Needs, type Question } from './questions.js';

export const WIDE = 800;
export const DEEP = 700;
export const ME = { x: 400, y: 640 } as const;

/** Exams in a run, questions on a paper, and how long there is for one. */
export const EXAMS = 4;
export const QUESTIONS = 10;
export const EXAM = 75 * TPS;
/** Before the clock starts, after the bell, and after the paper is taken. A mark can be tapped past once it has been seen. */
export const READY = 2 * TPS;
export const GRADED = 4 * TPS;
export const SEEN_GRADE = 1 * TPS;
export const CAUGHT = 2.5 * TPS;

export const ITEMS = ['calc', 'sheet', 'phone'] as const;
export type Item = (typeof ITEMS)[number];
export type ExamId = 'quiz' | 'midterm' | 'second' | 'final';

interface Level {
  readonly id: ExamId;
  readonly items: readonly Item[];
  readonly needs: readonly Needs[];
  /** TAs in the room, and how far one walks in a tick. */
  readonly tas: number;
  readonly pace: number;
  /** Out of 100: how often the professor's next look is at you, and how often it is at nobody. */
  readonly onYou: number;
  readonly away: number;
  /** How many of the two beside you look up, and the least and most ticks between two looks. */
  readonly snitches: number;
  readonly gap: readonly [number, number];
}

const C: Needs = 'calc';
const F: Needs = 'sheet';
const B: Needs = 'both';
/** What each exam brings (docs/EYES_DOWN.md §2). */
export const LEVELS: readonly Level[] = [
  { id: 'quiz', items: ['calc'], needs: [C, C, C, C, C, C, C, C, C, C], tas: 1, pace: 3, onYou: 30, away: 35, snitches: 1, gap: [7 * TPS, 12 * TPS] },
  { id: 'midterm', items: ['sheet'], needs: [F, F, F, F, F, F, F, F, F, F], tas: 1, pace: 3.6, onYou: 34, away: 26, snitches: 2, gap: [7 * TPS, 13 * TPS] },
  { id: 'second', items: ['calc', 'sheet'], needs: [C, F, B, C, B, F, C, B, F, B], tas: 2, pace: 3.6, onYou: 32, away: 26, snitches: 2, gap: [8 * TPS, 14 * TPS] },
  { id: 'final', items: ['phone'], needs: [F, B, F, F, B, F, F, B, F, F], tas: 2, pace: 4.2, onYou: 42, away: 14, snitches: 2, gap: [6 * TPS, 11 * TPS] },
];
export const levelOf = (s: Pick<State, 'exam'>): Level => LEVELS[s.exam - 1] as Level;

// ---- Cheating ----

/** Ticks an item has to be out to answer one question. A question that wants both takes half of each. */
export const FILL = { calc: 4 * TPS, sheet: 2.6 * TPS } as const;
/** A cheat sheet let go of is still in sight this long. */
export const TUCK = 5;
/** Ticks the phone is held still on its mark for a picture, how near it has to be, how little it may move, and the questions one answers. */
export const PHOTO = 2 * TPS;
export const NEAR = 8;
export const STILL = 3;
export const PER_PHOTO = 2;
/** The paper as the phone sees it: 0 to this, both ways. */
export const PAGE = 100;

/** Suspicion that gets a paper taken. */
export const FULL = 1000;
/** What a tick in somebody's sight costs. The calculator belongs on the desk, so it is only a long look that hurts. */
export const HEAT = { calc: 5, calcLong: 22, sheet: 40, phone: 100 } as const;
export const LONG_LOOK = 1 * TPS;
/** What a tick with nothing out takes off. */
export const COOL = 4;

/** Choices under a question, and the most there can be after a paper that was all cheating. */
export const CHOICES = 4;
export const CHOICES_MOST = 8;
export const choicesAfter = (cheated: number): number => CHOICES + Math.trunc((cheated * (CHOICES_MOST - CHOICES)) / QUESTIONS);
/** Ticks between two guesses: an answer has to be written down. */
export const WRITE = 12;

/** Classmates in front, in the final: how often each will move, for how long, and how long the professor stands when two do. */
export const FRIENDS = 3;
export const FAVORS = 2;
export const BLOCK = 3 * TPS;
export const STAND = 4 * TPS;
/** Where each sits, where each leans to, and how much of the view they fill. */
export const SEATS = [{ x: 240, y: 490, to: 305 }, { x: 400, y: 490, to: 400 }, { x: 560, y: 490, to: 495 }] as const;
const SHOULDERS = 62;

// ---- Marks ----

export interface Grade {
  readonly letter: string;
  /** In hundredths of a grade point. */
  readonly points: number;
}
const F_GRADE: Grade = { letter: 'F', points: 0 };
/** By how many of ten are right. */
const GRADES: Readonly<Record<number, Grade>> = { 10: { letter: 'A', points: 400 }, 9: { letter: 'A-', points: 370 }, 8: { letter: 'B', points: 300 }, 7: { letter: 'C', points: 200 }, 6: { letter: 'D', points: 100 } };
export const gradeOf = (right: number): Grade => GRADES[right] ?? F_GRADE;
/** The run's GPA in hundredths, over all four exams: one that was never sat is a zero. */
export const gpaOf = (grades: readonly Grade[]): number => Math.trunc(grades.reduce((n, g) => n + g.points, 0) / EXAMS);

// ---- The room ----

export type WatcherKind = 'prof' | 'ta' | 'snitch';
export interface Watcher {
  readonly id: number;
  readonly kind: WatcherKind;
  x: number;
  y: number;
  /** Which way they face, one long. */
  dx: number;
  dy: number;
  /** What they are turning to look at. */
  tx: number;
  ty: number;
  /** look: eyes on the room. away: reading, writing, or on their own paper, and sees nothing. stir: about to look up. */
  mode: 'look' | 'away' | 'stir';
  /** Ticks left of it. */
  hold: number;
  /** A TA's way: the lane they walk and which way along it, -1 or 1. Zero: between lanes. */
  lane: number;
  way: number;
}

/** How far each can see, and how wide: the cosine of half their cone. */
export const SIGHT: Readonly<Record<WatcherKind, { readonly far: number; readonly cos: number }>> = {
  prof: { far: 760, cos: 0.986 },
  ta: { far: 270, cos: 0.906 },
  snitch: { far: 260, cos: 0.94 },
};
/** The gaps between rows that a TA walks along, front to back. */
export const LANES = [215, 315, 415, 565] as const;
const AISLE = 36;

export interface Friend {
  /** Favors left. */
  left: number;
  /** Ticks they are still in the way. */
  hold: number;
}

/** Something to show and hear. The last few are kept so a page can draw them; they decide nothing. */
export interface Fx {
  readonly at: number;
  readonly t: 'exam' | 'right' | 'wrong' | 'cheat' | 'photo' | 'seen' | 'block' | 'stand' | 'bell' | 'caught';
  /** The question, the friend, the watcher or the grade it is about. */
  readonly n: number;
}

export type Mark = 'cheat' | 'right' | 'wrong';
export type Phase = 'ready' | 'write' | 'graded' | 'caught' | 'over';

export interface State extends Dice {
  /** Ticks since the run began. */
  at: number;
  /** Ticks on this exam's clock. */
  t: number;
  /** 1 to EXAMS. */
  exam: number;
  phase: Phase;
  /** Ticks until ready, graded or caught is over. */
  wait: number;
  questions: Question[];
  /** One for each question answered, in order. The next is the one being worked on. */
  marks: Mark[];
  /** What is in the player's hand, and what was just let go of and can still be seen. */
  held: Record<Item, boolean>;
  tuck: number;
  /** Ticks of each item that this question has had. */
  calc: number;
  sheet: number;
  /** The phone over the paper, its mark, where it last settled, and how long it has been still there. */
  aim: { x: number; y: number };
  spot: { x: number; y: number };
  rest: { x: number; y: number };
  still: number;
  /** Ticks until another answer can be written. */
  pen: number;
  suspicion: number;
  /** Ticks somebody has been looking while something is out, without a break. */
  look: number;
  watchers: Watcher[];
  friends: Friend[];
  /** Ticks the professor is on their feet. */
  stand: number;
  facts: number[];
  grades: Grade[];
  /** Answers cheated on, in every exam so far. */
  cheated: number;
  /** Who took the paper. */
  by: WatcherKind | null;
  fx: Fx[];
}

const say = (s: State, t: Fx['t'], n = 0): void => {
  s.fx.push({ at: s.at, t, n });
  if (s.fx.length > 30) s.fx.shift();
};
const between = (s: Dice, lo: number, hi: number): number => lo + roll(s, hi - lo + 1);

/** What can be seen in or under the player's hand now. */
export const isOut = (s: State, item: Item): boolean => s.held[item] || (item === 'sheet' && s.tuck > 0);
export const anyOut = (s: State): boolean => ITEMS.some((i) => isOut(s, i));

/** Whether a classmate who has moved stands between this watcher and the player. */
export function blocked(s: Pick<State, 'friends' | 'stand'>, w: Pick<Watcher, 'kind' | 'x' | 'y'>): boolean {
  // On their feet, a professor sees over everybody.
  if (w.kind === 'snitch' || (w.kind === 'prof' && s.stand > 0)) return false;
  return s.friends.some((f, i) => {
    const seat = SEATS[i];
    if (f.hold <= 0 || !seat || w.y >= seat.y - 10) return false;
    // Where the line from the watcher to the player crosses the friend's row.
    const x = w.x + ((ME.x - w.x) * (seat.y - w.y)) / (ME.y - w.y);
    return Math.abs(x - seat.to) <= SHOULDERS;
  });
}

/** Whether this watcher's cone is on the player. `slack` makes it wider than it is, for somebody playing it safe. */
export function sees(s: State, w: Watcher, slack = 0): boolean {
  if (w.mode !== 'look') return false;
  const { far, cos } = SIGHT[w.kind];
  const dx = ME.x - w.x;
  const dy = ME.y - w.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  return d <= far + slack * 400 && dx * w.dx + dy * w.dy >= (cos - slack) * d && !blocked(s, w);
}
export const watched = (s: State): boolean => s.watchers.some((w) => sees(s, w));

/** What one tick in sight costs with these things out. Nothing out costs nothing; two things at once cost double. */
export function heat(s: State): number {
  let n = 0;
  let out = 0;
  if (isOut(s, 'calc')) {
    n += s.look > LONG_LOOK ? HEAT.calcLong : HEAT.calc;
    out += 1;
  }
  if (isOut(s, 'sheet')) {
    n += HEAT.sheet;
    out += 1;
  }
  if (isOut(s, 'phone')) {
    n += HEAT.phone;
    out += 1;
  }
  return out > 1 ? n * 2 : n;
}

// ---- People ----

/** Look toward a point, a little more each tick. */
function turn(w: Watcher, k: number): void {
  const x = w.tx - w.x;
  const y = w.ty - w.y;
  const d = Math.sqrt(x * x + y * y) || 1;
  w.dx += (x / d - w.dx) * k;
  w.dy += (y / d - w.dy) * k;
  let n = Math.sqrt(w.dx * w.dx + w.dy * w.dy);
  if (n < 0.1) {
    // Straight behind them: they turn by way of the class.
    w.dx = 0;
    w.dy = 1;
    n = 1;
  }
  w.dx /= n;
  w.dy /= n;
}

function professor(s: State, w: Watcher): void {
  const level = levelOf(s);
  if (s.stand > 0) {
    s.stand -= 1;
    w.mode = 'look';
    w.tx = ME.x;
    w.ty = ME.y;
    w.hold = TPS;
  } else if ((w.hold -= 1) <= 0) {
    const d = roll(s, 100);
    if (d < level.away && w.mode === 'look') {
      w.mode = 'away';
      w.hold = between(s, 2 * TPS, 4 * TPS);
    } else {
      w.mode = 'look';
      const you = d >= 100 - level.onYou;
      w.tx = you ? ME.x - 20 + roll(s, 41) : 60 + roll(s, WIDE - 119);
      w.ty = you ? ME.y : 230 + roll(s, 300);
      w.hold = between(s, 1.2 * TPS, 2.6 * TPS);
    }
  }
  if (w.mode === 'look') turn(w, 0.09);
}

function assistant(s: State, w: Watcher): void {
  const level = levelOf(s);
  const lane = LANES[w.lane] as number;
  if (w.way === 0) {
    // In the side aisle, on the way to the next lane.
    const step = lane > w.y ? level.pace : -level.pace;
    w.tx = w.x;
    w.ty = w.y + step * 100;
    if (Math.abs(lane - w.y) <= level.pace) {
      w.y = lane;
      w.way = w.x < WIDE / 2 ? 1 : -1;
    } else w.y += step;
  } else if (w.hold > 0) {
    // Stopped, looking down the rows behind.
    w.hold -= 1;
  } else {
    w.x += w.way * level.pace;
    w.tx = w.x + w.way * 200;
    w.ty = w.y + 40;
    if (w.x <= AISLE || w.x >= WIDE - AISLE) {
      w.x = w.x <= AISLE ? AISLE : WIDE - AISLE;
      w.way = 0;
      // Any other lane.
      w.lane = (w.lane + 1 + roll(s, LANES.length - 1)) % LANES.length;
    } else if (roll(s, 130) === 0) {
      w.hold = between(s, 1 * TPS, 1.8 * TPS);
      w.tx = w.x - 80 + roll(s, 161);
      w.ty = w.y + 150;
    }
  }
  turn(w, 0.14);
}

/** Ticks a neighbor lifts their head before they look. */
export const STIR = 20;
function snitch(s: State, w: Watcher): void {
  const level = levelOf(s);
  if ((w.hold -= 1) > 0) return;
  if (w.mode === 'away') {
    w.mode = 'stir';
    w.hold = STIR;
  } else if (w.mode === 'stir') {
    w.mode = 'look';
    w.hold = between(s, 1 * TPS, 2 * TPS);
  } else {
    w.mode = 'away';
    w.hold = between(s, level.gap[0], level.gap[1]);
  }
}

function sitDown(s: State): void {
  const level = levelOf(s);
  const cheated = s.marks.filter((m) => m === 'cheat').length;
  s.t = 0;
  s.phase = 'ready';
  s.wait = READY;
  s.questions = paper(s, level.needs, choicesAfter(cheated), s.facts);
  s.marks = [];
  s.held = { calc: false, sheet: false, phone: false };
  s.tuck = 0;
  s.calc = 0;
  s.sheet = 0;
  s.pen = 0;
  s.suspicion = 0;
  s.look = 0;
  s.stand = 0;
  s.friends = level.items.includes('phone') ? SEATS.map(() => ({ left: FAVORS, hold: 0 })) : [];
  s.watchers = [{ id: 0, kind: 'prof', x: 400, y: 70, dx: 0, dy: 1, tx: 200, ty: 400, mode: 'look', hold: between(s, TPS, 2 * TPS), lane: 0, way: 0 }];
  for (let i = 0; i < level.tas; i += 1) {
    const left = i === 0;
    const lane = i === 0 ? 1 : 2;
    s.watchers.push({ id: 1 + i, kind: 'ta', x: left ? AISLE : WIDE - AISLE, y: LANES[lane] as number, dx: left ? 1 : -1, dy: 0, tx: 400, ty: 400, mode: 'look', hold: 0, lane, way: left ? 1 : -1 });
  }
  for (let i = 0; i < 2; i += 1) {
    const left = (i === 0) === (roll(s, 2) === 0);
    if (i >= level.snitches) continue;
    const side = i === 1 ? WIDE - (s.watchers[s.watchers.length - 1] as Watcher).x : left ? 200 : 600;
    s.watchers.push({ id: 10 + (side < 400 ? 0 : 1), kind: 'snitch', x: side, y: ME.y, dx: side < 400 ? 1 : -1, dy: 0, tx: ME.x, ty: ME.y, mode: 'away', hold: between(s, (i + 1) * 3 * TPS, (i + 1) * 3 * TPS + level.gap[0]), lane: 0, way: 0 });
  }
  place(s);
  say(s, 'exam', s.exam);
}

/** The next picture has to be lined up somewhere else on the page. */
function place(s: State): void {
  s.spot = { x: between(s, 26, 74), y: between(s, 26, 74) };
  s.aim = { x: PAGE / 2, y: PAGE };
  s.rest = { ...s.aim };
  s.still = 0;
}

export function start(seed: number): State {
  const s: State = {
    dice: seed, at: 0, t: 0, exam: 1, phase: 'ready', wait: 0, questions: [], marks: [], held: { calc: false, sheet: false, phone: false }, tuck: 0, calc: 0, sheet: 0,
    aim: { x: 0, y: 0 }, spot: { x: 0, y: 0 }, rest: { x: 0, y: 0 }, still: 0, pen: 0, suspicion: 0, look: 0, watchers: [], friends: [], stand: 0, facts: [], grades: [], cheated: 0, by: null, fx: [],
  };
  s.facts = shuffled(s);
  sitDown(s);
  return s;
}

// ---- The paper ----

export const current = (s: State): Question | null => s.questions[s.marks.length] ?? null;
/** What the question being worked on still wants of each item, in ticks. */
export function wants(s: State): { readonly calc: number; readonly sheet: number } {
  const q = current(s);
  if (!q || levelOf(s).items.includes('phone')) return { calc: 0, sheet: 0 };
  const half = q.needs === 'both' ? 2 : 1;
  return { calc: q.needs === 'sheet' ? 0 : Math.max(0, FILL.calc / half - s.calc), sheet: q.needs === 'calc' ? 0 : Math.max(0, FILL.sheet / half - s.sheet) };
}
/** How much of this question is filled in, 0 to 1. */
export function filled(s: State): number {
  const q = current(s);
  if (!q) return 1;
  if (levelOf(s).items.includes('phone')) return s.still / PHOTO;
  const all = q.needs === 'calc' ? FILL.calc : q.needs === 'sheet' ? FILL.sheet : (FILL.calc + FILL.sheet) / 2;
  const left = wants(s);
  return 1 - (left.calc + left.sheet) / all;
}
export const linedUp = (s: State): boolean => Math.abs(s.aim.x - s.spot.x) <= NEAR && Math.abs(s.aim.y - s.spot.y) <= NEAR;

function mark(s: State, m: Mark): void {
  say(s, m, s.marks.length);
  s.marks.push(m);
  if (m === 'cheat') s.cheated += 1;
  s.calc = 0;
  s.sheet = 0;
}

function handIn(s: State): void {
  s.held = { calc: false, sheet: false, phone: false };
  s.tuck = 0;
  s.grades.push(gradeOf(s.marks.filter((m) => m !== 'wrong').length));
  s.phase = 'graded';
  s.wait = GRADED;
  say(s, 'bell', s.grades.length - 1);
}

// ---- What the player does ----

/** The first number of a touch: what it is. */
export const DO = { hide: 0, use: 1, answer: 2, aim: 3, next: 4, ask: 5 } as const;

export function isTouch(nums: readonly number[]): boolean {
  const [what, a, b] = nums;
  const upTo = (n: number | undefined, top: number): boolean => n !== undefined && n >= 0 && n < top;
  switch (what) {
    case DO.hide:
    case DO.use:
      return nums.length === 2 && upTo(a, ITEMS.length);
    case DO.answer:
      return nums.length === 2 && upTo(a, CHOICES_MOST);
    case DO.aim:
      return nums.length === 3 && upTo(a, PAGE + 1) && upTo(b, PAGE + 1);
    case DO.next:
      return nums.length === 1;
    case DO.ask:
      return nums.length === 2 && upTo(a, FRIENDS);
    default:
      return false;
  }
}

export function touch(s: State, nums: readonly number[]): boolean {
  const [what, a = 0, b = 0] = nums;
  if (what === DO.next) {
    if (s.phase !== 'graded' || GRADED - s.wait < SEEN_GRADE) return false;
    s.wait = 1;
    return true;
  }
  if (s.phase !== 'write') return false;
  const item = ITEMS[a] as Item;
  switch (what) {
    case DO.use:
      if (s.held[item] || !levelOf(s).items.includes(item)) return false;
      s.held[item] = true;
      return true;
    case DO.hide:
      if (!s.held[item]) return false;
      s.held[item] = false;
      if (item === 'sheet') s.tuck = TUCK;
      if (item === 'phone') s.still = 0;
      return true;
    case DO.aim:
      if (!s.held.phone || (s.aim.x === a && s.aim.y === b)) return false;
      s.aim = { x: a, y: b };
      return true;
    case DO.answer: {
      const q = current(s);
      if (!q || s.pen > 0 || a >= q.choices.length) return false;
      s.pen = WRITE;
      mark(s, a === q.right ? 'right' : 'wrong');
      return true;
    }
    case DO.ask: {
      const f = s.friends[a];
      if (!f || f.left <= 0 || f.hold > 0) return false;
      const already = s.friends.some((o) => o.hold > 0);
      f.left -= 1;
      f.hold = BLOCK;
      say(s, 'block', a);
      if (already) {
        // Two people moving at once is a thing a professor notices.
        s.stand = STAND;
        say(s, 'stand');
      }
      return true;
    }
    default:
      return false;
  }
}

function cheat(s: State): void {
  const want = wants(s);
  if (s.held.calc && want.calc > 0) s.calc += 1;
  if (s.held.sheet && want.sheet > 0) s.sheet += 1;
  if (s.held.phone) {
    const moved = Math.abs(s.aim.x - s.rest.x) > STILL || Math.abs(s.aim.y - s.rest.y) > STILL;
    if (moved) s.rest = { ...s.aim };
    s.still = linedUp(s) && !moved ? s.still + 1 : 0;
    if (s.still >= PHOTO) {
      say(s, 'photo', s.marks.length);
      for (let i = 0; i < PER_PHOTO && current(s); i += 1) mark(s, 'cheat');
      place(s);
    }
  } else if (want.calc + want.sheet > 0) {
    const left = wants(s);
    if (left.calc + left.sheet === 0) mark(s, 'cheat');
  }
}

export function step(s: State): void {
  s.at += 1;
  if (s.phase === 'over') return;
  if (s.phase !== 'write') {
    s.wait -= 1;
    if (s.wait > 0) return;
    if (s.phase === 'ready') s.phase = 'write';
    else if (s.phase === 'caught' || s.exam >= EXAMS) s.phase = 'over';
    else {
      s.exam += 1;
      sitDown(s);
    }
    return;
  }
  s.t += 1;
  for (const w of s.watchers) {
    if (w.kind === 'prof') professor(s, w);
    else if (w.kind === 'ta') assistant(s, w);
    else snitch(s, w);
  }
  for (const f of s.friends) if (f.hold > 0) f.hold -= 1;
  if (s.pen > 0) s.pen -= 1;
  if (anyOut(s)) {
    const by = s.watchers.find((w) => sees(s, w));
    if (by) {
      if (s.look === 0) say(s, 'seen', by.id);
      s.look += 1;
      s.suspicion += heat(s);
      if (s.suspicion >= FULL) {
        s.suspicion = FULL;
        s.by = by.kind;
        s.phase = 'caught';
        s.wait = CAUGHT;
        say(s, 'caught', by.id);
        return;
      }
    } else s.look = 0;
  } else {
    // Put away and taken out again under the same look is still that look.
    if (!watched(s)) s.look = 0;
    s.suspicion = Math.max(0, s.suspicion - COOL);
  }
  cheat(s);
  if (s.tuck > 0) s.tuck -= 1;
  // Done early is done: nobody sits out a clock.
  if (!current(s) || s.t >= EXAM) handIn(s);
}

const LONGEST = EXAMS * (READY + EXAM + GRADED) + CAUGHT + 1;

export const RULES: RunRules<State> = {
  id: 'exam',
  version: 1,
  maxTicks: LONGEST,
  // The phone is moved at most once a tick, in one exam. Everything else is a thumb going as fast as it can.
  maxTouches: EXAM + EXAMS * 1500,
  start, isTouch, touch, step,
  over: (s) => s.phase === 'over',
  score: (s) => gpaOf(s.grades),
};

/**
 * What a passable player would do now, for the room behind the lobby and for the tests: cheat while
 * nobody is near looking, hide when somebody is, and guess at the end. `every`: ticks between two
 * thoughts. `nerve`: how far off a cone they still call safe, 0 to 0.1, small is bold.
 */
export function bot(s: State, every = 6, nerve = 0.03): readonly number[] | null {
  if (s.at % every !== 0) return null;
  if (s.phase === 'graded') return GRADED - s.wait >= SEEN_GRADE ? [DO.next] : null;
  if (s.phase !== 'write') return null;
  const level = levelOf(s);
  const danger = s.watchers.filter((w) => sees(s, w, nerve) || w.mode === 'stir');
  const held = ITEMS.findIndex((i) => s.held[i]);
  if (danger.length > 0) {
    if (held >= 0) return [DO.hide, held];
    // Somebody in front could help, if nobody is helping already.
    if (s.friends.length > 0 && s.friends.every((f) => f.hold === 0)) {
      for (let i = 0; i < FRIENDS; i += 1) {
        if ((s.friends[i] as Friend).left === 0) continue;
        const friends = s.friends.map((f, j) => ({ ...f, hold: j === i ? BLOCK : 0 }));
        if (danger.every((w) => w.mode === 'look' && blocked({ friends, stand: 0 }, w))) return [DO.ask, i];
      }
    }
    return null;
  }
  const q = current(s);
  if (q && EXAM - s.t < (QUESTIONS - s.marks.length) * WRITE * 2) return s.pen > 0 ? null : [DO.answer, s.at % q.choices.length];
  if (level.items.includes('phone')) {
    if (held < 0) return [DO.use, ITEMS.indexOf('phone')];
    if (linedUp(s)) return null;
    const to = (n: number, m: number): number => n + Math.max(-14, Math.min(14, m - n));
    return [DO.aim, to(s.aim.x, s.spot.x), to(s.aim.y, s.spot.y)];
  }
  const want = wants(s);
  const need = want.calc > 0 ? 'calc' : 'sheet';
  if (held >= 0 && ITEMS[held] !== need) return [DO.hide, held];
  return held < 0 ? [DO.use, ITEMS.indexOf(need)] : null;
}

/** A whole run by that player, as the log it would send. */
export function botRun(seed: number, every = 6, nerve = 0.03): { readonly log: Log; readonly state: State } {
  const s = start(seed);
  const log: Touch[] = [];
  for (let tick = 0; s.phase !== 'over' && tick < LONGEST; tick += 1) {
    const did = bot(s, every, nerve);
    if (did && touch(s, did)) log.push([tick, ...did]);
    step(s);
  }
  return { log, state: s };
}
