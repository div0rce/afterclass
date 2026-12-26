// apps/web — what the sky over a room is made of (docs/ROOM.md §2b): its clouds, its stars, the marks on
// the sun and the moon, and what falls. Drawings and numbers only, no elements: the iPhone app draws the
// same ones, from a file written out of this one (apps/ios/Afterclass/World.json, docs/IOS.md §1d).
import type { room as rules } from '@quad/core';

/** The light on the sun's face, the rays round it, and the seas on a moon that is nearly full. */
export const GLINT = 'M5 4h4v1h2v1h-5v2h-1zM4 8h1v3h-1z';
export const RAYS = 'M9 -5h2v3h-2zM9 22h2v3h-2zM-5 9h3v2h-3zM22 9h3v2h-3zM-1 -1h2v2h-2zM19 -1h2v2h-2zM-1 19h2v2h-2zM19 19h2v2h-2z';
export const SEAS = 'M5 5h3v2h-3zM11 10h2v2h-2zM7 13h2v1h-2z';

/** What the sun, the moon and the stars are painted with: the sun's face, the light on it, and both again when it is low. */
export const PAINT = { sun: '#ffe27a', glint: '#fff6c9', lowSun: '#ffb347', lowGlint: '#ffd48a', dark: '#2b3767', moon: '#f4f1dc', seas: '#d9d5bb', star: '#c9d2ff', bright: '#fffbe6' } as const;

/** The clouds, each a stack of rows: where it starts, how long it is. The rows under it are its shade. */
export const CLOUDS = [
  { x: -250, y: 34, rows: [[14, 16], [8, 30], [3, 44], [0, 54], [2, 48]], slow: 190 },
  { x: -40, y: 58, rows: [[20, 12], [10, 28], [4, 40], [0, 46]], slow: 240 },
  { x: 130, y: 26, rows: [[8, 14], [4, 30], [0, 38], [3, 30]], slow: 170 },
  { x: 300, y: 48, rows: [[18, 20], [10, 40], [4, 56], [0, 66], [4, 56]], slow: 210 },
  { x: -420, y: 62, rows: [[10, 18], [4, 34], [0, 44], [2, 38]], slow: 230 },
] as const;

/** Stars: the same ones every night, in cells from the horizon up. */
const STARS = Array.from({ length: 150 }, (_, i) => {
  const a = Math.imul(i + 1, 374761393) >>> 0;
  const b = Math.imul(i + 7, 668265263) >>> 0;
  return { x: (a % 1400) - 700, y: 14 + (b % 520), big: i % 9 === 0 };
});
const starPath = (big: boolean): string =>
  STARS.filter((s) => s.big === big)
    .map((s) => (big ? `M${s.x} ${-s.y - 1}h1v1h1v1h-1v1h-1v-1h-1v-1h1z` : `M${s.x} ${-s.y}h1v1h-1z`))
    .join('');
/** Every small star as one path, and every bright one. */
export const SMALL = starPath(false);
export const LARGE = starPath(true);

/** A cloud's color and its shade, by what the sky is doing. */
export const PUFFS = {
  night: ['#26305c', '#1c2549'],
  day: ['#ffffff', '#dcecf6'],
  low: ['#ffe3d6', '#e7a9b0'],
  gray: ['#d3dae1', '#b3bec9'],
  dusky: ['#9d97a8', '#807c93'],
} as const;

export function puffOf(light: rules.Light, weather: rules.Weather): keyof typeof PUFFS {
  if (light === 'night') return 'night';
  if (weather === 'clear') return light === 'day' ? 'day' : 'low';
  return light === 'day' ? 'gray' : 'dusky';
}

export type Kind = 'rain' | 'snow' | 'petals' | 'leaves';

/** One tile of what falls, in screen pixels: how large it is, what is in it, and how long it takes to come down its own height. */
export const FALLS: Readonly<Record<Kind, { readonly w: number; readonly h: number; readonly near: string; readonly far: string; readonly ink: readonly [string, string]; readonly slow: readonly [number, number] }>> = {
  rain: {
    w: 160, h: 240, ink: ['#cfe2ff', '#a9c6f2'], slow: [0.75, 1.1],
    near: 'M22 10h2v14h-2zM98 52h2v14h-2zM54 118h2v14h-2zM136 150h2v14h-2zM12 188h2v14h-2zM82 214h2v14h-2z',
    far: 'M44 30h1v9h-1zM120 14h1v9h-1zM70 80h1v9h-1zM8 96h1v9h-1zM146 92h1v9h-1zM104 130h1v9h-1zM30 150h1v9h-1zM64 180h1v9h-1zM126 204h1v9h-1zM40 222h1v9h-1z',
  },
  snow: {
    w: 200, h: 260, ink: ['#ffffff', '#e4edff'], slow: [9, 15],
    near: 'M30 20h4v4h-4zM150 60h4v4h-4zM84 110h4v4h-4zM178 170h4v4h-4zM18 190h4v4h-4zM112 232h4v4h-4z',
    far: 'M60 10h2v2h-2zM118 34h2v2h-2zM8 70h2v2h-2zM190 96h2v2h-2zM50 134h2v2h-2zM138 150h2v2h-2zM96 180h2v2h-2zM70 214h2v2h-2zM164 224h2v2h-2zM24 246h2v2h-2z',
  },
  petals: { w: 420, h: 520, ink: ['#fbc7d8', '#f6a6c1'], slow: [22, 30], near: 'M60 60h4v2h-4zM62 62h4v2h-4zM300 210h4v2h-4zM302 212h4v2h-4zM170 400h4v2h-4zM172 402h4v2h-4z', far: 'M220 110h3v2h-3zM380 330h3v2h-3zM40 290h3v2h-3zM260 480h3v2h-3z' },
  leaves: { w: 420, h: 520, ink: ['#f0b03c', '#d9482f'], slow: [18, 26], near: 'M80 50h4v4h-4zM84 54h2v2h-2zM310 240h4v4h-4zM314 244h2v2h-2zM150 420h4v4h-4zM154 424h2v2h-2z', far: 'M230 130h3v3h-3zM390 350h3v3h-3zM30 300h3v3h-3zM270 470h3v3h-3z' },
};
