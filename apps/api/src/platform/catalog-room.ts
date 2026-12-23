// apps/api — the room's shelf (docs/ROOM.md §3): furniture, wall pieces, floors and wallpapers.
//
// Like the rest of the catalog this is data our one renderer draws. A piece is drawn on the room's
// tile of 16 cells, front-on, one or two tiles each way, with an ink outline and the light coming
// from the top left, so any two pieces sit together. `piece` turns a few strokes into the same
// palette-indexed rows the hand-typed art uses; nothing else about it is special.
//
// Furniture stands on the floor, so its drawing ends on the bottom row. Wall pieces hang, and fill
// their rectangle from the top.
import type { art } from '@quad/core';
import type { CatalogItem } from '@quad/db';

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
  // ---- Furniture: stands on the floor --------------------------------------------------------------
  {
    id: 'fur_twin_xl',
    kind: 'furniture',
    name: 'Twin XL',
    description: 'Extra long. The sheets from home do not fit.',
    rarity: 'common',
    price: 0,
    art: piece(32, 24, (s) => {
      s.box(0, 2, 4, 20, 'n', 'g', 'm'); // headboard
      s.box(28, 10, 4, 12, 'n', 'g', 'm'); // footboard
      s.box(3, 12, 26, 7, 'w', undefined, 'f'); // mattress
      s.box(11, 10, 18, 9, 'b', 'e', 'd'); // blanket
      s.fill(12, 15, 16, 1, 'e');
      s.box(4, 8, 8, 5, 'w', undefined, 'f'); // pillow
      s.box(3, 18, 26, 3, 'm'); // rail
      s.fill(1, 22, 2, 2, 'k').fill(29, 22, 2, 2, 'k'); // feet
    }),
  },
  {
    id: 'fur_dorm_desk',
    kind: 'furniture',
    name: 'Dorm Desk',
    description: 'Issued with the room. Someone carved a year into it.',
    rarity: 'common',
    price: 0,
    art: piece(32, 24, (s) => {
      s.box(0, 8, 32, 4, 'g', 'c', 'n'); // top
      s.box(1, 11, 3, 13, 'n', undefined, 'm'); // left leg
      s.box(18, 11, 13, 13, 'n', 'g', 'm'); // drawers
      s.fill(19, 17, 11, 1, 'k');
      s.fill(23, 14, 3, 1, 'c').fill(23, 20, 3, 1, 'c');
      s.box(4, 3, 9, 6, 'f', 'w', 't'); // laptop lid
      s.fill(6, 5, 5, 2, 'a');
      s.box(15, 5, 4, 4, 'r', 'q'); // mug
    }),
  },
  {
    id: 'fur_desk_chair',
    kind: 'furniture',
    name: 'Desk Chair',
    description: 'Rocks back exactly once.',
    rarity: 'common',
    price: 0,
    art: piece(16, 24, (s) => {
      s.box(3, 0, 10, 11, 'r', 'q', 'u'); // back
      s.fill(5, 3, 6, 1, 'u').fill(5, 6, 6, 1, 'u');
      s.box(2, 11, 12, 4, 'r', 'q', 'u'); // seat
      s.fill(7, 15, 2, 5, 'k'); // post
      s.fill(2, 20, 12, 2, 'k'); // base
      s.fill(2, 22, 2, 2, 's').fill(12, 22, 2, 2, 's').fill(7, 22, 2, 2, 's'); // casters
    }),
  },
  {
    id: 'fur_fern',
    kind: 'furniture',
    name: 'Move-in Fern',
    description: 'A gift from whoever had the room before.',
    rarity: 'common',
    price: 0,
    art: piece(16, 16, (s) => {
      s.rows(1, 0, [
        '   kk   kk    ',
        '  kllk kllk   ',
        ' klhlkkljlk k ',
        ' kljllkllkklk ',
        'kk kllllllkljk',
        'klkkljllllllk ',
        'kjllllljlkkk  ',
        ' kkklllllk    ',
      ]);
      s.box(3, 8, 10, 3, 'o', 'g', 'u'); // rim
      s.box(4, 10, 8, 6, 'o', 'g', 'u'); // pot
    }),
  },
  {
    id: 'fur_mini_fridge',
    kind: 'furniture',
    name: 'Mini Fridge',
    description: 'Holds one pizza box, sideways.',
    rarity: 'common',
    price: 120,
    art: piece(16, 24, (s) => {
      s.box(1, 0, 14, 23, 'f', 'w', 't');
      s.fill(2, 7, 12, 1, 'k'); // freezer line
      s.fill(11, 3, 2, 3, 's').fill(11, 10, 2, 6, 's'); // handles
      s.fill(3, 10, 3, 3, 'y').fill(4, 15, 4, 2, 'p'); // magnets
      s.fill(2, 23, 3, 1, 'k').fill(11, 23, 3, 1, 'k');
    }),
  },
  {
    id: 'fur_bookshelf',
    kind: 'furniture',
    name: 'Bookshelf',
    description: 'Three shelves of books you will sell back in May.',
    rarity: 'rare',
    price: 250,
    art: piece(16, 32, (s) => {
      s.box(0, 0, 16, 32, 'n', 'g', 'm');
      for (const y of [2, 12, 22]) s.fill(2, y, 12, 8, 'm');
      s.rows(2, 3, ['rr ybb aa pp', 'rr ybb aa pp', 'rrwybb aa pp', 'rrwybbwaa pp', 'rrwybbwaawpp', 'rrwybbwaawpp', 'rrwybbwaawpp']);
      s.rows(2, 14, ['ll  oo vvv e', 'll  oo vvv e', 'llccoo vvvae', 'llccoo vvvae', 'llccoowvvvae', 'llccoowvvvae']);
      s.rows(2, 25, ['   wwww   yy', '  kwaawk  yy', '  kwaawk lyy', '  kwwwwk lyy', '   kkkk  lyy']);
    }),
  },
  {
    id: 'fur_floor_lamp',
    kind: 'furniture',
    name: 'Floor Lamp',
    description: 'Warmer than the ceiling light, which is not hard.',
    rarity: 'common',
    price: 100,
    art: piece(16, 32, (s) => {
      s.rows(2, 0, ['   kkkkkk   ', '  kccccyyk  ', '  kcyyyygk  ', ' kcyyyyyygk ', ' kcyyyyyygk ', 'kcyyyyyyyygk', 'kyyyyyyyyggk', 'kkkkkkkkkkkk']);
      s.fill(7, 8, 2, 20, 'k');
      s.fill(8, 9, 1, 18, 's');
      s.box(3, 28, 10, 4, 's', 't');
    }),
  },
  {
    id: 'fur_beanbag',
    kind: 'furniture',
    name: 'Beanbag',
    description: 'Easy to get into.',
    rarity: 'common',
    price: 80,
    art: piece(16, 16, (s) => {
      s.rows(0, 4, [
        '    kkkkkk      ',
        '  kkvvvvvvkk    ',
        ' kvvqvvvvvvvkk  ',
        ' kvqvvvvvvvvvvk ',
        'kvvvvvvvvkkvvvxk',
        'kvvvvvvvkvvkvvxk',
        'kvvvvvvvvvvvvxxk',
        'kvvvvvvvvvvvvxxk',
        'kvvvvvvvvvvvxxxk',
        'kxvvvvvvvvvxxxxk',
        ' kxxxxxxxxxxxxk ',
        '  kkkkkkkkkkkk  ',
      ]);
    }),
  },
  {
    id: 'fur_crt',
    kind: 'furniture',
    name: 'Lounge TV',
    description: 'Came with the building. Has one channel and it is the game.',
    rarity: 'rare',
    price: 300,
    art: piece(32, 24, (s) => {
      s.box(3, 0, 26, 15, 's', 't', 'd'); // set
      s.box(5, 2, 17, 11, 'd'); // screen
      s.rows(6, 3, ['aaaaaaaaaaaaaaa', 'aaawaaaaaaaaaaa', 'aaaaaaaayyaaaaa', 'aaaaaaaayyaaaaa', 'lllllaaaaaaalll', 'llllllllallllll', 'jjllllllllllljj', 'jjjjjjjjjjjjjjj', 'jjjjjjjjjjjjjjj']);
      s.fill(24, 3, 3, 1, 'f').fill(24, 5, 3, 1, 'f').fill(24, 8, 2, 2, 'r').fill(24, 11, 2, 1, 'y');
      s.box(0, 15, 32, 4, 'n', 'g', 'm'); // stand top
      s.box(2, 18, 28, 6, 'n', undefined, 'm');
      s.fill(15, 19, 2, 4, 'k').fill(8, 21, 2, 1, 'c').fill(22, 21, 2, 1, 'c');
    }),
  },
  {
    id: 'fur_laundry',
    kind: 'furniture',
    name: 'Laundry Mountain',
    description: 'Clean or not is anyone’s guess.',
    rarity: 'common',
    price: 50,
    art: piece(16, 16, (s) => {
      s.rows(0, 0, [
        '     kkkk       ',
        '   kkrrrrk      ',
        '  kwwkrrrrkkk   ',
        '  kwwwkrkkeeek  ',
        ' kkkkkkkkeeeek  ',
      ]);
      s.box(1, 5, 14, 11, 'w', undefined, 'f');
      for (const x of [3, 6, 9, 12]) s.fill(x, 7, 1, 7, 't');
      s.fill(2, 10, 12, 1, 't');
    }),
  },
  {
    id: 'fur_guitar',
    kind: 'furniture',
    name: 'Thrift Guitar',
    description: 'Knows four chords. You know three.',
    rarity: 'rare',
    price: 220,
    art: piece(16, 32, (s) => {
      s.box(6, 0, 4, 5, 'm', 'n'); // head
      s.fill(5, 1, 1, 1, 'f').fill(10, 1, 1, 1, 'f').fill(5, 3, 1, 1, 'f').fill(10, 3, 1, 1, 'f');
      s.fill(6, 5, 4, 13, 'k').fill(7, 5, 2, 13, 'm'); // neck
      s.rows(1, 16, [
        '    kkkkkk    ',
        '  kkoooooukk  ',
        ' kogooooooouk ',
        ' kogooooooouk ',
        ' kooooooooouk ',
        '  kooooooouk  ',
        '  kooookkoouk ',
        ' kooookddkoouk',
        'kogoookddkooouk'.slice(0, 14),
        'kogooookkoooouk'.slice(0, 14),
        'kooooooooooouk'.slice(0, 14),
        'kooooowwwoooouk'.slice(0, 14),
        'kuoooooooooouk'.slice(0, 14),
        ' kuuoooooouuk ',
        '  kkuuuuuukk  ',
        '    kkkkkk    ',
      ]);
      s.fill(7, 18, 2, 5, 'm');
    }),
  },
  {
    id: 'fur_futon',
    kind: 'furniture',
    name: 'Futon',
    description: 'A couch by day. Also a couch by night.',
    rarity: 'rare',
    price: 350,
    art: piece(32, 16, (s) => {
      s.box(2, 0, 28, 9, 'z', 'i', 'd'); // back
      s.fill(15, 1, 2, 7, 'k');
      s.box(0, 4, 4, 10, 'z', 'i', 'd').box(28, 4, 4, 10, 'z', 'i', 'd'); // arms
      s.box(3, 8, 26, 6, 'i', 'w', 'z'); // seat
      s.fill(15, 9, 2, 4, 'z');
      s.fill(2, 14, 2, 2, 'k').fill(28, 14, 2, 2, 'k');
    }),
  },
  {
    id: 'fur_shag_rug',
    kind: 'furniture',
    name: 'Shag Rug',
    description: 'Covers the stain. Do not ask about the stain.',
    rarity: 'common',
    price: 90,
    art: piece(32, 16, (s) => {
      s.box(1, 5, 30, 10, 'p', 'q', 'r');
      s.box(5, 7, 22, 6, 'y', 'c', 'g');
      s.box(10, 9, 12, 2, 'p');
      for (let x = 2; x < 30; x += 3) s.dot(x, 4, 'k').dot(x, 15, 'k');
    }),
  },
  {
    id: 'fur_box_fan',
    kind: 'furniture',
    name: 'Box Fan',
    description: 'The whole climate system, September and May.',
    rarity: 'common',
    price: 60,
    art: piece(16, 16, (s) => {
      s.box(1, 0, 14, 15, 'w', undefined, 'f');
      s.box(3, 2, 10, 10, 'd');
      s.rows(4, 3, ['a  aa  a', ' a aa a ', '  aaaa  ', 'aaawwaaa', 'aaawwaaa', '  aaaa  ', ' a aa a ', 'a  aa  a']);
      s.fill(3, 13, 2, 1, 'r');
      s.fill(2, 15, 3, 1, 'k').fill(11, 15, 3, 1, 'k');
    }),
  },
  {
    id: 'fur_snack_cart',
    kind: 'furniture',
    name: 'Microwave Cart',
    description: 'Ninety seconds from dinner.',
    rarity: 'common',
    price: 140,
    art: piece(16, 24, (s) => {
      s.box(1, 0, 14, 9, 'f', 'w', 't'); // microwave
      s.box(2, 2, 8, 5, 'd');
      s.fill(3, 3, 6, 3, 'g');
      s.fill(11, 2, 2, 1, 'l').fill(11, 4, 2, 1, 's').fill(11, 6, 2, 1, 's');
      s.box(0, 9, 16, 3, 'g', 'c', 'n'); // shelf
      s.fill(1, 12, 2, 10, 'k').fill(13, 12, 2, 10, 'k');
      s.box(0, 17, 16, 3, 'g', 'c', 'n');
      s.box(4, 13, 4, 4, 'r', 'q').box(9, 14, 3, 3, 'y', 'c'); // cups of noodles
      s.fill(1, 22, 2, 2, 's').fill(13, 22, 2, 2, 's');
    }),
  },
  {
    id: 'fur_cabinet',
    kind: 'furniture',
    name: 'Arcade Cabinet',
    description: 'Free play. The high score is yours until a friend visits.',
    rarity: 'epic',
    price: 600,
    art: piece(16, 32, (s) => {
      s.box(1, 0, 14, 32, 'b', 'e', 'd');
      s.box(2, 1, 12, 5, 'y', 'c', 'g'); // marquee
      s.fill(4, 3, 8, 1, 'r');
      s.box(3, 7, 10, 9, 'k'); // screen
      s.rows(4, 8, ['pp    aa', 'pp    aa', '   ww   ', '   ww   ', 'l      y', 'll    yy', 'lll  yyy']);
      s.box(1, 16, 14, 5, 's', 't', 'd'); // panel
      s.fill(4, 17, 1, 2, 'r').fill(3, 17, 3, 1, 'r');
      s.fill(8, 18, 2, 1, 'y').fill(11, 18, 2, 1, 'p');
      s.box(4, 23, 8, 5, 'd');
      s.fill(6, 25, 4, 1, 'y');
      s.fill(1, 31, 3, 1, 'k').fill(12, 31, 3, 1, 'k');
    }),
  },
  {
    id: 'fur_moving_box',
    kind: 'furniture',
    name: 'Moving Box',
    description: 'Labelled MISC. It is all misc.',
    rarity: 'common',
    price: 50,
    art: piece(16, 16, (s) => {
      s.box(1, 3, 14, 13, 'g', 'c', 'n');
      s.rows(0, 0, ['  kkkkk  kkkkk  ', ' kgggggkkgggggk ', 'kgggggggggggggnk', 'kkkkkkkkkkkkkkkk']);
      s.fill(7, 4, 2, 6, 'w');
      s.fill(4, 12, 8, 1, 'n');
    }),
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

  // ---- Floors and wallpapers: one of each is laid at a time ----------------------------------------
  { id: 'flr_checker', kind: 'floor', name: 'Dining Hall Tile', description: 'Mopped nightly, in theory.', rarity: 'common', price: 80, art: pattern('checker', '#cfcbe0', '#4a4f80') },
  { id: 'flr_boards', kind: 'floor', name: 'Gym Floor', description: 'Squeaks under sneakers.', rarity: 'common', price: 100, art: pattern('stripes', '#e89a14', '#a85a2e') },
  { id: 'flr_carpet', kind: 'floor', name: 'Lounge Carpet', description: 'A pattern chosen to hide everything.', rarity: 'common', price: 60, art: pattern('dots', '#0a6e6e', '#5fe0cf') },
  { id: 'flr_grid', kind: 'floor', name: 'Lab Floor', description: 'Graph paper you can stand on.', rarity: 'common', price: 120, art: pattern('grid', '#1e2456', '#51e9f4') },
  { id: 'wpr_fresh_paint', kind: 'wallpaper', name: 'Fresh Paint', description: 'One coat over thirty years of tape marks.', rarity: 'common', price: 50, art: pattern('solid', '#ffb35c') },
  { id: 'wpr_pinstripe', kind: 'wallpaper', name: 'Pinstripe', description: 'Makes a low ceiling look like a choice.', rarity: 'common', price: 90, art: pattern('stripes', '#4f2496', '#8a45d6') },
  { id: 'wpr_glow_stars', kind: 'wallpaper', name: 'Glow Stars', description: 'Stuck up by a previous tenant. They stay.', rarity: 'common', price: 150, art: pattern('stars', '#0b0d1c', '#fff3a6', '#51e9f4') },
  { id: 'wpr_swell', kind: 'wallpaper', name: 'Swell', description: 'For rooms a long way from any beach.', rarity: 'common', price: 110, art: pattern('waves', '#1ea7c9', '#c2fbff') },
];
