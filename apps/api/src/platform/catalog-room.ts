// apps/api — the room's shelf (docs/ROOM.md §3): furniture, wall pieces, floors and wallpapers.
//
// Like the rest of the catalog this is data our one renderer draws. The room is seen corner-on, so
// furniture is built from boxes and drawn on that angle (`iso.ts`), an ink line round it and the light
// from the top left, so any two pieces sit together. A wall piece is drawn flat on a tile of 16 cells
// (`piece`) and the room leans it onto the wall. Both end as the same palette-indexed rows.
import type { art } from '@quad/core';
import type { CatalogItem } from '@quad/db';
import { iso, type Shades } from './iso.js';

const K = '#0b0d1c'; // ink
const C = {
  k: K,
  d: '#1e2456', // dusk
  s: '#4a4f80', // slate
  t: '#8a8fb5', // steel
  f: '#cfcbe0', // fog
  w: '#f7f4ea', // paper
  c: '#fff3a6', // cream
  y: '#ffd635', // yellow
  g: '#e89a14', // gold
  o: '#ff7a1a', // orange
  u: '#c9480f', // rust
  n: '#a85a2e', // brown
  m: '#6b3a1e', // walnut
  r: '#f0384c', // red
  p: '#ff4d8f', // pink
  q: '#ff9cc0', // rose
  v: '#c77dff', // violet
  x: '#8a45d6', // grape
  b: '#2743ff', // blue
  e: '#7f9bff', // sky
  a: '#51e9f4', // cyan
  i: '#5fe0cf', // mint
  z: '#0fa697', // teal
  l: '#3ddc84', // green
  h: '#b6f03c', // lime
  j: '#6fb81f', // moss
} as const;
type Ink = keyof typeof C;

/** A drawing surface: strokes paint letters of `C` into a grid, later strokes over earlier ones. */
class Sheet {
  private readonly cells: string[][];
  constructor(readonly w: number, readonly h: number) {
    this.cells = Array.from({ length: h }, () => Array.from({ length: w }, () => '.'));
  }
  /** One cell. Off the sheet is ignored. */
  dot(x: number, y: number, ink: Ink | '.'): this {
    const row = this.cells[y];
    if (row && x >= 0 && x < this.w) row[x] = ink;
    return this;
  }
  /** A filled rectangle. */
  fill(x: number, y: number, w: number, h: number, ink: Ink | '.'): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, ink);
    return this;
  }
  /** A filled rectangle with an ink outline, a lit top and left edge and a shaded bottom and right. */
  box(x: number, y: number, w: number, h: number, ink: Ink, lit?: Ink, shade?: Ink): this {
    this.fill(x, y, w, h, 'k').fill(x + 1, y + 1, w - 2, h - 2, ink);
    if (shade && w > 3 && h > 3) this.fill(x + 1, y + h - 2, w - 2, 1, shade).fill(x + w - 2, y + 1, 1, h - 2, shade);
    if (lit && w > 3 && h > 3) this.fill(x + 1, y + 1, w - 3, 1, lit).fill(x + 1, y + 1, 1, h - 3, lit);
    return this;
  }
  /** Rows typed by hand, laid at a spot: a letter paints, a space leaves what is there. */
  rows(x: number, y: number, rows: readonly string[]): this {
    rows.forEach((row, j) => Array.from(row).forEach((ch, i) => (ch === ' ' ? this : this.dot(x + i, y + j, ch as Ink | '.'))));
    return this;
  }
  art(): art.PixelArt {
    const used = [...new Set(this.cells.flat().filter((ch) => ch !== '.'))];
    return {
      type: 'pixels',
      palette: used.map((ch) => C[ch as Ink]),
      rows: this.cells.map((row) => row.map((ch) => (ch === '.' ? '.' : used.indexOf(ch).toString(36))).join('')),
    };
  }
}

const piece = (w: number, h: number, draw: (s: Sheet) => void): art.PixelArt => {
  const sheet = new Sheet(w, h);
  draw(sheet);
  return sheet.art();
};

/** The colors furniture is built from: each a top, a left face and a right face, or one flat color. */
const S: Shades = {
  wood: ['#c98a4b', C.n, C.m],
  tan: '#c98a4b',
  card: [C.c, '#c98a4b', C.n],
  white: [C.w, C.f, C.t],
  paper: C.w,
  grey: C.t,
  steel: [C.f, C.t, C.s],
  slate: C.s,
  slate3: [C.t, C.s, C.d],
  dark: [C.s, C.d, C.k],
  night: C.d,
  ink: C.k,
  blue: [C.e, C.b, '#1a2db0'],
  red: [C.p, C.r, '#a81e33'],
  pink: [C.q, C.p, '#c22a68'],
  orange: [C.y, C.o, C.u],
  gold: [C.c, C.y, C.g],
  yellow: C.y,
  green: [C.h, C.l, '#1f8f4f'],
  lime: C.l,
  teal: [C.i, C.z, '#0a6e66'],
  mint: [C.w, C.i, C.z],
  violet: ['#dcaaff', C.v, C.x],
  cyan: C.a,
  ice: [C.w, C.a, C.e],
};

/**
 * When the February party's pieces are on the shelves. The party's days are campus days (core room:
 * PARTIES, Feb 12 to 14); a shelf has one clock for every campus, so it opens with the first campus to
 * reach the 12th and shuts after the last has left the 14th.
 */
const PARTY_FROM = '2027-02-11T12:00:00.000Z';
const PARTY_UNTIL = '2027-02-15T12:00:00.000Z';

const pattern = (name: art.BannerPattern, ...colors: string[]): art.PatternArt => ({ type: 'pattern', pattern: name, colors });

/** The set every new room is given (docs/ROOM.md §4). The bed, desk, chair and whiteboard are already standing; the fern is the first thing to place. */
export const STARTER = {
  grant: ['fur_twin_xl', 'fur_dorm_desk', 'fur_desk_chair', 'wal_whiteboard', 'fur_fern'],
  place: [
    { itemId: 'fur_twin_xl', surface: 'floor', x: 0, y: 0 },
    { itemId: 'fur_dorm_desk', surface: 'floor', x: 5, y: 0 },
    { itemId: 'fur_desk_chair', surface: 'floor', x: 5, y: 1 },
    { itemId: 'wal_whiteboard', surface: 'wall', x: 3, y: 1 },
  ],
} as const;

export const ROOM_CATALOG: readonly CatalogItem[] = [
  // ---- Furniture: stands on the floor, drawn corner-on from boxes (iso.ts) -------------------------
  {
    id: 'fur_twin_xl',
    kind: 'furniture',
    name: 'Twin XL',
    description: 'Extra long. The sheets from home do not fit.',
    rarity: 'common',
    price: 0,
    art: iso([2, 1], S, [[0, 1, 0, 2, 14, 15, 'wood'], [2, 1, 0, 29, 14, 5, 'wood'], [2, 2, 5, 28, 12, 4, 'white'], [11, 2, 5, 19, 12, 5, 'blue'], [4, 4, 9, 6, 8, 2, 'white']]),
  },
  {
    id: 'fur_dorm_desk',
    kind: 'furniture',
    name: 'Dorm Desk',
    description: 'Issued with the room. Someone carved a year into it.',
    rarity: 'common',
    price: 0,
    art: iso([2, 1], S, [[2, 3, 0, 2, 2, 12, 'dark'], [2, 11, 0, 2, 2, 12, 'dark'], [19, 3, 0, 10, 10, 12, 'wood'], [20, 13, 3, 8, 1, 3, 'tan'], [20, 13, 8, 8, 1, 3, 'tan'], [1, 2, 12, 30, 12, 2, 'wood'], [6, 4, 14, 9, 7, 1, 'steel'], [6, 4, 15, 9, 1, 7, 'cyan'], [18, 8, 14, 3, 3, 3, 'red']]),
  },
  {
    id: 'fur_desk_chair',
    kind: 'furniture',
    name: 'Desk Chair',
    description: 'Rocks back exactly once.',
    rarity: 'common',
    price: 0,
    art: iso([1, 1], S, [[3, 7, 0, 10, 2, 2, 'dark'], [7, 3, 0, 2, 10, 2, 'dark'], [7, 7, 2, 2, 2, 5, 'steel'], [4, 4, 7, 9, 9, 2, 'red'], [4, 4, 9, 9, 2, 10, 'red']]),
  },
  {
    id: 'fur_fern',
    kind: 'furniture',
    name: 'Move-in Fern',
    description: 'A gift from whoever had the room before.',
    rarity: 'common',
    price: 0,
    art: iso([1, 1], S, [[5, 5, 0, 6, 6, 6, 'orange'], [4, 4, 6, 8, 8, 3, 'green'], [6, 6, 9, 4, 4, 5, 'green'], [2, 7, 8, 3, 3, 2, 'green'], [11, 6, 9, 3, 3, 2, 'green'], [7, 2, 10, 3, 3, 3, 'green'], [7, 11, 9, 3, 3, 2, 'green']]),
  },
  {
    id: 'fur_mini_fridge',
    kind: 'furniture',
    name: 'Mini Fridge',
    description: 'Holds one pizza box, sideways.',
    rarity: 'common',
    price: 120,
    art: iso([1, 1], S, [[2, 2, 0, 12, 12, 22, 'white'], [2, 14, 13, 12, 1, 1, 'grey'], [11, 14, 15, 1, 1, 5, 'slate'], [4, 14, 17, 2, 1, 2, 'pink'], [7, 14, 6, 2, 1, 2, 'yellow']]),
  },
  {
    id: 'fur_bookshelf',
    kind: 'furniture',
    name: 'Bookshelf',
    description: 'Three shelves of books you will sell back in May.',
    rarity: 'rare',
    price: 250,
    art: iso([1, 1], S, [[2, 4, 0, 12, 8, 40, 'wood'], [3, 12, 3, 2, 1, 8, 'red'], [5, 12, 3, 2, 1, 7, 'yellow'], [7, 12, 3, 2, 1, 6, 'cyan'], [9, 12, 3, 2, 1, 8, 'lime'], [11, 12, 3, 2, 1, 7, 'pink'], [3, 12, 15, 2, 1, 7, 'yellow'], [5, 12, 15, 2, 1, 6, 'cyan'], [7, 12, 15, 2, 1, 8, 'lime'], [9, 12, 15, 2, 1, 7, 'pink'], [11, 12, 15, 2, 1, 6, 'red'], [3, 12, 27, 2, 1, 6, 'cyan'], [5, 12, 27, 2, 1, 8, 'lime'], [7, 12, 27, 2, 1, 7, 'pink'], [9, 12, 27, 2, 1, 6, 'red'], [11, 12, 27, 2, 1, 8, 'yellow']]),
  },
  {
    id: 'fur_floor_lamp',
    kind: 'furniture',
    name: 'Floor Lamp',
    description: 'Warmer than the ceiling light, which is not hard.',
    rarity: 'common',
    price: 100,
    art: iso([1, 1], S, [[5, 5, 0, 6, 6, 1, 'dark'], [7, 7, 1, 2, 2, 30, 'steel'], [4, 4, 30, 8, 8, 8, 'gold']]),
  },
  {
    id: 'fur_beanbag',
    kind: 'furniture',
    name: 'Beanbag',
    description: 'Easy to get into.',
    rarity: 'common',
    price: 80,
    art: iso([1, 1], S, [[2, 2, 0, 12, 12, 5, 'violet'], [3, 3, 5, 10, 10, 4, 'violet'], [4, 4, 9, 6, 6, 4, 'violet']]),
  },
  {
    id: 'fur_crt',
    kind: 'furniture',
    name: 'Lounge TV',
    description: 'Came with the building. Has one channel and it is the game.',
    rarity: 'rare',
    price: 300,
    art: iso([2, 1], S, [[2, 3, 0, 28, 10, 8, 'wood'], [4, 13, 2, 10, 1, 4, 'tan'], [18, 13, 2, 10, 1, 4, 'tan'], [5, 4, 8, 22, 8, 17, 'dark'], [7, 12, 10, 18, 1, 13, 'cyan'], [7, 13, 10, 18, 1, 4, 'lime'], [20, 13, 18, 3, 1, 3, 'yellow']]),
  },
  {
    id: 'fur_laundry',
    kind: 'furniture',
    name: 'Laundry Mountain',
    description: 'Clean or not is anyone’s guess.',
    rarity: 'common',
    price: 50,
    art: iso([1, 1], S, [[3, 3, 0, 10, 10, 7, 'white'], [4, 4, 7, 8, 8, 3, 'blue'], [5, 5, 10, 5, 5, 3, 'red'], [9, 4, 10, 3, 4, 2, 'gold']]),
  },
  {
    id: 'fur_guitar',
    kind: 'furniture',
    name: 'Thrift Guitar',
    description: 'Knows four chords. You know three.',
    rarity: 'rare',
    price: 220,
    art: iso([1, 1], S, [[4, 6, 0, 8, 5, 1, 'dark'], [4, 7, 1, 8, 3, 10, 'orange'], [7, 10, 5, 2, 1, 3, 'ink'], [7, 8, 11, 2, 1, 18, 'wood'], [6, 8, 29, 4, 1, 4, 'dark']]),
  },
  {
    id: 'fur_futon',
    kind: 'furniture',
    name: 'Futon',
    description: 'A couch by day. Also a couch by night.',
    rarity: 'rare',
    price: 350,
    art: iso([2, 1], S, [[1, 2, 0, 30, 13, 6, 'teal'], [1, 2, 6, 30, 4, 10, 'teal'], [1, 6, 6, 3, 9, 5, 'teal'], [28, 6, 6, 3, 9, 5, 'teal'], [5, 6, 6, 10, 8, 2, 'mint'], [17, 6, 6, 10, 8, 2, 'mint']]),
  },
  {
    id: 'fur_shag_rug',
    kind: 'furniture',
    name: 'Shag Rug',
    description: 'Covers the stain. Do not ask about the stain.',
    rarity: 'common',
    price: 90,
    art: iso([2, 2], S, [[2, 2, 0, 28, 28, 1, 'pink'], [6, 6, 1, 20, 20, 1, 'gold'], [10, 10, 2, 12, 12, 1, 'pink']]),
  },
  {
    id: 'fur_box_fan',
    kind: 'furniture',
    name: 'Box Fan',
    description: 'The whole climate system, September and May.',
    rarity: 'common',
    price: 60,
    art: iso([1, 1], S, [[3, 6, 0, 10, 5, 13, 'white'], [4, 11, 2, 8, 1, 10, 'grey'], [7, 12, 6, 2, 1, 2, 'blue']]),
  },
  {
    id: 'fur_snack_cart',
    kind: 'furniture',
    name: 'Microwave Cart',
    description: 'Ninety seconds from dinner.',
    rarity: 'common',
    price: 140,
    art: iso([1, 1], S, [[2, 2, 0, 12, 12, 2, 'steel'], [2, 2, 2, 1, 1, 12, 'slate'], [13, 13, 2, 1, 1, 12, 'slate'], [2, 13, 2, 1, 1, 12, 'slate'], [13, 2, 2, 1, 1, 12, 'slate'], [4, 4, 2, 4, 4, 5, 'red'], [9, 7, 2, 4, 4, 4, 'gold'], [2, 2, 14, 12, 12, 1, 'steel'], [3, 4, 15, 10, 8, 7, 'white'], [4, 12, 16, 6, 1, 5, 'night'], [11, 12, 16, 1, 1, 5, 'lime']]),
  },
  {
    id: 'fur_cabinet',
    kind: 'furniture',
    name: 'Arcade Cabinet',
    description: 'Free play. The high score is yours until a friend visits.',
    rarity: 'epic',
    price: 600,
    art: iso([1, 1], S, [[2, 3, 0, 12, 10, 32, 'blue'], [2, 13, 12, 12, 2, 3, 'dark'], [5, 13, 15, 2, 2, 1, 'red'], [9, 13, 15, 2, 2, 1, 'yellow'], [4, 13, 17, 8, 1, 8, 'cyan'], [5, 14, 19, 2, 1, 2, 'pink'], [3, 13, 27, 10, 1, 4, 'yellow'], [6, 13, 3, 4, 1, 5, 'night']]),
  },
  {
    id: 'fur_moving_box',
    kind: 'furniture',
    name: 'Moving Box',
    description: 'Labelled MISC. It is all misc.',
    rarity: 'common',
    price: 50,
    art: iso([1, 1], S, [[2, 2, 0, 12, 12, 10, 'card'], [7, 2, 10, 2, 12, 1, 'paper'], [7, 14, 4, 2, 1, 6, 'paper']]),
  },
  {
    id: 'fur_milk_crate',
    kind: 'furniture',
    name: 'Milk Crate',
    description: 'Borrowed from behind the dining hall. Indefinitely.',
    rarity: 'common',
    price: 50,
    art: iso([1, 1], S, [[3, 3, 0, 10, 10, 9, 'blue'], [4, 13, 2, 8, 1, 2, 'night'], [4, 13, 5, 8, 1, 2, 'night'], [13, 4, 2, 1, 8, 2, 'night'], [13, 4, 5, 1, 8, 2, 'night'], [4, 4, 9, 8, 8, 1, 'night']]),
  },
  {
    id: 'fur_footlocker',
    kind: 'furniture',
    name: 'Footlocker',
    description: 'Holds everything you own. It is not much.',
    rarity: 'rare',
    price: 220,
    art: iso([2, 1], S, [[2, 2, 0, 28, 12, 8, 'dark'], [2, 2, 8, 28, 12, 3, 'slate3'], [8, 14, 0, 2, 1, 11, 'yellow'], [22, 14, 0, 2, 1, 11, 'yellow'], [14, 14, 6, 4, 1, 3, 'yellow']]),
  },
  {
    id: 'fur_speaker',
    kind: 'furniture',
    name: 'Party Speaker',
    description: 'Quiet hours start at eleven. It does not know that.',
    rarity: 'rare',
    price: 280,
    art: iso([1, 1], S, [[3, 4, 0, 10, 8, 22, 'dark'], [5, 12, 3, 6, 1, 7, 'grey'], [7, 13, 5, 2, 1, 3, 'night'], [6, 12, 13, 4, 1, 4, 'grey'], [3, 12, 19, 10, 1, 1, 'pink']]),
  },

  // ---- Wall pieces: hang on the wall ---------------------------------------------------------------
  {
    id: 'wal_whiteboard',
    kind: 'wall',
    name: 'Whiteboard',
    description: 'Says BACK IN 5 since the first week.',
    rarity: 'common',
    price: 0,
    art: piece(32, 16, (s) => {
      s.box(1, 1, 30, 13, 'w', undefined, 'f');
      s.fill(4, 4, 9, 1, 'b').fill(4, 6, 6, 1, 'b').fill(15, 4, 5, 1, 'r');
      s.rows(21, 5, ['p   p', ' p p ', '  p  ', ' p p ', 'p   p']);
      s.fill(4, 9, 12, 1, 'l');
      s.box(8, 13, 16, 3, 't', 'f');
      s.fill(11, 13, 3, 1, 'r').fill(16, 13, 3, 1, 'b');
    }),
  },
  {
    id: 'wal_pennant',
    kind: 'wall',
    name: 'Pennant',
    description: 'For the team, whichever one is winning.',
    rarity: 'common',
    price: 60,
    art: piece(32, 16, (s) => {
      s.rows(1, 2, [
        'kkkkkk                        ',
        'krrrrrkkkkk                   ',
        'krwrrrrrrrrkkkkk              ',
        'krwrrrrrrrrrrrrrkkkkk         ',
        'krwrrwwrrwwrrwrrrrrrrkkkkk    ',
        'krwrrwwrrwwrrwrrrrrrrrrrrrkkk ',
        'krwrrwwrrwwrrwrrrrrrrrrrrrkkk ',
        'krwrrrrrrrrrrrrruuuuukkkkk    ',
        'krwrrrrrrrruuuuukkkkk         ',
        'krrrrrruuuukkkkk              ',
        'kruuuukkkkk                   ',
        'kkkkkk                        ',
      ]);
    }),
  },
  {
    id: 'wal_clock',
    kind: 'wall',
    name: 'Wall Clock',
    description: 'Five minutes fast, so you are only ten minutes late.',
    rarity: 'common',
    price: 80,
    art: piece(16, 16, (s) => {
      s.rows(1, 1, [
        '    kkkkkk    ',
        '  kkyyyyyykk  ',
        ' kyywwwwwwgyk ',
        ' kywwwkwwwwgk ',
        'kywwwwkwwwwwgk',
        'kywwwwkwwwwwgk',
        'kywwwwkkkkwwgk',
        'kywwwwwwwwwwgk',
        'kywwwwwwwwwwgk',
        'kygwwwwwwwwggk',
        ' kygwwwwwwggk ',
        ' kyggggggggyk '.replace('y ', 'g '),
        '  kkggggggkk  ',
        '    kkkkkk    ',
      ]);
    }),
  },
  {
    id: 'wal_string_lights',
    kind: 'wall',
    name: 'String Lights',
    description: 'Against the housing rules in a way nobody checks.',
    rarity: 'rare',
    price: 200,
    art: piece(32, 16, (s) => {
      const sag = [1, 2, 3, 4, 5, 5, 6, 6, 6, 6, 5, 5, 4, 3, 2, 1];
      for (let x = 0; x < 32; x++) s.dot(x, sag[x % 16] ?? 1, 'k');
      const bulbs: ReadonlyArray<readonly [number, Ink]> = [[2, 'y'], [7, 'p'], [12, 'a'], [18, 'l'], [23, 'y'], [28, 'p']];
      for (const [x, ink] of bulbs) {
        const y = (sag[x % 16] ?? 1) + 1;
        s.box(x - 1, y, 4, 5, ink, 'w');
      }
    }),
  },
  {
    id: 'wal_gig_poster',
    kind: 'wall',
    name: 'Gig Poster',
    description: 'A basement show. You were there or you say you were.',
    rarity: 'common',
    price: 100,
    art: piece(16, 32, (s) => {
      s.box(1, 1, 14, 28, 'k');
      s.fill(2, 2, 12, 26, 'x');
      s.rows(2, 3, ['    yyyy    ', '  yyyyyyyy  ', ' yyyyyyyyyy ', ' yyyyyyyyyy ', 'yyyyyyyyyyyy', 'ppppyyyypppp', 'pppppppppppp', ' pppppppppp ', ' pppppppppp ', '  pppppppp  ', '    pppp    ']);
      s.fill(3, 17, 10, 2, 'w').fill(3, 20, 7, 1, 'w').fill(3, 22, 9, 1, 'a').fill(3, 25, 5, 1, 'y');
      s.fill(7, 0, 2, 2, 'r'); // tack
    }),
  },
  {
    id: 'wal_shelf',
    kind: 'wall',
    name: 'Floating Shelf',
    description: 'Rated for ten pounds. Holding eleven.',
    rarity: 'common',
    price: 120,
    art: piece(32, 16, (s) => {
      s.box(0, 11, 32, 4, 'n', 'g', 'm');
      s.fill(4, 15, 2, 1, 'k').fill(26, 15, 2, 1, 'k');
      s.box(3, 3, 4, 9, 'r', 'q').box(7, 2, 3, 10, 'y', 'c').box(10, 4, 4, 8, 'a', 'w'); // books
      s.box(17, 6, 6, 6, 'o', 'g', 'u'); // pot
      s.rows(17, 1, ['  l  l', ' ljl l', ' lllll', '  lll ', '  ll  ']);
      s.box(25, 7, 4, 5, 'w', undefined, 'f'); // trophy cup
      s.fill(26, 5, 2, 2, 'y');
    }),
  },
  {
    id: 'wal_door_mirror',
    kind: 'wall',
    name: 'Door Mirror',
    description: 'Twelve dollars. Makes the room twice the size.',
    rarity: 'common',
    price: 90,
    art: piece(16, 32, (s) => {
      s.box(2, 0, 12, 30, 'f', 'w', 't');
      s.box(4, 2, 8, 26, 'a', undefined, 'e');
      s.rows(5, 4, ['w     ', 'ww    ', ' ww   ', '  ww  ', '   w  ']);
      s.rows(6, 18, ['   w', '  ww', ' ww ', 'ww  ']);
    }),
  },
  {
    id: 'wal_open_sign',
    kind: 'wall',
    name: 'Late Sign',
    description: 'Lit means come in. Dark means it is finals.',
    rarity: 'epic',
    price: 500,
    art: piece(32, 16, (s) => {
      s.box(0, 1, 32, 13, 'd');
      s.fill(1, 2, 30, 11, 'k');
      s.rows(3, 4, [
        'p   ppp ppp ppp',
        'p   p p  p  p  ',
        'p   ppp  p  pp ',
        'p   p p  p  p  ',
        'ppp p p  p  ppp',
      ]);
      s.rows(21, 4, ['aaaaaaaa', 'a      a', 'a  aa  a', 'a      a', 'aaaaaaaa']);
      s.fill(3, 10, 26, 1, 'y');
      s.fill(4, 0, 1, 1, 'k').fill(27, 0, 1, 1, 'k');
    }),
  },

  {
    id: 'wal_calendar',
    kind: 'wall',
    name: 'Wall Calendar',
    description: 'Still on the month you moved in.',
    rarity: 'common',
    price: 70,
    art: piece(16, 16, (s) => {
      s.box(1, 1, 14, 14, 'w', undefined, 'f');
      s.fill(2, 2, 12, 3, 'r').fill(4, 0, 1, 3, 'k').fill(11, 0, 1, 3, 'k');
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) s.fill(3 + i * 3, 6 + j * 3, 2, 2, j === 1 && i === 2 ? 'b' : 'f');
    }),
  },
  {
    id: 'wal_tapestry',
    kind: 'wall',
    name: 'Sunset Tapestry',
    description: 'Covers the mark the last tenant left.',
    rarity: 'rare',
    price: 220,
    art: piece(32, 32, (s) => {
      s.box(1, 1, 30, 26, 'x');
      s.fill(2, 2, 28, 5, 'x').fill(2, 7, 28, 4, 'v').fill(2, 11, 28, 4, 'p').fill(2, 15, 28, 4, 'o').fill(2, 19, 28, 3, 'y');
      s.rows(10, 10, ['    yyyy    ', '  yyyyyyyy  ', ' yyyyyyyyyy ', ' yyyyyyyyyy ', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy']);
      s.fill(2, 16, 28, 1, 'd').fill(2, 22, 28, 4, 'd');
      s.rows(4, 18, ['   d        dd      d   ', '  ddd      dddd    ddd  ', ' ddddd    dddddd  ddddd ', 'dddddddddddddddddddddddd']);
      for (let i = 0; i < 10; i++) s.fill(2 + i * 3, 27, 1, 3 + (i % 2), 'c');
    }),
  },

  // ---- Floors and wallpapers: one of each is laid at a time ----------------------------------------
  { id: 'flr_checker', kind: 'floor', name: 'Dining Hall Tile', description: 'Mopped nightly, in theory.', rarity: 'common', price: 80, art: pattern('checker', '#cfcbe0', '#4a4f80') },
  { id: 'flr_boards', kind: 'floor', name: 'Gym Floor', description: 'Squeaks under sneakers.', rarity: 'common', price: 100, art: pattern('stripes', '#e89a14', '#a85a2e') },
  { id: 'flr_carpet', kind: 'floor', name: 'Lounge Carpet', description: 'A pattern chosen to hide everything.', rarity: 'common', price: 60, art: pattern('dots', '#0a6e6e', '#5fe0cf') },
  { id: 'flr_grid', kind: 'floor', name: 'Lab Floor', description: 'Graph paper you can stand on.', rarity: 'common', price: 120, art: pattern('grid', '#1e2456', '#51e9f4') },
  { id: 'wpr_fresh_paint', kind: 'wallpaper', name: 'Fresh Paint', description: 'One coat over thirty years of tape marks.', rarity: 'common', price: 50, art: pattern('solid', '#ffb35c') },
  { id: 'wpr_pinstripe', kind: 'wallpaper', name: 'Pinstripe', description: 'Makes a low ceiling look like a choice.', rarity: 'common', price: 90, art: pattern('stripes', '#4f2496', '#8a45d6') },
  { id: 'wpr_glow_stars', kind: 'wallpaper', name: 'Glow Stars', description: 'Stuck up by a previous tenant. They stay.', rarity: 'common', price: 150, art: pattern('stars', '#0b0d1c', '#fff3a6', '#51e9f4') },
  { id: 'wpr_swell', kind: 'wallpaper', name: 'Swell', description: 'For rooms a long way from any beach.', rarity: 'common', price: 110, art: pattern('waves', '#1ea7c9', '#c2fbff') },

  // ---- Pins: found through drops, kept on the corkboard (16x16) -----------------------------------
  { id: 'col_pin_day_one', kind: 'collectible', name: 'Day One', description: 'You were here the first week.', rarity: 'rare', price: null, art: piece(16, 16, (s) => {
    s.rows(1, 1, ['      kk      ', '     kyyk     ', '     kyyk     ', 'kkkkkkyykkkkkk', 'kyyyyyyyyyyyyk', ' kyyyyyyyyyyk ', '  kyyyyyyyyk  ', '   kyyggyyk   ', '  kyyykkyyyk  ', '  kyykk kkyyk ', ' kyykk   kkyyk', ' kkk       kkk']);
    s.fill(7, 5, 2, 2, 'c');
  }) },
  { id: 'col_pin_late_slice', kind: 'collectible', name: 'Midnight Slice', description: 'The only thing open after the library closes.', rarity: 'common', price: null, art: piece(16, 16, (s) => {
    s.rows(1, 1, ['kkkkkkkkkkkkkk', 'kggggggggggggk', 'kkkkkkkkkkkkkk', ' kyyyyyyyyyyk ', ' kyrryyyyyyyk ', '  kyrryyrryk  ', '  kyyyyyrryk  ', '   kyyyyyyk   ', '   kyrryyyk   ', '    kyyyyk    ', '    kyyrrk    ', '     kyyk     ', '     kyyk     ', '      kk      ']);
  }) },
  { id: 'col_pin_boba', kind: 'collectible', name: 'Boba Run', description: 'Half sugar, extra walk.', rarity: 'common', price: null, art: piece(16, 16, (s) => {
    s.rows(3, 0, ['      pp  ', '     pp   ', '     pp   ', 'kkkkkppkkk', 'kwwwwppwwk', ' kqqqppqk ', ' kqqqppqk ', ' kqqqqqqk ', ' kqqqqqqk ', ' kqqqqqqk ', '  kqqqqk  ', '  kmqmqk  ', '  kqmqmk  ', '  kmqmqk  ', '  kkkkkk  ']);
  }) },
  { id: 'col_pin_night_bus', kind: 'collectible', name: 'Night Bus', description: 'Comes when it comes.', rarity: 'common', price: null, art: piece(16, 16, (s) => {
    s.box(1, 3, 14, 10, 'r', 'p', 'u');
    s.fill(3, 5, 3, 3, 'a').fill(7, 5, 3, 3, 'a').fill(11, 5, 2, 3, 'a');
    s.fill(2, 9, 12, 1, 'w').fill(13, 10, 1, 1, 'y');
    s.box(3, 11, 4, 4, 'd').box(9, 11, 4, 4, 'd').fill(4, 12, 2, 2, 't').fill(10, 12, 2, 2, 't');
  }) },
  { id: 'col_pin_all_nighter', kind: 'collectible', name: 'All Nighter', description: 'The cup that saw the sun come up.', rarity: 'common', price: null, art: piece(16, 16, (s) => {
    s.rows(4, 0, ['  w  w  ', ' w  w   ', '  w  w  ']);
    s.box(2, 4, 10, 10, 'w', undefined, 'f');
    s.fill(3, 7, 8, 3, 'n').fill(3, 7, 8, 1, 'g');
    s.rows(11, 6, ['kkk ', '  kk', '   k', '   k', '  kk', 'kkk ']);
    s.fill(1, 14, 12, 1, 'k');
  }) },
  { id: 'col_pin_key', kind: 'collectible', name: 'Room Key', description: 'For the friend who always gets locked out.', rarity: 'rare', price: null, art: piece(16, 16, (s) => {
    s.rows(1, 2, ['  kkkk        ', ' kyyyyk       ', 'kyykkyyk      ', 'kyk  kykkkkkkk', 'kyk  kyyyyyyyk', 'kyykkyykkykykk', ' kyyyyk kgkgk ', '  kkkk   k k  ']);
    s.rows(9, 11, [' kkk ', 'kpppk', 'kpqpk', ' kkk ']);
  }) },

  // ---- The February party: sold only while it runs, and one of them is the favor everyone gets ------
  { id: 'fur_party_snowman', kind: 'furniture', name: 'Indoor Snowman', description: 'Against housing rules. Melts by March.', rarity: 'rare', price: null, art: iso([1, 1], S, [[3, 3, 0, 10, 10, 9, 'white'], [4, 4, 9, 8, 8, 7, 'white'], [5, 5, 16, 6, 6, 6, 'white'], [4, 4, 22, 8, 8, 1, 'dark'], [6, 6, 23, 4, 4, 5, 'dark'], [7, 11, 18, 2, 3, 1, 'orange'], [4, 12, 15, 8, 1, 2, 'red']]) },
  { id: 'fur_party_punch', kind: 'furniture', name: 'Punch Table', description: 'Nobody knows who made it. Everybody had some.', rarity: 'rare', price: 200, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: iso([1, 1], S, [[1, 1, 0, 14, 14, 9, 'blue'], [1, 1, 9, 14, 14, 1, 'white'], [4, 4, 10, 8, 8, 4, 'mint'], [5, 5, 13, 6, 6, 1, 'red'], [12, 11, 10, 2, 2, 3, 'red'], [2, 11, 10, 2, 2, 3, 'red']]) },
  { id: 'fur_party_disco', kind: 'furniture', name: 'Mirror Ball', description: 'Turns a desk lamp into a dance floor.', rarity: 'rare', price: 320, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: iso([1, 1], S, [[5, 5, 0, 6, 6, 1, 'dark'], [7, 7, 1, 2, 2, 22, 'steel'], [4, 4, 23, 8, 8, 2, 'steel'], [3, 3, 25, 10, 10, 6, 'steel'], [4, 4, 31, 8, 8, 2, 'steel'], [3, 13, 27, 3, 1, 2, 'cyan'], [9, 13, 26, 3, 1, 2, 'pink'], [13, 5, 28, 1, 3, 2, 'yellow']]) },
  { id: 'fur_party_cake', kind: 'furniture', name: 'Sheet Cake', description: 'Says CONGRATS. Nobody asked on what.', rarity: 'common', price: 140, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: iso([1, 1], S, [[2, 2, 0, 12, 12, 8, 'wood'], [3, 3, 8, 10, 10, 4, 'white'], [3, 3, 12, 10, 10, 1, 'pink'], [5, 5, 13, 6, 6, 3, 'white'], [5, 5, 16, 6, 6, 1, 'pink'], [7, 7, 17, 2, 2, 4, 'yellow'], [7, 7, 21, 2, 2, 2, 'orange']]) },
  { id: 'fur_party_ice', kind: 'furniture', name: 'Ice Sculpture', description: 'Meant to be a swan. Returned as a puddle.', rarity: 'epic', price: 500, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: iso([1, 1], S, [[2, 2, 0, 12, 12, 3, 'steel'], [4, 4, 3, 8, 9, 7, 'ice'], [3, 6, 8, 2, 6, 6, 'ice'], [11, 6, 8, 2, 6, 6, 'ice'], [7, 11, 10, 2, 2, 12, 'ice'], [7, 12, 20, 2, 4, 3, 'ice'], [7, 15, 20, 2, 1, 1, 'orange']]) },
  { id: 'fur_party_balloons', kind: 'furniture', name: 'Balloon Bunch', description: 'Three left by Sunday, one by Tuesday.', rarity: 'common', price: 90, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: iso([1, 1], S, [[6, 6, 0, 4, 4, 3, 'dark'], [8, 8, 3, 1, 1, 22, 'grey'], [3, 6, 24, 6, 6, 8, 'red'], [8, 3, 28, 6, 6, 8, 'gold'], [8, 9, 22, 6, 6, 8, 'blue'], [5, 5, 34, 6, 6, 8, 'pink']]) },
  { id: 'fur_party_cocoa', kind: 'furniture', name: 'Cocoa Stand', description: 'Free refills until the urn runs dry.', rarity: 'rare', price: 360, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: iso([2, 1], S, [[1, 2, 0, 30, 12, 11, 'red'], [1, 2, 11, 30, 12, 1, 'white'], [4, 5, 12, 7, 6, 9, 'steel'], [6, 7, 21, 3, 2, 2, 'dark'], [7, 11, 14, 1, 1, 2, 'dark'], [15, 6, 12, 3, 3, 3, 'white'], [20, 6, 12, 3, 3, 3, 'white'], [25, 6, 12, 3, 3, 3, 'white'], [15, 6, 15, 3, 3, 1, 'wood'], [20, 6, 15, 3, 3, 1, 'wood']]) },
  { id: 'wal_party_bunting', kind: 'wall', name: 'Party Bunting', description: 'Hung with the tape you are not meant to use.', rarity: 'common', price: 70, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: piece(32, 16, (s) => {
    s.fill(0, 1, 32, 1, 'k');
    const inks: Ink[] = ['r', 'y', 'a', 'p', 'h'];
    inks.forEach((ink, i) => {
      const x = 1 + i * 6;
      const drop = i === 2 ? 2 : i === 1 || i === 3 ? 1 : 0;
      s.rows(x, 2 + drop, ['kkkkkk', `k${ink.repeat(4)}k`, `k${ink.repeat(4)}k`, ` k${ink.repeat(2)}k `, ` k${ink.repeat(2)}k `, '  kk  ']);
    });
  }) },
  { id: 'wal_party_flake', kind: 'wall', name: 'Paper Snowflake', description: 'Cut from a syllabus, which finally got used.', rarity: 'common', price: 50, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: piece(16, 16, (s) => {
    s.rows(1, 1, ['      ww      ', '  w   ww   w  ', '   w wwww w   ', '    wwwwww    ', '  wwwwaawwww  ', ' w  wwaaww  w ', 'wwwwwaaaawwwww', 'wwwwwaaaawwwww', ' w  wwaaww  w ', '  wwwwaawwww  ', '    wwwwww    ', '   w wwww w   ', '  w   ww   w  ', '      ww      ']);
  }) },
  { id: 'wal_party_lights', kind: 'wall', name: 'Paper Lanterns', description: 'Up since the party. Nobody will take them down.', rarity: 'rare', price: 200, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: piece(32, 16, (s) => {
    const inks: Ink[] = ['y', 'p', 'a', 'h', 'o', 'y', 'p', 'a'];
    inks.forEach((ink, i) => {
      const x = 1 + i * 4;
      const sag = [0, 2, 3, 4, 4, 3, 2, 0][i]!;
      s.fill(x, 1 + sag, 4, 1, 'k');
      s.rows(x + 1, 2 + sag, ['k ', `${ink}${ink}`, `${ink}${ink}`, `${ink} `]);
      s.dot(x + 1, 3 + sag, 'w');
    });
  }) },
];
