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
import { HORIZON, LIGHTS, MARGIN, drawing, groundColor, prepare, type Kit, type Scene } from './draw';
import { CLOUDS, FALLS, GLINT, LARGE, PAINT, PUFFS, RAYS, SEAS, SMALL, puffOf, type Kind } from './sky';
import { boardSprite, busSprite, busTrip, litInk, shelterSprite, streetSpots, walkerSprite, walkersIn, type Sprite } from './life';
import './world.css';

export { HORIZON };
/** A square of the picture, in art cells. */
export const SQUARE = 256;
/** How far a square runs on under the next: laid edge to edge, a zoom that is no whole number shows a hairline between them. */
const LAP = 4;
/** How long drawing may hold the page at a time. */
const SLICE_MS = 7;
/** The rest between two goes at what does not show yet. */
const IDLE_MS = 16;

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
  /** What a step back would show. It is drawn once what shows is, so the whole hall is there when it is asked for. */
  readonly next: Seen | null;
}

/** The hall and its block. A new scene is drawn on a sheet of its own and takes the old one's place when what is seen of it is done. */
const Ground = memo(function Ground({ scene, seen, next: later }: GroundProps): ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  const now = useRef<{ scene: Scene; drawing: Drawing } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    let timer = 0;
    let work: Generator<void, void, void> | null = null;
    let key = '';
    const wanted = squaresFor(seen);
    const after = later ? squaresFor(later) : [];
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
          const waits = ([x, y]: readonly [number, number]): boolean => !d.done.has(`${x}:${y}`);
          const showing = wanted.find(waits);
          if (!showing && el.dataset['drawn'] === undefined) {
            // All that shows is drawn: the sheet before this one can go.
            for (const old of [...el.children]) if (old !== d.layer) old.remove();
            el.dataset['drawn'] = '';
          }
          const next = showing ?? after.find(waits);
          if (!next) {
            if (after.length > 0) el.dataset['ahead'] = '';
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
      // What nobody sees yet can wait its turn: most of the time is left to the page.
      timer = window.setTimeout(step, el.dataset['drawn'] === undefined ? 0 : IDLE_MS);
    };
    const lacks = ([x, y]: readonly [number, number]): boolean => now.current?.scene !== scene || !now.current.drawing.done.has(`${x}:${y}`);
    const short = wanted.some(lacks);
    if (short) delete el.dataset['drawn'];
    if (short || after.some(lacks)) {
      delete el.dataset['ahead'];
      timer = window.setTimeout(step, 0);
    }
    return () => window.clearTimeout(timer);
  }, [scene, seen, later]);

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
      <path d={SUN_DISC} fill={low ? PAINT.lowSun : PAINT.sun} />
      <path d={GLINT} fill={low ? PAINT.lowGlint : PAINT.glint} />
      <path className="hs-rays" d={RAYS} fill={low ? PAINT.lowSun : PAINT.sun} />
    </svg>
  );
}

function Moon({ at, span, phase }: { readonly at: number; readonly span: number; readonly phase: number }): ReactElement {
  const { x, y } = skySpot(at, span);
  return (
    <svg className="hs-body" style={{ left: x - MOON_R, top: y - MOON_R }} width={MOON_R * 2} height={MOON_R * 2} viewBox={`0 0 ${MOON_R * 2} ${MOON_R * 2}`} shapeRendering="crispEdges" data-look="live">
      <path d={MOON_DISC} fill={PAINT.dark} />
      <path d={moonRows(phase, MOON_R).map((r) => `M${r.from} ${r.y}h${r.to - r.from}v1h-${r.to - r.from}z`).join('')} fill={PAINT.moon} />
      {phase > 0.3 && phase < 0.7 ? <path d={SEAS} fill={PAINT.seas} /> : null}
    </svg>
  );
}

/** The sky, up from the horizon: four flat bands, with stars, sun or moon, and clouds. */
const SkyBack = memo(function SkyBack({ sky, span }: { readonly sky: rules.Sky; readonly span: number }): ReactElement {
  const weather = sky.weather ?? 'clear';
  const bands = (weather === 'clear' ? LIGHTS[sky.light].sky : LIGHTS[sky.light].dull) as readonly [string, string, string, string];
  const [high, upper, lower, low] = bands;
  const cloud = PUFFS[puffOf(sky.light, weather)];
  return (
    <div className="hs-sky" style={{ '--hs-high': high, '--hs-upper': upper, '--hs-lower': lower, '--hs-low': low } as CSSProperties}>
      <span className="hs-bands" />
      {weather === 'clear' && (sky.light === 'night' || sky.light === 'dusk') ? (
        <svg className="hs-stars" width="1400" height="540" viewBox="-700 -540 1400 540" shapeRendering="crispEdges" data-dim={sky.light === 'dusk' ? '' : undefined}>
          <path d={SMALL} fill={PAINT.star} />
          <path className="hs-twinkle" d={LARGE} fill={PAINT.bright} />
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

// ---- what moves on the block -------------------------------------------------------------------------

/** A drawing of what moves, standing on its own spot. */
export function Drawn({ sprite, sky, className }: { readonly sprite: Sprite; readonly sky: Pick<rules.Sky, 'light' | 'weather'>; readonly className?: string }): ReactElement {
  return (
    <svg className={className} style={{ left: -sprite.ox, top: -sprite.oy }} width={sprite.w} height={sprite.h} viewBox={`0 0 ${sprite.w} ${sprite.h}`} shapeRendering="crispEdges">
      {sprite.layers.map((l) => (
        <path key={l.color} fill={litInk(l, sky.light, sky.weather ?? 'clear')} d={l.runs.map(([x, y, n]) => `M${x} ${y}h${n}v1h-${n}z`).join('')} />
      ))}
    </svg>
  );
}

/** The bus, its stop and the people on the walks. With less motion asked for, the bus waits at the stop and everyone stands still. */
const Life = memo(function Life({ lot, depth, under, light, weather, board }: { readonly board: boolean; readonly lot: hall.Lot; readonly depth: number; readonly under: number; readonly light: rules.Light; readonly weather: rules.Weather }): ReactElement {
  const sky = { light, weather };
  const bus = lot.bus ? busTrip(lot.bus, depth, under) : null;
  const spots = streetSpots(lot, depth, under);
  const kerb = spots?.stop;
  const post = board ? spots?.post : undefined;
  const shelter = lot.bus && kerb ? (
    <>
      {post ? (
        <div className="hs-thing" style={{ left: post.x, top: post.y }}>
          <Drawn sprite={boardSprite(lot.bus.run)} sky={sky} />
        </div>
      ) : null}
      <div className="hs-thing" style={{ left: kerb.x, top: kerb.y }}>
        <Drawn sprite={shelterSprite(lot.bus.run)} sky={sky} />
      </div>
    </>
  ) : null;
  return (
    <div className="hs-life">
      {walkersIn(lot, sky, depth, under).map((w) => (
        <div key={w.who} className="hs-thing hs-walker" data-away={w.away ? '' : undefined} data-look="live" style={{ left: w.trip.x, top: w.trip.y, '--hs-dx': `${w.trip.dx}px`, '--hs-dy': `${w.trip.dy}px`, '--hs-at': 0.3 + w.begun * 0.5, animationDuration: `${w.takes}s`, animationDelay: `${-w.takes * w.begun}s` } as CSSProperties}>
          <Drawn sprite={walkerSprite(w.who, w.away, 0)} sky={sky} className="hs-step" />
          <Drawn sprite={walkerSprite(w.who, w.away, 1)} sky={sky} className="hs-step" />
        </div>
      ))}
      {/* On a road along the right face the shelter is behind the bus, on the other in front of it. */}
      {lot.bus?.run === 'y' ? shelter : null}
      {bus && lot.bus ? (
        <div className="hs-thing hs-bus" data-look="live" style={{ left: bus.stop.x, top: bus.stop.y, '--hs-in-x': `${-bus.in.dx}px`, '--hs-in-y': `${-bus.in.dy}px`, '--hs-out-x': `${bus.out.dx}px`, '--hs-out-y': `${bus.out.dy}px` } as CSSProperties}>
          <Drawn sprite={busSprite(lot.bus.run)} sky={sky} />
        </div>
      ) : null}
      {lot.bus?.run === 'x' ? shelter : null}
    </div>
  );
});

export interface WorldProps {
  /** The hall, or null for the made-up building. */
  readonly look: hall.HallLook;
  readonly depth: number;
  readonly under: number;
  /** Storeys down from the room that friends live on: the page draws their windows. */
  readonly homes: ReadonlySet<number>;
  readonly sky: rules.Sky;
  readonly seen: Seen | null;
  /** What a step back to the whole building would show. */
  readonly next?: Seen | null;
  /** The campus board stands by the bus stop. */
  readonly board?: boolean;
}

/** What is seen, out to whole squares: the same answer for as long as it is the same squares. */
function useSquared(seen: Seen | null): Seen | null {
  const reach = seen ? [Math.floor((seen.x0 - 40) / SQUARE), Math.floor((seen.y0 - 40) / SQUARE), Math.ceil((seen.x1 + 40) / SQUARE), Math.ceil((seen.y1 + 40) / SQUARE)].join() : '';
  return useMemo<Seen | null>(() => {
    if (!reach) return null;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = reach.split(',').map((n) => Number(n) * SQUARE);
    return { x0, y0, x1, y1 };
  }, [reach]);
}

/** Everything behind and under the room. It goes at the room's back corner, before anything in the building. */
export function World({ look, depth, under, homes, sky, seen, next = null, board = false }: WorldProps): ReactElement {
  const lived = [...homes].sort((a, b) => a - b).join();
  const { season, light, weather = 'clear', white = false } = sky;
  // Every answer from the server carries the hall again. The same hall is the same drawing: it is told by what it says.
  const plan = useMemo(() => JSON.stringify(look), [look]);
  const scene = useMemo<Scene>(
    () => ({ look: JSON.parse(plan) as typeof look, depth, under, homes: new Set(lived ? lived.split(',').map(Number) : []), season, light, weather, white }),
    [plan, depth, under, lived, season, light, weather, white],
  );
  // The squares change when the view crosses into new ones, not with every finger movement.
  const area = useSquared(seen);
  const later = useSquared(next);
  const far = skyOver(seen);
  return (
    <div className="hs-world" aria-hidden="true">
      <div className="hs-far" style={{ transform: `translate(${far.x}px, ${-HORIZON}px) scale(${far.scale})` }}>
        <SkyBack sky={sky} span={far.span} />
      </div>
      <div className="hs-base" style={{ top: -HORIZON, background: groundColor({ season, light, weather, white }) }} />
      {area ? <Ground scene={scene} seen={area} next={later} /> : null}
      <Life lot={scene.look.lot} depth={depth} under={under} light={light} weather={weather} board={board} />
    </div>
  );
}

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
