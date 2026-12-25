// apps/web — the pictures a how-to is told in (docs/FRONTEND.md §9b-2): drawn in the feed's hand, with
// the same newcomer the tour introduced. Every number a scene shows is handed to it, and it was the
// server's first. A scene plays when its card arrives (first-art.tsx `enter`) and is whole without it.
import type { ReactElement, ReactNode } from 'react';
import { Board, bubble, crowd, INK, PAPER } from './feed-art';
import { enter, figure } from './first-art';

const PINK = '#ff4d8f';
const YELLOW = '#ffd635';
const CYAN = '#51e9f4';
const FIRE = '#ff7a3d';

/** A flame, its tip at the top of a 100 tall box centered on x. */
function flame(x: number, y: number, k: number, className?: string): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <g className={className}>
        <path d="M2 -52C8 -30 38 -18 38 14A38 38 0 0 1 -38 14C-38 -4 -28 -14 -22 -24C-20 -12 -12 -6 -8 -10C-14 -30 -6 -42 2 -52Z" fill={FIRE} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        <path d="M2 -8C6 2 18 8 18 22A18 18 0 0 1 -18 22C-18 12 -10 6 -6 0C-4 6 0 6 2 -8Z" fill={YELLOW} />
      </g>
    </g>
  );
}

/** A snowflake: three strokes through one point, each with a tick near its ends. */
function snow(x: number, y: number, r: number, color = INK): ReactElement {
  const arms = [0, 60, 120].map((turn) => (
    <g key={turn} transform={`rotate(${turn})`}>
      <path d={`M0 ${-r}V${r}M${-r * 0.3} ${-r * 0.72}L0 ${-r * 0.44}L${r * 0.3} ${-r * 0.72}M${-r * 0.3} ${r * 0.72}L0 ${r * 0.44}L${r * 0.3} ${r * 0.72}`} />
    </g>
  ));
  return (
    <g transform={`translate(${x} ${y})`} fill="none" stroke={color} strokeWidth={r * 0.2} strokeLinecap="round" strokeLinejoin="round">
      {arms}
    </g>
  );
}

/** One day of a streak: played, covered by a freeze, or still to come. */
function day(x: number, y: number, size: number, state: 'played' | 'frozen' | 'open'): ReactElement {
  const fill = state === 'played' ? FIRE : state === 'frozen' ? CYAN : '#fff';
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.24} fill={fill} stroke={INK} strokeWidth="3.5" />
      {state === 'played' ? <path d={`M${-size * 0.2} 0L${-size * 0.04} ${size * 0.16}L${size * 0.22} ${-size * 0.16}`} fill="none" stroke={INK} strokeWidth={size * 0.12} strokeLinecap="round" strokeLinejoin="round" /> : null}
      {state === 'frozen' ? snow(0, 0, size * 0.3) : null}
    </g>
  );
}

/** A ticket stub with something printed on it. */
function ticket(x: number, y: number, w: number, h: number, tilt: number, children?: ReactNode): ReactElement {
  const notch = h * 0.18;
  const edge = `M${-w / 2 + 10} ${-h / 2}H${w / 2 - 10}A10 10 0 0 1 ${w / 2} ${-h / 2 + 10}V${-notch}A${notch} ${notch} 0 0 0 ${w / 2} ${notch}V${h / 2 - 10}A10 10 0 0 1 ${w / 2 - 10} ${h / 2}H${-w / 2 + 10}A10 10 0 0 1 ${-w / 2} ${h / 2 - 10}V${notch}A${notch} ${notch} 0 0 0 ${-w / 2} ${-notch}V${-h / 2 + 10}A10 10 0 0 1 ${-w / 2 + 10} ${-h / 2}Z`;
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`}>
      <path d={edge} fill={INK} transform="translate(6 6)" />
      <path d={edge} fill={YELLOW} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      {children}
    </g>
  );
}

// A tall card shows only the middle of the board (about x 66 to 334), so everything said in a scene
// stays inside that.
const ROW = [-90, -44, 2, 48];

/** The row a streak is: the days behind it, and at its end the flame that keeps count of them. */
function row(days: ReactNode, lit: ReactElement): ReactElement {
  return bubble(
    196,
    104,
    244,
    80,
    <>
      {days}
      {lit}
    </>,
  );
}

/** The streak: a day played, and another, and the flame that keeps count of them. */
export function StreakScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 304, 62, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        2,
        row(
          <>
            {ROW.map((x) => (
              <g key={x}>{day(x, 40, 38, 'open')}</g>
            ))}
            {ROW.map((x, i) => enter('pop', 4 + i * 1.5, day(x, 40, 38, 'played'), `p${x}`))}
          </>,
          enter('pop', 11, flame(104, 30, 0.8, 'fd-a-bob')),
        ),
      )}
    </Board>
  );
}

/** A freeze: the day that was slept through, covered, and the flame still lit after it. */
export function FreezeScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 304, 62, 'asleep'))}
      {enter(
        'pop',
        2,
        row(
          <>
            {ROW.map((x, i) => (
              <g key={x}>{day(x, 40, 38, i === 2 ? 'open' : 'played')}</g>
            ))}
            {enter('drop', 6, day(ROW[2] ?? 0, 40, 38, 'frozen'))}
          </>,
          enter('pop', 9, flame(104, 30, 0.8, 'fd-a-bob')),
        ),
      )}
    </Board>
  );
}

/** How many freezes can be held: that many, side by side. */
export function HeldScene({ max }: { readonly max: number }): ReactElement {
  const n = Math.max(1, Math.min(4, max));
  const r = n > 3 ? 26 : n > 2 ? 34 : 50;
  const gap = r * 2 + 16;
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 318, 60, 'glad', 0, 'fd-a-bob'))}
      {Array.from({ length: n }, (_, i) => {
        const x = 200 + (i - (n - 1) / 2) * gap;
        return enter(
          'drop',
          2 + i * 2,
          <g transform={`translate(${x} 150)`}>
            <circle cx="6" cy="6" r={r} fill={INK} />
            <circle r={r} fill={CYAN} stroke={INK} strokeWidth="5" />
            {snow(0, 0, r * 0.56)}
          </g>,
          `f${i}`,
        );
      })}
    </Board>
  );
}

/** The dailies: a few goals, each filling as the day is played, each with its tickets at the end. */
export function DailiesScene({ count }: { readonly count: number }): ReactElement {
  const n = Math.max(1, Math.min(3, count));
  const fills = [1, 0.62, 0.28];
  const h = 26 + n * 42;
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 318, 60, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        2,
        bubble(
          200,
          196 - h,
          248,
          h,
          <>
            {Array.from({ length: n }, (_, i) => {
              const y = 34 + i * 42;
              const w = 150 * (fills[i] ?? 0.2);
              return (
                <g key={i}>
                  <rect x="-108" y={y - 11} width="150" height="22" rx="11" fill={PAPER} stroke={INK} strokeWidth="3.5" />
                  {enter('pop', 4 + i * 2, <rect x="-108" y={y - 11} width={w} height="22" rx="11" fill="#3ddc84" stroke={INK} strokeWidth="3.5" />)}
                  {enter('pop', 5 + i * 2, ticket(80, y, 46, 28, i === 0 ? -6 : 0, i === 0 ? <path d="M-9 0L-3 6L9 -6" fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /> : null))}
                </g>
              );
            })}
          </>,
        ),
      )}
    </Board>
  );
}

/** Back after a while: the campus turns to look, and the first play back pays. */
export function BackScene({ tickets }: { readonly tickets: number }): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 2, figure(PINK, 200, 304, 64, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        6,
        ticket(
          196,
          140,
          196,
          96,
          -6,
          <text className="fd-art-num" x="0" y="19" textAnchor="middle" fontSize="54" fill={INK}>
            +{tickets.toLocaleString('en-US')}
          </text>,
        ),
      )}
    </Board>
  );
}
