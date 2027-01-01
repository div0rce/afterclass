// apps/web — link previews (the card a message app shows under a shared link) and their shared parts.
// Drawn by next/og (Satori + Resvg), which only draws flexbox and only uses the fonts handed to it:
// the two faces below are Latin subsets of the site's own Dela Gothic One and Figtree, bundled here
// so a preview never falls back to a default face. A card is read at about 300px wide in a chat
// bubble, so every word on one is big.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReactElement, ReactNode } from 'react';
import { ImageResponse } from 'next/og';
import { rejectName } from '@quad/config';
import { RIVAL_CELLS, WORDMARK_CELLS, busDoors, fatStack, campfire, fryThief, peeker, pineTree } from '@/platform/covers';
import { gridPng } from './canvas-art';
import { DailyScene } from '@/platform/daily-art';
import { identicon } from './mark';
import { house } from '@quad/core';
import { PICTURE } from '@/platform/club-art';
import { HouseFront } from '@/platform/house-art';
import { BracketTree, blankField } from '@/platform/bracket-art';
import { heartHalves } from '@/platform/valentine-art';
import { ROOMS } from '@/platform/rooms';

export const CARD = { width: 1200, height: 630 } as const;

const NIGHT = '#0b0e24';
const PAPER = '#f7f4ea';
const INK = '#0b0d1c';
const TICKET = '#ffd635';
const QUAD_RED = '#cc0033';
const QUAD_SHADOW = '#850021';

// Read once per process. Literal paths, so the build traces exactly these files into its output.
const assets = Promise.all([
  readFile(join(process.cwd(), 'src/og/assets/dela-gothic-one-latin.ttf')),
  readFile(join(process.cwd(), 'src/og/assets/figtree-800-latin.ttf')),
  readFile(join(process.cwd(), 'public/mail/shelf.png')),
  readFile(join(process.cwd(), 'public/blackout/card.png')),
]);

export async function fonts() {
  const [display, text] = await assets;
  return [
    { name: 'Dela Gothic One', data: display, weight: 400 as const, style: 'normal' as const },
    { name: 'Figtree', data: text, weight: 800 as const, style: 'normal' as const },
  ];
}

async function shelfDataUrl(): Promise<string> {
  return `data:image/png;base64,${(await assets)[2].toString('base64')}`;
}

/** A card as a PNG response. Five minutes in any cache: a preview is not worth a render per view. */
export async function cardResponse(card: ReactElement, size: { width: number; height: number } = CARD): Promise<ImageResponse> {
  return new ImageResponse(card, { ...size, fonts: await fonts(), headers: { 'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600' } });
}

const display = { fontFamily: 'Dela Gothic One' } as const;
const text = { fontFamily: 'Figtree', fontWeight: 800 } as const;

/** Confetti pixels like the email shelf's, kept to the side margins so they never touch a word. */
const SPARKS: readonly (readonly [x: number, y: number, color: string])[] = [
  [28, 36, '#ff4d8f'], [52, 36, '#2743ff'], [12, 120, TICKET], [16, 208, '#a8ff24'],
  [1124, 28, '#3ddc84'], [1148, 52, '#51e9f4'], [1166, 196, '#ff4d8f'], [1124, 230, '#ff4500'],
];

function Sparks({ size = 24, count = SPARKS.length }: { readonly size?: number; readonly count?: number }) {
  // Their own full-card layer: Satori offsets an absolute child of a centering flex box.
  return (
    <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: CARD.width, height: CARD.height }}>
      {SPARKS.slice(0, count).map(([x, y, color]) => (
        <div key={`${x}-${y}`} style={{ position: 'absolute', left: x, top: y, width: size, height: size, background: color }} />
      ))}
    </div>
  );
}

function Wordmark({ size }: { readonly size: number }) {
  return <div style={{ ...display, fontSize: size, color: PAPER, letterSpacing: -2, lineHeight: 1 }}>AFTERCLASS</div>;
}

function Sticker({ children, color = TICKET, rotate = -3, size = 46 }: { readonly children: ReactNode; readonly color?: string; readonly rotate?: number; readonly size?: number }) {
  return (
    <div
      style={{
        ...text,
        display: 'flex',
        fontSize: size,
        color: INK,
        background: color,
        border: `4px solid ${INK}`,
        borderRadius: 999,
        padding: '8px 34px 12px',
        boxShadow: `6px 8px 0 #04050f`,
        transform: `rotate(${rotate}deg)`,
      }}
    >
      {children}
    </div>
  );
}

/** 0 before `from`, 1 after `to`, and easing out between: fast off the mark, settling at the end. */
function eased(at: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return 1 - (1 - t) ** 3;
}

/**
 * Afterclass's home card (and, with a headline above the wordmark, the invite card). `at` is a moment
 * of the clip a message app plays in place of the still (0 to 1, see og/clip.ts): the shelf comes up,
 * the wordmark drops in, the sticker is slapped on and the confetti lands. At 1, the default, nothing
 * is moved, so the clip ends on exactly the still card.
 */
export async function homeCard({ invited = false, at = 1 }: { readonly invited?: boolean; readonly at?: number } = {}): Promise<ReactElement> {
  const still = at >= 1;
  const shelf = still ? 0 : Math.round((1 - eased(at, 0, 0.42)) * 380);
  const drop = still ? 0 : Math.round((1 - eased(at, 0.1, 0.5)) * -260);
  const slap = eased(at, 0.46, 0.64);
  const sparks = still ? SPARKS.length : Math.floor(eased(at, 0.5, 0.92) * SPARKS.length);
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', background: NIGHT, position: 'relative' }}>
      {/* The shelf from the emails: the season's covers, behind the words. Its lower edge runs off the card. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={await shelfDataUrl()} width={1200} height={460} alt="" style={{ position: 'absolute', left: 0, top: (invited ? 318 : 288) + shelf }} />
      <Sparks count={sparks} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: (invited ? 30 : 58) + drop }}>
        {invited ? (
          <div style={{ ...text, fontSize: 52, color: TICKET, marginBottom: 4 }}>You&apos;re invited to</div>
        ) : null}
        <Wordmark size={invited ? 108 : 124} />
        <div style={{ display: 'flex', marginTop: invited ? 18 : 30, opacity: still || slap > 0 ? 1 : 0 }}>
          <Sticker rotate={still ? -3 : -3 - (1 - slap) * 14}>New game every week.</Sticker>
        </div>
      </div>
    </div>
  );
}

/** The daily game's link preview: its name over the crowd, on its own green. */
export function dailyCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#7cf29a', position: 'relative' }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 30 }}>
        <DailyScene width={1200} height={600} />
      </div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 56, top: 28, fontSize: 160, lineHeight: 1, letterSpacing: -6, color: INK }}>DAILY</div>
      <div style={{ ...display, display: 'flex', position: 'absolute', right: 56, top: 56, padding: '12px 22px 16px', borderRadius: 14, fontSize: 32, lineHeight: 1, color: '#fff', background: INK }}>AFTERCLASS</div>
    </div>
  );
}

/** The Hunt's street: four plinths, three found (each pin in a colour of its own) and one still out there. */
const HUNT_PINS: ReadonlyArray<string | null> = ['#ffd635', '#ff4d8f', '#f7f4ea', null];
const HUNT = '#19c2a0';
const HUNT_SHADE = '#0d6e5c';

/** The Hunt's link preview: its name over a street of plinths, on its own green. */
export function huntCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: HUNT, position: 'relative' }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 452, width: 1200, height: 14, opacity: 0.25, backgroundImage: `repeating-linear-gradient(90deg, ${INK} 0 64px, transparent 64px 112px)` }} />
      {HUNT_PINS.map((color, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'absolute', left: 64 + i * 278, top: 300, width: 228, height: 228, borderRadius: 40, background: INK, boxShadow: `18px 18px 0 ${HUNT_SHADE}` }}>
          <div style={{ display: 'flex', width: 96, height: 96, borderRadius: 16, transform: 'rotate(45deg)', background: color ?? '#2b2f4a' }} />
        </div>
      ))}
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 56, top: 40, fontSize: 168, lineHeight: 1, letterSpacing: -6, color: INK }}>THE HUNT</div>
      <div style={{ ...display, display: 'flex', position: 'absolute', right: 56, top: 232, padding: '12px 22px 16px', borderRadius: 14, fontSize: 32, lineHeight: 1, color: '#fff', background: INK }}>AFTERCLASS</div>
    </div>
  );
}

/** A field of 32 with its first two rounds played out, top side through: the picture on the bracket's card. */
const SAMPLE = (() => {
  const field = blankField(32);
  const winners = new Map<string, string | null>();
  const matchups = field.matchups.map((m) => {
    const a = m.round === 1 ? m.a : (winners.get(`${m.round - 1}:${m.slot * 2}`) ?? null);
    const b = m.round === 1 ? m.b : (winners.get(`${m.round - 1}:${m.slot * 2 + 1}`) ?? null);
    const winner = m.round <= 2 ? ((m.slot + m.round) % 3 === 0 ? b : a) : null;
    winners.set(`${m.round}:${m.slot}`, winner);
    return { ...m, a, b, winner };
  });
  return { entries: field.entries, matchups };
})();

/** The bracket's link preview: its name over the field drawn as a tree, on its own gold. */
export function bracketCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: TICKET, position: 'relative' }}>
      <div style={{ display: 'flex', position: 'absolute', left: 220, top: 160 }}>
        <BracketTree entries={SAMPLE.entries} matchups={SAMPLE.matchups} width={760} height={456} />
      </div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 56, top: 28, fontSize: 120, lineHeight: 1, letterSpacing: -5, color: INK }}>THE BRACKET</div>
    </div>
  );
}

/** Blackout's link preview: its name over a hall at night with some windows on. The picture is the same whoever has shown up, so it claims no count. */
export async function blackoutCard(): Promise<ReactElement> {
  const hall = `data:image/png;base64,${(await assets)[3].toString('base64')}`;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: 'linear-gradient(#05060f, #0d1128 62%, #141a38)', position: 'relative' }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={hall} alt="" width={1200} height={630} style={{ position: 'absolute', left: 0, top: 0 }} />
      <div style={{ ...display, display: 'flex', flexDirection: 'column', position: 'absolute', left: 48, top: 40, fontSize: 140, lineHeight: 0.95, letterSpacing: -6, color: ROOMS.blackout.color }}>
        <div>BLACK</div>
        <div>OUT</div>
      </div>
    </div>
  );
}

/** Squirrels' link preview: its name over the squirrel with the fries, on the mown lawn. */
export function squirrelsCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#5cb646', position: 'relative' }}>
      {[0, 210, 420].map((top) => (
        <div key={top} style={{ display: 'flex', position: 'absolute', left: 0, top, width: 1200, height: 105, background: '#6cc552' }} />
      ))}
      <svg width={455} height={507} viewBox="22 100 280 312" style={{ position: 'absolute', left: 372, top: 148 }}>
        {fryThief()}
      </svg>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 50, top: 18, fontSize: 145, lineHeight: 1, letterSpacing: -4, color: INK }}>SQUIRRELS</div>
    </div>
  );
}

/** Eyes Down's link preview: its name, and somebody looking over the top of their paper at yours. */
export function examCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: ROOMS.exam.color, position: 'relative' }}>
      <svg width={520} height={500} viewBox="30 92 240 230.8" style={{ position: 'absolute', left: 640, top: 130 }}>
        {peeker()}
        <path d="M34 290H266V420H34Z" fill={PAPER} stroke={INK} strokeWidth="6" strokeLinejoin="round" />
        {[74, 98, 122, 172, 196, 220].map((x) => (
          <rect key={x} x={x} y="272" width="22" height="40" rx="11" fill="#e3ad7f" stroke={INK} strokeWidth="5" />
        ))}
      </svg>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 52, top: 150, fontSize: 162, lineHeight: 1, letterSpacing: -6, color: INK }}>EYES</div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 52, top: 318, fontSize: 142, lineHeight: 1, letterSpacing: -6, color: INK }}>DOWN</div>
    </div>
  );
}

/** Fat Sandwich's link preview: its name beside a sandwich taller than it should be. */
export function sandwichCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: ROOMS.sandwich.color, position: 'relative' }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 540, width: 1200, height: 90, background: '#c33b3f', borderTop: '14px solid #e8eefc' }} />
      <svg width={480} height={630} viewBox="30 10 240 315" style={{ position: 'absolute', left: 690, top: -60 }}>
        {fatStack()}
      </svg>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 52, top: 130, fontSize: 190, lineHeight: 1, letterSpacing: -7, color: INK }}>FAT</div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 52, top: 322, fontSize: 122, lineHeight: 1, letterSpacing: -5, color: INK }}>SANDWICH</div>
    </div>
  );
}

/** Last Bus's link preview: its name on the sign, and somebody in the doors. */
export function busCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#d8402c', position: 'relative' }}>
      <svg width={600} height={600} viewBox="-20 108 340 314" preserveAspectRatio="xMidYMin slice" style={{ position: 'absolute', left: 300, top: 214 }}>
        {busDoors()}
      </svg>
      <div style={{ display: 'flex', position: 'absolute', left: 50, top: 36, width: 1100, height: 180, alignItems: 'center', justifyContent: 'center', borderRadius: 24, background: '#06070f' }}>
        <div style={{ ...display, display: 'flex', fontSize: 150, lineHeight: 1, letterSpacing: -4, color: ROOMS.bus.color }}>LAST BUS</div>
      </div>
    </div>
  );
}

/** Common Ground's link preview: its name over two fires in one wood, one of them nearly out. */
export function groundCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#1c3350', position: 'relative' }}>
      <svg width={1200} height={630} viewBox="0 0 1200 630" style={{ position: 'absolute', left: 0, top: 0 }}>
        {[560, 690, 800, 920, 1010].map((x, i) => pineTree(x, 470 + (i % 2) * 14, x < 790 ? 0.8 : 1.05 + (i % 3) * 0.12, '#234a55'))}
        {pineTree(440, 500, 0.95, '#2b6b4a')}
        {pineTree(1130, 500, 1.4, '#2b6b4a')}
        <path d="M0 460C300 424 900 424 1200 460V630H0Z" fill="#2f5d46" />
        <path d="M0 570C300 528 900 528 1200 564V630H0Z" fill="#6b5340" />
        {campfire(930, 500, 0.72, 0.6)}
        {campfire(640, 556, 1.5)}
      </svg>
      <div style={{ ...display, display: 'flex', flexDirection: 'column', position: 'absolute', left: 48, top: 40, fontSize: 132, lineHeight: 0.95, letterSpacing: -5, color: PAPER }}>
        <div>COMMON</div>
        <div>GROUND</div>
      </div>
    </div>
  );
}

/** Not on the List's link preview: a house party at night, and its name on the lawn. */
export function listCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#16204a', position: 'relative' }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 440, width: 1200, height: 190, background: '#2c6b45' }} />
      <div style={{ display: 'flex', position: 'absolute', left: 290, top: 158 }}>{HouseFront({ id: house.HOUSES[0]!.id, width: 620 })}</div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 52, top: 30, fontSize: 103, lineHeight: 1, letterSpacing: -4, color: ROOMS.list.color }}>NOT ON THE LIST</div>
    </div>
  );
}

/** What's on's link preview: its name over a row of event posters. No club and no event: those are a campus's. */
export function whatsOnCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: ROOMS['whats-on'].color, position: 'relative' }}>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 52, top: 40, fontSize: 148, lineHeight: 1, letterSpacing: -6, color: INK }}>WHAT’S ON</div>
      {(['food', 'music', 'sport', 'film'] as const).map((id, i) => (
        <div key={id} style={{ display: 'flex', position: 'absolute', left: 52 + i * 280, top: 250, width: 256, height: 256, borderRadius: 28, border: `8px solid ${INK}`, background: PICTURE[id].color, transform: `rotate(${[-4, 3, -2, 5][i]}deg)`, alignItems: 'center', justifyContent: 'center' }}>
          <svg width={220} height={213} viewBox="0 0 120 116">{PICTURE[id].art}</svg>
        </div>
      ))}
    </div>
  );
}

/** Valentine's link preview: its name over the heart in two halves, on the room's pink. */
export function valentineCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: ROOMS.valentine.color, position: 'relative' }}>
      <svg width={567} height={432} viewBox="0 0 252 192" style={{ position: 'absolute', left: 319, top: 186 }}>
        <g transform="translate(8 8)">{heartHalves('heart', { lettered: false })}</g>
      </svg>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 695, top: 294, fontSize: 150, lineHeight: 1, color: INK, transform: 'rotate(7deg)' }}>?</div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 56, top: 26, fontSize: 147, lineHeight: 1, letterSpacing: -6, color: INK }}>VALENTINE</div>
    </div>
  );
}

/** The reel on the feed's card: three cards mid-swipe, each lit in the color of a game, standing on its ink counter. */
const REEL: ReadonlyArray<{ readonly left: number; readonly top: number; readonly turn: number; readonly color: string }> = [
  { left: 560, top: 150, turn: -7, color: '#ff9d4d' },
  { left: 760, top: 96, turn: 4, color: '#ff5c5c' },
  { left: 668, top: 70, turn: -1, color: '#7cf29a' },
];

/** The feed's link preview: its name beside a reel of cards, on the night the site is set in. */
export function feedCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#2a3070', position: 'relative' }}>
      {REEL.map((card) => (
        <div
          key={card.color}
          style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', position: 'absolute', left: card.left, top: card.top, width: 300, height: 480, borderRadius: 28, border: `8px solid ${INK}`, background: card.color, boxShadow: `14px 14px 0 ${INK}`, transform: `rotate(${card.turn}deg)`, overflow: 'hidden' }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', height: 150, padding: 24, background: INK }}>
            <div style={{ display: 'flex', width: 200, height: 22, borderRadius: 8, background: '#f7f4ea' }} />
            <div style={{ display: 'flex', width: 120, height: 44, marginTop: 20, borderRadius: 12, background: card.color }} />
          </div>
        </div>
      ))}
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 56, top: 190, fontSize: 200, lineHeight: 1, letterSpacing: -8, color: '#f7f4ea' }}>FEED</div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 60, top: 56, padding: '12px 22px 16px', borderRadius: 14, fontSize: 32, lineHeight: 1, color: INK, background: '#f7f4ea' }}>AFTERCLASS</div>
    </div>
  );
}

/** Quad's pixel lettering, white with its dark-red drop, at `cell` px per pixel. */
function QuadWordmark({ cell }: { readonly cell: number }) {
  const drop = Math.round(cell * 0.4);
  return (
    <div style={{ display: 'flex', position: 'relative', width: 23 * cell + drop, height: 5 * cell + drop }}>
      {[QUAD_SHADOW, '#fff'].map((color, layer) =>
        WORDMARK_CELLS.map(([c, r]) => (
          <div key={`${layer}-${c}-${r}`} style={{ position: 'absolute', left: c * cell + (layer ? 0 : drop), top: r * cell + (layer ? 0 : drop), width: cell, height: cell, background: color }} />
        )),
      )}
    </div>
  );
}

const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];

/** Quad's stand-in canvas: a pixel heart and a few rival pixels on a blank canvas. */
export function quadCoverPng(px: number): Buffer {
  const side = 15;
  const grid = new Array<string>(side * side).fill('#f4f4f4');
  HEART.forEach((line, y) => [...line].forEach((ch, x) => ch === '#' && (grid[(y + 4) * side + x + 4] = QUAD_RED)));
  for (const [c, r, color] of RIVAL_CELLS) if (r < side && c < side) grid[r * side + c] = color;
  return gridPng(grid, side, px);
}

/** The canvas frame's side on Quad's card, in px. */
export const QUAD_FRAME = 440;
const FRAME = QUAD_FRAME;
const GRID_LINES = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><path d="${[
    ...Array.from({ length: 30 }, (_, i) => `M${(i + 1) * 40} 0V630`),
    ...Array.from({ length: 15 }, (_, i) => `M0 ${(i + 1) * 40 + 15}H1200`),
  ].join('')}" stroke="#b8002e" stroke-width="2"/></svg>`,
)}`;

/**
 * Quad's card: its lettering and line on the red field, and the canvas in a frame. `canvas` is a PNG
 * data URL of the live canvas, or null to show the cover instead.
 */
export function quadCard({ canvas }: { readonly canvas: string | null }): ReactElement {
  const art = canvas ?? `data:image/png;base64,${quadCoverPng(FRAME).toString('base64')}`;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', background: QUAD_RED, position: 'relative' }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={GRID_LINES} width={1200} height={630} alt="" style={{ position: 'absolute', left: 0, top: 0 }} />
      <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 64, width: 560 }}>
        <QuadWordmark cell={22} />
        <div style={{ ...display, display: 'flex', flexDirection: 'column', fontSize: 64, color: '#fff', lineHeight: 1.08, marginTop: 40, letterSpacing: -1 }}>
          <span>One campus.</span>
          <span>One canvas.</span>
        </div>
        <div style={{ display: 'flex', marginTop: 36 }}>
          <Sticker size={34} rotate={-2}>
            {canvas ? 'Live now · add your pixel' : 'Add your pixel'}
          </Sticker>
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          right: 70,
          top: (630 - FRAME) / 2 - 12,
          border: `10px solid ${INK}`,
          boxShadow: `14px 16px 0 ${QUAD_SHADOW}`,
          transform: 'rotate(2.5deg)',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
        <img src={art} width={FRAME} height={FRAME} alt="" />
      </div>
      <div style={{ ...text, position: 'absolute', right: 64, bottom: 22, fontSize: 30, color: '#ffd0db', display: 'flex' }}>an Afterclass game</div>
    </div>
  );
}

/**
 * The site icon at `px`: Afterclass's "A" on the night, or on a game host Quad's pixel Q on its red
 * field (the same Q as the cover). `rounded` for a browser tab; the Apple icon is square because iOS
 * rounds it itself. Both stay legible at 16px.
 */
export function siteIcon({ quad, px, rounded, inset = 0 }: { readonly quad: boolean; readonly px: number; readonly rounded: boolean; readonly inset?: number }): ReactElement {
  const radius = rounded ? Math.round(px * 0.22) : 0;
  // `inset` keeps the mark inside the middle of the square (a maskable icon's safe zone); the field still fills it.
  const edge = Math.round(px * inset);
  const mark = px - 2 * edge;
  if (quad) {
    const cell = Math.floor((mark * 0.74) / 5);
    // The drop shadow is noise at tab size, so only the big icons get it.
    const drop = px >= 96 ? Math.round(cell * 0.3) : 0;
    const start = edge + Math.floor((mark - 5 * cell - drop) / 2);
    const q = WORDMARK_CELLS.filter(([c]) => c < 5);
    return (
      <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: QUAD_RED, borderRadius: radius }}>
        {[QUAD_SHADOW, '#fff'].map((color, layer) =>
          q.map(([c, r]) => (
            <div key={`${layer}-${c}-${r}`} style={{ position: 'absolute', left: start + c * cell + (layer ? 0 : drop), top: start + r * cell + (layer ? 0 : drop), width: cell, height: cell, background: color }} />
          )),
        )}
      </div>
    );
  }
  const spark = Math.max(3, Math.round(mark * 0.16));
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', background: NIGHT, borderRadius: radius }}>
      <div style={{ ...display, display: 'flex', fontSize: mark * 0.8, lineHeight: 1, color: PAPER, marginBottom: Math.round(mark * 0.14) }}>A</div>
      <div style={{ position: 'absolute', right: edge + Math.round(mark * 0.1), top: edge + Math.round(mark * 0.1), width: spark, height: spark, background: TICKET }} />
    </div>
  );
}

/** A school's card: Afterclass at the school, and the covers. */
export async function schoolCard({ name }: { readonly name: string }): Promise<ReactElement> {
  const size = name.length <= 14 ? 104 : name.length <= 24 ? 84 : name.length <= 40 ? 66 : 54;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', background: NIGHT, position: 'relative' }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={await shelfDataUrl()} width={1200} height={460} alt="" style={{ position: 'absolute', left: 0, top: 380 }} />
      <Sparks />
      {/* The words sit in the middle of the space above the covers, whatever the name's length. */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 384, width: 1040 }}>
        <Wordmark size={84} />
        <div style={{ ...text, fontSize: 44, color: TICKET, marginTop: 6 }}>at</div>
        <div style={{ ...display, display: 'flex', fontSize: size, color: PAPER, textAlign: 'center', justifyContent: 'center', lineHeight: 1.08, marginTop: 6 }}>
          {name}
        </div>
      </div>
    </div>
  );
}

/** A finished ambassador term as a printable image (US Letter, landscape). Every number is the API's. */
export const CERTIFICATE = { width: 1650, height: 1275 } as const;

const CORNERS: readonly (readonly [x: number, y: number, color: string])[] = [
  [40, 40, '#ff4d8f'], [74, 40, '#2743ff'], [40, 74, TICKET], [1424, 40, '#3ddc84'], [1458, 40, '#51e9f4'], [1458, 74, '#ff4500'],
];

export function certificateCard(c: {
  readonly name: string;
  readonly termName: string;
  readonly university: string;
  readonly from: string;
  readonly to: string;
  readonly numbers: { readonly opens: number; readonly signups: number; readonly played: number };
}): ReactElement {
  const n = (x: number): string => x.toLocaleString('en-US');
  const day = (d: string): string => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const nameSize = c.name.length <= 16 ? 112 : c.name.length <= 26 ? 84 : 64;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: NIGHT, padding: 48 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', background: PAPER, border: `10px solid ${INK}`, borderRadius: 36, padding: '64px 80px', position: 'relative' }}>
        {CORNERS.map(([x, y, color]) => (
          <div key={`${x}-${y}`} style={{ position: 'absolute', left: x, top: y, width: 26, height: 26, background: color }} />
        ))}
        <div style={{ ...display, fontSize: 64, color: INK, letterSpacing: -2 }}>AFTERCLASS</div>
        <div style={{ ...text, fontSize: 40, color: INK, marginTop: 28 }}>This certifies that</div>
        <div style={{ ...display, display: 'flex', fontSize: nameSize, color: INK, marginTop: 12, lineHeight: 1.05, textAlign: 'center' }}>{c.name}</div>
        <div style={{ display: 'flex', marginTop: 30 }}>
          <Sticker color="#3ddc84" size={50}>
            Campus Ambassador
          </Sticker>
        </div>
        <div style={{ ...text, fontSize: 38, color: INK, marginTop: 34, textAlign: 'center' }}>{`${c.university} · ${c.termName} · ${day(c.from)} to ${day(c.to)}`}</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', marginTop: 44 }}>
          <div style={{ ...display, fontSize: 150, color: QUAD_RED, lineHeight: 1 }}>{n(c.numbers.played)}</div>
          <div style={{ ...text, fontSize: 52, color: INK, marginLeft: 24, marginBottom: 18 }}>{c.numbers.played === 1 ? 'student brought in who played' : 'students brought in who played'}</div>
        </div>
        <div style={{ ...text, fontSize: 34, color: '#4a4f80', marginTop: 22 }}>
          {`${n(c.numbers.signups)} signed up through their link · opened ${n(c.numbers.opens)} ${c.numbers.opens === 1 ? 'time' : 'times'}`}
        </div>
      </div>
    </div>
  );
}

// ---- Cards for the links players paste to each other: a profile, a room, a crew, a match, the drops.
// Each is drawn from the link alone (a username is already in its address) and never asks the API, so
// a card shows nothing its link does not already say, and a private room or profile gives nothing away.

/** Ink that reads on a field of this color: the night's ink on a bright one, paper on a deep one. */
function inkFor(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? INK : PAPER;
}

/** The corner chip that says whose card this is, in the ink of the field it sits on. */
function Chip({ on, style }: { readonly on: string; readonly style: { readonly left?: number; readonly right?: number; readonly top?: number; readonly bottom?: number } }) {
  const ink = inkFor(on);
  return (
    <div style={{ ...display, display: 'flex', position: 'absolute', ...style, padding: '12px 22px 16px', borderRadius: 14, fontSize: 32, lineHeight: 1, color: on, background: ink }}>AFTERCLASS</div>
  );
}

/** A username as it is typed after the @; anything that is not one draws as nothing. A longer one is refused, never cut: cut, it would be another player's.
 * A name no account may take (`rejectName`: staff names, blocked words) is not one: a card for it would vouch for a fake. */
export function cardHandle(raw: string): string {
  return /^[A-Za-z0-9_.-]{1,24}$/.test(raw) && rejectName(raw) === null ? raw : '';
}

/** A player's mark (the 5x5 pattern every username makes) at `cell` px a pixel, on its ink tile. */
function Mark({ handle, cell, turn = -3 }: { readonly handle: string; readonly cell: number; readonly turn?: number }) {
  const mark = identicon(handle);
  const color = mark.palette[0] ?? PAPER;
  const pad = Math.round(cell * 0.7);
  return (
    <div style={{ display: 'flex', position: 'relative', width: 5 * cell + 2 * pad, height: 5 * cell + 2 * pad, borderRadius: Math.round(cell * 0.6), background: INK, boxShadow: `${Math.round(cell * 0.22)}px ${Math.round(cell * 0.26)}px 0 rgba(4,5,15,0.55)`, transform: `rotate(${turn}deg)` }}>
      {mark.rows.flatMap((row, y) => [...row].map((ch, x) => (ch === '.' ? null : <div key={`${x}-${y}`} style={{ position: 'absolute', left: pad + x * cell, top: pad + y * cell, width: cell + 1, height: cell + 1, background: color }} />)))}
    </div>
  );
}

/** A profile's card: the player's mark, big, and the username the link already carries. */
export function profileCard({ handle }: { readonly handle: string }): ReactElement {
  const field = identicon(handle).palette[0] ?? TICKET;
  const ink = inkFor(field);
  const name = `@${handle}`;
  // The longest username allowed in the widest letters still fits: it breaks onto a second line.
  const size = name.length <= 9 ? 104 : name.length <= 13 ? 76 : name.length <= 18 ? 56 : 46;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', background: field, position: 'relative' }}>
      <div style={{ display: 'flex', marginLeft: 76 }}>
        <Mark handle={handle} cell={66} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 64, width: 610 }}>
        <div style={{ ...display, display: 'flex', fontSize: size, lineHeight: 1.05, letterSpacing: -2, color: ink, wordBreak: 'break-all' }}>{name}</div>
        <div style={{ display: 'flex', marginTop: 30 }}>
          <Sticker size={38} rotate={-2} color={ink === INK ? PAPER : TICKET}>Plays here.</Sticker>
        </div>
      </div>
      <Chip on={field} style={{ right: 48, bottom: 40 }} />
    </div>
  );
}

const DOOR = '#19c2a0';
const DOOR_SHADE = '#0d6e5c';
const HALL = '#1b2052';

/** A room's card: its door in the hall, the owner's mark on the plate, light under the door. Never the room itself. */
export function roomCard({ handle }: { readonly handle: string }): ReactElement {
  // A long username is cut on the sticker; the mark on the door is still its own.
  const name = handle.length > 12 ? `@${handle.slice(0, 11)}…` : `@${handle}`;
  const size = name.length <= 10 ? 60 : 38;
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: HALL, position: 'relative' }}>
      {/* The hall: a skirting board and the floor it stands on. */}
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 548, width: 1200, height: 82, background: '#0b0e24' }} />
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 520, width: 1200, height: 28, background: '#2a3070' }} />
      {/* Light from inside, on the floor. */}
      <div style={{ display: 'flex', position: 'absolute', left: 96, top: 548, width: 372, height: 40, background: TICKET, opacity: 0.9, transform: 'skewX(-24deg)' }} />
      {/* The frame and the door. */}
      <div style={{ display: 'flex', position: 'absolute', left: 104, top: 54, width: 356, height: 494, background: INK, borderRadius: '18px 18px 0 0' }} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'absolute', left: 122, top: 72, width: 320, height: 470, background: DOOR, borderRadius: '8px 8px 0 0' }}>
        <div style={{ display: 'flex', marginTop: 46 }}>
          <Mark handle={handle} cell={26} turn={0} />
        </div>
        <div style={{ display: 'flex', marginTop: 34, width: 236, height: 196, borderRadius: 10, border: `8px solid ${DOOR_SHADE}` }} />
      </div>
      <div style={{ display: 'flex', position: 'absolute', left: 384, top: 318, width: 34, height: 34, borderRadius: 17, background: TICKET, border: `6px solid ${INK}` }} />
      {/* The mat. */}
      <div style={{ display: 'flex', position: 'absolute', left: 150, top: 560, width: 264, height: 34, borderRadius: 8, background: '#ff4d8f', border: `6px solid ${INK}` }} />
      <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', left: 540, top: 96, width: 650 }}>
        <div style={{ ...display, display: 'flex', flexDirection: 'column', fontSize: 118, lineHeight: 0.98, letterSpacing: -5, color: PAPER }}>
          <span>KNOCK</span>
          <span>KNOCK.</span>
        </div>
        <div style={{ display: 'flex', marginTop: 34 }}>
          <Sticker size={size} rotate={-2}>{`${name}'s room`}</Sticker>
        </div>
      </div>
      <Chip on={HALL} style={{ right: 48, bottom: 30 }} />
    </div>
  );
}

const CREW = '#ff4d8f';
const FLAGS: ReadonlyArray<{ readonly left: number; readonly top: number; readonly color: string; readonly turn: number }> = [
  { left: 690, top: 160, color: TICKET, turn: -5 },
  { left: 835, top: 100, color: PAPER, turn: 2 },
  { left: 985, top: 176, color: '#2743ff', turn: 6 },
];

/** A crew's card: three flags planted on the pink, one for each of the crews that could be yours. */
export function crewCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: CREW, position: 'relative' }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 540, width: 1200, height: 90, background: INK }} />
      {FLAGS.map((flag) => (
        <div key={flag.color} style={{ display: 'flex', position: 'absolute', left: flag.left, top: flag.top, width: 180, height: 420, transform: `rotate(${flag.turn}deg)` }}>
          <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: 18, height: 420, borderRadius: 9, background: INK }} />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'absolute', left: 18, top: 14, width: 144, height: 116, background: flag.color, border: `8px solid ${INK}`, borderRadius: '0 16px 16px 0', boxShadow: `10px 10px 0 rgba(11,13,28,0.35)` }}>
            <div style={{ display: 'flex', width: 52, height: 52, background: INK, transform: 'rotate(45deg)' }} />
          </div>
        </div>
      ))}
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 56, top: 160, fontSize: 168, lineHeight: 1, letterSpacing: -7, color: INK }}>CREW</div>
      <div style={{ display: 'flex', position: 'absolute', left: 64, top: 372 }}>
        <Sticker size={44} rotate={-2}>Got room for one more.</Sticker>
      </div>
      <Chip on={CREW} style={{ left: 60, top: 56 }} />
    </div>
  );
}

const DROP = '#7a4dff';
const TAGS: ReadonlyArray<{ readonly left: number; readonly top: number; readonly color: string; readonly found: boolean }> = [
  { left: 86, top: 300, color: TICKET, found: true },
  { left: 356, top: 340, color: '#ff4d8f', found: true },
  { left: 626, top: 300, color: '#7cf29a', found: true },
  { left: 896, top: 340, color: '#3a2a8a', found: false },
];

/** The drops' card: the season's stickers on the wall, three tapped and one still out there. */
export function dropsCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', background: DROP, position: 'relative' }}>
      {TAGS.map((tag) => (
        <div key={tag.left} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'absolute', left: tag.left, top: tag.top, width: 220, height: 220, borderRadius: 110, background: tag.color, border: `10px ${tag.found ? 'solid' : 'dashed'} ${INK}`, boxShadow: tag.found ? `12px 14px 0 rgba(11,13,28,0.4)` : 'none' }}>
          {/* The tag's rings: where a phone is held. */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 132, height: 132, borderRadius: 66, border: `10px solid ${tag.found ? INK : '#5a45c4'}` }}>
            <div style={{ display: 'flex', width: 52, height: 52, borderRadius: 26, background: tag.found ? INK : '#5a45c4' }} />
          </div>
        </div>
      ))}
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 56, top: 44, fontSize: 150, lineHeight: 1, letterSpacing: -6, color: PAPER }}>DROPS</div>
      <Chip on={DROP} style={{ right: 56, top: 96 }} />
    </div>
  );
}

/** One hand of the match, drawn from rounded blocks: a fist, a flat palm or two fingers. */
function Hand({ throwing, fill }: { readonly throwing: 'rock' | 'paper' | 'scissors'; readonly fill: string }) {
  const finger = (left: number, top: number, height: number, turn = 0) => (
    <div key={`${left}-${top}`} style={{ display: 'flex', position: 'absolute', left, top, width: 38, height, borderRadius: 19, background: fill, border: `7px solid ${INK}`, transform: `rotate(${turn}deg)` }} />
  );
  const fingers =
    throwing === 'rock'
      ? [0, 1, 2, 3].map((i) => finger(22 + i * 36, 78, 70))
      : throwing === 'paper'
        ? [0, 1, 2, 3].map((i) => finger(22 + i * 36, [34, 12, 20, 44][i] ?? 30, 130))
        : [finger(40, 0, 150, -12), finger(96, 0, 150, 12)];
  return (
    <div style={{ display: 'flex', position: 'relative', width: 200, height: 250 }}>
      {fingers}
      <div style={{ display: 'flex', position: 'absolute', left: 14, top: 118, width: 168, height: 124, borderRadius: 36, background: fill, border: `7px solid ${INK}` }} />
      {throwing === 'paper' ? null : <div style={{ display: 'flex', position: 'absolute', left: 0, top: 150, width: 118, height: 46, borderRadius: 23, background: fill, border: `7px solid ${INK}`, transform: 'rotate(-8deg)' }} />}
    </div>
  );
}

const BANDS = [
  { letter: 'R', field: '#2743ff', ink: PAPER, throwing: 'rock' },
  { letter: 'P', field: PAPER, ink: '#2743ff', throwing: 'paper' },
  { letter: 'S', field: '#0a1247', ink: '#ffd400', throwing: 'scissors' },
] as const;

/** Rock Paper Scissors' card: its cover laid on its side, a letter and a hand to each band. The cover carries no other word. */
export function rpsCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: '#2743ff' }}>
      {BANDS.map((band, i) => (
        <div key={band.letter} style={{ display: 'flex', position: 'absolute', left: i * 400, top: 0, width: 400, height: 630, background: band.field }}>
          <div style={{ ...display, display: 'flex', position: 'absolute', left: 34, top: 6, fontSize: 250, lineHeight: 1, color: band.ink }}>{band.letter}</div>
          <div style={{ display: 'flex', position: 'absolute', left: 150, top: 330, transform: `rotate(${[-8, 4, -4][i] ?? 0}deg)` }}>
            <Hand throwing={band.throwing} fill={band.field === PAPER ? TICKET : PAPER} />
          </div>
        </div>
      ))}
    </div>
  );
}
