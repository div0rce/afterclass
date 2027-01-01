// @quad/core — Fire Alarm (docs/FIRE_ALARM.md): one alarm is going off in the room. Whoever has it does
// its job, throws it at somebody by name, and hopes.
//
// Pure. When it blows is a secret: it is in no `view`, and the game wakes every second whether anything is
// due or not, so the room's own deadline does not give it away either.
import { asMove, pickAt, roll, whole } from './deal.js';
import { placed, type PartyGame, type Result } from './index.js';

export const MIN_ALARMED = 3;
export const MAX_ALARMED = 12;
export const READY_MS = 4_000;
export const BOOM_MS = 4_000;
/** The alarm blows this long after a round starts, in whole seconds. */
export const FUSE_MIN_S = 10;
export const FUSE_MAX_S = 25;
/** Three lives, or two when there are so many people that three would take all night. */
export const LIVES = 3;
export const CROWD = 7;
export const CROWD_LIVES = 2;
/** How long the detector is covered, and both corners are held. */
export const COVER_MS = 1_500;
export const CORNERS_MS = 1_200;
/** A phone and the server are never quite on the same clock. */
export const SLACK_MS = 150;
export const SWITCHES = 5;
/** A cheap shot: how long the smoke stays on somebody's phone. One a round for each player who is out. */
export const SMOKE_MS = 4_000;
/** The beeping gets this many times faster, at moments nobody can count from. */
export const HEATS = 4;
const PULSE_MS = 1_000;

export type Job = 'switches' | 'cover' | 'corners';
export const JOBS: readonly Job[] = ['switches', 'cover', 'corners'];

export interface Alarm {
  readonly on: string;
  /** Who it came from: it can't go straight back. */
  readonly from: string | null;
  readonly job: Job;
  /** Which switches are off. */
  readonly off: readonly number[];
  readonly heldAt: number | null;
  readonly done: boolean;
  /** How many times it has moved this round. */
  readonly n: number;
}
export interface FireState {
  readonly seed: string;
  readonly round: number;
  readonly phase: 'ready' | 'live' | 'boom' | 'over';
  readonly players: readonly string[];
  readonly lives: Readonly<Record<string, number>>;
  /** Out of the game, the first to go first. */
  readonly out: readonly string[];
  readonly endsAt: number;
  readonly pulse: number;
  readonly alarm: Alarm | null;
  readonly blows: number;
  readonly heats: readonly number[];
  readonly shot: readonly string[];
  readonly smoke: Readonly<Record<string, number>>;
  readonly away: readonly string[];
  readonly last: string | null;
}
export type FireMove = { readonly t: 'flip'; readonly i: number } | { readonly t: 'hold' } | { readonly t: 'let' } | { readonly t: 'held' } | { readonly t: 'throw'; readonly to: number } | { readonly t: 'smoke'; readonly to: number };

const alive = (s: FireState): string[] => s.players.filter((p) => (s.lives[p] ?? 0) > 0);

function land(s: FireState, on: string, from: string | null): Alarm {
  const n = (s.alarm?.n ?? 0) + 1;
  const key = `${s.seed}:${s.round}:${n}`;
  const job = JOBS[pickAt(key, 'job', JOBS.length)] as Job;
  const off = Array.from({ length: SWITCHES }, (_, i) => i).filter((i) => roll(key, `switch${i}`) < 0.6);
  return { on, from, job, off: job === 'switches' ? (off.length > 1 ? off : [0, 2, 3]) : [], heldAt: null, done: false, n };
}

function light(s: FireState, at: number): FireState {
  const key = `${s.seed}:${s.round}`;
  const up = alive(s).filter((p) => !s.away.includes(p));
  const among = up.length ? up : alive(s);
  const fuse = (FUSE_MIN_S + pickAt(key, 'fuse', FUSE_MAX_S - FUSE_MIN_S + 1)) * 1000;
  const heats = Array.from({ length: HEATS }, (_, i) => at + Math.floor(fuse * (0.15 + 0.8 * roll(key, `heat${i}`)))).sort((a, b) => a - b);
  const now: FireState = { ...s, phase: 'live', pulse: at + PULSE_MS, blows: at + fuse, heats, shot: [], smoke: {}, alarm: null };
  return { ...now, alarm: land(now, among[pickAt(key, 'first', among.length)] as string, null) };
}

function blow(s: FireState, at: number): FireState {
  const who = (s.alarm as Alarm).on;
  const lives = { ...s.lives, [who]: (s.lives[who] ?? 1) - 1 };
  return { ...s, phase: 'boom', endsAt: at + BOOM_MS, lives, out: lives[who] ? s.out : [...s.out, who], last: who, alarm: null, smoke: {} };
}

function settle(s: FireState): FireState {
  if (s.phase === 'live') return s.pulse >= s.blows ? blow(s, s.pulse) : { ...s, pulse: s.pulse + PULSE_MS };
  if (s.phase === 'boom' && alive(s).length < 2) return { ...s, phase: 'over' };
  return light({ ...s, round: s.round + 1 }, s.endsAt);
}
const due = (s: FireState): number => (s.phase === 'live' ? s.pulse : s.endsAt);

/** Who the alarm, or a cheap shot, can go to from this player. */
export function targets(s: Pick<FireState, 'alarm' | 'away'>, up: readonly string[], who: string): string[] {
  const others = up.filter((p) => p !== who && !s.away.includes(p));
  const fresh = others.filter((p) => p !== s.alarm?.from);
  return fresh.length ? fresh : others;
}

export interface FireView {
  readonly phase: FireState['phase'];
  readonly round: number;
  readonly endsAt: number;
  readonly people: ReadonlyArray<{ readonly handle: string; readonly lives: number; readonly dark: boolean }>;
  readonly most: number;
  /** How fast it is beeping, 0 to `HEATS`. */
  readonly heat: number;
  readonly on: string | null;
  /** Counts the throws of this round, so a page can tell a new alarm from the one it had. */
  readonly n: number;
  readonly last: string | null;
  readonly you: {
    readonly seat: number;
    readonly alarm: { readonly job: Job; readonly off: readonly number[]; readonly done: boolean } | null;
    /** Seats you can throw at. */
    readonly to: readonly number[];
    readonly smokeUntil: number;
    /** You are out and have a cheap shot left this round. */
    readonly shot: boolean;
  } | null;
}
export interface FireEnding {
  readonly order: readonly string[];
}

export const firealarm: PartyGame<FireState> = {
  id: 'firealarm',
  minPlayers: MIN_ALARMED,
  maxPlayers: MAX_ALARMED,

  start: ({ players, seed, at }) => ({
    seed, round: 0, phase: 'ready', players: [...players], lives: Object.fromEntries(players.map((p) => [p, players.length >= CROWD ? CROWD_LIVES : LIVES])), out: [],
    endsAt: at + READY_MS, pulse: 0, alarm: null, blows: 0, heats: [], shot: [], smoke: {}, away: [], last: null,
  }),

  move(s, userId, raw, at) {
    const m = asMove(raw);
    if (!m || s.phase !== 'live' || !s.alarm) return null;
    const a = s.alarm;
    const up = alive(s);
    if (m.t === 'smoke') {
      const to = s.players[whole(m['to'], 0, s.players.length - 1) ?? -1];
      if (up.includes(userId) || s.shot.includes(userId) || !to || !up.includes(to)) return null;
      return { ...s, shot: [...s.shot, userId], smoke: { ...s.smoke, [to]: at + SMOKE_MS } };
    }
    if (a.on !== userId) return null;
    const now = (alarm: Partial<Alarm>): FireState => ({ ...s, alarm: { ...a, ...alarm } });
    if (m.t === 'throw') {
      const to = s.players[whole(m['to'], 0, s.players.length - 1) ?? -1];
      return a.done && to && targets(s, up, userId).includes(to) ? { ...s, alarm: land(s, to, userId) } : null;
    }
    if (a.done) return null;
    if (m.t === 'flip' && a.job === 'switches') {
      const i = whole(m['i'], 0, SWITCHES - 1);
      if (i === null || !a.off.includes(i)) return null;
      const off = a.off.filter((x) => x !== i);
      return now({ off, done: off.length === 0 });
    }
    if (a.job === 'switches') return null;
    if (m.t === 'hold') return now({ heldAt: at });
    if (m.t === 'let') return now({ heldAt: null });
    if (m.t === 'held') return a.heldAt !== null && at - a.heldAt >= (a.job === 'cover' ? COVER_MS : CORNERS_MS) - SLACK_MS ? now({ done: true }) : null;
    return null;
  },

  tick(s, at) {
    let now = s;
    while (now.phase !== 'over' && at >= due(now)) now = settle(now);
    return now;
  },

  dark: (s, userIds) => ({ ...s, away: s.players.filter((p) => userIds.includes(p)) }),

  /** Whoever leaves with the alarm leaves it behind. */
  drop(s, userId) {
    const now: FireState = { ...s, players: s.players.filter((p) => p !== userId), out: s.out.filter((p) => p !== userId), away: s.away.filter((p) => p !== userId), last: s.last === userId ? null : s.last };
    const up = alive(now);
    if (s.phase === 'over') return now;
    if (up.length < 2) return { ...now, phase: 'over', alarm: null };
    if (now.alarm?.on !== userId) return now.alarm?.from === userId ? { ...now, alarm: { ...now.alarm, from: null } } : now;
    const to = targets(now, up, userId);
    return { ...now, alarm: land(now, (to[pickAt(s.seed, `left${s.round}`, to.length)] ?? up[0]) as string, null) };
  },

  deadline: (s) => (s.phase === 'over' ? null : due(s)),

  view(s, viewer, name): FireView {
    const seat = viewer === null ? -1 : s.players.indexOf(viewer);
    const who = viewer as string;
    const up = alive(s);
    const has = s.alarm?.on === who;
    return {
      phase: s.phase, round: s.round, endsAt: s.phase === 'live' ? 0 : s.endsAt, most: s.players.length >= CROWD ? CROWD_LIVES : LIVES,
      people: s.players.map((p) => ({ handle: name(p), lives: s.lives[p] ?? 0, dark: s.away.includes(p) })),
      heat: s.phase === 'live' ? s.heats.filter((t) => s.pulse - PULSE_MS >= t).length : 0,
      on: s.alarm ? name(s.alarm.on) : null, n: s.alarm?.n ?? 0, last: s.last ? name(s.last) : null,
      you: seat < 0 ? null : {
        seat,
        alarm: has && s.alarm ? { job: s.alarm.job, off: s.alarm.off, done: s.alarm.done } : null,
        to: (has ? targets(s, up, who) : up.includes(who) ? [] : up).map((p) => s.players.indexOf(p)),
        smokeUntil: s.smoke[who] ?? 0,
        shot: s.phase === 'live' && !up.includes(who) && !s.shot.includes(who),
      },
    };
  },

  results(s): readonly Result[] | null {
    if (s.phase !== 'over') return null;
    return placed(s.players.map((userId) => ({ userId, score: s.out.includes(userId) ? s.out.indexOf(userId) : s.players.length - 1 })));
  },

  ending: (s, name): FireEnding => ({ order: [...alive(s), ...[...s.out].reverse()].map(name) }),
};
