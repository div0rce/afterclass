// apps/web — the three friends a new player meets on the bus in first run (first-scene.tsx) and again in the
// first cards of every game (game-scenes.tsx), and the faces everybody makes there. Characters like any
// player's (docs/CHARACTER.md), so there is one drawing of a person in Afterclass.
import { character } from '@quad/core';
import { picksOf, type Over } from './character';

/** A starting person in other colors, so nobody who sits down finds themselves already on the bus. */
const dressed = (starter: number, colors: Over): string => character.encode({ ...picksOf(character.STARTERS[starter]!), ...colors });

/** The three who are always here. */
export const FRIENDS = [dressed(8, { hairColor: 17, topColor: 5 }), dressed(2, { hatColor: 9, topColor: 4 }), dressed(9, { topColor: 12 })] as const;

export const BLINK: Over = { eyes: 6 };
export const LAUGH: Over = { eyes: 5, mouth: 12 };
export const GRIN: Over = { eyes: 5, mouth: 4 };
/** Something of theirs just went. */
export const OOPS: Over = { eyes: 9, mouth: 3 };
