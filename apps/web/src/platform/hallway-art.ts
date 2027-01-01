// apps/web — the hallway under your room (docs/ROOM.md §13): one storey of the building, cut away on the
// two faces that are in view, and the things on its walls that open the rest of Afterclass. Drawn by rule
// at the room's own fineness, two cells to one of the room, lit from the upper left like the furniture.
// The iPhone app draws the same cells: hallway-art.test.ts writes them out for it.
import type { art as Art } from '@quad/core';
import type { PlaceId } from './room-doors';

const INK = '#0b0d1c';
const WOOD = ['#efb877', '#d1925a', '#ab6737', '#7c4425', '#4e2817'] as const;
const STEEL = ['#f2f6ff', '#c3cde6', '#8d9ac4', '#5d6797', '#3a406f'] as const;
const GOLD = ['#fff6bd', '#ffd635', '#f0a51e', '#b56a14', '#6e3b12'] as const;
const GLASS = ['#e9fbff', '#a9e6f5', '#63bfe0', '#3580b4', '#234f86'] as const;
/** The hallway itself: plaster over a painted band, a rail between them, checked tiles. */
const PLASTER = ['#fff3d0', '#f8e3b4', '#e9cc94', '#cfa96f'] as const;
const BAND = ['#3fb8a5', '#2a9487', '#1e7470', '#175657'] as const;
const TILES = ['#f4ecd8', '#c8553d', '#dcd0b6', '#a33f2f'] as const;

/** The storey's height in cells of the room, as its walls are. */
export const HALL_H = 48;
/** Cells of the drawing to one of the room. */
const FINE = 2;

type Cells = (string | null)[][];
const blank = (w: number, h: number): Cells => Array.from({ length: h }, () => Array<string | null>(w).fill(null));
class Brush {
  readonly cells: Cells;
  constructor(readonly w: number, readonly h: number) {
    this.cells = blank(w, h);
  }
  dot(x: number, y: number, ink: string): void {
    const row = this.cells[Math.round(y)];
    if (row && x >= 0 && x < row.length) row[Math.round(x)] = ink;
  }
  box(x: number, y: number, w: number, h: number, ink: string): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, ink);
  }
  /** A raised sheet: lit along its top and left, in shade along its bottom and right. */
  sheet(x: number, y: number, w: number, h: number, [lit, face, shade]: readonly [string, string, string]): void {
    this.box(x, y, w, h, face);
    this.box(x, y, w, 1, lit);
    this.box(x, y, 1, h, lit);
    this.box(x, y + h - 1, w, 1, shade);
    this.box(x + w - 1, y, 1, h, shade);
  }
  /** Rows of a small drawing: a letter is an ink in `inks`, anything else is clear. */
  stamp(x: number, y: number, rows: readonly string[], inks: Readonly<Record<string, string>>): void {
    rows.forEach((row, j) => [...row].forEach((ch, i) => inks[ch] && this.dot(x + i, y + j, inks[ch])));
  }
  /** One line of ink round all that is drawn. */
  outline(): this {
    const edge: [number, number][] = [];
    this.cells.forEach((row, y) =>
      row.forEach((c, x) => {
        if (c === null && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => (this.cells[y + j!]?.[x + i!] ?? null) !== null)) edge.push([x, y]);
      }),
    );
    for (const [x, y] of edge) this.dot(x, y, INK);
    return this;
  }
  art(): Art.PixelArt {
    const palette = [...new Set(this.cells.flat().filter((c): c is string => c !== null))];
    return { type: 'pixels', fine: FINE, palette, rows: this.cells.map((row) => row.map((c) => (c === null ? '.' : palette.indexOf(c).toString(36))).join('')) };
  }
}

/** A wall of the hallway, `width` cells of the room along. */
export function wallArt(width: number): Art.PixelArt {
  const w = width * FINE;
  const b = new Brush(w, HALL_H * FINE);
  const rail = 54;
  const floor = 84;
  b.box(0, 0, w, rail, PLASTER[1]);
  b.box(0, rail, w, floor - rail, BAND[1]);
  // The ceiling's edge, its shadow, and the long lamps under it that light the wall in pools.
  b.box(0, 0, w, 3, INK);
  b.box(0, 3, w, 3, PLASTER[3]);
  b.box(0, 6, w, 1, PLASTER[2]);
  for (let x = 20; x < w; x += 64) {
    for (let y = 7; y < rail; y++) {
      const half = 12 + (y - 7) * 0.45;
      for (let i = Math.ceil(x - half); i <= x + half; i++) if (y < 30 || (i + y) % 2 === 0) b.dot(i, y, PLASTER[0]);
    }
    b.box(x - 12, 3, 24, 3, '#ffffff');
    b.box(x - 12, 6, 24, 1, GOLD[0]);
  }
  // The painted band, in blocks, with the rail over it.
  b.box(0, rail, w, 1, BAND[3]);
  b.box(0, rail - 3, w, 1, WOOD[0]);
  b.box(0, rail - 2, w, 1, WOOD[1]);
  b.box(0, rail - 1, w, 1, WOOD[3]);
  for (let y = rail + 1, row = 0; y < floor - 4; y += 9, row++) {
    b.box(0, y, w, 1, BAND[0]);
    b.box(0, y + 8, w, 1, BAND[2]);
    for (let x = row % 2 === 0 ? 0 : 11; x < w; x += 22) b.box(x, y, 1, 9, BAND[2]);
  }
  b.box(0, floor - 4, w, 4, BAND[3]);
  b.box(0, floor - 4, w, 1, BAND[2]);
  // The floor, in checks, running out under the wall's foot.
  for (let y = floor; y < HALL_H * FINE - 3; y++) {
    for (let x = 0; x < w; x++) {
      const odd = (Math.floor((x + (y - floor)) / 10) + Math.floor((y - floor) / 5)) % 2;
      b.dot(x, y, y === floor ? TILES[odd + 2]! : TILES[odd]!);
    }
  }
  b.box(0, HALL_H * FINE - 3, w, 3, INK);
  return b.art();
}

/** Ten shapes of five by five or so, for what is pinned, sold or won. */
const STAR = ['..y..', '.yyy.', 'yyyyy', '.yyy.', '.y.y.'];
const FLAG = ['oooo.', 'ooooo', 'oooo.', 'o....', 'o....'];
const CUP = ['yyyyyyy', 'oyyyyyo', '.yyyyy.', '..yyy..', '...y...', '...y...', '.ooooo.'];

/** The notice board: paper of every color, one corner of each lifting. */
function boardArt(): Brush {
  const b = new Brush(62, 46);
  b.sheet(1, 1, 60, 44, [WOOD[0], WOOD[1], WOOD[3]]);
  b.box(4, 4, 54, 38, WOOD[4]);
  for (let y = 5; y < 42; y++) for (let x = 5; x < 58; x++) {
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    const s = n - Math.floor(n);
    b.dot(x, y, s > 0.93 ? '#a06a3a' : s < 0.06 ? '#e8bf8c' : '#d2a06a');
  }
  const paper = (x: number, y: number, w: number, h: number, ink: string, lit: string, pin: string): void => {
    b.box(x + 1, y + 2, w, h, '#8a5a30');
    b.box(x, y, w, h, ink);
    b.box(x, y, w, 1, lit);
    b.dot(x + w - 1, y + h - 1, '#8a5a30');
    b.box(x + Math.floor(w / 2) - 1, y - 1, 2, 2, pin);
  };
  paper(8, 8, 15, 20, '#f7f4ea', '#ffffff', '#d00f36');
  b.box(10, 11, 11, 7, '#ff7a1a');
  b.stamp(13, 12, FLAG, { o: '#fff3c4' });
  for (const [y, w] of [[21, 11], [23, 8], [25, 10]] as const) b.box(10, y, w, 1, '#8d9ac4');
  paper(26, 7, 13, 13, '#51e9f4', '#c2fbff', '#2743ff');
  b.stamp(30, 11, STAR, { y: '#0b0d1c' });
  paper(42, 9, 13, 17, '#ff4d8f', '#ffb3cf', '#ffd635');
  b.box(44, 13, 9, 1, '#7f2b62');
  b.box(44, 16, 7, 1, '#7f2b62');
  b.box(44, 19, 9, 3, '#ffe6ef');
  paper(25, 24, 18, 14, '#ffd635', '#fff6bd', '#d00f36');
  b.stamp(28, 27, ['.....k......', '.....kk.....', 'kkkkkkkk....', 'kkkkkkkk....', '.....kk.....', '.....k......'], { k: '#4e2817' });
  b.box(28, 35, 12, 1, '#b56a14');
  paper(9, 31, 12, 9, '#b6f03c', '#e9ffae', '#2743ff');
  b.box(11, 34, 8, 1, '#237f52');
  b.box(11, 36, 5, 1, '#237f52');
  paper(46, 29, 10, 11, '#c77dff', '#eccfff', '#ffd635');
  return b.outline();
}

/** The vending machine: the shop, lit from inside, a row of everything it has. */
function shopArt(): Brush {
  const b = new Brush(46, 76);
  b.sheet(1, 1, 44, 71, ['#ff8a8a', '#e0344c', '#8f1638']);
  b.box(40, 2, 4, 69, '#b3203f');
  b.box(3, 72, 6, 3, '#3a406f');
  b.box(37, 72, 6, 3, '#3a406f');
  // Its sign: a ticket.
  b.sheet(4, 4, 34, 11, [GOLD[0], GOLD[1], GOLD[2]]);
  b.stamp(12, 6, ['#################', '#################', '.###.###.###.###.', '.###.###.###.###.', '.###.###.###.###.', '#################', '#################'], { '#': INK });
  // The window, three shelves.
  b.box(4, 18, 28, 36, INK);
  b.box(5, 19, 26, 34, '#232a6b');
  b.box(5, 19, 26, 2, '#8ff5ff');
  b.box(5, 21, 26, 1, '#4b6bd6');
  const goods = ['#ffd635', '#51e9f4', '#ff4d8f', '#b6f03c', '#ff7a1a', '#c77dff', '#f7f4ea', '#3ddc84', '#ffb3cf'];
  for (let row = 0; row < 3; row++) {
    const y = 23 + row * 10;
    for (let i = 0; i < 3; i++) {
      const ink = goods[row * 3 + i]!;
      const x = 7 + i * 8;
      if (row === 0) b.stamp(x, y, ['.###.', '#####', '#####', '#####', '#####', '#####', '.###.'], { '#': ink });
      else if (row === 1) b.stamp(x, y, ['..#..', '..#..', '#####', '#####', '#####', '#####', '#####'], { '#': ink });
      else b.stamp(x, y, ['#####', '#####', '.###.', '.###.', '.###.', '#####', '#####'], { '#': ink });
      b.box(x, y + 1, 1, 4, '#ffffff');
    }
    b.box(5, y + 7, 26, 1, STEEL[2]);
    b.box(5, y + 8, 26, 1, STEEL[4]);
  }
  for (const [x, y] of [[26, 22], [25, 23], [24, 24], [23, 25], [28, 23], [27, 24], [26, 25]] as const) b.dot(x, y, '#e9fbff');
  // The keys, the coin slot, the drawer.
  b.sheet(33, 20, 6, 15, [STEEL[1], STEEL[3], STEEL[4]]);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) b.box(34 + i * 2, 22 + j * 3, 1, 2, j === 0 ? '#8ff5ff' : STEEL[0]);
  b.box(34, 38, 4, 6, STEEL[2]);
  b.box(36, 39, 1, 4, INK);
  b.box(6, 58, 24, 9, INK);
  b.box(7, 59, 22, 7, STEEL[4]);
  b.box(7, 59, 22, 2, STEEL[3]);
  b.sheet(12, 62, 12, 3, [STEEL[1], STEEL[2], STEEL[3]]);
  return b.outline();
}

/** Four lockers, one open on a jacket and a pair of shoes. */
function lockersArt(): Brush {
  const b = new Brush(62, 74);
  b.sheet(1, 1, 60, 69, ['#8fb6ff', '#3f6bea', '#1f3796']);
  b.box(1, 70, 60, 3, '#1b2250');
  for (let i = 0; i < 4; i++) {
    const x = 3 + i * 14 + (i > 1 ? 1 : 0);
    if (i === 2) {
      b.box(x, 4, 14, 64, INK);
      b.box(x + 1, 5, 12, 62, '#141838');
      b.box(x + 1, 14, 12, 1, STEEL[3]);
      b.stamp(x + 3, 7, ['.####.', '######', '######', 'kkkkkk', '######', '######'], { '#': '#ffd635', k: '#d00f36' });
      b.box(x + 6, 15, 1, 4, STEEL[1]);
      b.stamp(x + 1, 18, ['....rr.rr...', '..rrrrrrrr..', '.rrrrwwrrrr.', '.rrrrwwrrrr.', '.rrrrwwrrrr.', '.rr.rwwr.rr.', '.rr.rwwr.rr.', '.rr.rwwr.rr.', '.ww.rwwr.ww.', '....rwwr....', '....rwwr....', '....kkkk....'].flatMap((r) => [r, r]), { r: '#ff4d8f', w: '#f7f4ea', k: '#7f2b62' });
      b.stamp(x + 2, 60, ['.ww...ww.', '.www..www', 'wwww.wwww', 'kkkk.kkkk'], { w: '#f7f4ea', k: '#ff7a1a' });
      b.box(x + 1, 65, 12, 2, '#232a63');
      continue;
    }
    b.sheet(x, 4, 13, 64, ['#7ea6ff', '#4a78f2', '#2747bd']);
    for (let v = 0; v < 4; v++) {
      b.box(x + 3, 9 + v * 3, 7, 1, '#1f3796');
      b.box(x + 3, 10 + v * 3, 7, 1, '#7ea6ff');
    }
    b.box(x + 9, 34, 2, 7, STEEL[1]);
    b.box(x + 9, 40, 2, 1, STEEL[3]);
    for (let v = 0; v < 2; v++) b.box(x + 3, 58 + v * 3, 7, 1, '#1f3796');
  }
  // Somebody has been by with stickers.
  b.stamp(5, 26, STAR, { y: '#ffd635' });
  b.stamp(20, 46, ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'], { '#': '#ff4d8f' });
  b.stamp(48, 24, ['.###.', '##k##', '#k#k#', '##k##', '.###.'], { '#': '#b6f03c', k: '#154f40' });
  return b.outline();
}

/** The trophy case: glass, two shelves, cups and medals. */
function trophiesArt(): Brush {
  const b = new Brush(64, 74);
  b.sheet(1, 1, 62, 69, [WOOD[1], WOOD[2], WOOD[4]]);
  b.box(3, 70, 6, 3, WOOD[4]);
  b.box(55, 70, 6, 3, WOOD[4]);
  b.sheet(1, 1, 62, 6, [WOOD[0], WOOD[1], WOOD[3]]);
  b.box(4, 8, 56, 44, INK);
  b.box(5, 9, 54, 42, '#2b2560');
  b.box(5, 9, 54, 1, GOLD[0]);
  for (let y = 10; y < 18; y++) for (let x = 5; x < 59; x++) if ((x + y) % 2 === 0) b.dot(x, y, '#473c8f');
  b.box(5, 30, 54, 2, GLASS[1]);
  b.box(5, 32, 54, 1, GLASS[4]);
  const gold = { y: GOLD[1], o: GOLD[2] };
  const big = ['.yyyyyyyyyyy.', 'oyyyyyyyyyyyo', 'o.yyyyyyyyy.o', 'o.yyyyyyyyy.o', '.oyyyyyyyyyo.', '..yyyyyyyyy..', '...yyyyyyy...', '....yyyyy....', '.....yyy.....', '......y......', '......y......', '....ooooo....', '...kkkkkkk...', '...kkkkkkk...'];
  b.stamp(25, 16, big, { ...gold, k: WOOD[4] });
  b.box(28, 18, 1, 4, GOLD[0]);
  b.stamp(10, 22, CUP, { y: STEEL[1], o: STEEL[2] });
  b.box(11, 29, 5, 1, WOOD[4]);
  b.stamp(46, 22, CUP, { y: '#efa06a', o: '#b5652e' });
  b.box(47, 29, 5, 1, WOOD[4]);
  // Below: three medals and a ball.
  for (const [x, band, face] of [[9, '#ff4d8f', GOLD[1]], [20, '#51e9f4', STEEL[1]], [31, '#b6f03c', '#efa06a']] as const) {
    b.stamp(x, 34, ['#...#', '#...#', '.#.#.', '.#.#.', '..#..'], { '#': band });
    b.stamp(x - 1, 39, ['..###..', '.#####.', '#######', '#######', '#######', '.#####.', '..###..'], { '#': face });
    b.stamp(x + 1, 41, ['.k.', 'kkk', '.k.'], { k: '#6e3b12' });
  }
  b.stamp(43, 37, ['...#####...', '..#######..', '.#########.', '###########', '###########', '###########', '###########', '###########', '.#########.', '..#######..', '...#####...'].slice(0, 13), { '#': '#c77dff' });
  b.stamp(45, 40, ['ww.....', 'w......', '...kkk.', '....k..'], { w: '#eccfff', k: '#5c308a' });
  // The light across the glass.
  for (let y = 10; y < 50; y++) for (const at of [0, 1, 4]) if (y < 29 || y > 33) b.dot(56 - at - Math.floor(y / 3), y, '#9fc7ef');
  // The plate on the front, and its doors.
  b.sheet(6, 54, 25, 14, [WOOD[1], WOOD[2], WOOD[3]]);
  b.sheet(33, 54, 25, 14, [WOOD[1], WOOD[2], WOOD[3]]);
  b.box(27, 59, 2, 4, GOLD[1]);
  b.box(35, 59, 2, 4, GOLD[1]);
  return b.outline();
}

/** The stairwell door, its window lit, the sign over it, and somebody on the other side. */
function stairsArt(): Brush {
  const b = new Brush(50, 78);
  // The sign.
  b.sheet(12, 1, 26, 10, ['#9dffc4', '#19b86a', '#0d6b45']);
  b.stamp(15, 3, ['..ww................', '..ww......w.........', '.wwww.....ww........', 'w.ww.wwwwwwww.......', '..www.....ww........', '.w..w.....w.........'], { w: '#ffffff' });
  // The frame and the two leaves.
  b.sheet(1, 13, 48, 64, [STEEL[1], STEEL[2], STEEL[3]]);
  b.box(5, 17, 40, 60, INK);
  for (const x of [6, 26]) {
    b.sheet(x, 18, 18, 59, ['#ffb27a', '#f0743a', '#a8431c']);
    b.box(x + 4, 23, 10, 24, INK);
    b.box(x + 5, 24, 8, 22, '#ffe9a8');
    b.box(x + 5, 40, 8, 6, '#ffc857');
    b.box(x + 1, 66, 16, 9, STEEL[2]);
    b.box(x + 1, 66, 16, 1, STEEL[0]);
  }
  b.box(25, 18, 1, 59, INK);
  b.box(20, 52, 3, 8, STEEL[1]);
  b.box(20, 59, 3, 1, STEEL[3]);
  b.box(27, 52, 3, 8, STEEL[1]);
  b.box(27, 59, 3, 1, STEEL[3]);
  // The stairs going up behind the glass, and a friend coming down them.
  for (let i = 0; i < 4; i++) b.box(31 + i * 2, 44 - i * 4, 8 - i * 2, 1, '#c9892a');
  b.stamp(12, 30, ['.hhhhh.', 'hhhhhhh', 'hsssssh', 'hsksksh', 'hsssssh', '.sssss.', 'ttttttt', 'ttttttt', 'ttttttt', 'ttttttt'], { h: '#34203a', s: '#d08a5b', k: INK, t: '#2743ff' });
  b.box(10, 24, 1, 22, INK);
  b.box(11, 24, 1, 3, '#ffffff');
  b.box(31, 24, 1, 3, '#ffffff');
  return b.outline();
}

/** The mailboxes: brass doors, one with a letter sticking out. */
function mailArt(): Brush {
  const b = new Brush(50, 42);
  b.sheet(1, 1, 48, 38, [GOLD[0], GOLD[2], GOLD[4]]);
  b.box(1, 39, 48, 2, GOLD[4]);
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 4; i++) {
      const x = 3 + i * 11;
      const y = 3 + j * 12;
      b.sheet(x, y, 10, 11, ['#ffe98a', GOLD[1], GOLD[3]]);
      b.box(x + 2, y + 2, 6, 3, INK);
      b.box(x + 3, y + 3, 4, 1, '#473c8f');
      b.box(x + 4, y + 7, 2, 2, GOLD[4]);
    }
  }
  // The letter.
  b.box(14, 16, 14, 9, INK);
  b.box(15, 17, 12, 7, '#ffffff');
  b.stamp(15, 17, ['b..........b', '.b........b.', '..b......b..', '...b....b...', '....brrb....', '.....rr.....'], { b: STEEL[2], r: '#d00f36' });
  return b.outline();
}

/** The wall calendar: a month of boxes, the days crossed off, today ringed. */
function calendarArt(): Brush {
  const b = new Brush(40, 38);
  b.box(3, 5, 35, 31, '#a8843f');
  b.sheet(1, 3, 36, 32, ['#ffffff', '#f7f4ea', '#c9c2b0']);
  b.box(1, 3, 36, 8, '#d00f36');
  b.box(1, 3, 36, 1, '#ff7a8a');
  for (const x of [8, 18, 28]) {
    b.box(x, 1, 2, 5, STEEL[2]);
    b.dot(x, 1, STEEL[0]);
  }
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 6; i++) {
      const x = 4 + i * 5;
      const y = 13 + j * 5;
      const day = j * 6 + i;
      b.box(x, y, 4, 4, day < 14 ? '#ffd9a0' : '#e4ddca');
      if (day < 14) b.stamp(x, y, ['r..r', '.rr.', '.rr.', 'r..r'], { r: '#f0743a' });
      if (day === 14) b.stamp(x - 1, y - 1, ['.rrrr.', 'r....r', 'r.gg.r', 'r.gg.r', 'r....r', '.rrrr.'], { r: '#d00f36', g: '#19b86a' });
    }
  }
  return b.outline();
}

/** The crew's banner, hung from a rod. */
function crewArt(): Brush {
  const b = new Brush(38, 74);
  b.box(1, 3, 36, 3, GOLD[2]);
  b.box(1, 3, 36, 1, GOLD[0]);
  b.box(1, 1, 3, 7, GOLD[1]);
  b.box(34, 1, 3, 7, GOLD[1]);
  for (let y = 6; y < 70; y++) {
    const cut = Math.max(0, y - 56);
    for (let x = 4; x < 34; x++) {
      if (y >= 56 && Math.abs(x - 18.5) < cut) continue;
      const fold = Math.sin((x + y * 0.12) / 3.4);
      b.dot(x, y, fold > 0.75 ? '#34cdb8' : fold < -0.72 ? '#0a6f68' : '#0fa697');
    }
  }
  b.box(4, 6, 30, 1, '#0a6f68');
  for (const y of [14, 48]) b.box(4, y, 30, 2, GOLD[1]);
  // Two paddles, crossed, over a star.
  for (let i = 0; i < 20; i++) {
    b.box(9 + i, 42 - i, 2, 2, WOOD[1]);
    b.box(27 - i, 42 - i, 2, 2, WOOD[2]);
  }
  for (const x of [25, 8]) b.stamp(x, 19, ['.####.', '######', '######', '######', '######', '.####.'], { '#': '#f7f4ea' });
  b.stamp(14, 36, ['....y....', '...yyy...', 'yyyyyyyyy', '.yyyyyyy.', '..yyyyy..', '.yyy.yyy.', '.y.....y.'], { y: GOLD[1] });
  return b.outline();
}

/** A rubber plant in a pot, where the wall is longer. */
export function plantArt(): Art.PixelArt {
  const b = new Brush(34, 60);
  b.sheet(9, 42, 16, 16, ['#ffb27a', '#d9663a', '#8f3a1c']);
  b.sheet(7, 40, 20, 5, ['#ffb27a', '#e0783f', '#a8431c']);
  b.box(16, 14, 2, 26, '#4e2817');
  const leaf = (x: number, y: number, way: 1 | -1): void => b.stamp(way === 1 ? x : x - 11, y, way === 1 ? ['.....ggggg..', '..gggglllgg.', 'ggglllllggg.', 'ggggggggdd..', '..ddddddd...'] : ['..ggggg.....', '.gglllgggg..', '.ggglllllggg', '..ddgggggggg', '...ddddddd..'], { g: '#3fb35a', l: '#86dd58', d: '#1d7048' });
  for (const [x, y, way] of [[18, 8, 1], [15, 12, -1], [18, 18, 1], [15, 23, -1], [18, 29, 1], [15, 33, -1]] as const) leaf(x, y, way);
  b.stamp(13, 2, ['...gg...', '..glgg..', '..glgg..', '.ggllgg.', '.ggllgd.', '..gggd..', '...gd...'], { g: '#3fb35a', l: '#b6f03c', d: '#1d7048' });
  return b.outline().art();
}

/** Which wall a thing is on: the long one, or the short one round the corner. */
export type Side = 'long' | 'short';

/** A thing of the hallway: where it is on its wall, in cells of the room from the wall's left end, and its drawing. */
export interface Fixture {
  readonly place: PlaceId;
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly art: Art.PixelArt;
}

const fixture = (place: PlaceId, side: Side, x: number, y: number, b: Brush): Fixture => ({ place, side, x, y, w: b.w / FINE, h: b.h / FINE, art: b.art() });

/** Everything in the hallway, left to right as it is seen. What stands on the floor ends a cell or two over its front edge. */
export const FIXTURES: readonly Fixture[] = [
  fixture('board', 'long', 3, 9, boardArt()),
  fixture('shop', 'long', 38, 7, shopArt()),
  fixture('lockers', 'long', 64, 7, lockersArt()),
  fixture('trophies', 'long', 96, 7, trophiesArt()),
  fixture('stairs', 'short', 3, 5, stairsArt()),
  fixture('calendar', 'short', 32, 5, calendarArt()),
  fixture('mail', 'short', 30, 26, mailArt()),
  fixture('crew', 'short', 58, 5, crewArt()),
];
