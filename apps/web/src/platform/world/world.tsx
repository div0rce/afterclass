'use client';
// apps/web — the world round a room (docs/ROOM.md §2b): the hall the player lives in, the block it
// stands on, the sky over the campus as it is now, and the weather coming down in front of it all.
//
// The ground and the building are one drawing (draw.ts), made a square at a time: only the squares near
// what the screen shows are drawn, a few milliseconds at a go, so the room can be moved and tapped the
// whole while. The sky, sun, moon and weather are ordinary elements, and what moves in them moves by
// `transform` alone. Nothing here decides anything, and nothing here can be pressed.
import { memo, useEffect, useId, useMemo, useRef, type CSSProperties, type ReactElement } from 'react';
import type { hall, room as rules } from '@quad/core';
import { LIGHTS, MARGIN, drawing, groundColor, prepare, type Kit, type Scene } from './draw';
import './world.css';

/** The ground meets the sky this many art cells over the room's back corner. */
export const HORIZON = 96;
/** A square of the picture, in art cells. */
export const SQUARE = 256;
/** How far a square runs on under the next: laid edge to edge, a zoom that is no whole number shows a hairline between them. */
const LAP = 4;
/** How long drawing may hold the page at a time. */
const SLICE_MS = 7;

/** What the screen shows, in art cells from the room's back corner. */
export interface Seen {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The squares that cover what is seen, nearest the middle first. None lie wholly over the horizon's trees, where there is only sky. */
export function squaresFor(seen: Seen): ReadonlyArray<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  const top = Math.max(seen.y0, -SQUARE * 4);
  for (let y = Math.floor(top / SQUARE); y * SQUARE < seen.y1; y++) for (let x = Math.floor(seen.x0 / SQUARE); x * SQUARE < seen.x1; x++) out.push([x, y]);
  const mx = (seen.x0 + seen.x1) / 2;
  const my = (seen.y0 + seen.y1) / 2;
  const far = ([x, y]: readonly [number, number]): number => Math.hypot((x + 0.5) * SQUARE - mx, (y + 0.5) * SQUARE - my);
  return out.sort((a, b) => far(a) - far(b));
}

interface Drawing {
  readonly kit: Kit;
  readonly layer: HTMLDivElement;
  readonly done: Set<string>;
}

function draws(d: Drawing, square: readonly [number, number]): Generator<void, void, void> {
  const [x, y] = square;
  const size = SQUARE + MARGIN * 2;
  const left = x * SQUARE - MARGIN;
  const top = y * SQUARE - MARGIN;
  return (function* paint() {
    const picture = yield* drawing(d.kit, { w: size, h: size, ox: -left, oy: -top, horizon: -HORIZON - top });
    const canvas = document.createElement('canvas');
    canvas.width = SQUARE + LAP;
    canvas.height = SQUARE + LAP;
    canvas.style.left = `${x * SQUARE}px`;
    canvas.style.top = `${y * SQUARE}px`;
    const to = canvas.getContext('2d');
    if (to) to.putImageData(new ImageData(picture.data, size, size), -MARGIN, -MARGIN, MARGIN, MARGIN, SQUARE + LAP, SQUARE + LAP);
    d.layer.append(canvas);
  })();
}

interface GroundProps {
  readonly scene: Scene;
  readonly seen: Seen;
}

/** The hall and its block. A new scene is drawn on a sheet of its own and takes the old one's place when what is seen of it is done. */
const Ground = memo(function Ground({ scene, seen }: GroundProps): ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  const now = useRef<{ scene: Scene; drawing: Drawing } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    let timer = 0;
    let work: Generator<void, void, void> | null = null;
    let key = '';
    const wanted = squaresFor(seen);
    const step = (): void => {
      if (now.current?.scene !== scene) {
        const layer = document.createElement('div');
        layer.className = 'hs-sheet';
        el.append(layer);
        now.current = { scene, drawing: { kit: prepare(scene), layer, done: new Set() } };
      }
      const { drawing: d } = now.current;
      const until = performance.now() + SLICE_MS;
      while (performance.now() < until) {
        if (!work) {
          const next = wanted.find(([x, y]) => !d.done.has(`${x}:${y}`));
          if (!next) {
            // All that shows is drawn: the sheet before this one can go.
            for (const old of [...el.children]) if (old !== d.layer) old.remove();
            el.dataset['drawn'] = '';
            return;
          }
          key = `${next[0]}:${next[1]}`;
          work = draws(d, next);
        }
        if (work.next().done) {
          d.done.add(key);
          work = null;
        }
      }
      timer = window.setTimeout(step, 0);
    };
    if (now.current?.scene !== scene || wanted.some(([x, y]) => !now.current?.drawing.done.has(`${x}:${y}`))) {
      delete el.dataset['drawn'];
      timer = window.setTimeout(step, 0);
    }
    return () => window.clearTimeout(timer);
  }, [scene, seen]);

  return <div className="hs-ground" ref={box} />;
});

// ---- the sky -----------------------------------------------------------------------------------------

/** Where a body stands on its way across, in art cells from the middle of what is seen: up from the left, over, and down to the right, `span` across. */
export function skySpot(at: number, span: number): { readonly x: number; readonly y: number } {
  return { x: Math.round((at - 0.5) * span), y: Math.round(-HORIZON - 14 - Math.sin(at * Math.PI) * 46) };
}

/** The lit part of the moon, a row at a time, on a disc `r` cells in radius: for `phase` 0 (new) to 0.5 (full) and round to 1. */
export function moonRows(phase: number, r: number): ReadonlyArray<{ readonly y: number; readonly from: number; readonly to: number }> {
  const out: { y: number; from: number; to: number }[] = [];
  const edge = Math.cos(phase * 2 * Math.PI);
  for (let y = 0; y < r * 2; y++) {
    const half = Math.sqrt(Math.max(0, r * r - (y - r + 0.5) ** 2));
    // It waxes from the right and wanes to the left, as seen from north of the equator.
    const [a, b] = phase < 0.5 ? [half * edge, half] : [-half, -half * edge];
    const from = Math.round(r + a);
    const to = Math.round(r + b);
    if (to > from) out.push({ y, from, to });
  }
  return out;
}

const discRows = (r: number): string =>
  Array.from({ length: r * 2 }, (_, y) => {
    const half = Math.round(Math.sqrt(Math.max(0, r * r - (y - r + 0.5) ** 2)));
    return `M${r - half} ${y}h${half * 2}v1h-${half * 2}z`;
  }).join('');
const MOON_R = 9;
const SUN_R = 10;
const MOON_DISC = discRows(MOON_R);
const SUN_DISC = discRows(SUN_R);

function Sun({ at, span, low }: { readonly at: number; readonly span: number; readonly low: boolean }): ReactElement {
  const { x, y } = skySpot(at, span);
  return (
    <svg className="hs-body" style={{ left: x - 16, top: y - 16 }} width="32" height="32" viewBox="-6 -6 32 32" shapeRendering="crispEdges" data-look="live">
      <path d={SUN_DISC} fill={low ? '#ffb347' : '#ffe27a'} />
      <path d="M5 4h4v1h2v1h-5v2h-1zM4 8h1v3h-1z" fill={low ? '#ffd48a' : '#fff6c9'} />
      <path className="hs-rays" d="M9 -5h2v3h-2zM9 22h2v3h-2zM-5 9h3v2h-3zM22 9h3v2h-3zM-1 -1h2v2h-2zM19 -1h2v2h-2zM-1 19h2v2h-2zM19 19h2v2h-2z" fill={low ? '#ffb347' : '#ffe27a'} />
    </svg>
  );
}

function Moon({ at, span, phase }: { readonly at: number; readonly span: number; readonly phase: number }): ReactElement {
  const { x, y } = skySpot(at, span);
  return (
    <svg className="hs-body" style={{ left: x - MOON_R, top: y - MOON_R }} width={MOON_R * 2} height={MOON_R * 2} viewBox={`0 0 ${MOON_R * 2} ${MOON_R * 2}`} shapeRendering="crispEdges" data-look="live">
      <path d={MOON_DISC} fill="#2b3767" />
      <path d={moonRows(phase, MOON_R).map((r) => `M${r.from} ${r.y}h${r.to - r.from}v1h-${r.to - r.from}z`).join('')} fill="#f4f1dc" />
      {phase > 0.3 && phase < 0.7 ? <path d="M5 5h3v2h-3zM11 10h2v2h-2zM7 13h2v1h-2z" fill="#d9d5bb" /> : null}
    </svg>
  );
}

/** Four clouds, each a stack of rows: where it starts, how long it is. The rows under it are its shade. */
const CLOUDS = [
  { x: -250, y: 34, rows: [[14, 16], [8, 30], [3, 44], [0, 54], [2, 48]], slow: 190 },
  { x: -40, y: 58, rows: [[20, 12], [10, 28], [4, 40], [0, 46]], slow: 240 },
  { x: 130, y: 26, rows: [[8, 14], [4, 30], [0, 38], [3, 30]], slow: 170 },
  { x: 300, y: 48, rows: [[18, 20], [10, 40], [4, 56], [0, 66], [4, 56]], slow: 210 },
  { x: -420, y: 62, rows: [[10, 18], [4, 34], [0, 44], [2, 38]], slow: 230 },
] as const;

/** Stars: the same ones every night, in cells from the horizon up. */
const STARS = Array.from({ length: 150 }, (_, i) => {
  const a = Math.imul(i + 1, 374761393) >>> 0;
  const b = Math.imul(i + 7, 668265263) >>> 0;
  return { x: (a % 1400) - 700, y: 14 + (b % 520), big: i % 9 === 0 };
});
const starPath = (big: boolean): string =>
  STARS.filter((s) => s.big === big)
    .map((s) => (big ? `M${s.x} ${-s.y - 1}h1v1h1v1h-1v1h-1v-1h-1v-1h1z` : `M${s.x} ${-s.y}h1v1h-1z`))
    .join('');
const SMALL = starPath(false);
const LARGE = starPath(true);

/** The sky, up from the horizon: four flat bands, with stars, sun or moon, and clouds. */
const SkyBack = memo(function SkyBack({ sky, span }: { readonly sky: rules.Sky; readonly span: number }): ReactElement {
  const weather = sky.weather ?? 'clear';
  const bands = (weather === 'clear' ? LIGHTS[sky.light].sky : LIGHTS[sky.light].dull) as readonly [string, string, string, string];
  const [high, upper, lower, low] = bands;
  const cloud = sky.light === 'night' ? ['#26305c', '#1c2549'] : weather === 'clear' ? (sky.light === 'day' ? ['#ffffff', '#dcecf6'] : ['#ffe3d6', '#e7a9b0']) : sky.light === 'day' ? ['#d3dae1', '#b3bec9'] : ['#9d97a8', '#807c93'];
  return (
    <div className="hs-sky" style={{ '--hs-high': high, '--hs-upper': upper, '--hs-lower': lower, '--hs-low': low } as CSSProperties}>
      <span className="hs-bands" />
      {weather === 'clear' && (sky.light === 'night' || sky.light === 'dusk') ? (
        <svg className="hs-stars" width="1400" height="540" viewBox="-700 -540 1400 540" shapeRendering="crispEdges" data-dim={sky.light === 'dusk' ? '' : undefined}>
          <path d={SMALL} fill="#c9d2ff" />
          <path className="hs-twinkle" d={LARGE} fill="#fffbe6" />
        </svg>
      ) : null}
      <div className="hs-bodies" style={{ top: HORIZON }}>
        {weather === 'clear' && sky.sun !== undefined ? <Sun at={sky.sun} span={span} low={sky.light !== 'day'} /> : null}
        {weather === 'clear' && sky.moon ? <Moon at={sky.moon.at} span={span} phase={sky.moon.phase} /> : null}
      </div>
      {CLOUDS.slice(0, weather === 'clear' ? 3 : 5).map((c) => (
        <svg key={c.x} className="hs-cloud" style={{ left: c.x, top: -c.y - 10, animationDuration: `${c.slow}s` }} width="72" height={c.rows.length * 3} viewBox={`0 0 72 ${c.rows.length * 3}`} shapeRendering="crispEdges">
          {c.rows.map(([from, long], i) => (
            <rect key={from} x={from} y={i * 3} width={long} height="3" fill={i >= c.rows.length - 2 ? cloud[1] : cloud[0]} />
          ))}
        </svg>
      ))}
    </div>
  );
});

/**
 * Where the sky hangs: over the middle of what is seen, wherever the board is dragged, because it is far
 * away; and larger from across the street, so the sun is the sun there too and not a dot.
 */
export function skyOver(seen: Seen | null): { readonly x: number; readonly scale: number; readonly span: number } {
  if (!seen) return { x: 0, scale: 1, span: SPAN.least };
  const w = seen.x1 - seen.x0;
  const scale = Math.min(3, Math.max(1, (-HORIZON - seen.y0) / 130));
  // In steps: the sky is not laid out again for every pixel of a pinch.
  const span = Math.min(SPAN.most, Math.max(SPAN.least, Math.round((w * 0.75) / scale / 20) * 20));
  return { x: (seen.x0 + seen.x1) / 2, scale, span };
}
const SPAN = { least: 160, most: 420 } as const;

export interface WorldProps {
  /** The hall, or null for the made-up building. */
  readonly look: hall.HallLook;
  readonly depth: number;
  readonly under: number;
  /** Storeys down from the room that friends live on: the page draws their windows. */
  readonly homes: ReadonlySet<number>;
  readonly sky: rules.Sky;
  readonly seen: Seen | null;
}

/** Everything behind and under the room. It goes at the room's back corner, before anything in the building. */
export function World({ look, depth, under, homes, sky, seen }: WorldProps): ReactElement {
  const lived = [...homes].sort((a, b) => a - b).join();
  const { season, light, weather = 'clear', white = false } = sky;
  // Every answer from the server carries the hall again. The same hall is the same drawing: it is told by what it says.
  const plan = useMemo(() => JSON.stringify(look), [look]);
  const scene = useMemo<Scene>(
    () => ({ look: JSON.parse(plan) as typeof look, depth, under, homes: new Set(lived ? lived.split(',').map(Number) : []), season, light, weather, white }),
    [plan, depth, under, lived, season, light, weather, white],
  );
  // The squares change when the view crosses into new ones, not with every finger movement.
  const reach = seen ? [Math.floor((seen.x0 - 40) / SQUARE), Math.floor((seen.y0 - 40) / SQUARE), Math.ceil((seen.x1 + 40) / SQUARE), Math.ceil((seen.y1 + 40) / SQUARE)].join() : '';
  const area = useMemo<Seen | null>(() => {
    if (!reach) return null;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = reach.split(',').map((n) => Number(n) * SQUARE);
    return { x0, y0, x1, y1 };
  }, [reach]);
  const far = skyOver(seen);
  return (
    <div className="hs-world" aria-hidden="true">
      <div className="hs-far" style={{ transform: `translate(${far.x}px, ${-HORIZON}px) scale(${far.scale})` }}>
        <SkyBack sky={sky} span={far.span} />
      </div>
      <div className="hs-base" style={{ top: -HORIZON, background: groundColor({ season, light, weather, white }) }} />
      {area ? <Ground scene={scene} seen={area} /> : null}
    </div>
  );
}

type Kind = 'rain' | 'snow' | 'petals' | 'leaves';

/** One tile of what falls, in screen pixels: how large it is, what is in it, and how long it takes to come down its own height. */
const FALLS: Readonly<Record<Kind, { readonly w: number; readonly h: number; readonly near: string; readonly far: string; readonly ink: readonly [string, string]; readonly slow: readonly [number, number] }>> = {
  rain: {
    w: 160, h: 240, ink: ['#cfe2ff', '#a9c6f2'], slow: [0.75, 1.1],
    near: 'M22 10h2v14h-2zM98 52h2v14h-2zM54 118h2v14h-2zM136 150h2v14h-2zM12 188h2v14h-2zM82 214h2v14h-2z',
    far: 'M44 30h1v9h-1zM120 14h1v9h-1zM70 80h1v9h-1zM8 96h1v9h-1zM146 92h1v9h-1zM104 130h1v9h-1zM30 150h1v9h-1zM64 180h1v9h-1zM126 204h1v9h-1zM40 222h1v9h-1z',
  },
  snow: {
    w: 200, h: 260, ink: ['#ffffff', '#e4edff'], slow: [9, 15],
    near: 'M30 20h4v4h-4zM150 60h4v4h-4zM84 110h4v4h-4zM178 170h4v4h-4zM18 190h4v4h-4zM112 232h4v4h-4z',
    far: 'M60 10h2v2h-2zM118 34h2v2h-2zM8 70h2v2h-2zM190 96h2v2h-2zM50 134h2v2h-2zM138 150h2v2h-2zM96 180h2v2h-2zM70 214h2v2h-2zM164 224h2v2h-2zM24 246h2v2h-2z',
  },
  petals: { w: 420, h: 520, ink: ['#fbc7d8', '#f6a6c1'], slow: [22, 30], near: 'M60 60h4v2h-4zM62 62h4v2h-4zM300 210h4v2h-4zM302 212h4v2h-4zM170 400h4v2h-4zM172 402h4v2h-4z', far: 'M220 110h3v2h-3zM380 330h3v2h-3zM40 290h3v2h-3zM260 480h3v2h-3z' },
  leaves: { w: 420, h: 520, ink: ['#f0b03c', '#d9482f'], slow: [18, 26], near: 'M80 50h4v4h-4zM84 54h2v2h-2zM310 240h4v4h-4zM314 244h2v2h-2zM150 420h4v4h-4zM154 424h2v2h-2z', far: 'M230 130h3v3h-3zM390 350h3v3h-3zM30 300h3v3h-3zM270 470h3v3h-3z' },
};

/** What is falling, if anything: the weather's rain or snow, and in a clear spring or fall a few petals or leaves. */
export function fallingIn(sky: rules.Sky): Kind | null {
  const weather = sky.weather ?? 'clear';
  if (weather === 'rain' || weather === 'snow') return weather;
  if (weather !== 'clear' || sky.light === 'night') return null;
  return sky.season === 'spring' ? 'petals' : sky.season === 'fall' ? 'leaves' : null;
}

/** The weather in front of everything: two sheets of one tile, each one tile taller than the screen and slid down by just that much, over and over. */
export function Falling({ sky }: { readonly sky: rules.Sky }): ReactElement | null {
  const id = useId();
  const kind = fallingIn(sky);
  if (!kind) return null;
  const { w, h, near, far, ink, slow } = FALLS[kind];
  const sheet = (key: 0 | 1, d: string): ReactElement => (
    <svg className="hs-fall" style={{ '--hs-tall': `${h}px`, '--hs-wide': `${w}px`, animationDuration: `${slow[key]}s` } as CSSProperties} shapeRendering="crispEdges">
      <defs>
        <pattern id={`${id}${key}`} width={w} height={h} patternUnits="userSpaceOnUse">
          <path d={d} fill={ink[key]} />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id}${key})`} />
    </svg>
  );
  return (
    <div className="hs-falling" data-kind={kind} aria-hidden="true">
      {sheet(1, far)}
      {sheet(0, near)}
    </div>
  );
}
