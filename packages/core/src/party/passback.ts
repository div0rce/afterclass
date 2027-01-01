// @quad/core — Pass It Back (docs/PASSBACK.md): one exam hall, two rows of phones, and a whole row cheating.
// Answers cross from phone to phone as notes, TAs walk over the same phones, and from five players on
// somebody at the table is working against it.
//
// Pure, like every room game: no clock, no I/O, anything random comes from the seed, and everything that
// happens by itself happens at its own time however late `tick` runs. Every number a player can feel is in
// the first block.
//
// Secrets: a role, a brain and the answer key live in the state and never in a view. `view` names the
// viewer's own role only; `ending` tells everybody's, once the game is over.
import type { PartyGame, Result } from './index.js';
import { past, toss, WAYS, type Table, type Thing, type Way } from './table.js';

export const MIN_SITTERS = 4;
export const MAX_SITTERS = 8;
/** Before the bell: your seat, your brain, your role. */
export const READY_MS = 7_000;
export const EXAM_MS = 180_000;
/** After the bell, when there was a snitch: everybody points at somebody. */
export const VOTE_MS = 25_000;
export const QUESTIONS = 10;
/** Right answers that pass. */
export const PASS_MARK = 7;
/** How hard each question is, before they are shuffled. A brain solves what is no harder than itself, so nobody solves a 6. */
export const HARDNESS: readonly number[] = [1, 2, 2, 3, 3, 4, 4, 5, 5, 6];
/** Brains dealt, by seat count, before they are shuffled: the first `n` of these. */
export const BRAINS: readonly number[] = [5, 1, 3, 4, 2, 1, 2, 3];
/** How long an answer takes: out of your own head, off the cheat sheet, off the phone. */
export const WORK_MS = { head: 2_500, sheet: 1_500, phone: 3_500 } as const;
/** A page's clock may run this far ahead of the server's before its work is called too quick. */
export const SLACK_MS = 150;
/** The cheat sheet has this many of the questions, always with the one nobody can solve. The phone has them all. */
export const SHEET_HAS = 6;
/** How many things a desk holds. A full one catches nothing. */
export const DESK = 4;
export const STRIKES = 2;
/** A thing has to be out in front of a TA for this long before it costs a strike. */
export const LOOK_MS = 900;
/** After a strike nobody looks at you for this long. */
export const CALM_MS = 4_000;
/** How long a TA stands at a phone, and how long at each phone on the way when one has been called. */
export const STAND_MS = 5_000;
export const HURRY_MS = 1_500;
/** The first TA comes in this long after the bell, and one more every `TA_EVERY_MS`. */
export const TA_FIRST_MS = 6_000;
export const TA_EVERY_MS = 60_000;
/** With everybody in, there is a second TA from the start. */
export const TWO_TAS_FROM = 8;
export const CALLS = 3;
export const COPIES = 1;
/** Seats from which each role is in the room. */
export const ROLE_FROM = { snitch: 5, friend: 6, saboteur: 7 } as const;
/** What the night is worth: your side won; you named the snitch; nobody could name you. */
export const POINTS = { side: 2, named: 1, hidden: 1 } as const;

export type Role = 'cheater' | 'snitch' | 'friend' | 'saboteur';
export type Letter = 'A' | 'B' | 'C' | 'D';
export const LETTERS: readonly Letter[] = ['A', 'B', 'C', 'D'];

/** Nobody can answer these, which is the joke. Made up, and about nothing that is on a real exam. */
export const TEXTS: readonly string[] = [
  'If a train leaves at 4, why?',
  'Solve for x. Then apologize to it.',
  'How many is a few? Show your work.',
  'Name the fifth side of a triangle.',
  'Which of these is the wrong right answer?',
  'Round 7 to the nearest Tuesday.',
  'The graph is upset. Explain.',
  'What did the professor mean by this?',
  'Is this question 9 or 10?',
  'Prove the opposite, then take it back.',
  'How heavy is a Monday?',
  'Spell the square root of 2.',
  'Which came first, the syllabus?',
  'Divide the class by zero.',
  'Draw a straight circle.',
  'Use the formula from the day you missed.',
  'What is the capital of f(x)?',
  'Estimate everything.',
  'Two ducks. How many ducts?',
  'Correct the error in this sentance.',
];

export interface Slip extends Thing {
  readonly kind: 'note' | 'sheet' | 'phone';
  /** A note's question, 0 to 9, and the answer written on it. */
  readonly q?: number;
  readonly letter?: Letter;
  /** Slid under the exam paper, where nobody sees it and it cannot be used. */
  readonly under: boolean;
  /** When it was last laid out in the open. */
  readonly outAt: number;
}

export interface Ta {
  readonly id: number;
  /** The player whose phone they are standing on. */
  readonly on: string;
  readonly at: number;
  readonly until: number;
  /** The edge they came in by. Null for one who has just come through the door. */
  readonly from: Way | null;
  readonly next: string;
  /** Who they were called to. */
  readonly goal: string | null;
}

export interface Work {
  readonly q: number;
  readonly by: keyof typeof WORK_MS;
  readonly at: number;
}

export interface Sitter {
  readonly brain: number;
  readonly role: Role;
  readonly paper: readonly (Letter | null)[];
  readonly work: Work | null;
  readonly strikes: number;
  /** Nobody looks at them before this. */
  readonly calmUntil: number;
  /** Calls or copies still to spend. */
  readonly left: number;
  /** When somebody else filled in their paper. */
  readonly gift: number | null;
  readonly vote: string | null;
}

export interface PassbackState {
  readonly seed: string;
  rolls: number;
  nextId: number;
  table: Table;
  dark: readonly string[];
  phase: 'ready' | 'exam' | 'vote' | 'over';
  phaseAt: number;
  phaseEnds: number;
  /** Which of TEXTS each question is, how hard it is, its answer, and the wrong answer a saboteur writes. */
  readonly questions: ReadonlyArray<{ readonly text: number; readonly hard: number; readonly key: Letter; readonly wrong: Letter }>;
  readonly sheet: readonly number[];
  sitters: Record<string, Sitter>;
  things: Slip[];
  tas: Ta[];
  /** When the next TA comes in. */
  nextTaAt: number;
  passed: boolean | null;
}

// ---- Small things ------------------------------------------------------------------------------------

function roll(s: { readonly seed: string; rolls: number }): number {
  let h = 2166136261;
  for (const c of `${s.seed}:${(s.rolls += 1)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}
type Dice = Parameters<typeof roll>[0];
const pick = <T>(s: Dice, from: readonly T[]): T => from[Math.floor(roll(s) * from.length)] as T;
function shuffled<T>(s: Dice, from: readonly T[]): T[] {
  const left = [...from];
  return from.map(() => left.splice(Math.floor(roll(s) * left.length), 1)[0] as T);
}
const copy = (s: PassbackState): PassbackState => ({ ...s, sitters: { ...s.sitters }, things: [...s.things], tas: [...s.tas] });
const sitter = (s: PassbackState, u: string): Sitter => s.sitters[u] as Sitter;
const change = (s: PassbackState, u: string, to: Partial<Sitter>): void => {
  s.sitters[u] = { ...sitter(s, u), ...to };
};
/** Out of the exam: they pass things on and use nothing. */
const caught = (s: PassbackState, u: string): boolean => sitter(s, u).strikes >= STRIKES;
const desk = (s: PassbackState, u: string): Slip[] => s.things.filter((t) => t.on === u);
/** Working against the room: their own paper is not counted, or they would only have to leave it blank. */
const against = (role: Role): boolean => role === 'snitch' || role === 'saboteur';
const rightOn = (s: PassbackState, u: string): number => sitter(s, u).paper.filter((a, q) => a !== null && a === s.questions[q]?.key).length;

export function rolesFor(seats: number): readonly Role[] {
  const special = (['snitch', 'friend', 'saboteur'] as const).filter((r) => seats >= ROLE_FROM[r]);
  return [...special, ...Array.from({ length: seats - special.length }, () => 'cheater' as const)];
}
/** Players caught at which the whole exam is called off: half the hall. */
export const calledOffAt = (seats: number): number => Math.ceil(seats / 2);

/** The way from one phone to another over the ones between: the first edge to cross, and how many phones. */
function route(table: Table, from: string, to: string): { readonly way: Way; readonly next: string; readonly far: number } | null {
  const seen = new Set([from]);
  let front: { readonly at: string; readonly way: Way; readonly next: string }[] = WAYS.flatMap((way) => {
    const next = past(table, from, way);
    return next ? [{ at: next, way, next }] : [];
  });
  for (let far = 1; front.length; far += 1) {
    const there = front.find((f) => f.at === to);
    if (there) return { way: there.way, next: there.next, far };
    front.forEach((f) => seen.add(f.at));
    front = front.flatMap((f) => WAYS.flatMap((way) => {
      const at = past(table, f.at, way);
      return at && !seen.has(at) ? [{ ...f, at }] : [];
    }));
  }
  return null;
}

// ---- TAs ---------------------------------------------------------------------------------------------

/** Where a TA goes from `on`: toward who called, else to a phone beside it that no other TA stands on or is headed for. */
function onward(s: PassbackState, on: string, before: string | null, goal: string | null, id: number): string {
  if (goal && goal !== on) return route(s.table, on, goal)?.next ?? on;
  const beside = WAYS.map((way) => past(s.table, on, way)).filter((u) => u !== null);
  const others = s.tas.filter((t) => t.id !== id);
  const free = beside.filter((u) => !others.some((t) => t.on === u || t.next === u));
  const fresh = (free.length ? free : beside).filter((u) => u !== before);
  return pick(s, fresh.length ? fresh : free.length ? free : beside);
}

function stand(s: PassbackState, id: number, on: string, before: string | null, goal: string | null, at: number): Ta {
  const there = goal === on ? null : goal;
  return {
    id, on, at, until: at + (there ? HURRY_MS : STAND_MS),
    from: before ? (WAYS.find((way) => past(s.table, on, way) === before) ?? null) : null,
    next: onward(s, on, before, there, id), goal: there,
  };
}

function enter(s: PassbackState, at: number): void {
  const free = s.table.seats.filter((u) => !s.tas.some((t) => t.on === u || t.next === u));
  s.tas.push(stand(s, s.nextId++, pick(s, free.length ? free : s.table.seats), null, null, at));
}

/** When each player with something in the open is caught, if nothing changes: the TA has to be there, and to have looked. */
function strikeAt(s: PassbackState, u: string): number | null {
  const out = desk(s, u).filter((t) => !t.under);
  const tas = s.tas.filter((t) => t.on === u);
  if (!out.length || !tas.length || caught(s, u)) return null;
  return Math.max(Math.min(...tas.map((t) => t.at)), Math.min(...out.map((t) => t.outAt)), sitter(s, u).calmUntil) + LOOK_MS;
}

/** What is loose goes to the nearest desk that can have it. The sheet and the phone are never lost: with no room anywhere they still land. */
function handOn(s: PassbackState, from: string, things: readonly Slip[], seats: readonly string[]): void {
  const i = Math.max(0, seats.indexOf(from));
  const near = [...seats.slice(i + 1), ...seats.slice(0, i).reverse()].filter((u) => u !== from);
  for (const held of things) {
    const t = { ...held };
    delete (t as { flew?: unknown }).flew;
    const to = near.find((u) => !caught(s, u) && desk(s, u).length < DESK) ?? (t.kind === 'note' ? undefined : (near.find((u) => !caught(s, u)) ?? near[0]));
    s.things = s.things.filter((x) => x.id !== t.id);
    if (to) s.things.push({ ...t, on: to, under: true });
  }
}

/** The TA takes the notes. The sheet and the phone go under the paper in time, or on to a neighbor when this was the last strike. */
function strike(s: PassbackState, u: string, at: number): void {
  const held = desk(s, u);
  s.things = s.things.filter((t) => t.on !== u || t.kind !== 'note').map((t) => (t.on === u ? { ...t, under: true } : t));
  change(s, u, { strikes: sitter(s, u).strikes + 1, calmUntil: at + CALM_MS, work: null });
  if (!caught(s, u)) return;
  handOn(s, u, held.filter((t) => t.kind !== 'note'), s.table.seats);
  settle(s, at);
}

// ---- The end -----------------------------------------------------------------------------------------

const calledOff = (s: PassbackState): boolean => s.table.seats.filter((u) => caught(s, u)).length >= calledOffAt(s.table.seats.length);
/** Everyone who still counts has passed. A snitch's and a saboteur's own papers do not count, and neither does a player who was caught. */
function allPassed(s: PassbackState): boolean {
  const left = s.table.seats.filter((u) => !caught(s, u) && !against(sitter(s, u).role));
  return left.length > 0 && !calledOff(s) && left.every((u) => rightOn(s, u) >= PASS_MARK);
}

function finish(s: PassbackState, at: number): void {
  s.passed = allPassed(s);
  s.tas = [];
  for (const u of s.table.seats) change(s, u, { work: null });
  const snitch = s.table.seats.some((u) => sitter(s, u).role === 'snitch');
  s.phase = snitch ? 'vote' : 'over';
  s.phaseAt = at;
  s.phaseEnds = at + (snitch ? VOTE_MS : 0);
}

/** The exam is over the moment it is decided: everyone has passed, or half the hall has been caught. */
function settle(s: PassbackState, at: number): void {
  if (s.phase === 'exam' && (calledOff(s) || allPassed(s))) finish(s, at);
}

function due(s: PassbackState): number | null {
  if (s.phase === 'over') return null;
  if (s.phase !== 'exam') return s.phaseEnds;
  return Math.min(s.phaseEnds, s.nextTaAt, ...s.tas.map((t) => t.until), ...s.table.seats.map((u) => strikeAt(s, u) ?? Infinity));
}

/** The one next thing that is due, at the moment it was due. */
function happen(s: PassbackState, at: number): void {
  if (s.phase === 'ready') {
    s.phase = 'exam';
    s.phaseAt = at;
    s.phaseEnds = at + EXAM_MS;
    s.nextTaAt = at + TA_FIRST_MS;
    return;
  }
  if (s.phase === 'vote') {
    s.phase = 'over';
    return;
  }
  const seen = s.table.seats.find((u) => (strikeAt(s, u) ?? Infinity) <= at);
  if (seen) return strike(s, seen, at);
  if (s.phaseEnds <= at) return finish(s, at);
  const ta = s.tas.find((t) => t.until <= at);
  if (ta) {
    s.tas = s.tas.map((t) => (t === ta ? stand(s, ta.id, ta.next, ta.on, ta.goal, at) : t));
    return;
  }
  const first = s.tas.length === 0;
  enter(s, at);
  if (first && s.table.seats.length >= TWO_TAS_FROM) enter(s, at);
  // One more each minute of the exam, by the exam's own clock.
  s.nextTaAt = s.phaseAt + (Math.floor((at - s.phaseAt) / TA_EVERY_MS) + 1) * TA_EVERY_MS;
}

// ---- Moves -------------------------------------------------------------------------------------------

export type PassbackMove =
  /** Start on a question; `done` a moment later writes the answer, `stop` lets go of it. */
  | { readonly t: 'work'; readonly q: number; readonly by: keyof typeof WORK_MS }
  | { readonly t: 'done' }
  | { readonly t: 'stop' }
  /** Write an answer of yours on a slip of paper. */
  | { readonly t: 'note'; readonly q: number }
  /** Write a note's answer on your own paper. It uses the note up. */
  | { readonly t: 'copy'; readonly id: number }
  | { readonly t: 'throw'; readonly id: number; readonly way: Way }
  /** Everything under the paper, or everything back out. */
  | { readonly t: 'hide' }
  | { readonly t: 'show' }
  /** Tap a phone on the seating plan, by seat: a page knows nobody's id. What it does is between you and your role. */
  | { readonly t: 'point'; readonly seat: number }
  | { readonly t: 'vote'; readonly seat: number };

const whole = (q: unknown): q is number => typeof q === 'number' && Number.isInteger(q) && q >= 0 && q < QUESTIONS;
/** What someone could answer question `q` with right now. */
function can(s: PassbackState, u: string, q: number, by: keyof typeof WORK_MS): boolean {
  if (by === 'head') return sitter(s, u).brain >= (s.questions[q]?.hard ?? Infinity);
  return desk(s, u).some((t) => t.kind === by && !t.under) && (by === 'phone' || s.sheet.includes(q));
}
const write = (s: PassbackState, u: string, q: number, letter: Letter, at: number): void => {
  change(s, u, { paper: sitter(s, u).paper.map((a, i) => (i === q ? letter : a)) });
  settle(s, at);
};

function point(s: PassbackState, me: string, to: string, at: number): boolean {
  const { role, left } = sitter(s, me);
  if (left < 1 || to === me) return false;
  if (role === 'snitch') {
    // The nearest TA turns toward that phone at once, and walks there over the phones between.
    const far = (t: Ta): number => (t.on === to ? 0 : (route(s.table, t.on, to)?.far ?? Infinity));
    const ta = [...s.tas].sort((a, b) => far(a) - far(b))[0];
    if (!ta) return false;
    const next = ta.on === to ? { ...ta, until: at + STAND_MS, goal: null } : { ...ta, goal: to, next: onward(s, ta.on, null, to, ta.id), until: Math.min(ta.until, at + HURRY_MS) };
    s.tas = s.tas.map((t) => (t === ta ? next : t));
  } else if (role === 'friend') {
    if (caught(s, to)) return false;
    const mine = sitter(s, me).paper;
    change(s, to, { paper: sitter(s, to).paper.map((a, q) => mine[q] ?? a), gift: at });
  } else return false;
  change(s, me, { left: left - 1 });
  settle(s, at);
  return true;
}

function play(s: PassbackState, me: string, raw: unknown, at: number): boolean {
  if (!s.table.seats.includes(me) || typeof raw !== 'object' || raw === null) return false;
  const m = raw as { readonly t?: unknown; readonly q?: unknown; readonly by?: unknown; readonly id?: unknown; readonly way?: unknown; readonly seat?: unknown };
  const them = typeof m.seat === 'number' ? s.table.seats[m.seat] : undefined;
  const you = sitter(s, me);
  if (m.t === 'vote') {
    if (s.phase !== 'vote' || !them || them === me) return false;
    change(s, me, { vote: them });
    if (s.table.seats.every((u) => sitter(s, u).vote !== null)) s.phase = 'over';
    return true;
  }
  if (s.phase !== 'exam') return false;
  const mine = desk(s, me);
  const thing = mine.find((t) => t.id === m.id);
  if (m.t === 'throw') {
    // Someone who was caught still passes things on, so nobody at the table is cut off from the rest.
    const way = WAYS.find((w) => w === m.way);
    if (!way || !thing || thing.under) return false;
    const sent = toss(s.table, thing, me, way, at, { dark: (u) => s.dark.includes(u), room: (u) => desk(s, u).length < DESK });
    if (!sent) return false;
    const q = thing.q === undefined ? undefined : s.questions[thing.q];
    const spoiled = you.role === 'saboteur' && sent.on !== me && q ? { letter: q.wrong } : {};
    s.things = s.things.map((t) => (t === thing ? { ...sent, ...spoiled, under: false, outAt: sent.on === me ? thing.outAt : at } : t));
    // A throw from a caught player's desk was under nobody's nose; the one it lands on has to see to it.
    return true;
  }
  if (caught(s, me)) return false;
  switch (m.t) {
    case 'work': {
      const by = (['head', 'sheet', 'phone'] as const).find((w) => w === m.by);
      if (!whole(m.q) || !by || !can(s, me, m.q, by)) return false;
      change(s, me, { work: { q: m.q, by, at } });
      return true;
    }
    case 'stop':
      if (!you.work) return false;
      change(s, me, { work: null });
      return true;
    case 'done': {
      const w = you.work;
      if (!w || at - w.at < WORK_MS[w.by] - SLACK_MS || !can(s, me, w.q, w.by)) return false;
      change(s, me, { work: null });
      write(s, me, w.q, (s.questions[w.q] as { key: Letter }).key, at);
      return true;
    }
    case 'note': {
      const letter = whole(m.q) ? you.paper[m.q] : null;
      if (!letter || mine.length >= DESK) return false;
      s.things.push({ id: s.nextId++, on: me, kind: 'note', q: m.q as number, letter, under: false, outAt: at });
      return true;
    }
    case 'copy':
      if (!thing || thing.under || thing.q === undefined || !thing.letter) return false;
      s.things = s.things.filter((t) => t !== thing);
      write(s, me, thing.q, thing.letter, at);
      return true;
    case 'hide':
    case 'show': {
      const under = m.t === 'hide';
      if (!mine.some((t) => t.under !== under)) return false;
      s.things = s.things.map((t) => (t.on === me && t.under !== under ? { ...t, under, outAt: at } : t));
      // What you were copying from is out of sight, so you have stopped copying.
      if (under && you.work && you.work.by !== 'head') change(s, me, { work: null });
      return true;
    }
    case 'point':
      return them !== undefined && point(s, me, them, at);
    default:
      return false;
  }
}

// ---- What a page is sent -----------------------------------------------------------------------------

export interface SlipView {
  readonly id: number;
  readonly kind: Slip['kind'];
  readonly q?: number;
  readonly letter?: Letter;
  readonly under: boolean;
  readonly flew?: { readonly by: Way; readonly at: number; readonly back?: 'dark' | 'full' };
}

/** A TA on the viewer's phone, or on the way to it (`at` is still to come). */
export interface TaView {
  readonly id: number;
  readonly at: number;
  readonly from: Way | null;
  /** When they leave and by which edge. Left out for one who has not arrived. */
  readonly until?: number;
  readonly to?: Way | null;
}

export interface PassbackView {
  readonly phase: PassbackState['phase'];
  readonly endsAt: number;
  /** The seating plan, in seat order: two rows, the front one first. */
  readonly seats: ReadonlyArray<{ readonly handle: string; readonly dark: boolean; readonly caught: boolean }>;
  /** How the exam went. Null until the bell. */
  readonly passed: boolean | null;
  /** How many have voted. Never who, or for whom. */
  readonly votes: number;
  readonly questions: readonly string[];
  /** The viewer's own phone. Null for someone watching. */
  readonly you: {
    readonly brain: number;
    readonly role: Role;
    /** Calls or copies still to spend. */
    readonly left: number;
    readonly strikes: number;
    readonly caught: boolean;
    readonly paper: readonly (Letter | null)[];
    /** What each question can be answered with right now, quickest to trust first. */
    readonly ways: ReadonlyArray<ReadonlyArray<keyof typeof WORK_MS>>;
    readonly work: Work | null;
    readonly things: readonly SlipView[];
    readonly edges: ReadonlyArray<{ readonly way: Way; readonly handle: string; readonly dark: boolean }>;
    readonly tas: readonly TaView[];
    /** When somebody filled in this paper. It does not say who. */
    readonly gift: number | null;
    /** The seat this player voted for. */
    readonly vote: number | null;
  } | null;
}

/** Everything, once it is over. */
export interface PassbackEnding {
  readonly passed: boolean;
  /** Half the hall was caught, so the exam was called off. */
  readonly calledOff: boolean;
  readonly sitters: ReadonlyArray<{ readonly handle: string; readonly role: Role; readonly brain: number; readonly right: number; readonly caught: boolean; readonly votes: number }>;
}

/** The player most votes point at, or null when it is a tie or nobody voted. */
function named(s: PassbackState): string | null {
  const count = (u: string): number => s.table.seats.filter((v) => sitter(s, v).vote === u).length;
  const most = Math.max(0, ...s.table.seats.map(count));
  const top = s.table.seats.filter((u) => count(u) === most);
  return most > 0 && top.length === 1 ? (top[0] as string) : null;
}

function scoreOf(s: PassbackState, u: string): number {
  const { role, vote } = sitter(s, u);
  const snitch = s.table.seats.find((x) => sitter(s, x).role === 'snitch');
  return (against(role) !== s.passed ? POINTS.side : 0) + (role !== 'snitch' && snitch && vote === snitch ? POINTS.named : 0) + (role === 'snitch' && named(s) !== u ? POINTS.hidden : 0);
}

const seen = (t: Slip): SlipView => ({
  id: t.id, kind: t.kind, under: t.under,
  ...(t.q === undefined ? {} : { q: t.q }),
  ...(t.letter === undefined ? {} : { letter: t.letter }),
  ...(t.flew ? { flew: { by: t.flew.by, at: t.flew.at, ...(t.flew.back ? { back: t.flew.back } : {}) } } : {}),
});

export const passback: PartyGame<PassbackState> = {
  id: 'passback',
  minPlayers: MIN_SITTERS,
  maxPlayers: MAX_SITTERS,

  start({ players, seed, at }) {
    const dice = { seed, rolls: 0 };
    const n = players.length;
    const brains = shuffled(dice, BRAINS.slice(0, n));
    const roles = shuffled(dice, rolesFor(n));
    const texts = shuffled(dice, TEXTS.map((_, i) => i));
    const questions = shuffled(dice, HARDNESS).map((hard, q) => {
      const key = pick(dice, LETTERS);
      return { text: texts[q] as number, hard, key, wrong: pick(dice, LETTERS.filter((l) => l !== key)) };
    });
    const unsolved = questions.findIndex((q) => q.hard > 5);
    const sheet = [unsolved, ...shuffled(dice, questions.map((_, q) => q).filter((q) => q !== unsolved)).slice(0, SHEET_HAS - 1)].sort((a, b) => a - b);
    const sitters: Record<string, Sitter> = {};
    players.forEach((u, i) => {
      const role = roles[i] as Role;
      sitters[u] = { brain: brains[i] as number, role, paper: questions.map(() => null), work: null, strikes: 0, calmUntil: 0, left: role === 'snitch' ? CALLS : role === 'friend' ? COPIES : 0, gift: null, vote: null };
    });
    // The sheet and the phone start with two different people, face down.
    const [a, b] = shuffled(dice, players) as [string, string];
    const thing = (id: number, on: string, kind: 'sheet' | 'phone'): Slip => ({ id, on, kind, under: true, outAt: at });
    return {
      ...dice, nextId: 3, table: { shape: 'rows', seats: [...players] }, dark: [], phase: 'ready', phaseAt: at, phaseEnds: at + READY_MS,
      questions, sheet, sitters, things: [thing(1, a, 'sheet'), thing(2, b, 'phone')], tas: [], nextTaAt: 0, passed: null,
    };
  },

  move(state, userId, move, at) {
    const s = copy(state);
    return play(s, userId, move, at) ? s : null;
  },

  tick(state, at) {
    let next = due(state);
    if (next === null || next > at) return state;
    const s = copy(state);
    for (; next !== null && next <= at; next = due(s)) happen(s, next);
    return s;
  },

  drop(state, userId, at) {
    const s = copy(passback.tick(state, at));
    if (s.phase === 'over' || !s.table.seats.includes(userId)) return s;
    const before = s.table.seats;
    const held = desk(s, userId);
    s.table = { ...s.table, seats: before.filter((u) => u !== userId) };
    handOn(s, userId, held, before);
    s.sitters = Object.fromEntries(Object.entries(s.sitters).filter(([u]) => u !== userId).map(([u, x]) => [u, x.vote === userId ? { ...x, vote: null } : x]));
    s.dark = s.dark.filter((u) => u !== userId);
    // The rows close up. A TA keeps to a phone that is still there and looks for the next one again.
    const tas = s.tas;
    s.tas = [];
    for (const t of tas) {
      const on = t.on === userId ? pick(s, s.table.seats) : t.on;
      const goal = t.goal === userId ? null : t.goal;
      s.tas.push({ ...t, on, at: t.on === userId ? at : t.at, from: null, goal, next: onward(s, on, null, goal, t.id) });
    }
    settle(s, at);
    if (s.phase === 'vote' && s.table.seats.every((u) => sitter(s, u).vote !== null)) s.phase = 'over';
    return s;
  },

  dark: (state, userIds) => ({ ...state, dark: [...userIds] }),
  deadline: due,

  view(state, viewer, name): PassbackView {
    const s = state;
    const you = viewer === null ? undefined : s.sitters[viewer];
    const edge = (from: string, to: string): Way | null => WAYS.find((way) => past(s.table, from, way) === to) ?? null;
    return {
      phase: s.phase, endsAt: s.phaseEnds,
      seats: s.table.seats.map((u) => ({ handle: name(u), dark: s.dark.includes(u), caught: caught(s, u) })),
      passed: s.passed,
      votes: s.table.seats.filter((u) => sitter(s, u).vote !== null).length,
      questions: s.questions.map((q) => TEXTS[q.text] as string),
      you: viewer === null || !you ? null : {
        brain: you.brain, role: you.role, left: you.left, strikes: you.strikes, caught: caught(s, viewer), paper: you.paper,
        ways: s.questions.map((_, q) => (['head', 'sheet', 'phone'] as const).filter((by) => can(s, viewer, q, by))),
        work: you.work,
        things: desk(s, viewer).map(seen),
        edges: WAYS.flatMap((way) => {
          const to = past(s.table, viewer, way);
          return to ? [{ way, handle: name(to), dark: s.dark.includes(to) }] : [];
        }),
        tas: s.tas.flatMap((t): TaView[] => [
          ...(t.on === viewer ? [{ id: t.id, at: t.at, from: t.from, until: t.until, to: edge(viewer, t.next) }] : []),
          ...(t.next === viewer && t.on !== viewer ? [{ id: t.id, at: t.until, from: edge(viewer, t.on) }] : []),
        ]),
        gift: you.gift,
        vote: you.vote === null ? null : s.table.seats.indexOf(you.vote),
      },
    };
  },

  results(s): readonly Result[] | null {
    if (s.phase !== 'over') return null;
    const scores = s.table.seats.map((userId) => ({ userId, score: scoreOf(s, userId) })).sort((a, b) => b.score - a.score);
    return scores.map((r) => ({ ...r, place: 1 + scores.findIndex((x) => x.score === r.score) }));
  },

  ending: (s, name): PassbackEnding => ({
    passed: s.passed === true,
    calledOff: calledOff(s),
    sitters: s.table.seats.map((u) => ({
      handle: name(u), role: sitter(s, u).role, brain: sitter(s, u).brain, right: rightOn(s, u), caught: caught(s, u),
      votes: s.table.seats.filter((v) => sitter(s, v).vote === u).length,
    })),
  }),
};
