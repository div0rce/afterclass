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
        <circle key={cx} className="ac-s-link" style={{ animationDelay: `${i * 90}ms` }} cx={cx} cy={cy} r="50" fill="#fff" fillOpacity={opacity} />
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

// ---- AVALANCHE: snowballs roll off the peak and keep going, into the board and your store.

const ICE = '#8fd8ff';
/** The run of snowballs down the slope, growing as they go: [cx, cy, r]. */
const BALLS = [
  [196, 128, 6],
  [214, 160, 8],
  [233, 197, 11],
  [250, 240, 14],
  [262, 287, 17],
] as const;

function AvalancheCover() {
  const pits = Array.from({ length: 6 }, (_, i) => 70 + i * 32);
  return (
    <Poster field={ICE}>
      <text className="ac-art-display" x="22" y="60" fontSize="40" fill={INK} textLength="256" lengthAdjust="spacingAndGlyphs">
        AVALANCHE
      </text>
      <path d="M-10 312L120 104L150 140L176 92L310 292V312Z" fill="#1b2a5c" />
      <path d="M120 104L100 136L118 128L130 146L150 140ZM176 92L150 140L166 132L178 150L196 128L206 140Z" fill="#fff" />
      <path d="M40 250L66 214L82 236M226 250L246 226" stroke="#2f4686" strokeWidth="5" strokeLinecap="round" fill="none" />
      {BALLS.map(([cx, cy, r], i) => (
        <circle key={cx} className="ac-v-ball" style={{ animationDelay: `${i * 70}ms` }} cx={cx} cy={cy} r={r} fill="#fff" stroke={INK} strokeWidth="3" />
      ))}
      <rect x="18" y="304" width="264" height="84" rx="42" fill={INK} />
      <ellipse cx="40" cy="346" rx="12" ry="30" fill="#1e2456" />
      <ellipse cx="260" cy="346" rx="12" ry="30" fill={ICE} />
      {pits.map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="328" rx="12" ry="10" fill="#1e2456" />
          <ellipse cx={x} cy="364" rx="12" ry="10" fill="#1e2456" />
        </g>
      ))}
      {[[70, 364], [102, 361], [106, 367], [166, 364], [198, 328], [134, 328], [138, 332], [260, 336], [256, 346], [263, 354], [258, 362]].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="4" fill="#fff" />
      ))}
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
  sixdegrees: { color: '#ff4d8f', Art: SixDegreesCover },
  outbreak: { color: LIME, ink: INK, Art: OutbreakCover },
  hitman: { color: '#0fa697', Art: HitmanCover },
  button: { color: '#ffcc00', ink: INK, Art: ButtonCover },
  avalanche: { color: ICE, ink: INK, Art: AvalancheCover },
};
