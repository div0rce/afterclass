// apps/web — cover art for each Afterclass game, drawn in code as 3:4 posters (inline SVG, no image
// files). A cover owns its whole look: field color, artwork and title lettering. The part that moves
// carries an `ac-*` class that platform.css animates: under a pointer, and on a phone when it is that
// cover's turn (arcade-motion.tsx). A game can also bring a stage: the wide scene the arcade stands
// above its card in the week it is on top, whose moving part (`ac-st-*`) plays on any device.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { LATER_GAMES } from '@quad/config';
import { ROOMS } from './rooms';
import { ValentineCover } from './valentine-art';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';

/** How long after its neighbours a part starts its move (`--d`, read by platform.css). */
const after = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties;

function Poster({ field, children }: { readonly field: string; readonly children: ReactNode }) {
  return (
    <svg className="ac-art" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill={field} />
      {children}
    </svg>
  );
}

/**
 * A game's stage: a 2:1 scene that always shows whole, in the room above the game's card. Its ground is
 * drawn far past its own edges, so a stage of any shape is filled edge to edge and nothing is cut.
 */
function Scene({ ground, children }: { readonly ground: string; readonly children: ReactNode }) {
  return (
    <svg className="ac-stage" viewBox="0 0 600 300" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <rect x="-3000" y="-3000" width="6600" height="6300" fill={ground} />
      {children}
    </svg>
  );
}

// ---- QUAD: the cover is a canvas. Four pixel letters, a few rival pixels, one about to be placed.

const CELL = 20;
const GLYPHS = {
  Q: ['.###.', '#...#', '#.#.#', '#..#.', '.##.#'],
  U: ['#...#', '#...#', '#...#', '#...#', '.###.'],
  A: ['.###.', '#...#', '#####', '#...#', '#...#'],
  D: ['####.', '#...#', '#...#', '#...#', '####.'],
} as const;
type Placed = readonly [letter: keyof typeof GLYPHS, col: number, row: number];

/** Grid cells covered by pixel letters placed at the given columns and rows. */
const cellsOf = (letters: readonly Placed[]) =>
  letters.flatMap(([letter, col, row]) =>
    GLYPHS[letter].flatMap((line, y) => [...line].flatMap((ch, x) => (ch === '#' ? [[col + x, row + y] as const] : []))),
  );

const LETTER_CELLS = cellsOf([['Q', 2, 1], ['U', 8, 1], ['A', 2, 7], ['D', 8, 7]]);
export const WORDMARK_CELLS = cellsOf([['Q', 0, 0], ['U', 6, 0], ['A', 12, 0], ['D', 18, 0]]);

/** QUAD's own lettering, set on one line (the featured-game title). */
function QuadWordmark() {
  return (
    <svg className="ac-quad-wordmark" viewBox="0 0 23.4 5.4" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {WORDMARK_CELLS.map(([c, r]) => (
        <rect key={`s${c}-${r}`} x={c + 0.4} y={r + 0.4} width="1" height="1" fill="#850021" />
      ))}
      {WORDMARK_CELLS.map(([c, r]) => (
        <rect key={`l${c}-${r}`} x={c} y={r} width="1" height="1" fill="#fff" />
      ))}
    </svg>
  );
}

export const RIVAL_CELLS: readonly (readonly [col: number, row: number, color: string])[] = [
  [7, 2, '#ffd635'],
  [13, 4, INK],
  [0, 3, '#00cc78'],
  [1, 9, '#51e9f4'],
  [7, 10, '#00cc78'],
  [13, 10, '#ffd635'],
  [3, 13, '#ff99aa'],
  [4, 13, '#ff99aa'],
  [12, 14, INK],
];
const SWATCHES = ['#6d001a', '#ff4500', '#ffa800', '#ffd635', '#00cc78', '#00756f', '#2450a4', '#51e9f4', '#811e9f', '#ff99aa', '#ffffff'];
const GRID_LINES = [
  ...Array.from({ length: 14 }, (_, i) => `M${(i + 1) * CELL} 0V400`),
  ...Array.from({ length: 19 }, (_, i) => `M0 ${(i + 1) * CELL}H300`),
].join('');

function QuadCover() {
  return (
    <Poster field="#cc0033">
      <path d={GRID_LINES} stroke="#a30029" strokeWidth="1" />
      {LETTER_CELLS.map(([c, r]) => (
        <rect key={`s${c}-${r}`} x={c * CELL + 6} y={r * CELL + 6} width={CELL} height={CELL} fill="#850021" />
      ))}
      {LETTER_CELLS.map(([c, r]) => (
        <rect key={`l${c}-${r}`} x={c * CELL} y={r * CELL} width={CELL} height={CELL} fill="#fff" />
      ))}
      {RIVAL_CELLS.map(([c, r, color]) => (
        <rect key={`r${c}-${r}`} x={c * CELL} y={r * CELL} width={CELL} height={CELL} fill={color} />
      ))}
      {/* The pixel being placed, and the cursor placing it. */}
      <rect className="ac-q-drop" x="200" y="260" width={CELL} height={CELL} fill="#ffd635" />
      <rect x="200" y="260" width={CELL} height={CELL} fill="none" stroke={INK} strokeWidth="7" />
      <rect x="200" y="260" width={CELL} height={CELL} fill="none" stroke="#fff" strokeWidth="3" />
      <path className="ac-q-cursor" d="M214 272v34l8-8 6 14 7-3-6-14h11z" fill="#fff" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <rect x="35" y="335" width="230" height="30" rx="5" fill={INK} />
      {SWATCHES.map((color, i) => (
        <rect key={color} x={40 + i * CELL} y={i === 3 ? 334 : 340} width={CELL} height={CELL} fill={color} stroke={i === 3 ? '#fff' : 'none'} strokeWidth="2.5" />
      ))}
    </Poster>
  );
}

// ---- RPS: three bands, three letters, three hands.

const HAND = { fill: '#fff', stroke: INK, strokeWidth: 5, strokeLinejoin: 'round' } as const;

function Rock() {
  return (
    <g {...HAND}>
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={-36 + i * 18} y={-34} width="18" height="42" rx="9" />
      ))}
      <rect x="-36" y="-12" width="72" height="52" rx="16" />
      <rect x="-42" y="-3" width="54" height="22" rx="11" transform="rotate(-8 -15 8)" />
    </g>
  );
}

function Paper() {
  return (
    <g {...HAND}>
      <rect x="-42" y="-16" width="17" height="46" rx="8.5" transform="rotate(-40 -33 28)" />
      {[
        [-35, -52],
        [-17, -62],
        [1, -58],
        [19, -44],
      ].map(([x, y]) => (
        <rect key={x} x={x} y={y} width="16" height={12 - y!} rx="8" />
      ))}
      <rect x="-37" y="-10" width="74" height="52" rx="18" />
    </g>
  );
}

function Scissors() {
  return (
    <g {...HAND}>
      <rect x="-27" y="-64" width="17" height="70" rx="8.5" transform="rotate(-14 -18 0)" />
      <rect x="-9" y="-64" width="17" height="70" rx="8.5" transform="rotate(12 0 0)" />
      <rect x="6" y="-30" width="16" height="36" rx="8" />
      <rect x="21" y="-26" width="15" height="32" rx="7.5" />
      <rect x="-36" y="-12" width="72" height="52" rx="16" />
      <rect x="-40" y="-2" width="52" height="22" rx="11" transform="rotate(-8 -15 9)" />
    </g>
  );
}

function RpsCover() {
  const bands = [
    { letter: 'R', field: '#2743ff', ink: PAPER, hand: <Rock /> },
    { letter: 'P', field: PAPER, ink: '#2743ff', hand: <Paper /> },
    { letter: 'S', field: '#0a1247', ink: '#ffd400', hand: <Scissors /> },
  ];
  return (
    <Poster field="#2743ff">
      {bands.map((band, i) => {
        const top = (i * 400) / 3;
        return (
          <g key={band.letter}>
            <rect y={top} width="300" height={400 / 3 + 1} fill={band.field} />
            <text className="ac-art-display" x="20" y={top + 112} fontSize="126" fill={band.ink}>
              {band.letter}
            </text>
            <g transform={`translate(216 ${top + 78})`}>
              <g className="ac-r-hand" style={after(i * 60)}>
                {band.hand}
              </g>
            </g>
          </g>
        );
      })}
    </Poster>
  );
}

/** RPS on stage: the three throws as three cards held up side by side, the hands counting a throw. */
function RpsStage() {
  const cards = [
    { letter: 'R', field: '#2743ff', ink: PAPER, hand: <Rock />, x: 112, y: 160, turn: -6 },
    { letter: 'P', field: PAPER, ink: '#2743ff', hand: <Paper />, x: 300, y: 148, turn: 0 },
    { letter: 'S', field: '#0a1247', ink: '#ffd400', hand: <Scissors />, x: 488, y: 160, turn: 6 },
  ];
  return (
    <Scene ground="#ffd400">
      {cards.map((c, i) => (
        <g key={c.letter} transform={`translate(${c.x} ${c.y}) rotate(${c.turn})`}>
          <rect x="-72" y="-112" width="160" height="240" rx="16" fill={INK} />
          <rect x="-80" y="-120" width="160" height="240" rx="16" fill={c.field} stroke={INK} strokeWidth="6" />
          <text className="ac-art-display" x="-64" y="-44" fontSize="76" fill={c.ink}>
            {c.letter}
          </text>
          <g transform="translate(14 46) scale(1.2)">
            <g className="ac-st-throw" style={after(i * 90)}>
              {c.hand}
            </g>
          </g>
        </g>
      ))}
    </Scene>
  );
}

// ---- THE BRACKET: eight tiles on each side fold inward, round by round, to one crowned tile.

const GOLD = '#ffd635';
/** One side's lines: four pairs joining, then two, then one, drawn toward the middle. */
function BracketSide({ flip }: { readonly flip?: boolean }) {
  const tiles = [150, 178, 214, 242, 278, 306, 342, 370];
  const fills = ['#ff4d8f', PAPER, '#2743ff', PAPER, '#0fa697', PAPER, '#ff7a1a', PAPER];
  return (
    <g transform={flip ? 'translate(300 0) scale(-1 1)' : undefined}>
      <path
        d="M46 161H62V189H46M46 225H62V253H46M46 289H62V317H46M46 353H62V381H46M62 175H84V239H62M62 303H84V367H62M84 207H108V335H84M108 271H124"
        fill="none"
        stroke={INK}
        strokeWidth="5"
        strokeLinejoin="round"
      />
      {tiles.map((y, i) => (
        <rect key={y} x="14" y={y} width="32" height="22" rx="4" fill={fills[i]} stroke={INK} strokeWidth="4" />
      ))}
    </g>
  );
}

function BracketCover() {
  return (
    <Poster field={GOLD}>
      <text className="ac-art-display" x="22" y="48" fontSize="22" fill={INK}>
        THE
      </text>
      <text className="ac-art-display" x="21" y="104" fontSize="52" fill={INK} textLength="258" lengthAdjust="spacingAndGlyphs">
        BRACKET
      </text>
      <BracketSide />
      <BracketSide flip />
      {/* The one left standing, on its plinth, with the shadow every cover throws down and right. */}
      <rect x="126" y="252" width="56" height="46" rx="6" fill={INK} />
      <g className="ac-k-winner">
        <rect x="120" y="246" width="56" height="46" rx="6" fill="#cc0033" stroke={INK} strokeWidth="5" />
        <path d="M128 240V214L140 226L148 208L156 226L168 214V240Z" fill={PAPER} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      </g>
    </Poster>
  );
}

/** One side of the stage's bracket: four tiles fold to two lines, then to one, toward the middle. */
function StageSide({ flip }: { readonly flip?: boolean }) {
  const fills = ['#ff4d8f', '#2743ff', '#0fa697', '#ff7a1a'];
  return (
    <g transform={flip ? 'translate(600 0) scale(-1 1)' : undefined}>
      <path d="M100 58H132V118H100M100 202H132V262H100M132 88H176V232H132M176 160H232" fill="none" stroke={INK} strokeWidth="7" strokeLinejoin="round" />
      {[38, 98, 182, 242].map((y, i) => (
        <g key={y}>
          <rect x="22" y={y + 6} width="84" height="40" rx="8" fill={INK} />
          <rect x="16" y={y} width="84" height="40" rx="8" fill={fills[flip ? 3 - i : i]} stroke={INK} strokeWidth="6" />
        </g>
      ))}
    </g>
  );
}

/** The bracket on stage: a paper sheet, both sides folding in to the one left standing. */
function BracketStage() {
  return (
    <Scene ground={PAPER}>
      <StageSide />
      <StageSide flip />
      <rect x="250" y="136" width="112" height="84" rx="10" fill={INK} />
      <g className="ac-st-winner">
        <rect x="244" y="130" width="112" height="84" rx="10" fill="#cc0033" stroke={INK} strokeWidth="7" />
        <path d="M258 122V70L282 94L300 58L318 94L342 70V122Z" fill={GOLD} stroke={INK} strokeWidth="7" strokeLinejoin="round" />
      </g>
    </Scene>
  );
}

// ---- THE HUNT: a street grid, a dotted walk across it, and a tag stuck where it ends.

function HuntCover() {
  return (
    <Poster field="#0fa697">
      <g stroke="#0b7d72" strokeWidth="18">
        <path d="M-10 170H310M-10 262H310M-10 354H310M70 120V410M184 120V410M262 120V410" fill="none" />
      </g>
      <text className="ac-art-display" x="22" y="48" fontSize="22" fill={PAPER}>
        THE
      </text>
      <text className="ac-art-display" x="21" y="104" fontSize="58" fill={PAPER} textLength="200" lengthAdjust="spacingAndGlyphs">
        HUNT
      </text>
      <path d="M36 372H70V262H184V170H232" fill="none" stroke={PAPER} strokeWidth="6" strokeDasharray="2 14" strokeLinecap="round" />
      <ellipse cx="244" cy="196" rx="30" ry="8" fill="#000" fillOpacity="0.2" />
      <g className="ac-t-tag">
        <path d="M232 188C204 150 206 112 238 112C270 112 272 150 244 188Z" fill="#ff4d8f" stroke={INK} strokeWidth="5" strokeLinejoin="round" transform="translate(-4 0)" />
        <circle cx="234" cy="140" r="11" fill={PAPER} stroke={INK} strokeWidth="5" />
      </g>
      <g fill={PAPER} stroke={INK} strokeWidth="4">
        <rect x="24" y="360" width="24" height="24" rx="5" />
      </g>
    </Poster>
  );
}

/** The Hunt on stage: campus streets at night, the walk so far, and the tag at the end of it. */
function HuntStage() {
  const streets = [...[-1140, -960, -780, -600, -420, -240, -60, 120, 300, 480, 660, 840, 1020, 1200, 1380, 1560, 1740].map((x) => `M${x} -3000V3300`), ...[-660, -540, -420, -300, -180, -60, 60, 180, 300, 420, 540, 660, 780, 900].map((y) => `M-3000 ${y}H3600`)].join('');
  return (
    <Scene ground="#0a1247">
      <path d={streets} fill="none" stroke="#1a2a78" strokeWidth="26" />
      <path className="ac-st-walk" d="M96 240H120V180H300V60H452" fill="none" stroke={PAPER} strokeWidth="8" strokeDasharray="2 20" strokeLinecap="round" />
      <rect x="72" y="222" width="36" height="36" rx="8" fill={PAPER} stroke={INK} strokeWidth="6" />
      <ellipse cx="486" cy="78" rx="44" ry="11" fill="#000" fillOpacity="0.3" />
      <g transform="translate(480 70) scale(1.5) translate(-240 -188)">
        <g className="ac-st-tag">
          <path d="M232 188C204 150 206 112 238 112C270 112 272 150 244 188Z" fill="#ff4d8f" stroke={INK} strokeWidth="5" strokeLinejoin="round" transform="translate(-4 0)" />
          <circle cx="234" cy="140" r="11" fill={PAPER} stroke={INK} strokeWidth="5" />
        </g>
      </g>
    </Scene>
  );
}

// ---- SQUIRRELS: caught with a mouthful of your fries.

const FRY = { fill: '#ffcf40', stroke: INK, strokeWidth: 5, strokeLinejoin: 'round' } as const;
const FUR = { fill: '#8d93ab', stroke: INK, strokeWidth: 6, strokeLinejoin: 'round' } as const;

/** The squirrel with the fries, as plain shapes: the cover and the game's shared-link card draw the same one. */
export function fryThief(): ReactElement {
  return (
    <>
      {/* The tail: up behind the head and over at the top, as wide as the squirrel is. */}
      <path d="M176 388C262 396 300 336 278 276C268 248 262 232 274 214C288 192 292 160 268 136C240 108 188 112 178 146C172 168 186 182 202 178C190 206 184 240 186 270Z" {...FUR} fill="#c9ccdb" />
      <path d="M206 330C246 326 262 300 246 266M226 214C222 192 236 174 254 170" fill="none" stroke="#8d93ab" strokeWidth="6" strokeLinecap="round" />
      <g className="ac-n-head">
        <path d="M66 182C54 158 56 134 68 126C84 130 96 146 100 164ZM170 164C174 146 186 130 202 126C214 134 216 158 204 182Z" {...FUR} />
        <path d="M74 166C68 152 69 144 72 140C80 144 86 152 89 160ZM181 160C184 152 190 144 198 140C201 144 202 152 196 166Z" fill="#e8a7a0" />
        <path d="M135 148C178 148 204 170 210 202C238 210 244 254 220 274C200 290 172 292 135 292C98 292 70 290 50 274C26 254 32 210 60 202C66 170 92 148 135 148Z" {...FUR} />
        <ellipse cx="54" cy="244" rx="15" ry="19" fill="#b3b8cc" />
        <ellipse cx="216" cy="244" rx="15" ry="19" fill="#b3b8cc" />
        <circle cx="93" cy="206" r="19" fill={INK} />
        <circle cx="177" cy="206" r="19" fill={INK} />
        <circle cx="100" cy="199" r="6.5" fill="#fff" />
        <circle cx="184" cy="199" r="6.5" fill="#fff" />
        <path d="M84 254H186C184 282 162 290 135 290C108 290 86 282 84 254Z" fill={INK} />
        <g {...FRY}>
          <rect x="84" y="246" width="16" height="58" rx="2" transform="rotate(26 92 250)" />
          <rect x="170" y="246" width="16" height="62" rx="2" transform="rotate(-24 178 250)" />
          <rect x="104" y="248" width="16" height="70" rx="2" transform="rotate(10 112 250)" />
          <rect x="150" y="248" width="16" height="66" rx="2" transform="rotate(-9 158 250)" />
        </g>
        <path d="M122 254H134V280H122ZM136 254H148V280H136Z" fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <path d="M135 232C146 224 176 226 188 240C196 252 184 266 164 266C150 266 140 262 135 254C130 262 120 266 106 266C86 266 74 252 82 240C94 226 124 224 135 232Z" fill={PAPER} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        <path d="M121 226H149C149 236 142 242 135 242C128 242 121 236 121 226Z" fill={INK} />
      </g>
      <g {...FRY}>
        <rect x="80" y="322" width="17" height="56" rx="2" transform="rotate(-10 88 350)" />
        <rect x="126" y="330" width="17" height="50" rx="2" transform="rotate(3 134 350)" />
        <rect x="168" y="322" width="17" height="56" rx="2" transform="rotate(9 176 350)" />
      </g>
      <path d="M62 356H206L192 412H76Z" fill="#e0432f" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M50 352C48 332 82 330 88 350C92 370 56 374 50 352ZM218 352C220 332 186 330 180 350C176 370 212 374 218 352Z" {...FUR} />
    </>
  );
}

function SquirrelsCover() {
  return (
    <Poster field="#5cb646">
      <path d="M0 0H300V50H0ZM0 100H300V150H0ZM0 200H300V250H0ZM0 300H300V350H0Z" fill="#6cc552" />
      {fryThief()}
      <text className="ac-art-display" x="22" y="62" fontSize="40" fill={PAPER} stroke={INK} strokeWidth="10" strokeLinejoin="round" paintOrder="stroke" textLength="256" lengthAdjust="spacingAndGlyphs">
        SQUIRRELS
      </text>
    </Poster>
  );
}

// ---- NOT ON THE LIST: the front door, and somebody looking you over through the slot in it.

const DOOR = '#4fb4f2';

function ListCover() {
  return (
    <Poster field={DOOR}>
      <path d="M28 0V400M272 0V400" stroke={INK} strokeWidth="6" />
      <path d="M52 236H138V372H52ZM162 236H248V372H162Z" fill="#3797d6" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      <text className="ac-art-display" x="150" y="58" fontSize="34" fill={INK} textAnchor="middle" textLength="208" lengthAdjust="spacingAndGlyphs">
        NOT ON
      </text>
      <text className="ac-art-display" x="150" y="96" fontSize="34" fill={INK} textAnchor="middle" textLength="208" lengthAdjust="spacingAndGlyphs">
        THE LIST
      </text>
      <rect x="44" y="122" width="212" height="88" rx="10" fill="#c98b1e" stroke={INK} strokeWidth="6" />
      <rect x="62" y="140" width="176" height="52" rx="4" fill={INK} />
      <g className="ac-l-eyes">
        <ellipse cx="112" cy="168" rx="26" ry="20" fill="#fff" />
        <ellipse cx="188" cy="168" rx="26" ry="20" fill="#fff" />
        <circle cx="120" cy="171" r="10" fill={INK} />
        <circle cx="196" cy="171" r="10" fill={INK} />
      </g>
      <path d="M78 138L142 158V140ZM222 138L158 158V140Z" fill={INK} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <g transform="rotate(5 150 300)">
        <rect x="96" y="250" width="108" height="130" rx="4" fill={PAPER} stroke={INK} strokeWidth="6" />
        <rect x="126" y="238" width="48" height="22" rx="5" fill="#c98b1e" stroke={INK} strokeWidth="5" />
        <path d="M114 284H186M114 306H172M114 328H186M114 350H160" stroke="#b9b3a2" strokeWidth="8" strokeLinecap="round" />
        <path className="ac-l-cross" pathLength="1" d="M108 352L168 346" fill="none" stroke="#e0432f" strokeWidth="8" strokeLinecap="round" />
      </g>
    </Poster>
  );
}

// ---- LAST BUS: the doors are closing, and somebody is in them.

const COACH = '#d8402c';
const SIGN = '#ffa629';

/** The doors and who is caught in them, as plain shapes: the cover and the game's shared-link card draw the same ones. */
export function busDoors(): ReactElement {
  const edge = { stroke: INK, strokeWidth: 6, strokeLinejoin: 'round' } as const;
  return (
    <>
      <rect x="40" y="112" width="220" height="310" fill="#ffe3a3" {...edge} />
      <path d="M104 420V330C104 296 122 282 150 282C178 282 196 296 196 330V420Z" fill="#2743ff" {...edge} />
      <path d="M134 262H166V296C158 306 142 306 134 296Z" fill="#a8683c" {...edge} />
      <path d="M150 164C180 164 192 186 190 218C188 252 174 276 150 276C126 276 112 252 110 218C108 186 120 164 150 164Z" fill="#b97a4a" {...edge} />
      <path d="M106 200C102 160 122 140 150 140C178 140 198 160 194 200C168 190 132 190 106 200Z" fill="#f7f4ea" {...edge} />
      <circle cx="150" cy="136" r="12" fill="#f7f4ea" {...edge} />
      <circle cx="134" cy="220" r="13" fill="#fff" stroke={INK} strokeWidth="5" />
      <circle cx="166" cy="220" r="13" fill="#fff" stroke={INK} strokeWidth="5" />
      <circle cx="134" cy="223" r="5" fill={INK} />
      <circle cx="166" cy="223" r="5" fill={INK} />
      <path d="M138 250C140 242 160 242 162 250C160 258 140 258 138 250Z" fill={INK} />
      <g className="ac-u-l">
        <rect x="-20" y="112" width="128" height="310" fill="#b8311f" {...edge} />
        <rect x="6" y="136" width="82" height="262" rx="10" fill="#8fd0e6" {...edge} />
        <path d="M24 330L70 196M24 372L70 238" stroke="#d5f1fa" strokeWidth="10" strokeLinecap="round" />
        <rect x="100" y="112" width="14" height="310" fill={INK} />
      </g>
      <g className="ac-u-r">
        <rect x="192" y="112" width="128" height="310" fill="#b8311f" {...edge} />
        <rect x="212" y="136" width="82" height="262" rx="10" fill="#8fd0e6" {...edge} />
        <path d="M230 330L276 196M230 372L276 238" stroke="#d5f1fa" strokeWidth="10" strokeLinecap="round" />
        <rect x="186" y="112" width="14" height="310" fill={INK} />
      </g>
      <path d="M84 300C84 288 96 286 100 294C102 284 114 286 114 296C120 290 130 296 126 306L118 330C114 342 92 342 88 328Z" fill="#b97a4a" {...edge} />
      <path d="M216 300C216 288 204 286 200 294C198 284 186 286 186 296C180 290 170 296 174 306L182 330C186 342 208 342 212 328Z" fill="#b97a4a" {...edge} />
    </>
  );
}

function BusCover() {
  return (
    <Poster field={COACH}>
      {busDoors()}
      <rect x="20" y="24" width="260" height="68" rx="10" fill="#06070f" stroke={INK} strokeWidth="6" />
      <text className="ac-art-display" x="150" y="72" fontSize="40" fill={SIGN} textAnchor="middle" textLength="224" lengthAdjust="spacingAndGlyphs">
        LAST BUS
      </text>
    </Poster>
  );
}

// ---- FAT SANDWICH: a sandwich taller than it should be, seen from its corner, and the next patty on its rope.

const MUSTARD = '#ffcc00';

/** One layer from the corner: a rounded tile with its two near sides. `w` is half its width, `y` the middle of its top. */
function slab(y: number, w: number, high: number, top: string, left: string, right: string, x = 150): ReactElement {
  const d = w / 2;
  const line = { stroke: INK, strokeWidth: 6, strokeLinejoin: 'round' } as const;
  return (
    <>
      <path d={`M${x - w} ${y}L${x} ${y + d}V${y + d + high}L${x - w} ${y + high}Z`} fill={left} {...line} />
      <path d={`M${x + w} ${y}L${x} ${y + d}V${y + d + high}L${x + w} ${y + high}Z`} fill={right} {...line} />
      <path d={`M${x - w} ${y}L${x} ${y - d}L${x + w} ${y}L${x} ${y + d}Z`} fill={top} {...line} />
    </>
  );
}

/** The sandwich, the rope and what hangs on it, as plain shapes: the cover and the game's shared-link card draw the same ones. */
export function fatStack(): ReactElement {
  return (
    <>
      {slab(336, 96, 24, '#f0bd70', '#c9782f', '#dd9444')}
      {slab(312, 92, 18, '#8a4a22', '#4d2510', '#6b3517')}
      {slab(292, 100, 7, '#ffcf3a', '#d99410', '#ffb81c')}
      {slab(272, 94, 14, '#fff6dd', '#d9c79a', '#f2e3b8')}
      <circle cx="150" cy="268" r="17" fill="#ffb81c" stroke={INK} strokeWidth="5" />
      {slab(252, 98, 8, '#7ccf4a', '#3f8a2a', '#5cb646')}
      {slab(234, 90, 10, '#f0634b', '#b5322a', '#d93a34')}
      <g className="ac-y-next">
        <path d="M78 -20V146M222 -20V146" stroke={INK} strokeWidth="6" />
        {slab(146, 88, 20, '#8a4a22', '#4d2510', '#6b3517')}
        <path d="M108 142L150 163M128 130L172 152M150 120L194 142" stroke="#4d2510" strokeWidth="7" strokeLinecap="round" />
      </g>
    </>
  );
}

function SandwichCover() {
  return (
    <Poster field={MUSTARD}>
      <path d="M0 330H300V400H0Z" fill="#c33b3f" />
      <path d="M0 326H300V342H0Z" fill="#e8eefc" stroke={INK} strokeWidth="6" />
      {fatStack()}
      <text className="ac-art-display" x="18" y="62" fontSize="56" fill={INK} stroke={MUSTARD} strokeWidth="10" paintOrder="stroke" textLength="122" lengthAdjust="spacingAndGlyphs">
        FAT
      </text>
    </Poster>
  );
}

// ---- PREGAME: two phones on one table, and a patty on its way from one to the other.

function PartyCover() {
  const phone = (x: number, y: number, turn: number, screen: string) => (
    <g transform={`rotate(${turn} ${x + 62} ${y + 104})`}>
      <rect x={x + 9} y={y + 9} width="124" height="208" rx="24" fill={INK} />
      <rect x={x} y={y} width="124" height="208" rx="24" fill={INK} />
      <rect x={x + 9} y={y + 9} width="106" height="190" rx="16" fill={screen} />
    </g>
  );
  return (
    <Poster field="#b9ff3d">
      <circle cx="150" cy="262" r="176" fill="#a3ea26" />
      {phone(6, 176, -12, '#ff6a2b')}
      {phone(172, 152, 12, PAPER)}
      <path d="M52 236L104 225M58 276L112 265M68 316L120 305" stroke={INK} strokeWidth="9" strokeLinecap="round" />
      <ellipse cx="238" cy="260" rx="36" ry="38" fill="#fff" stroke={INK} strokeWidth="6" />
      <g className="ac-p-throw">
        <circle cx="150" cy="252" r="46" fill="#8a4a22" stroke={INK} strokeWidth="7" />
        <path d="M118 236L166 284M134 220L183 268" stroke="#4d2510" strokeWidth="9" strokeLinecap="round" />
      </g>
      <text className="ac-art-display" x="22" y="72" fontSize="46" fill={INK} textLength="256" lengthAdjust="spacingAndGlyphs">
        PREGAME
      </text>
      <text className="ac-art-display" x="23" y="106" fontSize="22" fill={INK}>
        2 TO 12
      </text>
    </Poster>
  );
}

// ---- COMMON GROUND: two fires in one wood. Yours is high, theirs is nearly out.

const FLAMES = [
  { d: 'M0 0C-46 0-62-30-54-62C-50-80-36-90-34-112C-18-104-10-92-10-78C0-98 2-122-8-146C26-130 56-92 56-52C56-22 38 0 0 0Z', fill: '#e0432f' },
  { d: 'M0-2C-32-2-42-24-36-44C-32-58-22-64-20-78C-6-70-4-60 0-52C8-64 10-78 8-92C28-76 40-54 38-34C36-14 22-2 0-2Z', fill: '#ff9a3c' },
  { d: 'M0-4C-18-4-22-18-18-30C-14-40-6-44-2-56C10-46 20-34 20-22C20-10 12-4 0-4Z', fill: '#ffd635' },
] as const;

/** One campfire, its foot at 0, 0: what burns on it and the logs across it. The cover and the game's shared-link card draw the same two. */
export function campfire(x: number, y: number, k: number, high = 1): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <ellipse cx="0" cy="18" rx="96" ry="22" fill={INK} fillOpacity="0.35" />
      <g transform={`scale(${high})`}>
        {FLAMES.map((f, i) => (
          <path key={f.fill} d={f.d} fill={f.fill} {...(i === 0 ? { stroke: INK, strokeWidth: 6 / high, strokeLinejoin: 'round' as const } : {})} />
        ))}
      </g>
      <g stroke={INK} strokeWidth="6" strokeLinejoin="round">
        <path d="M-66-6L54 16L50 34L-70 12Z" fill="#7d4d30" />
        <path d="M66-6L-54 16L-50 34L70 12Z" fill="#a86f43" />
        <ellipse cx="-52" cy="25" rx="8" ry="10" fill="#e9c08c" />
        <ellipse cx="52" cy="25" rx="8" ry="10" fill="#e9c08c" />
      </g>
    </g>
  );
}

/** A pine, its foot at 0, 0. */
export function pineTree(x: number, y: number, k: number, fill: string): ReactElement {
  return <path d="M0-190L34-128H20L52-76H32L68-14H10V0H-10V-14H-68L-32-76H-52L-20-128H-34Z" fill={fill} stroke={INK} strokeWidth="6" strokeLinejoin="round" transform={`translate(${x} ${y}) scale(${k})`} />;
}

function GroundCover() {
  return (
    <Poster field="#1c3350">
      <circle cx="244" cy="146" r="22" fill={PAPER} />
      <circle cx="235" cy="140" r="20" fill="#1c3350" />
      {pineTree(150, 262, 0.62, '#234a55')}
      {pineTree(206, 268, 0.7, '#234a55')}
      {pineTree(94, 268, 0.66, '#234a55')}
      {pineTree(34, 282, 0.9, '#2b6b4a')}
      {pineTree(276, 282, 0.84, '#2b6b4a')}
      <path d="M-10 262C70 246 230 246 310 262V410H-10Z" fill="#2f5d46" />
      <path d="M-10 350C60 322 180 316 310 340V410H-10Z" fill="#6b5340" />
      {campfire(232, 292, 0.42, 0.62)}
      <g className="ac-n-head">{campfire(106, 354, 0.98)}</g>
      <text className="ac-art-display" x="21" y="58" fontSize="52" fill={PAPER} textLength="258" lengthAdjust="spacingAndGlyphs">
        COMMON
      </text>
      <text className="ac-art-display" x="21" y="108" fontSize="52" fill={PAPER} textLength="258" lengthAdjust="spacingAndGlyphs">
        GROUND
      </text>
    </Poster>
  );
}

// ---- A week that brings a game back: the season's covers, fanned like a hand of cards.

function EncoreCover() {
  const cards = [
    { fill: '#cc0033', turn: -14 },
    { fill: '#2743ff', turn: 0 },
    { fill: GOLD, turn: 14 },
  ];
  return (
    <Poster field="#1b2052">
      <g transform="translate(0 -30)">
        {cards.map((c) => (
          <rect key={c.fill} x="96" y="120" width="108" height="150" rx="10" fill={c.fill} stroke={INK} strokeWidth="6" transform={`rotate(${c.turn} 150 330)`} />
        ))}
        <g className="ac-e-again">
          <path d="M92 330A58 58 0 1 1 150 388" fill="none" stroke={PAPER} strokeWidth="14" strokeLinecap="round" />
          <path d="M150 362L122 388L150 414Z" fill={PAPER} transform="translate(8 -2)" />
        </g>
      </g>
    </Poster>
  );
}

// The four below are games for later: drawn, not built. The arcade shows them on its "Later" shelf.

// ---- SIX DEGREES: you, then five people further and further away, each overlapping the last.

const CHAIN = [
  [64, 334, 1],
  [99, 283, 0.74],
  [134, 232, 0.54],
  [168, 181, 0.38],
  [203, 130, 0.24],
] as const;

function SixDegreesCover() {
  return (
    <Poster field="#ff4d8f">
      <text className="ac-art-display" x="20" y="78" fontSize="62" fill="#fff">
        SIX
      </text>
      <text className="ac-art-display" x="23" y="108" fontSize="22" fill={INK} textLength="132" lengthAdjust="spacingAndGlyphs">
        DEGREES
      </text>
      <circle className="ac-s-far" cx="238" cy="79" r="48" fill="none" stroke="#fff" strokeWidth="4" strokeDasharray="1 11" strokeLinecap="round" />
      {CHAIN.map(([cx, cy, opacity], i) => (
        <circle key={cx} className="ac-s-link" style={after(i * 90)} cx={cx} cy={cy} r="50" fill="#fff" fillOpacity={opacity} />
      ))}
      <text className="ac-art-display" x="238" y="96" fontSize="46" fill="#fff" textAnchor="middle">
        ?
      </text>
      <circle cx="50" cy="326" r="5.5" fill={INK} />
      <circle cx="78" cy="326" r="5.5" fill={INK} />
      <path d="M46 344Q64 362 82 344" fill="none" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />
    </Poster>
  );
}

// ---- OUTBREAK: one very pleased germ.

const LIME = '#a8ff24';

function OutbreakCover() {
  return (
    <Poster field="#0c170b">
      <text className="ac-art-display" x="22" y="66" fontSize="40" fill="#eaffc2" textLength="256" lengthAdjust="spacingAndGlyphs">
        OUTBREAK
      </text>
      {[
        [42, 128, 6],
        [264, 152, 9],
        [30, 296, 8],
        [272, 338, 5],
        [246, 104, 4],
        [58, 372, 5],
        [150, 384, 4],
      ].map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} className="ac-o-spore" cx={cx} cy={cy} r={r} fill={LIME} />
      ))}
      <g transform="translate(150 232)">
        <g className="ac-o-germ">
          {Array.from({ length: 9 }, (_, i) => (
            <g key={i} transform={`rotate(${i * 40 + 12})`}>
              <path d="M0 -70V-104" stroke={LIME} strokeWidth="12" strokeLinecap="round" />
              <circle cy="-110" r="12" fill={LIME} />
            </g>
          ))}
          <circle r="80" fill={LIME} />
          <circle cx="-46" cy="40" r="12" fill="#7fd60f" />
          <circle cx="44" cy="50" r="8" fill="#7fd60f" />
          <circle cx="56" cy="-40" r="9" fill="#7fd60f" />
          <circle cx="-28" cy="-12" r="19" fill="#fff" />
          <circle cx="28" cy="-12" r="19" fill="#fff" />
          <circle cx="-23" cy="-8" r="8.5" fill={INK} />
          <circle cx="33" cy="-8" r="8.5" fill={INK} />
          <path d="M-52 -44L-12 -31M52 -44L12 -31" stroke={INK} strokeWidth="8" strokeLinecap="round" />
          <path d="M-40 24Q0 36 40 24Q30 64 0 64Q-30 64 -40 24Z" fill={INK} />
          <path d="M-27 28L-13 31L-20 43ZM27 28L13 31L20 43Z" fill="#fff" />
        </g>
      </g>
    </Poster>
  );
}

// ---- HITMAN: someone is watching you over the morning paper.

const RED = '#ff4438';

function HitmanCover() {
  return (
    <Poster field="#0fa697">
      <path d="M-10 400V330Q10 235 112 205H188Q290 235 310 330V400Z" fill={INK} />
      <ellipse cx="150" cy="152" rx="50" ry="54" fill={INK} />
      <path d="M104 108L112 58Q114 44 130 46Q150 54 170 46Q186 44 188 58L196 108Z" fill={INK} />
      <path d="M106.5 92H193.5L196 108H104Z" fill={RED} />
      <ellipse cx="150" cy="110" rx="92" ry="15" fill={INK} />
      <ellipse cx="131" cy="152" rx="10" ry="11" fill="#fff" />
      <ellipse cx="169" cy="152" rx="10" ry="11" fill="#fff" />
      <g className="ac-h-eyes">
        <circle cx="135" cy="153" r="5" fill={INK} />
        <circle cx="173" cy="153" r="5" fill={INK} />
      </g>
      <path d="M34 190L268 178L282 410H22Z" fill={PAPER} />
      <g transform="rotate(-3 150 290)">
        <path d="M46 201H254M46 281H254" stroke={INK} strokeWidth="3" />
        <text className="ac-art-poster" x="150" y="271" fontSize="84" fill={INK} textAnchor="middle" textLength="204" lengthAdjust="spacingAndGlyphs">
          HITMAN
        </text>
        <path d="M46 298h92M46 310h84M46 322h92M46 334h70M46 346h92M46 358h88M46 370h92M46 382h60M46 394h92" stroke="#cfc8b6" strokeWidth="5" />
        <rect x="160" y="295" width="94" height="88" fill="#ddd6c4" />
        <circle cx="207" cy="326" r="13" fill={INK} />
        <path d="M181 383Q181 348 207 348Q233 348 233 383Z" fill={INK} />
        <path className="ac-h-mark" pathLength="1" d="M176 334C176 298 240 294 242 334C244 376 180 382 174 346C171 322 190 302 216 300" fill="none" stroke={RED} strokeWidth="6" strokeLinecap="round" />
      </g>
      {[0, 1, 2, 3].map((i) => (
        <g key={i} fill={INK}>
          <rect x="12" y={258 + i * 17} width="32" height="14" rx="7" />
          <rect x="256" y={246 + i * 17} width="32" height="14" rx="7" />
        </g>
      ))}
    </Poster>
  );
}

// ---- THE BUTTON: a big red button and a clock that is almost out.

function ButtonCover() {
  return (
    <Poster field="#ffcc00">
      <text className="ac-art-display" x="24" y="50" fontSize="24" fill={INK}>
        THE
      </text>
      <text className="ac-art-display" x="23" y="104" fontSize="56" fill={INK} textLength="254" lengthAdjust="spacingAndGlyphs">
        BUTTON
      </text>
      <rect x="92" y="128" width="116" height="46" rx="9" fill={INK} />
      <text className="ac-art-pixel ac-b-low" x="150" y="161" fontSize="20" fill="#ff3b30" textAnchor="middle">
        00:03
      </text>
      <text className="ac-art-pixel ac-b-reset" x="150" y="161" fontSize="20" fill="#7dff6b" textAnchor="middle">
        01:00
      </text>
      <g transform="translate(0 -14)">
        <ellipse cx="150" cy="374" rx="122" ry="18" fill="#000" fillOpacity="0.16" />
        <ellipse cx="150" cy="350" rx="114" ry="40" fill="#15130f" />
        <rect x="36" y="326" width="228" height="24" fill="#15130f" />
        <ellipse cx="150" cy="326" rx="114" ry="40" fill="#3a362e" />
        <ellipse cx="150" cy="326" rx="92" ry="31" fill="#0f0d0a" />
        <g className="ac-b-cap">
          <path d="M62 262V318A88 30 0 0 0 238 318V262Z" fill="#b30f1f" />
          <ellipse cx="150" cy="262" rx="88" ry="30" fill="#f2222f" />
          <ellipse cx="122" cy="252" rx="36" ry="9" fill="#fff" fillOpacity="0.4" transform="rotate(-8 122 252)" />
        </g>
        <path d="M36 326A114 40 0 0 0 264 326H242A92 31 0 0 1 58 326Z" fill="#3a362e" />
      </g>
    </Poster>
  );
}

// ---- EYES DOWN: the sheet everybody knows, and somebody looking over the top of theirs.

const SHEET = '#96f2d3';

/** The one looking at somebody else's paper, as plain shapes: the cover and the game's shared-link card draw the same one. */
export function peeker(): ReactElement {
  return (
    <>
      <path d="M62 262C44 150 82 100 150 100C218 100 256 150 238 262Z" fill="#5b3620" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M76 300C66 196 88 150 150 150C212 150 234 196 224 300Z" fill="#e3ad7f" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M74 200C76 136 112 122 152 124C198 126 224 148 226 200C206 190 196 174 192 158C164 176 110 182 74 200Z" fill="#5b3620" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M90 196L134 204M210 196L166 204" fill="none" stroke={INK} strokeWidth="9" strokeLinecap="round" />
      <ellipse cx="116" cy="232" rx="25" ry="21" fill="#fff" stroke={INK} strokeWidth="5" />
      <ellipse cx="184" cy="232" rx="25" ry="21" fill="#fff" stroke={INK} strokeWidth="5" />
      <g className="ac-x-eyes">
        <circle cx="129" cy="233" r="11" fill={INK} />
        <circle cx="197" cy="233" r="11" fill={INK} />
      </g>
      {/* One drop of sweat. */}
      <path d="M82 222C74 236 70 242 70 249C70 263 92 263 92 249C92 242 88 234 82 222Z" fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
    </>
  );
}

/** One row of the answer sheet: five bubbles, one of them filled in. */
const answerRow = (y: number, filled: number): ReactElement => (
  <g key={y} stroke="#2aa583" strokeWidth="5">
    {[38, 94, 150, 206, 262].map((x, i) => (
      <ellipse key={x} cx={x} cy={y} rx="20" ry="13" fill={i === filled ? INK : 'none'} {...(i === filled ? { stroke: INK } : {})} />
    ))}
  </g>
);

function ExamCover() {
  return (
    <Poster field={SHEET}>
      {[96, 136, 176, 216, 256].map((y, i) => answerRow(y, [1, 4, 0, 3, 2][i] as number))}
      {peeker()}
      <path d="M30 270H270V420H30Z" fill={PAPER} stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      {[70, 94, 118, 176, 200, 224].map((x) => (
        <rect key={x} x={x} y="252" width="22" height="42" rx="11" fill="#e3ad7f" stroke={INK} strokeWidth="5" />
      ))}
      <text className="ac-art-display" x="22" y="68" fontSize="64" fill={INK} textLength="256" lengthAdjust="spacingAndGlyphs">
        EYES
      </text>
      <text className="ac-art-display" x="50" y="370" fontSize="54" fill={INK} textLength="200" lengthAdjust="spacingAndGlyphs">
        DOWN
      </text>
    </Poster>
  );
}

export interface Cover {
  /** The game's signature color: its featured panel and the edge its cover shows on hover. */
  readonly color: string;
  /** Type color on top of `color`: white unless the color is too light to carry it. */
  readonly ink?: string;
  readonly Art: () => ReactElement;
  /** Custom title lettering for the featured panel; the plain name is used without one. */
  readonly Wordmark?: () => ReactElement;
  /** The wide scene behind the game's card in the week it is on top; its cover stands in without one. */
  readonly Stage?: () => ReactElement;
}

/** Cover art for each game id in the registry (`games.ts`). */
export const COVERS: Readonly<Record<string, Cover>> = {
  quad: { color: '#cc0033', Art: QuadCover, Wordmark: QuadWordmark },
  rps: { color: '#2743ff', Art: RpsCover, Stage: RpsStage },
  bracket: { color: GOLD, ink: INK, Art: BracketCover, Stage: BracketStage },
  hunt: { color: '#0fa697', Art: HuntCover, Stage: HuntStage },
  // A seasonal game: its cover is drawn with its room (valentine-art.tsx), in the room's color. It is
  // never the game on top, so it brings no stage.
  valentine: { color: ROOMS.valentine.color, ink: ROOMS.valentine.ink, Art: ValentineCover },
  squirrels: { color: '#5cb646', ink: INK, Art: SquirrelsCover },
  bus: { color: COACH, ink: '#fff', Art: BusCover },
  list: { color: DOOR, ink: INK, Art: ListCover },
  exam: { color: SHEET, ink: INK, Art: ExamCover },
  sandwich: { color: MUSTARD, ink: INK, Art: SandwichCover },
  // The party room (docs/PARTY.md): one cover for every game played in it.
  party: { color: ROOMS.party.color, ink: ROOMS.party.ink, Art: PartyCover },
  ground: { color: '#1c3350', Art: GroundCover },
};

/** A game for later: a cover and a name. Not in the registry, so it has no week, no page and no date. */
export interface LaterGame extends Cover {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
}

const LATER_COVERS: Readonly<Record<string, Cover>> = {
  sixdegrees: { color: '#ff4d8f', Art: SixDegreesCover },
  outbreak: { color: LIME, ink: INK, Art: OutbreakCover },
  hitman: { color: RED, Art: HitmanCover },
  button: { color: '#ffcc00', ink: INK, Art: ButtonCover },
};

/** Games that are drawn and not built. The arcade lists them under "Later", promising no day. */
export const LATER: readonly LaterGame[] = LATER_GAMES.flatMap((game) => {
  const cover = LATER_COVERS[game.id];
  return cover ? [{ ...game, ...cover }] : [];
});

/** The cover of a week whose returning game has not been named yet. */
export const ENCORE: Cover = { color: '#1b2052', Art: EncoreCover };

/** The drawing the arcade's answer names (`ArcadeCover.cover`). */
export function coverOf(name: string): Cover | undefined {
  return COVERS[name] ?? LATER_COVERS[name] ?? (name === 'encore' ? ENCORE : undefined);
}
