// @quad/core — a player's own next step in a game (docs/FEED.md §7.15): the one thing they have not done yet.
//
// The API reads what a game keeps about the player (today's run, what they have earned, the next cook,
// whose turn it is in their camp) and says it as a `Turn`. This file is the words of it and the order
// turns are met in, so the site and the iPhone app say the same thing. Pure. A card can only say what a
// stored number says (ADR-0015): a day that is over, an upgrade nobody can afford or a partner who is the
// computer has no line here that claims otherwise.
import { GEAR_WORDS as BUS_GEAR, type Gear as BusGear } from '../bus/index.js';
import { NIGHT_WORDS, TROUBLES, type Trouble } from '../deadline/index.js';
import { GEAR_WORDS as EXAM_GEAR, gearName as examGear, type GearId } from '../exam/index.js';
import { fnv1a } from '../platform/pulse.js';
import { cookName } from '../sandwich/cooks.js';
import { TWIST_WORDS, type Twist } from '../squirrels/index.js';

/**
 * `new`: never played. `today`: the one run everybody on campus gets today, not played yet. `buy`: an
 * upgrade that can be had now. `save`: the nearest upgrade, and exactly what is missing. `cook`: who is
 * next on the ladder, and today's special. `night`: what is wrong tonight, and how many of the month's
 * nights are in. `twist`: today's rule, and when ranks start over. `camp`: the player's turn in a camp;
 * `waited` only when another player has taken theirs. `rest`: between two camps, with days still standing.
 * `plain`: nothing new to say, and the game is open.
 */
export type Turn =
  | { readonly kind: 'new' }
  | { readonly kind: 'today' }
  | { readonly kind: 'buy'; readonly item: string; readonly level: number }
  | { readonly kind: 'save'; readonly item: string; readonly level: number; readonly more: number }
  | { readonly kind: 'cook'; readonly rung: number; readonly special: string | null }
  | { readonly kind: 'night'; readonly night: number; readonly done: number; readonly of: number }
  | { readonly kind: 'twist'; readonly twist: Twist; readonly ends: string }
  | { readonly kind: 'camp'; readonly day: number; readonly waited: boolean }
  | { readonly kind: 'rest'; readonly days: number }
  | { readonly kind: 'plain' };
export type TurnKind = Turn['kind'];

/** A turn in one game, with what the registry calls the game on the side that asked. */
export interface GameTurn {
  readonly game: string;
  /** As it is written in a sentence: "Last Bus". */
  readonly name: string;
  readonly tagline: string;
  /** Where the game is played on the platform. */
  readonly path: string;
  readonly turn: Turn;
}

/** What an upgrade is called at its next level, and what it does. Null: a game with upgrades and no words for them yet. */
export function gearWords(game: string, item: string, level: number): { readonly name: string; readonly does: string } | null {
  if (game === 'bus') return Object.hasOwn(BUS_GEAR, item) ? BUS_GEAR[item as BusGear] : null;
  if (game === 'exam') return Object.hasOwn(EXAM_GEAR, item) ? { name: examGear(item, { [item]: level }), does: EXAM_GEAR[item as GearId].does } : null;
  return null;
}

/** What each game pays its runs in. */
const COIN: Readonly<Record<string, readonly [one: string, many: string]>> = { exam: ['credit', 'credits'] };
/** What the campus's one run of the day is called. */
const TODAY: Readonly<Record<string, string>> = { bus: "You haven't caught today's bus.", exam: "You haven't sat today's exam." };
/** Pages that put the day's own run first when they are asked to (docs/LAST_BUS.md §4). On the others both keys stand side by side. */
const ASKS: Readonly<Record<string, string>> = { bus: '?run=today' };

export interface TurnWords {
  readonly line: string;
  readonly sub?: string;
  readonly key: string;
  readonly href: string;
}

const many = (n: number, one: string, more: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
const dated = (iso: string, zone: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone });

/** The words of a turn: one line, one small line, and the key. `zone` is the campus's own clock. */
export function wordsOf({ game, name, tagline, path, turn }: GameTurn, zone: string): TurnWords {
  const play = { key: `Play ${name}`, href: path };
  switch (turn.kind) {
    case 'new': return { line: tagline, sub: `Your first go at ${name}.`, ...play };
    case 'today': return { line: TODAY[game] ?? `You haven't played today's ${name}.`, sub: 'The whole campus gets the same one.', key: "Play today's", href: `${path}${ASKS[game] ?? ''}` };
    case 'buy':
    case 'save': {
      const gear = gearWords(game, turn.item, turn.level);
      const [one, more] = COIN[game] ?? ['coin', 'coins'];
      if (!gear) return { line: tagline, ...play };
      return turn.kind === 'buy'
        ? { line: `You have the ${more} for ${gear.name}.`, sub: `${gear.does}.`, key: 'Get it', href: path }
        : { line: `${many(turn.more, one, more)} to ${gear.name}.`, sub: `${gear.does}.`, ...play };
    }
    case 'cook': return { line: `${cookName(turn.rung)} is next.`, ...(turn.special ? { sub: `Today's special: ${turn.special}.` } : {}), ...play };
    case 'night':
      return { line: `Tonight: ${NIGHT_WORDS[TROUBLES[turn.night % TROUBLES.length] as Trouble]}.`, sub: `${turn.done} of ${turn.of} nights handed in this month.`, ...play };
    case 'twist': {
      const [called, does] = TWIST_WORDS[turn.twist];
      return { line: `Today: ${called}. ${does}`, sub: `Ranks start over on ${dated(turn.ends, zone)}.`, ...play };
    }
    case 'camp':
      return turn.waited
        ? { line: 'Your partner took their turn.', sub: `Day ${turn.day} is waiting on you.`, key: 'Take yours', href: path }
        : { line: `Day ${turn.day} is waiting on you.`, sub: `Your camp in ${name}.`, key: 'Take your turn', href: path };
    case 'rest': return { line: `${many(turn.days, 'day', 'days')} and still standing.`, sub: 'Find the next camp.', ...play };
    case 'plain': return { line: tagline, ...play };
  }
}

/**
 * The key's words for somebody who is read the card and does not see it. The game's name is drawn on the
 * cover alone when the key does not say it ("Take yours"), so it is said after the words on the key.
 * Undefined when the key names the game itself.
 */
export const keySaid = (words: Pick<TurnWords, 'key'>, name: string): string | undefined => (words.key.includes(name) ? undefined : `${words.key}, ${name}`);

/** Who is met first: somebody waiting, then what can be done only now, then what is new, then what is left. */
const RANK: Readonly<Record<TurnKind, number>> = { camp: 0, buy: 1, today: 2, night: 2, cook: 2, twist: 2, new: 2, rest: 3, save: 3, plain: 4 };

/**
 * The order one player meets turns in on one day. Equal turns are mixed by the player and the day, so no
 * game stands first for everybody because of where it is in the registry.
 */
export function order<T extends Pick<GameTurn, 'game' | 'turn'>>(turns: readonly T[], userId: string, day: string): T[] {
  const at = (t: T): number => fnv1a(`turn:${userId}:${day}:${t.game}`);
  return [...turns].sort((a, b) => RANK[a.turn.kind] - RANK[b.turn.kind] || at(a) - at(b) || (a.game < b.game ? -1 : 1));
}

/** Shown on this many days of the last `REST_DAYS` and never opened: the game's own card rests. */
export const REST_AFTER = 3;
export const REST_DAYS = 7;

/**
 * Whether a game's own card rests: it was shown on REST_AFTER different days of the last REST_DAYS and the
 * game was never opened from it. Somebody waiting for the player is told regardless, which the caller decides.
 */
export function resting(cards: readonly { readonly day: string; readonly shown: boolean; readonly done: boolean }[], today: string): boolean {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - REST_DAYS * 86_400_000).toISOString().slice(0, 10);
  // Today's own card is not a day gone by: it stays where it is until the day is over.
  const lately = cards.filter((c) => c.day > from && c.day < today && c.shown);
  return !lately.some((c) => c.done) && new Set(lately.map((c) => c.day)).size >= REST_AFTER;
}

/** GET /api/v1/next/game: what to play after a round of something else. Null when nothing else is open. */
export interface NextGameResponse {
  readonly next: (TurnWords & { readonly game: string; readonly name: string }) | null;
}
