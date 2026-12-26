// A character is a "look": one pick for each thing a player can change (docs/CHARACTER.md §2). It is stored
// and sent as one short string, a version digit and then one character per pick, so it fits in a column, a
// card and an address, and the server can check it without knowing anything about art.
import { NAMES } from './parts.js';
import { CLOTH, EYE, FRAMES, HAIR, LIPS, METAL, SKIN, TILES } from './palette.js';

/** Everything a player can pick, in the order a look stores it. Add to the end; never reorder (CHARACTER-INV-2). */
export const FIELDS = [
  'skin', 'head', 'ears', 'cheeks', 'freckles', 'mark',
  'eyes', 'eyeColor', 'eyeGap', 'brows', 'nose', 'mouth', 'lips',
  'hair', 'hairColor', 'beard', 'beardColor',
  'glasses', 'glassesColor', 'hat', 'hatColor', 'earrings', 'piercing', 'aid', 'metal',
  'build', 'height', 'top', 'topColor', 'bottom', 'bottomColor', 'shoes', 'shoeColor', 'move', 'tile',
  'makeup', 'neck', 'neckColor',
  'mouthAt',
] as const;
export type Field = (typeof FIELDS)[number];
export type Picks = Readonly<Record<Field, number>>;

const names = (list: readonly (readonly [string, unknown])[]): readonly string[] => list.map((c) => c[0]);
const tones = SKIN.map((_, i) => `Tone ${i + 1}`);

/** What each pick is called, option by option. A screen reader says these; the maker shows pictures. */
export const OPTIONS: Readonly<Record<Field, readonly string[]>> = {
  skin: tones,
  head: NAMES.head,
  ears: NAMES.ears,
  cheeks: NAMES.cheeks,
  freckles: NAMES.freckles,
  mark: NAMES.mark,
  eyes: NAMES.eyes,
  eyeColor: names(EYE),
  eyeGap: NAMES.eyeGap,
  brows: NAMES.brows,
  nose: NAMES.nose,
  mouth: NAMES.mouth,
  lips: names(LIPS),
  hair: NAMES.hair,
  hairColor: names(HAIR),
  beard: NAMES.beard,
  beardColor: ['Same as hair', ...names(HAIR)],
  glasses: NAMES.glasses,
  glassesColor: names(FRAMES),
  hat: NAMES.hat,
  hatColor: names(CLOTH),
  earrings: NAMES.earrings,
  piercing: NAMES.piercing,
  aid: NAMES.aid,
  metal: names(METAL),
  build: NAMES.build,
  height: NAMES.height,
  top: NAMES.top,
  topColor: names(CLOTH),
  bottom: NAMES.bottom,
  bottomColor: names(CLOTH),
  shoes: NAMES.shoes,
  shoeColor: names(CLOTH),
  move: NAMES.move,
  tile: names(TILES),
  makeup: NAMES.makeup,
  neck: NAMES.neck,
  neckColor: names(CLOTH),
  mouthAt: NAMES.mouthAt,
};

const VERSION = '1';
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The longest list a single character can count. A test holds every list to it. */
export const MOST = DIGITS.length;
/** How long a look was when the first characters were saved: the version and 38 picks. None is shorter. */
export const LENGTH = 39;

/**
 * Reads a look. Null for anything that is not exactly one: the only door a look from outside comes through.
 * A field added since the first release is written only once it, or one after it, is off its first option. So
 * a look saved before the field was there still reads, as the same person, and there is one way to write each.
 */
export function parse(look: unknown): Picks | null {
  if (typeof look !== 'string' || look.length < LENGTH || look.length > 1 + FIELDS.length || look[0] !== VERSION) return null;
  if (look.length > LENGTH && look.endsWith('0')) return null;
  const picks: Partial<Record<Field, number>> = {};
  for (let i = 0; i < FIELDS.length; i++) {
    const field = FIELDS[i]!;
    const n = i + 1 < look.length ? DIGITS.indexOf(look[i + 1]!) : 0;
    if (n < 0 || n >= OPTIONS[field].length) return null;
    picks[field] = n;
  }
  return picks as Picks;
}

/** Writes picks as a look. A pick outside its list is a bug in the caller, so it throws. */
export function encode(picks: Picks): string {
  let out = VERSION;
  for (const field of FIELDS) {
    const n = picks[field];
    if (!Number.isInteger(n) || n < 0 || n >= OPTIONS[field].length) throw new RangeError(`character: ${field} has no option ${String(n)}`);
    out += DIGITS[n]!;
  }
  return out.slice(0, LENGTH) + out.slice(LENGTH).replace(/0+$/, '');
}

export function isLook(look: unknown): look is string {
  return parse(look) !== null;
}

const BASE: Picks = {
  skin: 10, head: 0, ears: 0, cheeks: 0, freckles: 0, mark: 0,
  eyes: 0, eyeColor: 0, eyeGap: 0, brows: 0, nose: 0, mouth: 0, lips: 0,
  hair: 2, hairColor: 2, beard: 0, beardColor: 0,
  glasses: 0, glassesColor: 0, hat: 0, hatColor: 13, earrings: 0, piercing: 0, aid: 0, metal: 0,
  build: 1, height: 1, top: 0, topColor: 5, bottom: 0, bottomColor: 11, shoes: 0, shoeColor: 0, move: 0, tile: 0,
  makeup: 0, neck: 0, neckColor: 3, mouthAt: 0,
};
const make = (over: Partial<Record<Field, number>>): string => encode({ ...BASE, ...over });

/**
 * The faces a new player picks from, and the ones players who never picked are given. Made-up people, mixed
 * on purpose: every one differs from the others in more than a color.
 */
export const STARTERS: readonly string[] = [
  make({ skin: 22, hair: 24, hairColor: 0, eyes: 1, brows: 0, mouth: 6, lips: 3, earrings: 2, build: 2, top: 0, topColor: 5, bottom: 0, bottomColor: 11, tile: 0 }),
  make({ skin: 7, hair: 4, hairColor: 0, eyes: 0, glasses: 1, brows: 2, mouth: 0, build: 0, top: 1, topColor: 8, bottomColor: 1, shoeColor: 4, tile: 1 }),
  make({ skin: 13, hat: 1, hatColor: 13, eyes: 2, brows: 0, mouth: 1, head: 1, top: 4, topColor: 11, bottom: 3, bottomColor: 1, tile: 2 }),
  make({ skin: 3, hair: 9, hairColor: 6, eyes: 0, brows: 3, mouth: 4, beard: 6, freckles: 1, head: 3, build: 3, top: 5, topColor: 3, bottomColor: 1, tile: 3 }),
  make({ skin: 16, hair: 16, hairColor: 1, eyes: 7, brows: 4, mouth: 6, lips: 1, nose: 1, top: 2, topColor: 14, bottom: 1, bottomColor: 11, tile: 4 }),
  make({ skin: 26, hair: 3, hairColor: 0, eyes: 1, brows: 2, mouth: 5, head: 3, beard: 5, top: 7, topColor: 3, bottom: 1, bottomColor: 1, shoes: 3, shoeColor: 3, tile: 5 }),
  make({ skin: 10, hair: 14, hairColor: 8, eyes: 3, brows: 0, mouth: 0, freckles: 2, top: 10, topColor: 7, bottom: 2, bottomColor: 17, tile: 6 }),
  make({ skin: 19, hat: 4, hatColor: 10, eyes: 0, brows: 3, mouth: 0, beard: 7, head: 1, build: 1, top: 9, topColor: 0, bottomColor: 17, shoes: 2, tile: 7 }),
  make({ skin: 5, hair: 26, hairColor: 13, eyes: 5, brows: 0, mouth: 1, cheeks: 2, top: 11, topColor: 13, bottom: 0, shoes: 1, shoeColor: 1, tile: 11 }),
  make({ skin: 28, hair: 11, hairColor: 0, eyes: 1, brows: 0, mouth: 4, earrings: 1, glasses: 3, glassesColor: 2, build: 1, top: 3, topColor: 6, bottom: 5, bottomColor: 11, tile: 8 }),
  make({ skin: 12, hair: 34, hairColor: 1, eyes: 4, brows: 5, mouth: 7, top: 12, topColor: 15, bottomColor: 1, tile: 10 }),
  make({ skin: 1, hair: 21, hairColor: 9, eyes: 2, brows: 0, mouth: 0, top: 6, topColor: 9, bottom: 4, bottomColor: 2, move: 1, tile: 9 }),
  make({ skin: 21, hair: 30, hairColor: 2, eyes: 0, brows: 2, mouth: 0, beard: 3, top: 0, topColor: 1, bottom: 4, bottomColor: 2, hat: 14, hatColor: 3, tile: 2 }),
  make({ skin: 15, hair: 17, hairColor: 0, eyes: 2, brows: 0, mouth: 6, lips: 2, mark: 1, top: 8, topColor: 0, bottom: 3, bottomColor: 15, aid: 1, tile: 6 }),
  make({ skin: 8, hair: 7, hairColor: 12, eyes: 6, brows: 7, mouth: 7, piercing: 3, top: 4, topColor: 1, bottomColor: 1, shoes: 1, shoeColor: 1, tile: 1 }),
  make({ skin: 24, hair: 27, hairColor: 0, eyes: 7, brows: 4, mouth: 5, earrings: 2, metal: 0, top: 2, topColor: 4, bottom: 1, bottomColor: 11, height: 2, tile: 4 }),
  make({ skin: 18, hair: 1, hairColor: 0, eyes: 0, brows: 2, mouth: 0, head: 4, build: 3, top: 1, topColor: 7, bottomColor: 17, hat: 9, hatColor: 10, tile: 7 }),
  make({ skin: 4, hair: 15, hairColor: 11, eyes: 4, brows: 0, mouth: 0, glasses: 6, glassesColor: 2, head: 4, build: 2, top: 10, topColor: 16, bottom: 3, bottomColor: 2, move: 2, height: 0, tile: 5 }),
];

/** A number from any text, the same on every machine (FNV-1a). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The character a name gets, for a player who has not made one (docs/CHARACTER.md §1). The same for the same
 * name, whatever its capitals. Each letter moves on by at least one starting person and by less than a full
 * turn, so a name one letter longer is always somebody else: first run's person changes with every key.
 */
export function called(name: string): string {
  const text = name.toLowerCase();
  let at = 0;
  for (let i = 1; i <= text.length; i++) at = (at + 1 + (hash(text.slice(0, i)) % (STARTERS.length - 1))) % STARTERS.length;
  const h = hash(text);
  const picks = parse(STARTERS[at]!)!;
  return encode({ ...picks, tile: (h >>> 8) % TILES.length, topColor: (picks.topColor + ((h >>> 16) % 3)) % CLOTH.length });
}

/** A character picked by chance. `roll` returns a number from 0 up to, not including, 1. */
export function shuffle(roll: () => number): string {
  const pick = (n: number): number => Math.min(n - 1, Math.floor(roll() * n));
  const rare = (n: number, chance: number): number => (roll() < chance ? 1 + pick(n - 1) : 0);
  const picks: Record<Field, number> = { ...BASE };
  for (const field of FIELDS) picks[field] = pick(OPTIONS[field].length);
  // Things most people do not wear stay off most of the time, so a shuffle is a person and not a costume.
  picks.mark = rare(OPTIONS.mark.length, 0.12);
  picks.freckles = rare(OPTIONS.freckles.length, 0.2);
  picks.beard = rare(OPTIONS.beard.length, 0.25);
  picks.beardColor = 0;
  picks.glasses = rare(OPTIONS.glasses.length, 0.3);
  picks.hat = rare(OPTIONS.hat.length, 0.25);
  picks.earrings = rare(OPTIONS.earrings.length, 0.3);
  picks.piercing = rare(OPTIONS.piercing.length, 0.1);
  picks.aid = rare(OPTIONS.aid.length, 0.05);
  picks.makeup = rare(OPTIONS.makeup.length, 0.12);
  picks.neck = rare(OPTIONS.neck.length, 0.2);
  picks.move = rare(OPTIONS.move.length, 0.06);
  picks.nose = rare(OPTIONS.nose.length, 0.3);
  picks.eyeGap = rare(OPTIONS.eyeGap.length, 0.3);
  picks.mouthAt = rare(OPTIONS.mouthAt.length, 0.3);
  picks.hairColor = roll() < 0.8 ? pick(12) : pick(OPTIONS.hairColor.length);
  picks.eyeColor = roll() < 0.6 ? 0 : pick(OPTIONS.eyeColor.length);
  picks.lips = rare(OPTIONS.lips.length, 0.3);
  picks.height = roll() < 0.5 ? 1 : pick(3);
  return encode(picks);
}
