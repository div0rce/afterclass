// apps/web — cover art for each Afterclass game, drawn in code as 3:4 posters (inline SVG, no image
// files). A cover owns its whole look: field color, artwork and title lettering. Parts that react to
// hover carry an `ac-*` class that platform.css animates.
import type { ReactElement, ReactNode } from 'react';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';

function Poster({ field, children }: { readonly field: string; readonly children: ReactNode }) {
  return (
    <svg className="ac-art" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill={field} />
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
              <g className="ac-r-hand" style={{ animationDelay: `${i * 60}ms` }}>
                {band.hand}
              </g>
            </g>
          </g>
        );
      })}
    </Poster>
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

// ---- A week that brings a game back: the season's covers, fanned like a hand of cards.

function EncoreCover() {
  const cards = [
    { fill: '#cc0033', turn: -14 },
    { fill: '#2743ff', turn: 0 },
    { fill: GOLD, turn: 14 },
  ];
  return (
    <Poster field="#1b2052">
      {cards.map((c) => (
        <rect key={c.fill} x="96" y="120" width="108" height="150" rx="10" fill={c.fill} stroke={INK} strokeWidth="6" transform={`rotate(${c.turn} 150 330)`} />
      ))}
      <path d="M92 330A58 58 0 1 1 150 388" fill="none" stroke={PAPER} strokeWidth="14" strokeLinecap="round" />
      <path d="M150 362L122 388L150 414Z" fill={PAPER} transform="translate(8 -2)" />
    </Poster>
  );
}

interface Cover {
  /** The game's signature color: its featured panel and the edge its cover shows on hover. */
  readonly color: string;
  /** Type color on top of `color`: white unless the color is too light to carry it. */
  readonly ink?: string;
  readonly Art: () => ReactElement;
  /** Custom title lettering for the featured panel; the plain name is used without one. */
  readonly Wordmark?: () => ReactElement;
}

/** Cover art for each game id in the registry (`games.ts`). */
export const COVERS: Readonly<Record<string, Cover>> = {
  quad: { color: '#cc0033', Art: QuadCover, Wordmark: QuadWordmark },
  rps: { color: '#2743ff', Art: RpsCover },
  bracket: { color: GOLD, ink: INK, Art: BracketCover },
  hunt: { color: '#0fa697', Art: HuntCover },
};

/** The cover of a week whose returning game has not been named yet. */
export const ENCORE: Cover = { color: '#1b2052', Art: EncoreCover };
