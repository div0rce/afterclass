// The colors a character can be given, and the colors that follow from them (docs/CHARACTER.md §2).
// A list only ever grows at its end: a saved character stores the place of each color in its list.

export const INK = '#0b0d1c';

/**
 * Eleven depths of skin, each in three undertones (rosy, neutral, golden), then three olive tones. Measured
 * against the ten shades of the Monk Skin Tone scale: every one of them has a tone close to it here.
 */
export const SKIN: readonly string[] = [
  '#fbdcd3', '#fae3d4', '#fbe9d3',
  '#f5cdc1', '#f3d6c3', '#f5ddc1',
  '#eebaaa', '#ebc5ad', '#eeceaa',
  '#e3ab96', '#e0b294', '#e3be91',
  '#d59880', '#d29d7b', '#d6ab77',
  '#c67f64', '#c3855f', '#c7955a',
  '#ae6449', '#ae6c43', '#b27d3f',
  '#8b4d3b', '#895539', '#8d6236',
  '#6a372b', '#67412d', '#6a4a2b',
  '#4b2920', '#492f22', '#4b3520',
  '#34221b', '#322620', '#352a1f',
  '#e2cca6', '#c4a176', '#9f7d55',
];

export const HAIR: readonly (readonly [string, string])[] = [
  ['Black', '#1a1512'],
  ['Soft black', '#2e211a'],
  ['Dark brown', '#4a2f20'],
  ['Chestnut', '#6b4528'],
  ['Light brown', '#8a5a34'],
  ['Caramel', '#b0743c'],
  ['Ginger', '#c9541f'],
  ['Auburn', '#8f2f1c'],
  ['Blonde', '#d9a84e'],
  ['Light blonde', '#efd58a'],
  ['Platinum', '#ece7dc'],
  ['Grey', '#9a9aa6'],
  ['Blue', '#3f6fe0'],
  ['Pink', '#ff6fae'],
  ['Purple', '#8a5bd6'],
  ['Green', '#2fae7a'],
  ['Red', '#d0263a'],
  ['Teal', '#19b3b0'],
];

export const EYE: readonly (readonly [string, string])[] = [
  ['Black', INK],
  ['Dark brown', '#3b2416'],
  ['Brown', '#6b4226'],
  ['Hazel', '#8a6a2a'],
  ['Green', '#2e7d4f'],
  ['Blue', '#2a62c9'],
  ['Grey', '#6f7f95'],
  ['Amber', '#b5761d'],
];

/** Lip colors. The first is the player's own skin, a little deeper. */
export const LIPS: readonly (readonly [string, string | null])[] = [
  ['Natural', null],
  ['Rose', '#e0607a'],
  ['Red', '#c81e3a'],
  ['Berry', '#8e2a4f'],
  ['Plum', '#5e2750'],
  ['Coral', '#ef7f5f'],
  ['Black', '#1c1a24'],
];

export const FRAMES: readonly (readonly [string, string])[] = [
  ['Black', INK],
  ['Tortoise', '#5a3a22'],
  ['Gold', '#c9a23a'],
  ['Red', '#d0263a'],
  ['Blue', '#2a62c9'],
  ['Pink', '#ff8fc1'],
  ['White', '#f4f1e8'],
];

/** One set of colors for everything made of cloth: what is worn on the head, tops, bottoms and shoes. */
export const CLOTH: readonly (readonly [string, string])[] = [
  ['Cream', '#f7f4ea'],
  ['Black', '#23232e'],
  ['Grey', '#7b8194'],
  ['Red', '#e63946'],
  ['Orange', '#ff7a1a'],
  ['Yellow', '#ffcc00'],
  ['Green', '#3ddc84'],
  ['Forest', '#0f8f6b'],
  ['Teal', '#19b3b0'],
  ['Sky', '#5ec8ff'],
  ['Blue', '#2a62c9'],
  ['Denim', '#44629f'],
  ['Purple', '#8a5bd6'],
  ['Lilac', '#c79bff'],
  ['Pink', '#ff6fae'],
  ['Maroon', '#8f1d3a'],
  ['Brown', '#8b5a2b'],
  ['Tan', '#d9c7a3'],
];

export const METAL: readonly (readonly [string, string])[] = [
  ['Gold', '#ffcc00'],
  ['Silver', '#cfd6e6'],
  ['Rose gold', '#f2a2a2'],
];

/** What a face sits on wherever it is shown as an icon. */
export const TILES: readonly (readonly [string, string])[] = [
  ['Pink', '#ffb3cf'],
  ['Aqua', '#a5eef5'],
  ['Lime', '#d6f59b'],
  ['Periwinkle', '#b9c6ff'],
  ['Peach', '#ffd3a6'],
  ['Butter', '#ffe98a'],
  ['Lilac', '#d5c2ff'],
  ['Mint', '#a8f0cf'],
  ['Coral', '#ffa493'],
  ['Cream', '#f7f4ea'],
  ['Sky', '#9fd8ff'],
  ['Rose', '#ffc7e6'],
];

const channel = (hex: string, at: number): number => parseInt(hex.slice(at, at + 2), 16);
/** `a` moved toward `b` by `t`, from 0 (all `a`) to 1 (all `b`). */
export function mix(a: string, b: string, t: number): string {
  let out = '#';
  for (const at of [1, 3, 5]) out += Math.round(channel(a, at) + (channel(b, at) - channel(a, at)) * t).toString(16).padStart(2, '0');
  return out;
}
/** How light a color is, from 0 to 1. */
export function light(hex: string): number {
  return (channel(hex, 1) * 0.299 + channel(hex, 3) * 0.587 + channel(hex, 5) * 0.114) / 255;
}

/** What each makeup pick is colored, in the order of its options. The first two have no color of their own. */
export const PAINT: readonly string[] = [INK, INK, '#ff8fc1', '#5fb8ff', '#b48bff', '#f0c04a', '#d0263a', '#e8582c', '#fff3b8'];
