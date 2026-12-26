// apps/web — the daily game's artwork, drawn in code like the game covers (covers.tsx): a crowd that
// all says the same thing, and the one who doesn't. Parts that move carry a `daily-a-*` class that
// daily.css animates.
import type { CSSProperties, ReactElement } from 'react';

const INK = '#0b0d1c';
const FIELD = '#7cf29a';
const FAR = '#2f8f55';
const ODD = '#ff4d8f';

/** One of the crowd: a head, two eyes turned toward `look`, and the thing everybody says. */
// Plain functions, not components: the share card's renderer only draws built-in elements inside an <svg>.
function same(x: number, y: number, r: number, fill: string, look: number): ReactElement {
  const eye = r * 0.26;
  return (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
      <rect x={-r * 0.62} y={-r * 2.15} width={r * 1.24} height={r * 0.78} rx={r * 0.2} fill={fill} />
      <path d={`M${-r * 0.2} ${-r * 1.4}L0 ${-r * 1.12}L${r * 0.2} ${-r * 1.4}Z`} fill={fill} />
      <path d={`M${-r * 0.36} ${-r * 1.76}H${r * 0.36}`} stroke={FIELD} strokeWidth={r * 0.16} strokeLinecap="round" />
      <circle r={r} fill={fill} />
      <path d={`M${-r} 0V${r * 8}H${r}V0Z`} fill={fill} />
      <circle cx={-r * 0.36} cy={-r * 0.1} r={eye} fill="#fff" />
      <circle cx={r * 0.36} cy={-r * 0.1} r={eye} fill="#fff" />
      <circle cx={-r * 0.36 + look * eye * 0.5} cy={-r * 0.1} r={eye * 0.5} fill={INK} />
      <circle cx={r * 0.36 + look * eye * 0.5} cy={-r * 0.1} r={eye * 0.5} fill={INK} />
    </g>
  );
}

/** The one who says something else: brighter, a little taller, with a star nobody else has. */
function odd(x: number, y: number, r: number, say = true): ReactElement {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="daily-a-odd">
        {say ? (
        <g className="daily-a-say">
          <rect x={-r * 1.1 + 5} y={-r * 3.3 + 5} width={r * 2.2} height={r * 1.7} rx={r * 0.4} fill={INK} />
          <rect x={-r * 1.1} y={-r * 3.3} width={r * 2.2} height={r * 1.7} rx={r * 0.4} fill="#fff" stroke={INK} strokeWidth="4" />
          <path d={`M${-r * 0.3} ${-r * 1.62}L0 ${-r * 1.2}L${r * 0.3} ${-r * 1.62}Z`} fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
          <path d={`M${-r * 0.34} ${-r * 1.66}H${r * 0.34}`} stroke="#fff" strokeWidth="6" />
          <path
            transform={`translate(0 ${-r * 2.45}) scale(${r / 34})`}
            d="M0 -22L6.5 -8.5L21 -6.8L10.4 3.4L13 18L0 11L-13 18L-10.4 3.4L-21 -6.8L-6.5 -8.5Z"
            fill={ODD}
            stroke={INK}
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
        </g>
        ) : null}
        <circle r={r} fill={ODD} stroke={INK} strokeWidth="4" />
        <path d={`M${-r} 0V${r * 8}H${r}V0`} fill={ODD} stroke={INK} strokeWidth="4" />
        <path d={`M${-r + 2} 0H${r - 2}`} stroke={ODD} strokeWidth="6" />
        <circle cx={-r * 0.36} cy={-r * 0.12} r={r * 0.27} fill="#fff" />
        <circle cx={r * 0.36} cy={-r * 0.12} r={r * 0.27} fill="#fff" />
        <circle cx={-r * 0.36} cy={-r * 0.18} r={r * 0.13} fill={INK} />
        <circle cx={r * 0.36} cy={-r * 0.18} r={r * 0.13} fill={INK} />
        <path d={`M${-r * 0.3} ${r * 0.34}Q0 ${r * 0.7} ${r * 0.3} ${r * 0.34}`} fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round" />
      </g>
    </g>
  );
}

const BACK = [40, 132, 224, 316, 408, 500, 592];
const FRONT = [-8, 104, 216, 440, 552];

/** One of the crowd on a day with nothing to answer: the same head, eyes shut. */
function dozing(x: number, y: number, r: number, fill: string, lid: string): ReactElement {
  return (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
      <circle r={r} fill={fill} />
      <path d={`M${-r} 0V${r * 8}H${r}V0Z`} fill={fill} />
      <path
        d={`M${-r * 0.58} ${-r * 0.08}Q${-r * 0.36} ${r * 0.16} ${-r * 0.14} ${-r * 0.08}M${r * 0.14} ${-r * 0.08}Q${r * 0.36} ${r * 0.16} ${r * 0.58} ${-r * 0.08}`}
        fill="none"
        stroke={lid}
        strokeWidth={r * 0.13}
        strokeLinecap="round"
      />
    </g>
  );
}

/** A day with no game: the whole crowd is asleep, and so is the one who always has something to say. */
export function DozeScene(): ReactElement {
  const z = (x: number, y: number, size: number, beat: number): ReactElement => (
    <path key={beat} className="daily-a-z" style={{ '--beat': beat } as CSSProperties} d={`M${x} ${y}h${size}l${-size} ${size}h${size}`} fill="none" stroke={INK} strokeWidth={size * 0.24} strokeLinecap="round" strokeLinejoin="round" />
  );
  return (
    <svg className="daily-scene" viewBox="0 0 600 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      {BACK.map((x) => dozing(x, 196, 30, FAR, FIELD))}
      {FRONT.map((x) => dozing(x, 268, 42, INK, FIELD))}
      <g transform="translate(328 248)">
        <circle r="44" fill={ODD} stroke={INK} strokeWidth="4" />
        <path d="M-44 0V352H44V0" fill={ODD} stroke={INK} strokeWidth="4" />
        <path d="M-42 0H42" stroke={ODD} strokeWidth="6" />
        <path d="M-26 -4Q-16 8 -6 -4M6 -4Q16 8 26 -4" fill="none" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />
        <circle cy="20" r="6" fill={INK} />
      </g>
      {[z(372, 176, 18, 0), z(394, 132, 26, 1), z(424, 74, 36, 2)]}
    </svg>
  );
}

/** The wide scene on the daily page: two rows of the same answer, and you. */
export function DailyScene({ width, height }: { /** Fixed pixels, for the share card; a page sizes it in CSS. */ readonly width?: number; readonly height?: number }): ReactElement {
  return (
    <svg className="daily-scene" viewBox="0 0 600 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false" {...(width && height ? { width, height } : {})}>
      {BACK.map((x) => same(x, 196, 30, FAR, x < 328 ? 1 : -1))}
      {FRONT.map((x) => same(x, 268, 42, INK, x < 328 ? 1 : -1))}
      {odd(328, 248, 44)}
    </svg>
  );
}

const BAND_BACK = [414, 322, 230, 138, 46, -46];
const BAND_FRONT = [348, 236, 124, 12, -100];

/**
 * The crowd in the arcade's daily band: the same answer over and over, running off the band's left
 * edge, and at the near end the one who says something else. It is held by its right end, so a band
 * of any width cuts the crowd and never the one.
 */
export function DailyBandScene(): ReactElement {
  return (
    <svg className="daily-band" viewBox="0 86 520 214" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
      {BAND_BACK.map((x) => same(x, 196, 30, FAR, 1))}
      {BAND_FRONT.map((x) => same(x, 268, 42, INK, 1))}
      {odd(460, 248, 44)}
    </svg>
  );
}

/** One of the crowd with nothing to say yet: a head and two eyes turned up toward the prompt. */
function waiting(x: number, y: number, r: number, fill: string, look: number): ReactElement {
  const eye = r * 0.26;
  return (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
      <circle r={r} fill={fill} />
      <path d={`M${-r} 0V${r * 8}H${r}V0Z`} fill={fill} />
      <circle cx={-r * 0.36} cy={-r * 0.16} r={eye} fill="#fff" />
      <circle cx={r * 0.36} cy={-r * 0.16} r={eye} fill="#fff" />
      <circle cx={-r * 0.36 + look * eye * 0.4} cy={-r * 0.16 - eye * 0.4} r={eye * 0.5} fill={INK} />
      <circle cx={r * 0.36 + look * eye * 0.4} cy={-r * 0.16 - eye * 0.4} r={eye * 0.5} fill={INK} />
    </g>
  );
}

const ASK_BACK = Array.from({ length: 13 }, (_, i) => 40 + i * 92);
const ASK_FRONT = [-8, 216, 328, 440, 552, 664, 776, 888, 1000, 1112, 1224];
/** Where the player stands in the play scene, in the scene's own units from its left edge. */
export const ASK_YOU = 110;

/**
 * The scene under a prompt: the campus waiting, and the player among them, whose speech bubble is
 * the answer box above. It is cut from the left at a fixed scale, so the player stands at the same
 * place on every screen and the bubble's tail points at them.
 */
export function AskScene(): ReactElement {
  return (
    <svg className="daily-crowd" viewBox="0 120 1200 180" preserveAspectRatio="xMinYMax slice" aria-hidden="true" focusable="false">
      {ASK_BACK.map((x) => waiting(x, 196, 30, FAR, x < ASK_YOU ? 1 : -1))}
      {ASK_FRONT.map((x) => waiting(x, 268, 42, INK, x < ASK_YOU ? 1 : -1))}
      {odd(ASK_YOU, 250, 44, false)}
    </svg>
  );
}

/** The 3:4 cover, for the homepage. */
export function DailyCover(): ReactElement {
  return (
    <svg className="ac-art" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill={FIELD} />
      <text className="ac-art-display" x="22" y="72" fontSize="58" fill={INK} textLength="256" lengthAdjust="spacingAndGlyphs">
        DAILY
      </text>
      {[30, 110, 190, 270].map((x) => same(x, 262, 26, FAR, x < 150 ? 1 : -1))}
      {[-4, 84, 260].map((x) => same(x, 352, 38, INK, x < 150 ? 1 : -1))}
      {odd(172, 332, 40)}
    </svg>
  );
}
