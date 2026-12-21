// apps/web — the feed's artwork (docs/FEED.md §7.7, docs/DESIGN.md). Every card is a scene drawn in
// code in the daily game's hand: the campus as a crowd of round-headed players behind an ink counter,
// lit from the upper left. A player in a scene wears their own avatar and their own color, so a card
// about @ana looks like @ana. Parts that move carry an `fd-a-*` class that feed.css animates.
import type { ReactElement, ReactNode } from 'react';
import type { art as Art, platform, rps } from '@quad/core';
import { identicon, runs } from './pixels';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';

type Who = Pick<platform.PlayerCard, 'handle' | 'avatar'>;
type Mood = 'glad' | 'plain' | 'out' | 'asleep';

/** A scene is drawn on a 400 wide board whose bottom edge is the counter the players stand behind. */
const W = 400;
const H = 440;

/** The color a player wears: their avatar's first color, or the color of the mark their name makes. */
export function colorOf(who: Who): string {
  const own = who.avatar?.type === 'pixels' ? who.avatar : identicon(who.handle);
  return own.palette[0] ?? PAPER;
}

/** A player's avatar as a patch on their chest. */
function patch(who: Who, x: number, y: number, size: number): ReactElement {
  const own: Art.PixelArt = who.avatar?.type === 'pixels' ? who.avatar : identicon(who.handle);
  const cols = own.rows[0]?.length ?? 1;
  const marked = who.avatar?.type !== 'pixels';
  const pad = marked ? size * 0.16 : 0;
  return (
    <g>
      <rect x={x - size / 2} y={y} width={size} height={size} rx={size * 0.2} fill={INK} />
      <svg x={x - size / 2 + pad} y={y + pad} width={size - 2 * pad} height={size - 2 * pad} viewBox={`0 0 ${cols} ${own.rows.length}`} shapeRendering="crispEdges">
        {own.palette.map((color, index) => {
          const d = runs(own.rows, (ch) => ch !== '.' && parseInt(ch, 36) === index);
          return d ? <path key={index} d={d} fill={color} /> : null;
        })}
      </svg>
    </g>
  );
}

function eyes(r: number, mood: Mood, look: number): ReactElement {
  const at = r * 0.36;
  if (mood === 'out') {
    const k = r * 0.17;
    const cross = (cx: number): string => `M${cx - k} ${-r * 0.12 - k}L${cx + k} ${-r * 0.12 + k}M${cx + k} ${-r * 0.12 - k}L${cx - k} ${-r * 0.12 + k}`;
    return <path d={`${cross(-at)}${cross(at)}`} stroke={INK} strokeWidth={r * 0.12} strokeLinecap="round" fill="none" />;
  }
  if (mood === 'asleep') {
    const lid = (cx: number): string => `M${cx - r * 0.2} ${-r * 0.1}Q${cx} ${r * 0.08} ${cx + r * 0.2} ${-r * 0.1}`;
    return <path d={`${lid(-at)}${lid(at)}`} stroke={INK} strokeWidth={r * 0.1} strokeLinecap="round" fill="none" />;
  }
  const white = r * 0.27;
  return (
    <>
      <circle cx={-at} cy={-r * 0.12} r={white} fill="#fff" />
      <circle cx={at} cy={-r * 0.12} r={white} fill="#fff" />
      <circle cx={-at + look * white * 0.45} cy={-r * 0.16} r={white * 0.5} fill={INK} />
      <circle cx={at + look * white * 0.45} cy={-r * 0.16} r={white * 0.5} fill={INK} />
    </>
  );
}

/**
 * One player: a round head on a body that runs down behind the counter, inked, in their color, with
 * their avatar on their chest. `look` turns the eyes (-1 left, 1 right).
 */
function player(who: Who, x: number, y: number, r: number, mood: Mood = 'plain', look = 0, className?: string): ReactElement {
  const fill = colorOf(who);
  return (
    <g key={`${who.handle}-${x}`} transform={`translate(${x} ${y})`}>
      <g className={className}>
        <circle r={r} fill={fill} stroke={INK} strokeWidth="4" />
        <path d={`M${-r} 0V${H}H${r}V0`} fill={fill} stroke={INK} strokeWidth="4" />
        <path d={`M${-r + 2} 0H${r - 2}`} stroke={fill} strokeWidth="6" />
        {eyes(r, mood, look)}
        {mood === 'glad' ? <path d={`M${-r * 0.3} ${r * 0.32}Q0 ${r * 0.68} ${r * 0.3} ${r * 0.32}`} fill="none" stroke={INK} strokeWidth={r * 0.1} strokeLinecap="round" /> : null}
        {mood === 'out' ? <path d={`M${-r * 0.24} ${r * 0.5}Q0 ${r * 0.28} ${r * 0.24} ${r * 0.5}`} fill="none" stroke={INK} strokeWidth={r * 0.1} strokeLinecap="round" /> : null}
        {patch(who, 0, r * 0.95, r * 1.05)}
      </g>
    </g>
  );
}

/** Somebody in the crowd nobody named: a head and shoulders in the field's own shade. */
function someone(x: number, y: number, r: number, look: number): ReactElement {
  const eye = r * 0.26;
  return (
    <g key={`s${x}`} transform={`translate(${x} ${y})`} fill="var(--fd-far)">
      <circle r={r} />
      <path d={`M${-r} 0V${H}H${r}V0Z`} />
      <circle cx={-r * 0.36} cy={-r * 0.1} r={eye} fill="var(--room)" />
      <circle cx={r * 0.36} cy={-r * 0.1} r={eye} fill="var(--room)" />
      <circle cx={-r * 0.36 + look * eye * 0.5} cy={-r * 0.1} r={eye * 0.5} fill={INK} />
      <circle cx={r * 0.36 + look * eye * 0.5} cy={-r * 0.1} r={eye * 0.5} fill={INK} />
    </g>
  );
}

/** The far row: the rest of the campus, looking toward the middle. */
function crowd(y = 250, r = 30): ReactElement[] {
  return [28, 114, 200, 286, 372].map((x) => someone(x, y, r, x < W / 2 ? 1 : x > W / 2 ? -1 : 0));
}

/** A speech bubble with a hard shadow, the tail pointing down at whoever is under it. */
function bubble(x: number, y: number, w: number, h: number, children: ReactNode, className?: string): ReactElement {
  return (
    <g className={className} transform={`translate(${x} ${y})`}>
      <rect x={-w / 2 + 6} y={6} width={w} height={h} rx={h * 0.24} fill={INK} />
      <rect x={-w / 2} y={0} width={w} height={h} rx={h * 0.24} fill="#fff" stroke={INK} strokeWidth="4" />
      <path d={`M-10 ${h - 2}L0 ${h + 14}L10 ${h - 2}Z`} fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d={`M-12 ${h - 3}H12`} stroke="#fff" strokeWidth="6" />
      {children}
    </g>
  );
}

function Board({ children, label }: { readonly children: ReactNode; readonly label?: string }): ReactElement {
  return (
    <svg className="fd-board" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" focusable="false" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {children}
    </svg>
  );
}

/** Where up to three named players stand along the counter, and how big. */
function places(n: number): ReadonlyArray<{ readonly x: number; readonly r: number }> {
  if (n <= 1) return [{ x: 200, r: 64 }];
  if (n === 2) return [{ x: 128, r: 56 }, { x: 272, r: 56 }];
  return [{ x: 84, r: 46 }, { x: 200, r: 52 }, { x: 316, r: 46 }];
}

/** "+4": the players a card counts and does not draw, on a tag pinned to the scene. */
function more(count: number): ReactElement | null {
  if (count <= 0) return null;
  return (
    <g transform="translate(92 404) rotate(-8)">
      <rect x={-46 + 5} y={-26 + 5} width="92" height="52" rx="12" fill={INK} />
      <rect x="-46" y="-26" width="92" height="52" rx="12" fill={PAPER} stroke={INK} strokeWidth="4" />
      <text className="fd-art-num" x="0" y="13" textAnchor="middle" fontSize="34" fill={INK}>
        +{count.toLocaleString('en-US')}
      </text>
    </g>
  );
}

/** Five tiles, the daily game's own mark. `points` fills them: the rarer the answer, the brighter. */
function tiles(x: number, y: number, size: number, points: readonly (number | null)[] = [null, null, null, null, null]): ReactElement {
  const gap = size * 0.18;
  const tier = (p: number | null): string => (p === null ? '#fff' : p >= 70 ? '#7cf29a' : p >= 40 ? '#3ddc84' : p > 0 ? '#1f9d57' : '#2a3070');
  return (
    <g>
      {points.map((p, i) => (
        <rect key={i} x={x + i * (size + gap)} y={y} width={size} height={size} rx={size * 0.22} fill={tier(p)} stroke={INK} strokeWidth="3" />
      ))}
    </g>
  );
}

// ---- The scenes ------------------------------------------------------------------------------------

/** People who finished the daily five: each under a bubble that says five. */
export function FinishedScene({ people, count }: { readonly people: readonly Who[]; readonly count: number }): ReactElement {
  const at = places(people.length);
  return (
    <Board>
      {crowd()}
      {people.map((p, i) => {
        const { x, r } = at[i] ?? { x: 200, r: 52 };
        return (
          <g key={p.handle}>
            {bubble(x, 330 - r * 1.2 - r * 1.75, r * 2.1, r * 0.82, tiles(-r * 0.86, r * 0.25, r * 0.28, [80, 80, 80, 80, 80]), i === 0 ? 'fd-a-say' : undefined)}
            {player(p, x, 330 - r * 0.2, r, 'glad', 0)}
          </g>
        );
      })}
      {more(count - people.length)}
    </Board>
  );
}

const THROWS: Readonly<Record<rps.Move, readonly string[]>> = {
  rock: ['.........', '..####...', '.######..', '########.', '####.####', '#########', '#########', '.#######.', '..#####..'],
  paper: ['.######..', '.#....##.', '.#.....#.', '.#.###.#.', '.#.....#.', '.#.###.#.', '.#.....#.', '.#.....#.', '.#######.'],
  scissors: ['.#.....#.', '.##...##.', '..##.##..', '...###...', '....#....', '...###...', '.##.#.##.', '#.#...#.#', '.##...##.'],
};

/** One throw, drawn in the icon family's 9x9 grid, `size` wide with its corner at x, y. */
export function throwMark(move: rps.Move, x: number, y: number, size: number, fill: string = INK): ReactElement {
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="0 0 9 9" shapeRendering="crispEdges">
      <path d={runs(THROWS[move], (ch) => ch === '#')} fill={fill} />
    </svg>
  );
}

/** A throw on its own, for a button or a tile. */
export function Throw({ move }: { readonly move: rps.Move }): ReactElement {
  return (
    <svg className="fd-throw" viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d={runs(THROWS[move], (ch) => ch === '#')} fill="currentColor" />
    </svg>
  );
}

/** Players who won quick matches, under the three throws. */
export function WonScene({ people, count }: { readonly people: readonly Who[]; readonly count: number }): ReactElement {
  const at = places(people.length);
  return (
    <Board>
      <g fill="var(--fd-far)">
        {throwMark('rock', 20, 96, 108, 'var(--fd-far)')}
        {throwMark('paper', 146, 60, 108, 'var(--fd-far)')}
        {throwMark('scissors', 272, 96, 108, 'var(--fd-far)')}
      </g>
      {people.map((p, i) => {
        const { x, r } = at[i] ?? { x: 200, r: 52 };
        return player(p, x, 330 - r * 0.2, r, 'glad', 0, i === 0 ? 'fd-a-bob' : undefined);
      })}
      {more(count - people.length)}
    </Board>
  );
}

/** One player knocked another out: the winner stands, the loser tips over under the stamp. */
export function KnockoutScene({ winner, loser }: { readonly winner: Who; readonly loser: Who }): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      <g transform="rotate(16 296 420)">{player(loser, 296, 330, 50, 'out')}</g>
      {player(winner, 136, 300, 66, 'glad', 1, 'fd-a-bob')}
      <g transform="translate(262 206) rotate(-10)">
        <rect x={-62 + 6} y={-30 + 6} width="124" height="60" rx="10" fill={INK} />
        <rect x="-62" y="-30" width="124" height="60" rx="10" fill={PAPER} stroke={INK} strokeWidth="4" />
        <text className="fd-art-num" x="0" y="15" textAnchor="middle" fontSize="40" fill={INK}>
          OUT
        </text>
      </g>
    </Board>
  );
}

/** A drop somebody found: the item on a plinth, and the finders looking at it. `children` is the item's art. */
export function DropScene({ people, count, children }: { readonly people: readonly Who[]; readonly count: number; readonly children: ReactNode }): ReactElement {
  const [a, b] = people;
  return (
    <div className="fd-plinth-scene">
      <Board>
        {crowd()}
        {a ? player(a, 70, 330, 50, 'glad', 1) : null}
        {b ? player(b, 330, 330, 50, 'glad', -1) : null}
        <rect x={132 + 8} y={300 + 8} width="136" height={H} fill={INK} opacity="0.35" />
        <rect x="132" y="300" width="136" height={H} fill={INK} />
        <rect x="120" y="284" width="160" height="24" rx="6" fill={INK} />
        {more(count - Math.min(2, people.length))}
      </Board>
      {children ? <span className="fd-item fd-a-bob">{children}</span> : null}
    </div>
  );
}

/** Today's game: the crowd that all says one thing and the one who does not. Done: everyone has said it. */
export function TodayScene({ done, points }: { readonly done: boolean; readonly points: readonly number[] | null }): ReactElement {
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
      {bubble(200, 92, 196, 76, done && points ? tiles(-80, 22, 28, points) : <path d="M0 14L7.6 29.6L24.4 31.6L12 43.4L15.2 60.4L0 52.2L-15.2 60.4L-12 43.4L-24.4 31.6L-7.6 29.6Z" fill="#ff4d8f" stroke={INK} strokeWidth="4" strokeLinejoin="round" />, 'fd-a-say')}
      <g transform="translate(200 290)">
        <g className="fd-a-bob">
          <circle r="64" fill="#ff4d8f" stroke={INK} strokeWidth="4" />
          <path d={`M-64 0V${H}H64V0`} fill="#ff4d8f" stroke={INK} strokeWidth="4" />
          <path d="M-62 0H62" stroke="#ff4d8f" strokeWidth="6" />
          {eyes(64, 'plain', 0)}
          <path d="M-19 22Q0 44 19 22" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
        </g>
      </g>
    </Board>
  );
}

/** Nothing left to read: the campus has gone to sleep. `tomorrow`: the day is over, under a clock. */
export function QuietScene({ tomorrow = false }: { readonly tomorrow?: boolean }): ReactElement {
  return (
    <Board>
      {[28, 114, 286, 372].map((x) => (
        <g key={x} transform={`translate(${x} 262)`} fill="var(--fd-far)">
          <circle r="30" />
          <path d={`M-30 0V${H}H30V0Z`} />
          <path d="M-17 -2Q-11 6 -5 -2M5 -2Q11 6 17 -2" stroke="var(--room)" strokeWidth="4" strokeLinecap="round" fill="none" />
        </g>
      ))}
      <g transform="translate(200 300)">
        <circle r="64" fill={PAPER} stroke={INK} strokeWidth="4" />
        <path d={`M-64 0V${H}H64V0`} fill={PAPER} stroke={INK} strokeWidth="4" />
        <path d="M-62 0H62" stroke={PAPER} strokeWidth="6" />
        {eyes(64, tomorrow ? 'asleep' : 'plain', 0)}
        <path d="M-19 22Q0 44 19 22" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      </g>
      {bubble(
        200, 96, 132, 84,
        tomorrow ? (
          <g fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round">
            <circle cx="0" cy="42" r="24" />
            <path d="M0 28V42H12" />
          </g>
        ) : (
          <path d="M-26 42L-8 60L28 24" fill="none" stroke="#1f9d57" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
        ),
        'fd-a-say',
      )}
    </Board>
  );
}

/** A board moment: the player next to you, and the gap between you as steps. */
export function BoardScene({ other, ahead }: { readonly other: Who; readonly ahead: boolean }): ReactElement {
  const you = ahead ? 250 : 320;
  const them = ahead ? 320 : 250;
  return (
    <Board>
      <path d={`M0 ${H}V340H200V270H400V${H}Z`} fill="var(--fd-far)" />
      {player(other, ahead ? 96 : 300, them - 60, 54, ahead ? 'plain' : 'glad', ahead ? 1 : -1)}
      <g transform={`translate(${ahead ? 300 : 96} ${you - 60})`}>
        <g className="fd-a-bob">
          <circle r="54" fill={PAPER} stroke={INK} strokeWidth="4" />
          <path d={`M-54 0V${H}H54V0`} fill={PAPER} stroke={INK} strokeWidth="4" />
          <path d="M-52 0H52" stroke={PAPER} strokeWidth="6" />
          {eyes(54, 'plain', ahead ? -1 : 1)}
          <path d="M-16 18Q0 36 16 18" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        </g>
      </g>
    </Board>
  );
}

/** A canvas with one cell waiting: Quad, when the reader's pixel is ready. */
export function PixelScene(): ReactElement {
  const colors = ['#2743ff', '#ff4d8f', '', '#2743ff', '', '#ff4d8f', '#2743ff', '', '', '#ff4d8f', '', '', 'new', '#ff4d8f', '', '#2743ff', '', '#ffd635', '#2743ff', '', '', '#ff4d8f', '', '', '#2743ff'];
  const cell = 52;
  const x0 = (W - 5 * cell) / 2;
  return (
    <Board>
      <rect x={x0 - 12 + 10} y={96 - 12 + 10} width={5 * cell + 24} height={5 * cell + 24} rx="18" fill={INK} opacity="0.3" />
      <rect x={x0 - 12} y={96 - 12} width={5 * cell + 24} height={5 * cell + 24} rx="18" fill={INK} />
      {colors.map((c, i) => {
        const x = x0 + (i % 5) * cell;
        const y = 96 + Math.floor(i / 5) * cell;
        if (c === 'new') return <rect key={i} className="fd-a-blink" x={x + 3} y={y + 3} width={cell - 6} height={cell - 6} rx="6" fill="#fff" stroke="#ffd635" strokeWidth="6" />;
        return <rect key={i} x={x + 3} y={y + 3} width={cell - 6} height={cell - 6} rx="6" fill={c || '#1e2456'} />;
      })}
    </Board>
  );
}

/** A quick match before it is thrown: somebody across the counter, and three throws face down. */
export function MatchScene({ opponent, mood = 'plain' }: { readonly opponent: Who | null; readonly mood?: Mood }): ReactElement {
  return (
    <Board>
      {crowd(226, 28)}
      {opponent ? (
        player(opponent, 200, 280, 70, mood, 0, mood === 'glad' ? 'fd-a-bob' : undefined)
      ) : (
        <g transform="translate(200 280)">
          <circle r="70" fill={INK} />
          <path d={`M-70 0V${H}H70V0Z`} fill={INK} />
          <text className="fd-art-num" x="0" y="30" textAnchor="middle" fontSize="84" fill="var(--room)">
            ?
          </text>
        </g>
      )}
    </Board>
  );
}

/** A sign-in card: one player at the counter with a seat open beside them. */
export function JoinScene(): ReactElement {
  return (
    <Board>
      {crowd()}
      <g transform="translate(128 300)">
        <circle r="60" fill="#ff4d8f" stroke={INK} strokeWidth="4" />
        <path d={`M-60 0V${H}H60V0`} fill="#ff4d8f" stroke={INK} strokeWidth="4" />
        <path d="M-58 0H58" stroke="#ff4d8f" strokeWidth="6" />
        {eyes(60, 'plain', 1)}
        <path d="M-18 20Q0 40 18 20" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      </g>
      <g className="fd-a-blink" transform="translate(284 300)" fill="none" stroke={INK} strokeWidth="5" strokeDasharray="14 12" strokeLinecap="round">
        <circle r="56" />
        <path d={`M-56 0V${H}M56 0V${H}`} />
      </g>
    </Board>
  );
}
