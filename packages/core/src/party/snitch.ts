// @quad/core — Snitch (docs/SNITCH.md): it runs under the whole night. Everyone has a secret thing to get
// away with, and one other person knows what it is but not who has it.
//
// Pure. Two secrets, one each way: whose mission it is, and who is watching for it. Neither is ever in a
// `view`, not even at the end. Every number a player can feel is in the first block.
import { asMove, roll, shuffled, whole } from './deal.js';
import { placed, type PartyGame, type Result } from './index.js';

export const MIN_SNITCHES = 4;
export const MAX_SNITCHES = 12;
/** How long a night can be, in minutes. Whoever has been in the room longest picks. */
export const NIGHTS: readonly number[] = [30, 60, 120, 240];
/** New missions come to everybody at once, this far apart: so a buzz says nothing about anybody. */
export const GAP_MIN_MS = 6 * 60_000;
export const GAP_MAX_MS = 12 * 60_000;
/** No new missions this close to the end. */
export const LAST_MS = 4 * 60_000;

/** Things somebody in a room can get away with. Nothing to drink, nothing to break, nobody to touch. */
export const MISSIONS: readonly string[] = [
  'Get somebody to say “that’s crazy”',
  'Use the word “allegedly” three times',
  'Get somebody to show you a photo of a pet',
  'Hum the same song until somebody joins in',
  'Talk about a cousin who does not exist',
  'Get two people to argue about the best fry',
  'Say “back in my day” with a straight face',
  'Move somebody’s cup to the other side of the room',
  'Get somebody to check what time it is',
  'Clap for something nobody else clapped for',
  'Ask somebody what their sign is, then nod slowly',
  'Get somebody to sing one line of a song',
  'Sit in three different seats',
  'Call somebody by the wrong name and keep going',
  'Give a ten second speech about nothing',
  'Tell the same story twice',
  'Whisper something to somebody that is not a secret',
  'Get somebody to stand up',
  'Say “no comment” to a normal question',
  'Point at the ceiling and wait for somebody to look',
  'Compliment somebody’s shoes',
  'Get somebody to guess your age',
  'Describe a movie without ever saying its name',
  'Ask for a snack you can already see',
  'Say “I read an article about this”',
  'Get somebody to do an accent',
  'Take a photo of something boring and say “perfect”',
  'Bring up the weather twice',
  'Get somebody to explain a rule of a sport',
  'Laugh three seconds late',
  'Get somebody to tell you their middle name',
  'Use a fork for something that needs no fork',
  'Say goodbye, then do not leave',
  'Get somebody to open a window or a door',
  'Ask somebody how tall they are, then disagree',
  'Count something out loud',
  'Get somebody to say the alphabet backwards, or try',
  'Say “as a scientist” before something that is not science',
  'Hold something for five minutes without saying why',
  'Get somebody to look something up',
  'Agree with somebody so hard it gets strange',
  'Start a slow clap',
  'Get somebody to rank three things',
  'Answer a question with “it depends who’s asking”',
  'Tell somebody they look like a math teacher',
  'Get somebody to show you their lock screen',
  'Stretch like you are about to run a race',
  'Ask what everybody is doing in ten years',
  'Say a proverb you just made up',
  'Get somebody to take your side in something small',
  'Fix a picture, a pillow or a chair that was fine',
  'Ask somebody to hold your phone for a second',
  'Get somebody to talk about high school',
  'Say “this is why I don’t do podcasts”',
  'Walk out of the room and come back with a new topic',
  'Get somebody to spell a word out loud',
  'Thank somebody for something they did not do',
  'Bring up a fact about octopuses',
  'Get somebody to do an impression',
  'Say “don’t look now” about nothing',
];

export interface Mission {
  readonly id: number;
  readonly what: number;
  readonly doer: string;
  /** Who is looking out for it now; null when everybody else has had it, or somebody saw it done. */
  readonly watcher: string | null;
  readonly tried: readonly string[];
  readonly seen: boolean;
}
export interface SnitchState {
  readonly seed: string;
  readonly phase: 'set' | 'night' | 'over';
  readonly players: readonly string[];
  readonly endsAt: number;
  /** When new missions come, worked out at the start. The first is the start itself. */
  readonly waves: readonly number[];
  readonly wave: number;
  readonly missions: readonly Mission[];
  /** Missions got away with in the eyes of one person, and missions caught. */
  readonly did: Readonly<Record<string, number>>;
  readonly saw: Readonly<Record<string, number>>;
  /** What each player has had before, so nothing comes round twice. */
  readonly had: Readonly<Record<string, readonly number[]>>;
}
export type SnitchMove = { readonly t: 'night'; readonly minutes: number } | { readonly t: 'saw'; readonly id: number; readonly who: number };

/** When missions come in a night of `ms`, from `at`. */
export function wavesOf(seed: string, at: number, ms: number): number[] {
  const out = [at];
  for (let i = 1; ; i += 1) {
    const t = (out[i - 1] as number) + GAP_MIN_MS + Math.floor(roll(seed, `wave${i}`) * (GAP_MAX_MS - GAP_MIN_MS));
    if (t > at + ms - LAST_MS) return out;
    out.push(t);
  }
}

/** A new mission for everyone, each watched by the next person round an order nobody is shown. */
function hand(s: SnitchState): SnitchState {
  const wave = s.wave + 1;
  const order = shuffled(s.players, `${s.seed}:watch${wave}`);
  const used: number[] = [];
  const had = { ...s.had };
  const missions = order.map((doer, i): Mission => {
    const deck = shuffled(MISSIONS.map((_, k) => k), `${s.seed}:deck:${s.players.indexOf(doer)}`);
    const fresh = deck.filter((k) => !used.includes(k));
    const what = fresh.find((k) => !had[doer]?.includes(k)) ?? (fresh[0] as number);
    used.push(what);
    had[doer] = [...(had[doer] ?? []), what];
    return { id: wave * 100 + i, what, doer, watcher: order[(i + 1) % order.length] as string, tried: [], seen: false };
  });
  return { ...s, wave, missions, had };
}

/** The mission finds somebody else to look out for it, as evenly as it can; nobody who was wrong about it. */
function pass(s: SnitchState, m: Mission): Mission {
  const load = (p: string): number => s.missions.filter((x) => x.id !== m.id && x.watcher === p).length;
  const free = s.players.filter((p) => p !== m.doer && !m.tried.includes(p));
  const least = Math.min(...free.map(load));
  return { ...m, watcher: shuffled(free.filter((p) => load(p) === least), `${s.seed}:pass${m.id}:${m.tried.length}`)[0] ?? null };
}

const add = (to: Readonly<Record<string, number>>, who: string): Record<string, number> => ({ ...to, [who]: (to[who] ?? 0) + 1 });

export interface SnitchView {
  readonly phase: SnitchState['phase'];
  readonly endsAt: number;
  /** Everybody, in the order a tap counts them. */
  readonly people: readonly string[];
  /** Who picks how long the night is. */
  readonly picks: string;
  readonly you: {
    readonly seat: number;
    readonly picking: boolean;
    readonly mission: number | null;
    /** Somebody saw you do it. Who is never said. */
    readonly seen: boolean;
    readonly watching: ReadonlyArray<{ readonly id: number; readonly what: number }>;
  } | null;
  /** When everybody's phone buzzes next, and every time after that. The same for everybody. */
  readonly buzzes: readonly number[];
}
export interface SnitchEnding {
  readonly scores: ReadonlyArray<{ readonly handle: string; readonly did: number; readonly saw: number }>;
}

export const snitch: PartyGame<SnitchState> = {
  id: 'snitch',
  minPlayers: MIN_SNITCHES,
  maxPlayers: MAX_SNITCHES,
  night: true,

  start: ({ players, seed }) => ({ seed, phase: 'set', players: [...players], endsAt: 0, waves: [], wave: -1, missions: [], did: {}, saw: {}, had: {} }),

  move(s, userId, raw, at) {
    const m = asMove(raw);
    if (m?.t === 'night') {
      if (s.phase !== 'set' || userId !== s.players[0] || !NIGHTS.includes(m['minutes'] as number)) return null;
      const ms = (m['minutes'] as number) * 60_000;
      return hand({ ...s, phase: 'night', endsAt: at + ms, waves: wavesOf(s.seed, at, ms) });
    }
    if (m?.t !== 'saw' || s.phase !== 'night') return null;
    const seat = whole(m['who'], 0, s.players.length - 1);
    const mission = s.missions.find((x) => x.id === m['id'] && x.watcher === userId);
    if (seat === null || !mission || s.players[seat] === userId) return null;
    const right = s.players[seat] === mission.doer;
    const now: Mission = right ? { ...mission, seen: true, watcher: null } : pass(s, { ...mission, tried: [...mission.tried, userId] });
    return { ...s, missions: s.missions.map((x) => (x === mission ? now : x)), ...(right ? { did: add(s.did, mission.doer), saw: add(s.saw, userId) } : {}) };
  },

  tick(s, at) {
    if (s.phase !== 'night') return s;
    let now = s;
    while (now.waves[now.wave + 1] !== undefined && at >= (now.waves[now.wave + 1] as number)) now = hand(now);
    return at >= s.endsAt ? { ...now, phase: 'over', missions: [] } : now;
  },

  /** Their mission goes with them, and what they were watching for goes to somebody else. */
  drop(s, userId) {
    const now = { ...s, players: s.players.filter((p) => p !== userId), missions: s.missions.filter((m) => m.doer !== userId) };
    return { ...now, missions: now.missions.map((m) => (m.watcher === userId ? pass(now, m) : m)) };
  },

  deadline: (s) => (s.phase === 'night' ? Math.min(s.endsAt, s.waves[s.wave + 1] ?? Infinity) : null),

  view(s, viewer, name): SnitchView {
    const seat = viewer === null ? -1 : s.players.indexOf(viewer);
    const mine = s.missions.find((m) => m.doer === viewer);
    return {
      phase: s.phase, endsAt: s.endsAt, people: s.players.map(name), picks: name(s.players[0] ?? ''),
      you: seat < 0 ? null : { seat, picking: s.phase === 'set' && seat === 0, mission: mine?.what ?? null, seen: mine?.seen ?? false, watching: s.missions.filter((m) => m.watcher === viewer).map(({ id, what }) => ({ id, what })) },
      buzzes: s.waves.slice(s.wave + 1),
    };
  },

  results: (s): readonly Result[] | null => (s.phase === 'over' ? placed(s.players.map((userId) => ({ userId, score: (s.did[userId] ?? 0) + (s.saw[userId] ?? 0) }))) : null),

  ending: (s, name): SnitchEnding => ({ scores: s.players.map((p) => ({ handle: name(p), did: s.did[p] ?? 0, saw: s.saw[p] ?? 0 })).sort((a, b) => b.did + b.saw - a.did - a.saw) }),
};
