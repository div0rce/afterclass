// apps/web — the pictures on Semester Wrapped's cards (docs/WRAPPED.md, docs/DESIGN.md). One subject to
// a card, drawn in code as flat shapes with ink outlines and a hard shadow that falls down and to the
// right. Plain SVG with every color written in: the same drawing is used on the page and inside the
// share image (next/og), which reads no stylesheet. No text in a drawing: the number is the card's.
import type { ReactElement } from 'react';
import type { wrapped } from '@quad/core';

export const INK = '#0b0d1c';
export const PAPER = '#f7f4ea';
const TICKET = '#ffd635';

/** The color each card is lit in. One color to a card, as one to a room. */
export const CARD_COLOR: Readonly<Record<wrapped.CardKind, string>> = {
  days: '#51e9f4',
  streak: '#ffd635',
  daily: '#7cf29a',
  pixels: '#ff5c5c',
  matches: '#ff4d8f',
  drops: '#ff9d4d',
  items: '#a98bff',
  tickets: '#b6f03c',
};

/** Every drawing sits on this board; its bottom edge is the counter the subject stands on. */
export const BOARD = 360;
const SHADOW = 10;
const line = { stroke: INK, strokeWidth: 8, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

/** Days ticked on the calendar: one for each day played, up to the sheet's five weeks. */
export const CALENDAR_CELLS = 35;

/** A wall calendar with a day inked in for each day the player showed up. */
function days(n: number): ReactElement {
  const cells = [];
  for (let i = 0; i < CALENDAR_CELLS; i += 1) {
    const x = 78 + (i % 7) * 30;
    const y = 148 + Math.floor(i / 7) * 30;
    cells.push(<rect key={i} x={x} y={y} width="24" height="24" rx="5" fill={i < n ? INK : '#dcd6c2'} />);
  }
  return (
    <g>
      <rect x={60 + SHADOW} y={56 + SHADOW} width="240" height="260" rx="20" fill={INK} />
      <rect x="60" y="56" width="240" height="260" rx="20" fill={PAPER} {...line} />
      <path d="M60 120V76a20 20 0 0 1 20-20h200a20 20 0 0 1 20 20v44Z" fill="#ff5c5c" {...line} />
      <rect x="112" y="34" width="16" height="48" rx="8" fill={PAPER} {...line} strokeWidth={6} />
      <rect x="232" y="34" width="16" height="48" rx="8" fill={PAPER} {...line} strokeWidth={6} />
      {cells}
    </g>
  );
}

/** A flame: the streak's own mark. */
function streak(): ReactElement {
  const outer = 'M184 28C204 104 296 144 296 232C296 300 244 340 180 340C116 340 64 300 64 232C64 180 106 160 116 104C146 126 168 86 184 28Z';
  return (
    <g>
      <path d={outer} fill={INK} transform={`translate(${SHADOW} ${SHADOW})`} />
      <path d={outer} fill="#ff4500" {...line} />
      <path d="M182 176C202 212 238 232 238 276C238 312 212 332 180 332C148 332 122 312 122 276C122 244 166 226 182 176Z" fill={TICKET} {...line} strokeWidth={6} />
      <path d="M180 262C190 278 204 286 204 304C204 320 194 330 180 330C166 330 156 320 156 304C156 290 174 282 180 262Z" fill={PAPER} />
    </g>
  );
}

/** The daily game's five tiles on their tray, under the bubble an answer is said in. */
function daily(): ReactElement {
  const tiers = ['#7cf29a', '#1f9d57', '#7cf29a', '#3ddc84', '#7cf29a'];
  return (
    <g>
      <rect x={64 + SHADOW} y={40 + SHADOW} width="232" height="132" rx="36" fill={INK} />
      <rect x="64" y="40" width="232" height="132" rx="36" fill="#fff" {...line} />
      <path d="M156 168L180 208L204 168Z" fill="#fff" {...line} />
      <path d="M150 166H210" stroke="#fff" strokeWidth="10" />
      <circle cx="126" cy="106" r="16" fill={INK} />
      <circle cx="180" cy="106" r="16" fill={INK} />
      <circle cx="234" cy="106" r="16" fill={INK} />
      <rect x={18 + SHADOW} y={236 + SHADOW} width="324" height="84" rx="24" fill={INK} opacity="0.35" />
      <rect x="18" y="236" width="324" height="84" rx="24" fill={INK} />
      {tiers.map((fill, i) => (
        <rect key={i} x={32 + i * 60} y="250" width="56" height="56" rx="14" fill={fill} />
      ))}
    </g>
  );
}

const HEART = ['........', '.##..##.', '########', '########', '.######.', '..####..', '...##...', '........'];

/** A corner of the Quad's canvas with a heart painted on it, and the reticle on the last cell. */
function pixels(): ReactElement {
  const cells = [];
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      if (HEART[y]?.[x] === '#') cells.push(<rect key={`${x}-${y}`} x={40 + x * 35} y={36 + y * 35} width="35" height="35" fill="#cc0033" />);
    }
  }
  return (
    <g>
      <rect x={36 + SHADOW} y={32 + SHADOW} width="288" height="288" rx="12" fill={INK} />
      <rect x="36" y="32" width="288" height="288" rx="12" fill={PAPER} {...line} />
      {cells}
      <rect x="250" y="246" width="35" height="35" fill={TICKET} />
      <rect x="244" y="240" width="47" height="47" rx="4" fill="none" {...line} strokeWidth={6} />
    </g>
  );
}

/** Scissors over a sheet of paper: a quick match, won. */
function matches(): ReactElement {
  const blades = 'M180 196L112 44L146 40L198 184ZM180 196L248 44L214 40L162 184Z';
  return (
    <g>
      <rect x={70 + SHADOW} y={150 + SHADOW} width="220" height="170" rx="12" fill={INK} transform="rotate(-6 180 235)" />
      <rect x="70" y="150" width="220" height="170" rx="12" fill="#fff" {...line} transform="rotate(-6 180 235)" />
      <path d="M180 196L128 262M180 196L232 262" fill="none" stroke={INK} strokeWidth="24" strokeLinecap="round" />
      <circle cx="120" cy="276" r="36" fill="none" stroke={INK} strokeWidth="24" />
      <circle cx="240" cy="276" r="36" fill="none" stroke={INK} strokeWidth="24" />
      <path d={blades} fill={INK} transform={`translate(${SHADOW} ${SHADOW})`} opacity="0.35" />
      <path d={blades} fill="#dfe6f5" {...line} strokeWidth={6} />
      <circle cx="180" cy="196" r="10" fill={PAPER} stroke={INK} strokeWidth="4" />
    </g>
  );
}

/** A map pin carrying the code a drop is found by. */
function drops(): ReactElement {
  const pin = 'M180 334C124 258 76 208 76 148A104 104 0 0 1 284 148C284 208 236 258 180 334Z';
  return (
    <g>
      <path d={pin} fill={INK} transform={`translate(${SHADOW} ${SHADOW})`} />
      <path d={pin} fill={PAPER} {...line} />
      <rect x="120" y="88" width="120" height="120" rx="14" fill={INK} />
      <rect x="134" y="102" width="36" height="36" rx="6" fill={PAPER} />
      <rect x="190" y="102" width="36" height="36" rx="6" fill={PAPER} />
      <rect x="134" y="158" width="36" height="36" rx="6" fill={PAPER} />
      <rect x="145" y="113" width="14" height="14" fill={INK} />
      <rect x="201" y="113" width="14" height="14" fill={INK} />
      <rect x="145" y="169" width="14" height="14" fill={INK} />
      <rect x="190" y="158" width="14" height="14" fill={PAPER} />
      <rect x="212" y="180" width="14" height="14" fill={PAPER} />
    </g>
  );
}

/** A locker with its door ajar and a star stuck on it. */
function items(): ReactElement {
  return (
    <g>
      <rect x={92 + SHADOW} y={28 + SHADOW} width="176" height="304" rx="12" fill={INK} />
      <rect x="92" y="28" width="176" height="304" rx="12" fill={INK} {...line} />
      <path d="M92 40a12 12 0 0 1 12-12h132l-20 16v272l20 16H104a12 12 0 0 1-12-12Z" fill="#51e9f4" {...line} />
      <path d="M122 68H190M122 92H190M122 116H190" fill="none" {...line} strokeWidth={6} />
      <rect x="182" y="172" width="14" height="44" rx="7" fill={PAPER} {...line} strokeWidth={5} />
      <path d="M150 208l10 22 24 2-18 16 6 24-22-13-22 13 6-24-18-16 24-2Z" fill={TICKET} {...line} strokeWidth={5} />
      <rect x="232" y="150" width="20" height="32" rx="4" fill={TICKET} />
    </g>
  );
}

/** Two tickets, one on top of the other. */
function tickets(field: string): ReactElement {
  const stub = 'M40 130h280v36a24 24 0 0 0 0 48v36H40v-36a24 24 0 0 0 0-48Z';
  return (
    <g>
      <g transform="rotate(9 180 190) translate(6 18)">
        <path d={stub} fill={PAPER} {...line} />
      </g>
      <g transform="rotate(-8 180 190)">
        <path d={stub} fill={INK} transform={`translate(${SHADOW} ${SHADOW})`} />
        <path d={stub} fill={TICKET} {...line} />
        <path d="M250 142V238" fill="none" stroke={INK} strokeWidth="6" strokeDasharray="8 12" strokeLinecap="round" />
        <path d="M150 150l12 26 28 3-21 19 7 28-26-15-26 15 7-28-21-19 28-3Z" fill={INK} />
        <circle cx="285" cy="190" r="10" fill={field} stroke={INK} strokeWidth="5" />
      </g>
    </g>
  );
}

/** Plain functions, not components: the share image's renderer draws only SVG's own elements inside an svg. */
const DRAW: Readonly<Record<wrapped.CardKind, (n: number) => ReactElement>> = {
  days, streak, daily, pixels, matches, drops, items, tickets: () => tickets(CARD_COLOR.tickets),
};

/** The picture for one card. `n` is the card's number, for the one drawing that counts with it. */
export function CardArt({ kind, n = 0, size }: { readonly kind: wrapped.CardKind; readonly n?: number; /** A fixed size in px, for the share image. Left out, the stylesheet sizes it. */ readonly size?: number }): ReactElement {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" {...(size ? { width: size, height: size, style: { width: size, height: size, flexShrink: 0 } } : {})} viewBox={`0 0 ${BOARD + SHADOW * 2} ${BOARD + SHADOW * 2}`} aria-hidden="true" focusable="false">
      {DRAW[kind](n)}
    </svg>
  );
}
