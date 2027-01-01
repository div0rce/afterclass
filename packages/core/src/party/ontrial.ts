// @quad/core — On Trial (docs/ON_TRIAL.md): the phone accuses somebody in the room of something stupid. One
// person goes after them, one gets them off, out loud, and everybody else is the jury.
//
// Pure. Votes are a secret until the verdict. Every number a player can feel is in the first block.
import { asMove, shuffled } from './deal.js';
import { placed, type PartyGame, type Result } from './index.js';

export const MIN_COURT = 4;
export const MAX_COURT = 12;
export const CHARGE_MS = 8_000;
export const SPEAK_MS = 20_000;
export const VOTE_MS = 12_000;
export const VERDICT_MS = 6_000;
/** Everybody is accused once, up to this many cases a night. */
export const CASES = 8;
export const LAWYER_POINTS = 2;
export const WALK_POINTS = 1;

/** What people are accused of: read as "@somebody is accused of …". Silly, obvious, and never true enough to hurt. */
export const CHARGES: readonly string[] = [
  'leaving the group chat on read for three days',
  'microwaving fish at 1 AM',
  'saying “five minutes away” from the shower',
  'eating somebody’s leftovers with their name on them',
  'clapping when the plane landed',
  'using the last of the toilet paper and telling nobody',
  'sending a voice note that was six minutes long',
  'taking the aux and playing the same song twice',
  'bringing a guitar to a party nobody asked for a guitar at',
  'putting an empty carton back in the fridge',
  'asking “is this gonna be on the exam” on day one',
  'reminding the professor about the homework',
  'watching the next episode alone',
  'replying “k” to a whole paragraph',
  'setting nine alarms and sleeping through all of them',
  'calling shotgun from inside the building',
  'telling the whole movie to somebody who was about to watch it',
  'leaving wet laundry in the machine for two days',
  'saying “we should hang out” and never saying when',
  'finishing the fries on the walk back',
  'standing in the door of the bus',
  'asking for a bite and taking a third of it',
  'wearing a costume to a party that was not a costume party',
  'borrowing a charger in September and still having it',
  'walking slowly in the middle of the sidewalk',
  'playing videos out loud in the library',
  'putting “team player” in a group project and then vanishing',
  'naming the group chat and never talking in it',
  'pretending to know a band that was made up on the spot',
  'saying “no spoilers” and then gasping the whole time',
  'pouring the milk before the cereal',
  'bringing one bag of chips for eleven people',
  'telling a story that started with “so basically” and had no end',
  'turning the thermostat up and denying it',
  'liking a photo from four years ago at 3 AM',
  'losing to a child at a board game and asking for a rematch',
  'keeping the camera off and eating soup with the mic on',
  'showing up to the potluck with a fork',
  'saying “I’m not competitive” and flipping the board',
  'sending “you up?” to the class group chat',
  'hiding the good snacks behind the vegetables',
  'taking forty minutes to pick a movie and sleeping through it',
  'asking the waiter what’s good and then ordering chicken tenders',
  'waving back at somebody who was waving at somebody else',
  'leaving one second on the microwave',
  'practicing an argument in the shower and losing it',
  'starting a slow clap that nobody joined',
  'owning eleven water bottles and carrying none',
  'telling everybody about a dream for twenty minutes',
  'saying “trust me, I know a shortcut”',
  'giving the dog a job interview',
  'writing “per my last email” to a roommate',
  'folding a pizza the wrong way in public',
  'bringing a whole rotisserie chicken to the lecture',
  'raising a hand to say “more of a comment than a question”',
  'keeping score of who paid for what since freshman year',
  'laughing at a joke, then asking somebody to explain it',
  'parking across two spots with a very small car',
  'RSVPing “maybe” to their own birthday',
  'singing the wrong words with full confidence',
];

export interface Case {
  readonly accused: string;
  readonly roast: string;
  readonly defend: string;
  readonly charge: number;
}
export interface TrialState {
  readonly seed: string;
  readonly players: readonly string[];
  /** Everyone once, in an order of the seed's. Cases go down it; the two lawyers are the next two. */
  readonly order: readonly string[];
  readonly n: number;
  readonly cases: number;
  readonly deck: readonly number[];
  readonly now: Case;
  /** The accused has already asked for another charge. */
  readonly swapped: boolean;
  readonly phase: 'charge' | 'roast' | 'defend' | 'vote' | 'verdict' | 'over';
  readonly endsAt: number;
  readonly votes: Readonly<Record<string, boolean>>;
  readonly scores: Readonly<Record<string, number>>;
  readonly walked: Readonly<Record<string, boolean>>;
}
export type TrialMove = { readonly t: 'swap' } | { readonly t: 'rest' } | { readonly t: 'vote'; readonly guilty: boolean };

function open(s: TrialState, n: number, at: number): TrialState {
  const k = s.order.length;
  const who = (i: number): string => s.order[(n - 1 + i) % k] as string;
  return { ...s, n, now: { accused: who(0), roast: who(1), defend: who(2), charge: s.deck[0] as number }, deck: s.deck.slice(1), swapped: false, phase: 'charge', endsAt: at + CHARGE_MS, votes: {} };
}

/** Everyone but the three people in it. */
const jury = (s: TrialState): string[] => s.players.filter((p) => p !== s.now.accused && p !== s.now.roast && p !== s.now.defend);
/** More guilty votes than innocent ones. A tie, or a jury that said nothing, lets them walk. */
const guilty = (s: TrialState): boolean => {
  const all = Object.values(s.votes);
  return all.filter(Boolean).length * 2 > all.length;
};

function verdict(s: TrialState, at: number): TrialState {
  const g = guilty(s);
  const scores = { ...s.scores };
  const give = (who: string, n: number): void => void (scores[who] = (scores[who] ?? 0) + n);
  // A jury that said nothing paid nobody.
  if (Object.keys(s.votes).length) {
    give(g ? s.now.roast : s.now.defend, LAWYER_POINTS);
    if (!g) give(s.now.accused, WALK_POINTS);
  }
  return { ...s, phase: 'verdict', endsAt: at + VERDICT_MS, scores, walked: { ...s.walked, [s.now.accused]: !g } };
}

function settle(s: TrialState, at: number): TrialState {
  if (s.phase === 'charge') return { ...s, phase: 'roast', endsAt: at + SPEAK_MS };
  if (s.phase === 'roast') return { ...s, phase: 'defend', endsAt: at + SPEAK_MS };
  if (s.phase === 'defend') return { ...s, phase: 'vote', endsAt: at + VOTE_MS };
  if (s.phase === 'vote') return verdict(s, at);
  return s.n >= s.cases ? { ...s, phase: 'over' } : open(s, s.n + 1, at);
}

export interface TrialView {
  readonly phase: TrialState['phase'];
  readonly endsAt: number;
  readonly n: number;
  readonly cases: number;
  readonly accused: string;
  readonly roast: string;
  readonly defend: string;
  readonly charge: number;
  /** What you are in this case; null for somebody watching. */
  readonly you: { readonly part: 'accused' | 'roast' | 'defend' | 'jury'; readonly vote: boolean | null; readonly canSwap: boolean } | null;
  readonly jury: number;
  readonly voted: number;
  /** The count, once it is in. */
  readonly verdict: { readonly guilty: boolean; readonly yes: number; readonly no: number } | null;
}
export interface TrialEnding {
  readonly scores: ReadonlyArray<{ readonly handle: string; readonly score: number; readonly walked: boolean | null }>;
}

export const ontrial: PartyGame<TrialState> = {
  id: 'ontrial',
  minPlayers: MIN_COURT,
  maxPlayers: MAX_COURT,

  start({ players, seed, at }) {
    const order = shuffled(players, `${seed}:order`);
    const s: TrialState = { seed, players: [...players], order, n: 0, cases: Math.min(CASES, players.length), deck: shuffled(CHARGES.map((_, i) => i), `${seed}:charges`), now: { accused: '', roast: '', defend: '', charge: 0 }, swapped: false, phase: 'charge', endsAt: at, votes: {}, scores: {}, walked: {} };
    return open(s, 1, at);
  },

  move(s, userId, raw, at) {
    const m = asMove(raw);
    if (m?.t === 'swap' && s.phase === 'charge' && userId === s.now.accused && !s.swapped) return { ...s, swapped: true, now: { ...s.now, charge: s.deck[0] as number }, deck: s.deck.slice(1), endsAt: at + CHARGE_MS };
    if (m?.t === 'rest' && ((s.phase === 'roast' && userId === s.now.roast) || (s.phase === 'defend' && userId === s.now.defend))) return settle(s, at);
    if (m?.t === 'vote' && s.phase === 'vote' && typeof m['guilty'] === 'boolean' && jury(s).includes(userId) && s.votes[userId] === undefined) {
      const now = { ...s, votes: { ...s.votes, [userId]: m['guilty'] } };
      return jury(now).every((p) => now.votes[p] !== undefined) ? verdict(now, at) : now;
    }
    return null;
  },

  tick(s, at) {
    let now = s;
    while (now.phase !== 'over' && at >= now.endsAt) now = settle(now, now.endsAt);
    return now;
  },

  /** A case that loses one of its three people is called again with the next person in their place. */
  drop(s, userId, at) {
    const at_ = s.order.indexOf(userId);
    // A verdict that is in has paid its points, so the votes that made it stay, whoever leaves after.
    const votes = s.phase === 'verdict' ? s.votes : Object.fromEntries(Object.entries(s.votes).filter(([p]) => p !== userId));
    const left = { ...s, players: s.players.filter((p) => p !== userId), order: s.order.filter((p) => p !== userId), votes };
    // Cases already called keep their number: one fewer before this one, one fewer to come, or neither.
    const now = at_ < s.cases ? { ...left, cases: s.cases - 1, n: at_ < s.n - 1 ? s.n - 1 : s.n } : left;
    if (s.phase === 'over') return now;
    if (s.phase !== 'verdict' && [s.now.accused, s.now.roast, s.now.defend].includes(userId)) return now.n > now.cases ? { ...now, phase: 'over' } : open(now, now.n, at);
    if (userId === s.now.accused) return { ...now, n: now.n - 1 };
    return now.phase === 'vote' && jury(now).every((p) => votes[p] !== undefined) && Object.keys(votes).length ? verdict(now, at) : now;
  },

  deadline: (s) => (s.phase === 'over' ? null : s.endsAt),

  view(s, viewer, name): TrialView {
    const { accused, roast, defend, charge } = s.now;
    const part = viewer === null || !s.players.includes(viewer) ? null : viewer === accused ? 'accused' : viewer === roast ? 'roast' : viewer === defend ? 'defend' : 'jury';
    const all = Object.values(s.votes);
    return {
      phase: s.phase, endsAt: s.endsAt, n: s.n, cases: s.cases, accused: name(accused), roast: name(roast), defend: name(defend), charge,
      you: part && { part, vote: s.votes[viewer as string] ?? null, canSwap: part === 'accused' && s.phase === 'charge' && !s.swapped },
      jury: jury(s).length, voted: all.length,
      verdict: s.phase === 'verdict' ? { guilty: guilty(s), yes: all.filter(Boolean).length, no: all.filter((v) => !v).length } : null,
    };
  },

  results: (s): readonly Result[] | null => (s.phase === 'over' ? placed(s.players.map((userId) => ({ userId, score: s.scores[userId] ?? 0 }))) : null),

  ending: (s, name): TrialEnding => ({ scores: s.players.map((p) => ({ handle: name(p), score: s.scores[p] ?? 0, walked: s.walked[p] ?? null })).sort((a, b) => b.score - a.score) }),
};
