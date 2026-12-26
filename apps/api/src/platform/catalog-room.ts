// apps/api — the room's shelf (docs/ROOM.md §3): furniture, wall pieces, floors and wallpapers.
//
// Like the rest of the catalog this is data our one renderer draws. The furniture is drawn in
// `room-furniture.ts` and the wall pieces in `room-walls.ts`, both twice as fine as the room and lit from
// the upper left, so any two sit together. The room's pins are drawn here, flat, on 16 cells (`piece`).
import type { art } from '@quad/core';
import type { CatalogItem } from '@quad/db';
import { FURNITURE } from './room-furniture.js';
import { WALL } from './room-walls.js';

const K = '#0b0d1c'; // ink
const C = {
  k: K,
  d: '#1e2456', // dusk
  t: '#8a8fb5', // steel
  f: '#cfcbe0', // fog
  w: '#f7f4ea', // paper
  c: '#fff3a6', // cream
  y: '#ffd635', // yellow
  g: '#e89a14', // gold
  u: '#c9480f', // rust
  n: '#a85a2e', // brown
  m: '#6b3a1e', // walnut
  r: '#f0384c', // red
  p: '#ff4d8f', // pink
  q: '#ff9cc0', // rose
  a: '#51e9f4', // cyan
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
  // ---- Furniture: stands on the floor, drawn corner-on from solids (room-furniture.ts) -------------
  {
    id: 'fur_twin_xl',
    kind: 'furniture',
    name: 'Twin XL',
    description: 'Extra long. The sheets from home do not fit.',
    rarity: 'common',
    price: 0,
    art: FURNITURE.fur_twin_xl,
  },
  {
    id: 'fur_dorm_desk',
    kind: 'furniture',
    name: 'Dorm Desk',
    description: 'Issued with the room. Someone carved a year into it.',
    rarity: 'common',
    price: 0,
    art: FURNITURE.fur_dorm_desk,
  },
  {
    id: 'fur_desk_chair',
    kind: 'furniture',
    name: 'Desk Chair',
    description: 'Rocks back exactly once.',
    rarity: 'common',
    price: 0,
    art: FURNITURE.fur_desk_chair,
  },
  {
    id: 'fur_fern',
    kind: 'furniture',
    name: 'Move-in Fern',
    description: 'A gift from whoever had the room before.',
    rarity: 'common',
    price: 0,
    art: FURNITURE.fur_fern,
  },
  {
    id: 'fur_mini_fridge',
    kind: 'furniture',
    name: 'Mini Fridge',
    description: 'Holds one pizza box, sideways.',
    rarity: 'common',
    price: 120,
    art: FURNITURE.fur_mini_fridge,
  },
  {
    id: 'fur_bookshelf',
    kind: 'furniture',
    name: 'Bookshelf',
    description: 'Three shelves of books you will sell back in May.',
    rarity: 'rare',
    price: 250,
    art: FURNITURE.fur_bookshelf,
  },
  {
    id: 'fur_floor_lamp',
    kind: 'furniture',
    name: 'Floor Lamp',
    description: 'Warmer than the ceiling light, which is not hard.',
    rarity: 'common',
    price: 100,
    art: FURNITURE.fur_floor_lamp,
  },
  {
    id: 'fur_beanbag',
    kind: 'furniture',
    name: 'Beanbag',
    description: 'Easy to get into.',
    rarity: 'common',
    price: 80,
    art: FURNITURE.fur_beanbag,
  },
  {
    id: 'fur_crt',
    kind: 'furniture',
    name: 'Lounge TV',
    description: 'Came with the building. Has one channel and it is the game.',
    rarity: 'rare',
    price: 300,
    art: FURNITURE.fur_crt,
  },
  {
    id: 'fur_laundry',
    kind: 'furniture',
    name: 'Laundry Mountain',
    description: 'Clean or not is anyone’s guess.',
    rarity: 'common',
    price: 50,
    art: FURNITURE.fur_laundry,
  },
  {
    id: 'fur_guitar',
    kind: 'furniture',
    name: 'Thrift Guitar',
    description: 'Knows four chords. You know three.',
    rarity: 'rare',
    price: 220,
    art: FURNITURE.fur_guitar,
  },
  {
    id: 'fur_futon',
    kind: 'furniture',
    name: 'Futon',
    description: 'A couch by day. Also a couch by night.',
    rarity: 'rare',
    price: 350,
    art: FURNITURE.fur_futon,
  },
  {
    id: 'fur_shag_rug',
    kind: 'furniture',
    name: 'Shag Rug',
    description: 'Covers the stain. Do not ask about the stain.',
    rarity: 'common',
    price: 90,
    art: FURNITURE.fur_shag_rug,
  },
  {
    id: 'fur_box_fan',
    kind: 'furniture',
    name: 'Box Fan',
    description: 'The whole climate system, September and May.',
    rarity: 'common',
    price: 60,
    art: FURNITURE.fur_box_fan,
  },
  {
    id: 'fur_snack_cart',
    kind: 'furniture',
    name: 'Microwave Cart',
    description: 'Ninety seconds from dinner.',
    rarity: 'common',
    price: 140,
    art: FURNITURE.fur_snack_cart,
  },
  {
    id: 'fur_cabinet',
    kind: 'furniture',
    name: 'Arcade Cabinet',
    description: 'Free play. The high score is yours until a friend visits.',
    rarity: 'epic',
    price: 600,
    art: FURNITURE.fur_cabinet,
  },
  {
    id: 'fur_moving_box',
    kind: 'furniture',
    name: 'Moving Box',
    description: 'Labelled MISC. It is all misc.',
    rarity: 'common',
    price: 50,
    art: FURNITURE.fur_moving_box,
  },
  {
    id: 'fur_milk_crate',
    kind: 'furniture',
    name: 'Milk Crate',
    description: 'Borrowed from behind the dining hall. Indefinitely.',
    rarity: 'common',
    price: 50,
    art: FURNITURE.fur_milk_crate,
  },
  {
    id: 'fur_footlocker',
    kind: 'furniture',
    name: 'Footlocker',
    description: 'Holds everything you own. It is not much.',
    rarity: 'rare',
    price: 220,
    art: FURNITURE.fur_footlocker,
  },
  {
    id: 'fur_speaker',
    kind: 'furniture',
    name: 'Party Speaker',
    description: 'Quiet hours start at eleven. It does not know that.',
    rarity: 'rare',
    price: 280,
    art: FURNITURE.fur_speaker,
  },

  // ---- Wall pieces: hang on the wall ---------------------------------------------------------------
  {
    id: 'wal_whiteboard',
    kind: 'wall',
    name: 'Whiteboard',
    description: 'Says BACK IN 5 since the first week.',
    rarity: 'common',
    price: 0,
    art: WALL.wal_whiteboard,
  },
  {
    id: 'wal_pennant',
    kind: 'wall',
    name: 'Pennant',
    description: 'For the team, whichever one is winning.',
    rarity: 'common',
    price: 60,
    art: WALL.wal_pennant,
  },
  {
    id: 'wal_clock',
    kind: 'wall',
    name: 'Wall Clock',
    description: 'Five minutes fast, so you are only ten minutes late.',
    rarity: 'common',
    price: 80,
    art: WALL.wal_clock,
  },
  {
    id: 'wal_string_lights',
    kind: 'wall',
    name: 'String Lights',
    description: 'Against the housing rules in a way nobody checks.',
    rarity: 'rare',
    price: 200,
    art: WALL.wal_string_lights,
  },
  {
    id: 'wal_gig_poster',
    kind: 'wall',
    name: 'Gig Poster',
    description: 'A basement show. You were there or you say you were.',
    rarity: 'common',
    price: 100,
    art: WALL.wal_gig_poster,
  },
  {
    id: 'wal_shelf',
    kind: 'wall',
    name: 'Floating Shelf',
    description: 'Rated for ten pounds. Holding eleven.',
    rarity: 'common',
    price: 120,
    art: WALL.wal_shelf,
  },
  {
    id: 'wal_door_mirror',
    kind: 'wall',
    name: 'Door Mirror',
    description: 'Twelve dollars. Makes the room twice the size.',
    rarity: 'common',
    price: 90,
    art: WALL.wal_door_mirror,
  },
  {
    id: 'wal_open_sign',
    kind: 'wall',
    name: 'Late Sign',
    description: 'Lit means come in. Dark means it is finals.',
    rarity: 'epic',
    price: 500,
    art: WALL.wal_open_sign,
  },

  {
    id: 'wal_calendar',
    kind: 'wall',
    name: 'Wall Calendar',
    description: 'Still on the month you moved in.',
    rarity: 'common',
    price: 70,
    art: WALL.wal_calendar,
  },
  {
    id: 'wal_tapestry',
    kind: 'wall',
    name: 'Sunset Tapestry',
    description: 'Covers the mark the last tenant left.',
    rarity: 'rare',
    price: 220,
    art: WALL.wal_tapestry,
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
  { id: 'fur_party_snowman', kind: 'furniture', name: 'Indoor Snowman', description: 'Against housing rules. Melts by March.', rarity: 'rare', price: null, art: FURNITURE.fur_party_snowman },
  { id: 'fur_party_punch', kind: 'furniture', name: 'Punch Table', description: 'Nobody knows who made it. Everybody had some.', rarity: 'rare', price: 200, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: FURNITURE.fur_party_punch },
  { id: 'fur_party_disco', kind: 'furniture', name: 'Mirror Ball', description: 'Turns a desk lamp into a dance floor.', rarity: 'rare', price: 320, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: FURNITURE.fur_party_disco },
  { id: 'fur_party_cake', kind: 'furniture', name: 'Sheet Cake', description: 'Says CONGRATS. Nobody asked on what.', rarity: 'common', price: 140, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: FURNITURE.fur_party_cake },
  { id: 'fur_party_ice', kind: 'furniture', name: 'Ice Sculpture', description: 'Meant to be a swan. Returned as a puddle.', rarity: 'epic', price: 500, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: FURNITURE.fur_party_ice },
  { id: 'fur_party_balloons', kind: 'furniture', name: 'Balloon Bunch', description: 'Three left by Sunday, one by Tuesday.', rarity: 'common', price: 90, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: FURNITURE.fur_party_balloons },
  { id: 'fur_party_cocoa', kind: 'furniture', name: 'Cocoa Stand', description: 'Free refills until the urn runs dry.', rarity: 'rare', price: 360, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: FURNITURE.fur_party_cocoa },
  { id: 'wal_party_bunting', kind: 'wall', name: 'Party Bunting', description: 'Hung with the tape you are not meant to use.', rarity: 'common', price: 70, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: WALL.wal_party_bunting },
  { id: 'wal_party_flake', kind: 'wall', name: 'Paper Snowflake', description: 'Cut from a syllabus, which finally got used.', rarity: 'common', price: 50, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: WALL.wal_party_flake },
  { id: 'wal_party_lights', kind: 'wall', name: 'Paper Lanterns', description: 'Up since the party. Nobody will take them down.', rarity: 'rare', price: 200, availableFrom: PARTY_FROM, availableUntil: PARTY_UNTIL, art: WALL.wal_party_lights },
];
