// @quad/core — Read the Room (docs/READ_THE_ROOM.md): one person puts themselves somewhere between two ends,
// everyone else guesses where, and every guess drops on the line at once.
//
// Pure. Where somebody put themselves is a secret until the guesses are in: `view` is the only way out of
// the state, and it tells it to nobody else before then. Every number a player can feel is in the first block.
import { asMove, shuffled, whole } from './deal.js';
import { placed, type PartyGame, type Result } from './index.js';

export const MIN_READERS = 3;
export const MAX_READERS = 12;
export const PLACE_MS = 25_000;
export const GUESS_MS = 15_000;
export const SHOW_MS = 7_000;
/** The line runs from 0, the top end, to this. */
export const LINE = 100;
/** A guess this close is near. */
export const NEAR = 12;
export const CLOSEST_POINTS = 3;
export const NEAR_POINTS = 1;
/** How many questions the person on the spot can turn down. */
export const SKIPS = 2;

/** The two ends of a line: the top of the phone, then the bottom. About habits, never bodies, sex, money or drinking. */
export const LINES: ReadonlyArray<readonly [top: string, bottom: string]> = [
  ['Dead on day one of a zombie apocalypse', 'Last one alive'],
  ['Texts back in four seconds', 'Texts back in four days'],
  ['Could host a game show', 'Could hide for a week'],
  ['Asleep by ten', 'Awake when the birds start'],
  ['Cries at commercials', 'Did not cry at the dog movie'],
  ['Would survive prison', 'Would cry in the van there'],
  ['Reads the syllabus', 'What syllabus'],
  ['Packed a week early', 'Packing in the car'],
  ['Shares their fries', 'Counts their fries'],
  ['Would fight a goose', 'Would run from a duck'],
  ['Forgives by dinner', 'Still mad about third grade'],
  ['Three alarms and up', 'Nine alarms and late'],
  ['Returns the cart', 'Leaves it in a parking spot'],
  ['Good liar', 'Goes red and confesses'],
  ['Takes the stairs', 'Waits for the elevator to go down one floor'],
  ['Would win a reality show', 'Voted out first'],
  ['Zero unread emails', '11,482 unread emails'],
  ['Talks to the driver', 'Headphones with nothing playing'],
  ['Orders the usual', 'Orders a mystery'],
  ['Finds the movie clue first', 'Who is that again?'],
  ['Kills the spider', 'Moves out'],
  ['Studied for two weeks', 'Studied on the walk over'],
  ['Brings snacks for everyone', 'Eats yours'],
  ['Knows the way', 'Lost in their own building'],
  ['Laughs at the wrong moment', 'Could read the news'],
  ['Would return the wallet', 'Would return most of the wallet'],
  ['Sings in front of people', 'Mouths happy birthday'],
  ['Plans the trip', 'Shows up to the trip'],
  ['Battery at 90', 'Battery at 4, no charger'],
  ['Would eat it off the floor', 'Smells the milk twice'],
  ['Runs for the bus', 'There will be another bus'],
  ['Wins every argument', 'Agrees so it ends'],
  ['Would touch the wet paint', 'Reads the sign aloud'],
  ['Same hoodie all week', 'Two outfits before noon'],
  ['Tells the whole plane story', 'Fine, it was fine'],
  ['Ghost? Let’s talk to it', 'Ghost? New house'],
  ['Claps when the plane lands', 'Already standing in the aisle'],
  ['Would be a great parent', 'Forgot the plant existed'],
  ['Tells you first', 'You find out from someone else'],
  ['Good at cards', 'Shows everyone their cards'],
  ['Would get lost on purpose', 'Shares their location at all times'],
  ['Starts the group project', 'Says “looks good” at the end'],
  ['Dances first', 'Guards the coats'],
  ['Would try the ghost pepper', 'Mild, and water'],
  ['Remembers every birthday', 'Happy belated'],
  ['Could run a small country', 'Could not run a bath'],
  ['Takes one photo', 'Takes ninety and posts none'],
  ['Spoils the ending', 'Would take it to the grave'],
];

export interface Guess {
  readonly by: string;
  readonly of: string;
  readonly off: number;
}
export interface ReadroomState {
  readonly seed: string;
  readonly phase: 'place' | 'guess' | 'show' | 'over';
  readonly endsAt: number;
  readonly players: readonly string[];
  /** Who is still to be on the spot. The first one is on it now. */
  readonly queue: readonly string[];
  readonly turn: number;
  readonly turns: number;
  readonly deck: readonly number[];
  readonly skips: number;
  readonly spot: number | null;
  readonly guesses: Readonly<Record<string, number>>;
  /** How far off the closest guess was, from the reveal on: what was paid stays what is shown, whoever leaves. */
  readonly best: number | null;
  readonly scores: Readonly<Record<string, number>>;
  /** Every guess made tonight, for who read whom at the end. */
  readonly reads: readonly Guess[];
}
export type ReadroomMove = { readonly t: 'place'; readonly x: number } | { readonly t: 'guess'; readonly x: number } | { readonly t: 'skip' };

const points = (off: number, best: number): number => (off === best ? CLOSEST_POINTS : off <= NEAR ? NEAR_POINTS : 0);

function reveal(s: ReadroomState, at: number): ReadroomState {
  const of = s.queue[0] as string;
  const offs = Object.entries(s.guesses).map(([by, x]) => ({ by, of, off: Math.abs(x - (s.spot as number)) }));
  const best = Math.min(...offs.map((g) => g.off));
  const scores = { ...s.scores };
  for (const g of offs) scores[g.by] = (scores[g.by] ?? 0) + points(g.off, best);
  return { ...s, phase: 'show', endsAt: at + SHOW_MS, scores, best, reads: [...s.reads, ...offs] };
}

/** The next person is on the spot, or that was everyone. */
function next(s: ReadroomState, at: number): ReadroomState {
  const queue = s.queue.slice(1);
  if (!queue.length) return { ...s, queue, phase: 'over' };
  return { ...s, queue, turn: s.turn + 1, deck: s.deck.slice(1), phase: 'place', endsAt: at + PLACE_MS, spot: null, guesses: {}, best: null, skips: SKIPS };
}

const allIn = (s: ReadroomState): boolean => s.players.every((p) => p === s.queue[0] || s.guesses[p] !== undefined);

export interface Pair {
  readonly a: string;
  readonly b: string;
  /** How far off they were about each other, on average. */
  readonly off: number;
}
/** Two people who each guessed the other, from the closest pair to the furthest. */
export function pairs(reads: readonly Guess[]): Pair[] {
  const out: Pair[] = [];
  for (const g of reads) {
    const back = reads.find((x) => x.by === g.of && x.of === g.by);
    if (back && g.by < g.of) out.push({ a: g.by, b: g.of, off: Math.round((g.off + back.off) / 2) });
  }
  return out.sort((x, y) => x.off - y.off);
}

export interface ReadroomView {
  readonly phase: ReadroomState['phase'];
  readonly endsAt: number;
  readonly turn: number;
  readonly turns: number;
  readonly on: string;
  readonly line: readonly [string, string];
  /** You are the one on the spot. */
  readonly yours: boolean;
  readonly skips: number;
  /** Where you put yourself, or where you guessed. */
  readonly mine: number | null;
  /** Who has guessed. Where comes with the reveal. */
  readonly locked: readonly string[];
  readonly spot: number | null;
  readonly drops: ReadonlyArray<{ readonly handle: string; readonly x: number; readonly points: number }>;
  readonly scores: ReadonlyArray<{ readonly handle: string; readonly score: number }>;
}
export interface ReadroomEnding {
  readonly best: Pair | null;
  readonly worst: Pair | null;
  readonly scores: ReadonlyArray<{ readonly handle: string; readonly score: number }>;
}

const board = (s: ReadroomState, name: (id: string) => string): { handle: string; score: number }[] => s.players.map((p) => ({ handle: name(p), score: s.scores[p] ?? 0 })).sort((a, b) => b.score - a.score);

export const readroom: PartyGame<ReadroomState> = {
  id: 'readroom',
  minPlayers: MIN_READERS,
  maxPlayers: MAX_READERS,

  start: ({ players, seed, at }) => ({
    seed, phase: 'place', endsAt: at + PLACE_MS, players: [...players], queue: shuffled(players, `${seed}:order`), turn: 1, turns: players.length,
    deck: shuffled(LINES.map((_, i) => i), `${seed}:lines`), skips: SKIPS, spot: null, guesses: {}, best: null, scores: Object.fromEntries(players.map((p) => [p, 0])), reads: [],
  }),

  move(s, userId, raw, at) {
    const m = asMove(raw);
    const on = s.queue[0] === userId;
    if (m?.t === 'skip' && on && s.phase === 'place' && s.skips > 0) return { ...s, deck: s.deck.slice(1), skips: s.skips - 1, endsAt: at + PLACE_MS };
    const x = whole(m?.['x'], 0, LINE);
    if (x === null) return null;
    if (m?.t === 'place' && on && s.phase === 'place') return { ...s, spot: x, phase: 'guess', endsAt: at + GUESS_MS };
    if (m?.t === 'guess' && !on && s.phase === 'guess' && s.guesses[userId] === undefined) {
      const now = { ...s, guesses: { ...s.guesses, [userId]: x } };
      return allIn(now) ? reveal(now, at) : now;
    }
    return null;
  },

  tick(s, at) {
    let now = s;
    while (now.phase !== 'over' && at >= now.endsAt) now = now.phase === 'guess' ? (Object.keys(now.guesses).length ? reveal(now, now.endsAt) : next(now, now.endsAt)) : next(now, now.endsAt);
    return now;
  },

  drop(s, userId, at) {
    const players = s.players.filter((p) => p !== userId);
    const guesses = Object.fromEntries(Object.entries(s.guesses).filter(([p]) => p !== userId));
    const scores = Object.fromEntries(Object.entries(s.scores).filter(([p]) => p !== userId));
    const reads = s.reads.filter((g) => g.by !== userId && g.of !== userId);
    const now = { ...s, players, guesses, scores, reads };
    if (s.phase === 'over') return now;
    const turns = s.turns - (s.queue.slice(1).includes(userId) ? 1 : 0);
    if (s.queue[0] === userId) return next(now, at);
    const on = { ...now, turns, queue: s.queue.filter((p) => p !== userId) };
    return on.phase === 'guess' && allIn(on) && Object.keys(guesses).length ? reveal(on, at) : on;
  },

  deadline: (s) => (s.phase === 'over' ? null : s.endsAt),

  view(s, viewer, name): ReadroomView {
    const on = s.queue[0] ?? '';
    const yours = viewer !== null && viewer === on;
    const open = s.phase === 'show';
    return {
      phase: s.phase, endsAt: s.endsAt, turn: s.turn, turns: s.turns, on: name(on), line: LINES[s.deck[0] ?? 0] as readonly [string, string], yours, skips: yours ? s.skips : 0,
      mine: viewer === null ? null : yours ? s.spot : (s.guesses[viewer] ?? null),
      locked: Object.keys(s.guesses).map(name),
      spot: open ? s.spot : null,
      drops: open ? Object.entries(s.guesses).map(([p, x]) => ({ handle: name(p), x, points: points(Math.abs(x - (s.spot as number)), s.best ?? 0) })) : [],
      scores: board(s, name),
    };
  },

  results: (s): readonly Result[] | null => (s.phase === 'over' ? placed(s.players.map((userId) => ({ userId, score: s.scores[userId] ?? 0 }))) : null),

  ending(s, name): ReadroomEnding {
    const all = pairs(s.reads).map((p) => ({ ...p, a: name(p.a), b: name(p.b) }));
    return { best: all[0] ?? null, worst: all.length > 1 ? (all.at(-1) as Pair) : null, scores: board(s, name) };
  },
};
