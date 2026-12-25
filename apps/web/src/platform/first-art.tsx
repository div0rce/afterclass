// apps/web — the artwork of first run (docs/FRONTEND.md §9b): one scene for each part of Afterclass,
// drawn in the feed's hand (feed-art.tsx) so the tour looks like the feed it leads to. The pink
// player is the newcomer: the same one who has an empty seat beside them on the sign-in card.
// Nothing here is a number or a name: a scene shows what a place is, never what happened in it.
//
// A scene plays when its card arrives, like a short film: each part comes in on its beat (`enter`),
// and then keeps the small motion the feed's scenes have. The drawing is whole without any of it;
// start.css holds the motion and leaves it out for anyone who asked for less.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { platform } from '@quad/core';
import { Board, bubble, colorOf, crowd, dorm, eyes, H, INK, PAPER, patch, STAMP_MARK, throwMark, tiles, type Mood } from './feed-art';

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
    <g key={key} className={`st-a-${how}`} style={{ '--st-beat': beat } as CSSProperties}>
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

/** The welcome: the newcomer comes up between two players already here, and one of them is glad of it. */
export function HelloScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 28)}
      {enter('rise', 0, figure(YELLOW, 70, 338, 50, 'plain', 1))}
      {enter('rise', 1, figure(CYAN, 330, 338, 50, 'plain', -1))}
      {enter('rise', 3, figure(PINK, 200, 306, 66, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        6,
        bubble(84, 170, 100, 68, <path d={STAMP_MARK.heart} fill={PINK} stroke={INK} strokeWidth="2.4" strokeLinejoin="round" transform="translate(0 32) scale(1.25)" />, 'fd-a-say'),
      )}
    </Board>
  );
}

/** A feed card in small: the lit scene with its mark, and the counter with one line and one key. */
function mini(x: number, y: number, tilt: number, color: string, mark: ReactNode, className?: string): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`}>
      <g className={className}>
        <rect x="-62" y="-88" width="140" height="192" rx="20" fill={INK} opacity="0.35" />
        <rect x="-70" y="-96" width="140" height="192" rx="20" fill={INK} stroke={INK} strokeWidth="4" />
        <path d="M-66 -76A16 16 0 0 1 -50 -92H50A16 16 0 0 1 66 -76V24H-66Z" fill={color} />
        {mark}
        <rect x="-50" y="42" width="64" height="12" rx="6" fill={PAPER} />
        <rect x="-50" y="64" width="100" height="18" rx="8" fill={color} />
      </g>
    </g>
  );
}

/** The feed: cards coming up one at a time, and the newcomer reading them. */
export function ReelScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 5, mini(300, 430, 5, '#ff8f6b', <path d="M-26 -52H-2V-28H-26ZM2 -52H26V-28H2ZM-26 -24H-2V0H-26Z" fill={INK} />))}
      {enter('rise', 3, mini(294, 250, -4, '#7cf29a', <path d={STAMP_MARK.star} fill={INK} transform="translate(0 -34) scale(1.7)" />))}
      {enter('rise', 1, mini(306, 66, 7, CYAN, throwMark('rock', -30, -66, 60), 'fd-a-bob'))}
      {enter('rise', 0, figure(PINK, 104, 326, 58, 'glad', 1))}
    </Board>
  );
}

/** The daily: everybody says one thing, the newcomer says another, and the day's five light up. */
export function FiveScene(): ReactElement {
  return (
    <Board>
      {crowd(232, 30)}
      {[60, 340].map((x) => (
        <g key={x} transform={`translate(${x} 318)`} fill={INK}>
          <circle r="46" />
          <path d={`M-46 0V${H}H46V0Z`} />
          <circle cx="-17" cy="-5" r="12" fill="#fff" />
          <circle cx="17" cy="-5" r="12" fill="#fff" />
          <circle cx={-17 + (x < 200 ? 5 : -5)} cy="-5" r="6" fill={INK} />
          <circle cx={17 + (x < 200 ? 5 : -5)} cy="-5" r="6" fill={INK} />
        </g>
      ))}
      {enter('rise', 0, figure(PINK, 200, 290, 64, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        3,
        bubble(
          200,
          92,
          196,
          76,
          <>
            {tiles(-80, 22, 28)}
            {[0, 1, 2, 3, 4].map((i) => enter('pop', 5 + i * 1.5, <rect x={-80 + i * 33.04} y="22" width="28" height="28" rx="6.16" fill={i === 4 ? '#7cf29a' : '#3ddc84'} stroke={INK} strokeWidth="3" />, `t${i}`))}
          </>,
          'fd-a-say',
        ),
      )}
    </Board>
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

/** The room: a dorm room seen from its corner, the things that move in, and the one who lives there. */
export function DormScene(): ReactElement {
  return (
    <Board>
      {crowd(224, 26)}
      <g transform="translate(240 -104) scale(1.24)">
        {enter(
          'pop',
          0,
          <>
            {dorm()}
            {/* a rug, then a plant: what the room is for */}
            {enter('drop', 4, <path d="M-70 380L-36 363L-2 380L-36 397Z" fill={PINK} stroke={INK} strokeWidth="4" strokeLinejoin="round" />)}
            {enter(
              'drop',
              6,
              <>
                <path d="M-64 332C-76 326 -78 314 -72 306C-66 312 -62 322 -64 332ZM-62 332C-58 318 -50 312 -42 312C-44 322 -50 330 -62 332ZM-63 334C-66 322 -64 308 -58 300C-54 310 -56 324 -63 334Z" fill="#19c2a0" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
                <path d="M-73 332H-53L-56 350H-70Z" fill={YELLOW} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
              </>,
            )}
          </>,
        )}
      </g>
      {enter('rise', 2, figure(PINK, 66, 356, 48, 'glad', 1, 'fd-a-bob'))}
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

/** Drops: a tag stuck on a post, a phone held up to it, and what it gave. */
export function TagScene(): ReactElement {
  return (
    <Board>
      {crowd(230, 26)}
      <g transform="translate(20 0)">
        <path d={`M300 40V${H}`} stroke={INK} strokeWidth="22" strokeLinecap="round" />
        <path d={`M296 44V${H}`} stroke="#3a428f" strokeWidth="6" strokeLinecap="round" />
        {/* what the tag gave: a star, kept */}
        {enter(
          'pop',
          6,
          <g className="fd-a-bob">
            <rect x="262" y="70" width="92" height="92" rx="20" fill={INK} opacity="0.35" />
            <rect x="254" y="62" width="92" height="92" rx="20" fill={PAPER} stroke={INK} strokeWidth="4" />
            <path d={STAMP_MARK.star} fill={YELLOW} stroke={INK} strokeWidth="2.4" strokeLinejoin="round" transform="translate(300 108) scale(1.7)" />
          </g>,
        )}
        {enter('pop', 5, <path d="M300 174V196M276 182L284 198M324 182L316 198" stroke={INK} strokeWidth="5" strokeLinecap="round" />)}
        {/* the tag */}
        <circle cx="304" cy="258" r="42" fill={INK} opacity="0.35" />
        <circle cx="300" cy="254" r="42" fill="#19c2a0" stroke={INK} strokeWidth="4" />
        <g className="fd-a-blink" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round">
          <path d="M286 264A16 16 0 0 1 286 244" />
          <path d="M274 276A32 32 0 0 1 274 232" />
        </g>
        <circle cx="302" cy="254" r="8" fill={INK} />
      </g>
      {enter('rise', 0, figure(PINK, 100, 336, 56, 'glad', 1))}
      {/* the phone, held up to the tag */}
      {enter(
        'rise',
        2,
        <g transform="translate(232 300) rotate(14)">
          <rect x="-26" y="-48" width="64" height="108" rx="14" fill={INK} opacity="0.35" />
          <rect x="-32" y="-54" width="64" height="108" rx="14" fill={INK} stroke={INK} strokeWidth="4" />
          <rect x="-24" y="-44" width="48" height="76" rx="6" fill={PAPER} />
          {enter('pop', 7, <path d={STAMP_MARK.star} fill={YELLOW} stroke={INK} strokeWidth="3" strokeLinejoin="round" transform="translate(0 -6) scale(0.9)" />)}
        </g>,
      )}
    </Board>
  );
}

/** One ticket, the size of a hand, drawn around 0,0. */
function ticket(x: number, y: number, tilt: number): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`}>
      <path d="M-30 -18H30V-6A6 6 0 0 0 30 6V18H-30V6A6 6 0 0 0 -30 -6Z" fill={INK} opacity="0.35" transform="translate(5 5)" />
      <path d="M-30 -18H30V-6A6 6 0 0 0 30 6V18H-30V6A6 6 0 0 0 -30 -6Z" fill={YELLOW} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M-12 -10V10" stroke={INK} strokeWidth="3" strokeDasharray="3 5" strokeLinecap="round" />
    </g>
  );
}

/**
 * The end of first run: the new player, in their own color with their own mark on their chest, in
 * the seat that was open, and the tickets first run pays coming down. `paid` is false when nothing
 * was paid, so no ticket is drawn that was not given.
 */
export function SeatedScene({ who, paid }: { readonly who: Pick<platform.PlayerCard, 'handle' | 'avatar'>; readonly paid: boolean }): ReactElement {
  const fill = colorOf(who);
  // The two beside them never wear the player's own color.
  const [left = PINK, right = CYAN] = [PINK, CYAN, '#a98bff', '#7cf29a'].filter((c) => c.toLowerCase() !== fill.toLowerCase());
  return (
    <Board>
      {crowd(228, 28)}
      {figure(left, 78, 334, 52, 'glad', 1)}
      {figure(right, 322, 334, 52, 'glad', -1)}
      {enter('rise', 1, figure(fill, 200, 304, 66, 'glad', 0, 'fd-a-bob', patch(who, 0, 66 * 0.95, 66 * 1.05)))}
      {paid
        ? [
            [112, 150, -14],
            [204, 96, 8],
            [300, 158, 18],
          ].map(([x, y, tilt], i) => enter('drop', 4 + i * 1.5, ticket(x ?? 0, y ?? 0, tilt ?? 0), `k${i}`))
        : null}
    </Board>
  );
}
