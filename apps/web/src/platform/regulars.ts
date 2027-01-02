// apps/web — the three friends a new player meets on the bus in first run (first-scene.tsx) and again in the
// first cards of every game (game-scenes.tsx), and the faces everybody makes there. Characters like any
// player's (docs/CHARACTER.md), so there is one drawing of a person in Afterclass.
import { character } from '@quad/core';
import { picksOf, type Over } from './character';

/** Somebody of ours. Who is who, and in what order, was asked for (docs/FRONTEND.md §9b). */
const ours = (picks: Over): string => character.encode({ ...picksOf(character.STARTERS[1]!), glasses: 0, brows: 0, bottomColor: 11, shoeColor: 0, ...picks });

/** The three who are always here: a girl with long black hair and a fringe, a guy with black twists and a silver necklace, and a boy with messy light brown hair in red headphones. The first two always sit next to each other. */
export const FRIENDS = [
  ours({ skin: 5, hair: 17, hairColor: 0, eyes: 7, eyeColor: 1, lips: 1, top: 10, topColor: 12, tile: 6 }),
  ours({ skin: 14, head: 2, cheeks: 1, hair: 38, hairColor: 0, eyes: 1, eyeColor: 2, brows: 3, earrings: 1, metal: 1, neck: 3, build: 1, top: 1, topColor: 11, bottom: 0, bottomColor: 2, shoeColor: 9, tile: 10 }),
  ours({ skin: 3, head: 3, cheeks: 1, hair: 8, hairColor: 4, eyes: 1, eyeColor: 5, brows: 5, hat: 14, hatColor: 3, build: 1, top: 0, topColor: 3, bottom: 4, bottomColor: 2, tile: 0 }),
] as const;

export const BLINK: Over = { eyes: 6 };
export const LAUGH: Over = { eyes: 5, mouth: 12 };
export const GRIN: Over = { eyes: 5, mouth: 4 };
/** Something of theirs just went. */
export const OOPS: Over = { eyes: 9, mouth: 3 };
