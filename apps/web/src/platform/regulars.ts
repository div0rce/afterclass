// apps/web — the three friends a new player meets on the bus in first run (first-scene.tsx) and again in the
// first cards of every game (game-scenes.tsx), and the faces everybody makes there. Characters like any
// player's (docs/CHARACTER.md), so there is one drawing of a person in Afterclass.
import { character } from '@quad/core';
import { picksOf, type Over } from './character';

/** Somebody of ours. Who is who, and in what order, was asked for (docs/FRONTEND.md §9b). */
const ours = (picks: Over): string => character.encode({ ...picksOf(character.STARTERS[1]!), glasses: 0, brows: 0, bottomColor: 11, shoeColor: 0, ...picks });

/** The three who are always here: a girl with long brown hair, a boy with messy light brown hair, and a guy with short locs and red headphones. */
export const FRIENDS = [
  ours({ skin: 4, hair: 18, hairColor: 3, eyes: 7, eyeColor: 2, lips: 1, top: 1, topColor: 14, tile: 0 }),
  ours({ skin: 3, head: 3, cheeks: 1, hair: 8, hairColor: 4, eyes: 1, eyeColor: 5, brows: 5, build: 1, top: 2, topColor: 9, bottomColor: 17, tile: 10 }),
  ours({ skin: 21, hair: 30, hairColor: 2, beard: 3, brows: 2, hat: 14, hatColor: 3, build: 1, top: 0, topColor: 3, bottom: 4, bottomColor: 2, tile: 6 }),
] as const;

/** The fourth on the bus: a girl with long black hair and a fringe. She is there whenever there are four, on the bus and in the room at the end, whoever the player made. */
export const FOURTH = ours({ skin: 5, hair: 17, hairColor: 0, eyes: 7, eyeColor: 1, lips: 1, top: 10, topColor: 12, tile: 6 });

export const BLINK: Over = { eyes: 6 };
export const LAUGH: Over = { eyes: 5, mouth: 12 };
export const GRIN: Over = { eyes: 5, mouth: 4 };
/** Something of theirs just went. */
export const OOPS: Over = { eyes: 9, mouth: 3 };
