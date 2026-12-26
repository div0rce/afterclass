// apps/web — a character from a photo (docs/CHARACTER.md §4a). Pure: it is handed the pixels of one small
// picture, with the face where the player put it, and answers with a few characters to pick from. It runs in
// the player's own browser and nothing here can send or keep anything.
//
// It reads color and where the hair ends, and only that. It does not find, measure or recognise a face, and
// it never guesses an age, a gender or where anyone is from: what a photo cannot say plainly is left for the
// player to pick.
import { character } from '@quad/core';

export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray | Uint8Array;
}

/** The picture that is read, and the oval in it that the player fits their face into: hairline to chin, ear to ear. */
export const PHOTO = { width: 180, height: 240, x: 90, y: 112, rx: 42, ry: 56 } as const;

/** Lightness, then green to red, then blue to yellow (CIELAB): distances in it are close to what an eye sees. */
type Lab = readonly [l: number, a: number, b: number];

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const cube = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function lab(red: number, green: number, blue: number): Lab {
  const [r, g, b] = [linear(red / 255), linear(green / 255), linear(blue / 255)];
  const x = cube((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = cube(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = cube((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const fromHex = (hex: string): Lab => lab(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
/** How far apart two colors are. A photo's light is the least certain thing about it, so lightness counts for less. */
const apart = (p: Lab, q: Lab): number => Math.hypot(0.75 * (p[0] - q[0]), p[1] - q[1], p[2] - q[2]);

/** The place in a list of colors of the one nearest to what was seen. */
export function nearest(seen: Lab, colors: readonly string[]): number {
  let best = 0;
  colors.forEach((hex, i) => {
    if (apart(seen, fromHex(hex)) < apart(seen, fromHex(colors[best]!))) best = i;
  });
  return best;
}

/** Part of the picture, measured from the middle of the oval: 1 across is its side, 1 down is the chin. `both` takes the other side too. */
interface Zone {
  readonly u: readonly [number, number];
  readonly v: readonly [number, number];
  readonly both?: true;
}
const ZONES = {
  cheeks: { u: [0.25, 0.6], v: [0.02, 0.3], both: true },
  brow: { u: [-0.4, 0.4], v: [-0.72, -0.5] },
  bridge: { u: [-0.08, 0.08], v: [-0.3, 0.08] },
  chin: { u: [-0.3, 0.3], v: [0.74, 0.92] },
  jaw: { u: [0.5, 0.68], v: [0.46, 0.64], both: true },
  above: { u: [-0.55, 0.55], v: [-1.3, -1.06] },
  beside: { u: [1.1, 1.4], v: [0.35, 0.8], both: true },
  shoulders: { u: [0.95, 1.5], v: [1.15, 1.6], both: true },
  neck: { u: [-0.3, 0.3], v: [1.14, 1.34] },
  chest: { u: [-0.6, 0.6], v: [1.85, 2.2] },
  corners: { u: [1.5, 2.1], v: [-1.95, -1.6], both: true },
} as const satisfies Record<string, Zone>;

function colors(photo: Pixels, zone: Zone): Lab[] {
  const out: Lab[] = [];
  for (const side of zone.both ? [1, -1] : [1]) {
    for (let y = Math.max(0, Math.round(PHOTO.y + zone.v[0] * PHOTO.ry)); y <= Math.min(photo.height - 1, Math.round(PHOTO.y + zone.v[1] * PHOTO.ry)); y++) {
      const [from, to] = [zone.u[0] * side, zone.u[1] * side].sort((p, q) => p - q) as [number, number];
      for (let x = Math.max(0, Math.round(PHOTO.x + from * PHOTO.rx)); x <= Math.min(photo.width - 1, Math.round(PHOTO.x + to * PHOTO.rx)); x++) {
        const i = (y * photo.width + x) * 4;
        out.push(lab(photo.data[i]!, photo.data[i + 1]!, photo.data[i + 2]!));
      }
    }
  }
  return out;
}

/** The middle color of many: a glint, a stray hair or a mole does not move it. */
function middle(list: readonly Lab[]): Lab {
  const at = (channel: 0 | 1 | 2): number => list.map((c) => c[channel]).sort((p, q) => p - q)[list.length >> 1] ?? 0;
  return [at(0), at(1), at(2)];
}
const share = (list: readonly Lab[], of: Lab, within: number): number => list.filter((c) => apart(c, of) < within).length / Math.max(1, list.length);

/** How much a part goes light and dark both along and across, which curls do and straight hair does not. */
function busy(photo: Pixels, zone: Zone): number {
  const x0 = Math.round(PHOTO.x + zone.u[0] * PHOTO.rx);
  const x1 = Math.round(PHOTO.x + zone.u[1] * PHOTO.rx);
  const y0 = Math.max(0, Math.round(PHOTO.y + zone.v[0] * PHOTO.ry));
  const y1 = Math.round(PHOTO.y + zone.v[1] * PHOTO.ry);
  const light = (x: number, y: number): number => {
    const i = (y * photo.width + x) * 4;
    return lab(photo.data[i]!, photo.data[i + 1]!, photo.data[i + 2]!)[0];
  };
  let across = 0;
  let along = 0;
  let count = 0;
  for (let y = y0; y + 3 <= y1; y++) {
    for (let x = x0; x + 3 <= x1; x++) {
      across += Math.abs(light(x, y) - light(x + 3, y));
      along += Math.abs(light(x, y) - light(x, y + 3));
      count += 1;
    }
  }
  return Math.min(across, along) / Math.max(1, count);
}

/** Hair styles by how far down the hair comes and whether it curls, the likeliest first. Names, so a longer list never moves them. */
export const STYLES = {
  none: ['Bald', 'Buzz', 'Receding', 'Sides only'],
  short: ['Crop', 'Side part', 'Quiff', 'Messy', 'Pixie', 'Curtains'],
  shortCurls: ['Curly top', 'Short afro', 'Curls', 'Twists', 'Short locs', 'Cornrows'],
  middle: ['Bob', 'Curtains', 'Waves', 'Wolf cut', 'Bob with a fringe', 'Half up'],
  middleCurls: ['Curls', 'Afro', 'Waves', 'Puffs', 'Twists', 'Short locs'],
  long: ['Long', 'Long waves', 'Long with a fringe', 'To one side', 'Low ponytail', 'Half up'],
  longCurls: ['Long curls', 'Long waves', 'Box braids', 'Long locs', 'Afro', 'Half up'],
} as const;

/** What cloth all round a face is offered as. */
export const WRAPS = ['Hijab', 'Long hijab', 'Head wrap'] as const;

const place = (field: character.Field, name: string): number => Math.max(0, character.OPTIONS[field].indexOf(name));
/** How many people a photo gives to pick from. */
export const OFFERED = 6;

/** What was read off the photo, before it becomes people. */
export interface Reading {
  readonly skin: number;
  readonly hair: keyof typeof STYLES;
  readonly hairColor: number;
  readonly beard: 'None' | 'Stubble' | 'Goatee' | 'Short beard';
  readonly glasses: boolean;
  /** Cloth all round the face, and its color. */
  readonly wrapped: number | null;
  readonly topColor: number;
}

export function read(photo: Pixels): Reading {
  const skin = middle([...colors(photo, ZONES.cheeks), ...colors(photo, ZONES.brow)]);
  const dark = skin[0]; // how much darker than the skin something is only means anything beside how dark the skin is
  const aboveAll = colors(photo, ZONES.above);
  const notSkin = aboveAll.filter((c) => apart(c, skin) >= 12);
  const above = middle(notSkin.length > 0 ? notSkin : aboveAll);
  const behind = middle(colors(photo, ZONES.corners));
  // Nothing on the head: skin goes on past the hairline, or the wall starts there.
  const bare = notSkin.length < aboveAll.length * 0.4 || (apart(above, behind) < 7 && above[0] > 35);

  const cloth = character.CLOTH.map(([, hex]) => hex);
  const neck = colors(photo, ZONES.neck);
  const beside = colors(photo, ZONES.beside);
  const wrapped = !bare && share(neck, above, 14) > 0.6 && share(beside, above, 14) > 0.6 ? nearest(above, cloth) : null;

  // A wall the color of the hair would read as hair, so then the hair is taken as short.
  const wall = apart(above, behind) < 14;
  const sides = wall ? 0 : share(beside, above, 16);
  const low = wall ? 0 : share(colors(photo, ZONES.shoulders), above, 16);
  const length = sides < 0.4 ? 'short' : low < 0.3 ? 'middle' : 'long';
  const curls = busy(photo, ZONES.above) > 5;

  const shade = (zone: Zone): number => (dark - middle(colors(photo, zone))[0]) / Math.max(20, dark);
  const chin = shade(ZONES.chin);
  const jaw = shade(ZONES.jaw);

  // Frames cross the bridge of the nose as one dark line, where a face is otherwise at its lightest.
  const bridge = ZONES.bridge;
  let line = 0;
  for (let v = bridge.v[0]; v < bridge.v[1]; v += 1 / PHOTO.ry) line = Math.max(line, shade({ u: bridge.u, v: [v, v] }));

  return {
    skin: nearest(skin, character.SKIN),
    hair: bare ? 'none' : (`${length}${curls ? 'Curls' : ''}` as Reading['hair']),
    hairColor: nearest(above, character.HAIR.map(([, hex]) => hex)),
    beard: chin > 0.22 && jaw > 0.18 ? 'Short beard' : chin > 0.22 ? 'Goatee' : chin > 0.1 && jaw > 0.08 ? 'Stubble' : 'None',
    glasses: line > 0.4,
    wrapped,
    topColor: nearest(middle(colors(photo, ZONES.chest)), cloth),
  };
}

/** The people to pick from: the same colors on each, and a different guess at the hair. `look` gives the backdrop. */
export function people(reading: Reading, look: string): readonly string[] {
  const now = character.parse(look) ?? character.parse(character.STARTERS[0]!)!;
  const plain = Object.fromEntries(character.FIELDS.map((f) => [f, 0])) as Record<character.Field, number>;
  const base: character.Picks = {
    ...plain,
    tile: now.tile,
    skin: reading.skin,
    hairColor: reading.hairColor,
    eyes: place('eyes', 'Tall'),
    eyeColor: place('eyeColor', 'Dark brown'),
    height: 1,
    beard: place('beard', reading.beard),
    glasses: reading.glasses ? place('glasses', 'Round') : 0,
    topColor: reading.topColor,
    bottomColor: 1,
    shoeColor: 0,
  };
  const styles = STYLES[reading.hair].map((name): character.Picks => ({ ...base, hair: place('hair', name) }));
  if (reading.wrapped === null) return styles.map(character.encode);
  // Long dark hair can read as cloth and cloth as hair, so both are offered, cloth first.
  const covered = WRAPS.map((name): character.Picks => ({ ...base, hat: place('hat', name), hatColor: reading.wrapped! }));
  return [...covered, ...styles].slice(0, OFFERED).map(character.encode);
}
