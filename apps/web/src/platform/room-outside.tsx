'use client';
// apps/web — what is around the room (docs/ROOM.md §2a): the rest of a dorm building, cut away at the
// one corner that is yours. It is a made-up building, the same for everyone, and no window is a real
// place. A friend's window is lit when they played today and is a door to their room. Nothing here is
// part of the room's rules, so the whole backdrop can be swapped for another without touching them.
import Link from 'next/link';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { room as rules, type art as Art } from '@quad/core';
import { Pixels, identicon } from './pixels';

const T = rules.TILE;
const STORY = rules.WALL_ROWS * T;
/** Storeys drawn under the room: more than a screen shows, so the building never ends in the air. */
const BELOW = 8;
const WIN = { w: 20, h: 24, top: 14, gap: 40 } as const;

const sheet = (left: number, top: number, w: number, h: number): CSSProperties => ({ left, top, width: w, height: h });
const lean = (a: number, b: number, c: number, d: number, x: number, y: number): string => `matrix(${a}, ${b}, ${c}, ${d}, ${x}, ${y})`;

interface Slot {
  /** Which face, and where on it. */
  readonly face: 'left' | 'right' | 'wing' | 'back';
  readonly u: number;
  readonly v: number;
}

/** Every window of a face, a row to a storey, nearest the room first. */
function windows(face: Slot['face'], width: number, storeys: number, from: number): Slot[] {
  const across = Math.floor((width - 8) / WIN.gap);
  const pad = Math.round((width - (across - 1) * WIN.gap - WIN.w) / 2);
  const out: Slot[] = [];
  for (let s = 0; s < storeys; s++) for (let i = 0; i < across; i++) out.push({ face, u: pad + i * WIN.gap, v: from + s * STORY + WIN.top });
  return out;
}

/** The windows friends get, in order: the storey under the room first, then the wings beside it, then on down. */
export function windowSlots(depth: number): Slot[] {
  const long = rules.COLS * T;
  const short = depth * T;
  const left = windows('left', long, BELOW, 0);
  const right = windows('right', short, BELOW, 0);
  const wing = windows('wing', long, BELOW + 1, 0);
  const back = windows('back', short, BELOW + 1, 0);
  const out: Slot[] = [];
  const rows = Math.max(left.length, right.length, wing.length, back.length);
  const perLeft = left.length / BELOW;
  const perRight = right.length / BELOW;
  for (let s = 0; s < rows; s++) {
    out.push(...left.slice(s * perLeft, (s + 1) * perLeft), ...right.slice(s * perRight, (s + 1) * perRight));
    out.push(...wing.slice(s * perLeft, (s + 1) * perLeft), ...back.slice(s * perRight, (s + 1) * perRight));
  }
  return out;
}

function Pane({ slot, who }: { readonly slot: Slot; readonly who: rules.RoomNeighbor | undefined }): ReactElement {
  const at = sheet(slot.u, slot.v, WIN.w, WIN.h);
  if (!who) return <span className="rm-out-pane" style={at} data-blind={(slot.u + slot.v) % 3 === 0 ? '' : undefined} aria-hidden="true" />;
  const head: Art.PixelArt = who.card.avatar?.type === 'pixels' ? who.card.avatar : identicon(who.card.handle);
  return (
    <Link className="rm-out-pane rm-out-pane--friend" style={at} href={`/room/${encodeURIComponent(who.card.handle)}`} data-lit={who.lit ? '' : undefined} aria-label={`@${who.card.handle}'s room${who.lit ? ', played today' : ''}`}>
      <span className="rm-out-head">
        <Pixels art={head} />
      </span>
    </Link>
  );
}

export interface OutsideProps {
  readonly depth: number;
  readonly sky: rules.Sky;
  /** Friends whose doors are open to the viewer. Absent in someone else's room: their friends are not yours to see. */
  readonly neighbors?: readonly rules.RoomNeighbor[];
}

/** Drawn at the room's back corner, under everything in the room. */
export function Outside({ depth, sky, neighbors = [] }: OutsideProps): ReactElement {
  const long = rules.COLS * T;
  const short = depth * T;
  const tall = BELOW * STORY;
  const slots = windowSlots(depth);
  const homes = new Map<Slot, rules.RoomNeighbor>();
  neighbors.slice(0, slots.length).forEach((who, i) => homes.set(slots[i]!, who));
  const panes = (face: Slot['face']): ReactNode => slots.filter((s) => s.face === face).map((s) => <Pane key={`${s.u}:${s.v}`} slot={s} who={homes.get(s)} />);
  // Corners, on screen, of the planes the building is made of (see `project` in room-scene.tsx).
  const at = (x: number, y: number, z: number): readonly [number, number] => [(x - y) * 16, (x + y) * 8 - z];
  const [rx, ry] = at(-rules.COLS, -depth, STORY);
  const [wx, wy] = at(-rules.COLS, depth, STORY);
  const [lx, ly] = at(0, depth, 0);
  const [bx, by] = at(rules.COLS, -depth, STORY);
  const [dx, dy] = at(rules.COLS, 0, 0);
  return (
    <div className="rm-out" data-season={sky.season} data-light={sky.light}>
      {/* The roof of the rest of the floor: an L round the room's two walls. */}
      <span className="rm-out-roof" style={{ ...sheet(0, 0, long * 2, short * 2), transform: lean(1, 0.5, -1, 0.5, rx, ry) }} aria-hidden="true" />
      {/* The faces toward the viewer: beside the room they start at the roof, under it at the floor. */}
      <div className="rm-out-face" style={{ ...sheet(0, 0, long, tall + STORY), transform: lean(1, 0.5, 0, 1, wx, wy) }}>
        {panes('wing')}
      </div>
      <div className="rm-out-face" style={{ ...sheet(0, 0, long, tall), transform: lean(1, 0.5, 0, 1, lx, ly) }}>
        {panes('left')}
      </div>
      <div className="rm-out-face rm-out-face--right" style={{ ...sheet(0, 0, short, tall + STORY), transform: lean(-1, 0.5, 0, 1, bx, by) }}>
        {panes('back')}
      </div>
      <div className="rm-out-face rm-out-face--right" style={{ ...sheet(0, 0, short, tall), transform: lean(-1, 0.5, 0, 1, dx, dy) }}>
        {panes('right')}
      </div>
    </div>
  );
}
