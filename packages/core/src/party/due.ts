// @quad/core — Due at 11:59 (docs/DUE.md): a group project with two minutes left. Everyone owns one part,
// the pieces of it land on other people's phones, and somebody's battery is always dying.
//
// Pure. A piece names the one player whose phone it is on, or nobody once it is in its part, so it is never
// in two places. Every number a player can feel is in the first block.
import { asMove, pickAt, shuffled, whole } from './deal.js';
import type { PartyGame, Result } from './index.js';

export const MIN_GROUP = 3;
export const MAX_GROUP = 8;
/** What each assignment of the semester gives you. It is always due at 11:59. */
export const TIME_MS: readonly number[] = [120_000, 100_000, 85_000, 70_000, 60_000];
export const READY_MS = 4_000;
export const GRADE_MS = 6_000;
/** Pieces a part needs, and how many a phone holds. */
export const PIECES = 3;
export const SCREEN = 4;
/** From the red battery to a dark phone, how long it stays dark, and the rest before the next one. */
export const BATTERY_MS = 16_000;
export const DARK_MS = 10_000;
export const REST_MS = 5_000;
/** Everyone's Submit has to land inside this. */
export const TOGETHER_MS = 1_200;
export const PARTS = ['Intro', 'Data', 'Slides', 'Sources', 'Ending', 'Charts', 'Survey', 'Title page'] as const;
/** The least share of the clock left for each grade, and what it is worth. Nothing handed in is an F. */
export const GRADES: ReadonlyArray<readonly [least: number, grade: string, worth: number]> = [[0.5, 'A', 4], [0.35, 'B+', 3.5], [0.2, 'B', 3], [0.1, 'C', 2], [0, 'D', 1]];

export interface Piece {
  readonly id: number;
  /** The player whose part it belongs to. */
  readonly of: string;
  /** The player whose phone it is on; null once it is in the part. */
  readonly on: string | null;
  /** Who threw it last, and when, for drawing it arrive. `back` when it bounced. */
  readonly flew?: { readonly from: string; readonly at: number; readonly back?: 'dark' | 'full' };
}
export interface DueState {
  readonly seed: string;
  readonly rolls: number;
  readonly round: number;
  readonly phase: 'ready' | 'work' | 'submit' | 'grade' | 'over';
  /** When this phase ends by itself. In `work` and `submit`, 11:59. */
  readonly endsAt: number;
  readonly players: readonly string[];
  /** Which part each player owns. */
  readonly parts: Readonly<Record<string, number>>;
  readonly pieces: readonly Piece[];
  /** The one charger, on somebody's phone. */
  readonly charger: string;
  /** Whose battery is going, and when it is gone. Null between two of them, until `nextLow`. */
  readonly low: { readonly who: string; readonly dies: number } | null;
  readonly nextLow: number;
  readonly dead: { readonly who: string; readonly until: number } | null;
  /** Phones that are locked. */
  readonly away: readonly string[];
  readonly press: { readonly at: number; readonly who: readonly string[] } | null;
  /** Times the group has pressed out of step in this assignment. */
  readonly misses: number;
  readonly grades: readonly string[];
}
export type DueMove = { readonly t: 'throw'; readonly id: number; readonly to: number } | { readonly t: 'charger'; readonly to: number } | { readonly t: 'submit' };

export const worth = (grade: string): number => GRADES.find((g) => g[1] === grade)?.[2] ?? 0;
export const gpa = (grades: readonly string[]): number => (grades.length ? Math.round((grades.reduce((a, g) => a + worth(g), 0) / grades.length) * 100) / 100 : 0);
export const gradeFor = (left: number, whole: number): string => (left <= 0 ? 'F' : (GRADES.find((g) => left / whole >= g[0])?.[1] ?? 'D'));

const on = (s: DueState, who: string): number => s.pieces.filter((p) => p.on === who).length;
const dark = (s: DueState, who: string): boolean => s.away.includes(who) || s.dead?.who === who;
const done = (s: DueState): boolean => s.pieces.every((p) => p.on === null);

/** A new assignment: two or three pieces on every phone, and none of them any use to whoever has them. */
function assign(s: DueState, round: number, at: number): DueState {
  const key = `${s.seed}:${round}`;
  const n = s.players.length;
  const pieces = shuffled(s.players.flatMap((of) => Array.from({ length: PIECES }, () => of)), `${key}:pieces`).map((of, id) => ({ id, of, on: of as string | null }));
  // Each player's three go to the next players round, so nobody starts with their own and no screen starts full.
  const given: Record<string, number> = {};
  const dealt = pieces.map((p) => {
    const k = (given[p.of] = (given[p.of] ?? 0) + 1);
    const step = 1 + ((k - 1 + pickAt(key, 'step', n - 1)) % (n - 1));
    return { ...p, on: s.players[(s.players.indexOf(p.of) + step) % n] as string };
  });
  const order = shuffled(s.players, `${key}:parts`);
  return { ...s, round, phase: 'ready', endsAt: at + READY_MS, parts: Object.fromEntries(order.map((p, i) => [p, i])), pieces: dealt, charger: order[0] as string, low: null, nextLow: 0, dead: null, press: null, misses: 0 };
}

function grade(s: DueState, at: number): DueState {
  return { ...s, phase: 'grade', endsAt: at + GRADE_MS, grades: [...s.grades, done(s) && s.phase === 'submit' ? gradeFor(s.endsAt - at, TIME_MS[s.round] as number) : 'F'], low: null, dead: null, press: null };
}

/** Everything is in: the batteries stop, and it is down to one key. */
const finish = (s: DueState): DueState => (s.phase === 'work' && done(s) ? { ...s, phase: 'submit', low: null, dead: null, press: null } : s);

/** They did not press together: one piece falls out of the paper and lands on somebody's phone. */
function slip(s: DueState): DueState {
  const i = pickAt(s.seed, `slip${s.rolls}`, s.pieces.length);
  const lost = s.pieces[i] as Piece;
  const others = s.players.filter((p) => p !== lost.of);
  const to = others[pickAt(s.seed, `to${s.rolls}`, others.length)] as string;
  const at = (s.press?.at ?? 0) + TOGETHER_MS;
  return { ...s, rolls: s.rolls + 1, phase: 'work', press: null, misses: s.misses + 1, nextLow: at + REST_MS, pieces: s.pieces.map((p) => (p === lost ? { id: p.id, of: p.of, on: to } : p)) };
}

function nextLow(s: DueState, at: number): DueState {
  // Never the one holding the charger: it has to cross the room.
  const from = s.players.filter((p) => p !== s.charger && !s.away.includes(p));
  const who = from[pickAt(s.seed, `low${s.rolls}`, from.length)];
  return who ? { ...s, rolls: s.rolls + 1, low: { who, dies: at + BATTERY_MS } } : { ...s, nextLow: at + REST_MS };
}

/** When the next thing in an assignment happens by itself. */
function due(s: DueState): number {
  if (s.phase === 'submit') return Math.min(s.endsAt, s.press ? s.press.at + TOGETHER_MS : Infinity);
  if (s.phase !== 'work') return s.endsAt;
  return Math.min(s.endsAt, s.dead?.until ?? Infinity, s.low?.dies ?? (s.dead ? Infinity : s.nextLow));
}

function settle(s: DueState, at: number): DueState {
  const t = due(s);
  if (s.phase === 'ready') return { ...s, phase: 'work', endsAt: t + (TIME_MS[s.round] as number), nextLow: t + REST_MS };
  if (s.phase === 'grade') return s.round + 1 < TIME_MS.length ? assign(s, s.round + 1, t) : { ...s, phase: 'over' };
  if (t >= s.endsAt) return grade(s, t);
  if (s.phase === 'submit') return slip(s);
  if (s.dead && t >= s.dead.until) return { ...s, dead: null, nextLow: t + REST_MS };
  if (s.low && t >= s.low.dies) return { ...s, dead: { who: s.low.who, until: t + DARK_MS }, low: null };
  return nextLow(s, Math.min(t, at));
}

const pressed = (s: DueState, at: number): DueState => (s.press && s.players.every((p) => s.away.includes(p) || s.press?.who.includes(p)) ? grade(s, at) : s);

export interface DueView {
  readonly phase: DueState['phase'];
  readonly round: number;
  readonly endsAt: number;
  /** How long this assignment gives. */
  readonly time: number;
  /**
   * Everybody, in the order a move counts them. Which part each of them owns, and whose battery is going, is
   * only on their own phone: somebody has to say it out loud.
   */
  readonly group: ReadonlyArray<{ readonly handle: string; readonly have: number; readonly dark: boolean; readonly pressed: boolean }>;
  readonly you: {
    readonly seat: number;
    readonly part: number;
    readonly pieces: ReadonlyArray<{ readonly id: number; readonly part: number; readonly flew?: { readonly at: number; readonly back?: 'dark' | 'full' } }>;
    readonly charger: boolean;
    readonly dies: number | null;
    readonly deadUntil: number | null;
  } | null;
  readonly misses: number;
  readonly grades: readonly string[];
}
export interface DueEnding {
  readonly grades: readonly string[];
  readonly gpa: number;
}

export const due1159: PartyGame<DueState> = {
  id: 'due',
  minPlayers: MIN_GROUP,
  maxPlayers: MAX_GROUP,
  together: true,

  start({ players, seed, at }) {
    return assign({ seed, rolls: 0, round: 0, phase: 'ready', endsAt: at, players: [...players], parts: {}, pieces: [], charger: '', low: null, nextLow: 0, dead: null, away: [], press: null, misses: 0, grades: [] }, 0, at);
  },

  move(s, userId, raw, at) {
    const m = asMove(raw);
    if (!m || dark(s, userId)) return null;
    if (m.t === 'submit') {
      if (s.phase !== 'submit' || s.press?.who.includes(userId)) return null;
      return pressed({ ...s, press: { at: s.press?.at ?? at, who: [...(s.press?.who ?? []), userId] } }, at);
    }
    const seat = whole(m['to'], 0, s.players.length - 1);
    const to = seat === null ? undefined : s.players[seat];
    if (s.phase !== 'work' || to === undefined || to === userId) return null;
    if (m.t === 'charger') {
      if (s.charger !== userId || dark(s, to)) return null;
      const saved = s.low?.who === to;
      return { ...s, charger: to, ...(saved ? { low: null, nextLow: at + REST_MS } : {}) };
    }
    const piece = m.t === 'throw' ? s.pieces.find((p) => p.id === m['id'] && p.on === userId) : undefined;
    if (!piece) return null;
    const back = dark(s, to) ? ('dark' as const) : piece.of !== to && on(s, to) >= SCREEN ? ('full' as const) : null;
    const moved: Piece = back ? { ...piece, flew: { from: userId, at, back } } : { ...piece, on: piece.of === to ? null : to, flew: { from: userId, at } };
    return finish({ ...s, pieces: s.pieces.map((p) => (p === piece ? moved : p)) });
  },

  tick(s, at) {
    let now = s;
    while (now.phase !== 'over' && at >= due(now)) now = settle(now, at);
    return now;
  },

  dark(s, userIds, at) {
    return pressed({ ...s, away: s.players.filter((p) => userIds.includes(p)) }, at);
  },

  /** Their part goes with them, and what was on their phone lands on whoever has the most room. */
  drop(s, userId, at) {
    const players = s.players.filter((p) => p !== userId);
    let now: DueState = { ...s, players, away: s.away.filter((p) => p !== userId), pieces: s.pieces.filter((p) => p.of !== userId), low: s.low?.who === userId ? null : s.low, dead: s.dead?.who === userId ? null : s.dead, nextLow: Math.max(s.nextLow, at + REST_MS) };
    if (!players.length) return now;
    for (const p of now.pieces.filter((x) => x.on === userId)) {
      const to = [...players].sort((a, b) => on(now, a) - on(now, b) || players.indexOf(a) - players.indexOf(b)).find((x) => x !== p.of) as string;
      now = { ...now, pieces: now.pieces.map((x) => (x.id === p.id ? { id: p.id, of: p.of, on: to } : x)) };
    }
    if (now.charger === userId) now = { ...now, charger: players[0] as string, low: now.low?.who === players[0] ? null : now.low };
    return pressed(finish(now), at);
  },

  deadline: (s) => (s.phase === 'over' ? null : due(s)),

  view(s, viewer, name): DueView {
    const seat = viewer === null ? -1 : s.players.indexOf(viewer);
    const who = viewer as string;
    return {
      phase: s.phase, round: s.round, endsAt: s.endsAt, time: TIME_MS[s.round] as number, misses: s.misses, grades: s.grades,
      group: s.players.map((p) => ({ handle: name(p), have: s.pieces.filter((x) => x.of === p && x.on === null).length, dark: dark(s, p), pressed: s.press?.who.includes(p) ?? false })),
      you: seat < 0 ? null : {
        seat,
        part: s.parts[who] ?? 0,
        pieces: s.pieces.filter((p) => p.on === who).map((p) => ({ id: p.id, part: s.parts[p.of] ?? 0, ...(p.flew ? { flew: { at: p.flew.at, ...(p.flew.back ? { back: p.flew.back } : {}) } } : {}) })),
        charger: s.charger === who,
        dies: s.low?.who === who ? s.low.dies : null,
        deadUntil: s.dead?.who === who ? s.dead.until : null,
      },
    };
  },

  results: (s): readonly Result[] | null => (s.phase === 'over' ? s.players.map((userId) => ({ userId, score: Math.round(gpa(s.grades) * 100), place: 1 })) : null),

  ending: (s): DueEnding => ({ grades: s.grades, gpa: gpa(s.grades) }),
};
