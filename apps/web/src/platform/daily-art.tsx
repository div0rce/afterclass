// apps/web — the daily game's artwork, drawn in code like the game covers (covers.tsx): a crowd that
// all says the same thing, and the one who doesn't. Parts that move carry a `daily-a-*` class that
// daily.css animates.
import type { ReactElement } from 'react';

const INK = '#0b0d1c';
const FIELD = '#7cf29a';
const FAR = '#2f8f55';
const ODD = '#ff4d8f';

/** One of the crowd: a head, two eyes turned toward `look`, and the thing everybody says. */
function Same({ x, y, r, fill, look }: { readonly x: number; readonly y: number; readonly r: number; readonly fill: string; readonly look: number }): ReactElement {
  const eye = r * 0.26;
  return (
    <g transform={`translate(${x} ${y})`}>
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
function Odd({ x, y, r }: { readonly x: number; readonly y: number; readonly r: number }): ReactElement {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="daily-a-odd">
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

/** The wide scene on the daily page: two rows of the same answer, and you. `quiet` leaves you out. */
export function DailyScene({ quiet = false }: { readonly quiet?: boolean }): ReactElement {
  return (
    <svg className="daily-scene" viewBox="0 0 600 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      {BACK.map((x) => (
        <Same key={x} x={x} y={196} r={30} fill={FAR} look={x < 328 ? 1 : -1} />
      ))}
      {FRONT.map((x) => (
        <Same key={x} x={x} y={268} r={42} fill={INK} look={x < 328 ? 1 : -1} />
      ))}
      {quiet ? <Same x={328} y={268} r={42} fill={INK} look={0} /> : <Odd x={328} y={248} r={44} />}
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
      {[30, 110, 190, 270].map((x) => (
        <Same key={x} x={x} y={262} r={26} fill={FAR} look={x < 150 ? 1 : -1} />
      ))}
      {[-4, 84, 260].map((x) => (
        <Same key={x} x={x} y={352} r={38} fill={INK} look={x < 150 ? 1 : -1} />
      ))}
      <Odd x={172} y={332} r={40} />
    </svg>
  );
}
