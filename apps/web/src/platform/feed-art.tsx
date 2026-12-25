// apps/web — the feed's artwork (docs/FEED.md §7.7, docs/DESIGN.md). Every card is a scene drawn in
// code in the daily game's hand: the campus as a crowd of round-headed players behind an ink counter,
// lit from the upper left. A player in a scene wears their own avatar and their own color, so a card
// about @ana looks like @ana. Parts that move carry an `fd-a-*` class that feed.css animates.
import type { ReactElement, ReactNode } from 'react';
import type { art as Art, platform, room, rps } from '@quad/core';
import { identicon, runs } from './pixels';

export const INK = '#0b0d1c';
export const PAPER = '#f7f4ea';

type Who = Pick<platform.PlayerCard, 'handle' | 'avatar'>;
type Stamp = room.StampId;
export type Mood = 'glad' | 'plain' | 'out' | 'asleep';

/** A scene is drawn on a 400 wide board whose bottom edge is the counter the players stand behind. */
export const W = 400;
export const H = 440;

/** The color a player wears: their avatar's first color, or the color of the mark their name makes. */
export function colorOf(who: Who): string {
  const own = who.avatar?.type === 'pixels' ? who.avatar : identicon(who.handle);
  return own.palette[0] ?? PAPER;
}

/** A player's avatar as a patch on their chest. */
export function patch(who: Who, x: number, y: number, size: number): ReactElement {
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

export function eyes(r: number, mood: Mood, look: number): ReactElement {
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
export function crowd(y = 250, r = 30): ReactElement[] {
  return [28, 114, 200, 286, 372].map((x) => someone(x, y, r, x < W / 2 ? 1 : x > W / 2 ? -1 : 0));
}

/** A speech bubble with a hard shadow, the tail pointing down at whoever is under it. */
export function bubble(x: number, y: number, w: number, h: number, children: ReactNode, className?: string): ReactElement {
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

export function Board({ children, label }: { readonly children: ReactNode; readonly label?: string }): ReactElement {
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
export function tiles(x: number, y: number, size: number, points: readonly (number | null)[] = [null, null, null, null, null]): ReactElement {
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

/** A friend's door, ajar, with them in it. The window beside it is lit when they played today. */
export function DoorScene({ owner, lit }: { readonly owner: Who; readonly lit: boolean }): ReactElement {
  return (
    <Board>
      <path d={`M0 ${H}V150H${W}V${H}Z`} fill="var(--fd-far)" />
      <g transform="translate(22 214)">
        <rect x="6" y="6" width="96" height="112" rx="10" fill={INK} />
        <rect width="96" height="112" rx="10" fill={lit ? '#ffd84a' : INK} stroke={INK} strokeWidth="4" className={lit ? 'fd-a-say' : undefined} />
        <path d="M48 0V112M0 56H96" stroke={INK} strokeWidth="4" opacity={lit ? 1 : 0.35} />
      </g>
      <rect x="146" y="196" width="178" height={H} rx="12" fill={INK} />
      {player(owner, 248, 300, 54, 'glad', -1, 'fd-a-bob')}
      <path d={`M146 196L190 222V${H}H146Z`} fill={PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <circle cx="178" cy="330" r="7" fill={INK} />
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

/** A tag pinned to a scene at a tilt: paper, ink outline, hard shadow. */
function tag(x: number, y: number, text: string, tilt = -8, fill: string = PAPER): ReactElement {
  const w = Math.max(92, 34 + text.length * 22);
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`}>
      <rect x={-w / 2 + 5} y={-26 + 5} width={w} height="52" rx="12" fill={INK} />
      <rect x={-w / 2} y="-26" width={w} height="52" rx="12" fill={fill} stroke={INK} strokeWidth="4" />
      <text className="fd-art-num" x="0" y="13" textAnchor="middle" fontSize="34" fill={INK}>
        {text}
      </text>
    </g>
  );
}

/** The reader, when a card is about them and nobody else: the paper player. */
function you(x: number, y: number, r: number, mood: Mood, look = 0, className?: string): ReactElement {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={className}>
        <circle r={r} fill={PAPER} stroke={INK} strokeWidth="4" />
        <path d={`M${-r} 0V${H}H${r}V0`} fill={PAPER} stroke={INK} strokeWidth="4" />
        <path d={`M${-r + 2} 0H${r - 2}`} stroke={PAPER} strokeWidth="6" />
        {eyes(r, mood, look)}
        {mood === 'glad' ? <path d={`M${-r * 0.3} ${r * 0.32}Q0 ${r * 0.68} ${r * 0.3} ${r * 0.32}`} fill="none" stroke={INK} strokeWidth={r * 0.1} strokeLinecap="round" /> : null}
        {mood === 'out' ? <path d={`M${-r * 0.24} ${r * 0.5}Q0 ${r * 0.28} ${r * 0.24} ${r * 0.5}`} fill="none" stroke={INK} strokeWidth={r * 0.1} strokeLinecap="round" /> : null}
      </g>
    </g>
  );
}

/** The reader's patch of the canvas with cells painted over: theirs in yellow, the new paint blinking where it was lost. */
export function TerritoryScene({ cells, where }: { readonly cells: number; readonly where: string }): ReactElement {
  // A phone shows the lower part of the board, so the canvas sits low and stays whole.
  const cell = 40;
  const x0 = 60;
  const y0 = 212;
  // The lost patch sits where it is on the real canvas, and grows with what was lost.
  const col = where.includes('left') ? 0 : where.includes('right') ? 3 : 1;
  const row = where.startsWith('top') ? 0 : where.startsWith('bottom') ? 3 : 1;
  const lost = new Set([0, 1, 5, 6, 2, 10, 7, 11, 12].slice(0, Math.max(1, Math.min(9, cells))).map((i) => (row + Math.floor(i / 5)) * 5 + col + (i % 5)).filter((i) => i < 25));
  return (
    <Board>
      <rect x={x0 - 12 + 10} y={y0 - 12 + 10} width={5 * cell + 24} height={5 * cell + 24} rx="18" fill={INK} opacity="0.3" />
      <rect x={x0 - 12} y={y0 - 12} width={5 * cell + 24} height={5 * cell + 24} rx="18" fill={INK} />
      {Array.from({ length: 25 }, (_, i) => {
        const x = x0 + (i % 5) * cell;
        const y = y0 + Math.floor(i / 5) * cell;
        return <rect key={i} className={lost.has(i) ? 'fd-a-blink' : undefined} x={x + 3} y={y + 3} width={cell - 6} height={cell - 6} rx="6" fill={lost.has(i) ? '#ff4d8f' : '#ffd635'} />;
      })}
      {tag(332, 262, `-${cells.toLocaleString('en-US')}`, 8)}
      <g transform="translate(332 372)">
        <rect x={-34 + 6} y={-34 + 6} width="68" height="68" rx="12" fill={INK} opacity="0.3" />
        <rect className="fd-a-bob" x="-34" y="-34" width="68" height="68" rx="12" fill="#ff4d8f" stroke={INK} strokeWidth="4" />
      </g>
    </Board>
  );
}

/** An answer added to the list late: the list on paper with a new green row, and the reader glad beside it. */
export function AddedScene(): ReactElement {
  return (
    <Board>
      {crowd(238, 26)}
      <g transform="translate(138 318) rotate(-4)">
        <rect x={-104 + 8} y={-84 + 8} width="208" height="176" rx="14" fill={INK} />
        <rect x="-104" y="-84" width="208" height="176" rx="14" fill={PAPER} stroke={INK} strokeWidth="4" />
        {[-52, -18].map((y) => (
          <path key={y} d={`M-76 ${y}H${y === -18 ? 30 : 66}`} stroke={INK} strokeWidth="10" strokeLinecap="round" opacity="0.25" />
        ))}
        <g className="fd-a-say">
          <rect x="-88" y="14" width="176" height="52" rx="12" fill="#7cf29a" stroke={INK} strokeWidth="4" />
          <path d="M-66 40H-42M-54 28V52" stroke={INK} strokeWidth="8" strokeLinecap="round" />
          <path d="M-22 40H62" stroke={INK} strokeWidth="10" strokeLinecap="round" />
        </g>
      </g>
      {you(316, 346, 54, 'glad', -1, 'fd-a-bob')}
    </Board>
  );
}

/** The reader and the players who said the same, under one bubble with two tiles that match. */
export function SharedScene({ people }: { readonly people: readonly Who[] }): ReactElement {
  const shown = people.slice(0, 2);
  const at = shown.length === 1 ? [{ x: 284, r: 52 }] : [{ x: 214, r: 44 }, { x: 322, r: 44 }];
  return (
    <Board>
      {crowd(262, 26)}
      {bubble(
        200, 196, 180, 76,
        <g>
          <rect x="-70" y="16" width="44" height="44" rx="10" fill="#7cf29a" stroke={INK} strokeWidth="4" />
          <path d="M-10 30H10M-10 46H10" stroke={INK} strokeWidth="8" strokeLinecap="round" />
          <rect x="26" y="16" width="44" height="44" rx="10" fill="#7cf29a" stroke={INK} strokeWidth="4" />
        </g>,
        'fd-a-say',
      )}
      {you(shown.length === 1 ? 116 : 96, 372, shown.length === 1 ? 52 : 44, 'glad', 1)}
      {shown.map((p, i) => {
        const { x, r } = at[i] ?? { x: 284, r: 52 };
        return player(p, x, 372, r, 'glad', -1);
      })}
    </Board>
  );
}

const STAMP_INK: Readonly<Record<Stamp, string>> = { star: '#ffd635', heart: '#ff4d8f', bolt: '#7cf29a', crown: '#ffb14d', flame: '#ff6a3d', snow: '#8fd3ff' };
/** A stamp's mark, drawn inside a 40 wide box around 0,0. */
export const STAMP_MARK: Readonly<Record<Stamp, string>> = {
  star: 'M0 -18L5 -6H18L8 2L12 16L0 8L-12 16L-8 2L-18 -6H-5Z',
  heart: 'M0 16L-16 0A9 9 0 0 1 0 -10A9 9 0 0 1 16 0Z',
  bolt: 'M4 -18L-12 2H-1L-4 18L12 -2H1Z',
  crown: 'M-16 12V-10L-7 0L0 -14L7 0L16 -10V12Z',
  flame: 'M0 -18C10 -8 14 0 12 8A12 12 0 0 1 -12 8C-13 2 -9 -2 -6 -6C-5 -1 -2 0 -1 -2C-3 -9 -2 -14 0 -18Z',
  snow: 'M-3 -18H3V-5L14 -12L17 -7L6 0L17 7L14 12L3 5V18H-3V5L-14 12L-17 7L-6 0L-17 -7L-14 -12L-3 -5Z',
};

/** Stamps on the reader's wall: their short wall as a sheet, the newest stamps pressed on it, and the reader glad beside it. The sheet keeps clear of the named players down the right edge. */
export function StampedScene({ stamps }: { readonly stamps: readonly Stamp[] }): ReactElement {
  const shown = stamps.slice(0, 4);
  const at = [[-52, -38], [52, -38], [-52, 44], [52, 44]] as const;
  return (
    <Board>
      {crowd(238, 26)}
      <g transform="translate(202 320) rotate(4)">
        <rect x={-104 + 8} y={-92 + 8} width="208" height="184" rx="14" fill={INK} />
        <rect x="-104" y="-92" width="208" height="184" rx="14" fill={PAPER} stroke={INK} strokeWidth="4" />
        {at.map(([x, y], i) => {
          const stamp = shown[i];
          return stamp ? (
            <g key={i} transform={`translate(${x} ${y})`} className={i === 0 ? 'fd-a-say' : undefined}>
              <circle r="34" fill={STAMP_INK[stamp]} stroke={INK} strokeWidth="4" />
              <path d={STAMP_MARK[stamp]} fill={INK} />
            </g>
          ) : (
            <circle key={i} cx={x} cy={y} r="32" fill="none" stroke={INK} strokeWidth="4" strokeDasharray="6 10" opacity="0.25" />
          );
        })}
      </g>
      {you(62, 352, 50, 'glad', 1, 'fd-a-bob')}
    </Board>
  );
}

/** A dorm room seen from its corner: both walls, the floor, a window, a poster and a bed. Drawn around x = 0; the floor's near corner is at y = 422. */
export function dorm(): ReactElement {
  const WOOD = '#c9783a';
  return (
    <>
      <path d="M-100 372L0 322L100 372L0 422Z" fill={INK} transform="translate(8 8)" />
      <path d="M-100 372L0 322V222L-100 272Z" fill={PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M0 322L100 372V272L0 222Z" fill="#e4dfcf" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M-100 372L0 322L100 372L0 422Z" fill={WOOD} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M-50 347L50 397M0 322L100 372M-100 372L0 422" stroke={INK} strokeWidth="2" opacity="0.25" />
      {/* a window on the left wall, a poster on the right */}
      <path d="M-78 290L-36 269V309L-78 330Z" fill="#59e3f0" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M-57 279.5V319.5" stroke={INK} strokeWidth="3" />
      <path d="M34 262L72 281V323L34 304Z" fill="#ff5d8f" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      {/* a bed along the right wall */}
      <path d="M14 352L62 376L32 391L-16 367Z" fill="#7ce495" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M-16 367L32 391V403L-16 379Z" fill={PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      <path d="M32 391L62 376V388L32 403Z" fill="#e4dfcf" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
    </>
  );
}

/** The room of the week: a room seen from its corner, both walls and the floor, with the week's rosette pinned where the walls meet. It keeps clear of the named player down the right edge. */
export function RoomWeekScene(): ReactElement {
  const GOLD = '#ffd23f';
  return (
    <Board>
      {crowd(236, 26)}
      <g transform="translate(196 0)">
        {dorm()}
        <g transform="translate(0 230)" className="fd-a-say">
          <path d="M-14 14L-22 52L-8 42L0 54V14ZM14 14L22 52L8 42L0 54V14Z" fill="#ff5d8f" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
          <circle r="26" fill={GOLD} stroke={INK} strokeWidth="4" />
          <path d={STAMP_MARK.star} fill={INK} transform="scale(0.8)" />
        </g>
      </g>
      {you(54, 366, 44, 'glad', 1, 'fd-a-bob')}
    </Board>
  );
}

/** A finished week: the canvas itself, played back in an ink frame the campus has gathered under. `film` is the canvas. */
export function ResultScene({ film }: { readonly film: ReactNode }): ReactElement {
  return (
    <div className="fd-plinth-scene">
      <Board>{crowd(372, 34)}</Board>
      <span className="fd-frame">{film}</span>
    </div>
  );
}

/** The Hunt, over: a street map with its spots flagged and the week's finds counted on it, the campus behind. `finds` is the stored count. */
export function HuntScene({ finds }: { readonly finds: number }): ReactElement {
  const spots = [[-72, -40], [80, -56], [-66, 54], [70, 50]] as const;
  return (
    <Board>
      {crowd(246, 28)}
      <g transform="translate(200 324) rotate(-3)">
        <rect x={-116 + 8} y={-92 + 8} width="232" height="184" rx="16" fill={INK} />
        <rect x="-116" y="-92" width="232" height="184" rx="16" fill={PAPER} stroke={INK} strokeWidth="4" />
        <path d="M-116 -12H116M-28 -92V92M36 -92L84 92" stroke={INK} strokeWidth="10" opacity="0.14" />
        {spots.map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`} className={i === 1 ? 'fd-a-bob' : undefined}>
            <path d="M0 14V-20" stroke={INK} strokeWidth="5" strokeLinecap="round" />
            <path d="M0 -22H24L16 -12L24 -2H0Z" fill="#19c2a0" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
            <ellipse cx="0" cy="15" rx="9" ry="4" fill={INK} />
          </g>
        ))}
        <g transform="translate(0 2) rotate(6)" className="fd-a-say">
          <rect x="-44" y="-26" width="88" height="52" rx="14" fill="#ffd635" stroke={INK} strokeWidth="4" />
          <text className="fd-art-num" x="0" y="13" textAnchor="middle" fontSize="36" fill={INK}>
            {finds > 999 ? '999+' : finds}
          </text>
        </g>
      </g>
    </Board>
  );
}

/** A bracket that finished: the last four lines of the tree running into one cup, the campus behind it. The winner's name is the line under the scene. */
export function BracketScene(): ReactElement {
  const arms = [-1, 1] as const;
  return (
    <Board>
      {crowd(246, 28)}
      <g transform="translate(200 330)">
        {arms.map((side) => (
          <g key={side} transform={`scale(${side} 1)`} fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M-176 -70H-132V-10H-176M-176 30H-132V90H-176M-132 -40H-96V60H-132M-96 10H-64" />
            {[-70, -10, 30, 90].map((y) => (
              <rect key={y} x="-190" y={y - 9} width="30" height="18" rx="6" fill={PAPER} strokeWidth="4" />
            ))}
          </g>
        ))}
        <g className="fd-a-bob">
          <path d="M-34 -52H34V-8C34 18 18 34 0 34C-18 34 -34 18 -34 -8Z" transform="translate(7 7)" fill={INK} />
          <path d="M-34 -30H-54C-54 -4 -44 8 -30 10M34 -30H54C54 -4 44 8 30 10" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
          <path d="M-34 -52H34V-8C34 18 18 34 0 34C-18 34 -34 18 -34 -8Z" fill="#ffd635" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
          <path d="M0 34V56M-26 60H26" stroke={INK} strokeWidth="8" strokeLinecap="round" />
          <path d="M0 -36L6 -22L21 -21L9 -11L13 4L0 -4L-13 4L-9 -11L-21 -21L-6 -22Z" fill={PAPER} stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
        </g>
      </g>
    </Board>
  );
}

/** Semester Wrapped has opened: the reader's cards fanned out, the first one in front with its number on it. */
export function WrappedScene({ n }: { readonly n: string }): ReactElement {
  const back = [[-64, 6, -14, '#19c2a0'], [64, 6, 14, '#ff5c5c']] as const;
  const bits = [[-150, -70, '#ffd635'], [-120, 40, '#ff5c5c'], [146, -84, '#19c2a0'], [128, 30, '#ffd635'], [-30, -118, '#ff5c5c'], [52, -112, PAPER]] as const;
  return (
    <Board>
      {crowd(246, 28)}
      <g transform="translate(200 326)">
        {bits.map(([x, y, fill], i) => (
          <rect key={i} x={x} y={y} width="14" height="14" rx="3" fill={fill} stroke={INK} strokeWidth="3" transform={`rotate(${i * 31} ${x + 7} ${y + 7})`} className={i % 2 ? 'fd-a-bob' : undefined} />
        ))}
        {back.map(([x, y, turn, fill]) => (
          <g key={x} transform={`translate(${x} ${y}) rotate(${turn})`}>
            <rect x="-58" y="-82" width="116" height="164" rx="14" fill={fill} stroke={INK} strokeWidth="4" />
          </g>
        ))}
        <g transform="rotate(-3)" className="fd-a-say">
          <rect x={-66 + 8} y={-94 + 8} width="132" height="188" rx="16" fill={INK} />
          <rect x="-66" y="-94" width="132" height="188" rx="16" fill={PAPER} stroke={INK} strokeWidth="4" />
          <path d="M0 -76L5 -64L18 -63L8 -55L11 -42L0 -49L-11 -42L-8 -55L-18 -63L-5 -64Z" fill="#ffd635" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
          <text className="fd-art-num" x="0" y="30" textAnchor="middle" fontSize={n.length > 5 ? 30 : n.length > 3 ? 40 : 58} fill={INK}>
            {n}
          </text>
          <path d="M-36 58H36M-22 72H22" stroke={INK} strokeWidth="6" strokeLinecap="round" opacity="0.28" />
        </g>
      </g>
    </Board>
  );
}

/** An event coming up: a calendar page with its day, the campus behind it. `month` and `day` are the event's own. */
export function EventScene({ month, day }: { readonly month: string; readonly day: string }): ReactElement {
  return (
    <Board>
      {crowd(252, 30)}
      <g transform="translate(200 322) rotate(-5)">
        <g className="fd-a-bob">
          <rect x={-84 + 8} y={-92 + 8} width="168" height="184" rx="18" fill={INK} />
          <rect x="-84" y="-92" width="168" height="184" rx="18" fill={PAPER} stroke={INK} strokeWidth="4" />
          <path d="M-84 -42V-74A18 18 0 0 1 -66 -92H66A18 18 0 0 1 84 -74V-42Z" fill="#ff4d8f" stroke={INK} strokeWidth="4" />
          <circle cx="-42" cy="-92" r="8" fill={INK} />
          <circle cx="42" cy="-92" r="8" fill={INK} />
          <text className="fd-art-num" x="0" y="-54" textAnchor="middle" fontSize="28" fill={INK}>
            {month}
          </text>
          <text className="fd-art-num" x="0" y="62" textAnchor="middle" fontSize="100" fill={INK}>
            {day}
          </text>
        </g>
      </g>
    </Board>
  );
}

/** A note from the people who run the campus: a sheet pinned up, the campus behind it. */
export function NoteScene(): ReactElement {
  return (
    <Board>
      {crowd(252, 30)}
      <g transform="translate(200 326) rotate(3)">
        <rect x={-112 + 8} y={-84 + 8} width="224" height="168" rx="14" fill={INK} />
        <rect x="-112" y="-84" width="224" height="168" rx="14" fill="#ffd635" stroke={INK} strokeWidth="4" />
        {[-30, 6, 42].map((y) => (
          <path key={y} d={`M-78 ${y}H${y === 42 ? 16 : 78}`} stroke={INK} strokeWidth="12" strokeLinecap="round" />
        ))}
        <g className="fd-a-say">
          <circle cx="0" cy="-84" r="15" fill="#ff4d8f" stroke={INK} strokeWidth="4" />
        </g>
      </g>
    </Board>
  );
}

/**
 * A playable moment with a number to it: whoever's play it was, behind the counter, with the number
 * on a plate at their left: the card's rail of keys runs down the right. `mood` is theirs once the reader has had a try.
 */
export function MomentScene({ owner, plate, mood = 'glad' }: { readonly owner: Who; readonly plate: string | null; readonly mood?: Mood }): ReactElement {
  return (
    <Board>
      {crowd(226, 28)}
      {player(owner, 200, 268, 74, mood, 0, mood === 'glad' ? 'fd-a-bob' : undefined)}
      {plate === null ? null : tag(112, 204, plate, -8, '#ffd635')}
    </Board>
  );
}

/** Quad ground one player holds: the canvas in nine parts, theirs filled in their color, and them beside it. */
export function TurfScene({ owner, part, held }: { readonly owner: Who; readonly part: string; readonly held: number }): ReactElement {
  const cell = 24;
  const [x0, y0] = [48, 186];
  const col = part.includes('left') ? 0 : part.includes('right') ? 2 : 1;
  const row = part.startsWith('top') ? 0 : part.startsWith('bottom') ? 2 : 1;
  const mine = colorOf(owner);
  return (
    <Board>
      {player(owner, 326, 340, 50, 'glad', -1, 'fd-a-bob')}
      <rect x={x0 - 12 + 10} y={y0 - 12 + 10} width={9 * cell + 24} height={9 * cell + 24} rx="18" fill={INK} opacity="0.3" />
      <rect x={x0 - 12} y={y0 - 12} width={9 * cell + 24} height={9 * cell + 24} rx="18" fill={INK} />
      {Array.from({ length: 81 }, (_, i) => {
        const [cx, cy] = [i % 9, Math.floor(i / 9)];
        const theirs = Math.floor(cx / 3) === col && Math.floor(cy / 3) === row;
        return <rect key={i} className={theirs ? 'fd-a-blink' : undefined} x={x0 + cx * cell + 2} y={y0 + cy * cell + 2} width={cell - 4} height={cell - 4} rx="4" fill={theirs ? mine : '#1e2456'} />;
      })}
      {tag(92, 150, held.toLocaleString('en-US'), -8, '#ffd635')}
    </Board>
  );
}
