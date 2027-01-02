// @quad/core — Eyes Down (docs/EYES_DOWN.md): cheat three exams without getting caught. Pure rules, one
// tick at a time, played the same by the phone and the server (docs/RUNS.md). Every number that decides
// a run is in this file; the questions are in `questions.ts`.
//
// Cheating is a dive: a thumb goes down, the room goes out of sight, and letting go always comes back up.
// What the dive is worth grows while it lasts and is only kept by coming up unseen.
//
// The room is 800 wide and 700 deep. The professor is at the front, y = 0; the player sits at ME, near
// the bottom, with somebody on each side and three friends in front. Nobody here is a real person.
import { roll, TPS, type Dice, type Kit, type Log, type RunRules, type Touch } from '../runs/index.js';
import { ask, CHOICES, shuffled, type Question } from './questions.js';

export { gpaText } from '../platform/index.js';
export { CHOICES, FACTS, type Question } from './questions.js';

export const WIDE = 800;
export const DEEP = 700;
export const ME = { x: 400, y: 640 } as const;

/** Before the clock starts, after the bell, and after the paper is taken. A mark can be tapped past once it has been seen. */
export const READY = 2 * TPS;
export const GRADED = 4 * TPS;
export const SEEN_GRADE = 1 * TPS;
export const CAUGHT = 2.5 * TPS;
/** The end of every paper, when everything is worth double. */
export const RUSH = 8 * TPS;

// ---- What a player brings ----

/** What credits buy (docs/EYES_DOWN.md §5), by id, and what each level costs. Earned in this game and nowhere else. */
export const GEAR = [
  { id: 'year', costs: [60, 150, 300] },
  { id: 'lens', costs: [30, 80, 160] },
  { id: 'cover', costs: [40, 110] },
  { id: 'cough', costs: [50, 130] },
  { id: 'poker', costs: [40, 120] },
] as const;
export type GearId = (typeof GEAR)[number]['id'];
/** What each upgrade is called and does. */
export const GEAR_WORDS: Readonly<Record<GearId, { readonly name: string; readonly does: string }>> = {
  year: { name: 'Next year', does: 'A harder room that pays more' },
  lens: { name: 'Better camera', does: 'Films an answer faster' },
  cover: { name: 'Good friends', does: 'Tap one to block the view' },
  cough: { name: 'Fake cough', does: 'Everybody looks the wrong way' },
  poker: { name: 'Poker face', does: 'A straight face is easier to keep' },
};
export const YEAR_NAMES: readonly string[] = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
/** What the next level of something is called. Each year has its own name. */
export const gearName = (id: string, kit: Kit): string => (id === 'year' ? `${YEAR_NAMES[Math.min(3, (kit['year'] ?? 0) + 1)]} year` : GEAR_WORDS[id as GearId].name);
export type Bag = Readonly<Record<GearId, number>>;

export const YEARS = ['freshman', 'sophomore', 'junior', 'senior'] as const;
/** What gives each year its professor: turns straight back round, listens, reads the paper and does not. */
export type Quirk = 'plain' | 'double' | 'ear' | 'news';

interface Year {
  readonly quirk: Quirk;
  readonly pace: number;
  /** Out of 100: how often the professor's next look is at you, and how often it is at nobody. */
  readonly onYou: number;
  readonly away: number;
  /** The least and most ticks between two looks from the ones beside you. */
  readonly gap: readonly [number, number];
  /** Ticks a neighbor's arm is off their answers. */
  readonly open: number;
}
export const YEAR: readonly Year[] = [
  { quirk: 'plain', pace: 3, onYou: 28, away: 40, gap: [8 * TPS, 13 * TPS], open: 22 },
  { quirk: 'double', pace: 3.4, onYou: 30, away: 44, gap: [7 * TPS, 12 * TPS], open: 19 },
  { quirk: 'ear', pace: 3.6, onYou: 34, away: 34, gap: [7 * TPS, 11 * TPS], open: 17 },
  { quirk: 'news', pace: 4, onYou: 34, away: 46, gap: [6 * TPS, 10 * TPS], open: 15 },
];

export type ExamId = 'quiz' | 'midterm' | 'final';
export type Cheat = 'peek' | 'film' | 'note';
interface Paper {
  readonly id: ExamId;
  readonly ticks: number;
  /** Points that make a 4.00. There is no most. */
  readonly target: number;
  readonly cheats: readonly Cheat[];
  readonly tas: number;
  readonly snitches: number;
}
/** The three papers of a run. A freshman meets one cheat at a time; everybody else has all three from the start. */
export const PAPERS: readonly Paper[] = [
  { id: 'quiz', ticks: 25 * TPS, target: 26, cheats: ['peek'], tas: 0, snitches: 1 },
  { id: 'midterm', ticks: 32 * TPS, target: 38, cheats: ['peek', 'film'], tas: 1, snitches: 1 },
  { id: 'final', ticks: 40 * TPS, target: 56, cheats: ['peek', 'film', 'note'], tas: 1, snitches: 2 },
];
export const EXAMS = PAPERS.length;
/** More of everything is asked of the years that bring more. */
const HARDER = [0, 8, 8, 14] as const;
export const targetOf = (s: Pick<State, 'exam' | 'bag'>): number => paperOf(s).target + (HARDER[s.bag.year] ?? 0);

export const paperOf = (s: Pick<State, 'exam'>): Paper => PAPERS[s.exam - 1] as Paper;
export const yearOf = (s: Pick<State, 'bag'>): Year => YEAR[s.bag.year] as Year;
const ALL: readonly Cheat[] = ['peek', 'film', 'note'];
export const cheatsOf = (s: Pick<State, 'exam' | 'bag'>): readonly Cheat[] => (s.bag.year > 0 ? ALL : paperOf(s).cheats);

/** A kit read safely: known things only, no further than they go. */
export function bagOf(kit: Kit): Bag {
  const level = (id: GearId): number => {
    const n = kit[id];
    const most = (GEAR.find((g) => g.id === id) as (typeof GEAR)[number]).costs.length;
    return typeof n === 'number' && Number.isInteger(n) && n > 0 ? Math.min(n, most) : 0;
  };
  return { year: level('year'), lens: level('lens'), cover: level('cover'), cough: level('cough'), poker: level('poker') };
}
/** The exam a whole campus sits today: the day's seed says whose room it is, and everybody brings the same. */
export const todayBag = (seed: number): Bag => ({ year: 1 + (seed % 3), lens: 0, cover: 1, cough: 1, poker: 0 });

// ---- Cheating ----

/** Peek: how long a lean takes, what a look at an uncovered answer is worth, and one caught dead on. Then they cover up for a while. */
export const LEAN = 8;
export const PEEK = 2;
export const CLEAN = 4;
const SHY = [70, 110] as const;
const COVERED = [22, 48] as const;

/** Film: ticks on the line for one shot, how near it has to be, and what each shot in a row is worth. */
export const SHOT = 26;
export const SHOT_LENS = 3;
export const NEAR = 12;
export const shotWorth = (shots: number): number => Math.min(5, 1 + shots);
/** Ticks before the phone comes out again. */
export const REST = 20;
/** The line as the phone sees it: 0 to this. */
export const PAGE = 100;

/** Note: ticks in the air, ticks a friend writes, ticks an answer lies on the desk, what it is worth, and how near a throw has to land. */
export const FLIGHT = 14;
export const WRITING = 6 * TPS;
export const MAIL = 5 * TPS;
export const NOTE = 8;
/** Ticks before anybody in front wants another one. */
export const ENOUGH = 4 * TPS;
export const LANDS = 46;
/** How far a hand shakes after a second of aiming, and the most it does. */
export const SHAKE = 70;

/** Answered honestly. Two dull jobs: it is safe under any eyes, and it looks like work. */
export const HONEST = 1;
export const WRITE = 14;
export const CROSSED = 45;
export const CALM = 160;

/** Suspicion that brings somebody over. */
export const FULL = 1000;
/** What a tick in somebody's sight costs, by what is going on. */
export const HEAT = { peek: 22, film: 55, note: 30, mail: 9 } as const;
/** What a tick with nothing going on takes off. */
export const COOL = 4;
/** A note seen in the air, one heard landing on the floor, and a shot somebody listened to. */
export const SPOTTED = 300;
export const DROPPED = 120;
export const HEARD = 190;
/** Ticks somebody can be looking before the dive is worth nothing: as long as it takes to let go. */
export const GRACE = 9;

/** The straight face: ticks to keep it, how far is too far, what it is worth, and how many a paper allows. */
export const FACE = 4 * TPS;
export const CRACK = 100;
export const NERVE = 5;
export const FACES = 2;
const AFTER_FACE = 250;

/** Friends in front: where each sits, where each leans to, and how much of the view they fill. */
export const SEATS = [{ x: 240, y: 490, to: 305 }, { x: 400, y: 365, to: 400 }, { x: 560, y: 490, to: 495 }] as const;
export const FRIENDS = SEATS.length;
const SHOULDERS = 62;
export const BLOCK = 3 * TPS;
/** Two at once, and the professor stands up and sees over everybody. */
export const STAND = 4 * TPS;
/** Everybody looks at whoever coughed, which is not you. */
export const FUSS = 2.5 * TPS;

// ---- Marks ----

export interface Grade {
  readonly letter: string;
  /** In hundredths of a grade point. */
  readonly points: number;
}
const LETTERS: ReadonlyArray<readonly [number, string]> = [[430, 'A+'], [400, 'A'], [370, 'A-'], [330, 'B+'], [300, 'B'], [270, 'B-'], [230, 'C+'], [200, 'C'], [170, 'C-'], [100, 'D'], [0, 'F']];
/** Extra credit goes past 4.00, and there is no most. */
export function gradeOf(points: number, target: number): Grade {
  const n = Math.trunc((points * 400) / target);
  return { letter: (LETTERS.find(([from]) => n >= from) as readonly [number, string])[1], points: n };
}
/** The run's GPA in hundredths, over all three: one that was never handed in is a zero. */
export const gpaOf = (grades: readonly Grade[]): number => Math.trunc(grades.reduce((n, g) => n + g.points, 0) / EXAMS);
/** Credits a run earns: more in the harder years, and a few for turning up at all. */
export const SHOWED_UP = 4;
export const creditsOf = (s: Pick<State, 'grades' | 'bag'>): number => SHOWED_UP + Math.trunc((gpaOf(s.grades) * (3 + s.bag.year)) / 30);

// ---- The room ----

export type WatcherKind = 'prof' | 'ta' | 'ear' | 'snitch';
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
  /** The look this stir leads to is at you. */
  sly: boolean;
}

/** How far each can see, and how wide: the cosine of half their cone. Whoever listens sees nothing, and hears this far all round. */
export const SIGHT: Readonly<Record<WatcherKind, { readonly far: number; readonly cos: number }>> = {
  prof: { far: 760, cos: 0.986 },
  ta: { far: 270, cos: 0.906 },
  ear: { far: 210, cos: -1 },
  snitch: { far: 260, cos: 0.94 },
};
/** The gaps between rows that a TA walks along, front to back. */
export const LANES = [215, 315, 430, 565] as const;
const AISLE = 36;

export interface Friend {
  /** Times they will still lean over. */
  left: number;
  /** Ticks they are still in the way. */
  hold: number;
  /** Ticks left of writing an answer on your note. Zero: not writing. */
  busy: number;
}
/** A neighbor's arm: off their answers or over them, and for how long yet. */
export interface Arm {
  open: boolean;
  hold: number;
}
/** A note in the air: out to a friend, back to you, or to the floor. */
export interface Flight {
  readonly x: number;
  readonly y: number;
  readonly to: number;
  readonly back: boolean;
  left: number;
}

/** Something to show and hear. The last few are kept so a page can draw them; they decide nothing. */
export interface Fx {
  readonly at: number;
  readonly t: 'exam' | 'right' | 'wrong' | 'peek' | 'clean' | 'missed' | 'shot' | 'film' | 'lost' | 'throw' | 'landed' | 'floor' | 'mail' | 'note' | 'seen' | 'heard' | 'cover' | 'stand' | 'cough' | 'face' | 'nerve' | 'rush' | 'bell' | 'caught';
  /** Points, or the friend or the watcher it is about. */
  readonly n: number;
}

export type Phase = 'ready' | 'write' | 'face' | 'graded' | 'caught' | 'over';
/** What the thumb is doing. `side`: which neighbor is leaned to. */
export type Act = 'none' | Cheat;

export interface State extends Dice {
  readonly bag: Bag;
  /** Ticks since the run began. */
  at: number;
  /** Ticks on this exam's clock. */
  t: number;
  /** 1 to EXAMS. */
  exam: number;
  phase: Phase;
  /** Ticks until ready, graded, face or caught is over. */
  wait: number;
  points: number;
  question: Question;
  /** Ticks until another answer can be written. */
  pen: number;
  act: Act;
  side: number;
  /** Ticks this dive has lasted, and ticks of it somebody has been looking without a break. */
  down: number;
  look: number;
  arms: [Arm, Arm];
  /** The line being filmed, where it is going, and where the thumb has the phone. */
  line: number;
  goal: number;
  aim: number;
  /** Ticks on the line toward the next shot, shots in this dive, and the points they come to, not kept yet. */
  film: number;
  shots: number;
  pot: number;
  rest: number;
  /** Ticks until a friend will take another note. */
  enough: number;
  /** How far the throwing hand has wandered. */
  shake: { x: number; y: number };
  flight: Flight | null;
  /** Ticks an answer still lies on the desk. */
  mail: number;
  suspicion: number;
  watchers: Watcher[];
  friends: Friend[];
  coughs: number;
  /** Ticks everybody is looking at somebody else. */
  fuss: number;
  /** Ticks the professor is on their feet. */
  stand: number;
  /** The straight face: how far it has slipped, which way it is pulled, where the thumb leans, and how many this paper has had. */
  slip: number;
  pull: number;
  lean: number;
  faces: number;
  facts: number[];
  grades: Grade[];
  /** Points that were cheated, over the run. */
  cheated: number;
  /** Who came over, and what they saw. */
  by: WatcherKind | null;
  saw: Cheat;
  fx: Fx[];
}

const say = (s: State, t: Fx['t'], n = 0): void => {
  s.fx.push({ at: s.at, t, n });
  if (s.fx.length > 30) s.fx.shift();
};
const between = (s: Dice, lo: number, hi: number): number => lo + roll(s, hi - lo + 1);
const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);

/** Whether a friend who has leaned over stands between this watcher and the player. */
export function blocked(s: Pick<State, 'friends' | 'stand'>, w: Pick<Watcher, 'kind' | 'x' | 'y'>): boolean {
  // On their feet, a professor sees over everybody.
  if (w.kind === 'snitch' || w.kind === 'ear' || (w.kind === 'prof' && s.stand > 0)) return false;
  return s.friends.some((f, i) => {
    const seat = SEATS[i];
    if (f.hold <= 0 || !seat || w.y >= seat.y - 10) return false;
    // Where the line from the watcher to the player crosses the friend's row.
    const x = w.x + ((ME.x - w.x) * (seat.y - w.y)) / (ME.y - w.y);
    return Math.abs(x - seat.to) <= SHOULDERS;
  });
}

const distance = (w: Pick<Watcher, 'x' | 'y'>, x: number, y: number): number => Math.sqrt((x - w.x) * (x - w.x) + (y - w.y) * (y - w.y));
/** Whether a cone lies over a place in the room. `slack` makes it wider than it is. */
function covers(w: Watcher, x: number, y: number, slack = 0): boolean {
  if (w.mode !== 'look' || w.kind === 'ear') return false;
  const { far, cos } = SIGHT[w.kind];
  const d = distance(w, x, y);
  return d <= far + slack * 400 && (x - w.x) * w.dx + (y - w.y) * w.dy >= (cos - slack) * d;
}
/** Whether this watcher's cone is on the player. */
export const sees = (s: State, w: Watcher, slack = 0): boolean => s.fuss <= 0 && covers(w, ME.x, ME.y, slack) && !blocked(s, w);
export const watched = (s: State): boolean => s.watchers.some((w) => sees(s, w));
/** Whether somebody who listens is near enough to hear a shutter at the player's desk. */
export const listening = (s: State): boolean => s.fuss <= 0 && s.watchers.some((w) => w.kind === 'ear' && distance(w, ME.x, ME.y) <= SIGHT.ear.far);

/**
 * What a player with their eyes down can still tell: 0 nobody near, 1 somebody about to see or hear, 2 seen.
 * The room is out of sight in a dive, so this is the shadow that falls on the desk.
 */
export function shadow(s: State): 0 | 1 | 2 {
  if (watched(s)) return 2;
  if (s.fuss > 0) return 0;
  const close = s.watchers.some((w) => sees(s, w, 0.05) || (w.mode === 'stir' && (w.kind === 'snitch' || w.sly)) || (w.kind === 'ear' && distance(w, ME.x, ME.y) <= SIGHT.ear.far + 50));
  return close ? 1 : 0;
}

/** What one tick in sight costs now. Sitting there costs nothing. */
export const heat = (s: State): number => (s.act === 'none' ? 0 : HEAT[s.act]) + (s.mail > 0 ? HEAT.mail : 0);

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

/** Ticks somebody gives themselves away before they look up. */
export const STIR = 18;
export const SLY = 13;
/** How often, out of 100, a professor with a habit has it. */
const HABIT = 50;

function professor(s: State, w: Watcher): void {
  const { quirk, away, onYou } = yearOf(s);
  if (s.stand > 0) {
    s.stand -= 1;
    Object.assign(w, { mode: 'look', tx: ME.x, ty: ME.y, hold: TPS, sly: false });
  } else if ((w.hold -= 1) <= 0) {
    const d = roll(s, 100);
    if (w.mode === 'look' && d < away) {
      w.mode = 'away';
      // One who doubles back is hardly round before they turn again. The tell is the same: a stir first.
      w.sly = (quirk === 'double' || quirk === 'news') && roll(s, 100) < HABIT;
      w.hold = w.sly && quirk === 'double' ? between(s, 14, 24) : between(s, 2 * TPS, 3.6 * TPS);
    } else if (w.mode === 'away') {
      w.mode = 'stir';
      w.hold = w.sly ? SLY : STIR;
    } else {
      const you = w.sly || d >= 100 - onYou;
      w.tx = you ? ME.x - 20 + roll(s, 41) : 60 + roll(s, WIDE - 119);
      w.ty = you ? ME.y : 230 + roll(s, 300);
      // They come up already looking there.
      if (w.mode === 'stir' && w.sly) turn(w, 0.9);
      w.mode = 'look';
      w.hold = between(s, 1.1 * TPS, 2.2 * TPS);
      w.sly = false;
    }
  }
  if (w.mode === 'look') turn(w, 0.09);
}

function assistant(s: State, w: Watcher): void {
  const { pace } = yearOf(s);
  const lane = LANES[w.lane] as number;
  if (w.way === 0) {
    // In the side aisle, on the way to the next lane.
    const go = lane > w.y ? pace : -pace;
    w.tx = w.x;
    w.ty = w.y + go * 100;
    if (Math.abs(lane - w.y) <= pace) {
      w.y = lane;
      w.way = w.x < WIDE / 2 ? 1 : -1;
    } else w.y += go;
  } else if (w.hold > 0) {
    // Stopped, looking down the rows behind.
    w.hold -= 1;
  } else {
    w.x += w.way * pace;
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

function snitch(s: State, w: Watcher): void {
  const { gap } = yearOf(s);
  if ((w.hold -= 1) > 0) return;
  if (w.mode === 'away') {
    w.mode = 'stir';
    w.hold = STIR;
  } else if (w.mode === 'stir') {
    w.mode = 'look';
    w.hold = between(s, 1 * TPS, 1.8 * TPS);
  } else {
    w.mode = 'away';
    w.hold = between(s, gap[0], gap[1]);
  }
}

/** Which neighbor a snitch is: 0 on the left, 1 on the right. */
export const sideOf = (w: Pick<Watcher, 'x'>): 0 | 1 => (w.x < ME.x ? 0 : 1);

function neighbor(s: State, side: number): void {
  const arm = s.arms[side] as Arm;
  // Somebody with their head up has their arm down.
  if (s.watchers.some((w) => w.kind === 'snitch' && sideOf(w) === side && w.mode !== 'away')) {
    arm.open = false;
    arm.hold = Math.max(arm.hold, 10);
    return;
  }
  if ((arm.hold -= 1) > 0) return;
  arm.open = !arm.open;
  arm.hold = arm.open ? yearOf(s).open : between(s, COVERED[0], COVERED[1]);
}

function sitDown(s: State): void {
  const paper = paperOf(s);
  const year = yearOf(s);
  Object.assign(s, {
    t: 0, phase: 'ready', wait: READY, points: 0, pen: 0, act: 'none', side: 0, down: 0, look: 0, line: 50, goal: 50, aim: 50, film: 0, shots: 0, pot: 0, rest: 0,
    flight: null, mail: 0, enough: 0, suspicion: 0, coughs: s.bag.cough, fuss: 0, stand: 0, slip: 0, pull: 0, lean: 50, faces: 0,
  } satisfies Partial<State>);
  s.shake = { x: 0, y: 0 };
  s.question = ask(s, s.facts);
  s.arms = [{ open: false, hold: between(s, 10, 30) }, { open: false, hold: between(s, 30, 60) }];
  s.friends = SEATS.map(() => ({ left: s.bag.cover, hold: 0, busy: 0 }));
  s.watchers = [{ id: 0, kind: 'prof', x: 400, y: 70, dx: 0, dy: 1, tx: 200, ty: 400, mode: 'look', hold: between(s, TPS, 2 * TPS), lane: 0, way: 0, sly: false }];
  const tas = paper.tas + (s.bag.year === 3 ? 1 : 0);
  for (let i = 0; i < tas; i += 1) {
    const left = i === 0;
    const lane = i === 0 ? 1 : 2;
    s.watchers.push({ id: 1 + i, kind: 'ta', x: left ? AISLE : WIDE - AISLE, y: LANES[lane] as number, dx: left ? 1 : -1, dy: 0, tx: 400, ty: 400, mode: 'look', hold: 0, lane, way: left ? 1 : -1, sly: false });
  }
  // The one who listens comes as well as the rest, from the back.
  if (year.quirk === 'ear') s.watchers.push({ id: 3, kind: 'ear', x: WIDE - AISLE, y: LANES[3], dx: -1, dy: 0, tx: 0, ty: LANES[3], mode: 'look', hold: 0, lane: 3, way: -1, sly: false });
  const first = roll(s, 2);
  for (let i = 0; i < paper.snitches; i += 1) {
    const left = (first + i) % 2 === 0;
    s.watchers.push({ id: left ? 10 : 11, kind: 'snitch', x: left ? 200 : 600, y: ME.y, dx: left ? 1 : -1, dy: 0, tx: ME.x, ty: ME.y, mode: 'away', hold: between(s, (i + 1) * 4 * TPS, (i + 1) * 4 * TPS + year.gap[0]), lane: 0, way: 0, sly: false });
  }
  say(s, 'exam', s.exam);
}

/** `kit`: what this player has earned. Left out, it is the exam everybody sits today. */
export function start(seed: number, kit?: Kit): State {
  const s: State = {
    dice: seed, bag: kit ? bagOf(kit) : todayBag(seed), at: 0, t: 0, exam: 1, phase: 'ready', wait: 0, points: 0, question: { ask: '', choices: [], right: 0 }, pen: 0, act: 'none', side: 0, down: 0, look: 0,
    arms: [{ open: false, hold: 0 }, { open: false, hold: 0 }], line: 50, goal: 50, aim: 50, film: 0, shots: 0, pot: 0, rest: 0, shake: { x: 0, y: 0 }, flight: null, mail: 0, enough: 0, suspicion: 0, watchers: [], friends: [],
    coughs: 0, fuss: 0, stand: 0, slip: 0, pull: 0, lean: 50, faces: 0, facts: [], grades: [], cheated: 0, by: null, saw: 'peek', fx: [],
  };
  s.facts = shuffled(s);
  sitDown(s);
  return s;
}

// ---- Points ----

/** The last seconds of a paper, when everything counts twice. */
export const rushing = (s: State): boolean => paperOf(s).ticks - s.t <= RUSH;
function gain(s: State, t: Fx['t'], n: number, cheated = true): void {
  const worth = rushing(s) ? n * 2 : n;
  s.points += worth;
  if (cheated) s.cheated += worth;
  say(s, t, worth);
}
export const shotTicks = (s: Pick<State, 'bag'>): number => SHOT - SHOT_LENS * s.bag.lens;

/** Somebody listening heard that. */
function noise(s: State): void {
  if (!listening(s)) return;
  s.suspicion += HEARD;
  say(s, 'heard');
}

/** Come up. What the dive was worth is kept if nobody is looking, or has only just begun to. */
function surface(s: State): void {
  const { act } = s;
  const clear = s.look <= GRACE;
  if (act === 'peek') {
    const arm = s.arms[s.side] as Arm;
    if (arm.open && s.down >= LEAN && clear) {
      // Dead on is the middle third of the time the arm is away.
      const { open } = yearOf(s);
      const clean = arm.hold * 3 >= open && arm.hold * 3 <= open * 2;
      gain(s, clean ? 'clean' : 'peek', clean ? CLEAN : PEEK);
      arm.open = false;
      arm.hold = between(s, SHY[0], SHY[1]);
    } else say(s, 'missed');
  } else if (act === 'film') {
    if (s.pot > 0) {
      if (clear) gain(s, 'film', s.pot);
      else say(s, 'lost', s.pot);
    }
    s.rest = REST;
  }
  Object.assign(s, { act: 'none', down: 0, film: 0, shots: 0, pot: 0 } satisfies Partial<State>);
  s.shake = { x: 0, y: 0 };
}

function dive(s: State, act: Cheat, side = 0): void {
  Object.assign(s, { act, side, down: 0, film: 0, shots: 0, pot: 0, aim: 50 } satisfies Partial<State>);
  if (act === 'film') Object.assign(s, { line: between(s, 25, 75), goal: between(s, 10, 90) });
}

function handIn(s: State): void {
  // The bell catches everybody the same: a hand still down keeps what it has.
  if (s.act !== 'none') surface(s);
  s.grades.push(gradeOf(s.points, targetOf(s)));
  s.phase = 'graded';
  s.wait = GRADED;
  say(s, 'bell', s.grades.length - 1);
}

// ---- What the player does ----

/** The first number of a touch: what it is. */
export const DO = { up: 0, peek: 1, film: 2, aim: 3, note: 4, toss: 5, take: 6, answer: 7, cover: 8, cough: 9, lean: 10, next: 11 } as const;

export function isTouch(nums: readonly number[]): boolean {
  const [what, a, b] = nums;
  const upTo = (n: number | undefined, top: number): boolean => n !== undefined && n >= 0 && n < top;
  switch (what) {
    case DO.up:
    case DO.film:
    case DO.note:
    case DO.take:
    case DO.cough:
    case DO.next:
      return nums.length === 1;
    case DO.peek:
      return nums.length === 2 && upTo(a, 2);
    case DO.aim:
    case DO.lean:
      return nums.length === 2 && upTo(a, PAGE + 1);
    case DO.toss:
      return nums.length === 3 && upTo(a, WIDE + 1) && upTo(b, DEEP + 1);
    case DO.answer:
      return nums.length === 2 && upTo(a, CHOICES);
    case DO.cover:
      return nums.length === 2 && upTo(a, FRIENDS);
    default:
      return false;
  }
}

/** Whether this cheat can be begun now. */
export function ready(s: State, cheat: Cheat): boolean {
  if (s.phase !== 'write' || s.act !== 'none' || !cheatsOf(s).includes(cheat)) return false;
  if (cheat === 'film') return s.rest <= 0;
  return cheat === 'peek' || (s.enough <= 0 && !s.flight && s.mail <= 0 && s.friends.every((f) => f.busy <= 0));
}

export function touch(s: State, nums: readonly number[]): boolean {
  const [what, a = 0, b = 0] = nums;
  if (what === DO.next) {
    if (s.phase !== 'graded' || GRADED - s.wait < SEEN_GRADE) return false;
    s.wait = 1;
    return true;
  }
  if (what === DO.lean) {
    if (s.phase !== 'face' || s.lean === a) return false;
    s.lean = a;
    return true;
  }
  if (s.phase !== 'write') return false;
  switch (what) {
    case DO.up:
      if (s.act === 'none') return false;
      surface(s);
      return true;
    case DO.peek:
      if (!ready(s, 'peek')) return false;
      dive(s, 'peek', a);
      return true;
    case DO.film:
      if (!ready(s, 'film')) return false;
      dive(s, 'film');
      return true;
    case DO.note:
      if (!ready(s, 'note')) return false;
      dive(s, 'note');
      return true;
    case DO.aim:
      if (s.act !== 'film' || s.aim === a) return false;
      s.aim = a;
      return true;
    case DO.toss:
      if (s.act !== 'note') return false;
      toss(s, a + s.shake.x, b + s.shake.y);
      return true;
    case DO.take:
      if (s.mail <= 0 || s.act !== 'none') return false;
      s.mail = 0;
      gain(s, 'note', NOTE);
      return true;
    case DO.answer: {
      if (s.act !== 'none' || s.pen > 0 || a >= s.question.choices.length) return false;
      const right = a === s.question.right;
      if (right) {
        gain(s, 'right', HONEST, false);
        s.suspicion = Math.max(0, s.suspicion - CALM);
      } else say(s, 'wrong', s.question.right);
      s.pen = right ? WRITE : CROSSED;
      s.question = ask(s, s.facts);
      return true;
    }
    case DO.cover: {
      const f = s.friends[a];
      if (!f || f.left <= 0 || f.hold > 0 || s.act !== 'none') return false;
      const already = s.friends.some((o) => o.hold > 0);
      f.left -= 1;
      f.hold = BLOCK;
      say(s, 'cover', a);
      if (already) {
        // Two people moving at once is a thing a professor notices.
        s.stand = STAND;
        say(s, 'stand');
      }
      return true;
    }
    case DO.cough:
      if (s.coughs <= 0 || s.fuss > 0) return false;
      s.coughs -= 1;
      s.fuss = FUSS;
      say(s, 'cough');
      return true;
    default:
      return false;
  }
}

/** A note goes to whoever it lands on. Anybody looking at them sees it come. */
function toss(s: State, x: number, y: number): void {
  const to = SEATS.findIndex((seat, i) => distance(seat, x, y) <= LANDS && (s.friends[i] as Friend).busy <= 0);
  s.flight = { x: to < 0 ? x : (SEATS[to] as { x: number }).x, y: to < 0 ? y : (SEATS[to] as { y: number }).y, to, back: false, left: FLIGHT };
  Object.assign(s, { act: 'none', down: 0 } satisfies Partial<State>);
  s.shake = { x: 0, y: 0 };
  say(s, 'throw', to);
}

function air(s: State): void {
  const f = s.flight;
  if (!f || (f.left -= 1) > 0) return;
  s.flight = null;
  if (f.back) {
    s.mail = MAIL;
    s.enough = ENOUGH;
    say(s, 'mail');
    return;
  }
  if (f.to < 0) {
    s.suspicion += DROPPED;
    noise(s);
    say(s, 'floor');
    return;
  }
  const at = SEATS[f.to] as { x: number; y: number };
  if (s.fuss <= 0 && s.watchers.some((w) => covers(w, at.x, at.y))) {
    // Seen: the note is gone, and so is some of their good opinion.
    s.suspicion += SPOTTED;
    s.saw = 'note';
    say(s, 'lost', NOTE);
    return;
  }
  (s.friends[f.to] as Friend).busy = WRITING;
  say(s, 'landed', f.to);
}

function cheat(s: State): void {
  s.down += 1;
  if (s.act === 'film') {
    // The line slides to one place after another, a little quicker each shot.
    const speed = 0.7 + 0.14 * Math.min(5, s.shots);
    if (Math.abs(s.goal - s.line) <= speed) s.goal = between(s, 8, 92);
    s.line += s.goal > s.line ? speed : -speed;
    if (Math.abs(s.aim - s.line) > NEAR) return;
    s.film += 1;
    if (s.film < shotTicks(s)) return;
    s.film = 0;
    s.pot += shotWorth(s.shots);
    s.shots += 1;
    say(s, 'shot', s.pot);
    noise(s);
  } else if (s.act === 'note') {
    // A hand that waits begins to shake.
    const most = Math.min(SHAKE, (s.down * SHAKE) / (2 * TPS));
    s.shake.x = clamp(s.shake.x + (roll(s, 21) - 10), -most, most);
    s.shake.y = clamp(s.shake.y + (roll(s, 21) - 10), -most, most);
  }
}

// ---- The straight face ----

function comeOver(s: State, by: WatcherKind): void {
  s.suspicion = FULL;
  s.by = by;
  if (s.act !== 'none') {
    s.saw = s.act;
    if (s.pot > 0) say(s, 'lost', s.pot);
  }
  Object.assign(s, { act: 'none', down: 0, film: 0, shots: 0, pot: 0, look: 0 } satisfies Partial<State>);
  if (s.faces >= FACES) {
    take(s);
    return;
  }
  s.faces += 1;
  Object.assign(s, { phase: 'face', wait: FACE, slip: 0, pull: 0, lean: 50 } satisfies Partial<State>);
  say(s, 'face', s.faces);
}
function take(s: State): void {
  s.phase = 'caught';
  s.wait = CAUGHT;
  say(s, 'caught');
}

/** They lean in, and a laugh pulls one way and then the other. The thumb pulls back. */
function keepStraight(s: State): void {
  const gone = FACE - s.wait;
  if (gone % 12 === 0) {
    const hard = (10 + (gone * 16) / FACE) * (1 + 0.35 * (s.faces - 1)) * (1 - 0.18 * s.bag.poker);
    s.pull = ((roll(s, 2) === 0 ? -1 : 1) * hard * (60 + roll(s, 41))) / 100;
  }
  s.slip += (s.pull + s.slip * 0.6 + (s.lean - 50) * 0.9) / 10;
  s.wait -= 1;
  if (Math.abs(s.slip) >= CRACK) {
    take(s);
    return;
  }
  if (s.wait > 0) return;
  s.phase = 'write';
  s.by = null;
  s.suspicion = AFTER_FACE;
  // They go off satisfied, and nobody looks up for a moment.
  s.fuss = TPS;
  gain(s, 'nerve', NERVE);
}

export function step(s: State): void {
  s.at += 1;
  if (s.phase === 'over') return;
  if (s.phase === 'face') {
    keepStraight(s);
    return;
  }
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
  if (paperOf(s).ticks - s.t === RUSH) say(s, 'rush');
  for (const w of s.watchers) {
    if (w.kind === 'prof') professor(s, w);
    else if (w.kind === 'snitch') snitch(s, w);
    else assistant(s, w);
  }
  neighbor(s, 0);
  neighbor(s, 1);
  s.friends.forEach((f, i) => {
    if (f.hold > 0) f.hold -= 1;
    if (f.busy > 0 && (f.busy -= 1) === 0) {
      const seat = SEATS[i] as { x: number; y: number };
      s.flight = { x: seat.x, y: seat.y, to: i, back: true, left: FLIGHT };
    }
  });
  if (s.fuss > 0) s.fuss -= 1;
  if (s.pen > 0) s.pen -= 1;
  if (s.rest > 0) s.rest -= 1;
  if (s.mail > 0) s.mail -= 1;
  if (s.enough > 0) s.enough -= 1;
  air(s);

  const by = s.watchers.find((w) => sees(s, w));
  const cost = heat(s);
  if (by && cost > 0) {
    if (s.look === 0) say(s, 'seen', by.id);
    s.look += 1;
    s.suspicion += cost;
  } else {
    if (!by) s.look = 0;
    if (s.act === 'none') s.suspicion = Math.max(0, s.suspicion - COOL);
  }
  if (s.act !== 'none') cheat(s);
  if (s.suspicion >= FULL) {
    comeOver(s, by?.kind ?? s.watchers.find((w) => w.kind === 'ear')?.kind ?? 'prof');
    return;
  }
  if (s.t >= paperOf(s).ticks) handIn(s);
}

const LONGEST = PAPERS.reduce((n, p) => n + READY + p.ticks + GRADED + FACES * FACE, 0) + CAUGHT + 1;

export const RULES: RunRules<State> = {
  id: 'exam',
  version: 2,
  maxTicks: LONGEST,
  // A thumb moves at most once a tick, and everything else is a tap.
  maxTouches: LONGEST + 1500,
  start: (seed, terms) => start(seed, terms?.kit), isTouch, touch, step,
  shop: { items: GEAR, earned: creditsOf, reach: (s) => s.bag.year + 1 },
  over: (s) => s.phase === 'over',
  score: (s) => gpaOf(s.grades),
};

// ---- Somebody to play it ----

export interface Habits {
  /** Ticks between two thoughts. */
  readonly every: number;
  /** Ticks a dive goes on after a shadow falls. */
  readonly slow: number;
  /** Points in the pot that are enough. */
  readonly greed: number;
  /** Whether they ever cheat, and how often out of 100 they know an answer. */
  readonly honest: boolean;
  readonly knows: number;
}
export const PASSABLE: Habits = { every: 5, slow: 5, greed: 6, honest: false, knows: 40 };

/**
 * What a passable player would do now, for the room behind the lobby and for the tests. It reads only what a
 * page shows, and decides by the clock where a person would by feel, so the same run always goes the same way.
 */
export function bot(s: State, habits: Partial<Habits> = {}): readonly number[] | null {
  const { every, slow, greed, honest, knows } = { ...PASSABLE, ...habits };
  if (s.phase === 'graded') return GRADED - s.wait >= SEEN_GRADE ? [DO.next] : null;
  if (s.phase === 'face') {
    const to = Math.round(clamp(50 - s.slip * 1.6, 0, 100));
    return s.at % Math.max(1, Math.trunc(every / 2)) === 0 && to !== s.lean ? [DO.lean, to] : null;
  }
  if (s.phase !== 'write') return null;
  const dark = shadow(s);
  if (s.act !== 'none') {
    // `down` counts from the dive, `look` from being seen: either way a hand needs a moment.
    if (dark === 2 && s.look >= slow) return [DO.up];
    if (dark === 1 && s.at % (slow + 1) === 0 && s.act !== 'note') return [DO.up];
    if (s.act === 'peek') {
      const arm = s.arms[s.side] as Arm;
      return arm.open && s.down >= LEAN && yearOf(s).open - arm.hold >= every ? [DO.up] : null;
    }
    if (s.act === 'film') {
      if (s.pot >= greed) return [DO.up];
      const to = Math.round(s.aim + clamp(s.line - s.aim, -6, 6));
      return to !== s.aim ? [DO.aim, to] : null;
    }
    if (s.down < 10) return null;
    const i = SEATS.findIndex((seat) => !s.watchers.some((w) => covers(w, seat.x, seat.y, 0.03)));
    return [DO.toss, (SEATS[i < 0 ? 0 : i] as { x: number }).x, (SEATS[i < 0 ? 0 : i] as { y: number }).y];
  }
  if (s.at % every !== 0) return null;
  if (s.mail > 0 && dark !== 2) return [DO.take];
  if (!honest && dark === 0) {
    if (ready(s, 'note') && paperOf(s).ticks - s.t > WRITING + 3 * FLIGHT) return [DO.note];
    const side = s.arms.findIndex((arm) => !arm.open && arm.hold < 16);
    if (side >= 0 && ready(s, 'peek')) return [DO.peek, side];
    if (ready(s, 'film')) return [DO.film];
  }
  if (dark === 2 && s.coughs > 0 && s.suspicion > 500) return [DO.cough];
  // Time to read it, and then what they know or a guess.
  if (s.pen > 0 || s.at % (every * 9) !== 0) return null;
  const known = (s.question.ask.length * 7 + s.exam) % 100 < knows;
  return [DO.answer, known ? s.question.right : s.at % s.question.choices.length];
}

/** A whole run by that player, as the log it would send. */
export function botRun(seed: number, kit?: Kit, habits: Partial<Habits> = {}): { readonly log: Log; readonly state: State } {
  const s = start(seed, kit);
  const log: Touch[] = [];
  for (let tick = 0; s.phase !== 'over' && tick < LONGEST; tick += 1) {
    const did = bot(s, habits);
    if (did && touch(s, did)) log.push([tick, ...did]);
    step(s);
  }
  return { log, state: s };
}
