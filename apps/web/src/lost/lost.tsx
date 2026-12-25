// apps/web — what an address nothing lives at looks like (app/not-found.tsx). Two drawings, one for each
// kind of host: an arcade machine with a note taped to it on Afterclass, and a Quad board where the
// pixels spell 404 around one empty cell. Drawn in code like the covers (platform/covers.tsx).
import type { ReactElement } from 'react';
import Link from 'next/link';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const TICKET = '#ffd635';

const DIGITS = {
  '4': ['#..#', '#..#', '####', '...#', '...#'],
  '0': ['####', '#..#', '#..#', '#..#', '####'],
  O: ['####', '#..#', '#..#', '#..#', '####'],
  P: ['####', '#..#', '####', '#...', '#...'],
  S: ['####', '#...', '####', '...#', '####'],
} as const;

const spell = (word: readonly (keyof typeof DIGITS)[]): readonly (readonly [col: number, row: number])[] =>
  word.flatMap((glyph, i) => DIGITS[glyph].flatMap((line, row) => [...line].flatMap((ch, col) => (ch === '#' ? [[i * 5 + col, row] as const] : []))));

/** Cells lit by "404", five rows tall, each digit four wide with a one-cell gap. */
export const LOST_CELLS = spell(['4', '0', '4']);
/** "OOPS", the same height, for a page that broke (four glyphs fill the screen edge to edge). */
export const BROKE_CELLS = spell(['O', 'O', 'P', 'S']);

/** The machine's screen is 152 wide and centred on x=152. Letters are 8 a cell when they fit with a margin, else 6. */
export function screenFit(cells: typeof LOST_CELLS): { cell: number; x0: number } {
  const cols = Math.max(...cells.map(([c]) => c)) + 1;
  const cell = cols * 8 <= 128 ? 8 : 6;
  return { cell, x0: 152 - (cols * cell) / 2 };
}

/** An arcade machine, switched on, with nothing to play: 404 on its screen and a note taped across it. */
function Machine({ cells = LOST_CELLS, label = 'An arcade machine with an out of order note taped to its screen, which reads 404' }: { readonly cells?: typeof LOST_CELLS; readonly label?: string }): ReactElement {
  const { cell, x0 } = screenFit(cells);
  return (
    <svg className="lost-art" viewBox="0 0 320 360" role="img" aria-label={label}>
      {/* The shadow falls down and to the right, like every other thing in the room. */}
      <path d="M72 44h192v300H72z" fill="#05071a" />
      <path d="M56 28h192v300H56z" fill="#6a5cff" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M56 28h192v40H56z" fill={TICKET} stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M76 84h152v112H76z" fill={INK} stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <g className="lost-screen" shapeRendering="crispEdges">
        {cells.map(([c, r]) => (
          <rect key={`${c}-${r}`} x={x0 + c * cell} y={96 + r * cell} width={cell} height={cell} fill="#3ddc84" />
        ))}
      </g>
      {/* The control deck: a stick and two buttons nobody is pressing. */}
      <path d="M44 212h216l-12 44H56z" fill="#8f84ff" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M104 240v-14" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <circle cx="104" cy="222" r="9" fill="#ff4d8f" stroke={INK} strokeWidth="6" />
      <circle cx="176" cy="234" r="9" fill={TICKET} stroke={INK} strokeWidth="6" />
      <circle cx="208" cy="234" r="9" fill="#51e9f4" stroke={INK} strokeWidth="6" />
      <path d="M132 280h40v28h-40z" fill={INK} />
      <path d="M144 288h16v4h-16z" fill={TICKET} />
      {/* The note, taped on at a tilt. */}
      <g transform="rotate(-7 152 172)">
        <path d="M92 152h124v40H92z" fill={PAPER} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        <path d="M84 146h24v14H84zM200 146h24v14h-24z" fill="#ffe98a" stroke={INK} strokeWidth="3" />
        <text x="154" y="180" textAnchor="middle" fill={INK} fontFamily="var(--font-poster), 'Arial Narrow', sans-serif" fontSize="27" letterSpacing="1">
          OUT OF ORDER
        </text>
      </g>
      <path d="M20 334h280" stroke="#2a3070" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

/** A corner of a Quad board: the placed pixels spell 404, and one cell in the middle was never placed. */
function Board(): ReactElement {
  const cols = 18;
  const rows = 9;
  const lines = [...Array.from({ length: cols - 1 }, (_, i) => `M${(i + 1) * 20} 0V${rows * 20}`), ...Array.from({ length: rows - 1 }, (_, i) => `M0 ${(i + 1) * 20}H${cols * 20}`)].join('');
  return (
    <svg className="lost-art" viewBox={`0 0 ${cols * 20} ${rows * 20}`} shapeRendering="crispEdges" role="img" aria-label="Pixels on a Quad board spelling 404">
      <path d={lines} stroke="#0000001a" strokeWidth="1" fill="none" />
      {LOST_CELLS.map(([c, r]) => (
        <rect key={`${c}-${r}`} x={(c + 2) * 20} y={(r + 2) * 20} width="20" height="20" fill="var(--qa, #cc0033)" />
      ))}
      <rect x={(2 + 6) * 20 + 2} y={(2 + 2) * 20 + 2} width="16" height="16" fill="none" stroke="#141414" strokeWidth="3" strokeDasharray="4 4" />
    </svg>
  );
}

/** Inside the Afterclass shell. */
export function LostRoom(): ReactElement {
  return (
    <div className="lost-room">
      <Machine />
      <h1>Nothing plays here</h1>
      <Link className="ac-btn" href="/">
        Back to the games
      </Link>
    </div>
  );
}

/** Inside the Afterclass shell, when a room threw while drawing. `again` redraws it. */
export function BrokeRoom({ again }: { readonly again: () => void }): ReactElement {
  return (
    <div className="lost-room">
      <Machine cells={BROKE_CELLS} label="An arcade machine with an out of order note taped to its screen, which reads OOPS" />
      <h1>That room broke</h1>
      <button type="button" className="ac-btn" onClick={again}>
        Try again
      </button>
    </div>
  );
}

/** On a game host, in Quad's own look. */
export function LostCell(): ReactElement {
  return (
    <main className="quad-page">
      <div className="lost-quad">
        <Board />
        <h1>No pixel at this address</h1>
        <Link className="quad-btn quad-btn--primary quad-btn--lg" href="/canvas">
          Back to the canvas
        </Link>
      </div>
    </main>
  );
}
