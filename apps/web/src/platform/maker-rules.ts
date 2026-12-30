// apps/web — what the character maker offers, and where (docs/CHARACTER.md §4). Pure: the groups, the parts in
// each, and the steps a player can take back. maker.tsx draws it.
import { character } from '@quad/core';
import type { Crop, Over } from './character';
import type { SpriteName } from './pixels';

export type GroupKey = 'start' | 'skin' | 'face' | 'hair' | 'body' | 'clothes' | 'extras';

/** The colors a part comes in, in one row over its options that stays in view while they scroll. */
export interface Colors {
  readonly field: character.Field;
  readonly label: string;
  /** Switched off while there is nothing on to color. It keeps its place, so nothing jumps. */
  readonly off?: (picks: character.Picks) => boolean;
}

/** Two keys on the stage that move a part of the face, one step at a time. */
export interface Nudge {
  readonly field: character.Field;
  readonly label: string;
  /** Its options from one end to the other. The list itself only grows at its end, so it is not in this order. */
  readonly order: readonly number[];
  readonly keys: readonly [{ readonly label: string; readonly icon: SpriteName }, { readonly label: string; readonly icon: SpriteName }];
}

/** One thing to change: a name in the row under the groups, and a sheet of its options. */
export interface Part {
  readonly field: character.Field;
  /** One word. */
  readonly label: string;
  /** The stage comes in on the face, or shows the whole person. */
  readonly near: boolean;
  /** `pictures` of the player with each option, `colors` as plain swatches, or `backs`: the player's face on each color. */
  readonly as: 'pictures' | 'colors' | 'backs';
  /** The part of the picture its options show. */
  readonly crop?: Crop;
  /** Laid over the player's own look in the options, where something else would hide what is being picked. */
  readonly over?: Over;
  /** What it changes cannot be seen on this person, so it is left out. */
  readonly gone?: (picks: character.Picks) => boolean;
  /** Its colors stay when it is gone: they can be seen on something else. */
  readonly colorStays?: true;
  readonly color?: (picks: character.Picks) => Colors;
  readonly nudge?: Nudge;
}

export interface Group {
  readonly key: GroupKey;
  readonly label: string;
  /** Its own picture: a part of the player, wearing the thing if they do not. Without one, their skin. */
  readonly art?: { readonly crop: Crop; readonly over?: (picks: character.Picks) => Over };
  /** Start has none: it is a sheet of people to start from. */
  readonly parts: readonly Part[];
}

/** Parts of the person, in cells of the 40 by 54 picture. */
const HEAD: Crop = [3, 2, 34, 34];
const BUST: Crop = [0, 1, 40, 39];
const FACE: Crop = [8, 14, 24, 24];
const EYES: Crop = [7, 13, 26, 18];
const JAW: Crop = [10, 18, 20, 15];
const EARS: Crop = [2, 12, 36, 26];
const TORSO: Crop = [8, 32, 24, 19];
const LEGS: Crop = [9, 38, 22, 16];
const WHOLE: Crop = [0, 0, 40, 54];

const earsCovered = (p: character.Picks): boolean => character.covered(p).ears;
/** Covered all round, so the shape of the head under it cannot be told. */
const wrapped = (p: character.Picks): boolean => character.covered(p).hair && character.covered(p).ears;
const seated = (p: character.Picks): boolean => p.move === 1;
const wearing = (field: character.Field, option: number) => (p: character.Picks): Over => (p[field] > 0 ? {} : { [field]: option });
const colors = (field: character.Field, label: string, off?: Colors['off']) => (): Colors => ({ field, label, ...(off ? { off } : {}) });

/** Whether another color of this kind would show on them. A chain and the bands of a braid are metal too. */
const same = (field: character.Field) => (picks: character.Picks): boolean => new Set(character.OPTIONS[field].map((_, i) => character.figure({ ...picks, [field]: i }, 'big').cells.join())).size === 1;
const metal = colors('metal', 'Metal', same('metal'));
/** The chain and the pendant are metal. Everything else round a neck is cloth, or has only its own color. */
const neckMetal = new Set([character.OPTIONS.neck.indexOf('Chain'), character.OPTIONS.neck.indexOf('Pendant')]);

export const GROUPS: readonly Group[] = [
  { key: 'start', label: 'Start', art: { crop: HEAD }, parts: [] },
  {
    key: 'skin',
    label: 'Skin',
    parts: [
      { field: 'skin', label: 'Tone', near: true, as: 'colors' },
      { field: 'cheeks', label: 'Cheeks', near: true, as: 'pictures', crop: FACE },
      { field: 'freckles', label: 'Freckles', near: true, as: 'pictures', crop: FACE },
      { field: 'mark', label: 'Marks', near: true, as: 'pictures', crop: FACE },
      { field: 'makeup', label: 'Makeup', near: true, as: 'pictures', crop: EYES, over: { glasses: 0 } },
    ],
  },
  {
    key: 'face',
    label: 'Face',
    art: { crop: [10, 16, 20, 15], over: () => ({ glasses: 0 }) },
    parts: [
      { field: 'head', label: 'Shape', near: true, as: 'pictures', crop: [5, 10, 30, 28], gone: wrapped },
      {
        field: 'eyes',
        label: 'Eyes',
        near: true,
        as: 'pictures',
        crop: EYES,
        over: { glasses: 0 },
        color: colors('eyeColor', 'Eye color'),
        nudge: { field: 'eyeGap', label: 'Move the eyes', order: [1, 0, 2], keys: [{ label: 'Eyes closer', icon: 'closer' }, { label: 'Eyes wider', icon: 'wider' }] },
      },
      { field: 'brows', label: 'Brows', near: true, as: 'pictures', crop: EYES, over: { glasses: 0 } },
      { field: 'nose', label: 'Nose', near: true, as: 'pictures', crop: JAW },
      {
        field: 'mouth',
        label: 'Mouth',
        near: true,
        as: 'pictures',
        crop: JAW,
        color: colors('lips', 'Lip color'),
        nudge: { field: 'mouthAt', label: 'Move the mouth', order: [1, 0, 2, 3], keys: [{ label: 'Mouth up', icon: 'up' }, { label: 'Mouth down', icon: 'down' }] },
      },
      { field: 'ears', label: 'Ears', near: true, as: 'pictures', crop: EARS, gone: earsCovered },
    ],
  },
  {
    key: 'hair',
    label: 'Hair',
    art: { crop: [6, 2, 28, 20] },
    parts: [
      // Under headwear that covers it all, the colors stay: they are the eyebrows' too.
      { field: 'hair', label: 'Hair', near: true, as: 'pictures', crop: BUST, gone: (p) => character.covered(p).hair, colorStays: true, color: colors('hairColor', 'Hair color') },
      { field: 'hat', label: 'Headwear', near: true, as: 'pictures', crop: BUST, color: colors('hatColor', 'Headwear color', (p) => p.hat === 0) },
      { field: 'beard', label: 'Beard', near: true, as: 'pictures', crop: [6, 16, 28, 24], color: colors('beardColor', 'Beard color', (p) => p.beard === 0) },
    ],
  },
  {
    key: 'body',
    label: 'Body',
    art: { crop: WHOLE },
    parts: [
      { field: 'build', label: 'Build', near: false, as: 'pictures', crop: WHOLE },
      { field: 'height', label: 'Height', near: false, as: 'pictures', crop: WHOLE, gone: seated },
      { field: 'move', label: 'Mobility', near: false, as: 'pictures', crop: WHOLE },
      { field: 'aid', label: 'Hearing', near: true, as: 'pictures', crop: EARS, gone: earsCovered },
    ],
  },
  {
    key: 'clothes',
    label: 'Clothes',
    art: { crop: [8, 34, 24, 17] },
    parts: [
      { field: 'top', label: 'Tops', near: false, as: 'pictures', crop: TORSO, color: colors('topColor', 'Top color') },
      // A lap in a wheelchair is drawn one way, in the color of the bottoms.
      { field: 'bottom', label: 'Bottoms', near: false, as: 'pictures', crop: LEGS, gone: seated, colorStays: true, color: colors('bottomColor', 'Bottom color') },
      { field: 'shoes', label: 'Shoes', near: false, as: 'pictures', crop: LEGS, color: colors('shoeColor', 'Shoe color') },
      { field: 'neck', label: 'Neckwear', near: false, as: 'pictures', crop: TORSO, color: (p) => (neckMetal.has(p.neck) ? metal() : { field: 'neckColor', label: 'Neckwear color', off: same('neckColor') }) },
    ],
  },
  {
    key: 'extras',
    label: 'Extras',
    art: { crop: [8, 16, 24, 16], over: wearing('glasses', 1) },
    parts: [
      { field: 'glasses', label: 'Glasses', near: true, as: 'pictures', crop: EYES, color: colors('glassesColor', 'Frame color', (p) => p.glasses === 0) },
      { field: 'earrings', label: 'Earrings', near: true, as: 'pictures', crop: EARS, gone: earsCovered, color: metal },
      { field: 'piercing', label: 'Piercings', near: true, as: 'pictures', crop: FACE, color: metal },
      { field: 'tile', label: 'Backdrop', near: false, as: 'backs' },
    ],
  },
];

// ---- What the player's own face does on the stage ---------------------------------------------------------
/** A blink. */
export const BLINK: Over = { eyes: 6 };
/** Eyes with no lids left to close: Happy, Line and Wink. */
export const SHUT: readonly number[] = [5, 6, 8];
/** When the character is saved. */
export const CHEER: Over = { eyes: 5, mouth: 4 };

/** The parts of a group that can change something on this person. */
export function parts(group: Group, picks: character.Picks): readonly Part[] {
  return group.parts.filter((p) => p.colorStays || !p.gone?.(picks));
}

/** The part of a group that is open: the one asked for, or the first when that one is not there for this person. */
export function opened(group: Group, picks: character.Picks, field: character.Field | undefined): Part | undefined {
  const there = parts(group, picks);
  return there.find((p) => p.field === field) ?? there[0];
}

/** One step along a nudge, or nothing past its end. */
export function nudged(look: string, { field, order }: Nudge, by: 1 | -1): string | null {
  const picks = character.parse(look);
  const next = picks ? order[order.indexOf(picks[field]) + by] : undefined;
  return next === undefined ? null : picked(look, field, next);
}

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

/** `look` is on the server, so it need not be kept. Something changed since it was sent still is. */
export function settle(handle: string, look: string): void {
  if (draft(handle) === look) keep(handle, null);
}
