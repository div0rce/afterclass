// @quad/core — playable moments (docs/MOMENTS.md): what a finished game leaves behind for the next
// player. Nobody presses publish. A game commits its own result and then offers a moment about it:
// a score to beat, a hand to meet, a match to pick up from where it turned, ground to take.
//
// This file is the whole contract. It is pure: the types every game fills in, the rule that turns
// measured facts into the one line a card leads with, and the order one reader meets moments in.
// A game never writes a line of its own, so a card can only say what a stored number says (ADR-0015).
import { gpaText, type PlayerCard } from '../platform/index.js';
import { SPOTS, gotIn, isItem } from '../house/index.js';
import { cookName } from '../sandwich/cooks.js';
import { countOf, type RoundGame } from '../rounds/index.js';

/**
 * What the reader is asked to do.
 * `beat`: play the game itself and do better; decided when the reader's own play commits.
 * `ghost`: meet the owner's stored play, in the card; decided at once.
 * `replay`: take a seat in a finished match from a stored point, in the card; decided at once.
 * `turf`: take ground the owner holds; decided by what the reader does in the game afterwards.
 */
export const TYPES = ['beat', 'ghost', 'replay', 'turf'] as const;
export type MomentType = (typeof TYPES)[number];
export const isType = (raw: unknown): raw is MomentType => typeof raw === 'string' && (TYPES as readonly string[]).includes(raw);

/** Types whose try is decided later, by the game, and not by the request that opened it. */
export const DEFERRED: ReadonlySet<MomentType> = new Set<MomentType>(['beat', 'turf']);

/**
 * The numbers a game measured. Every one is optional, and a game sends only what it counted:
 * `score` the result to beat, `tries` attempts the owner needed, `streak` wins in a row that are
 * still standing, `behind` how far down the owner was before winning, `margin` what the owner lost
 * by, `held` cells or places the owner holds. Nothing else is accepted, so a game cannot smuggle a
 * sentence in as a fact.
 */
export const FACTS = ['score', 'tries', 'streak', 'behind', 'margin', 'held'] as const;
export type FactKey = (typeof FACTS)[number];
export type Facts = Readonly<Partial<Record<FactKey, number>>>;

/** The largest number a fact may carry. */
export const FACT_MAX = 1_000_000_000;

/** Facts as a game may send them: known names, whole numbers from zero up. */
export function isFacts(raw: unknown): raw is Facts {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  return Object.entries(raw).every(([k, v]) => (FACTS as readonly string[]).includes(k) && typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= FACT_MAX);
}

/**
 * What the card needs to offer the play, as flat values. It is sent to every reader, so it never
 * holds the thing the reader has to find out (the other hand, the throws to come): a judge reads
 * that from the game's own rows when the try arrives.
 */
export type Play = Readonly<Record<string, string | number | boolean>>;
export const PLAY_KEYS_MAX = 8;
export const PLAY_TEXT_MAX = 80;

export function isPlay(raw: unknown): raw is Play {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const entries = Object.entries(raw);
  return entries.length <= PLAY_KEYS_MAX && entries.every(([k, v]) =>
    /^[a-z][A-Za-z0-9]{0,23}$/.test(k) && (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= PLAY_TEXT_MAX)));
}

/** What a game hands over after it has committed its own result. */
export interface MomentDraft {
  /** The game's id in the registry (`daily`, `quick`, `rps`, `quad`, `squirrels`, `ground`). */
  readonly game: string;
  readonly type: MomentType;
  /** Whose play it was. */
  readonly ownerId: string;
  /** What it was about: the campus day, the stored hand, the match. One moment per game, type, owner and this. */
  readonly about: string;
  readonly facts: Facts;
  readonly play: Play;
  /** When it can no longer be played. */
  readonly expiresAt: Date;
}

export const GAME_ID = /^[a-z][a-z0-9-]{1,23}$/;
export const ABOUT_MAX = 120;
/** A moment lives at most this long, whatever its game asked for. */
export const LIFE_MAX_DAYS = 14;
/** Moments and their tries are deleted this long after they ended (docs/PRIVACY.md §5). */
export const KEEP_DAYS = 90;

/** Why a draft is refused, or null when it may be stored. */
export function draftProblem(draft: MomentDraft, now: Date): string | null {
  if (!GAME_ID.test(draft.game)) return 'game';
  if (!isType(draft.type)) return 'type';
  if (draft.ownerId.length === 0) return 'owner';
  if (draft.about.length === 0 || draft.about.length > ABOUT_MAX) return 'about';
  if (!isFacts(draft.facts)) return 'facts';
  if (!isPlay(draft.play)) return 'play';
  const life = draft.expiresAt.getTime() - now.getTime();
  if (!(life > 0) || life > LIFE_MAX_DAYS * 86_400_000) return 'expiresAt';
  return null;
}

/** How one try ended. `open`: not decided yet. `level`: neither side did better. */
export const OUTCOMES = ['open', 'beat', 'missed', 'level'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const isOutcome = (raw: unknown): raw is Outcome => typeof raw === 'string' && (OUTCOMES as readonly string[]).includes(raw);

/** Tries that have been decided, by counted players. */
export interface Tally {
  /** Decided tries: beat, missed and level together. */
  readonly tried: number;
  readonly beat: number;
  /**
   * Of the reader's friends, how many tried and did not beat it. Zero when any friend did beat it,
   * so "none of them did" is never said beside one who had.
   */
  readonly friendsMissed: number;
}
export const NO_TALLY: Tally = { tried: 0, beat: 0, friendsMissed: 0 };

/**
 * How the owner stands to the reader. `passed`: the two phones passed (docs/PASSING.md), told only
 * after the pass itself has been shown, and never with a place or a time.
 */
export type Relation = 'passed' | 'friend' | 'crew' | null;

/** The one thing a card leads with. Each is a claim about stored numbers and carries those numbers. */
export type Hook =
  | { readonly kind: 'passed' }
  | { readonly kind: 'friends'; readonly n: number }
  | { readonly kind: 'unbeaten'; readonly tried: number }
  | { readonly kind: 'few'; readonly beat: number; readonly tried: number }
  | { readonly kind: 'streak'; readonly n: number }
  | { readonly kind: 'tries'; readonly n: number }
  | { readonly kind: 'comeback'; readonly behind: number }
  | { readonly kind: 'close'; readonly margin: number }
  | { readonly kind: 'plain' };
export type HookKind = Hook['kind'];

/** Friends who tried and missed before a card says so. One friend would be naming them. */
export const FRIENDS_MIN = 2;
/** Decided tries before "nobody has beaten this" is worth saying. */
export const UNBEATEN_MIN = 3;
/** Decided tries before a share is a share, and the largest share that counts as few. */
export const FEW_MIN_TRIED = 20;
export const FEW_SHARE = 0.1;
export const STREAK_MIN = 3;
export const TRIES_MIN = 5;
/** The largest loss that counts as close. */
export const CLOSE_MAX = 1;

/**
 * The hook for one reader: the first rule that holds, in a fixed order. What is about the reader
 * (someone they passed, their friends) comes before what the campus did, and that before what the
 * owner did. With nothing notable the card is plain: it says what there is to beat and no more.
 */
export function hookFor(facts: Facts, tally: Tally, relation: Relation): Hook {
  if (relation === 'passed') return { kind: 'passed' };
  if (tally.friendsMissed >= FRIENDS_MIN) return { kind: 'friends', n: tally.friendsMissed };
  if (tally.beat === 0 && tally.tried >= UNBEATEN_MIN) return { kind: 'unbeaten', tried: tally.tried };
  if (tally.beat > 0 && tally.tried >= FEW_MIN_TRIED && tally.beat / tally.tried <= FEW_SHARE) return { kind: 'few', beat: tally.beat, tried: tally.tried };
  if ((facts.streak ?? 0) >= STREAK_MIN) return { kind: 'streak', n: facts.streak as number };
  if ((facts.tries ?? 0) >= TRIES_MIN) return { kind: 'tries', n: facts.tries as number };
  if ((facts.behind ?? 0) >= 1) return { kind: 'comeback', behind: facts.behind as number };
  if (facts.margin !== undefined && facts.margin >= 1 && facts.margin <= CLOSE_MAX) return { kind: 'close', margin: facts.margin };
  return { kind: 'plain' };
}

/** A moment as a card receives it. */
export interface MomentCard {
  /** The moment's own id: a try is sent against it. */
  readonly moment: string;
  readonly game: string;
  readonly type: MomentType;
  /** By handle only, as every feed card is (ADR-0030). */
  readonly owner: PlayerCard;
  readonly facts: Facts;
  readonly tally: { readonly tried: number; readonly beat: number };
  readonly relation: Relation;
  readonly hook: Hook;
  readonly play: Play;
}

const many = (n: number, one: string, more: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
const num = (n: number): string => n.toLocaleString('en-US');

/** The ninths of a canvas, as a card names them. */
const PART_WORDS: Readonly<Record<string, string>> = {
  'top-left': 'top-left', top: 'top', 'top-right': 'top-right', left: 'left side', middle: 'middle', right: 'right side',
  'bottom-left': 'bottom-left', bottom: 'bottom', 'bottom-right': 'bottom-right',
};

export interface GameWords {
  /** What there is to do, said plainly: the line of a card with no hook, and the small line under one that has a hook. */
  readonly base: (card: Pick<MomentCard, 'owner' | 'facts' | 'play'>) => string;
  /** The key's word. */
  readonly key: string;
  /** The poster word behind the scene. */
  readonly poster: string;
  /** How a try that was decided in the card reads, when "You beat @ana" is not the best way to say it. */
  readonly beat?: (who: string) => string;
  readonly missed?: (who: string) => string;
}

/** A round left in the feed (docs/FEED.md §7.17): the same go, with the number to beat. It is played in the card. */
const roundOf = (game: RoundGame, poster: string): GameWords => ({ base: (c) => `@${c.owner.handle} got ${countOf(game, c.facts.score ?? 0)}. Same go, your turn.`, key: 'Beat it', poster });

/** A run at a house: how it ended, where, and what it took. */
function listBase(c: Pick<MomentCard, 'facts' | 'play'>): string {
  const item = c.play['item'];
  const tries = Number(c.play['tries'] ?? 1);
  const inside = c.play['in'] === true;
  const how = inside ? gotIn(isItem(item) ? item : null) : `Caught ${SPOTS[Number(c.play['spot'] ?? 0)]?.at ?? 'outside'}.`;
  return `${String(c.play['name'] ?? 'A house')}: ${how}${tries > 1 && !(inside && tries >= TRIES_MIN) ? ` ${many(tries, 'try', 'tries')}.` : ''}`;
}

/**
 * The games that make moments, and what each one's card says when nothing notable happened. A new
 * game is one entry here, one writer and judge in the API and one card body on the page.
 */
export const GAMES: Readonly<Record<string, Readonly<Partial<Record<MomentType, GameWords>>>>> = {
  daily: {
    beat: { base: (c) => `Beat @${c.owner.handle}'s ${num(c.facts.score ?? 0)} today.`, key: "Play today's five", poster: 'Beat' },
  },
  quick: {
    ghost: { base: (c) => `@${c.owner.handle}'s hand is locked. Meet it.`, key: 'Throw', poster: 'Upset', beat: (who) => `You ended ${who}'s streak.` },
  },
  rps: {
    replay: { base: (c) => `Take @${c.owner.handle}'s seat at ${String(c.play['mine'] ?? 0)}-${String(c.play['theirs'] ?? 0)}.`, key: 'Throw', poster: 'Redo', beat: () => 'You won it from here too.', missed: (who) => `That's where ${who} turned it. Not you.` },
  },
  quad: {
    turf: { base: (c) => `@${c.owner.handle} holds the ${PART_WORDS[String(c.play['part'])] ?? 'middle'} of Quad with ${many(c.facts.held ?? 0, 'pixel', 'pixels')}.`, key: 'Take a pixel', poster: 'Turf' },
  },
  squirrels: {
    ghost: roundOf('squirrels', 'Fries'),
    // The computer is always called the computer (ADR-0047). A student who lost is never on the card.
    beat: { base: (c) => `@${c.owner.handle} ${c.play['computer'] === true ? 'beat the computer' : 'won'} with ${many(c.facts.score ?? 0, 'fry', 'fries')} left. Win with more.`, key: 'Play Squirrels', poster: 'Fries' },
  },
  bus: {
    ghost: roundOf('bus', 'Shove'),
    beat: { base: (c) => `@${c.owner.handle} caught the last bus with ${many(c.facts.score ?? 0, 'point', 'points')}.`, key: 'Beat it', poster: 'Shove' },
  },
  exam: {
    ghost: roundOf('exam', 'Cheat'),
    beat: { base: (c) => `@${c.owner.handle} got a ${gpaText(c.facts.score ?? 0)} and learned nothing.`, key: 'Beat it', poster: 'Cheat' },
  },
  sandwich: {
    ghost: roundOf('sandwich', 'Stack'),
    beat: {
      base: (c) => `@${c.owner.handle} ${c.play['beaten'] === true ? `beat ${Number.isInteger(c.play['cook']) ? cookName(c.play['cook'] as number) : 'the cook'} with` : 'stacked'} ${many(c.facts.score ?? 0, 'layer', 'layers')}.`,
      key: 'Beat it', poster: 'Stack',
    },
  },
  ground: {
    // Whoever they were with is never named: a stranger, or the computer when it was the computer.
    beat: {
      base: (c) => {
        const who = `@${c.owner.handle}`;
        const days = many(c.facts.score ?? 0, 'day', 'days');
        const computer = c.play['computer'] === true;
        if (c.play['how'] === 'robbed') return `${who}, after ${days}: ${computer ? 'the computer' : 'their partner'} took everything and left.`;
        return c.play['how'] === 'together' ? `${who} and ${computer ? 'the computer' : 'a stranger'} have lasted ${days}.` : `${who} lasted ${days}.`;
      },
      key: 'Start your own', poster: 'Days', beat: (who) => `You outlasted ${who}.`,
    },
  },
  list: {
    // "Got in with a pizza." "Caught on the stairs. 11 tries." Who had the door is never said.
    beat: { base: listBase, key: 'Try the door', poster: 'List' },
  },
  deadline: {
    ghost: roundOf('deadline', 'Late'),
    beat: { base: (c) => `@${c.owner.handle} submitted at ${String(c.play['clock'] ?? '11:59:59')}. Nobody read it. ${many(c.facts.score ?? 0, 'point', 'points')}.`, key: 'Beat it', poster: 'Late' },
  },
};

export const wordsOf = (game: string, type: MomentType): GameWords | null => GAMES[game]?.[type] ?? null;

/**
 * The two lines of a card: the hook, and under it what there is to do. Every number is one the card
 * carries, and a claim about who beat it is only ever about players who tried this moment: somebody
 * may have done better without ever opening it, and nothing here counts them. A player is always "@handle" and never "he" or "she": the app does not know and does not guess.
 */
export function lines(card: Pick<MomentCard, 'game' | 'type' | 'owner' | 'facts' | 'play' | 'hook' | 'tally'>): { readonly line: string; readonly small: string | null } {
  const base = wordsOf(card.game, card.type)?.base(card) ?? `@${card.owner.handle} left this one.`;
  const who = `@${card.owner.handle}`;
  const h = card.hook;
  switch (h.kind) {
    case 'passed': return { line: `You passed ${who}.`, small: base };
    case 'friends': return { line: `${num(h.n)} of your friends tried this. None beat it.`, small: base };
    case 'unbeaten': return { line: `${num(h.tried)} tried this. Nobody beat it.`, small: base };
    case 'few': return { line: `Only ${num(h.beat)} of the ${num(h.tried)} who tried beat this.`, small: base };
    case 'streak': return { line: `End ${who}'s ${num(h.n)}-win streak.`, small: null };
    case 'tries': return { line: `This took ${who} ${many(h.n, 'try', 'tries')}.`, small: base };
    case 'comeback': return { line: `${who} was ${h.behind} down, and won.`, small: base };
    case 'close': return { line: `${who} lost by ${num(h.margin)}.`, small: base };
    case 'plain': return { line: base, small: tallyLine(card.tally) };
  }
}

/** The line of a card once the reader's own try has been decided in it. */
export function outcomeLine(card: Pick<MomentCard, 'game' | 'type'> & { readonly owner: Pick<PlayerCard, 'handle'> }, outcome: Exclude<Outcome, 'open'>): string {
  const who = `@${card.owner.handle}`;
  const words = wordsOf(card.game, card.type);
  if (outcome === 'beat') return words?.beat?.(who) ?? `You beat ${who}.`;
  if (outcome === 'missed') return words?.missed?.(who) ?? `${who} holds.`;
  return `Level with ${who}.`;
}

/** "5 players tried. 2 beat it." Null when nobody has. */
export const tallyLine = (tally: Pick<Tally, 'tried' | 'beat'>): string | null =>
  tally.tried > 0 ? `${many(tally.tried, 'player', 'players')} tried. ${num(tally.beat)} beat it.` : null;

const RELATION_RANK: Readonly<Record<string, number>> = { passed: 3, friend: 2, crew: 1 };
const HOOK_RANK: Readonly<Record<HookKind, number>> = { passed: 8, friends: 7, unbeaten: 6, few: 5, streak: 4, tries: 3, comeback: 2, close: 1, plain: 0 };

export interface Ranked {
  readonly id: string;
  readonly game: string;
  readonly relation: Relation;
  readonly hook: Hook;
  readonly at: Date;
}

/**
 * The order one reader meets moments in: someone they know first, then the stronger hook, then the
 * newer. After that the games take turns, so three daily scores never sit in a row while a hand and
 * a match are waiting. The same moments always give the same order.
 */
export function order<T extends Ranked>(moments: readonly T[]): T[] {
  const sorted = [...moments].sort((a, b) =>
    (RELATION_RANK[b.relation ?? ''] ?? 0) - (RELATION_RANK[a.relation ?? ''] ?? 0) ||
    HOOK_RANK[b.hook.kind] - HOOK_RANK[a.hook.kind] ||
    b.at.getTime() - a.at.getTime() || (a.id < b.id ? -1 : 1));
  const lanes = new Map<string, T[]>();
  for (const m of sorted) lanes.set(m.game, [...(lanes.get(m.game) ?? []), m]);
  const out: T[] = [];
  let last: string | null = null;
  while (out.length < sorted.length) {
    // The best moment left whose game is not the one just placed; when only that game is left, it carries on.
    const next = sorted.find((m) => !out.includes(m) && m.game !== last) ?? sorted.find((m) => !out.includes(m));
    if (!next) break;
    out.push(next);
    last = next.game;
  }
  return out;
}

/** The same moments with the first of `game`, when there is one, moved to the front: the game a new player is shown first. */
export function leadWith<T>(moments: readonly T[], gameOf: (moment: T) => string, game: string): T[] {
  const at = moments.findIndex((m) => gameOf(m) === game);
  return at < 1 ? [...moments] : [moments[at] as T, ...moments.slice(0, at), ...moments.slice(at + 1)];
}

// ---- The games that exist now ---------------------------------------------------------------------

/** A daily score is something to beat only when it is worth this much. Zero points is nothing to beat. */
export const DAILY_MIN_SCORE = 1;

/** Consecutive wins, newest first, until the first match that was not one. */
export function winStreak(outcomes: readonly ('won' | 'lost' | 'drew')[]): number {
  let n = 0;
  for (const o of outcomes) {
    if (o !== 'won') break;
    n += 1;
  }
  return n;
}

/** One round of a finished match, as a replay reads it: who took it, and what the other seat threw. */
export interface ReplayRound {
  /** 0 or 1: the seat that took the round. Null: nobody did. */
  readonly winner: 0 | 1 | null;
  readonly moves: readonly [string | null, string | null];
}

export interface ReplayPoint {
  /** Rounds already played when the reader sits down. */
  readonly from: number;
  /** The score at that point, from the seat the reader takes. */
  readonly mine: number;
  readonly theirs: number;
  /** Rounds to win the match. */
  readonly need: number;
  /** The other seat's real throws from that point on. Never sent to a card. */
  readonly throws: readonly string[];
}

/** A replay is offered for at most this many throws. */
export const REPLAY_MAX_THROWS = 7;

/**
 * Where a finished match turned: the latest point at which the winner was behind and the other seat
 * needed one more round. Null when the winner was never there, or when a round after it was not
 * played by both (a missed deadline is nothing to play against).
 */
export function turningPoint(rounds: readonly ReplayRound[], winner: 0 | 1, need: number): ReplayPoint | null {
  const other = winner === 0 ? 1 : 0;
  let mine = 0;
  let theirs = 0;
  let found: { from: number; mine: number; theirs: number } | null = null;
  for (let i = 0; i < rounds.length; i++) {
    const r = rounds[i] as ReplayRound;
    if (r.winner === winner) mine += 1;
    else if (r.winner === other) theirs += 1;
    if (theirs === need - 1 && mine < theirs && mine < need) found = { from: i + 1, mine, theirs };
  }
  if (!found) return null;
  const rest = rounds.slice(found.from);
  const throws = rest.map((r) => r.moves[other]);
  if (throws.length === 0 || throws.length > REPLAY_MAX_THROWS || throws.some((t) => t === null) || rest.some((r) => r.moves[winner] === null)) return null;
  return { ...found, need, throws: throws as string[] };
}

const BEATS: Readonly<Record<string, string>> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

export interface ReplayResult {
  readonly outcome: Exclude<Outcome, 'open'>;
  readonly mine: number;
  readonly theirs: number;
  /** The other seat's throws the reader actually met, in order: the match stops when it is decided. */
  readonly met: readonly string[];
}

/**
 * Play a replay: the reader's throws against the other seat's real ones, from the stored score. The
 * match stops the moment either side has the rounds it needs. Out of throws with nobody there is level.
 */
export function playReplay(point: ReplayPoint, moves: readonly string[]): ReplayResult {
  let { mine, theirs } = point;
  const met: string[] = [];
  for (let i = 0; i < point.throws.length && i < moves.length; i++) {
    const [m, t] = [moves[i] as string, point.throws[i] as string];
    met.push(t);
    if (BEATS[m] === t) mine += 1;
    else if (BEATS[t] === m) theirs += 1;
    if (mine >= point.need) return { outcome: 'beat', mine, theirs, met };
    if (theirs >= point.need) return { outcome: 'missed', mine, theirs, met };
  }
  return { outcome: 'level', mine, theirs, met };
}

/** A player holds a ninth of the canvas, for a turf moment, with at least this many cells there. */
export const TURF_MIN = 6;
/** A turf try is decided by what the reader paints inside this many hours. */
export const TURF_HOURS = 24;
/** A win in a head-to-head game is there to be beaten for this long, or until its player wins again. */
export const DUEL_DAYS = 7;
/** What a round left in the feed is about: the seed it was played on, by which rules. Null when it is something else. */
export const roundAbout = (seed: number, version: number): string => `round:${seed}:${version}`;
export function readRound(about: string): { readonly seed: number; readonly version: number } | null {
  const m = /^round:(\d{1,10}):(\d{1,4})$/.exec(about);
  return m ? { seed: Number(m[1]), version: Number(m[2]) } : null;
}
/** A try at one is decided by the reader's next match, when they finish it inside this many hours. */
export const DUEL_HOURS = 24;
/** The ninth a cell falls in, 0 to 8, row by row from the top-left: the same split `feed.canvasPart` names. */
export function partOf(x: number, y: number, width: number, height: number): number {
  const third = (v: number, size: number): number => Math.min(2, Math.max(0, Math.floor(((v + 0.5) / size) * 3)));
  return third(y, height) * 3 + third(x, width);
}
export const PARTS = ['top-left', 'top', 'top-right', 'left', 'middle', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;

/** Who holds each ninth: the player with the most cells there, when that is at least TURF_MIN and nobody is level with them. */
export function holders(cells: ReadonlyArray<{ readonly part: number; readonly ownerId: string; readonly n: number }>): Array<{ part: number; ownerId: string; held: number }> {
  const out: Array<{ part: number; ownerId: string; held: number }> = [];
  for (let part = 0; part < PARTS.length; part++) {
    const here = cells.filter((c) => c.part === part).sort((a, b) => b.n - a.n || (a.ownerId < b.ownerId ? -1 : 1));
    const top = here[0];
    if (!top || top.n < TURF_MIN || here[1]?.n === top.n) continue;
    out.push({ part, ownerId: top.ownerId, held: top.n });
  }
  return out;
}

// ---- What the API sends ---------------------------------------------------------------------------

/** POST /api/v1/moments/:id/try. The body is the game's own: three throws, a list of throws, or nothing. */
export interface TryRequest {
  readonly moves?: readonly string[];
}

/** What came of a try. `reveal` is what the reader may now see of the other side. */
export interface TryResponse {
  readonly outcome: Outcome;
  readonly tally: { readonly tried: number; readonly beat: number };
  readonly reveal?: Readonly<Record<string, string | number | boolean | readonly string[]>>;
}

/** The catch-up's two cards about moments (docs/FEED.md §3a). */
export interface HeldCard {
  readonly id: string;
  readonly kind: 'held';
  readonly game: string;
  readonly type: MomentType;
  readonly facts: Facts;
  readonly play: Play;
  /** Decided tries on the reader's moment since they last caught up, and how many beat it. */
  readonly tried: number;
  readonly beat: number;
  /** Up to three of the players who beat it, by handle. */
  readonly people: readonly PlayerCard[];
}

export interface TriedCard {
  readonly id: string;
  readonly kind: 'tried';
  readonly game: string;
  readonly type: MomentType;
  readonly owner: PlayerCard;
  readonly facts: Facts;
  readonly play: Play;
  readonly outcome: Exclude<Outcome, 'open'>;
}

/** The line of a card about the reader's own moment. */
export function heldLine(card: Pick<HeldCard, 'tried' | 'beat' | 'people'>): string {
  const went = `${many(card.tried, 'player', 'players')} went for yours.`;
  if (card.beat === 0) return `${went} None beat it.`;
  const first = card.people[0];
  if (card.beat === 1 && card.tried === 1 && first) return `@${first.handle} beat yours.`;
  return `${went} ${num(card.beat)} beat it.`;
}

/** The line of a card about a try of the reader's that has been decided since. */
export function triedLine(card: Pick<TriedCard, 'owner' | 'outcome'>): string {
  const who = `@${card.owner.handle}`;
  return card.outcome === 'beat' ? `You beat ${who}.` : card.outcome === 'level' ? `You and ${who} finished level.` : `You didn't get past ${who}.`;
}
