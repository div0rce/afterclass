// @quad/core — what makes one day in Common Ground unlike the last (docs/GROUND.md §2a): the sky, whoever
// turns up at the fire, the wolves, what the two have built, and the word each of them has kept or not.
// Pure, like the rest: the server rolls, and every number is here.
import type { Good, Place, Sky } from './clearing.js';

/** So much of one thing. */
export interface Goods {
  readonly good: Good;
  readonly n: number;
}
/** What one asks of the other: goods, or on the night the wolves come, to stay up and watch. */
export type Ask = Goods | { readonly good: 'watch'; readonly n: 1 };
export const WATCH: Ask = { good: 'watch', n: 1 };

/** A dice roll: 0 to n - 1. The server's comes from its own randomness, never from a seed a page has seen. */
export type Roll = (n: number) => number;

// ---- Wolves -----------------------------------------------------------------------------------------

/** Every fourth night together the wolves come. */
export const WOLVES_EVERY = 4;
/** What they take from each store when nobody is up, and with a dog barking. */
export const WOLVES_TAKE = 4;
export const WOLVES_TAKE_DOG = 2;
/** Health it costs to hold them off alone. Two who watch lose nothing and gain one. */
export const WATCH_ALONE = 2;
export const WATCH_BOTH = 1;
export const isWolves = (together: number): boolean => together % WOLVES_EVERY === 0;

// ---- What lasts -------------------------------------------------------------------------------------

/** What can stand at a camp besides its huts. The dog is not built: it turns up, and stays if it is fed. */
export const THINGS = ['sled', 'path', 'smokehouse', 'tower', 'dog'] as const;
export type Thing = (typeof THINGS)[number];
export type Build = Exclude<Thing, 'dog'>;
/** What each takes to build, and the day of a run it can first come up. */
export const BUILDS: Readonly<Record<Build, { readonly wood: number; readonly from: number }>> = {
  sled: { wood: 4, from: 3 }, path: { wood: 4, from: 5 }, smokehouse: { wood: 6, from: 10 }, tower: { wood: 8, from: 20 },
};
/** What a smokehouse saves each of the two, every night. */
export const SMOKED = 1;
/** The first day of a run each place can be gathered in. */
export const PLACE_FROM: Readonly<Record<Place, number>> = { woods: 1, river: 3, den: 5, deep: 10 };

/** The days of a run that open something, and the place that opens. */
export const OPENINGS = [{ day: 3, place: 'river' }, { day: 5, place: 'den' }, { day: 10, place: 'deep' }, { day: 20, place: null }] as const;
export type Opening = (typeof OPENINGS)[number];
export const opensOn = (day: number): Opening | null => OPENINGS.find((o) => o.day === day) ?? null;
export const nextOpening = (day: number): Opening | null => OPENINGS.find((o) => o.day > day) ?? null;

// ---- The day ----------------------------------------------------------------------------------------

/** A cold snap: this much more wood for each, that night. */
export const FROST = 2;
/** What lies about on a day of plenty, and in fog, in percent of a plain day: fog hides it, so there is more. */
export const PLENTY_PERCENT = 150;
export const FOG_PERCENT = 120;
/** The first day together anything but a clear sky can come up: the first is for learning the other four steps. */
export const SKY_FROM = 2;
const SKIES: readonly Sky[] = ['fog', 'wind', 'frost', 'plenty'];

/** Somebody at the fire this morning: a trader with one swap for each of the two, or a stray dog. */
export type Visitor = { readonly who: 'trader'; readonly wants: Goods; readonly gives: Goods } | { readonly who: 'dog'; readonly wants: Goods };
export const DOG_EATS: Goods = { good: 'food', n: 2 };

/**
 * What kind of day it is. One thing at a time: a night of wolves or a storm is enough by itself, and a day
 * with something in the sky has nobody at the fire. Never the same sky twice running.
 */
export function dayOf(together: number, hard: boolean, before: Sky, things: readonly Thing[], roll: Roll): { readonly sky: Sky; readonly visitor: Visitor | null } {
  if (together < SKY_FROM || hard) return { sky: 'clear', visitor: null };
  const r = roll(10);
  if (r < 5) {
    const skies = SKIES.filter((s) => s !== before);
    return { sky: skies[roll(skies.length)]!, visitor: null };
  }
  return { sky: 'clear', visitor: r < 8 ? visitorFor(things, roll) : null };
}
function visitorFor(things: readonly Thing[], roll: Roll): Visitor {
  if (!things.includes('dog') && roll(2) === 0) return { who: 'dog', wants: DOG_EATS };
  const wants: Good = roll(2) === 0 ? 'wood' : 'food';
  const n = 2 + roll(2);
  return { who: 'trader', wants: { good: wants, n }, gives: { good: wants === 'wood' ? 'food' : 'wood', n: n + 1 + roll(2) } };
}

// ---- A player's word --------------------------------------------------------------------------------

/** What became of an okay: done, done in part, not done, or made good on a later night. */
export type Mark = 'kept' | 'part' | 'broken' | 'late';
/** How far back a word is remembered. */
export const WORD_KEPT = 12;
/** This many kept in a row and your word is good: keeping it again heals one more. */
export const GOOD_WORD = 3;
export const isGoodWord = (word: readonly Mark[]): boolean => word.length >= GOOD_WORD && word.slice(-GOOD_WORD).every((m) => m === 'kept');
export const marked = (word: readonly Mark[], mark: Mark | null): readonly Mark[] => (mark === null ? word : [...word, mark].slice(-WORD_KEPT));
/** A debt paid in full turns the last promise that was not kept into one that was kept late. */
export function madeGood(word: readonly Mark[]): readonly Mark[] {
  const at = word.findLastIndex((m) => m === 'broken' || m === 'part');
  return at < 0 ? word : word.map((m, i) => (i === at ? 'late' : m));
}
