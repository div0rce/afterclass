// @quad/core — Wrong Stop, which a campus may call by a name of its own (docs/WRONG_STOP.md): one bus, and
// every phone is one job on it. What you need to know is always on somebody else's phone.
//
// Pure. Each job is sent what it can see and nothing of the others. Every number a player can feel is in
// the first block. The server wakes once a second, so nothing here asks for an answer faster than that.
import { asMove, pickAt, roll, shuffled, whole } from './deal.js';
import type { PartyGame, Result } from './index.js';

export const MIN_CREW = 3;
export const MAX_CREW = 8;
export const FIRST_MS = 7_000;
/** Between two stops: what just happened, and your new job. */
export const SWAP_MS = 4_500;
/** How long the road is, stop by stop. */
export const legMs = (leg: number): number => Math.max(11_000, 19_000 - leg * 900);
export const doorsMs = (leg: number): number => Math.max(3_500, 6_000 - leg * 250);
/** Where the three signs of a leg go by, and the things in the road, as shares of it. */
export const SIGNS: readonly number[] = [0.4, 0.7, 1];
export const HAZARDS: readonly number[] = [0.25, 0.55, 0.85];
export const LANES = 3;
/** A honk clears a goose this long before the bus gets to it. */
export const HONK_MS = 3_000;
export const STRIKES = 3;
/** Crashes that make a strike. */
export const DENTS = 2;
/** The end of the line. */
export const LAST_STOP = 30;

export const STOPS: readonly string[] = ['Library', 'Gym', 'Stadium', 'Dining hall', 'The quad', 'Dorm row', 'Chem lab', 'Student center', 'Health center', 'Parking deck', 'Theater', 'Garden'];
export const RIDERS = ['tuba', 'pizza', 'plant', 'skateboard', 'goldfish', 'laundry', 'trophy', 'cone'] as const;
export const DOORS = ['front', 'back'] as const;

export type Duty = 'wheel' | 'horn' | 'cord' | 'doors' | 'near' | 'far' | 'who' | 'where';
/**
 * Who does what, by how many are on board. No phone ever has a job and the answer to it: the wheel is never
 * with the road, the cord never with the list or the signs, the doors never with the riders or the list.
 */
export const CREWS: Readonly<Record<number, readonly (readonly Duty[])[]>> = {
  3: [['wheel', 'who', 'where'], ['near', 'far', 'doors'], ['cord', 'horn']],
  4: [['wheel', 'who', 'where'], ['near', 'far'], ['cord', 'horn'], ['doors']],
  5: [['wheel'], ['near', 'far'], ['who', 'where'], ['cord', 'horn'], ['doors']],
  6: [['wheel'], ['near', 'far'], ['who', 'where'], ['cord'], ['doors'], ['horn']],
  7: [['wheel'], ['near', 'far'], ['who'], ['where'], ['cord'], ['doors'], ['horn']],
  8: [['wheel'], ['near'], ['far'], ['who'], ['where'], ['cord'], ['doors'], ['horn']],
};

export interface Hazard {
  readonly at: number;
  /** The one open lane, or null for a goose, which is in all of them. */
  readonly open: number | null;
}
export interface Leg {
  readonly from: number;
  readonly signs: ReadonlyArray<{ readonly at: number; readonly stop: number }>;
  /** Which of the signs somebody gets off at. */
  readonly target: number;
  readonly hazards: readonly Hazard[];
  /** Who is standing by each door. */
  readonly aboard: readonly [readonly number[], readonly number[]];
  readonly rider: number;
  readonly door: number;
}
export type Outcome = 'made' | 'early' | 'missed' | 'door';
export interface WrongStopState {
  readonly seed: string;
  readonly leg: number;
  readonly phase: 'swap' | 'drive' | 'doors' | 'over';
  readonly endsAt: number;
  readonly players: readonly string[];
  readonly road: Leg;
  readonly lane: number;
  readonly pulled: boolean;
  readonly honked: number;
  /** How many signs and hazards are behind the bus. */
  readonly past: number;
  readonly hit: number;
  readonly dents: number;
  readonly crashedAt: number;
  readonly strikes: number;
  readonly made: number;
  readonly last: Outcome | null;
}
export type WrongStopMove = { readonly t: 'steer'; readonly lane: number } | { readonly t: 'pull' } | { readonly t: 'honk' } | { readonly t: 'open'; readonly door: number };

function lay(seed: string, leg: number, from: number): Leg {
  const key = `${seed}:leg${leg}`;
  const ms = legMs(leg);
  const stops = shuffled(STOPS.map((_, i) => i), `${key}:stops`);
  const riders = shuffled(RIDERS.map((_, i) => i), `${key}:riders`);
  const door = pickAt(key, 'door', 2);
  const aboard = [riders.slice(0, 2), riders.slice(2, 4)] as const;
  let was = 1;
  const hazards = HAZARDS.slice(0, leg < 2 ? 2 : 3).map((share, i): Hazard => {
    const goose = leg > 0 && roll(key, `goose${i}`) < 0.3;
    // The open lane is never the one the last was: a bus that does nothing always hits something.
    const open = (was + 1 + pickAt(key, `lane${i}`, LANES - 1)) % LANES;
    if (!goose) was = open;
    return { at: from + Math.round(ms * share), open: goose ? null : open };
  });
  return { from, signs: SIGNS.map((share, i) => ({ at: from + Math.round(ms * share), stop: stops[i] as number })), target: pickAt(key, 'target', SIGNS.length), hazards, aboard, rider: aboard[door]?.[pickAt(key, 'rider', 2)] as number, door };
}

export const dutiesOf = (s: Pick<WrongStopState, 'players' | 'leg'>, userId: string): readonly Duty[] => {
  const seat = s.players.indexOf(userId);
  const crew = CREWS[s.players.length] ?? [];
  return seat < 0 ? [] : (crew[(seat + s.leg) % crew.length] ?? []);
};

function end(s: WrongStopState, last: Outcome, at: number): WrongStopState {
  const made = s.made + (last === 'made' ? 1 : 0);
  const strikes = s.strikes + (last === 'made' ? 0 : 1);
  return { ...s, made, strikes, last, phase: strikes >= STRIKES || made >= LAST_STOP ? 'over' : 'swap', endsAt: at + SWAP_MS, leg: s.leg + 1 };
}

const nextHazard = (s: WrongStopState): Hazard | undefined => s.road.hazards[s.hit];
function due(s: WrongStopState): number {
  return s.phase === 'drive' ? Math.min(s.road.signs[s.past]?.at ?? Infinity, nextHazard(s)?.at ?? Infinity) : s.endsAt;
}

function settle(s: WrongStopState): WrongStopState {
  const t = due(s);
  if (s.phase === 'swap') return { ...s, phase: 'drive', road: lay(s.seed, s.leg, t), lane: 1, pulled: false, honked: 0, past: 0, hit: 0, crashedAt: 0 };
  if (s.phase === 'doors') return end(s, 'door', t);
  const hazard = nextHazard(s);
  if (hazard && hazard.at === t) {
    const clear = hazard.open === null ? t - s.honked <= HONK_MS : hazard.open === s.lane;
    if (clear) return { ...s, hit: s.hit + 1 };
    const dents = (s.dents + 1) % DENTS;
    const strikes = s.strikes + (dents === 0 ? 1 : 0);
    return { ...s, hit: s.hit + 1, dents, strikes, crashedAt: t, ...(strikes >= STRIKES ? { phase: 'over' as const } : {}) };
  }
  if (s.pulled) return s.past === s.road.target ? { ...s, phase: 'doors', endsAt: t + doorsMs(s.leg) } : end(s, 'early', t);
  return s.past === s.road.target ? end(s, 'missed', t) : { ...s, past: s.past + 1 };
}

export interface WrongStopView {
  readonly phase: WrongStopState['phase'];
  readonly leg: number;
  readonly endsAt: number;
  readonly made: number;
  readonly strikes: number;
  readonly dents: number;
  readonly crashedAt: number;
  readonly last: Outcome | null;
  readonly crew: readonly string[];
  /** The jobs on this phone: the one to come while they swap. Empty for somebody watching. */
  readonly duties: readonly Duty[];
  /** Each is here only for the phone whose job it is. */
  readonly lane?: number;
  readonly road?: readonly Hazard[];
  readonly signs?: Leg['signs'];
  readonly aboard?: Leg['aboard'];
  readonly pulled?: boolean;
  readonly rider?: number;
  readonly stop?: number;
}
export interface WrongStopEnding {
  readonly made: number;
  readonly last: Outcome | null;
}

export const wrongstop: PartyGame<WrongStopState> = {
  id: 'wrongstop',
  minPlayers: MIN_CREW,
  maxPlayers: MAX_CREW,
  together: true,

  start: ({ players, seed, at }) => ({ seed, leg: 0, phase: 'swap', endsAt: at + FIRST_MS, players: shuffled(players, `${seed}:crew`), road: lay(seed, 0, at + FIRST_MS), lane: 1, pulled: false, honked: 0, past: 0, hit: 0, dents: 0, crashedAt: 0, strikes: 0, made: 0, last: null }),

  move(s, userId, raw, at) {
    const m = asMove(raw);
    const mine = dutiesOf(s, userId);
    if (m?.t === 'open' && s.phase === 'doors' && mine.includes('doors')) {
      const door = whole(m['door'], 0, 1);
      return door === null ? null : end(s, door === s.road.door ? 'made' : 'door', at);
    }
    if (s.phase !== 'drive') return null;
    if (m?.t === 'steer' && mine.includes('wheel')) {
      const lane = whole(m['lane'], 0, LANES - 1);
      // One lane at a time: a bus is not a fly.
      return lane === null || Math.abs(lane - s.lane) !== 1 ? null : { ...s, lane };
    }
    if (m?.t === 'pull' && mine.includes('cord') && !s.pulled) return { ...s, pulled: true };
    if (m?.t === 'honk' && mine.includes('horn')) return { ...s, honked: at };
    return null;
  },

  tick(s, at) {
    let now = s;
    while (now.phase !== 'over' && at >= due(now)) now = settle(now);
    return now;
  },

  /** A smaller crew is dealt new jobs, so this stretch of road starts again and costs nobody anything. */
  drop(s, userId, at) {
    const now = { ...s, players: s.players.filter((p) => p !== userId) };
    return s.phase === 'over' ? now : { ...now, phase: 'swap', endsAt: at + SWAP_MS, last: null };
  },

  deadline: (s) => (s.phase === 'over' ? null : due(s)),

  view(s, viewer, name): WrongStopView {
    const duties = viewer === null ? [] : dutiesOf(s, viewer);
    const driving = s.phase === 'drive' || s.phase === 'doors';
    const has = (d: Duty): boolean => driving && duties.includes(d);
    const road = s.road.hazards.filter((_, i) => has(i % 2 ? 'far' : 'near'));
    return {
      phase: s.phase, leg: s.leg, endsAt: s.phase === 'drive' ? 0 : s.endsAt, made: s.made, strikes: s.strikes, dents: s.dents, crashedAt: s.crashedAt, last: s.last, crew: s.players.map(name), duties,
      ...(has('wheel') ? { lane: s.lane } : {}),
      ...(has('near') || has('far') ? { road } : {}),
      ...(has('doors') ? { signs: s.road.signs } : {}),
      ...(has('cord') ? { aboard: s.road.aboard, pulled: s.pulled } : {}),
      ...(has('who') ? { rider: s.road.rider } : {}),
      ...(has('where') ? { stop: s.road.signs[s.road.target]?.stop as number } : {}),
    };
  },

  results: (s): readonly Result[] | null => (s.phase === 'over' ? s.players.map((userId) => ({ userId, score: s.made, place: 1 })) : null),

  ending: (s): WrongStopEnding => ({ made: s.made, last: s.last }),
};
