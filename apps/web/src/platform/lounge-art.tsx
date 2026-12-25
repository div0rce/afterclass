// apps/web — the dorm lounge first run happens in (docs/FRONTEND.md §9b), drawn on the characters' own
// grid: one unit here is one cell of a person (docs/CHARACTER.md §3), so the people, the couch and what is
// on the screen are one picture. x runs from the middle of the couch and y down from the string lights.
// These are the parts, each drawn still; lounge.tsx says who does what, and when.
import { memo, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { DEFAULT_PALETTE } from '@quad/config';
import { character } from '@quad/core';
import { RoomPerson } from './character';

const INK = character.INK;
const PINK = '#ff4d8f';
const YELLOW = '#ffd635';
const CYAN = '#51e9f4';
const PAPER = '#f7f4ea';

/** The world's size in cells: what a scene of any shape is cut out of. */
export const WORLD = { left: -200, top: -130, width: 400, height: 330 } as const;
/** Where everybody sits: the middle of each cushion, from the left. The third one is yours. */
export const SEATS = [-47, -16, 16, 47] as const;
export const YOURS = SEATS[2];
/** The height of a seated face, and of anything that should be level with one. */
export const FACE_Y = 102;

/* ---- Drawing in cells ------------------------------------------------------------------------------------ */

type Paints = Readonly<Record<string, string>>;
interface Drawn {
  readonly paths: readonly { readonly fill: string; readonly d: string }[];
}

/** A picture from rows of letters: every letter is a color, and a dot is nothing. */
function drawn(rows: readonly string[], paints: Paints): Drawn {
  const w = rows[0]!.length;
  return { paths: character.paths({ w, h: rows.length, cells: rows.flatMap((row) => [...row].map((c) => paints[c] ?? null)) }) };
}

const Cells = ({ of }: { readonly of: Drawn }): ReactElement => (
  <>
    {of.paths.map(({ fill, d }) => (
      <path key={fill} d={d} fill={fill} />
    ))}
  </>
);

/** A drawing at x, y, each of its cells `k` of the lounge's. */
function At({ of, x, y, k = 1 }: { readonly of: Drawn; readonly x: number; readonly y: number; readonly k?: number }): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <Cells of={of} />
    </g>
  );
}

/** A block with an ink edge and its corners cut, the way everything in the lounge is built. */
function Block({ x, y, w, h, fill, light, dark }: { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly fill: string; readonly light?: string; readonly dark?: string }): ReactElement {
  return (
    <>
      <path d={`M${x + 2} ${y}h${w - 4}v1h1v1h1v${h - 4}h-1v1h-1v1h-${w - 4}v-1h-1v-1h-1v-${h - 4}h1v-1h1z`} fill={INK} />
      <path d={`M${x + 2} ${y + 1}h${w - 4}v1h1v${h - 4}h-1v1h-${w - 4}v-1h-1v-${h - 4}h1z`} fill={fill} />
      {light ? <path d={`M${x + 2} ${y + 1}h${w - 4}v1h-${w - 4}z`} fill={light} /> : null}
      {dark ? <path d={`M${x + 2} ${y + h - 3}h${w - 4}v2h-${w - 4}z`} fill={dark} /> : null}
    </>
  );
}

/* ---- The board on the screen ------------------------------------------------------------------------------ */

/** Quad's own colors, by the names its palette gives them. */
export const quad = (name: string): string => DEFAULT_PALETTE.colors.find((c) => c.name === name)!.hex;
const BOARD: Paints = { R: quad('Red'), C: quad('Coral'), W: quad('White'), K: quad('Black'), O: quad('Orange'), P: quad('Pink'), Y: quad('Gold'), G: quad('Green'), L: quad('Lime'), S: quad('Sky'), V: quad('Violet'), B: quad('Brown') };

/** What the campus draws: boards of 16 by 9 pixels. The first is the one you finish. */
export const PICTURES = [
  ['S..............Y', 'SS..RR....RR..YY', '...RCCR..RRRR...', '...RCRRRRRRRR...', '...RRRRRRRRRR...', 'V...RRRRRRRR...V', 'VV...RRRRRR...VV', 'LLL...RRRR...LLL', 'GGGGG..RR..GGGGG'],
  ['....O......O....', '....OO....OO....', '....OOOOOOOO....', '....OKOOOOKO....', 'S...OOOPPOOO...S', 'SS..WWOKKOWW..SS', '.....OOOOOO.....', 'LL.OOOOOOOOOO.LL', 'GGGGGGGGGGGGGGGG'],
  ['P....YYYYYY....P', '....YYYYYYYY....', '...YYYKYYKYYY...', '...YYYKYYKYYY...', '...YYYYYYYYYY...', '...YKYYYYYYKY...', '...YYKKKKKKYY...', 'V...YYYYYYYY...V', 'VV...YYYYYY...VV'],
] as const;
/** The pixel left for you: the middle of the heart. */
export const HOLE = { x: 7, y: 4 } as const;
const BOARD_W = 16;
const PIXEL = 6;

/** The order a picture's pixels land in: scattered, as a campus places them, and always the same. */
const ORDER: readonly (readonly number[])[] = PICTURES.map((rows) =>
  [...rows.join('')]
    .flatMap((c, i) => (c === '.' ? [] : [i]))
    .sort((a, b) => ((a * 7919 + 13) % 101) - ((b * 7919 + 13) % 101) || a - b),
);
/** How many pixels a picture takes. */
export const pixelsOf = (picture: number): number => ORDER[picture]!.length;

/** What your pixel knocks loose as it lands, the way Quad's own does: how far each chip goes, how high it is tossed, half its width. */
const CHIPS = [
  [-16, 10, 2],
  [-11, 16, 3],
  [-6, 8, 2],
  [-3, 19, 2],
  [3, 14, 3],
  [7, 20, 2],
  [12, 9, 3],
  [17, 13, 2],
] as const;

const GRID = [...Array.from({ length: BOARD_W - 1 }, (_, i) => `M${(i + 1) * PIXEL} 0v54h1v-54z`), ...Array.from({ length: 8 }, (_, i) => `M0 ${(i + 1) * PIXEL}h96v1h-96z`)].join('');

/** A board with its first `placed` pixels down. With `hole`, one is left for you: `mine` fills it, and without one it waits, empty. */
export function Board({ picture, placed, hole = false, mine, beat = 0 }: { readonly picture: number; readonly placed: number; readonly hole?: boolean; readonly mine?: string | null; readonly beat?: number }): ReactElement {
  const down = new Set(ORDER[picture]!.slice(0, placed));
  const at = HOLE.y * BOARD_W + HOLE.x;
  // The pixel you gave the first picture stays yours every time it comes round.
  const yours = picture === 0 && mine ? '*' : null;
  const board = PICTURES[picture]!.map((row, y) =>
    [...row]
      .map((c, x) => {
        const i = y * BOARD_W + x;
        if (!down.has(i) || (hole && i === at)) return '.';
        return i === at ? (yours ?? c) : c;
      })
      .join(''),
  );
  const [hx, hy] = [HOLE.x * PIXEL, HOLE.y * PIXEL];
  return (
    <>
      <path d="M0 0h96v54h-96z" fill="#fff" />
      <path d={GRID} fill="#e4e7f0" />
      <At of={drawn(board, mine ? { ...BOARD, '*': mine } : BOARD)} x={0} y={0} k={PIXEL} />
      {hole ? (
        // A new color is a new pixel: it falls again.
        <g key={mine ?? 'open'} className={mine ? 'lg-mine' : undefined}>
          <path d={`M${hx - 2} ${hy - 2}h${PIXEL + 4}v${PIXEL + 4}h-${PIXEL + 4}z`} fill={INK} />
          <path d={`M${hx - 1} ${hy - 1}h${PIXEL + 2}v${PIXEL + 2}h-${PIXEL + 2}z`} fill={beat % 2 ? YELLOW : PAPER} />
          <path d={`M${hx} ${hy}h${PIXEL}v${PIXEL}h-${PIXEL}z`} fill={mine ?? (beat % 2 ? '#fff' : '#d5d9e6')} />
        </g>
      ) : null}
      {hole && mine ? (
        <g key={`${mine} chips`} transform={`translate(${hx + PIXEL / 2} ${hy + PIXEL / 2})`}>
          {CHIPS.map(([far, toss, size], i) => (
            <g key={far} className="lg-chip" style={{ '--far': `${far}px`, '--toss': `${-toss}px` } as CSSProperties}>
              <path d={`M-${size} -${size}h${2 * size}v${2 * size}h-${2 * size}z`} fill={INK} />
              <path d={`M${1 - size} ${1 - size}h${2 * size - 2}v${2 * size - 2}h-${2 * size - 2}z`} fill={i % 3 === 1 ? '#fff' : mine} />
            </g>
          ))}
        </g>
      ) : null}
    </>
  );
}

/* ---- The daily on the screen ------------------------------------------------------------------------------ */

const FOOD: Paints = { k: INK, c: '#e39a3b', y: '#ffd976', r: '#e2402f', d: '#b52c22', w: '#fff7e4', b: '#c98b52', s: '#8c5a31', g: '#3fae4e', e: '#217a35', o: '#ffb52e', h: '#ffdf6b' };
/** The three answers to the practice question, 14 cells square: what goes on a pizza. */
const TOPPINGS = {
  pepperoni: ['..............', '....kkkkkk....', '..kkrrrrrrkk..', '.krrrrddrrrrk.', '.krrrrrrrrrrk.', 'krrdrrrrrddrrk', 'krrrrrrrrrrrrk', 'krrrrddrrrrrrk', 'krrrrrrrrrdrrk', 'krdrrrrrrrrrrk', '.krrrrrrddrrk.', '.krrrdrrrrrrk.', '..kkrrrrrrkk..', '....kkkkkk....'],
  mushroom: ['..............', '....kkkkkk....', '..kkwwwwwwkk..', '.kwwwwwwwwwwk.', 'kwwbbwwwwbbwwk', 'kwwbbwwwwbbwwk', 'kwwwwwbbwwwwwk', 'kbwwwwbbwwwwbk', '.kkkkkkkkkkkk.', '....kwwwwk....', '....kwwwbk....', '....kwwwbk....', '....kwwbbk....', '.....kkkk.....'],
  pineapple: ['...k.kggk.k...', '..kgkkggkkgk..', '..kggkggkggk..', '...kkgggekk...', '....kkeekk....', '...kkkkkkkk...', '..khohohohok..', '.kohohohohohk.', '.khohohohohok.', '.kohohohohohk.', '.khohohohohok.', '.kohohohohohk.', '..khohohohok..', '...kkkkkkkk...'],
} as const;
export type Topping = keyof typeof TOPPINGS;
export const TOPPING_NAMES: Readonly<Record<Topping, string>> = { pepperoni: 'Pepperoni', mushroom: 'Mushroom', pineapple: 'Pineapple' };
const FOODS = Object.fromEntries(Object.entries(TOPPINGS).map(([k, rows]) => [k, drawn(rows, FOOD)])) as Record<Topping, Drawn>;

/** One topping on its own, for the key that picks it. */
export function ToppingArt({ kind }: { readonly kind: Topping }): ReactElement {
  return (
    <svg className="ac-pixels" viewBox="0 0 14 14" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <Cells of={FOODS[kind]} />
    </svg>
  );
}

const PIZZA = drawn(
  [
    '..........kkkkkkkk..........',
    '.......kkkcccccccckkk.......',
    '.....kkcccyyyyyyyycccskk....',
    '....kccyyyyyrryyyyyyyyccsk..',
    '...kcyyyyyyrrrryyyyyyyyycsk.',
    '..kcyyrryyyrrrryyyyyrryyycsk',
    '..kcyrrrryyyrryyyyyrrrryyycs',
    '.kcyyrrrryyyyyyyyyyrrrryyyck',
    '.kcyyyrryyyyyyyyyyyyrryyyyck',
    '.kcyyyyyyyyyyrryyyyyyyyyyyck',
    '.kcyyyyyyyyyrrrryyyyyyyyyyck',
    '.kcyyyrryyyyrrrryyyyyrryyyck',
    '..kcyrrrryyyyrryyyyyrrrryyck',
    '..kcyrrrryyyyyyyyyyyrrrryck.',
    '...kcyrryyyyyrryyyyyyrryck..',
    '....kccyyyyyrrrryyyyyycck...',
    '.....kkccyyyyrryyyyycckk....',
    '.......kkcccccccccccskk.....',
    '.........kkkkkkkkkkkk.......',
  ],
  FOOD,
);

/** The daily's question, or what your answer was worth: a hundred when nobody else gave it, ten when everybody did. */
export function DailyScreen({ score }: { readonly score: number | null }): ReactElement {
  return (
    <>
      <path d="M0 0h96v54h-96z" fill="#ff7a2f" />
      <path d="M0 0h96v6h-96zM0 12h96v6h-96zM0 24h96v6h-96zM0 36h96v6h-96zM0 48h96v6h-96z" fill="#f26a20" />
      {score === null ? (
        <>
          <At of={PIZZA} x={34} y={17} />
          <text x="48" y="12" className="lg-word" fontSize="8.5">
            Name a topping
          </text>
        </>
      ) : (
        <text x="48" y="34" className="lg-word lg-score" fontSize="25">
          {`+${score}`}
        </text>
      )}
    </>
  );
}

/** What somebody said, over their head: their answer in a paper bubble. */
export function Said({ x, y, kind }: { readonly x: number; readonly y: number; readonly kind: Topping }): ReactElement {
  return (
    <g className="lg-pop">
      <Block x={x - 11} y={y - 26} w={22} h={20} fill={PAPER} />
      <path d={`M${x - 3} ${y - 7}h6v2h-1v2h-1v2h-2v-2h-1v-2h-1z`} fill={INK} />
      <path d={`M${x - 2} ${y - 8}h4v3h-1v2h-2v-2h-1z`} fill={PAPER} />
      <At of={FOODS[kind]} x={x - 7} y={y - 23} />
    </g>
  );
}

/* ---- The room on the screen -------------------------------------------------------------------------------- */

const HOME: Paints = { k: INK, y: YELLOW, h: '#fff3b0', b: '#8c5a31', d: '#5f3a1d', g: '#3fae4e', e: '#217a35', r: PINK, p: '#c92f6c', q: '#ff9cc0', c: CYAN, t: '#1f9fb0', w: PAPER, s: '#2a2178' };
// The room itself, corner on like the real one (docs/ROOM.md §2): u runs down to the right along one wall, v
// down to the left along the other, z up, and two cells across go with each one down.
const [SW, SH] = [96, 54];
const CORNER = { x: 48, y: 23 } as const;
const SIDE = 22;
const TALL = 21;
type Box = readonly [u: number, v: number, z: number, du: number, dv: number, dz: number];

/** What a cell of the screen shows of a box: its top, the side facing right, the side facing left, or nothing. */
function face([u, v, z, du, dv, dz]: Box, px: number, py: number): 0 | 1 | 2 | null {
  const across = (px + 0.5 - CORNER.x) / 2;
  const down = py + 0.5 - CORNER.y;
  const [tu, tv] = [(down + z + dz + across) / 2, (down + z + dz - across) / 2];
  if (tu >= u && tu < u + du && tv >= v && tv < v + dv) return 0;
  const rv = u + du - across;
  const rz = u + du + rv - down;
  if (rv >= v && rv < v + dv && rz >= z && rz < z + dz) return 1;
  const lu = v + dv + across;
  const lz = lu + v + dv - down;
  return lu >= u && lu < u + du && lz >= z && lz < z + dz ? 2 : null;
}

type Paint3 = readonly [top: string | null, right: string | null, left: string | null];
type Put = (box: Box, paints: Paint3, edge?: boolean) => void;

/** Boxes painted onto the screen's cells, far ones first. An edged one gets a line of ink around it. */
function built(under: string | null, build: (put: Put) => void): Drawn {
  const cells: (string | null)[] = Array.from({ length: SW * SH }, () => under);
  build((box, paints, edge = true) => {
    const on = cells.map((_, i) => {
      const f = face(box, i % SW, Math.floor(i / SW));
      return f === null ? null : paints[f];
    });
    on.forEach((color, i) => {
      if (!color) return;
      const x = i % SW;
      const rim = edge && ((x > 0 && !on[i - 1]) || (x < SW - 1 && !on[i + 1]) || (i >= SW && !on[i - SW]) || (i + SW < on.length && !on[i + SW]));
      cells[i] = rim ? INK : color;
    });
  });
  return { paths: character.paths({ w: SW, h: SH, cells }) };
}

const WOOD: Paint3 = ['#c98b52', '#8c5a31', '#a56c3d'];
const SHEET: Paint3 = ['#fff', '#d5d9e6', PAPER];

/** The room before you put anything in it. The bed is there from the start, as it is in the real one. */
const dormRoom = (): Drawn =>
  built('#17113f', (put) => {
    // The floor, and the two walls: seen from inside, each is the near side of a thin box behind it.
    put([0, 0, -1, SIDE, SIDE, 1], ['#e0a56a', null, null], false);
    for (let u = 0; u < SIDE; u += 4) put([u, 0, -1, 0.6, SIDE, 1], ['#c98b52', null, null], false);
    put([-1, 0, 0, 1, SIDE, TALL], [null, '#6d5be0', null], false);
    put([0, -1, 0, SIDE, 1, TALL], [null, null, '#8673f5'], false);
    put([-1, 0, 0, 1, SIDE, 1.5], [null, PAPER, null], false);
    put([0, -1, 0, SIDE, 1, 1.5], [null, null, PAPER], false);
    put([-1, 9, 10, 1, 9, 9], [null, '#9ff4fa', null]);
    put([0, -1, 9, 7, 1, 9], [null, null, YELLOW]);
    put([2.6, -1, 11.5, 2.6, 1, 4], [null, null, PINK], false);
    put([8, 9, -1, 10, 10, 1], [CYAN, null, null], false);
    put([10, 0, 0, 13, 8, 3], ['#8c5a31', '#5f3a1d', '#8c5a31']);
    put([10, 0, 3, 13, 8, 2.5], SHEET);
    put([14.5, 0, 3, 9, 8.4, 3.2], [PINK, '#a52258', '#d93674']);
    put([10.6, 1, 5.5, 2.6, 6, 1.4], SHEET);
  });

const FERN = drawn(['....k...k..', '...kgk.kgk.', '.kkkggkggk.', 'kggkkgegkk.', 'kggggegggkk', '.kkgegkgggk', '...kgekkkk.', '..kkkekkk..', '..kwwwwwk..', '..kwwwwwk..', '..kwrwrwk..', '..kwwwwwk..', '...kwwwk...', '...kkkkk...'], HOME);

/**
 * Three pieces to put in the room. Every new player's room is given these (docs/ROOM.md §4), so what is
 * tried here is what is there on the first visit. `at` is the part of the screen a piece fills.
 */
const PIECES = {
  desk: {
    name: 'Desk',
    at: [11, 26, 30, 30],
    draw: () =>
      built(null, (put) => {
        put([0, 9.5, 0, 4.5, 1, 6], WOOD);
        put([0, 16.5, 0, 4.5, 1, 6], WOOD);
        put([0, 9, 6, 5.4, 9, 1.6], WOOD);
        put([0.6, 11.5, 7.6, 1, 4, 4], [INK, CYAN, INK]);
      }),
  },
  whiteboard: {
    name: 'Whiteboard',
    at: [63, 13, 24, 24],
    draw: () =>
      built(null, (put) => {
        put([8.6, -1, 7, 9.6, 1, 9.5], [null, null, '#fff']);
        put([10.4, -1, 12.4, 5, 1, 1], [null, null, PINK], false);
        put([10.4, -1, 10.2, 3.4, 1, 1], [null, null, '#1fa7b5'], false);
      }),
  },
  fern: { name: 'Fern', at: [23, 38, 16, 16], draw: (): Drawn => ({ paths: FERN.paths }) },
} as const;
export type Piece = keyof typeof PIECES;
export const PIECE_KEYS = Object.keys(PIECES) as readonly Piece[];
export const pieceName = (piece: Piece): string => PIECES[piece].name;
/** The fern is drawn flat and stood here; the others are built where they stand. */
const FERN_AT = { x: 25, y: 39 } as const;

const made = new Map<string, Drawn>();
function once(key: string, make: () => Drawn): Drawn {
  const known = made.get(key) ?? make();
  made.set(key, known);
  return known;
}

const PieceCells = ({ kind }: { readonly kind: Piece }): ReactElement => {
  const of = once(kind, PIECES[kind].draw);
  return kind === 'fern' ? <At of={of} x={FERN_AT.x} y={FERN_AT.y} /> : <Cells of={of} />;
};

/** One piece on its own, for the key that places it. */
export function PieceArt({ kind }: { readonly kind: Piece }): ReactElement {
  return (
    <svg className="ac-pixels" viewBox={PIECES[kind].at.join(' ')} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <PieceCells kind={kind} />
    </svg>
  );
}

/** Your dorm room, corner on: you in it, a bed, and what you have put there so far. */
export function DormScreen({ look, pieces }: { readonly look: string | null; readonly pieces: readonly Piece[] }): ReactElement {
  return (
    <>
      <Cells of={once('room', dormRoom)} />
      {PIECE_KEYS.filter((kind) => pieces.includes(kind)).map((kind) => (
        <g key={kind} className="lg-drop">
          <PieceCells kind={kind} />
        </g>
      ))}
      {look ? (
        <svg x="40" y="25" width="20" height="28" viewBox="0 0 20 28">
          <RoomPerson look={look} />
        </svg>
      ) : null}
    </>
  );
}

/* ---- The lounge itself --------------------------------------------------------------------------------------- */

const CABINET = drawn(
  [
    '..kkkkkkkkkkkkkkkkkkkk..',
    '.kyyyyyyyyyyyyyyyyyyyyk.',
    '.kyrryrryrryrryrryrryyk.',
    '.kyyyyyyyyyyyyyyyyyyyyk.',
    '.kkkkkkkkkkkkkkkkkkkkkk.',
    '.kttkkkkkkkkkkkkkkkkttk.',
    '.ktkssssssssssssssssktk.',
    '.ktkssccssssssssyyssktk.',
    '.ktkssccssssssssyyssktk.',
    '.ktkssssssrrssssssssktk.',
    '.ktkssssssrrssssssssktk.',
    '.ktkssssssssssccssssktk.',
    '.ktksyyssssssscccsssktk.',
    '.ktkssssssssssssssssktk.',
    '.kttkkkkkkkkkkkkkkkkttk.',
    'kkkkkkkkkkkkkkkkkkkkkkkk',
    'ktttktttttttttrtttytttck',
    'kttkrkttttttttttttttttck',
    'kkkkkkkkkkkkkkkkkkkkkkkk',
    '.kccccccccccccccccccttk.',
    '.kccccccccccccccccccttk.',
    '.kcccccckkkkkkccccccttk.',
    '.kcccccckyykykccccccttk.',
    '.kcccccckkkkkkccccccttk.',
    '.kccccccccccccccccccttk.',
    '.kccccccccccccccccccttk.',
    '.kccccccccccccccccccttk.',
    '.kccccccccccccccccccttk.',
    '.kccccccccccccccccccttk.',
    '.kkkkkkkkkkkkkkkkkkkkkk.',
  ],
  HOME,
);

/** Where the string of lights hangs, column by column: loops of 50 cells. */
const hang = (x: number): number => Math.round(-4 + 8 * (1 - ((((x + 225) % 50) - 25) / 25) ** 2));
const STRING = Array.from({ length: 200 }, (_, i) => `M${-200 + 2 * i} ${hang(-200 + 2 * i)}h2v1h-2z`).join('');
const BULBS = Array.from({ length: 40 }, (_, i) => ({ x: -195 + i * 10, y: hang(-195 + i * 10), color: [PINK, YELLOW, CYAN, '#a98bff'][i % 4]! }));

const Backdrop = memo(function Backdrop(): ReactElement {
  return (
    <>
      <path d="M-200 -130h400v248h-400z" fill="#3a2f9e" />
      <path d={Array.from({ length: 20 }, (_, i) => `M${-200 + i * 20} -130h10v248h-10z`).join('')} fill="#4035a8" />
      <path d="M-200 -130h400v14h-400z" fill="#2a2178" />
      <path d="M-200 92h400v26h-400z" fill="#2a2178" />
      <path d="M-200 91h400v2h-400zM-200 117h400v2h-400z" fill={INK} />
      <path d="M-200 93h400v1h-400z" fill="#5a4dc9" />
      <path d="M-200 119h400v81h-400z" fill="#5a3a86" />
      <path d="M-200 128h400v1h-400zM-200 140h400v1h-400zM-200 156h400v1h-400zM-200 176h400v1h-400z" fill="#482c70" />
      <path d="M-170 119h1v9h-1zM-96 119h1v9h-1zM104 119h1v9h-1zM-130 129h1v11h-1zM92 129h1v11h-1zM160 129h1v11h-1zM-110 141h1v15h-1zM120 141h1v15h-1zM-20 157h1v19h-1zM70 157h1v19h-1zM-150 157h1v19h-1z" fill="#482c70" />
      {/* The rug. */}
      <path d={Array.from({ length: 24 }, (_, i) => { const half = Math.round((104 * Math.sqrt(1 - ((i - 11.5) / 12.5) ** 2)) / 4) * 4; return `M-${half} ${134 + i}h${half * 2}v1h-${half * 2}z`; }).join('')} fill="#1fa7b5" />
      <path d={Array.from({ length: 18 }, (_, i) => { const half = Math.round((92 * Math.sqrt(1 - ((i - 8.5) / 9.5) ** 2)) / 4) * 4; return `M-${half} ${137 + i}h${half * 2}v1h-${half * 2}z`; }).join('')} fill={CYAN} />
      {/* A window on the night outside, for the screens wide enough to see it. */}
      <Block x={86} y={16} w={58} h={58} fill="#101a4a" />
      <path d="M90 58h12v-16h10v10h8v-20h12v14h8v24h-50z" fill="#1d2b70" />
      <path d="M94 50h2v2h-2zM98 54h2v2h-2zM105 46h2v2h-2zM114 56h2v2h-2zM123 38h2v2h-2zM127 44h2v2h-2zM123 50h2v2h-2zM135 52h2v2h-2z" fill={YELLOW} />
      <path d="M96 24h5v1h2v2h1v5h-1v2h-2v1h-5v-1h-2v-2h-1v-5h1v-2h2z" fill={PAPER} />
      <path d="M114 17h2v56h-2zM87 44h56v2h-56z" fill={INK} />
      <At of={FERN} x={92} y={89} k={3} />
      {/* The cabinet by the wall. */}
      <At of={CABINET} x={-154} y={43} k={3} />
      <path d={STRING} fill={INK} className="lg-string" />
      {/* The name, in tube light. */}
      <text x="0" y="-11" className="lg-sign lg-sign--back">
        AFTERCLASS
      </text>
      <text x="0" y="-12" className="lg-sign">
        AFTERCLASS
      </text>
      <Block x={-54} y={14} w={108} h={74} fill="#1a1440" light="#3a2f9e" />
      <path d="M-49 21h98v56h-98z" fill={INK} />
    </>
  );
});

/** The couch behind everybody. */
const Couch = memo(function Couch(): ReactElement {
  return (
    <>
      <path d="M-76 138h152v3h-152z" fill={INK} opacity="0.35" />
      <Block x={-68} y={99} w={136} h={36} fill="#d93674" light="#ff86b3" />
      <path d="M-34 101h1v24h-1zM0 101h1v24h-1zM33 101h1v24h-1z" fill="#a52258" />
      <Block x={-66} y={122} w={132} h={18} fill={PINK} light="#ff86b3" dark="#c92f6c" />
      <path d="M-32 123h1v13h-1zM0 123h1v13h-1zM31 123h1v13h-1z" fill="#a52258" />
      <Block x={-80} y={108} w={16} h={33} fill={PINK} light="#ff86b3" dark="#c92f6c" />
      <Block x={64} y={108} w={16} h={33} fill={PINK} light="#ff86b3" dark="#c92f6c" />
    </>
  );
});

/** The string of lights, half of them lit at a time. */
export const Bulbs = memo(function Bulbs({ odd }: { readonly odd: boolean }): ReactElement {
  return (
    <>
      {BULBS.map(({ x, y, color }, i) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <path d="M-2 1h4v5h-1v1h-2v-1h-1z" fill={INK} />
          <path d="M-1 2h2v4h-2z" fill={color} opacity={(i % 2 === 1) === odd ? 1 : 0.45} />
        </g>
      ))}
    </>
  );
});

/** The room, the couch, the lights and the screen with something on it. `label` is the word on the screen's frame. */
export function Stage({ label, screen, odd, children }: { readonly label: string; readonly screen: ReactNode; readonly odd: boolean; readonly children: ReactNode }): ReactElement {
  return (
    <>
      <Backdrop />
      <g className="lg-string">
        <Bulbs odd={odd} />
      </g>
      <svg x="-48" y="22" width="96" height="54" viewBox="0 0 96 54">
        {screen}
      </svg>
      <text x="0" y="85" className="lg-label">
        {label}
      </text>
      <Couch />
      {children}
    </>
  );
}

const ARROW = drawn(['....kkkkkk....', '....kyyyyk....', '....kyyyyk....', '....kyyyyk....', 'kkkkkyyyykkkkk', 'kyyyyyyyyyyyyk', '.kyyyyyyyyyyk.', '..kyyyyyyyyk..', '...kyyyyyyk...', '....kyyyyk....', '.....kyyk.....', '......kk......'], HOME);

/** The arrow over the open seat. */
export function Arrow({ up }: { readonly up: boolean }): ReactElement {
  return <At of={ARROW} x={YOURS - 7} y={up ? 97 : 101} />;
}

/** Paper falling when you are in. Each piece has its own column and its own start. */
export function Confetti({ beat }: { readonly beat: number }): ReactElement {
  return (
    <>
      {Array.from({ length: 36 }, (_, i) => {
        const x = -90 + ((i * 53) % 180);
        const y = -10 + ((i * 37 + beat * 9) % 150);
        const wide = (beat + i) % 2 === 0;
        return <path key={i} d={wide ? `M${x} ${y}h4v2h-4z` : `M${x} ${y}h2v4h-2z`} fill={[PINK, YELLOW, CYAN, '#a98bff', '#53e07b'][i % 5]!} />;
      })}
    </>
  );
}

/** A laugh, spelled out beside whoever is laughing. */
export function Ha({ x, y, tilt }: { readonly x: number; readonly y: number; readonly tilt: number }): ReactElement {
  return (
    <text x={x} y={y} className="lg-ha" transform={`rotate(${tilt} ${x} ${y})`}>
      HA
    </text>
  );
}
