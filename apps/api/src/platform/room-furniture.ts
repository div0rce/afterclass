// apps/api — every piece of furniture, as solids for `iso` (docs/ROOM.md §3).
//
// Lengths are sixteenths of a tile: x along the long wall, y toward the front, z up. The front of a
// piece faces the front left of the room when it is sold; `iso` works out the other three sides, so a
// piece needs a back worth seeing. A face is painted a point at a time: a number is so many shades
// darker, a name another color, `name:1` a color in one shade whatever the light.
import type { art } from '@quad/core';
import { ball, box, can, iso, type Paint, type Shades, type Solid, type Spot } from './iso.js';

/** Five shades each: an edge in the light, a top, a side in the light, a side in shade, a crease. */
export const S: Shades = {
  wood: ['#efb877', '#d1925a', '#ab6737', '#7c4425', '#4e2817'],
  pale: ['#ffe6b8', '#f0c88a', '#d29c5e', '#a26f3f', '#6d4627'],
  card: ['#f3cd97', '#dcab6e', '#bd8748', '#8f6032', '#5f3e20'],
  white: ['#ffffff', '#f7f4ea', '#d8d4e6', '#a6a5c8', '#6d6f9a'],
  steel: ['#ffffff', '#d5d3e4', '#a0a2c4', '#6c709f', '#3f4474'],
  dark: ['#8f94bd', '#5b6096', '#3a3f74', '#242a5a', '#13173a'],
  blue: ['#b6c6ff', '#7d97ff', '#4461f5', '#2a3dc2', '#1a257f'],
  sky: ['#e3fbff', '#a9ecff', '#6fcdf2', '#3f97cf', '#275f97'],
  red: ['#ffa3a0', '#ff6464', '#e2354a', '#a91f42', '#6c1236'],
  pink: ['#ffd0e0', '#ff96bf', '#fb5b98', '#c4306f', '#7f1c50'],
  orange: ['#ffc48a', '#ff9a4d', '#ee6f1f', '#b94814', '#762a10'],
  gold: ['#fff6bd', '#ffe163', '#f7b928', '#c27d14', '#7e4a10'],
  leaf: ['#d3f77a', '#86dd58', '#3fb35a', '#237f52', '#154f40'],
  lime: ['#ecffa6', '#b9f04a', '#7fc92b', '#4c8f23', '#2b5a1e'],
  teal: ['#8ef0df', '#3fcdb9', '#17a291', '#0d7270', '#0b484e'],
  mint: ['#f1fffb', '#b8f7e8', '#7be0cf', '#46aca6', '#2a7078'],
  violet: ['#ecd0ff', '#cf96ff', '#a764ee', '#7440bb', '#482679'],
  ice: ['#ffffff', '#dcf8ff', '#aee6fb', '#78bfe8', '#4a86bf'],
  glow: ['#fffbe0', '#fff3a6', '#ffe27a', '#ffcd55', '#f2a93b'],
  cream: ['#fffdf0', '#fdf0cc', '#e8d3a4', '#bb9f78', '#7f6750'],
  screen: ['#eafcff', '#51e9f4', '#2596d6', '#1b3f9c', '#141c52'],
};

// ---- Ways to paint a face --------------------------------------------------------------------------

/** The same made-up number for the same two whole ones, 0 to 1: a rug is as shaggy tomorrow. */
const chance = (a: number, b: number): number => {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
const on = (...faces: Spot['face'][]) => (at: Spot): boolean => faces.includes(at.face);
const within = (at: Spot, u: number, v: number, w: number, h: number): boolean => at.u >= u && at.u < u + w && at.v >= v && at.v < v + h;
/** The first paint that has something to say. */
const first = (...paints: Paint[]): Paint => (at) => {
  for (const paint of paints) {
    const said = paint(at);
    if (said !== undefined) return said;
  }
  return undefined;
};
/** Boards with a seam between them and a few strokes of grain, along the longer way of a face. */
const boards = (wide = 4): Paint => (at) => {
  const [along, over] = at.w >= at.h ? [at.u, at.v] : [at.v, at.u];
  const board = Math.floor(over / wide);
  const into = over - board * wide;
  if (board > 0 && into < 0.5) return 1;
  const stroke = Math.floor(over * 2);
  const run = Math.floor((along + chance(stroke, 3) * 9) / 5);
  return chance(stroke, run) > 0.86 ? 1 : undefined;
};
/** A line round a face, `inset` in from its edge. */
const seam = (inset: number, by: number | string = 1): Paint => (at) => {
  const edge = Math.min(at.u, at.v, at.w - at.u, at.h - at.v);
  return edge >= inset && edge < inset + 0.5 ? by : undefined;
};
const patch = (face: Spot['face'], u: number, v: number, w: number, h: number, ink: string | number): Paint => (at) => (at.face === face && within(at, u, v, w, h) ? ink : undefined);
/** A disc on a face, in rings from the outside in: how far out each ends, and its ink. */
const rings = (face: Spot['face'], u: number, v: number, ...steps: (readonly [number, string | number])[]): Paint => (at) => {
  if (at.face !== face) return undefined;
  const far = Math.hypot(at.u - u, at.v - v);
  let ink: string | number | undefined;
  for (const [r, is] of steps) if (far < r) ink = is;
  return ink;
};
/** Typed rows laid on a face, each letter `size` wide: a letter picks an ink, a space leaves the face. */
const typed = (face: Spot['face'], u: number, v: number, size: number, rows: readonly string[], inks: Readonly<Record<string, string | number>>): Paint => (at) => {
  if (at.face !== face) return undefined;
  const ch = rows[Math.floor((at.v - v) / size)]?.[Math.floor((at.u - u) / size)];
  return ch === undefined ? undefined : inks[ch];
};

/** A leaf or a string: balls along a curve, from `from` to `to`, lifted `rise` in the middle. */
const arc = (from: readonly [number, number, number], to: readonly [number, number, number], rise: number, wide: readonly [number, number], ink: string, n = 7): Solid[] =>
  Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const w = wide[0] + (wide[1] - wide[0]) * t;
    const at = from.map((f, k) => f + (to[k]! - f) * t) as [number, number, number];
    return ball(at[0] - w / 2, at[1] - w / 2, at[2] + rise * 4 * t * (1 - t) - w / 2, w, w, w * 0.8, ink);
  });
const legs = (w: number, d: number, up: number, thick: number, ink: string, x = 0, y = 0): Solid[] =>
  [[x, y], [x + w - thick, y], [x, y + d - thick], [x + w - thick, y + d - thick]].map(([a, b]) => box(a!, b!, 0, thick, thick, up, ink));

// ---- The pieces ------------------------------------------------------------------------------------

const BOOKS = ['red', 'gold', 'leaf', 'pink', 'cream', 'blue'];
/** A row of books between two ends of a shelf: thick and thin, tall and short, one leaning on nothing. */
const books = (x: number, y: number, z: number, wide: number, tall: number, seed: number): Solid[] => {
  const row: Solid[] = [];
  let at = x;
  for (let i = 0; at < x + wide - 1; i++) {
    const thick = Math.min(1 + Math.floor(chance(seed, i) * 3) * 0.5, x + wide - at);
    const up = tall - Math.floor(chance(i, seed + 5) * 6) * 0.5;
    const ink = BOOKS[Math.floor(chance(seed + 9, i) * BOOKS.length)]!;
    const band = 1 + Math.floor(chance(i, seed) * 3);
    row.push(box(at, y + Math.floor(chance(i, seed + 2) * 2) * 0.5, z, thick, 5, up, ink, { paint: (s) => (s.face === 'front' && s.v >= band && s.v < band + 0.6 ? 'glow:1' : undefined) }));
    at += thick;
  }
  return row;
};

const TWIN: Solid[] = [
  ...legs(31, 14, 4, 2, 'wood', 0.5, 1),
  box(0, 0.5, 3, 2, 15, 15, 'wood', { round: 0.8, paint: (at) => (on('side', 'far')(at) ? seam(2)(at) : undefined) }),
  box(30, 0.5, 2, 2, 15, 9, 'wood', { round: 0.8, paint: (at) => (on('side', 'far')(at) ? seam(2)(at) : undefined) }),
  box(2, 1, 3, 28, 14, 3, 'wood', { paint: boards(3) }),
  box(2, 1.5, 6, 28, 13, 4, 'white', { round: 1, paint: (at) => (on('front', 'back')(at) && at.v >= 2 && at.v < 2.5 ? 1 : undefined) }),
  box(3, 2.5, 9, 6, 11, 3, 'white', { round: 1.5, paint: (at) => (at.face === 'top' && Math.abs(at.u - 3) < 0.3 && at.v > 3 && at.v < 8 ? 1 : undefined) }),
  // The quilt hangs over both long sides, turned back at the top.
  box(12.5, 0.8, 5, 17.5, 14.4, 6, 'blue', {
    round: 1.4,
    paint: (at) => {
      if (at.face === 'under') return undefined;
      const [a, b] = at.face === 'top' ? [at.u, at.v] : [at.u, at.v + 14];
      if (Math.floor(a) % 6 === 5 || Math.floor(b) % 6 === 5) return Math.floor(a) % 6 === 5 && Math.floor(b) % 6 === 5 ? 'gold' : 'sky';
      return undefined;
    },
  }),
  box(10, 0.6, 5.4, 3, 14.8, 6, 'sky', { round: 1.2 }),
  // What does not fit in the closet.
  box(19, 5, 0, 8, 8.5, 2.5, 'violet', { paint: (at) => (at.face === 'front' ? (at.v < 0.6 ? -1 : within(at, 3, 1, 2, 0.6) ? 'white' : undefined) : undefined) }),
];

const DESK: Solid[] = [
  ...[[1.5, 2.5], [1.5, 12]].map(([x, y]) => box(x!, y!, 0, 1.5, 1.5, 12, 'dark')),
  box(1.5, 2.5, 8, 17, 0.8, 4, 'wood', { paint: boards(4) }),
  box(19, 3, 0, 11, 11, 12, 'wood', {
    paint: first(
      patch('front', 4, 1.6, 3, 0.8, 'steel:0'), patch('front', 4, 5.4, 3, 0.8, 'steel:0'), patch('front', 4, 9.2, 3, 0.8, 'steel:0'),
      (at) => (at.face === 'front' && (Math.abs(at.v - 4) < 0.3 || Math.abs(at.v - 8) < 0.3) ? 2 : undefined),
      (at) => (at.face === 'front' ? seam(0.5, -1)(at) : boards(5.5)(at)),
    ),
  }),
  box(0.5, 1.5, 12, 31, 13.5, 1.5, 'wood', { round: 0.5, paint: (at) => (at.face === 'top' ? boards(4.5)(at) : undefined) }),
  // A laptop, open on the thing that is due.
  box(6, 6.5, 13.5, 10, 6.5, 0.7, 'steel', { paint: (at) => (at.face === 'top' && within(at, 1, 0.8, 8, 3) ? (Math.floor(at.u * 1.4) % 2 === 0 || Math.floor(at.v * 1.4) % 2 === 0 ? 2 : 3) : at.face === 'top' && within(at, 3.5, 4.3, 3, 1.5) ? 1 : undefined) }),
  box(6, 5.6, 13.7, 10, 0.8, 7.2, 'steel', {
    paint: first(
      (at) => (at.face === 'front' && Math.min(at.u, at.w - at.u, at.v, at.h - at.v) >= 0.6
        ? within(at, 1.4, 1.4, 4.4, 0.6) ? 'white:0' : within(at, 1.4, 2.8, 6, 0.6) || within(at, 1.4, 4, 5, 0.6) ? 'screen:0' : 'screen:1'
        : undefined),
      patch('back', 1.2, 1.2, 1.8, 1.8, 'pink:1'), patch('back', 6, 4, 2.4, 1.2, 'gold:1'),
    ),
  }),
  can(19.5, 9.5, 13.5, 3, 3, 3.4, 'red', { paint: (at) => (at.face === 'top' ? 'wood:4' : undefined) }),
  box(22.4, 10.6, 14.4, 1, 0.7, 1.6, 'red'),
  box(23.5, 3, 13.5, 6, 5, 1, 'gold', { paint: (at) => (at.face !== 'top' ? 'cream' : undefined) }),
  box(24, 3.4, 14.5, 5.4, 4.6, 1, 'pink', { paint: (at) => (at.face !== 'top' ? 'cream' : within(at, 1, 1, 3.4, 0.6) ? 'white:0' : undefined) }),
  ...[[25, 11, 'gold'], [26, 11.6, 'leaf'], [25.7, 10.4, 'pink']].map(([x, y, ink]) => can(x as number, y as number, 14, 0.7, 0.7, 5, ink as string)),
  can(24.5, 10, 13.5, 2.8, 2.8, 3, 'dark'),
];

const CHAIR: Solid[] = [
  ...[[8, 8, 2.4, 8], [8, 8, 13.6, 8], [8, 8, 8, 2.4], [8, 8, 8, 13.6]].flatMap(([x0, y0, x1, y1]) => [
    box(Math.min(x0!, x1!) - 0.6, Math.min(y0!, y1!) - 0.6, 1.4, Math.abs(x1! - x0!) + 1.2, Math.abs(y1! - y0!) + 1.2, 1.1, 'dark'),
    ball(x1! - 1, y1! - 1, 0, 2, 2, 2, 'dark'),
  ]),
  can(7, 7, 2.4, 2, 2, 5, 'steel'),
  box(3, 3.5, 7, 10, 10, 2.4, 'red', { round: 1.1, paint: (at) => (at.face === 'top' ? seam(1.4)(at) : undefined) }),
  box(7.2, 2.4, 8, 1.6, 1.2, 5, 'dark'),
  box(3.4, 2, 11.5, 9.2, 2, 9, 'red', { round: 1, paint: (at) => (on('front', 'back')(at) ? seam(1.4)(at) : undefined) }),
];

const FERN: Solid[] = [
  can(4.5, 4.5, 0, 7, 7, 0.8, 'cream'),
  can(5, 5, 0.6, 6, 6, 5, 'orange', { top: 1.2 }),
  can(4.2, 4.2, 5, 7.6, 7.6, 1.6, 'orange', { paint: (at) => (at.face === 'top' && Math.hypot(at.u - 3.8, at.v - 3.8) < 3 ? 'wood:4' : undefined) }),
  // Six long fronds bending over the rim, five short ones standing up between them.
  ...[0, 1, 2, 3, 4, 5].flatMap((i) => {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    return arc([8 + Math.cos(a) * 1.4, 8 + Math.sin(a) * 1.4, 6.5], [8 + Math.cos(a) * 6.3, 8 + Math.sin(a) * 6.3, 8.6], 4.4, [2, 1.7], i % 2 === 0 ? 'leaf' : 'lime', 12);
  }),
  ...[0, 1, 2, 3, 4].flatMap((i) => {
    const a = (i / 5) * Math.PI * 2 + 0.9;
    return arc([8, 8, 6.5], [8 + Math.cos(a) * 3.4, 8 + Math.sin(a) * 3.4, 14.5 + (i % 2) * 1.8], 1.2, [2.2, 1.5], i % 2 === 0 ? 'lime' : 'leaf', 12);
  }),
];

const FRIDGE: Solid[] = [
  box(3, 3, 0, 10, 10, 1, 'dark'),
  box(2, 2, 0.8, 12, 11, 21.2, 'white', { round: 1, paint: (at) => (at.face === 'back' ? (within(at, 1.5, 3, 9, 14) ? (Math.floor(at.v * 1) % 2 === 0 ? 'dark' : 'steel') : undefined) : undefined) }),
  box(2.2, 12.6, 15, 11.6, 1.6, 6.6, 'white', { round: 0.7, paint: first(patch('front', 1.4, 2.4, 2.6, 2, 'pink'), patch('front', 5, 1.6, 1.6, 1.6, 'gold')) }),
  box(2.2, 12.6, 1.6, 11.6, 1.6, 13, 'white', {
    round: 0.7,
    paint: first(
      patch('front', 2, 2.4, 4.4, 5, 'cream'), patch('front', 2.6, 3.2, 3, 0.6, 'blue:2'), patch('front', 2.6, 4.4, 2.2, 0.6, 'steel:2'), patch('front', 2.6, 5.6, 2.8, 0.6, 'steel:2'),
      patch('front', 3.6, 1.8, 1, 1, 'red:1'), rings('front', 8.4, 10, [1.3, 'leaf:2'], [0.5, 'lime:1']),
    ),
  }),
  box(12, 14, 16.4, 0.9, 0.9, 4, 'steel'),
  box(12, 14, 8.6, 0.9, 0.9, 5, 'steel'),
  // Cereal, on top, where it lives.
  box(3.4, 4, 22, 4.6, 2.6, 6, 'orange', { paint: first(rings('front', 2.3, 3.6, [1.5, 'cream:1'], [0.7, 'gold:2']), patch('front', 0.8, 0.8, 3, 0.8, 'white:0')) }),
  can(9, 6, 22, 3.6, 3.6, 2.2, 'sky', { top: 1.3, paint: (at) => (at.face === 'top' ? 'white' : undefined) }),
];

const SHELF: Solid[] = [
  box(1.5, 4, 0, 13, 0.8, 39, 'wood', { paint: boards(4.4) }),
  box(1.5, 4, 0, 1, 8.5, 40, 'wood', { paint: boards(4.2) }),
  box(13.5, 4, 0, 1, 8.5, 40, 'wood', { paint: boards(4.2) }),
  ...[1, 13.5, 26].map((z) => box(2.5, 4.5, z, 11, 8, 1, 'wood')),
  box(1, 3.6, 39, 14, 9.4, 1.2, 'wood', { round: 0.4 }),
  box(2.5, 11.4, 0, 11, 0.8, 1.4, 'wood'),
  ...books(2.6, 6, 2, 10.8, 9.5, 1),
  ...books(2.6, 6, 14.5, 6.4, 9.5, 4),
  ball(9.2, 6.5, 14.7, 4, 4, 4.4, 'sky', { paint: (at) => (chance(Math.floor(at.u), Math.floor(at.v)) > 0.55 ? 'leaf' : undefined) }),
  ...books(2.6, 6, 27, 10.8, 9.5, 7),
  can(3, 6, 40.2, 3.4, 3.4, 3, 'white', { top: 1.15 }),
  ball(2.6, 5.4, 42.4, 4.2, 4.2, 3.8, 'leaf'),
  box(8.4, 5.6, 40.2, 5, 4, 1.1, 'red', { paint: (at) => (at.face !== 'top' ? 'cream' : undefined) }),
  box(8.8, 6, 41.3, 4.4, 3.6, 1.1, 'blue', { paint: (at) => (at.face !== 'top' ? 'cream' : undefined) }),
];

const LAMP: Solid[] = [
  can(4.5, 4.5, 0, 7, 7, 1.2, 'dark'),
  can(5.6, 5.6, 1.2, 4.8, 4.8, 0.7, 'dark', { top: 0.5 }),
  can(7.4, 7.4, 1.5, 1.2, 1.2, 28, 'gold'),
  can(3, 3, 28, 10, 10, 9, 'glow', { top: 0.62, paint: (at) => (at.v < 0.8 || at.v > 8.3 ? 'gold:2' : at.face === 'top' ? 'glow:0' : at.v < 3 ? 'glow:3' : at.v < 5.5 ? 'glow:2' : 'glow:1') }),
  can(10.6, 8.6, 21.5, 0.5, 0.5, 6.6, 'dark'),
  ball(10.2, 8.2, 20.6, 1.3, 1.3, 1.3, 'gold'),
];

const wedge = (lines: number): Paint => (at) => {
  const a = Math.atan2(at.v - at.h / 2, at.u - at.w / 2);
  return at.face === 'top' && Math.abs(Math.sin(a * lines)) < 0.13 ? 1 : undefined;
};
const BEANBAG: Solid[] = [
  ball(1, 1, -2.5, 14, 14, 12, 'violet'),
  ball(1.6, 1.4, 0, 11.6, 9, 14.5, 'violet', { paint: wedge(2) }),
  ball(6, 3.8, 13, 2.4, 2.4, 2.2, 'gold'),
];

const TV: Solid[] = [
  ...legs(27, 10, 2.5, 1.4, 'dark', 2.5, 3),
  box(1.5, 2.5, 2, 29, 11.5, 7.5, 'wood', {
    round: 0.4,
    paint: first(
      (at) => (at.face === 'front' && at.v > 1 && at.v < 6.6 && at.u > 1 && at.u < 12 ? seam(1, 1)(at) ?? undefined : undefined),
      patch('front', 10.6, 3.4, 0.8, 1.4, 'gold:0'), patch('front', 17.4, 3.4, 0.8, 1.4, 'gold:0'),
      (at) => (at.face === 'front' && at.u > 12 && at.u < 17 && at.v > 1.4 && at.v < 6.6 ? (at.v < 3.4 ? 'dark:4' : at.v < 5 ? (Math.floor(at.u) % 2 === 0 ? 'red' : 'sky') : 'dark:2') : undefined),
      (at) => (at.face === 'front' ? (Math.abs(at.u - 12) < 0.3 || Math.abs(at.u - 17) < 0.3 ? 2 : undefined) : boards(3.8)(at)),
    ),
  }),
  box(6, 2.2, 10.5, 20, 5, 12, 'dark', { round: 1.5, paint: (at) => (at.face === 'back' && within(at, 3, 3, 14, 6) && Math.floor(at.v) % 2 === 0 ? 2 : undefined) }),
  box(4, 6, 9.5, 24, 6.5, 15.5, 'dark', {
    round: 1.2,
    paint: (at) => {
      if (at.face !== 'front') return undefined;
      const [u, v] = [at.u - 1.6, at.v - 1.6];
      // The tube: its corners are round, a hill and a sun on the one channel.
      if (u >= 0 && u < 15.4 && v >= 0 && v < 12.2) {
        const corner = Math.min(u, 15.4 - u) + Math.min(v, 12.2 - v);
        if (corner < 1.2) return 'dark:4';
        if (corner > 2 && u + v < 5.2 && u + v > 4) return 'screen:0';
        if (Math.hypot(u - 11.4, v - 3.4) < 1.7) return 'glow:0';
        const hill = 8.6 - 2.4 * Math.sin(u * 0.42 + 0.6);
        if (v > hill) return v > hill + 0.8 ? (Math.floor(v * 1) % 2 === 0 ? 'leaf:2' : 'leaf:1') : 'lime:1';
        return Math.floor(v) % 2 === 0 ? 'screen:1' : 'screen:2';
      }
      if (Math.hypot(at.u - 20.3, at.v - 3.4) < 1.5) return Math.abs(at.u - 20.3) < 0.35 && at.v < 3.4 ? 'dark:4' : 'steel:1';
      if (Math.hypot(at.u - 20.3, at.v - 7) < 1.2) return Math.abs(at.v - 7) < 0.35 && at.u > 20.3 ? 'dark:4' : 'steel:1';
      if (within(at, 18.8, 9.6, 3.2, 4)) return Math.floor(at.v * 1.25) % 2 === 0 ? 'dark:4' : undefined;
      return undefined;
    },
  }),
  can(14.4, 7.4, 25, 3.2, 3.2, 1.2, 'dark'),
  ...arc([16, 9, 26], [9, 8, 36], 0, [0.8, 0.8], 'steel', 16),
  ...arc([16, 9, 26], [22, 10, 35], 0, [0.8, 0.8], 'steel', 14),
  ball(8.3, 7.3, 35.4, 1.5, 1.5, 1.5, 'steel'),
  ball(21.3, 9.3, 34.4, 1.5, 1.5, 1.5, 'steel'),
];

const LAUNDRY: Solid[] = [
  can(2.5, 2.5, 0, 11, 11, 8, 'white', { top: 1.14, paint: (at) => (at.face === 'top' ? 'dark' : at.v > 1.4 && at.v < 7.2 ? ((Math.floor(at.u * 0.9) + Math.floor(at.v * 0.9)) % 2 === 0 ? 2 : undefined) : undefined) }),
  ball(2.6, 5, 5, 8, 8.6, 7, 'blue'),
  ball(7, 2.6, 5, 7, 7.4, 8, 'pink'),
  ball(6.4, 7.6, 5, 7.4, 6.6, 6, 'gold'),
  ball(4, 3, 7, 7.6, 7, 7.4, 'white', { paint: (at) => (Math.floor(at.u + at.v) % 4 === 0 ? 'red' : undefined) }),
  ball(5.8, 5.4, 11, 5, 5, 4.4, 'leaf'),
  // One sock got out.
  box(3.4, 13.4, 3.4, 2.2, 1, 6, 'red', { round: 0.4, paint: (at) => (at.v < 1.2 ? 'white' : undefined) }),
  box(3.4, 13.4, 2.4, 3.6, 1.2, 2, 'red', { round: 0.5 }),
];

const GUITAR: Solid[] = [
  box(4.5, 5.2, 0, 7, 1, 1, 'dark'), box(4.5, 9.8, 0, 7, 1, 1, 'dark'), box(4.5, 5.2, 0, 1, 5.6, 1, 'dark'), box(10.5, 5.2, 0, 1, 5.6, 1, 'dark'),
  box(7.5, 5.4, 0, 1, 1, 13, 'dark'),
  can(3, 6.4, 0.8, 10, 2.6, 10, 'orange', { along: 'y', paint: (at) => (at.face === 'side' || at.face === 'far' || at.face === 'top' || at.face === 'under' ? 'wood' : at.face === 'front' ? rings('front', 5, 3, [2.1, 'cream:1'], [1.6, 'wood:4'])(at) ?? (within(at, 3.4, 7, 3.2, 0.9) ? 'wood:4' : undefined) : undefined) }),
  can(4.2, 6.4, 8.4, 7.6, 2.6, 7.6, 'orange', { along: 'y', paint: (at) => (at.face === 'side' || at.face === 'far' || at.face === 'top' || at.face === 'under' ? 'wood' : undefined) }),
  box(7.2, 8.6, 9, 1.6, 0.9, 20, 'wood', { paint: (at) => (at.face === 'front' ? (Math.floor(at.v) % 3 === 2 ? 'steel:1' : 'wood:4') : undefined) }),
  box(6.4, 8.2, 28.6, 3.2, 1, 5, 'wood', { round: 0.5, paint: (at) => (at.face === 'front' ? 'dark' : undefined) }),
  ...[29.6, 31.4].flatMap((z) => [box(5.6, 8.4, z, 1, 0.7, 0.8, 'steel'), box(9.4, 8.4, z, 1, 0.7, 0.8, 'steel')]),
];

const plush = (tufts: number): Paint => (at) => {
  if (at.face !== 'top' && at.face !== 'front') return undefined;
  const step = at.w / tufts;
  return Math.abs((at.u % step) - step / 2) < 0.5 && Math.abs(at.v - at.h / 2) < 0.5 ? 2 : undefined;
};
const FUTON: Solid[] = [
  ...legs(28, 11, 2.5, 1.6, 'wood', 2, 2.5),
  box(1.5, 2, 2, 29, 12.5, 2, 'wood', { paint: boards(2) }),
  box(3.2, 1.2, 6, 12.8, 4.6, 12, 'teal', { round: 1.6, paint: plush(3) }),
  box(16, 1.2, 6, 12.8, 4.6, 12, 'teal', { round: 1.6, paint: plush(3) }),
  box(3.2, 3.5, 4, 12.8, 11.5, 4.6, 'teal', { round: 1.4, paint: plush(3) }),
  box(16, 3.5, 4, 12.8, 11.5, 4.6, 'teal', { round: 1.4, paint: plush(3) }),
  box(0.6, 1.6, 3, 3, 13.2, 9.6, 'teal', { round: 1.4 }),
  box(28.4, 1.6, 3, 3, 13.2, 9.6, 'teal', { round: 1.4 }),
  box(4.4, 5, 8.6, 6.4, 3, 6.4, 'gold', { round: 1.4, paint: (at) => (at.face === 'front' && (Math.floor(at.u) + Math.floor(at.v)) % 4 === 0 ? 'white' : undefined) }),
  box(21, 5, 8.6, 6.4, 3, 6.4, 'pink', { round: 1.4, paint: (at) => (at.face === 'front' ? rings('front', 3.2, 3.2, [1.9, 'white'], [1, 'pink'])(at) : undefined) }),
  // A blanket over the arm.
  box(27.9, 6, 4.6, 4, 5.6, 8.5, 'cream', { round: 1.2, paint: (at) => (Math.floor(at.face === 'top' ? at.v : at.u) % 3 === 1 ? 'red' : undefined) }),
];

const RUG: Solid[] = [
  box(1, 1, 0, 30, 30, 1.2, 'pink', {
    round: 0.5,
    paint: (at) => {
      if (at.face !== 'top') return Math.floor(at.u * 2) % 2 === 0 ? 1 : undefined;
      const [u, v] = [at.u - 15, at.v - 15];
      const far = Math.max(Math.abs(u), Math.abs(v)) * 0.55 + Math.hypot(u, v) * 0.45;
      const worn = chance(Math.floor(at.u * 2), Math.floor(at.v * 2));
      const pile = worn > 0.86 ? 1 : worn < 0.1 ? 0 : 0;
      const shade = 1 + pile;
      if (far > 13.4) return `cream:${shade}`;
      if (far > 10.4) return `pink:${shade + 1}`;
      if (far > 9) return `gold:${shade}`;
      if (far > 5) return `pink:${shade}`;
      if (far > 3.6) return `gold:${shade}`;
      return `violet:${shade}`;
    },
  }),
];

const FAN: Solid[] = [
  box(3, 5, 0, 1.6, 6, 1.4, 'dark', { round: 0.4 }),
  box(11.4, 5, 0, 1.6, 6, 1.4, 'dark', { round: 0.4 }),
  box(2, 5.6, 1, 12, 4.8, 13, 'white', {
    round: 1,
    paint: (at) => {
      if (at.face !== 'front' && at.face !== 'back') return undefined;
      const [u, v] = [at.u - 6, at.v - 6.5];
      const r = Math.hypot(u, v);
      if (r > 5.2) return at.face === 'front' && Math.hypot(at.u - 10.8, at.v - 1.4) < 0.9 ? 'red:1' : undefined;
      if (r < 1.3) return at.face === 'front' ? 'sky:1' : 'steel:2';
      if (Math.floor(r * 1.25) % 2 === 1) return 'steel:1';
      return Math.sin(Math.atan2(v, u) * 4 + r * 0.5) > 0 ? 'sky:2' : 'dark:3';
    },
  }),
  box(5.6, 7.4, 14, 0.8, 1.2, 1.4, 'steel'), box(9.6, 7.4, 14, 0.8, 1.2, 1.4, 'steel'), box(5.6, 7.4, 15.2, 4.8, 1.2, 0.8, 'steel', { round: 0.3 }),
];

const CART: Solid[] = [
  ...[[2, 2], [13, 2], [2, 13], [13, 13]].flatMap(([x, y]) => [ball(x! - 0.4, y! - 0.4, 0, 1.8, 1.8, 1.8, 'dark'), can(x!, y!, 1.4, 1, 1, 13, 'steel')]),
  box(1.6, 1.6, 2, 12.8, 12.8, 0.9, 'steel', { paint: (at) => (at.face === 'top' && Math.floor(at.u) % 2 === 0 ? 1 : undefined) }),
  box(1.6, 1.6, 13.6, 12.8, 12.8, 1.1, 'wood', { round: 0.4, paint: boards(3.2) }),
  can(3, 9.4, 2.9, 4, 4, 4.4, 'red', { top: 1.12, paint: (at) => (at.face === 'top' ? 'cream' : at.v > 1.4 && at.v < 3 ? 'white' : undefined) }),
  can(8, 9.4, 2.9, 4, 4, 4.4, 'gold', { top: 1.12, paint: (at) => (at.face === 'top' ? 'cream' : at.v > 1.4 && at.v < 3 ? 'white' : undefined) }),
  box(4, 3.4, 2.9, 8, 4.4, 7, 'violet', { round: 0.8, paint: rings('front', 4, 3.4, [2, 'gold']) }),
  box(2.4, 3.2, 14.7, 11.4, 9, 7.4, 'white', {
    round: 0.6,
    paint: first(
      (at) => (at.face === 'front' && within(at, 0.9, 1, 7, 5.4) ? (Math.min(at.u - 0.9, 7.9 - at.u, at.v - 1, 6.4 - at.v) < 0.6 ? 'dark:3' : Math.hypot(at.u - 4.4, at.v - 4.6) < 1.4 ? 'orange:1' : 'glow:3') : undefined),
      patch('front', 8.6, 1.2, 2, 1.1, 'leaf:1'),
      (at) => (at.face === 'front' && within(at, 8.6, 3, 2, 3) && Math.floor(at.v) % 2 === 1 ? 'steel:2' : undefined),
      (at) => (on('side', 'far')(at) && within(at, 2, 2, 5, 3.4) && Math.floor(at.v) % 2 === 0 ? 2 : undefined),
    ),
  }),
  box(4, 5, 22.1, 5, 4, 0.6, 'cream'), box(4.4, 5.4, 22.7, 5, 4, 0.6, 'cream'),
];

const CABINET: Solid[] = [
  box(2.5, 3, 0, 11, 11, 1.4, 'dark'),
  box(2, 2.5, 1.4, 12, 10, 32, 'blue', {
    paint: (at) => {
      if (at.face === 'side' || at.face === 'far') {
        const s = at.face === 'side' ? at.u : at.w - at.u;
        const w = s * 0.9 + at.v * 0.45;
        if (w > 11 && w < 13) return 'gold';
        if (w > 14 && w < 16) return 'pink';
        return undefined;
      }
      if (at.face === 'back') return seam(1.2)(at);
      return undefined;
    },
  }),
  // The front below the panel: a coin door with two slots that take nothing.
  box(2.6, 12, 1.4, 10.8, 1.2, 11, 'blue', { paint: first((at) => (at.face === 'front' && at.v > 4.5 && at.v < 6.5 && (Math.abs(at.u - 4.5) < 0.5 || Math.abs(at.u - 6.5) < 0.5) ? 'gold:0' : undefined), patch('front', 3.5, 3.5, 4, 5, 'dark:2')) }),
  box(1.6, 11.5, 12.4, 12.8, 4, 2.2, 'dark', { round: 0.6 }),
  can(4, 13, 14.6, 0.8, 0.8, 1.6, 'steel'), ball(3.5, 12.5, 15.8, 1.8, 1.8, 1.8, 'red'),
  ...[[8, 12.6, 'gold'], [10, 13.4, 'leaf'], [11.8, 12.4, 'sky']].map(([x, y, ink]) => can(x as number, y as number, 14.4, 1.3, 1.3, 0.7, ink as string)),
  box(3, 12, 16, 10, 0.9, 11, 'dark', {
    paint: (at) => {
      if (at.face !== 'front') return undefined;
      const [u, v] = [Math.floor(at.u - 1), Math.floor(at.v - 1)];
      if (u < 0 || u > 7 || v < 0 || v > 8) return undefined;
      const sprite = ['..p..p..', '...pp...', '..pppp..', '.pp.p.p.', '........', '...y....', '........', '...gg...', '..gggg..'][v]?.[u];
      return sprite === 'p' ? 'pink:1' : sprite === 'y' ? 'glow:1' : sprite === 'g' ? 'lime:1' : 'screen:4';
    },
  }),
  box(1.8, 11.8, 27.4, 12.4, 2.4, 5.6, 'gold', {
    round: 0.5,
    paint: typed('front', 1.5, 1, 0.5, ['###..#...###.#..#', '#..#.#..#..#.#..#', '#..#.#..#..#.#..#', '###..#..####..##.', '#....#..#..#..#..', '#....#..#..#..#..', '#....##.#..#..#..'], { '#': 'red:2' }),
  }),
];

const MOVING: Solid[] = [
  box(1.5, 2, 0, 13, 12, 10.5, 'card', {
    paint: first(
typed('front', 1.5, 4, 0.5, ['#...#.#.####.####', '##.##.#.#....#...', '#.#.#.#.#....#...', '#.#.#.#.####.#...', '#...#.#....#.#...', '#...#.#....#.#...', '#...#.#.####.####'], { '#': 'dark:3' }),
      (at) => (at.face === 'front' && within(at, 5.6, 0, 1.8, 2.4) ? 'cream' : at.face === 'back' && within(at, 5.6, 0, 1.8, 3) ? 'cream' : undefined),
      (at) => (on('side', 'far')(at) && within(at, 4, 2.4, 4, 1.4) ? 'card:4' : on('side', 'far')(at) && within(at, 2, 6, 3, 2.6) ? (at.v < 7 ? 'red' : 'white') : undefined),
      (at) => (at.face === 'top' ? (Math.abs(at.u - 6.5) < 0.9 ? 'cream' : Math.abs(at.v - 6) < 0.3 ? 2 : undefined) : undefined),
    ),
  }),
  // Something came out already: a lamp cord and a bear.
  ball(3.4, 4.6, 10, 5, 4.6, 5, 'wood'), ball(4, 5, 13.6, 4, 3.8, 3.8, 'wood', { paint: (at) => (at.face === 'front' && Math.hypot(at.u - 2, at.v - 2.4) < 0.9 ? 'cream' : undefined) }),
  ball(3.6, 5.8, 16.4, 1.5, 1.4, 1.5, 'wood'), ball(6.8, 5.8, 16.4, 1.5, 1.4, 1.5, 'wood'),
];

const CRATE: Solid[] = [
  box(2.5, 2.5, 0, 11, 11, 9.4, 'blue', {
    round: 0.4,
    paint: (at) => {
      if (at.face === 'top') return within(at, 0.9, 0.9, at.w - 1.8, at.h - 1.8) ? 'dark:4' : undefined;
      const col = (at.u - 1.2) % 2.2;
      const row = (at.v - 2.8) % 2.2;
      if (at.u < 1.2 || at.u > at.w - 1.2 || at.v < 1 || at.v > at.h - 1) return undefined;
      if (at.v < 2.6) return at.u > 3.6 && at.u < 7.4 ? 'dark:4' : undefined;
      return col < 1.5 && row < 1.5 ? 'dark:4' : undefined;
    },
  }),
  ...['red', 'cream', 'gold', 'violet', 'leaf', 'pink', 'sky', 'dark'].map((ink, i) => box(3.8 + i * 1.06, 3.8, 3, 0.9, 8.4, 9 + (i % 3) * 0.7, ink, { paint: (at) => (at.face === 'side' ? (rings('side', 4.2, 4.2, [2.6, 'dark:3'], [1, 'gold:1'])(at) ?? undefined) : undefined) })),
];

const TRUNK: Solid[] = [
  box(1.5, 2, 0, 29, 12, 8, 'teal', { round: 0.4 }),
  box(1.2, 1.7, 8, 29.6, 12.6, 3.6, 'teal', { round: 1.2, paint: first(patch('top', 4, 3, 5, 4, 'gold'), rings('top', 15, 6, [2.6, 'white'], [2, 'red'], [1, 'white']), patch('top', 21, 4, 5, 3, 'pink')) }),
  box(1, 1.6, 7.4, 30, 12.8, 0.9, 'gold'),
  ...[1, 28.6].flatMap((x) => [1.5, 12].flatMap((y) => [box(x, y, 0, 2.4, 2.6, 2.4, 'gold', { round: 0.3 }), box(x, y, 9.6, 2.4, 2.6, 2.4, 'gold', { round: 0.6 })])),
  ...[7.5, 22.5].map((x) => box(x, 1.4, 0, 2, 13.2, 11.8, 'wood', { round: 0.4, paint: (at) => (on('front', 'back')(at) && Math.abs(at.v - 6) < 0.4 ? 'gold:0' : undefined) })),
  box(14.4, 13.6, 5, 3.4, 1.4, 4.4, 'gold', { round: 0.4, paint: rings('front', 1.7, 2.6, [0.8, 'dark:4']) }),
  box(30.2, 5.6, 4.4, 1, 4.8, 1, 'dark', { round: 0.3 }), box(0.8, 5.6, 4.4, 1, 4.8, 1, 'dark', { round: 0.3 }),
];

const cone = (u: number, v: number, r: number): Paint => rings('front', u, v, [r, 'steel:2'], [r - 0.6, 'dark:4'], [r - 1.2, 'dark:2'], [r * 0.45, 'dark:1'], [r * 0.2, 'steel:0']);
const SPEAKER: Solid[] = [
  ...legs(9, 8, 1, 1.4, 'dark', 3.5, 3.5),
  box(2.5, 3, 1, 11, 9.5, 23, 'dark', {
    round: 0.8,
    paint: first(cone(5.5, 15.6, 4.4), cone(5.5, 6.4, 2.9), patch('front', 1.5, 1, 8, 1, 'pink:1'), patch('front', 1.5, 21, 2, 1, 'leaf:0'), patch('back', 3, 5, 5, 6, 'steel:3'), patch('back', 4, 6, 1, 1, 'red:1'), patch('back', 6, 6, 1, 1, 'white:1')),
  }),
  box(13.2, 6, 17, 1, 3.6, 1, 'steel', { round: 0.3 }), box(1.8, 6, 17, 1, 3.6, 1, 'steel', { round: 0.3 }),
  can(9.4, 6, 24, 2.6, 2.6, 4.4, 'red', { top: 1.25, paint: (at) => (at.face === 'top' ? 'white' : at.v > 1 && at.v < 1.6 ? 1 : undefined) }),
];

const SNOWMAN: Solid[] = [
  can(1.6, 1.6, 0, 12.8, 12.8, 0.6, 'ice'),
  ball(2.4, 2.4, -1, 11.2, 11.2, 11, 'white'),
  ball(3.8, 3.8, 8, 8.4, 8.4, 8.2, 'white', { paint: (at) => (at.face === 'front' && Math.abs(at.u - 4.2) < 0.6 && (Math.abs(at.v - 3.2) < 0.5 || Math.abs(at.v - 5.4) < 0.5) ? 'dark:4' : undefined) }),
  can(4.4, 4.4, 14.4, 7.2, 7.2, 1.8, 'red', { paint: (at) => (Math.floor(at.u) % 3 === 0 ? 'white' : undefined) }),
  box(9.6, 10.6, 9.6, 1.8, 1, 5.4, 'red', { round: 0.3, paint: (at) => (at.v > 4.4 ? 'white' : undefined) }),
  ball(4.6, 4.6, 15.6, 6.8, 6.8, 6.8, 'white'),
  ball(5.8, 9.8, 19.2, 1.2, 1.2, 1.4, 'dark'), ball(9, 9.8, 19.2, 1.2, 1.2, 1.4, 'dark'),
  can(7.4, 10.8, 18.2, 1.3, 3.4, 1.3, 'orange', { along: 'y', top: 0.3 }),
  can(3.6, 3.6, 21.4, 8.8, 8.8, 0.9, 'dark'),
  can(5, 5, 22.2, 6, 6, 5.4, 'dark', { top: 1.08, paint: (at) => (at.face !== 'top' && at.v > 3.6 && at.v < 5 ? 'violet' : undefined) }),
  ...arc([11.6, 8, 12], [15.2, 8, 16.6], 0, [1, 1], 'wood', 18), ...arc([4.4, 8, 12], [0.8, 8, 15.6], 0, [1, 1], 'wood', 18),
];

const PUNCH: Solid[] = [
  box(1, 1, 0, 14, 14, 10, 'blue', { round: 0.6, paint: (at) => (at.face !== 'top' && Math.floor(at.u) % 3 === 2 ? 1 : undefined) }),
  box(0.6, 0.6, 8.6, 14.8, 14.8, 1.8, 'white', { round: 0.5, paint: (at) => (at.face !== 'top' && at.v > 1 && Math.floor(at.u) % 2 === 0 ? 'blue' : undefined) }),
  can(3.6, 3, 10.4, 8, 8, 5, 'ice', { top: 1.2, paint: (at) => (at.face === 'top' ? (Math.hypot(at.u - 4, at.v - 4) < 4.2 ? (Math.hypot(at.u - 2.6, at.v - 3) < 0.9 || Math.hypot(at.u - 5.4, at.v - 5) < 0.9 ? 'orange:1' : 'red:1') : 'ice:0') : at.v > 1.6 ? 'pink' : undefined) }),
  box(9, 5.6, 14, 0.7, 0.7, 5, 'steel'), box(9, 5.6, 18.4, 3, 0.7, 0.7, 'steel'),
  ...[[2, 11.6], [5.4, 12], [11.6, 10.6]].map(([x, y]) => can(x!, y!, 10.4, 2.4, 2.4, 3, 'red', { top: 1.25, paint: (at) => (at.face === 'top' ? 'pink:0' : at.v > 0.8 && at.v < 1.3 ? -1 : undefined) })),
];

const DISCO: Solid[] = [
  can(4, 4, 0, 8, 8, 1.2, 'dark'), can(7.4, 7.4, 1, 1.2, 1.2, 23, 'steel'), can(6.6, 6.6, 22, 2.8, 2.8, 1.4, 'dark'),
  ball(2.4, 2.4, 23, 11.2, 11.2, 11.2, 'steel', {
    paint: (at) => {
      const [a, b] = [Math.floor(at.u / 1.3), Math.floor(at.v / 1.3)];
      if (at.u % 1.3 < 0.28 || at.v % 1.3 < 0.28) return 1;
      const lit = chance(a + at.face.length, b);
      return lit > 0.9 ? 'pink:1' : lit > 0.82 ? 'sky:0' : lit > 0.74 ? 'gold:1' : lit > 0.6 ? -1 : undefined;
    },
  }),
];

const CAKE: Solid[] = [
  can(7, 7, 0, 2, 2, 7, 'wood'), can(4, 4, 0, 8, 8, 1, 'wood'), can(1.4, 1.4, 6.6, 13.2, 13.2, 1.2, 'wood'),
  can(2.4, 2.4, 7.8, 11.2, 11.2, 5, 'white', { paint: (at) => (at.face !== 'top' && at.v < 1 + (Math.floor(at.u * 1.2) % 2) * 1.2 ? 'pink' : at.face === 'top' ? 'pink' : undefined) }),
  can(4.4, 4.4, 12.8, 7.2, 7.2, 4, 'white', { paint: (at) => (at.face !== 'top' && at.v < 0.9 + (Math.floor(at.u * 1.3) % 2) * 1 ? 'pink' : at.face === 'top' ? 'pink' : undefined) }),
  ...[0, 1, 2, 3, 4, 5].map((i) => ball(8 + Math.cos(i * 1.047 + 0.5) * 4.6 - 0.7, 8 + Math.sin(i * 1.047 + 0.5) * 4.6 - 0.7, 12.6, 1.4, 1.4, 1.4, 'red')),
  ...[[7.6, 5.6, 'sky'], [5.8, 8.4, 'gold'], [9, 8.8, 'leaf']].flatMap(([x, y, ink]) => [can(x as number, y as number, 16.8, 0.9, 0.9, 3, ink as string), ball((x as number) - 0.1, (y as number) - 0.1, 19.8, 1.1, 1.1, 1.9, 'glow', { paint: () => 'glow:1' })]),
];

const ICE: Solid[] = [
  can(1.6, 1.6, 0, 12.8, 12.8, 2.4, 'steel'), can(2.6, 2.6, 2.4, 10.8, 10.8, 1, 'ice'),
  ball(3.6, 2.6, 3, 8.8, 10.4, 7.4, 'ice'),
  ...arc([5, 5, 8], [3.6, 1.6, 15], -0.6, [4.6, 1.6], 'ice', 7), ...arc([11, 5, 8], [12.4, 1.6, 15], -0.6, [4.6, 1.6], 'ice', 7),
  ...arc([8, 11, 8], [8, 11.6, 18], 0, [2.8, 1.9], 'ice', 9), ...arc([8, 11.6, 18], [8, 13.4, 20], 0.6, [1.9, 2.2], 'ice', 5),
  can(7.5, 14, 19, 1, 1.8, 0.9, 'orange', { along: 'y', top: 0.4 }),
];

const BALLOONS: Solid[] = [
  box(6, 6, 0, 4, 4, 3, 'gold', { round: 0.5, paint: (at) => (Math.abs(at.u - 2) < 0.4 ? 'red' : undefined) }),
  ...([[5.6, 9, 24, 'red'], [11, 5.6, 28, 'gold'], [11, 11, 22, 'blue'], [7.6, 7.2, 34, 'pink']] as const).flatMap(([x, y, z, ink]) => [
    ...arc([8, 8, 3], [x, y, z], 0, [0.5, 0.5], 'white', 60),
    ball(x - 3.4, y - 3.4, z + 0.4, 6.8, 6.8, 8.4, ink, { paint: (at) => (at.face === 'front' && Math.hypot(at.u - 2.4, at.v - 2.6) < 0.8 ? 'white:0' : undefined) }),
    can(x - 0.6, y - 0.6, z - 0.4, 1.2, 1.2, 1, ink, { top: 0.4 }),
  ]),
];

const cup = (x: number, y: number, z: number): Solid[] => [
  can(x, y, z, 2.8, 2.8, 3, 'white', { top: 1.1, paint: (at) => (at.face === 'top' ? (Math.hypot(at.u - 1.4, at.v - 1.4) < 1 ? 'wood:3' : undefined) : at.v > 1 && at.v < 1.7 ? 'red' : undefined) }),
  ball(x + 0.8, y + 0.8, z + 2.6, 1.4, 1.4, 1, 'white'),
];
const COCOA: Solid[] = [
  box(1.4, 2.4, 0, 29.2, 11.4, 11, 'red', { paint: (at) => (at.face !== 'top' && Math.floor((at.u + 0.8) / 2.4) % 2 === 0 ? 'cream' : undefined) }),
  box(0.8, 1.8, 10.8, 30.4, 12.8, 1.5, 'wood', { round: 0.4, paint: (at) => (at.face === 'top' ? boards(4)(at) : undefined) }),
  box(1.4, 13.6, 3, 10, 0.8, 5, 'dark', { paint: typed('front', 1.2, 1.2, 0.55, ['.##..#...##..#...#.', '#...#.#.#...#.#.#.#', '#...#.#.#...#.#.###', '.##..#...##..#..#.#'], { '#': 'white:0' }) }),
  can(3.4, 4.6, 12.3, 7, 7, 9, 'steel', { paint: (at) => (at.v < 0.8 || (at.v > 7 && at.v < 7.7) ? 'gold' : undefined) }),
  can(3.8, 5, 21.3, 6.2, 6.2, 1.4, 'steel', { top: 0.6 }), ball(6.2, 7.4, 22.4, 1.5, 1.5, 1.5, 'dark'),
  box(6.4, 11.4, 13.8, 1, 1.8, 1, 'dark'), box(6.4, 12.4, 12.9, 1, 0.8, 1.2, 'dark'),
  ...cup(13.6, 8.4, 12.3), ...cup(18, 5, 12.3), ...cup(22.4, 8.4, 12.3),
  box(24.6, 3.4, 12.3, 4.6, 3.6, 4, 'cream', { round: 0.8, paint: (at) => (at.face === 'top' ? 'white' : at.face === 'front' && within(at, 1, 1.2, 2.6, 1.6) ? 'pink' : undefined) }),
];

/** The drawings, by the id of the piece in the catalog. */
export const FURNITURE = {
  fur_twin_xl: iso([2, 1], S, TWIN),
  fur_dorm_desk: iso([2, 1], S, DESK, { at: [11, 7, 17], reach: 18, color: '#51e9f4' }),
  fur_desk_chair: iso([1, 1], S, CHAIR),
  fur_fern: iso([1, 1], S, FERN),
  fur_mini_fridge: iso([1, 1], S, FRIDGE),
  fur_bookshelf: iso([1, 1], S, SHELF),
  fur_floor_lamp: iso([1, 1], S, LAMP, { at: [8, 8, 31], reach: 46, color: '#ffcd55' }),
  fur_beanbag: iso([1, 1], S, BEANBAG),
  fur_crt: iso([2, 1], S, TV, { at: [12, 13, 17], reach: 26, color: '#51e9f4' }),
  fur_laundry: iso([1, 1], S, LAUNDRY),
  fur_guitar: iso([1, 1], S, GUITAR),
  fur_futon: iso([2, 1], S, FUTON),
  fur_shag_rug: iso([2, 2], S, RUG),
  fur_box_fan: iso([1, 1], S, FAN),
  fur_snack_cart: iso([1, 1], S, CART, { at: [7, 12, 18], reach: 14, color: '#ffcd55' }),
  fur_cabinet: iso([1, 1], S, CABINET, { at: [8, 13, 24], reach: 24, color: '#ff96bf' }),
  fur_moving_box: iso([1, 1], S, MOVING),
  fur_milk_crate: iso([1, 1], S, CRATE),
  fur_footlocker: iso([2, 1], S, TRUNK),
  fur_speaker: iso([1, 1], S, SPEAKER),
  fur_party_snowman: iso([1, 1], S, SNOWMAN),
  fur_party_punch: iso([1, 1], S, PUNCH),
  fur_party_disco: iso([1, 1], S, DISCO),
  fur_party_cake: iso([1, 1], S, CAKE, { at: [8, 8, 20], reach: 18, color: '#ffcd55' }),
  fur_party_ice: iso([1, 1], S, ICE),
  fur_party_balloons: iso([1, 1], S, BALLOONS),
  fur_party_cocoa: iso([2, 1], S, COCOA),
} as const satisfies Readonly<Record<string, art.PixelArt>>;
