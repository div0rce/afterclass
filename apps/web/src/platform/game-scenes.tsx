// apps/web — the pictures a game introduces itself with, the first time it is opened (howto.tsx,
// docs/FRONTEND.md §9b-3). The reader is in every one of them, as the character they made, beside the
// friends from first run (regulars.ts). Every number a scene shows is handed to it, and it was the
// server's first. A scene plays when its card arrives (first-art.tsx `enter`) and is whole without it.
import { useId, type ReactElement, type ReactNode } from 'react';
import { character, valentine, type drops, type rps } from '@quad/core';
import { Person, type Over } from './character';
import { fryThief } from './covers';
import { Board, bubble, crowd, INK, PAPER, throwMark } from './feed-art';
import { enter } from './first-art';
import { amount } from './howto-art';
import { ItemArt } from './pixels';
import { usePlayer } from './player';
import { BLINK, FRIENDS, GRIN, LAUGH, OOPS } from './regulars';
import { heartHalves } from './valentine-art';

const PINK = '#ff4d8f';
const YELLOW = '#ffd635';
const CYAN = '#51e9f4';
const GREEN = '#7cf29a';
const NIGHT = '#141a45';
const FRY = '#ffcf40';

// A tall card shows only the middle of the board (about x 66 to 334), so everything said in a scene
// stays inside that.

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly over?: Over;
  /** With their phone out. */
  readonly play?: boolean;
  readonly still?: boolean;
}

function somebody(look: string, { x, y, r, over, play = false, still = false }: Spot): ReactElement {
  return (
    <g className={still ? undefined : 'fd-a-bob'}>
      <Person look={look} x={x} y={y} r={r} over={over} pose={play ? 'play' : 'stand'} />
    </g>
  );
}

/** The reader, as they made themselves. A visitor is somebody who has just walked in. */
function You(spot: Spot): ReactElement {
  const { player } = usePlayer();
  return somebody(player?.card.look ?? character.STARTERS[0]!, spot);
}

const friend = (which: 0 | 1 | 2, spot: Spot): ReactElement => somebody(FRIENDS[which], spot);

/** A few letters or digits in the poster face, centered. */
function print(x: number, y: number, size: number, text: ReactNode, fill: string = INK): ReactElement {
  return (
    <text className="fd-art-num" x={x} y={y} textAnchor="middle" fontSize={size} fill={fill}>
      {text}
    </text>
  );
}

/** The mark of an answer nobody else gave, and the one everybody did. */
const rare = (x: number, y: number, k: number): ReactElement => (
  <path
    transform={`translate(${x} ${y}) scale(${k})`}
    d="M0 -22L22 0L0 22L-22 0Z"
    fill={PINK}
    stroke={INK}
    strokeWidth="4"
    strokeLinejoin="round"
  />
);
const common = (x: number, y: number, k: number): ReactElement => <rect x={x - 17 * k} y={y - 17 * k} width={34 * k} height={34 * k} rx={8 * k} fill="#c4c7d6" stroke={INK} strokeWidth={4 * k} />;

/** One hand on a clock, and the time it has. */
function clock(x: number, y: number, r: number, seconds: number): ReactElement {
  const turn = 2 * Math.PI * (r - 9);
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cx="6" cy="6" r={r} fill={INK} />
      <circle r={r} fill="#fff" stroke={INK} strokeWidth="5" />
      <circle r={r - 9} fill="none" stroke={PINK} strokeWidth="11" strokeDasharray={`${turn * 0.72} ${turn}`} transform="rotate(-90)" />
      {print(0, r * 0.3, r * 0.86, seconds)}
    </g>
  );
}

// ---- Daily -----------------------------------------------------------------------------------------

/** The five prompts, one after another, each on its clock. */
export function PromptsScene({ prompts, seconds }: { readonly prompts: number; readonly seconds: number }): ReactElement {
  const n = Math.max(1, Math.min(7, prompts));
  const size = Math.min(36, 230 / n - 8);
  const step = size + 8;
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, <You x={200} y={318} r={58} play />)}
      {enter('pop', 2, clock(200, 104, 58, seconds))}
      {enter(
        'pop',
        4,
        <g transform="translate(200 206)">
          <rect x={(-n * step) / 2 - 8 + 5} y={-size / 2 - 11 + 5} width={n * step + 16} height={size + 22} rx="16" fill={INK} />
          <rect x={(-n * step) / 2 - 8} y={-size / 2 - 11} width={n * step + 16} height={size + 22} rx="16" fill="#fff" stroke={INK} strokeWidth="4" />
          {Array.from({ length: n }, (_, i) => {
            const x = (i - (n - 1) / 2) * step - size / 2;
            return (
              <g key={i}>
                <rect x={x} y={-size / 2} width={size} height={size} rx={size * 0.24} fill="none" stroke={INK} strokeWidth="3" opacity="0.3" />
                {enter('pop', 6 + i * 2, <rect x={x} y={-size / 2} width={size} height={size} rx={size * 0.24} fill={i === n - 1 ? YELLOW : '#1f9d57'} stroke={INK} strokeWidth="3" />)}
              </g>
            );
          })}
        </g>,
      )}
    </Board>
  );
}

/** Two friends say the same thing and get what everybody's answer is worth; the reader says something else. */
export function RareScene({ least, most }: { readonly least: number; readonly most: number }): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter('rise', 0, friend(0, { x: 104, y: 322, r: 42, still: true }))}
      {enter('rise', 1, friend(2, { x: 296, y: 322, r: 42, still: true }))}
      {enter('pop', 3, bubble(104, 206, 74, 54, common(0, 27, 0.8)))}
      {enter('pop', 4, bubble(296, 206, 74, 54, common(0, 27, 0.8)))}
      {enter('rise', 5, <You x={200} y={312} r={58} over={GRIN} />)}
      {enter('pop', 7, bubble(200, 132, 112, 84, rare(0, 42, 1.3)))}
      {enter('drop', 9, print(104, 196, 26, least))}
      {enter('drop', 10, print(296, 196, 26, least))}
      {enter('drop', 12, print(200, 122, 54, most))}
    </Board>
  );
}

/** Midnight: the reader is asleep, and the day's scores land. */
export function MidnightScene({ tickets }: { readonly tickets: number }): ReactElement {
  return (
    <Board>
      {enter(
        'drop',
        1,
        <g transform="translate(272 112)">
          <path d="M1.9 -42A42 42 0 1 0 39.5 14.4A34 34 0 1 1 1.9 -42Z" fill={YELLOW} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        </g>,
      )}
      {crowd(236, 28)}
      {enter('rise', 0, <You x={200} y={308} r={62} over={BLINK} />)}
      {enter('pop', 3, print(142, 196, 34, 'Z', PAPER))}
      {enter('pop', 4, print(118, 162, 24, 'Z', PAPER))}
      {tickets > 0 ? enter('drop', 7, amount(218, 214, tickets, -6)) : null}
    </Board>
  );
}

// ---- RPS -------------------------------------------------------------------------------------------

const THROWS = ['rock', 'scissors', 'paper'] as const satisfies readonly rps.Move[];
const ANSWERS = ['scissors', 'paper', 'paper'] as const satisfies readonly rps.Move[];

/** A hand in a bubble: its throws, side by side. */
function hand(x: number, y: number, moves: readonly rps.Move[], beat: number, took: readonly boolean[] = []): ReactElement {
  const w = moves.length * 46 + 20;
  return bubble(
    x,
    y,
    w,
    62,
    moves.map((move, i) =>
      enter(
        'pop',
        beat + i * 2,
        <g>
          <rect x={-w / 2 + 12 + i * 46} y="11" width="40" height="40" rx="10" fill={took[i] ? GREEN : '#e7e8f0'} stroke={INK} strokeWidth="3" />
          {throwMark(move, -w / 2 + 19 + i * 46, 18, 26)}
        </g>,
        `${move}${i}`,
      ),
    ),
  );
}

/** The reader's hand, throw by throw. */
export function HandScene(): ReactElement {
  return (
    <Board>
      {crowd(236, 28)}
      {enter('rise', 0, <You x={200} y={308} r={62} over={{ mouth: 7 }} />)}
      {enter('pop', 2, hand(200, 134, THROWS, 4))}
    </Board>
  );
}

/** Somebody else's hand, locked earlier, met throw against throw. */
export function MetScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter('rise', 0, friend(1, { x: 268, y: 324, r: 48, over: OOPS, still: true }))}
      {enter('rise', 1, <You x={128} y={324} r={48} over={GRIN} />)}
      {enter('pop', 3, hand(236, 96, ANSWERS, 4))}
      {enter('pop', 5, hand(164, 182, THROWS, 6, [true, true, false]))}
    </Board>
  );
}

/** The one who took more throws, under a crown. */
export function TookScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter('rise', 0, friend(1, { x: 284, y: 336, r: 44, over: OOPS, still: true }))}
      {enter('rise', 1, <You x={164} y={300} r={64} over={LAUGH} />)}
      {enter(
        'drop',
        4,
        <g transform="translate(164 178)">
          <path d="M-46 16V-32L-24 -10L0 -40L24 -10L46 -32V16Z" fill={INK} transform="translate(6 6)" />
          <path d="M-46 16V-32L-24 -10L0 -40L24 -10L46 -32V16Z" fill={YELLOW} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        </g>,
      )}
    </Board>
  );
}

// ---- Squirrels -------------------------------------------------------------------------------------

/** An acorn, its point at the bottom. */
function acorn(x: number, y: number, k: number): ReactElement {
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`} stroke={INK} strokeWidth="4" strokeLinejoin="round">
      <path d="M-15 -2C-15 16 -6 24 0 29C6 24 15 16 15 -2Z" fill="#d98a3d" />
      <path d="M-20 -2C-20 -16 -10 -21 0 -21C10 -21 20 -16 20 -2Z" fill="#8a5526" />
      <path d="M0 -21V-30" strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}

/** The squirrel, as on the game's cover. */
const squirrel = (x: number, y: number, k: number): ReactElement => <g transform={`translate(${x - 150 * k} ${y - 260 * k}) scale(${k})`}>{fryThief()}</g>;

/** A tray with this many fries standing in it. */
function tray(x: number, y: number, fries: number): ReactElement {
  return (
    <g transform={`translate(${x} ${y})`} stroke={INK} strokeWidth="4" strokeLinejoin="round">
      {Array.from({ length: fries }, (_, i) => (
        <rect key={i} x={(i - (fries - 1) / 2) * 13 - 6} y={-62 + (i % 3) * 8} width="12" height="70" rx="2" fill={FRY} transform={`rotate(${(i - (fries - 1) / 2) * 3})`} />
      ))}
      <path d="M-50 -16H50L40 40H-40Z" fill="#e0432f" />
      <path d="M-22 -16H-8L-10 40H-19ZM8 -16H22L19 40H10Z" fill={PAPER} stroke="none" />
      <path d="M-50 -16H50L40 40H-40Z" fill="none" />
    </g>
  );
}

/** Caught with a mouthful, and a finger on the way. */
export function ThiefScene(): ReactElement {
  return (
    <Board>
      <g opacity="0.22" fill={INK}>
        <path d="M0 300H400V440H0Z" />
      </g>
      {enter('rise', 0, squirrel(196, 266, 0.9))}
      {enter(
        'pop',
        5,
        <g className="fd-a-blink" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round">
          <path d="M196 96V72M118 122L102 104M274 122L290 104M86 196H62M306 196H330" />
        </g>,
      )}
    </Board>
  );
}

/** Taps drop acorns, and acorns send a squirrel at the friend across the lawn. */
export function AcornScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter('rise', 0, <You x={122} y={326} r={48} over={GRIN} />)}
      {enter('rise', 1, friend(0, { x: 292, y: 340, r: 40, over: OOPS, still: true }))}
      {[84, 122, 160].map((x, i) => enter('drop', 3 + i * 1.5, acorn(x, 226 - (i % 2) * 22, 0.92), `a${x}`))}
      {enter('pop', 9, <g className="fd-a-bob">{squirrel(258, 172, 0.42)}</g>)}
    </Board>
  );
}

/** Two trays: a full one, and an empty one. */
export function TraysScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter('rise', 0, <You x={130} y={278} r={50} over={LAUGH} />)}
      {enter('rise', 1, friend(1, { x: 276, y: 278, r: 50, over: OOPS, still: true }))}
      {enter('drop', 4, tray(130, 392, 7))}
      {enter('drop', 5, tray(276, 392, 0))}
    </Board>
  );
}

// ---- Last Bus ---------------------------------------------------------------------------------------

/** Lines off a hit, from its middle out. */
const smack = (x: number, y: number, k = 1): ReactElement => (
  <g transform={`translate(${x} ${y}) scale(${k})`} fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round">
    <path d="M0 -26V-48M-22 -14L-40 -28M22 -14L40 -28M-28 8H-50M28 8H50" />
  </g>
);

/** Going through: the reader, arms out, and two friends on their way down. */
export function ShoveScene(): ReactElement {
  return (
    <Board>
      {crowd(214, 26)}
      {enter('rise', 0, <You x={200} y={330} r={50} over={GRIN} />)}
      {enter('pop', 4, <g transform="rotate(-38 108 250)">{friend(0, { x: 108, y: 250, r: 38, over: OOPS, still: true })}</g>)}
      {enter('pop', 5, <g transform="rotate(38 292 250)">{friend(1, { x: 292, y: 250, r: 38, over: OOPS, still: true })}</g>)}
      {enter('pop', 7, smack(200, 218))}
    </Board>
  );
}

/** One shove, three people: each tips the next. */
export function ChainScene(): ReactElement {
  return (
    <Board>
      {crowd(214, 26)}
      {enter('rise', 0, <You x={106} y={336} r={44} over={LAUGH} />)}
      {([0, 1, 2] as const).map((i) => enter('pop', 4 + i * 2, <g transform={`rotate(${24 + i * 14} ${186 + i * 54} ${322 - i * 46})`}>{friend(i, { x: 186 + i * 54, y: 322 - i * 46, r: 34, over: OOPS, still: true })}</g>, `c${i}`))}
      {enter('pop', 11, <g className="fd-a-bob">{print(262, 156, 74, '×3', '#fff')}</g>)}
    </Board>
  );
}

/** In the doors as they shut. */
export function DoorsScene(): ReactElement {
  const leaf = (x: number): ReactElement => (
    <g stroke={INK} strokeWidth="6" strokeLinejoin="round">
      <rect x={x - 62} y="120" width="124" height="330" fill="#d8402c" />
      <rect x={x - 42} y="146" width="84" height="262" rx="10" fill="#8fd0e6" />
      <path d={`M${x - 24} 320L${x + 22} 190M${x - 24} 364L${x + 22} 234`} stroke="#d5f1fa" strokeWidth="10" strokeLinecap="round" />
    </g>
  );
  return (
    <Board>
      <rect x="40" y="120" width="320" height="330" fill="#ffe3a3" />
      {enter('rise', 1, <You x={200} y={286} r={56} over={OOPS} />)}
      {enter('pop', 4, leaf(92))}
      {enter('pop', 4, leaf(308))}
      {enter('pop', 7, smack(200, 168, 0.9))}
    </Board>
  );
}

// ---- Blackout --------------------------------------------------------------------------------------

const PANES = [2, 3, 0, 5, 1, 4] as const;

/** A hall at night: a block with six windows, the first `lit` of them on, coming on one after another from `beat`. */
function hall(x: number, y: number, w: number, h: number, lit: number, light: string, beat = 4): ReactElement {
  const pane = { w: w * 0.26, h: h * 0.2 };
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={`M${-w / 2} 0H${w / 2}V400H${-w / 2}Z`} fill={NIGHT} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      <path d={`M${-w / 2 - 7} 0H${w / 2 + 7}V-14H${-w / 2 - 7}Z`} fill="#2a3070" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      {PANES.map((_, i) => {
        const at = { x: (i % 2 === 0 ? -0.36 : 0.1) * w, y: h * (0.14 + Math.floor(i / 2) * 0.29) };
        const order = PANES.indexOf(i as (typeof PANES)[number]);
        return (
          <g key={i}>
            <rect x={at.x} y={at.y} width={pane.w} height={pane.h} rx="4" fill="#0b0d1c" />
            {order < lit ? enter('pop', beat + order * 1.5, <rect x={at.x} y={at.y} width={pane.w} height={pane.h} rx="4" fill={light} />) : null}
          </g>
        );
      })}
    </g>
  );
}

/** Night, and not a window on. */
export function DarkScene(): ReactElement {
  return (
    <Board>
      {enter('rise', 0, hall(120, 150, 104, 170, 0, YELLOW))}
      {enter('rise', 1, hall(282, 116, 110, 190, 0, YELLOW))}
      {enter('rise', 3, <You x={200} y={338} r={54} over={{ eyes: 0, mouth: 3 }} />)}
    </Board>
  );
}

/** Playing anything puts a window on, and the hall fills up with the people who did. */
export function LitScene(): ReactElement {
  return (
    <Board>
      {enter('rise', 0, hall(200, 82, 172, 214, PANES.length, YELLOW, 5))}
      {enter('rise', 2, friend(1, { x: 92, y: 346, r: 40, play: true }))}
      {enter('rise', 3, friend(2, { x: 308, y: 346, r: 40, play: true }))}
      {enter('rise', 1, <You x={200} y={342} r={52} over={GRIN} play />)}
    </Board>
  );
}

/** A hall for every side, each in its own color, and one brighter than the rest. */
export function SidesScene({ colors }: { readonly colors: readonly string[] }): ReactElement {
  const n = Math.max(1, Math.min(4, colors.length));
  const lit = [6, 3, 4, 2];
  const w = Math.min(96, 252 / n - 8);
  return (
    <Board>
      {colors.slice(0, n).map((color, i) => {
        const x = 200 + (i - (n - 1) / 2) * (w + 8);
        return enter('rise', i, hall(x, i === 0 ? 118 : 158, w, 150, lit[i] ?? 1, color, 5 + i), color);
      })}
      {enter('rise', 3, <You x={200} y={344} r={52} over={GRIN} />)}
    </Board>
  );
}

// ---- The Hunt --------------------------------------------------------------------------------------

const FLAGS = [
  [-72, -40],
  [80, -56],
  [-66, 54],
  [70, 50],
  [4, 4],
] as const;

/** A map with a flag for every spot (as many as fit on it). */
export function MapScene({ spots }: { readonly spots: number }): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter(
        'pop',
        1,
        <g transform="translate(200 168) rotate(-3)">
          <rect x="-108" y="-84" width="232" height="184" rx="16" fill={INK} />
          <rect x="-116" y="-92" width="232" height="184" rx="16" fill={PAPER} stroke={INK} strokeWidth="4" />
          <path d="M-114 -12H114M-28 -90V90M36 -90L84 90" stroke={INK} strokeWidth="10" opacity="0.14" />
          {FLAGS.slice(0, Math.max(1, spots)).map(([x, y], i) =>
            enter(
              'drop',
              3 + i * 1.5,
              <g transform={`translate(${x} ${y})`}>
                <path d="M0 14V-20" stroke={INK} strokeWidth="5" strokeLinecap="round" />
                <path d="M0 -22H24L16 -12L24 -2H0Z" fill="#ff4d8f" stroke={INK} strokeWidth="4" strokeLinejoin="round" />
                <ellipse cx="0" cy="15" rx="9" ry="4" fill={INK} />
              </g>,
              `f${i}`,
            ),
          )}
        </g>,
      )}
      {enter('rise', 0, <You x={200} y={344} r={52} />)}
    </Board>
  );
}

/** A phone held to a tag on a lamppost. */
export function TagScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      <path d="M288 60V440" stroke={INK} strokeWidth="22" />
      <path d="M288 60V440" stroke="#5d6696" strokeWidth="12" />
      {enter(
        'pop',
        2,
        <g transform="translate(288 176)">
          <circle cx="5" cy="5" r="36" fill={INK} />
          <circle r="36" fill={PINK} stroke={INK} strokeWidth="5" />
          <path d="M-8 12A14 14 0 0 1 -8 -12M-16 20A25 25 0 0 1 -16 -20" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" transform="translate(10 0)" />
        </g>,
      )}
      {enter('rise', 0, <You x={136} y={318} r={56} over={GRIN} />)}
      {enter(
        'rise',
        4,
        <g transform="translate(204 214) rotate(18)">
          <rect x="-27" y="-46" width="58" height="100" rx="12" fill={INK} />
          <rect x="-31" y="-50" width="58" height="100" rx="12" fill="#2a3070" stroke={INK} strokeWidth="5" />
          <rect x="-23" y="-40" width="42" height="74" rx="5" fill={CYAN} />
          {enter('pop', 7, <path d="M-14 -4L-5 6L11 -13" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />)}
        </g>,
      )}
    </Board>
  );
}

/** The set piece itself, on its plinth, between the reader and a friend. */
export function PrizeScene({ item }: { readonly item: Pick<drops.DropItem, 'name' | 'art'> }): ReactElement {
  return (
    <div className="fd-plinth-scene">
      <Board>
        {crowd()}
        {enter('rise', 0, <You x={92} y={338} r={42} over={GRIN} />)}
        {enter('rise', 1, friend(2, { x: 308, y: 338, r: 42, over: LAUGH }))}
        <rect x="140" y="308" width="136" height="200" fill={INK} opacity="0.35" />
        <rect x="132" y="300" width="136" height="200" fill={INK} />
        <rect x="120" y="284" width="160" height="24" rx="6" fill={INK} />
      </Board>
      <span className="fd-item fd-a-bob">
        <ItemArt art={item.art} label={item.name} />
      </span>
    </div>
  );
}

// ---- The bracket -----------------------------------------------------------------------------------

/** The field folding down to one, from both sides. */
export function FieldScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      <g transform="translate(200 164)">
        {([-1, 1] as const).map((side) => (
          <g key={side} transform={`scale(${side} 1)`}>
            {enter('pop', 4, <path d="M-104 -72H-78V-24H-104M-104 24H-78V72H-104M-78 -48H-52V48H-78M-52 0H-30" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />)}
            {[-72, -24, 24, 72].map((y, i) => enter('pop', i, <rect x="-132" y={y - 14} width="34" height="28" rx="7" fill={[PINK, CYAN, GREEN, '#ff9d5c'][side < 0 ? i : 3 - i]} stroke={INK} strokeWidth="4" />, `t${y}`))}
          </g>
        ))}
        {enter('drop', 8, <rect className="fd-a-bob" x="-30" y="-26" width="60" height="52" rx="12" fill="#cc0033" stroke={INK} strokeWidth="5" />)}
      </g>
      {enter('rise', 0, <You x={200} y={348} r={50} />)}
    </Board>
  );
}

/** Two of the field side by side, and the reader's pick. */
export function PickScene(): ReactElement {
  const slab = (x: number, fill: string, on: boolean): ReactElement => (
    <g transform={`translate(${x} 156)`}>
      <rect x="-54" y="-54" width="120" height="120" rx="18" fill={INK} />
      <rect x="-60" y="-60" width="120" height="120" rx="18" fill={fill} stroke={INK} strokeWidth="5" />
      {on ? enter('pop', 7, <path d="M-28 2L-6 24L32 -22" fill="none" stroke={INK} strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />) : null}
    </g>
  );
  return (
    <Board>
      {crowd(228, 26)}
      {enter('pop', 1, slab(132, CYAN, true))}
      {enter('pop', 3, <g opacity="0.7">{slab(270, PINK, false)}</g>)}
      {enter('rise', 0, <You x={200} y={336} r={54} over={GRIN} />)}
    </Board>
  );
}

/** What went through, under its crown. */
export function CrownScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter('rise', 0, friend(0, { x: 104, y: 344, r: 42, over: LAUGH }))}
      {enter('rise', 1, friend(1, { x: 296, y: 344, r: 42, over: OOPS, still: true }))}
      {enter('rise', 2, <You x={200} y={344} r={50} over={LAUGH} />)}
      {enter(
        'drop',
        4,
        <g transform="translate(200 180)">
          <rect x="-50" y="-30" width="112" height="84" rx="16" fill={INK} />
          <rect x="-56" y="-36" width="112" height="84" rx="16" fill="#cc0033" stroke={INK} strokeWidth="5" />
          <path d="M-44 -40V-88L-20 -64L0 -96L20 -64L44 -88V-40Z" fill={YELLOW} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        </g>,
      )}
    </Board>
  );
}

// ---- Valentine -------------------------------------------------------------------------------------

/** The reader's half of the heart, a band colored in for every day played. */
export function HalfScene(): ReactElement {
  const clip = useId();
  return (
    <Board>
      {crowd(228, 26)}
      {enter('pop', 1, <g transform="translate(84 82) scale(0.99)">{heartHalves(clip, { done: [1, 2, 3, 4, 5, 6], lettered: false })}</g>)}
      {enter('rise', 0, <You x={200} y={348} r={50} />)}
    </Board>
  );
}

/** Two halves, and two people. */
export function PairScene(): ReactElement {
  const clip = useId();
  return (
    <Board>
      {crowd(228, 26)}
      {enter('pop', 3, <g transform="translate(84 70) scale(0.99)">{heartHalves(clip, { done: Array.from({ length: valentine.GAME_DAYS }, (_, i) => i + 1), other: 'matched', lettered: false })}</g>)}
      {enter('rise', 0, <You x={138} y={338} r={52} over={GRIN} />)}
      {enter('rise', 1, friend(2, { x: 264, y: 338, r: 52, over: GRIN }))}
    </Board>
  );
}

/** Kept between the two of them. */
export function KeptScene(): ReactElement {
  return (
    <Board>
      {crowd(228, 26)}
      {enter('rise', 0, <You x={200} y={338} r={54} over={BLINK} />)}
      {enter(
        'pop',
        2,
        <g transform="translate(200 172)">
          <path d="M-96 -54H108V66H-96Z" fill={INK} transform="translate(0 6)" />
          <path d="M-102 -60H102V60H-102Z" fill={PAPER} stroke={INK} strokeWidth="5" strokeLinejoin="round" />
          <path d="M-102 -60L0 18L102 -60" fill="none" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        </g>,
      )}
      {enter('drop', 6, <path d="M200 214C172 192 162 176 172 162C182 150 196 156 200 168C204 156 218 150 228 162C238 176 228 192 200 214Z" fill={PINK} stroke={INK} strokeWidth="5" strokeLinejoin="round" />)}
    </Board>
  );
}
