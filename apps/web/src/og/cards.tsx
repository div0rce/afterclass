// apps/web — link previews (the card a message app shows under a shared link) and their shared parts.
// Drawn by next/og (Satori + Resvg), which only draws flexbox and only uses the fonts handed to it:
// the two faces below are Latin subsets of the site's own Dela Gothic One and Figtree, bundled here
// so a preview never falls back to a default face. A card is read at about 300px wide in a chat
// bubble, so every word on one is big.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReactElement, ReactNode } from 'react';
import { ImageResponse } from 'next/og';
import { RIVAL_CELLS, WORDMARK_CELLS } from '@/platform/covers';
import { gridPng } from './canvas-art';
import { DailyScene } from '@/platform/daily-art';
import { BracketTree, blankField } from '@/platform/bracket-art';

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

function Sparks({ size = 24 }: { readonly size?: number }) {
  // Their own full-card layer: Satori offsets an absolute child of a centering flex box.
  return (
    <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: CARD.width, height: CARD.height }}>
      {SPARKS.map(([x, y, color]) => (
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

/** Afterclass's home card (and, with a headline above the wordmark, the invite card). */
export async function homeCard({ invited = false }: { readonly invited?: boolean } = {}): Promise<ReactElement> {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', background: NIGHT, position: 'relative' }}>
      {/* The shelf from the emails: the season's covers, behind the words. Its lower edge runs off the card. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws <img>, not next/image */}
      <img src={await shelfDataUrl()} width={1200} height={460} alt="" style={{ position: 'absolute', left: 0, top: invited ? 318 : 288 }} />
      <Sparks />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: invited ? 30 : 58 }}>
        {invited ? (
          <div style={{ ...text, fontSize: 52, color: TICKET, marginBottom: 4 }}>You&apos;re invited to</div>
        ) : null}
        <Wordmark size={invited ? 108 : 124} />
        <div style={{ display: 'flex', marginTop: invited ? 18 : 30 }}>
          <Sticker>New game every week.</Sticker>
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
