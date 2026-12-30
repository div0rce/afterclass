// apps/web — the pictures a how-to is told in (docs/FRONTEND.md §9b-2): drawn in the feed's hand, with
// one newcomer in all of them. Every number a scene shows is handed to it, and it was the
// server's first. A scene plays when its card arrives (first-art.tsx `enter`) and is whole without it.
import type { ReactElement, ReactNode } from 'react';
import { Board, bubble, crowd, eyes, INK, PAPER, STAMP_MARK } from './feed-art';
import { emblem, enter, figure } from './first-art';

const PINK = '#ff4d8f';
const YELLOW = '#ffd635';
const CYAN = '#51e9f4';
const FIRE = '#ff7a3d';
const GREEN = '#3ddc84';
const VIOLET = '#a98bff';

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
export function ticket(x: number, y: number, w: number, h: number, tilt: number, children?: ReactNode): ReactElement {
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

// ---- Invites ---------------------------------------------------------------------------------------

/** Two links of a chain, one through the other: a link. */
function chain(k: number): ReactElement {
  const line = (d: string, color: string): ReactElement => (
    <>
      <path d={d} stroke={INK} strokeWidth="17" />
      <path d={d} stroke={color} strokeWidth="9" />
    </>
  );
  const ring = (x: number, y: number): string => `M${x - 16} ${y - 16}H${x + 16}A16 16 0 0 1 ${x + 16} ${y + 16}H${x - 16}A16 16 0 0 1 ${x - 16} ${y - 16}Z`;
  return (
    <g transform={`scale(${k}) rotate(-12)`} fill="none">
      {line(ring(-19, 9), PINK)}
      {line(ring(19, -9), CYAN)}
      {/* The pink link's top side again, over the blue one: that is what holds them together. */}
      {line('M-31 -7H-1', PINK)}
    </g>
  );
}

/** Your link: said by the newcomer, and a friend comes up beside them. */
export function LinkScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 134, 316, 56, 'glad', 1, 'fd-a-bob'))}
      {enter('pop', 2, bubble(168, 122, 176, 92, <g transform="translate(0 46)">{chain(1)}</g>))}
      {enter('rise', 6, figure(CYAN, 272, 316, 52, 'glad', -1))}
    </Board>
  );
}

const SEATED = [CYAN, YELLOW, VIOLET, GREEN, FIRE];

/** The seats a season has to fill: as many as the server says, taken one after another. */
export function SeatsScene({ goal }: { readonly goal: number }): ReactElement {
  const n = Math.max(1, Math.min(5, goal));
  const r = n > 4 ? 19 : n > 3 ? 23 : 30;
  const gap = r * 2 + (n > 3 ? 8 : 16);
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 314, 60, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        2,
        bubble(
          200,
          118,
          252,
          100,
          Array.from({ length: n }, (_, i) => {
            const x = (i - (n - 1) / 2) * gap;
            return (
              <g key={i} transform={`translate(${x} 50)`}>
                <circle r={r} fill={PAPER} stroke={INK} strokeWidth="3.5" strokeDasharray="7 6" />
                {enter(
                  'pop',
                  5 + i * 2,
                  <g>
                    <circle r={r} fill={SEATED[i % SEATED.length]} stroke={INK} strokeWidth="3.5" />
                    {eyes(r, 'plain', 0)}
                    <path d={`M${-r * 0.3} ${r * 0.32}Q0 ${r * 0.68} ${r * 0.3} ${r * 0.32}`} fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
                  </g>,
                )}
              </g>
            );
          }),
        ),
      )}
    </Board>
  );
}

/** A ticket with an amount on it. */
export function amount(x: number, y: number, n: number, tilt: number): ReactElement {
  const text = `+${n.toLocaleString('en-US')}`;
  return ticket(
    x,
    y,
    122,
    64,
    tilt,
    <text className="fd-art-num" x="0" y={text.length > 4 ? 7 : 9} textAnchor="middle" fontSize={text.length > 4 ? 20 : 26} fill={INK}>
      {text}
    </text>,
  );
}

/** A new player: both of them are paid, each their own amount. */
export function BothScene({ mine, theirs }: { readonly mine: number; readonly theirs: number }): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 132, 316, 54, 'glad', 1, 'fd-a-bob'))}
      {enter('rise', 1, figure(CYAN, 268, 316, 54, 'glad', -1, 'fd-a-bob'))}
      {enter('drop', 4, amount(130, 212, mine, -8))}
      {enter('drop', 6, amount(272, 176, theirs, 8))}
    </Board>
  );
}

/** Contacts, and the lock on them: Afterclass never sees who a player knows. */
export function PrivateScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 338, 58, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        2,
        <g transform="translate(200 194)">
          <rect x="-84" y="-68" width="180" height="140" rx="22" fill={INK} />
          <rect x="-90" y="-74" width="180" height="140" rx="22" fill="#fff" stroke={INK} strokeWidth="4" />
          {[CYAN, YELLOW, VIOLET].map((color, i) => (
            <g key={color} transform={`translate(-62 ${-47 + i * 43})`}>
              <circle r="14" fill={color} stroke={INK} strokeWidth="3.5" />
              <path d={`M26 0H${[118, 96, 108][i]}`} stroke={INK} strokeWidth="8" strokeLinecap="round" opacity="0.22" />
            </g>
          ))}
        </g>,
      )}
      {enter(
        'drop',
        6,
        <g transform="translate(214 196)">
          <path d="M-22 -10V-28A22 22 0 0 1 22 -28V-10" fill="none" stroke={INK} strokeWidth="20" />
          <path d="M-22 -10V-28A22 22 0 0 1 22 -28V-10" fill="none" stroke={PAPER} strokeWidth="11" />
          <rect x="-36" y="-14" width="80" height="62" rx="14" fill={INK} />
          <rect x="-40" y="-18" width="80" height="62" rx="14" fill={YELLOW} stroke={INK} strokeWidth="4" />
          <path d="M0 6V20" stroke={INK} strokeWidth="9" strokeLinecap="round" />
        </g>,
      )}
    </Board>
  );
}

// ---- Crews -----------------------------------------------------------------------------------------

// How far each member's week came, as a share of the most one member can add. Nobody's real week.
const WEEKS = [1.3, 0.86, 1.14, 0.62, 0.94, 0.5, 0.74, 1.22, 0.4, 0.58];

/** A crew's week: one bar a member, as many as are counted, and the line none of them counts past. */
export function WeekScene({ top }: { readonly top: number }): ReactElement {
  const n = Math.max(1, Math.min(WEEKS.length, top));
  const wide = 208;
  const step = wide / n;
  const bar = Math.min(34, step * 0.72);
  const full = 74;
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 330, 56, 'glad', 0, 'fd-a-bob', <g transform="translate(0 80)">{emblem(46)}</g>))}
      {enter(
        'pop',
        2,
        bubble(
          200,
          112,
          252,
          138,
          <>
            {WEEKS.slice(0, n).map((share, i) => {
              const x = -wide / 2 + step * (i + 0.5) - bar / 2;
              const counted = Math.min(1, share) * full;
              const past = Math.max(0, share - 1) * full;
              return (
                <g key={i}>
                  {past > 0 ? <rect x={x} y={120 - full - past} width={bar} height={past} rx="3" fill={PAPER} stroke={INK} strokeWidth="2.5" strokeDasharray="4 4" /> : null}
                  {enter('rise', 4 + i * 0.6, <rect x={x} y={120 - counted} width={bar} height={counted} rx="4" fill={SEATED[i % SEATED.length]} stroke={INK} strokeWidth="3" />)}
                </g>
              );
            })}
            {enter('pop', 10, <path d={`M-112 ${120 - full}H112`} stroke={INK} strokeWidth="5" strokeLinecap="round" />)}
          </>,
        ),
      )}
    </Board>
  );
}

/** Being found: a glass goes over the crowd and stops on the newcomer. */
export function FoundScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 292, 62, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'drop',
        5,
        <g fill="none" strokeLinecap="round">
          <path d="M262 356L306 404" stroke={INK} strokeWidth="32" />
          <path d="M262 356L306 404" stroke={YELLOW} strokeWidth="20" />
          <circle cx="200" cy="288" r="90" stroke={INK} strokeWidth="24" />
          <circle cx="200" cy="288" r="90" stroke={PAPER} strokeWidth="14" />
          <path d="M136 262A70 70 0 0 1 166 226" stroke="#fff" strokeWidth="9" />
        </g>,
      )}
    </Board>
  );
}

/** A crew of one's own: the newcomer beside a new banner, and the tickets it takes. */
export function StartScene({ cost }: { readonly cost: number }): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 144, 322, 58, 'glad', 1, 'fd-a-bob'))}
      {enter(
        'drop',
        3,
        <>
          <path d="M240 118V440" stroke={INK} strokeWidth="9" strokeLinecap="round" />
          <path d="M246 130H336L314 164L336 198H246Z" fill={INK} opacity="0.35" />
          <path d="M240 122H330L308 156L330 190H240Z" fill={PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        </>,
      )}
      {enter('pop', 7, <g transform="translate(272 156)">{emblem(40)}</g>)}
      {cost > 0
        ? enter(
            'pop',
            9,
            ticket(
              132,
              196,
              124,
              64,
              -8,
              <text className="fd-art-num" x="0" y="12" textAnchor="middle" fontSize={cost > 9999 ? 24 : 32} fill={INK}>
                {cost.toLocaleString('en-US')}
              </text>,
            ),
          )
        : null}
    </Board>
  );
}

// ---- The market ------------------------------------------------------------------------------------

/** Something a player drew, framed. */
function piece(x: number, y: number, size: number, mark: string, fill: string): ReactElement {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x={-size / 2 + 5} y={-size / 2 + 5} width={size} height={size} rx={size * 0.2} fill={INK} />
      <rect x={-size / 2} y={-size / 2} width={size} height={size} rx={size * 0.2} fill={fill} stroke={INK} strokeWidth="4" />
      <path d={mark} fill={INK} transform={`scale(${size / 54})`} />
    </g>
  );
}

/** A stall: a player behind it, and what other players drew hung up for sale. */
export function StallScene(): ReactElement {
  const stripe = 256 / 6;
  return (
    <Board>
      {crowd(236, 28)}
      <path d="M84 150V440M316 150V440" stroke={INK} strokeWidth="9" />
      {enter('rise', 0, figure(PINK, 200, 332, 54, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'drop',
        1,
        <g transform="translate(72 116)">
          {Array.from({ length: 6 }, (_, i) => (
            <path key={i} d={`M${i * stripe} 0H${(i + 1) * stripe}V28A${stripe / 2} ${stripe / 2} 0 0 1 ${i * stripe} 28Z`} fill={i % 2 ? PAPER : FIRE} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
          ))}
        </g>,
      )}
      {([
        [126, STAMP_MARK.star, YELLOW],
        [200, STAMP_MARK.bolt, CYAN],
        [274, STAMP_MARK.heart, VIOLET],
      ] as const).map(([x, mark, fill], i) =>
        enter(
          'drop',
          4 + i * 1.5,
          <>
            <path d={`M${x} 162V196`} stroke={INK} strokeWidth="4" />
            {piece(x, 216, 54, mark, fill)}
          </>,
          `p${x}`,
        ),
      )}
      <rect x="66" y="392" width="268" height="60" fill={PAPER} stroke={INK} strokeWidth="4" />
    </Board>
  );
}

/** The house's share of a sale, torn off the ticket at its true size. */
export function FeeScene({ share }: { readonly share: number }): ReactElement {
  const w = 236;
  const h = 104;
  const cut = Math.max(8, Math.min(1, share) * w);
  const keep = w - cut;
  // The ticket as it was, notch and all, up to where the house tore it.
  const stub = `M12 0H${keep}V${h}H12A12 12 0 0 1 0 ${h - 12}V${h / 2 + 15}A15 15 0 0 0 0 ${h / 2 - 15}V12A12 12 0 0 1 12 0Z`;
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 322, 60, 'glad', 0, 'fd-a-bob'))}
      <g transform="translate(78 136)">
        {enter(
          'pop',
          2,
          <>
            <path d={stub} fill={INK} transform="translate(6 6)" />
            <path d={stub} fill={YELLOW} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
            <path d={STAMP_MARK.star} fill={INK} transform={`translate(${keep / 2} ${h / 2}) scale(1.6)`} />
          </>,
        )}
        {enter('drop', 6, <rect x={keep + 8} y="16" width={cut} height={h} rx={Math.min(10, cut / 3)} fill={FIRE} stroke={INK} strokeWidth="4" transform={`rotate(9 ${keep + cut / 2} ${h / 2})`} />)}
      </g>
    </Board>
  );
}

/** Up for sale: the piece hangs in the shop with a tag on it, and its place on its owner is empty. */
export function ListedScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 310, 64, 'plain', 0, 'fd-a-bob', <rect x="-28" y="54" width="56" height="56" rx="12" fill="none" stroke={INK} strokeWidth="4" strokeDasharray="9 8" />))}
      {enter(
        'drop',
        4,
        <>
          <path d="M168 96V132" stroke={INK} strokeWidth="5" strokeLinecap="round" />
          {piece(168, 168, 78, STAMP_MARK.star, CYAN)}
          <path d="M206 190L236 206" stroke={INK} strokeWidth="4" strokeLinecap="round" />
          {ticket(270, 212, 80, 46, 8)}
        </>,
      )}
    </Board>
  );
}

/** A ticket is a ticket: a banknote, struck out. */
export function NoCashScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, figure(PINK, 200, 318, 60, 'glad', 0, 'fd-a-bob'))}
      {enter(
        'pop',
        2,
        bubble(
          200,
          110,
          236,
          120,
          <g transform="translate(0 60)">
            <rect x="-80" y="-36" width="160" height="72" rx="10" fill={GREEN} stroke={INK} strokeWidth="4" />
            <circle r="21" fill={PAPER} stroke={INK} strokeWidth="4" />
            <circle cx="-56" cy="0" r="6" fill={INK} />
            <circle cx="56" cy="0" r="6" fill={INK} />
            {enter(
              'pop',
              5,
              <g strokeLinecap="round">
                <path d="M-84 42L84 -42" stroke={INK} strokeWidth="21" />
                <path d="M-84 42L84 -42" stroke={PINK} strokeWidth="12" />
              </g>,
            )}
          </g>,
        ),
      )}
    </Board>
  );
}
