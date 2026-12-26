'use client';
// apps/web — the light in a room (docs/ROOM.md §2c). Everything in it is lit from the upper left: a
// piece brings the shadow it throws (`shadow` in its drawing) and the lamp it holds, and the room lays
// them down here. Shadows are ink at one strength with a hard edge, never doubled where two meet; the
// window lets in the sky's own light; and the hour is one color over the whole room, which gives way in
// a few rings round a lamp, so a lamp shows once it is dark out.
import type { ReactElement } from 'react';
import { room as rules, type art as Art } from '@quad/core';
import { runs } from './pixels';

/** A shape on the page, in cells of the room from its back corner. */
type Point = readonly [x: number, y: number];
const outline = (points: readonly Point[]): string => `${points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('')}z`;

export interface Cast {
  readonly id: string;
  /** Where the drawing's first cell is, in cells of the room. */
  readonly left: number;
  readonly top: number;
  readonly art: Pick<Art.PixelView, 'shadow' | 'light'>;
  readonly fine: number;
}

/**
 * The shadows on one surface, as one shape: they are drawn solid and the layer is seen through, so the
 * floor is as dark where two cross as where one lies. `edge` is the surface: a shadow ends where it does.
 */
export function Shades({ casts, edge, name, also, z }: { readonly casts: readonly Cast[]; readonly edge: readonly Point[]; readonly name: string; readonly also?: readonly (readonly Point[])[]; readonly z: number }): ReactElement {
  return (
    <svg className="rm-shades" style={{ zIndex: z }} width="1" height="1" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <clipPath id={name}>
        <path d={outline(edge)} />
      </clipPath>
      <g clipPath={`url(#${name})`}>
        {also?.map((shape, i) => <path key={i} d={outline(shape)} />)}
        {casts.map((c) => (c.art.shadow ? <Shadow key={c.id} shadow={c.art.shadow} at={c} /> : null))}
      </g>
    </svg>
  );
}

function Shadow({ shadow, at }: { readonly shadow: Art.Shadow; readonly at: Cast }): ReactElement {
  return <path d={shapeOf(shadow.rows)} transform={`translate(${at.left + shadow.at[0] / at.fine} ${at.top + shadow.at[1] / at.fine}) scale(${1 / at.fine})`} />;
}

/**
 * What the hour does to a room: the color everything in it is multiplied by, or null in daylight; how
 * near a lamp brings what it lights back to its own color; and the light through the window.
 */
export const HOUR: Readonly<Record<rules.Light, { readonly tint: string | null; readonly lamps: number; readonly beam: string }>> = {
  dawn: { tint: '#ffd9d6', lamps: 0.7, beam: 'rgb(255 214 160 / 0.4)' },
  day: { tint: null, lamps: 0, beam: 'rgb(255 246 200 / 0.3)' },
  dusk: { tint: '#ecb2bc', lamps: 0.9, beam: 'rgb(255 160 80 / 0.42)' },
  night: { tint: '#9490dc', lamps: 1, beam: 'rgb(190 205 255 / 0.2)' },
};

/** How far the light from the window lands into the room, and to the side, for each tile it falls: from the upper left, like all of it. */
const FALL = { deep: 1, side: 0.3 } as const;

/** The four panes of the window on the floor, in tiles: what the sun through each one lights. */
export function panes(rows: number): readonly (readonly Point[])[] {
  const { x, y, w, h } = rules.WINDOW;
  const [high, low] = [rules.WALL_ROWS - y, rules.WALL_ROWS - y - h];
  const bar = 0.08;
  const on = (u: number, z: number): Point => [u + FALL.side * z, Math.min(rows, FALL.deep * z)];
  const out: Point[][] = [];
  for (const [u0, u1] of [[x + bar, x + w / 2 - bar], [x + w / 2 + bar, x + w - bar]] as const) {
    for (const [z0, z1] of [[low + 0.25, low + h / 2 - bar], [low + h / 2 + bar, high - bar]] as const) out.push([on(u0, z1), on(u1, z1), on(u1, z0), on(u0, z0)]);
  }
  return out;
}

/** The color the window lays on the floor, or null when nothing outside throws a light: under cloud, and on a night with no moon up. */
export function beamOf({ light, weather, moon }: Pick<rules.Sky, 'light' | 'weather' | 'moon'>): string | null {
  if (weather !== undefined && (weather !== 'clear' || (light === 'night' && !moon))) return null;
  return HOUR[light].beam;
}

/** The light the window lays on the floor, in the floor's own plane. */
export function Beam({ sky, rows }: { readonly sky: rules.Sky; readonly rows: number }): ReactElement | null {
  const T = rules.TILE;
  const color = beamOf(sky);
  if (!color) return null;
  return (
    <svg className="rm-beam" width={rules.COLS * T} height={rows * T} aria-hidden="true" focusable="false">
      {panes(rows).map((pane, i) => (
        <path key={i} d={outline(pane.map(([x, y]) => [x * T, y * T]))} fill={color} />
      ))}
    </svg>
  );
}

/** A round of light, cell by cell: `r` across, `flat` times as high. */
export function round(r: number, flat = 1): string {
  let d = '';
  const tall = Math.round(r * flat);
  for (let y = -tall; y < tall; y++) {
    const half = Math.round(r * Math.sqrt(Math.max(0, 1 - ((y + 0.5) / tall) ** 2)));
    if (half > 0) d += `M${-half} ${y}h${half * 2}v1h-${half * 2}z`;
  }
  return d;
}

/** The rings of a lamp's light from the outside in: how far out each goes, as a share of the lamp's reach, and how lit it is. */
const RINGS = [
  [1, 0.4],
  [0.72, 0.72],
  [0.44, 1],
] as const;

const channels = (hex: string): readonly number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** A color `t` of the way from one to another. */
export function between(from: string, to: string, t: number): string {
  const [a, b] = [channels(from), channels(to)];
  return `#${a.map((v, i) => Math.round(v + ((b[i] ?? v) - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The hour, over the whole room and everyone in it: one color the room is multiplied by, so what is
 * dark stays dark and nothing goes milky. Round a lamp it gives way, ring by ring, to the lamp's own
 * light; all the outer rings are laid before any inner one, so two lamps near each other join up. It is
 * `off` while the owner has a piece in hand or is trying one from the shop, as if they had put the light on.
 */
export function Hour({ light, edge, lamps, name, off = false }: { readonly light: rules.Light; readonly edge: readonly Point[]; readonly lamps: readonly Cast[]; readonly name: string; readonly off?: boolean }): ReactElement | null {
  const { tint, lamps: strength } = HOUR[light];
  if (!tint) return null;
  return (
    <svg className="rm-hour" data-off={off ? '' : undefined} width="1" height="1" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <clipPath id={name}>
        <path d={outline(edge)} />
      </clipPath>
      <g clipPath={`url(#${name})`}>
        <path d={outline(edge)} fill={tint} />
        {RINGS.flatMap(([share, lit]) =>
          lamps.map(({ id, left, top, fine, art }) =>
            art.light ? (
              <path
                key={`${id}${share}`}
                d={round((art.light.reach / fine) * share)}
                transform={`translate(${Math.round(left + art.light.at[0] / fine)} ${Math.round(top + art.light.at[1] / fine)})`}
                fill={between(tint, between('#ffffff', art.light.color, 0.3), lit * strength)}
              />
            ) : null,
          ),
        )}
      </g>
    </svg>
  );
}

/** What hangs on the wall and the shadow it throws there, a cell and a half to the right and down: drawings by their own shape, what is built in by its box. */
export function WallShades({ hung, built }: { readonly hung: readonly { readonly id: string; readonly x: number; readonly y: number; readonly rows: readonly string[]; readonly fine: number }[]; readonly built: readonly (readonly [x: number, y: number, w: number, h: number])[] }): ReactElement {
  return (
    <svg className="rm-shades" width="1" height="1" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {built.map(([x, y, w, h]) => <path key={`${x}:${y}`} d={`M${x + DROP} ${y + DROP}h${w}v${h}h${-w}z`} />)}
      {hung.map((h) => <path key={h.id} d={shapeOf(h.rows)} transform={`translate(${h.x + DROP} ${h.y + DROP}) scale(${1 / h.fine})`} />)}
    </svg>
  );
}
const DROP = 1.5;
const SHAPES = new WeakMap<readonly string[], string>();
/** The whole of a drawing as one shape, worked out once. */
function shapeOf(rows: readonly string[]): string {
  const known = SHAPES.get(rows) ?? runs(rows, (ch) => ch !== '.');
  SHAPES.set(rows, known);
  return known;
}
