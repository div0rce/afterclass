// apps/web — a character from a photo (docs/CHARACTER.md §4a). Pure: what was measured on a head
// (photo-measure.ts) in, a few characters to pick from out. It never says who somebody is, and never guesses
// an age, a gender or where anyone is from: a part is offered because it was seen, and for nothing else.
// apps/ios/Afterclass/Rules/PhotoRead.swift is the same in Swift, held to the same answers.
import { character } from '@quad/core';
import { lab, type Lab, type Measures } from './photo-measure';

const fromHex = (hex: string): Lab => lab(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
/** How far apart two colors are. A photo's light is the least certain thing about it, so lightness counts for less. */
const apart = (p: Lab, q: Lab, light = 0.75): number => Math.hypot(light * (p[0] - q[0]), p[1] - q[1], p[2] - q[2]);

/** The place in a list of colors of the one nearest to what was seen. */
export function nearest(seen: Lab, colors: readonly string[], light?: number): number {
  let best = 0;
  colors.forEach((hex, i) => {
    if (apart(seen, fromHex(hex), light) < apart(seen, fromHex(colors[best]!), light)) best = i;
  });
  return best;
}
const hexes = (list: readonly (readonly [string, string])[]): readonly string[] => list.map((c) => c[1]);

/** How many people a photo gives to pick from. */
export const OFFERED = 6;

/** What a photo says of each part, by the names the maker uses. What it says nothing of is left out. */
export interface Reading {
  readonly skin: number;
  /** The likeliest first. */
  readonly hair: readonly string[];
  readonly hats: readonly string[];
  readonly hairColor: number;
  readonly hatColor: number;
  readonly head: string;
  readonly eyes: string;
  readonly eyeColor: string;
  readonly eyeGap: string;
  readonly brows: string;
  readonly nose: string;
  readonly mouth: string;
  readonly lips: string;
  readonly beard: string;
  readonly glasses: string;
  readonly glassesColor: number;
  readonly earrings: string;
  readonly topColor: number;
}

/**
 * Skin in a photo is nearly always a little off the color it has in daylight. The tones a step apart differ most
 * in lightness, so that decides, and the undertone is only asked within a tone's three.
 */
function tone(seen: Lab): number {
  return nearest(seen, character.SKIN.slice(0, 33), 0.9);
}

/** Hair is photographed with a shine on it. Its own color is a little deeper than what shows. */
function hairColor(seen: Lab): number {
  return nearest([Math.max(4, seen[0] * 0.96 - 2), seen[1], seen[2]], hexes(character.HAIR), 0.9);
}

function styles({ n, hair }: Measures): readonly string[] {
  const low = Math.max(n.lowLeft!, n.lowRight!);
  const less = Math.min(n.lowLeft!, n.lowRight!);
  const cut = n.cutLeft! > 0 || n.cutRight! > 0;
  const fringe = Math.max(n.fringeMid!, Math.min(n.fringeLeft!, n.fringeRight!));
  const swept = Math.abs(n.fringeLeft! - n.fringeRight!);
  if (!hair || n.above! < 0.07) return low > 0 ? ['Low ponytail', 'Long', 'Bald', 'Buzz', 'Receding', 'Sides only'] : ['Bald', 'Buzz', 'Receding', 'Sides only', 'Waves', 'Crop'];

  if (low < -0.45) {
    // Nothing hangs below the ears.
    const curly = n.curl! > 0.44 && n.edge! > 5.3 && n.above! > 0.5;
    if (curly) return ['Curly top', 'Messy', 'Curls', 'Short afro', 'Twists', 'Quiff'];
    if (n.wide! > 1.75 && n.above! > 0.7) return ['Short afro', 'Afro', 'Curls', 'Curly top', 'Twists', 'Top bun'];
    if (n.above! < 0.21) return ['Buzz', 'Receding', 'Waves', 'Crop', 'Cornrows', 'Bald'];
    if (fringe > 0.35) return ['Bowl', 'Pixie', 'Messy', 'Side part', 'Crop', 'Curtains'];
    if (swept > 0.25) return ['Side part', 'Pixie', 'Quiff', 'Curtains', 'Messy', 'Low ponytail'];
    if (n.high! > 0.53) return ['Quiff', 'Messy', 'Spiky', 'Side part', 'Curly top', 'Crop'];
    if (n.high! > 0.43) return ['Quiff', 'Crop', 'Side part', 'Messy', 'Spiky', 'Low ponytail'];
    return ['Crop', 'Side part', 'Buzz', 'Quiff', 'Low ponytail', 'Curtains'];
  }

  const curly = n.curl! > 0.45 || (n.curl! > 0.38 && n.edge! > 9);
  const wavy = n.curl! > 0.3;
  const long = low > 0.42 || (cut && low > 0.15);
  if (!long) {
    if (curly) return low > -0.05 ? ['Curls', 'Long curls', 'Wolf cut', 'Afro', 'Long waves', 'Bob'] : ['Curls', 'Short afro', 'Afro', 'Curly top', 'Messy', 'Twists'];
    if (fringe > 0.35) return ['Bob with a fringe', 'Bob', 'Wolf cut', 'Long with a fringe', 'Pixie', 'Curtains'];
    if (low < -0.25) return ['Curtains', 'Pixie', 'Low ponytail', 'Bob', 'Side part', 'Top bun'];
    if (less < -0.45 && low > -0.1) return ['To one side', 'Low ponytail', 'Bob', 'Curtains', 'Half up', 'Long'];
    return wavy ? ['Bob', 'Wolf cut', 'Long waves', 'Half up', 'Curtains', 'Long'] : ['Bob', 'Long', 'Wolf cut', 'Half up', 'Curtains', 'Low ponytail'];
  }
  if (curly) return ['Long curls', 'Long waves', 'Curls', 'Box braids', 'Half up', 'Afro'];
  if (fringe > 0.35) return ['Long with a fringe', 'Long', 'Wolf cut', 'Long waves', 'Half up', 'Bob with a fringe'];
  if (less < -0.45) return ['To one side', 'Long', 'Long waves', 'Low ponytail', 'Half up', 'One long braid'];
  if (wavy) return ['Long waves', 'Long', 'Half up', 'Wolf cut', 'To one side', 'Long curls'];
  return ['Long', 'Long waves', 'Half up', 'To one side', 'Wolf cut', 'Low ponytail'];
}

/** What is on the head, the likeliest first. Empty when nothing is. */
function headwear({ n }: Measures): readonly string[] {
  // Cloth on both sides of the face, over it and under it.
  if (n.wrapOver! > 0.5 && Math.min(n.wrapLeft!, n.wrapRight!) > 0.5 && n.wrapUnder! > 0.5) return ['Hijab', 'Long hijab', 'Head wrap'];
  if (n.hatArea! < 0.25) return [];
  if (n.hairOver! > 0.01 && n.hatArea! < 0.5) return ['Headband', 'Head wrap'];
  if (n.hatWide! > 1.45) return ['Bucket hat', 'Cap', 'Head wrap'];
  if (n.hatTop! > 0.62) return ['Turban', 'Head wrap', 'Beanie'];
  return n.hatWide! > 1.15 ? ['Cap', 'Beanie', 'Turban'] : ['Beanie', 'Cap', 'Durag'];
}

function beard({ n }: Measures): string {
  const grown = n.chinNoise! / 10 + 1.2 * n.lipDeep! + 1.2 * Math.max(0, n.chinDeep!);
  if (grown < 1.3) return 'None';
  const sides = Math.min(n.jawNoiseL!, n.jawNoiseR!) / 10 + 1.2 * Math.max(0, Math.min(n.jawDeepL!, n.jawDeepR!));
  if (n.lipDeep! > 0.42 && grown > 1.9) return sides > 1.2 ? 'Full beard' : 'Short beard';
  if (grown > 1.75) return sides > 0.8 ? 'Short beard' : 'Goatee';
  return 'Stubble';
}

export function read(seen: Measures): Reading {
  const { n, skin } = seen;
  const turned = Math.abs(n.yaw!) > 0.45;
  const smiling = n.teeth! > 0.2 && n.open! > 0.03;
  const glasses = n.eyeWorn! > 0.5 ? 'Shades' : n.frames! > 0.025 ? (n.frames! > 0.13 ? 'Big' : 'Round') : 'None';

  const head = n.jaw! > 0.845 ? 'Square' : n.long! > 1.27 && n.jaw! < 0.83 ? 'Oval' : n.point! < 0.305 ? 'Heart' : n.long! < 1.19 ? 'Soft' : 'Round';
  const eyes = n.eyeOpen! < 0.15 ? 'Happy' : n.eyeOpen! < 0.24 && !smiling ? 'Narrow' : n.eyeOpen! > 0.38 ? 'Big' : n.eyeTilt! > 0.14 ? 'Almond' : 'Tall';
  const iris = seen.iris;
  const eyeColor = !iris || iris[0] < 26 || n.eyeOpen! < 0.2 ? 'Dark brown' : iris[2] < -2 && iris[1] < 8 ? 'Blue' : iris[1] < 1 && iris[2] < 14 ? 'Green' : iris[0] > 36 && iris[2] > 9 ? 'Hazel' : 'Brown';
  const brows = n.browDark! < 0.35 ? 'Soft' : n.browDark! > 0.84 ? (n.browArch! > 0.037 ? 'Arched' : 'Thick') : n.browArch! > 0.037 ? 'Arched' : 'Soft';
  const nose = turned ? 'None' : n.noseWide! > 0.36 && !smiling ? 'Wide' : n.noseLong! > 0.31 ? 'Pointed' : 'None';

  // Lips are only given a color when they have one the face does not.
  const lips = seen.lips;
  const red = lips ? lips[1] - skin[1] : 0;
  const painted = lips !== null && red > 20;
  return {
    skin: tone(skin),
    hair: styles(seen),
    hats: headwear(seen),
    hairColor: seen.hair ? hairColor(seen.hair) : seen.brow ? hairColor(seen.brow) : 0,
    hatColor: seen.hat ? nearest(seen.hat, hexes(character.CLOTH)) : 0,
    head,
    eyes,
    eyeColor,
    eyeGap: n.eyeGap! > 0.275 ? 'Wider' : n.eyeGap! < 0.222 ? 'Closer' : 'Usual',
    brows,
    nose,
    mouth: smiling ? (n.open! > 0.09 ? 'Laugh' : 'Teeth') : n.open! > 0.06 ? 'Grin' : n.lipsFull! > 0.115 || painted ? 'Full lips' : 'Smile',
    lips: painted && lips ? (lips[0] < 32 ? 'Berry' : lips[2] > 20 ? 'Red' : 'Rose') : 'Natural',
    beard: beard(seen),
    glasses,
    glassesColor: seen.frame ? nearest(seen.frame, hexes(character.FRAMES), 0.6) : 0,
    earrings: Math.max(n.earLeft!, n.earRight!) > 0.012 ? 'Hoops' : 'None',
    topColor: seen.cloth ? nearest(seen.cloth, hexes(character.CLOTH)) : 5,
  };
}

const place = (field: character.Field, name: string): number => Math.max(0, character.OPTIONS[field].indexOf(name));

/** The people to pick from: the same face on each, and a different guess at the hair or at what is worn on it. `look` gives the backdrop. */
export function people(reading: Reading, look: string): readonly string[] {
  const now = character.parse(look) ?? character.parse(character.STARTERS[0]!)!;
  const plain = Object.fromEntries(character.FIELDS.map((f) => [f, 0])) as Record<character.Field, number>;
  const base: character.Picks = {
    ...plain,
    tile: now.tile,
    skin: reading.skin,
    head: place('head', reading.head),
    hairColor: reading.hairColor,
    eyes: place('eyes', reading.eyes),
    eyeColor: place('eyeColor', reading.eyeColor),
    eyeGap: place('eyeGap', reading.eyeGap),
    brows: place('brows', reading.brows),
    nose: place('nose', reading.nose),
    mouth: place('mouth', reading.mouth),
    lips: place('lips', reading.lips),
    beard: place('beard', reading.beard),
    glasses: place('glasses', reading.glasses),
    glassesColor: reading.glassesColor,
    earrings: place('earrings', reading.earrings),
    height: 1,
    build: 1,
    top: place('top', 'T-shirt'),
    topColor: reading.topColor,
    bottomColor: 1,
    shoeColor: 0,
  };
  const styled = reading.hair.map((name): character.Picks => ({ ...base, hair: place('hair', name) }));
  if (reading.hats.length === 0) return styled.slice(0, OFFERED).map(character.encode);
  // What is on the head could be a mistake, so the last ones are bare headed.
  const first = reading.hats.map((name): character.Picks => ({ ...styled[0]!, hat: place('hat', name), hatColor: reading.hatColor }));
  return [...first, ...styled].slice(0, OFFERED).map(character.encode);
}
