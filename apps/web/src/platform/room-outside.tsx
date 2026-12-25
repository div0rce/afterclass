'use client';
// apps/web — what is around the room (docs/ROOM.md §2a): the rest of a dorm building, cut away at the
// one corner that is in view. The building is the viewer's own and is made up: their room is its top
// corner, each friend has one floor under it, and no floor is a real place. A friend's floor is lit
// when they played today and is a door to their room. When the room in view is a friend's, it is
// drawn on its own floor: the building under it is solid, and everything over it (`Above`) is seen
// through, the viewer's own room still at the top. Nothing here is part of the room's rules, so the
// whole backdrop can be swapped for another without touching them.
import Link from 'next/link';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { room as rules, type art as Art } from '@quad/core';
import { Pixels, identicon } from './pixels';

const T = rules.TILE;
/** A storey is as high as a room's walls: a floor of the building is one room. */
export const STORY = rules.WALL_ROWS * T;
/** Storeys drawn under the last one anybody lives on: more than a screen shows, so the building never ends in the air. */
const UNDER = 8;
const WIN = { w: 20, h: 24, top: 14, gap: 40 } as const;

const sheet = (left: number, top: number, w: number, h: number): CSSProperties => ({ left, top, width: w, height: h });
const lean = (a: number, b: number, c: number, d: number, x: number, y: number): string => `matrix(${a}, ${b}, ${c}, ${d}, ${x}, ${y})`;
/** Where a point of the building lands on screen, from the back corner of the room in view (`project` in room-scene.tsx). */
const at = (x: number, y: number, z: number): readonly [number, number] => [(x - y) * 16, (x + y) * 8 - z];

/** Where the windows of one storey sit along a face `width` wide. */
export function windowsAcross(width: number): number[] {
  const across = Math.max(1, Math.floor((width - 8) / WIN.gap));
  const pad = Math.round((width - (across - 1) * WIN.gap - WIN.w) / 2);
  return Array.from({ length: across }, (_, i) => pad + i * WIN.gap);
}

/**
 * The storeys of the building drawn under the room in view, and which friend lives on each: a friend
 * on floor `n` of the viewer's building is `n - floor` storeys under a room on `floor`. Friends on
 * floors over the room are not here (`floorsAbove`).
 */
export function storeysBelow(floor: number, neighbors: readonly rules.RoomNeighbor[]): { readonly count: number; readonly homes: ReadonlyMap<number, rules.RoomNeighbor> } {
  const homes = new Map<number, rules.RoomNeighbor>();
  for (const who of neighbors) if (who.floor > floor) homes.set(who.floor - floor, who);
  return { count: Math.max(0, ...homes.keys()) + UNDER, homes };
}

/** The friends on floors between the viewer's own room and a room on `floor`, by floor. */
export function floorsAbove(floor: number, neighbors: readonly rules.RoomNeighbor[]): ReadonlyMap<number, rules.RoomNeighbor> {
  const homes = new Map<number, rules.RoomNeighbor>();
  for (const who of neighbors) if (who.floor >= 1 && who.floor < floor) homes.set(who.floor, who);
  return homes;
}

function Head({ who }: { readonly who: rules.RoomNeighbor }): ReactElement {
  const head: Art.PixelArt = who.card.avatar?.type === 'pixels' ? who.card.avatar : identicon(who.card.handle);
  return (
    <span className="rm-out-head">
      <Pixels art={head} />
    </span>
  );
}

/** The dark windows of storeys nobody the viewer knows lives on. */
function Panes({ width, storeys, skip }: { readonly width: number; readonly storeys: number; readonly skip?: ReadonlySet<number> }): ReactNode {
  const across = windowsAcross(width);
  const out: ReactNode[] = [];
  for (let s = 0; s < storeys; s++) {
    if (skip?.has(s + 1)) continue;
    for (const u of across) out.push(<span key={`${s}:${u}`} className="rm-out-pane" style={sheet(u, s * STORY + WIN.top, WIN.w, WIN.h)} data-blind={(u + s * STORY + WIN.top) % 3 === 0 ? '' : undefined} aria-hidden="true" />);
  }
  return out;
}

/**
 * A friend's floor on one face: every window of it lit or dim together, the friend at one of them. On
 * the long face it is the door to their room; the short face's is the same door for a finger, kept out
 * of the tab order so the room is named once.
 */
function Home({ who, storey, width, lead }: { readonly who: rules.RoomNeighbor; readonly storey: number; readonly width: number; readonly lead: boolean }): ReactElement {
  const across = windowsAcross(width);
  const seat = Math.floor((across.length - 1) / 2);
  return (
    <Link
      className="rm-out-home"
      style={sheet(0, (storey - 1) * STORY, width, STORY)}
      href={`/room/${encodeURIComponent(who.card.handle)}`}
      data-lit={who.lit ? '' : undefined}
      data-floor={who.floor}
      {...(lead ? { 'aria-label': `@${who.card.handle}'s room, floor ${who.floor} under yours${who.lit ? ', played today' : ''}` } : { tabIndex: -1, 'aria-hidden': true })}
    >
      {across.map((u, i) => (
        <span key={u} className="rm-out-pane rm-out-pane--friend" style={sheet(u, WIN.top, WIN.w, WIN.h)}>
          {lead && i === seat ? <Head who={who} /> : null}
        </span>
      ))}
    </Link>
  );
}

export interface OutsideProps {
  readonly depth: number;
  readonly sky: rules.Sky;
  /** The floor of the viewer's building the room in view is on: 0 for their own room, at the top. */
  readonly floor?: number;
  /** The viewer's friends, each on a floor. None in a room that is not in the viewer's building. */
  readonly neighbors?: readonly rules.RoomNeighbor[];
}

/** The building from the room in view down. Drawn at the room's back corner, under everything in the room. */
export function Outside({ depth, sky, floor = 0, neighbors = [] }: OutsideProps): ReactElement {
  const long = rules.COLS * T;
  const short = depth * T;
  const { count, homes } = storeysBelow(floor, neighbors);
  const tall = count * STORY;
  const taken = new Set(homes.keys());
  const doors = (width: number, lead: boolean): ReactNode => [...homes].map(([storey, who]) => <Home key={who.card.handle} who={who} storey={storey} width={width} lead={lead} />);
  // Corners, on screen, of the planes the building is made of.
  const [rx, ry] = at(-rules.COLS, -depth, STORY);
  const [wx, wy] = at(-rules.COLS, depth, STORY);
  const [lx, ly] = at(0, depth, 0);
  const [bx, by] = at(rules.COLS, -depth, STORY);
  const [dx, dy] = at(rules.COLS, 0, 0);
  return (
    <div className="rm-out" data-season={sky.season} data-light={sky.light} data-cut={floor > 0 ? '' : undefined}>
      {/* The top of the rest of this floor: an L round the room's two walls. The roof, when the room is the viewer's own. */}
      <span className="rm-out-roof" style={{ ...sheet(0, 0, long * 2, short * 2), transform: lean(1, 0.5, -1, 0.5, rx, ry) }} aria-hidden="true" />
      {/* The faces toward the viewer: beside the room they start at its ceiling, under it at its floor. */}
      <div className="rm-out-face" style={{ ...sheet(0, 0, long, tall + STORY), transform: lean(1, 0.5, 0, 1, wx, wy) }}>
        <Panes width={long} storeys={count + 1} />
      </div>
      <div className="rm-out-face" style={{ ...sheet(0, 0, long, tall), transform: lean(1, 0.5, 0, 1, lx, ly) }}>
        <Panes width={long} storeys={count} skip={taken} />
        {doors(long, true)}
      </div>
      <div className="rm-out-face rm-out-face--right" style={{ ...sheet(0, 0, short, tall + STORY), transform: lean(-1, 0.5, 0, 1, bx, by) }}>
        <Panes width={short} storeys={count + 1} />
      </div>
      <div className="rm-out-face rm-out-face--right" style={{ ...sheet(0, 0, short, tall), transform: lean(-1, 0.5, 0, 1, dx, dy) }}>
        <Panes width={short} storeys={count} skip={taken} />
        {doors(short, false)}
      </div>
    </div>
  );
}

export interface AboveProps {
  readonly depth: number;
  /** The floor the room in view is on: at least 1. */
  readonly floor: number;
  readonly sky: rules.Sky;
  readonly neighbors: readonly rules.RoomNeighbor[];
  /** The viewer's own room, drawn as a picture at the top. */
  readonly children: ReactNode;
}

/**
 * Everything of the building over the room in view, seen through so the room under it shows: the
 * floors between as outlines with their friends at the windows, the roof, and the viewer's own room at
 * the top, where it always is. A picture: none of it is pressed, so a tap lands on the room beneath.
 */
export function Above({ depth, floor, sky, neighbors, children }: AboveProps): ReactElement {
  const long = rules.COLS * T;
  const short = depth * T;
  const between = floor - 1;
  const homes = floorsAbove(floor, neighbors);
  const top = (floor + 1) * STORY;
  const panes = (width: number, storeys: number, first: number, lead: boolean): ReactNode => {
    const across = windowsAcross(width);
    const seat = Math.floor((across.length - 1) / 2);
    const out: ReactNode[] = [];
    for (let s = 0; s < storeys; s++) {
      const who = first > 0 ? homes.get(first + s) : undefined;
      across.forEach((u, i) =>
        out.push(
          <span key={`${s}:${u}`} className="rm-glass-pane" style={sheet(u, s * STORY + WIN.top, WIN.w, WIN.h)} data-friend={who ? '' : undefined} data-lit={who?.lit ? '' : undefined}>
            {who && lead && i === seat ? <Head who={who} /> : null}
          </span>,
        ),
      );
    }
    return out;
  };
  const [rx, ry] = at(-rules.COLS, -depth, top);
  const [wx, wy] = at(-rules.COLS, depth, top);
  const [lx, ly] = at(0, depth, floor * STORY);
  const [bx, by] = at(rules.COLS, -depth, top);
  const [dx, dy] = at(rules.COLS, 0, floor * STORY);
  return (
    <div className="rm-glass" data-season={sky.season} data-floors={floor} aria-hidden="true" inert>
      <span className="rm-glass-roof" style={{ ...sheet(0, 0, long * 2, short * 2), transform: lean(1, 0.5, -1, 0.5, rx, ry) }} />
      <div className="rm-glass-face" style={{ ...sheet(0, 0, long, floor * STORY), transform: lean(1, 0.5, 0, 1, wx, wy) }}>
        {panes(long, floor, 0, false)}
      </div>
      <div className="rm-glass-face" style={{ ...sheet(0, 0, short, floor * STORY), transform: lean(-1, 0.5, 0, 1, bx, by) }}>
        {panes(short, floor, 0, false)}
      </div>
      {/* The viewer's own room, where it always is: the top corner. */}
      <div className="rm-ghost" style={{ top: -floor * STORY }}>
        {children}
      </div>
      {between > 0 ? (
        <>
          <div className="rm-glass-face rm-glass-face--near" style={{ ...sheet(0, 0, long, between * STORY), transform: lean(1, 0.5, 0, 1, lx, ly) }}>
            {panes(long, between, 1, true)}
          </div>
          <div className="rm-glass-face rm-glass-face--near" style={{ ...sheet(0, 0, short, between * STORY), transform: lean(-1, 0.5, 0, 1, dx, dy) }}>
            {panes(short, between, 1, false)}
          </div>
        </>
      ) : null}
    </div>
  );
}
