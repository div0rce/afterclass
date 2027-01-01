// @quad/core — Noise Complaint (docs/NOISE_COMPLAINT.md): every phone has the same beat to tap, except one.
//
// Pure. Who is faking is in nobody's `view` but their own until the vote is in, and the beat is not in
// theirs. Every number a player can feel is in the first block.
import { asMove, pickAt, roll, shuffled, whole } from './deal.js';
import { placed, type PartyGame, type Result } from './index.js';

export const MIN_BAND = 4;
export const MAX_BAND = 10;
export const READY_MS = 5_000;
export const BEAT_MS = 15_000;
export const VOTE_MS = 15_000;
export const STEAL_MS = 12_000;
export const SHOW_MS = 6_000;
/** A beat goes round this many steps. */
export const STEPS = 8;
/** One step, by round: faster each time, down to a floor. */
export const stepMs = (round: number): number => Math.max(220, 340 - round * 15);
/** Taps in a beat, by round. */
export const tapsIn = (round: number): number => Math.min(5, 3 + Math.floor(round / 2));
/** What the faker picks the real beat out of. */
export const CHOICES = 4;
export const AWAY_POINTS = 3;
export const STEAL_POINTS = 2;
export const SPOT_POINTS = 1;
export const KEPT_POINTS = 1;

export interface NoiseState {
  readonly seed: string;
  readonly round: number;
  readonly phase: 'ready' | 'beat' | 'vote' | 'steal' | 'show' | 'over';
  readonly endsAt: number;
  readonly players: readonly string[];
  /** Who still has to fake it. The first one is faking now. */
  readonly fakers: readonly string[];
  readonly rounds: number;
  /** When the beat starts, on the server's clock: every phone counts from here. */
  readonly downbeat: number;
  /** The steps to tap on, and the three beats it is hidden among. */
  readonly choices: readonly (readonly number[])[];
  readonly real: number;
  readonly votes: Readonly<Record<string, string>>;
  readonly stole: boolean | null;
  readonly scores: Readonly<Record<string, number>>;
}
export type NoiseMove = { readonly t: 'vote'; readonly who: number } | { readonly t: 'pick'; readonly i: number };

/** Four different beats, each starting on the one. */
function beats(key: string, taps: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; out.length < CHOICES; i += 1) {
    const rest = shuffled(Array.from({ length: STEPS - 1 }, (_, k) => k + 1), `${key}:beat${i}`).slice(0, taps - 1);
    const beat = [0, ...rest].sort((a, b) => a - b);
    // Evenly spaced is no beat at all, and the same beat twice is no choice.
    const even = beat.every((b, k) => (beat[k + 1] ?? STEPS) - b === STEPS / taps);
    if (!even && !out.some((o) => o.join() === beat.join())) out.push(beat);
  }
  return out;
}

function begin(s: NoiseState, at: number): NoiseState {
  const key = `${s.seed}:${s.round}`;
  return { ...s, phase: 'ready', endsAt: at + READY_MS, downbeat: at + READY_MS, choices: beats(key, tapsIn(s.round)), real: pickAt(key, 'real', CHOICES), votes: {}, stole: null };
}

const counts = (s: NoiseState, who: string): number => Object.values(s.votes).filter((v) => v === who).length;
/** More people named the faker than named anybody else. */
export const caught = (s: NoiseState): boolean => {
  const faker = s.fakers[0] as string;
  return counts(s, faker) > Math.max(0, ...s.players.filter((p) => p !== faker).map((p) => counts(s, p)));
};

function show(s: NoiseState, at: number, stole: boolean | null): NoiseState {
  const faker = s.fakers[0] as string;
  const scores = { ...s.scores };
  const give = (who: string, n: number): void => void (scores[who] = (scores[who] ?? 0) + n);
  for (const [by, who] of Object.entries(s.votes)) if (who === faker) give(by, SPOT_POINTS);
  if (stole === null) give(faker, AWAY_POINTS);
  else if (stole) give(faker, STEAL_POINTS);
  else for (const p of s.players) if (p !== faker) give(p, KEPT_POINTS);
  return { ...s, phase: 'show', endsAt: at + SHOW_MS, stole, scores };
}
const count = (s: NoiseState, at: number): NoiseState => (caught(s) ? { ...s, phase: 'steal', endsAt: at + STEAL_MS } : show(s, at, null));
const allIn = (s: NoiseState): boolean => s.players.every((p) => s.votes[p] !== undefined);

function next(s: NoiseState, at: number): NoiseState {
  const fakers = s.fakers.slice(1);
  return fakers.length ? begin({ ...s, fakers, round: s.round + 1 }, at) : { ...s, fakers, phase: 'over' };
}

function settle(s: NoiseState, at: number): NoiseState {
  if (s.phase === 'ready') return { ...s, phase: 'beat', endsAt: at + BEAT_MS };
  if (s.phase === 'beat') return { ...s, phase: 'vote', endsAt: at + VOTE_MS };
  if (s.phase === 'vote') return count(s, at);
  if (s.phase === 'steal') return show(s, at, false);
  return next(s, at);
}

export interface NoiseView {
  readonly phase: NoiseState['phase'];
  readonly endsAt: number;
  readonly round: number;
  readonly rounds: number;
  readonly people: readonly string[];
  readonly downbeat: number;
  readonly step: number;
  readonly you: { readonly seat: number; readonly fake: boolean; readonly beat: readonly number[] | null; readonly vote: number | null } | null;
  readonly voted: number;
  /** For the faker once they are caught: which of these was it. */
  readonly choices: readonly (readonly number[])[] | null;
  /** Once the vote is in. */
  readonly faker: string | null;
  readonly reveal: { readonly beat: readonly number[]; readonly stole: boolean | null; readonly votes: ReadonlyArray<{ readonly handle: string; readonly votes: number }> } | null;
}
export interface NoiseEnding {
  readonly scores: ReadonlyArray<{ readonly handle: string; readonly score: number }>;
}

export const noise: PartyGame<NoiseState> = {
  id: 'noise',
  minPlayers: MIN_BAND,
  maxPlayers: MAX_BAND,

  start: ({ players, seed, at }) => begin({ seed, round: 0, phase: 'ready', endsAt: at, players: [...players], fakers: shuffled(players, `${seed}:fakers:${roll(seed, 'fakers')}`), rounds: players.length, downbeat: at, choices: [], real: 0, votes: {}, stole: null, scores: {} }, at),

  move(s, userId, raw, at) {
    const m = asMove(raw);
    if (m?.t === 'vote' && s.phase === 'vote') {
      const who = s.players[whole(m['who'], 0, s.players.length - 1) ?? -1];
      if (!who || who === userId || s.votes[userId] !== undefined) return null;
      const now = { ...s, votes: { ...s.votes, [userId]: who } };
      return allIn(now) ? count(now, at) : now;
    }
    if (m?.t === 'pick' && s.phase === 'steal' && userId === s.fakers[0]) {
      const i = whole(m['i'], 0, CHOICES - 1);
      return i === null ? null : show(s, at, i === s.real);
    }
    return null;
  },

  tick(s, at) {
    let now = s;
    while (now.phase !== 'over' && at >= now.endsAt) now = settle(now, now.endsAt);
    return now;
  },

  /** A round whose faker left is over, and nobody gets anything for it. */
  drop(s, userId, at) {
    // Once the votes are counted they stay as they were counted, whoever leaves after.
    const votes = s.phase === 'steal' || s.phase === 'show' ? s.votes : Object.fromEntries(Object.entries(s.votes).filter(([by, who]) => by !== userId && who !== userId));
    const now: NoiseState = { ...s, players: s.players.filter((p) => p !== userId), votes };
    if (s.phase === 'over') return now;
    if (s.fakers[0] === userId) return next(now, at);
    const on = { ...now, fakers: s.fakers.filter((p) => p !== userId), rounds: s.rounds - (s.fakers.includes(userId) ? 1 : 0) };
    return on.phase === 'vote' && allIn(on) ? count(on, at) : on;
  },

  deadline: (s) => (s.phase === 'over' ? null : s.endsAt),

  view(s, viewer, name): NoiseView {
    const seat = viewer === null ? -1 : s.players.indexOf(viewer);
    const faker = s.fakers[0] ?? '';
    const fake = seat >= 0 && viewer === faker;
    const vote = viewer === null ? undefined : s.votes[viewer];
    const open = s.phase === 'steal' || s.phase === 'show';
    return {
      phase: s.phase, endsAt: s.endsAt, round: s.round, rounds: s.rounds, people: s.players.map(name), downbeat: s.downbeat, step: stepMs(s.round),
      you: seat < 0 ? null : { seat, fake, beat: fake ? null : (s.choices[s.real] as readonly number[]), vote: vote === undefined ? null : s.players.indexOf(vote) },
      voted: Object.keys(s.votes).length,
      choices: fake && s.phase === 'steal' ? s.choices : null,
      faker: open ? name(faker) : null,
      reveal: s.phase === 'show' ? { beat: s.choices[s.real] as readonly number[], stole: s.stole, votes: s.players.map((p) => ({ handle: name(p), votes: counts(s, p) })) } : null,
    };
  },

  results: (s): readonly Result[] | null => (s.phase === 'over' ? placed(s.players.map((userId) => ({ userId, score: s.scores[userId] ?? 0 }))) : null),

  ending: (s, name): NoiseEnding => ({ scores: s.players.map((p) => ({ handle: name(p), score: s.scores[p] ?? 0 })).sort((a, b) => b.score - a.score) }),
};
