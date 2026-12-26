// apps/web — scenes shared by the feed and the how-tos (docs/FRONTEND.md §9b-2), drawn in the feed's
// hand (feed-art.tsx). Nothing here is a number or a name: a scene shows what a place is, never what
// happened in it.
//
// In a how-to a scene plays when its card arrives, like a short film: each part comes in on its beat
// (`enter`), and then keeps the small motion the feed's scenes have. The drawing is whole without any of
// it; howto.css holds the motion and leaves it out for anyone who asked for less.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { Board, crowd, eyes, H, INK, PAPER, STAMP_MARK, throwMark, type Mood } from './feed-art';

const PINK = '#ff4d8f';
const YELLOW = '#ffd635';
const CYAN = '#51e9f4';

/** The arcade's light on a card about it: its blue, and its six-letter word on one line. */
export const ARCADE_LIGHT = { '--room': '#2743ff', '--room-ink': '#fff', '--fd-word': 'min(36cqw, 52cqh)' } as CSSProperties;

/** How a part of a scene arrives: up from behind the counter, out of nothing, or down from above. */
export type Entrance = 'rise' | 'pop' | 'drop';

/** A part of a scene that arrives `beat` beats after its card does. */
export function enter(how: Entrance, beat: number, children: ReactNode, key?: string): ReactElement {
  return (
    <g key={key} className={`ht-a-${how}`} style={{ '--ht-beat': beat } as CSSProperties}>
      {children}
    </g>
  );
}

/** Somebody at the counter in one flat color, with something on their chest. */
export function figure(fill: string, x: number, y: number, r: number, mood: Mood = 'plain', look = 0, className?: string, chest?: ReactNode): ReactElement {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={className}>
        <circle r={r} fill={fill} stroke={INK} strokeWidth="4" />
        <path d={`M${-r} 0V${H}H${r}V0`} fill={fill} stroke={INK} strokeWidth="4" />
        <path d={`M${-r + 2} 0H${r - 2}`} stroke={fill} strokeWidth="6" />
        {eyes(r, mood, look)}
        {mood === 'glad' ? <path d={`M${-r * 0.3} ${r * 0.32}Q0 ${r * 0.68} ${r * 0.3} ${r * 0.32}`} fill="none" stroke={INK} strokeWidth={r * 0.1} strokeLinecap="round" /> : null}
        {chest}
      </g>
    </g>
  );
}

/** One arcade cabinet: a marquee, a screen and a stick. It runs down behind the counter. */
function cabinet(x: number, y: number, k: number, color: string, screen: ReactNode, className?: string): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <path d={`M-48 -142H64V${H}H-48Z`} fill={INK} opacity="0.35" />
      <path d={`M-56 -138A12 12 0 0 1 -44 -150H44A12 12 0 0 1 56 -138V${H}H-56Z`} fill={PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <rect x="-44" y="-138" width="88" height="22" rx="6" fill={color} stroke={INK} strokeWidth="4" />
      <rect x="-44" y="-104" width="88" height="80" rx="10" fill={INK} />
      <g className={className}>{screen}</g>
      <path d="M-56 -12H56L46 14H-46Z" fill={color} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M-22 -8V-26" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <circle cx="-22" cy="-30" r="8" fill={INK} />
      <circle cx="12" cy="-2" r="6" fill={INK} />
      <circle cx="30" cy="-2" r="6" fill={INK} />
    </g>
  );
}

/** The arcade: this week's cabinet lit and being played, last week's beside it, and next week's still a secret. */
export function CabinetScene(): ReactElement {
  const cells = [PINK, '', YELLOW, '', CYAN, PINK, YELLOW, '', ''];
  let lit = 0;
  return (
    <Board>
      {crowd(214, 26)}
      {enter('rise', 0, cabinet(78, 316, 0.86, PINK, throwMark('scissors', -26, -90, 52, PAPER)))}
      {enter(
        'rise',
        1,
        cabinet(
          322,
          316,
          0.86,
          '#19c2a0',
          <text className="fd-art-num" x="0" y="-44" textAnchor="middle" fontSize="60" fill="#3a428f">
            ?
          </text>,
          'fd-a-blink',
        ),
      )}
      {enter(
        'rise',
        2,
        cabinet(
          200,
          322,
          1.14,
          YELLOW,
          <>
            <rect x="-38" y="-98" width="76" height="68" rx="6" fill="#1e2456" />
            {cells.map((c, i) => (c ? enter('pop', 5 + (lit += 1), <rect x={-33 + (i % 3) * 23} y={-94 + Math.floor(i / 3) * 21} width="20" height="18" rx="3" fill={c} />, `c${i}`) : null))}
            <rect className="fd-a-blink" x="13" y="-52" width="20" height="18" rx="3" fill="#fff" />
          </>,
        ),
      )}
      {enter('rise', 4, figure(PINK, 62, 396, 40, 'glad', 1))}
    </Board>
  );
}

/** A crew's mark, worn on the chest and flown on the banner. */
export function emblem(size: number): ReactElement {
  return (
    <g>
      <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.22} fill={INK} />
      <path d={STAMP_MARK.bolt} fill={YELLOW} transform={`scale(${size / 48})`} />
    </g>
  );
}

/** Crews: three players come up under one banner, wearing one mark. */
export function CrewScene(): ReactElement {
  return (
    <Board>
      {crowd(232, 26)}
      {enter(
        'rise',
        4,
        <>
          <path d="M200 96V330" stroke={INK} strokeWidth="8" strokeLinecap="round" />
          <g className="fd-a-bob">
            <path d="M208 108H324L296 146L324 184H208Z" fill={INK} opacity="0.35" />
            <path d="M200 100H316L288 138L316 176H200Z" fill={PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
            <g transform="translate(238 138)">{emblem(44)}</g>
          </g>
        </>,
      )}
      {enter('rise', 0, figure(YELLOW, 82, 344, 46, 'plain', 1, undefined, <g transform="translate(0 66)">{emblem(40)}</g>))}
      {enter('rise', 1, figure(CYAN, 318, 344, 46, 'plain', -1, undefined, <g transform="translate(0 66)">{emblem(40)}</g>))}
      {enter('rise', 2, figure(PINK, 200, 330, 58, 'glad', 0, undefined, <g transform="translate(0 82)">{emblem(48)}</g>))}
    </Board>
  );
}
