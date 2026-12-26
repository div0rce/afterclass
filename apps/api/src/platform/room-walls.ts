// apps/api — every piece that hangs on a wall (docs/ROOM.md §3), drawn flat, two cells to one of the
// room, in the furniture's own shades: lit along the top and the left, an ink line round the whole. The
// room leans it onto the wall.
import type { art } from '@quad/core';
import { S } from './room-furniture.js';
import { fewer, FINE, INK, type Light } from './iso.js';

/** A color and which of its five shades: `wood:2`. */
type Ink = `${string}:${0 | 1 | 2 | 3 | 4}`;

/** Letters five cells high and as wide as each needs. */
const LETTERS: Readonly<Record<string, readonly string[]>> = {
  A: ['.##.', '#..#', '####', '#..#', '#..#'], B: ['###.', '#..#', '###.', '#..#', '###.'], C: ['.###', '#...', '#...', '#...', '.###'],
  E: ['####', '#...', '###.', '#...', '####'], F: ['####', '#...', '###.', '#...', '#...'], G: ['.###', '#...', '#.##', '#..#', '.###'],
  I: ['#', '#', '#', '#', '#'], K: ['#..#', '#.#.', '##..', '#.#.', '#..#'], L: ['#...', '#...', '#...', '#...', '####'], N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['.##.', '#..#', '#..#', '#..#', '.##.'], S: ['.###', '#...', '.##.', '...#', '###.'], T: ['###', '.#.', '.#.', '.#.', '.#.'], V: ['#...#', '#...#', '.#.#.', '.#.#.', '..#..'],
  5: ['####', '#...', '###.', '...#', '###.'], 1: ['.#', '##', '.#', '.#', '.#'], 0: ['.##.', '#..#', '#..#', '#..#', '.##.'], '!': ['#', '#', '#', '.', '#'],
};

class Sheet {
  private readonly cells: (string | null)[][];
  constructor(readonly w: number, readonly h: number) {
    this.cells = Array.from({ length: h }, () => Array.from({ length: w }, () => null));
  }
  dot(x: number, y: number, ink: Ink | null): this {
    const row = this.cells[Math.round(y)];
    const i = Math.round(x);
    if (row && i >= 0 && i < this.w) row[i] = ink === null ? null : colorOf(ink);
    return this;
  }
  fill(x: number, y: number, w: number, h: number, ink: Ink | null): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, ink);
    return this;
  }
  /** Every cell of a rectangle asked for its ink. */
  each(x: number, y: number, w: number, h: number, ink: (i: number, j: number) => Ink | null | undefined): this {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const is = ink(i, j);
        if (is !== undefined) this.dot(x + i, y + j, is);
      }
    }
    return this;
  }
  /** A flat thing with a lit top and left edge and a shaded bottom and right one. */
  panel(x: number, y: number, w: number, h: number, name: string): this {
    return this.fill(x, y, w, h, `${name}:2`).fill(x, y, w, 1, `${name}:0`).fill(x, y, 1, h, `${name}:1`).fill(x, y + h - 1, w, 1, `${name}:3`).fill(x + w - 1, y, 1, h, `${name}:3`);
  }
  /** A line of ink round what is inside. */
  line(x: number, y: number, w: number, h: number): this {
    return this.fill(x, y, w, 1, K).fill(x, y + h - 1, w, 1, K).fill(x, y, 1, h, K).fill(x + w - 1, y, 1, h, K);
  }
  /** A ball lit from the upper left. */
  ball(cx: number, cy: number, rx: number, ry: number, name: string): this {
    return this.each(Math.floor(cx - rx), Math.floor(cy - ry), Math.ceil(rx * 2) + 2, Math.ceil(ry * 2) + 2, (i, j) => {
      const u = (Math.floor(cx - rx) + i - cx) / rx;
      const v = (Math.floor(cy - ry) + j - cy) / ry;
      if (u * u + v * v > 1) return undefined;
      const lit = -(u * 0.6 + v * 0.8);
      return `${name}:${lit > 0.62 ? 0 : lit > 0.2 ? 1 : lit > -0.35 ? 2 : 3}` as Ink;
    });
  }
  text(x: number, y: number, words: string, ink: Ink): this {
    let at = x;
    for (const ch of words) {
      const rows = LETTERS[ch];
      if (!rows) {
        at += 3;
        continue;
      }
      rows.forEach((row, j) => [...row].forEach((c, i) => c === '#' && this.dot(at + i, y + j, ink)));
      at += rows[0]!.length + 1;
    }
    return this;
  }
  rows(x: number, y: number, rows: readonly string[], inks: Readonly<Record<string, Ink>>): this {
    rows.forEach((row, j) => [...row].forEach((ch, i) => inks[ch] && this.dot(x + i, y + j, inks[ch])));
    return this;
  }
  /** The drawing, with an ink line round it: outside it where the sheet has room, along its own edge where it does not. */
  art(light?: Light): art.PixelArt {
    const at = (x: number, y: number): string | null => this.cells[y]?.[x] ?? null;
    const edge = (x: number, y: number): boolean => x === 0 || y === 0 || x === this.w - 1 || y === this.h - 1;
    const inked = this.cells.map((row, y) => row.map((c, x) => (c === null ? (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1) ? INK : null) : edge(x, y) ? INK : c)));
    const palette = fewer(inked);
    return { type: 'pixels', fine: FINE, palette, rows: inked.map((row) => row.map((c) => (c === null ? '.' : palette.indexOf(c).toString(36))).join('')), ...(light ? { light } : {}) };
  }
}
const K: Ink = 'ink:4';
const colorOf = (ink: Ink): string => {
  const [name, shade] = ink.split(':') as [string, string];
  if (name === 'ink') return INK;
  const is = S[name]?.[Number(shade)];
  if (!is) throw new Error(`no color ${ink}`);
  return is;
};
/** How far a string hung from two nails sags, `t` of the way along. */
const sag = (t: number, deep: number): number => Math.round(deep * 4 * t * (1 - t));

const piece = (across: number, tall: number, draw: (s: Sheet) => void, light?: Light): art.PixelArt => {
  const sheet = new Sheet(across * 32, tall * 32);
  draw(sheet);
  return sheet.art(light);
};

const WOOD_GRAIN = (i: number, j: number): boolean => (i * 7 + j * 13) % 23 < 5 && j % 2 === 0;

export const WALL = {
  wal_whiteboard: piece(2, 1, (s) => {
    s.panel(2, 2, 60, 26, 'steel').fill(4, 3, 56, 23, 'white:1').line(4, 3, 56, 23).fill(5, 4, 54, 21, 'white:1');
    s.fill(5, 4, 54, 1, 'white:2').fill(5, 4, 1, 21, 'white:2');
    s.text(9, 7, 'BACK IN', 'blue:2').text(9, 14, '5', 'red:2').fill(15, 18, 1, 1, 'red:2').fill(17, 18, 1, 1, 'red:2').fill(19, 18, 1, 1, 'red:2');
    // A drawing of whoever is late, and the note that asked.
    s.rows(27, 13, ['..####..', '.#....#.', '#.#..#.#', '#......#', '#.#..#.#', '#..##..#', '.#....#.', '..####..'], { '#': 'leaf:3' });
    s.panel(44, 7, 11, 11, 'gold').fill(46, 10, 7, 1, 'gold:3').fill(46, 12, 5, 1, 'gold:3').fill(46, 14, 6, 1, 'gold:3').ball(49, 7, 1.6, 1.6, 'red');
    s.each(5, 4, 54, 21, (i, j) => ((i + j > 72 && i + j < 75) || (i + j > 69 && i + j < 71) ? 'white:0' : undefined));
    s.panel(14, 26, 36, 4, 'steel').fill(18, 25, 7, 2, 'red:2').fill(18, 25, 2, 2, 'red:3').fill(27, 25, 7, 2, 'blue:2').fill(27, 25, 2, 2, 'blue:3').fill(39, 24, 8, 3, 'dark:2').fill(39, 24, 8, 1, 'dark:1');
  }),
  wal_pennant: piece(2, 1, (s) => {
    s.each(3, 3, 60, 26, (i, j) => {
      const half = 12.5 * (1 - i / 60);
      const off = Math.abs(j - 12.5 - Math.sin(i / 9) * 0.9);
      if (off > half) return undefined;
      if (i < 5) return i < 4 ? (j < 12 ? 'gold:1' : 'gold:2') : 'gold:3';
      if (off > half - 1.6) return 'cream:1';
      return j > 13 + Math.sin(i / 9) * 0.9 + half * 0.35 ? 'red:3' : 'red:2';
    });
    s.rows(12, 11, ['.####..###..#', '#.....#...#.#', '#.....#...#.#', '#..##.#...#.#', '#...#.#...#..', '.###...###..#'].map((r) => [...r].map((c) => c + c).join('')), { '#': 'cream:0' });
    s.fill(1, 6, 3, 2, 'steel:1').fill(1, 23, 3, 2, 'steel:1');
  }),
  wal_clock: piece(1, 1, (s) => {
    s.ball(15.5, 15.5, 14.4, 14.4, 'gold');
    s.each(1, 1, 30, 30, (i, j) => {
      const r = Math.hypot(i - 14.5, j - 14.5);
      return r < 11.6 ? (r > 10.7 ? 'gold:4' : r > 9.8 && i + j < 24 ? 'white:2' : 'white:1') : undefined;
    });
    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2;
      s.dot(15.5 + Math.sin(a) * 9, 15.5 - Math.cos(a) * 9, 'dark:3');
      if (h % 3 === 0) s.dot(15.5 + Math.sin(a) * 8, 15.5 - Math.cos(a) * 8, 'dark:3');
    }
    s.fill(15, 9, 2, 7, 'dark:3').fill(15, 15, 6, 2, 'dark:3');
    for (let i = 0; i < 8; i++) s.dot(15 - i * 0.75, 16 + i * 0.75, 'red:2');
    s.fill(15, 15, 2, 2, 'red:1');
    s.rows(8, 7, ['..##', '.#..', '#...'], { '#': 'white:0' });
  }),
  wal_string_lights: piece(2, 1, (s) => {
    const drop = (x: number): number => 2 + sag((x % 32) / 31, 11);
    for (let x = 0; x < 64; x++) s.dot(x, drop(x), 'dark:3').dot(x, drop(x) + 1, 'dark:4');
    ([[4, 'gold'], [12, 'pink'], [20, 'sky'], [28, 'leaf'], [36, 'gold'], [44, 'pink'], [52, 'sky'], [60, 'leaf']] as const).forEach(([x, name]) => {
      const y = drop(x) + 2;
      s.fill(x - 1, y, 3, 2, 'dark:2');
      s.ball(x, y + 6, 3.4, 4.6, name).dot(x - 1, y + 4, 'white:0').dot(x - 1, y + 5, 'white:0');
    });
  }, { at: [32, 16], reach: 60, color: '#ffcd55' }),
  wal_gig_poster: piece(1, 2, (s) => {
    s.fill(3, 3, 26, 56, 'violet:3');
    // A big low sun in stripes, over water.
    s.each(3, 3, 26, 56, (i, j) => {
      if (j < 9) return (i * 5 + j * 11) % 17 === 0 ? 'cream:1' : 'violet:4';
      const r = Math.hypot(i - 12.5, j - 20);
      if (j < 27 && r < 10.5) return j > 18 && (j - 18) % 3 === 0 ? 'violet:3' : j < 15 ? 'gold:1' : j < 19 ? 'orange:1' : j < 23 ? 'orange:2' : 'pink:2';
      if (j >= 27 && j < 33) return (i + j * 3) % 7 < 3 ? 'pink:2' : 'violet:4';
      if (j < 27) return j < 16 ? 'violet:4' : 'violet:3';
      return j < 34 ? 'cream:1' : 'violet:4';
    });
    s.each(3, 24, 26, 6, (i, j) => (j > 5 - Math.abs(((i + 3) % 13) - 6) * 0.8 ? 'dark:4' : undefined));
    s.text(7, 40, 'LOST', 'pink:1').text(4, 47, 'SOCKS', 'glow:1').fill(6, 54, 9, 1, 'sky:2').fill(17, 54, 8, 1, 'sky:2');
    s.fill(3, 3, 1, 56, 'violet:2').fill(28, 3, 1, 56, 'violet:4').fill(3, 58, 26, 1, 'violet:4');
    // Tape at the top, one corner coming away.
    s.fill(8, 1, 7, 4, 'cream:1').fill(8, 1, 7, 1, 'cream:0').fill(20, 1, 7, 4, 'cream:1').fill(20, 1, 7, 1, 'cream:0');
    s.each(23, 53, 6, 6, (i, j) => (i + j > 6 ? null : i + j > 4 ? 'cream:2' : undefined));
  }),
  wal_shelf: piece(2, 1, (s) => {
    s.fill(10, 28, 4, 3, 'dark:2').fill(50, 28, 4, 3, 'dark:2');
    s.each(0, 23, 64, 6, (i, j) => (j === 0 ? 'wood:0' : j < 3 ? (WOOD_GRAIN(i, j) ? 'wood:2' : 'wood:1') : WOOD_GRAIN(i, j) ? 'wood:4' : 'wood:3'));
    ([[4, 5, 14, 'red'], [9, 4, 17, 'gold'], [13, 6, 12, 'sky'], [19, 3, 15, 'leaf']] as const).forEach(([x, w, h, name]) => {
      s.panel(x, 23 - h, w, h, name).fill(x + w - 1, 23 - h, 1, h, K).fill(x, 23 - h + 3, w - 1, 1, `${name}:4`).fill(x, 23 - 4, w - 1, 1, `${name}:4`);
    });
    s.panel(32, 14, 9, 9, 'orange').fill(31, 12, 11, 3, 'orange:1').fill(31, 14, 11, 1, 'orange:3');
    s.fill(34, 9, 5, 4, 'leaf:3').ball(33, 8, 3.4, 4, 'leaf').ball(40, 7, 3.4, 4.4, 'lime').ball(36.5, 5, 3.6, 4.6, 'leaf');
    s.panel(48, 10, 13, 13, 'cream').fill(50, 12, 9, 9, 'sky:2').fill(50, 17, 9, 4, 'leaf:2').ball(56, 14, 1.4, 1.4, 'gold').line(49, 11, 11, 11);
  }),
  wal_door_mirror: piece(1, 2, (s) => {
    s.panel(4, 1, 24, 60, 'gold').panel(5, 2, 22, 58, 'gold').line(7, 4, 18, 54);
    s.each(8, 5, 16, 52, (i, j) => {
      const d = i + j * 0.6;
      if ((d > 13 && d < 17) || (d > 19 && d < 20.5) || (d > 30 && d < 32)) return 'white:0';
      return d < 12 ? 'sky:1' : d < 26 ? 'sky:2' : j > 40 ? 'sky:3' : 'sky:2';
    });
    s.panel(18, 9, 8, 8, 'pink').fill(20, 12, 4, 1, 'pink:4').fill(20, 14, 3, 1, 'pink:4');
  }),
  wal_open_sign: piece(2, 1, (s) => {
    s.panel(1, 2, 62, 26, 'dark').fill(3, 4, 58, 22, 'dark:4').fill(14, 0, 2, 3, 'steel:2').fill(48, 0, 2, 3, 'steel:2');
    // A tube is bright down its middle, and the board behind it takes the color.
    const tube = (x: number, y: number, rows: readonly string[], name: string): void => {
      const lit = rows.flatMap((row, j) => [...row].flatMap((c, i) => (c === '#' ? [[x + i * 2, y + j * 2] as const] : [])));
      for (const [i, j] of lit) s.fill(i - 1, j - 1, 4, 4, `${name}:4`);
      for (const [i, j] of lit) s.fill(i, j, 2, 2, `${name}:1`);
      for (const [i, j] of lit) s.dot(i, j, `${name}:0`);
    };
    tube(7, 8, ['#...##..###.###', '#..#..#..#..#..', '#..####..#..##.', '#..#..#..#..#..', '##.#..#..#..###'], 'pink');
    tube(43, 7, ['...###.', '.###...', '.##....', '###....', '.###..#', '..####.'], 'sky');
    s.fill(7, 21, 30, 1, 'gold:1').fill(7, 22, 30, 1, 'gold:4');
  }, { at: [32, 15], reach: 52, color: '#ff96bf' }),
  wal_calendar: piece(1, 1, (s) => {
    s.panel(3, 4, 26, 26, 'white').fill(4, 5, 24, 7, 'red:2').fill(4, 5, 24, 1, 'red:0').fill(4, 11, 24, 1, 'red:3');
    for (let i = 0; i < 6; i++) s.fill(6 + i * 4, 2, 1, 5, 'steel:2').dot(6 + i * 4, 2, 'steel:0');
    s.fill(8, 8, 9, 1, 'white:0').fill(8, 9, 6, 1, 'white:0');
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 6; i++) {
        const day = j * 6 + i;
        const [x, y] = [6 + i * 4, 14 + j * 4];
        if (day < 9) s.dot(x, y, 'red:2').dot(x + 1, y + 1, 'red:2').dot(x + 1, y, 'white:2').dot(x, y + 1, 'white:2');
        else s.fill(x, y, 2, 2, day === 15 ? 'blue:2' : 'white:3');
      }
    }
    s.line(17, 21, 5, 5).each(17, 21, 5, 5, (i, j) => (i === 0 || j === 0 || i === 4 || j === 4 ? 'gold:2' : undefined));
  }),
  wal_tapestry: piece(2, 2, (s) => {
    s.fill(0, 1, 64, 3, 'wood:1').fill(0, 1, 64, 1, 'wood:0').fill(0, 3, 64, 1, 'wood:3');
    const bands = ['violet:4', 'violet:3', 'violet:2', 'pink:3', 'pink:2', 'orange:2', 'orange:1', 'gold:2'] as const;
    s.each(3, 4, 58, 50, (i, j) => {
      const r = Math.hypot(i - 29, j - 27);
      const back = 33 - 7 * Math.abs(Math.sin(i / 11 + 0.5)) - 2 * Math.sin(i / 3.1);
      const front = 42 - 6 * Math.abs(Math.sin(i / 8.5 + 2));
      if (j > front) return 'dark:4';
      if (j > back) return 'violet:4';
      if (r < 11) return r < 9 ? (j < 24 ? 'glow:1' : 'glow:2') : 'gold:1';
      const at = j / 5 + ((i + j) % 2 === 0 ? 0.25 : -0.25);
      if (j < 14 && (i * 13 + j * 29) % 61 === 0) return 'cream:0';
      return bands[Math.max(0, Math.min(bands.length - 1, Math.floor(at)))];
    });
    s.fill(3, 53, 58, 2, 'gold:2').fill(3, 53, 58, 1, 'gold:1');
    for (let i = 0; i < 15; i++) s.fill(4 + i * 4, 55, 2, 5 + ((i * 5) % 3), 'cream:2').fill(4 + i * 4, 55, 1, 5 + ((i * 5) % 3), 'cream:1');
  }),
  wal_party_bunting: piece(2, 1, (s) => {
    const drop = (x: number): number => 2 + sag(x / 63, 6);
    ['red', 'gold', 'sky', 'pink', 'leaf', 'violet'].forEach((name, n) => {
      const x = 2 + n * 10;
      s.each(x, 0, 10, 32, (i, j) => {
        const from = drop(x + i) + 1;
        const down = j - from;
        if (down < 0 || down > 17) return undefined;
        const half = 4.6 * (1 - down / 18);
        const off = i - 4.5;
        return Math.abs(off) > half ? undefined : (`${name}:${off < -half + 1.2 ? 1 : off > half - 1.4 ? 3 : down < 2 ? 3 : 2}` as Ink);
      });
      s.ball(x + 4.5, drop(x + 4) + 6, 1.5, 1.5, 'cream');
    });
    for (let x = 0; x < 64; x++) s.dot(x, drop(x), 'cream:1').dot(x, drop(x) + 1, 'cream:3');
  }),
  wal_party_flake: piece(1, 1, (s) => {
    for (let arm = 0; arm < 6; arm++) {
      const a = (arm / 6) * Math.PI * 2;
      const at = (r: number, side: number): readonly [number, number] => [15.5 + Math.sin(a) * r + Math.cos(a) * side, 15.5 - Math.cos(a) * r + Math.sin(a) * side];
      for (let r = 0; r < 14.5; r += 0.4) for (const side of [-1, -0.4, 0.4, 1]) s.dot(...at(r, side), side < 0 ? 'white:1' : 'ice:2');
      for (const [from, long] of [[6, 5], [10, 3.6]] as const) {
        for (let k = 0; k < long; k += 0.4) for (const turn of [-1, 1]) for (const w of [0, 0.9]) s.dot(...at(from + k * 0.8 + w, turn * k), turn < 0 ? 'white:1' : 'ice:2');
      }
    }
    s.ball(15.5, 15.5, 4.2, 4.2, 'ice').ball(15.5, 15.5, 1.8, 1.8, 'sky');
  }),
  wal_party_lights: piece(2, 1, (s) => {
    const drop = (x: number): number => 1 + sag(x / 63, 7);
    for (let x = 0; x < 64; x++) s.dot(x, drop(x), 'dark:3').dot(x, drop(x) + 1, 'dark:4');
    ['gold', 'pink', 'sky', 'leaf', 'orange', 'violet'].forEach((name, i) => {
      const x = 5.5 + i * 10.6;
      const y = drop(Math.round(x)) + 2;
      s.fill(Math.round(x) - 1, y, 3, 2, 'dark:2');
      s.ball(x, y + 8, 4.8, 6, name);
      for (const j of [5, 8, 11]) for (let k = -4; k <= 4; k++) if ((k / 4.8) ** 2 + ((j - 8) / 6) ** 2 < 0.86) s.dot(x + k, y + j, `${name}:3`);
      s.fill(Math.round(x) - 1, y + 14, 3, 2, 'gold:2');
    });
  }, { at: [32, 16], reach: 52, color: '#ffcd55' }),
} as const satisfies Readonly<Record<string, art.PixelArt>>;
