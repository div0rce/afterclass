// apps/web — what a household's page is drawn with (docs/HOUSEHOLD.md §7): a 16 by 16 drawing for each
// common chore, the three jars that empty as a month is spent, and the dust or the shine laid over the
// shared room. One light, from the upper left, and ink round everything, like the room's own pieces.
import type { ReactElement } from 'react';
import { household as rules, room as roomRules, type art } from '@quad/core';
import { Pixels } from './pixels';
import { project } from './room-scene';

const INK = '#0b0d1c';
const pic = (palette: readonly string[], rows: readonly string[]): art.PixelArt => ({ type: 'pixels', palette: [INK, ...palette], rows });

/** 0 is ink in every one of them. */
export const CHORE_ART: Readonly<Record<string, art.PixelArt>> = {
  dishes: pic(['#f7f4ea', '#c9cfe6', '#51e9f4', '#ffffff'], [
    '..........00....',
    '.........0140...',
    '....000...00....',
    '..001110000.....',
    '.0111111100.....',
    '.01122211100....',
    '0112222211100...',
    '0112222211120...',
    '01122222111200..',
    '001122211112020.',
    '0200111111200020',
    '0220000000022020',
    '.022222222220020',
    '..0000000000220.',
    '...02222222200..',
    '....00000000....',
  ]),
  trash: pic(['#6b73a8', '#a3abdc', '#474e80', '#ffd635'], [
    '......00..00....',
    '.....0120010....',
    '......012110....',
    '.......0440.....',
    '......044440....',
    '.....0211110....',
    '....022111130...',
    '...02211111130..',
    '..0221111111130.',
    '..0211111111130.',
    '.02211111111133.',
    '.02111111111330.',
    '.01111111113330.',
    '.01111111133330.',
    '..031111333330..',
    '...0000000000...',
  ]),
  floors: pic(['#d1925a', '#ffcf5c', '#e0a030', '#ff6b6b'], [
    '.............00.',
    '............0110',
    '...........01100',
    '..........01100.',
    '.........01100..',
    '........01100...',
    '.......01100....',
    '......01100.....',
    '....0041100.....',
    '...0244400......',
    '..022244430.....',
    '.02223243330....',
    '0222322323330...',
    '02232232233300..',
    '.0322322333000..',
    '..0000000000....',
  ]),
  fridge: pic(['#eef3ff', '#c3cbe8', '#8f9ac6', '#ff4d8f', '#ffd635'], [
    '...0000000000...',
    '..011111111120..',
    '..011111111220..',
    '..013111441220..',
    '..013111441220..',
    '..011111111220..',
    '..000000000000..',
    '..011111111220..',
    '..013111111220..',
    '..013155111220..',
    '..013155111220..',
    '..011111111220..',
    '..011111112220..',
    '..012222222220..',
    '..000000000000..',
    '...00......00...',
  ]),
  bathroom: pic(['#ffd635', '#ffef9e', '#e0a030', '#ff7a1a', '#51e9f4'], [
    '.....0000.......',
    '....011110......',
    '...01221110.....',
    '...01201110.....',
    '004441111100....',
    '044441111100....',
    '.000111113000...',
    '....01111001100.',
    '...011111111110.',
    '..0122111111130.',
    '..0122211111330.',
    '..011221113330..',
    '5..0111333330..5',
    '555500000000.555',
    '..555555555555..',
    '.....55..55.....',
  ]),
  counters: pic(['#3ddc84', '#9ff5c4', '#1f9a58', '#f7f4ea', '#c9cfe6'], [
    '....00000.......',
    '...0444440..5...',
    '..044444400..5..',
    '.0444555000.5.5.',
    '.000044000..5...',
    '....0440.0...5..',
    '....0550........',
    '...000000.......',
    '..02111130......',
    '.0211111130.....',
    '.0214444130.....',
    '.0214004130.....',
    '.0214444130.....',
    '.0211111130.....',
    '.0111111330.....',
    '..00000000......',
  ]),
  recycling: pic(['#2f6df6', '#7ba6ff', '#1b47b0', '#f7f4ea', '#3ddc84', '#a8ffce'], [
    '.....00...00....',
    '....0440.0550...',
    '....0440.0650...',
    '...0444400655000',
    '...044440655500.',
    '.00000000000000.',
    '.02222222222230.',
    '.00000000000000.',
    '..021111111130..',
    '..021141141130..',
    '..021414414130..',
    '..021111111130..',
    '...0211441130...',
    '...0211111130...',
    '...0111113330...',
    '....00000000....',
  ]),
  restock: pic(['#ffffff', '#dfe4f6', '#aab2d6', '#c49a6c'], [
    '....00000000....',
    '..001111111100..',
    '.01111333111120.',
    '.01113444311220.',
    '.01113444311220.',
    '.02111333111220.',
    '.01221111112220.',
    '.01112222222220.',
    '.01111111112200.',
    '.011111111120110',
    '.011111111120120',
    '.011111111120110',
    '.011111111120120',
    '.022111111220110',
    '..00222222000120',
    '....000000..0300',
  ]),
};
/** A chore the household wrote itself: a note on the fridge. */
const OWN_CHORE = pic(['#ffe78a', '#ffd635', '#c99a1a', '#ff4d8f'], [
  '.......00.......',
  '......0440......',
  '......0440......',
  '.00000044000000.',
  '.01111111111120.',
  '.01111111111120.',
  '.01000000000120.',
  '.01111111111120.',
  '.01000000011120.',
  '.01111111111120.',
  '.01000000000120.',
  '.01111111111200.',
  '.01000011112030.',
  '.0111111112030..',
  '.022222222230...',
  '.00000000000....',
]);

export const ChoreArt = ({ common }: { readonly common: string | null }): ReactElement => <Pixels art={(common && CHORE_ART[common]) || OWN_CHORE} />;

// ---- The jars ------------------------------------------------------------------------------------------

/** What is in each: its color, and the edge its light falls on. */
export const JAR_INK: Readonly<Record<rules.Jar, readonly [fill: string, lit: string, shade: string]>> = {
  food: ['#ff7a1a', '#ffb35c', '#c4500a'],
  bills: ['#3ddc84', '#a8ffce', '#1f9a58'],
  fun: ['#ff4d8f', '#ffa6c6', '#c02460'],
};
const DEEP = 20;

/** A jar with what is left of the month in it. `level` is 0 to 1; a jar nobody has set a budget for is empty. */
export function JarArt({ jar, level }: { readonly jar: rules.Jar; readonly level: number }): ReactElement {
  const [fill, lit, shade] = JAR_INK[jar];
  // Any money left shows as at least a row of it, and a full jar is only a jar nobody has spent from.
  const rows = level <= 0 ? 0 : level >= 1 ? DEEP : Math.min(DEEP - 1, Math.max(1, Math.round(level * DEEP)));
  const top = 27 - rows;
  return (
    <svg className="ac-pixels" viewBox="0 0 24 29" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d="M5 0h14v1h1v3h-1v1h1v1h1v1h1v19h-1v1h-1v1H4v-1H3v-1H2V7h1V6h1V5h1V4H4V1h1z" fill={INK} />
      <path d="M5 1h14v3H5z" fill="#c9cfe6" />
      <path d="M5 1h14v1H5z" fill="#fff" />
      <path d="M6 5h12v1h1v1h1v19h-1v1H5v-1H4V7h1V6h1z" fill="#2a3070" />
      {rows > 0 ? (
        <>
          <path d={`M4 ${top}h16v${26 - top}h-1v1H5v-1H4z`} fill={fill} />
          <path d={`M4 ${top}h16v1H4z`} fill={lit} />
          <path d={`M17 ${top + 1}h3v${Math.max(0, 25 - top)}h-3z`} fill={shade} />
        </>
      ) : null}
      <path d="M6 8h2v11H6zM6 21h2v2H6z" fill="#fff" opacity="0.55" />
    </svg>
  );
}

// ---- Dust and shine ------------------------------------------------------------------------------------

const BUNNY = pic(['#a6a5c8', '#d8d4e6', '#77769c'], ['..00...00..', '.0210.0210.', '.0210.0210.', '..0210210..', '.012222110.', '02211111130', '02101110130', '01111111130', '.013111330.', '..0000000..']);
const WEB = pic(['#d8d4e6'], [
  '1111111111111111111',
  '11....1......1.....',
  '1.1...1......1.....',
  '1..1..1.....1......',
  '1...1.1....1.......',
  '1....11...1........',
  '111111111.1........',
  '1....1.1..1........',
  '1...1...11.........',
  '1..1....11.........',
  '1.1...11...........',
  '11.111.............',
  '11.................',
  '1..................',
]);
const SOCK = pic(['#ff4d8f', '#ffa6c6', '#f7f4ea'], ['.0000....', '.03330...', '.01120...', '.011200..', '.0111100.', '.01111120', '..0111110', '...00000.']);
const SPARK = pic(['#ffffff', '#ffe78a'], ['....1....', '....1....', '....2....', '...222...', '112222211', '...222...', '....2....', '....1....', '....1....']);

/** Where each step of dust adds to the floor, in tiles: along the edges, where a broom misses. */
const DUST: readonly (readonly (readonly [x: number, y: number])[])[] = [
  [[6.9, 1.2], [0.4, 5.8]],
  [[2.3, 6.9], [7.3, 4.6]],
  [[4.9, 5.7], [0.3, 3.3]],
];
const SHINE: readonly (readonly [x: number, y: number, z: number])[] = [[1, 7.2, 4], [7.2, 1.4, 40], [7.4, 6.6, 2], [0, 4.6, 58], [4.2, 0, 60], [3.6, 7.4, 30]];

/** Dust where chores slipped, or the shine of a whole week, over the shared room's floor and walls. */
export function RoomState({ dust, shine }: { readonly dust: rules.Dust; readonly shine: boolean }): ReactElement | null {
  if (shine) {
    return (
      <>
        {SHINE.map(([x, y, z], i) => {
          const at = project(x, y, z);
          return (
            <span key={`${x}:${y}`} className="hh-spark" style={{ left: at.x - 5, top: at.y - 5, animationDelay: `${i * 0.4}s` }}>
              <Pixels art={SPARK} />
            </span>
          );
        })}
      </>
    );
  }
  if (dust === 0) return null;
  const corner = project(0, 0, roomRules.WALL_ROWS * roomRules.TILE);
  const sock = project(2.6, 4.4);
  return (
    <>
      {DUST.slice(0, dust).flat().map(([x, y]) => {
        const at = project(x, y);
        return (
          <span key={`${x}:${y}`} className="hh-bunny" style={{ left: at.x - 5, top: at.y - 4 }}>
            <Pixels art={BUNNY} />
          </span>
        );
      })}
      {dust > 1 ? (
        <span className="hh-web" style={{ left: corner.x, top: corner.y }}>
          <Pixels art={WEB} />
        </span>
      ) : null}
      {dust > 2 ? (
        <span className="hh-sock" style={{ left: sock.x, top: sock.y }}>
          <Pixels art={SOCK} />
        </span>
      ) : null}
    </>
  );
}
