// apps/web — what is built into every room (docs/ROOM.md §2): the window and what is outside it, and the
// corkboard. Drawn by rule at the furniture's own fineness, two cells to one of the room, in the same
// five shades to a color, so the wall and what stands in front of it are one set.
import type { room as rules, art as Art } from '@quad/core';

const INK = '#0b0d1c';
/** An edge in the light, a top, a side in the light, a side in shade, a crease: the furniture's (apps/api, room-furniture.ts). */
const WHITE = ['#ffffff', '#f7f4ea', '#d8d4e6', '#a6a5c8', '#6d6f9a'] as const;
const WOOD = ['#efb877', '#d1925a', '#ab6737', '#7c4425', '#4e2817'] as const;
const BARK = ['#ab6737', '#7c4425', '#4e2817', '#34203a', '#1f1530'] as const;

type Ramp = readonly [string, string, string, string, string];
const LEAVES: Readonly<Record<rules.Season, Ramp | null>> = {
  winter: null,
  spring: ['#ffe6ef', '#ffb7d3', '#fb7fae', '#c94f86', '#7f2b62'],
  summer: ['#d3f77a', '#86dd58', '#3fb35a', '#237f52', '#154f40'],
  fall: ['#ffd97a', '#ffa23f', '#ee6f1f', '#b94814', '#702a18'],
};
/** The sky from the top down, a band at a time. */
const SKY: Readonly<Record<rules.Light, readonly string[]>> = {
  dawn: ['#7b7fe0', '#a98be0', '#e095c4', '#ffb0a0', '#ffd08f', '#ffe9b0'],
  day: ['#4bb7f0', '#6fcdf7', '#8edbfa', '#aee8fb', '#c9f2fc', '#e3fbff'],
  dusk: ['#3b2a86', '#6a35a8', '#a8429f', '#e85a86', '#ff8a55', '#ffc163'],
  night: ['#0d1033', '#121644', '#181d55', '#1f2566', '#283077', '#343c88'],
};
/** The same hours under cloud. */
const GRAY: Readonly<Record<rules.Light, readonly string[]>> = {
  dawn: ['#737a94', '#8088a0', '#8f95aa', '#9fa3b3', '#adaebb', '#b9b8c2'],
  day: ['#8d9aab', '#9ba7b6', '#a9b4c1', '#b6c0cb', '#c2cbd4', '#cfd6dd'],
  dusk: ['#4a4e6c', '#565a78', '#6b6780', '#807586', '#958389', '#a8948f'],
  night: ['#0b0e22', '#111530', '#171c3b', '#1d2345', '#232b4e', '#2a3258'],
};
const GROUND: Readonly<Record<rules.Light, readonly [string, string, string]>> = {
  dawn: ['#7fc96a', '#4f9f5c', '#35784f'],
  day: ['#9be86a', '#5fcb5c', '#37a052'],
  dusk: ['#6c8f58', '#466a52', '#2f4a4c'],
  night: ['#2f5a5c', '#22434e', '#182f40'],
};
const SNOW: Readonly<Record<rules.Light, readonly [string, string, string]>> = {
  dawn: ['#fff0f0', '#f0cfe0', '#c9a8d0'],
  day: ['#ffffff', '#dcecfa', '#b4cbe8'],
  dusk: ['#dcb8dc', '#a884c4', '#7a5aa6'],
  night: ['#8f9bd6', '#6672b4', '#485292'],
};

/** A winter lawn with no snow on it. */
const BARE: Readonly<Record<rules.Light, readonly [string, string, string]>> = {
  dawn: ['#b8ab8c', '#948f74', '#6f715d'],
  day: ['#c3cf9f', '#a0b48a', '#7f9874'],
  dusk: ['#7d7763', '#5c5c52', '#414446'],
  night: ['#3c4c55', '#2b3944', '#1d2935'],
};

type Cells = (string | null)[][];
const blank = (w: number, h: number): Cells => Array.from({ length: h }, () => Array<string | null>(w).fill(null));
const put = (cells: Cells, x: number, y: number, ink: string): void => {
  const row = cells[Math.round(y)];
  if (row && x >= 0 && x < row.length) row[Math.round(x)] = ink;
};
const fill = (cells: Cells, x: number, y: number, w: number, h: number, ink: string): void => {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(cells, i, j, ink);
};
const pack = (cells: Cells): Art.PixelArt => {
  const palette = [...new Set(cells.flat().filter((c): c is string => c !== null))];
  return { type: 'pixels', fine: 2, palette, rows: cells.map((row) => row.map((c) => (c === null ? '.' : palette.indexOf(c).toString(36))).join('')) };
};
/** A ball lit from the upper left, in the shades `from` on: the later the hour, the deeper. */
function ball(cells: Cells, cx: number, cy: number, r: number, ramp: Ramp, from: number): void {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const [u, v] = [(x - cx) / r, (y - cy) / r];
      if (u * u + v * v > 1) continue;
      const lit = -(u * 0.6 + v * 0.8);
      put(cells, x, y, ramp[Math.min(4, from + (lit > 0.45 ? 0 : lit > -0.15 ? 1 : 2))]!);
    }
  }
}

const SIDE = 64;
const FROM = { x: 5, y: 5 } as const;
const TO = { x: 59, y: 53 } as const;

/** What the window shows of a sky. With no report of the weather it is clear, the moon is up at night and a winter is white. */
export interface Outlook extends Pick<rules.Sky, 'season' | 'light'> {
  readonly weather?: rules.Weather | undefined;
  readonly white?: boolean | undefined;
  readonly moon?: boolean | undefined;
}

/** The window: the sky for the hour, the lawn, one tree that keeps the season, and a frame like the furniture's white. */
export function windowArt({ season, light, weather, white: lying, moon }: Outlook): Art.PixelArt {
  const cells = blank(SIDE, SIDE);
  const gray = weather !== undefined && weather !== 'clear';
  const white = weather === undefined ? season === 'winter' : lying === true;
  const sky = (gray ? GRAY : SKY)[light];
  const deep = light === 'night' ? 2 : light === 'dusk' ? 1 : 0;
  const horizon = 41;
  for (let y = FROM.y; y < TO.y; y++) {
    for (let x = FROM.x; x < TO.x; x++) {
      const band = ((y - FROM.y) / (horizon - FROM.y)) * sky.length + ((x + y) % 2 === 0 ? 0.22 : -0.22) - 0.5;
      put(cells, x, y, sky[Math.max(0, Math.min(sky.length - 1, Math.round(band)))]!);
    }
  }
  if (gray) {
    // Low cloud from side to side, a shade off the sky behind it.
    const cloud: Ramp = [sky[5]!, sky[4]!, sky[3]!, sky[2]!, sky[1]!];
    for (const [x, y, r] of [[9, 12, 4], [15, 10, 5], [22, 12, 4.4], [27, 13, 3], [38, 17, 3.4], [44, 15, 5], [51, 17, 4.4], [56, 18, 3], [12, 26, 3], [18, 25, 3.6], [24, 26, 2.6]] as const) ball(cells, x, y, r, cloud, 0);
  } else if (light === 'night') {
    for (const [x, y] of [[9, 9], [16, 14], [22, 8], [37, 9], [52, 24], [12, 24], [27, 18], [55, 10], [36, 22]] as const) put(cells, x, y, (x + y) % 3 === 0 ? '#fff6bd' : '#c6d0ff');
    if (moon || weather === undefined) {
      ball(cells, 46, 15, 5.5, ['#fffdf0', '#fff6bd', '#f0dc9a', '#d0b880', '#a08c70'], 0);
      for (const [x, y] of [[45, 14], [48, 17], [44, 18]] as const) put(cells, x, y, '#d0b880');
    }
  } else {
    const sun: Ramp = light === 'day' ? ['#fffbe0', '#fff3a6', '#ffe163', '#f7c948', '#f7b928'] : light === 'dawn' ? ['#fffdf0', '#fff3c4', '#ffe09a', '#ffcf80', '#ffbf70'] : ['#fff0b0', '#ffd57a', '#ffb050', '#ff9040', '#ff7a3a'];
    ball(cells, 46, light === 'day' ? 14 : 32, 5.5, sun, 0);
    const cloud: Ramp = light === 'day' ? ['#ffffff', '#ffffff', '#e3f4fd', '#c6e4f7', '#a8d2ee'] : light === 'dawn' ? ['#fff2ea', '#ffdcd2', '#f6bcc6', '#d89ac0', '#b080b8'] : ['#ffb49a', '#f08098', '#b8589c', '#84409a', '#5c308a'];
    for (const [x, y, r] of [[13, 15, 3.4], [18, 13, 4.4], [23, 15, 3.6], [37, 24, 2.6], [41, 23, 3.4], [45, 25, 2.6]] as const) ball(cells, x, y, r, cloud, 0);
  }
  // The lawn, under snow when it lies.
  const [near, mid, far] = white ? SNOW[light] : season === 'winter' ? BARE[light] : GROUND[light];
  for (let x = FROM.x; x < TO.x; x++) {
    const top = horizon - Math.round(1.6 * Math.sin((x - 8) / 9));
    for (let y = top; y < TO.y; y++) put(cells, x, y, y === top ? near : y < top + 4 ? mid : (x * 3 + y * 7) % 17 === 0 ? near : y > 49 ? far : mid);
  }
  // The tree.
  fill(cells, 19, 33, 3, 14, BARK[1 + Math.min(2, deep)]!);
  fill(cells, 21, 33, 1, 14, BARK[2 + Math.min(2, deep)]!);
  fill(cells, 17, 46, 7, 1, far);
  const leaves = LEAVES[season];
  if (leaves) {
    for (const [x, y, r] of [[14, 32, 5], [27, 32, 5], [20, 34, 5.4], [16, 26, 5.4], [25, 26, 5.4], [20.5, 22, 5.6]] as const) ball(cells, x, y, r, leaves, deep);
    if (season === 'fall') for (const [x, y] of [[12, 45], [16, 48], [25, 46], [29, 49], [22, 50], [33, 46]] as const) put(cells, x, y, leaves[1 + deep]!);
    if (season === 'spring') for (const [x, y] of [[33, 46], [39, 49], [47, 45], [53, 48], [30, 50]] as const) put(cells, x, y, leaves[deep]!);
  } else {
    const bark = BARK[1 + Math.min(2, deep)]!;
    for (const [x0, y0, x1, y1] of [[20, 34, 12, 24], [20, 33, 28, 23], [20, 34, 20, 20], [15, 28, 11, 29], [25, 27, 30, 28], [20, 26, 16, 20], [20, 25, 24, 19]] as const) {
      for (let t = 0; t <= 1; t += 0.05) {
        put(cells, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, bark);
        if (white && t > 0.35) put(cells, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - 1, near);
      }
    }
  }
  // The frame and its bars, lit from the upper left, and the shadow they throw on the glass.
  const shade = (x: number, y: number, w: number, h: number): void => fill(cells, x, y, w, h, sky[light === 'night' ? 0 : 1]!);
  shade(FROM.x, FROM.y, TO.x - FROM.x, 1);
  fill(cells, 1, 1, SIDE - 2, 4, WHITE[1]);
  fill(cells, 1, 1, SIDE - 2, 1, WHITE[0]);
  fill(cells, 1, 4, SIDE - 2, 1, WHITE[3]);
  fill(cells, 1, 1, 4, 55, WHITE[1]);
  fill(cells, 1, 1, 1, 55, WHITE[0]);
  fill(cells, 4, 5, 1, 48, WHITE[3]);
  fill(cells, 59, 4, 4, 52, WHITE[2]);
  fill(cells, 59, 5, 1, 48, WHITE[0]);
  fill(cells, 62, 2, 1, 54, WHITE[3]);
  fill(cells, 30, 5, 4, 48, WHITE[1]);
  fill(cells, 30, 5, 1, 48, WHITE[0]);
  fill(cells, 33, 5, 1, 48, WHITE[3]);
  fill(cells, 5, 28, 54, 3, WHITE[1]);
  fill(cells, 5, 28, 54, 1, WHITE[0]);
  fill(cells, 5, 30, 54, 1, WHITE[3]);
  fill(cells, 30, 28, 4, 3, WHITE[1]);
  // The sill, wider than the window.
  fill(cells, 1, 53, SIDE - 2, 5, WHITE[1]);
  fill(cells, 1, 53, SIDE - 2, 1, WHITE[0]);
  fill(cells, 1, 57, SIDE - 2, 1, WHITE[3]);
  fill(cells, 3, 58, SIDE - 6, 4, WHITE[2]);
  fill(cells, 3, 58, SIDE - 6, 1, WHITE[4]);
  fill(cells, 3, 61, SIDE - 6, 1, WHITE[3]);
  if (white) for (let x = 5; x < 59; x++) if (x < 30 || x > 33) for (let y = 53 - Math.round(1.4 + Math.sin(x / 3.4)); y < 53; y++) put(cells, x, y, SNOW[light][0]);
  // An ink line round it all.
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      if (cells[y]![x] !== null) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => { const c = cells[y + j!]?.[x + i!]; return c !== null && c !== undefined && c !== INK; })) cells[y]![x] = INK;
    }
  }
  return pack(cells);
}

/** The corkboard: a wood frame like the bed's and cork that is never quite even. */
export function corkArt(): Art.PixelArt {
  const cells = blank(SIDE, SIDE);
  fill(cells, 0, 0, SIDE, SIDE, INK);
  fill(cells, 1, 1, SIDE - 2, SIDE - 2, WOOD[1]);
  fill(cells, 1, 1, SIDE - 2, 1, WOOD[0]);
  fill(cells, 1, 1, 1, SIDE - 2, WOOD[0]);
  fill(cells, 1, SIDE - 2, SIDE - 2, 1, WOOD[3]);
  fill(cells, SIDE - 2, 1, 1, SIDE - 2, WOOD[3]);
  for (const [x, y] of [[2, 2], [58, 2], [2, 58], [58, 58]] as const) for (let i = 0; i < 4; i++) put(cells, x + i, y + (x < 30 === y < 30 ? i : 3 - i), WOOD[2]);
  fill(cells, 5, 5, SIDE - 10, SIDE - 10, INK);
  for (let y = 6; y < SIDE - 6; y++) {
    for (let x = 6; x < SIDE - 6; x++) {
      const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const speck = n - Math.floor(n);
      put(cells, x, y, y < 8 || x < 7 ? '#a8713e' : speck > 0.93 ? '#a06a3a' : speck < 0.06 ? '#e8bf8c' : '#d2a06a');
    }
  }
  return pack(cells);
}
