// apps/web — what the character maker offers, and where (docs/CHARACTER.md §4). Pure: the tabs, what sits
// in each, and the steps a player can take back. maker.tsx draws it.
import { character } from '@quad/core';
import type { Crop, Over } from './character';

export type TabKey = 'start' | 'skin' | 'hair' | 'eyes' | 'face' | 'beard' | 'glasses' | 'headwear' | 'jewelry' | 'body' | 'tops' | 'bottoms' | 'backdrop';

export interface Section {
  readonly field: character.Field;
  /** One word over the options. */
  readonly label: string;
  /** `pictures` of the player with each option, `colors` as plain swatches, or `backs`: the player's face on each color. */
  readonly as: 'pictures' | 'colors' | 'backs';
  /** The part of the picture its options show. */
  readonly crop?: Crop;
  /** Laid over the player's own look in the options, where something else would hide what is being picked. */
  readonly over?: Over;
  /** Not there at all: what it changes cannot be seen on this person. */
  readonly gone?: (picks: character.Picks) => boolean;
  /** The colors it comes in, in one row over the options that stays in view while they scroll. */
  readonly color?: {
    readonly field: character.Field;
    readonly label: string;
    /** Switched off while there is nothing on to color. It keeps its place, so nothing jumps. */
    readonly off?: (picks: character.Picks) => boolean;
  };
}

export interface Tab {
  readonly key: TabKey;
  readonly label: string;
  /** The stage comes in on the face, or shows the whole person. */
  readonly near: boolean;
  /** The tab's own picture: a part of the player, wearing the thing if they do not. Without one, their skin. */
  readonly art?: { readonly crop: Crop; readonly over?: (picks: character.Picks) => Over };
  readonly sections: readonly Section[];
}

/** Parts of the person, in cells of the 40 by 54 picture. */
const HEAD: Crop = [3, 2, 34, 34];
const BUST: Crop = [0, 1, 40, 39];
const FACE: Crop = [8, 14, 24, 24];
const EYES: Crop = [7, 13, 26, 18];
const JAW: Crop = [8, 18, 24, 20];
const EARS: Crop = [2, 12, 36, 26];
const TORSO: Crop = [8, 30, 24, 20];
const LEGS: Crop = [9, 38, 22, 16];
const WHOLE: Crop = [0, 0, 40, 54];

const earsCovered = (p: character.Picks): boolean => character.covered(p).ears;
/** Covered all round, so the shape of the head under it cannot be told. */
const wrapped = (p: character.Picks): boolean => character.covered(p).hair && character.covered(p).ears;
const seated = (p: character.Picks): boolean => p.move === 1;
const wearing = (field: character.Field, option: number) => (p: character.Picks): Over => (p[field] > 0 ? {} : { [field]: option });

/** Nothing that can be seen on them is metal: every metal gives the same picture. A chain and the bands of a braid count too. */
const noMetal = (picks: character.Picks): boolean => new Set(character.OPTIONS.metal.map((_, metal) => character.figure({ ...picks, metal }, 'big').cells.join())).size === 1;

export const TABS: readonly Tab[] = [
  { key: 'start', label: 'Start', near: false, art: { crop: HEAD }, sections: [] },
  {
    key: 'skin',
    label: 'Skin',
    near: true,
    sections: [
      { field: 'skin', label: 'Skin', as: 'colors' },
      { field: 'cheeks', label: 'Cheeks', as: 'pictures', crop: FACE },
      { field: 'freckles', label: 'Freckles', as: 'pictures', crop: FACE },
      { field: 'mark', label: 'Marks', as: 'pictures', crop: FACE },
    ],
  },
  {
    key: 'hair',
    label: 'Hair',
    near: true,
    art: { crop: [6, 2, 28, 20] },
    // Under headwear that covers it all, the colors stay: they are the eyebrows' too.
    sections: [{ field: 'hair', label: 'Hair', as: 'pictures', crop: BUST, gone: (p) => character.covered(p).hair, color: { field: 'hairColor', label: 'Hair color' } }],
  },
  {
    key: 'eyes',
    label: 'Eyes',
    near: true,
    art: { crop: [10, 18, 20, 12], over: () => ({ glasses: 0 }) },
    sections: [
      { field: 'eyes', label: 'Eyes', as: 'pictures', crop: EYES, over: { glasses: 0 }, color: { field: 'eyeColor', label: 'Eye color' } },
      { field: 'eyeGap', label: 'Spacing', as: 'pictures', crop: EYES, over: { glasses: 0 } },
      { field: 'brows', label: 'Brows', as: 'pictures', crop: EYES, over: { glasses: 0 } },
      { field: 'makeup', label: 'Makeup', as: 'pictures', crop: EYES, over: { glasses: 0 } },
    ],
  },
  {
    key: 'face',
    label: 'Face',
    near: true,
    art: { crop: [12, 24, 16, 12] },
    sections: [
      { field: 'head', label: 'Shape', as: 'pictures', crop: [5, 10, 30, 28], gone: wrapped },
      { field: 'nose', label: 'Nose', as: 'pictures', crop: JAW },
      { field: 'mouth', label: 'Mouth', as: 'pictures', crop: JAW, color: { field: 'lips', label: 'Lip color' } },
      { field: 'ears', label: 'Ears', as: 'pictures', crop: EARS, gone: earsCovered },
    ],
  },
  {
    key: 'beard',
    label: 'Beard',
    near: true,
    art: { crop: [8, 24, 24, 16], over: wearing('beard', 6) },
    sections: [{ field: 'beard', label: 'Beard', as: 'pictures', crop: [6, 16, 28, 24], color: { field: 'beardColor', label: 'Beard color', off: (p) => p.beard === 0 } }],
  },
  {
    key: 'glasses',
    label: 'Glasses',
    near: true,
    art: { crop: [8, 16, 24, 16], over: wearing('glasses', 1) },
    sections: [{ field: 'glasses', label: 'Glasses', as: 'pictures', crop: EYES, color: { field: 'glassesColor', label: 'Frame color', off: (p) => p.glasses === 0 } }],
  },
  {
    key: 'headwear',
    label: 'Headwear',
    near: true,
    art: { crop: HEAD, over: wearing('hat', 8) },
    sections: [{ field: 'hat', label: 'Headwear', as: 'pictures', crop: BUST, color: { field: 'hatColor', label: 'Headwear color', off: (p) => p.hat === 0 } }],
  },
  {
    key: 'jewelry',
    label: 'Jewelry',
    near: true,
    art: { crop: [2, 20, 18, 18], over: (p) => (earsCovered(p) ? wearing('piercing', 1)(p) : wearing('earrings', 2)(p)) },
    sections: [
      { field: 'piercing', label: 'Piercings', as: 'pictures', crop: FACE, color: { field: 'metal', label: 'Metal', off: noMetal } },
      { field: 'earrings', label: 'Earrings', as: 'pictures', crop: EARS, gone: earsCovered },
    ],
  },
  {
    key: 'body',
    label: 'Body',
    near: false,
    art: { crop: WHOLE },
    sections: [
      { field: 'build', label: 'Build', as: 'pictures', crop: WHOLE },
      { field: 'height', label: 'Height', as: 'pictures', crop: WHOLE, gone: seated },
      { field: 'move', label: 'Mobility', as: 'pictures', crop: WHOLE },
      { field: 'aid', label: 'Hearing', as: 'pictures', crop: EARS, gone: earsCovered },
    ],
  },
  {
    key: 'tops',
    label: 'Tops',
    near: false,
    art: { crop: TORSO },
    sections: [
      { field: 'top', label: 'Tops', as: 'pictures', crop: TORSO, color: { field: 'topColor', label: 'Top color' } },
      { field: 'neck', label: 'Neckwear', as: 'pictures', crop: TORSO, color: { field: 'neckColor', label: 'Neckwear color', off: (p) => p.neck === 0 } },
    ],
  },
  {
    key: 'bottoms',
    label: 'Bottoms',
    near: false,
    art: { crop: LEGS },
    sections: [
      { field: 'bottom', label: 'Bottoms', as: 'pictures', crop: LEGS, gone: seated, color: { field: 'bottomColor', label: 'Bottom color' } },
      { field: 'shoes', label: 'Shoes', as: 'pictures', crop: LEGS, color: { field: 'shoeColor', label: 'Shoe color' } },
    ],
  },
  { key: 'backdrop', label: 'Backdrop', near: false, art: { crop: HEAD }, sections: [{ field: 'tile', label: 'Backdrop', as: 'backs' }] },
];

/** The looks a player has been through, newest last. */
export type Steps = readonly string[];
/** How far back Undo goes. */
export const STEPS_KEPT = 60;

export const now = (steps: Steps): string => steps[steps.length - 1]!;

export function step(steps: Steps, look: string): Steps {
  return look === now(steps) ? steps : [...steps, look].slice(-STEPS_KEPT);
}

export function back(steps: Steps): Steps {
  return steps.length > 1 ? steps.slice(0, -1) : steps;
}

/** One pick changed. A look that would not be one (a stale page's option) changes nothing. */
export function picked(look: string, field: character.Field, option: number): string {
  const picks = character.parse(look);
  if (!picks || !character.OPTIONS[field][option]) return look;
  return character.encode({ ...picks, [field]: option });
}

// What a player has changed and not saved is kept in this browser, so leaving halfway loses nothing.
const KEY = (handle: string): string => `afterclass.character.${handle.toLowerCase()}`;

export function draft(handle: string): string | null {
  try {
    const kept = window.localStorage.getItem(KEY(handle));
    return character.isLook(kept) ? kept : null;
  } catch {
    return null;
  }
}

export function keep(handle: string, look: string | null): void {
  try {
    if (look) window.localStorage.setItem(KEY(handle), look);
    else window.localStorage.removeItem(KEY(handle));
  } catch {
    /* nothing to keep it in */
  }
}
