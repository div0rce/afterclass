'use client';

// apps/web — the room itself (docs/ROOM.md §2, docs/DESIGN.md): seen corner-on, the floor a diamond
// of tiles, two walls meeting at the back, every piece drawn from the art the API sent. It fills the
// screen and is dragged and pinched like a game board. A friend's room is drawn on its own floor of
// the viewer's building, with the floors over it seen through (room-outside.tsx). Nothing here decides
// anything: where a piece may go is `rules.spotProblem`, the same check the server makes.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { room as rules, type art as Art, type platform } from '@quad/core';
import { RoomPerson } from './character';
import { feel } from './native';
import { Pixels, Sprite, patternStyle } from './pixels';
import { corkArt, windowArt } from './room-fixed';
import { Beam, Hour, Shades, WallShades, type Cast } from './room-light';
import { LAPTOP_ON } from './room-doors';
import { LAPTOP } from './room-laptop';
import { Flyers, PlaceCount, Street, placeKey, type PlacesProps } from './room-places';
import { Above, Outside, STORY, storeysBelow } from './room-outside';
import { PLAIN_HALL } from './world/plain';
import { boundsOf } from './world/draw';
import { Falling, HORIZON, type Seen } from './world/world';

/** A tile on screen: a diamond 32 art cells wide and 16 high. */
const HALF_W = 16;
const HALF_H = 8;
/** How high the walls stand and the loft's deck sits, in art cells. */
const WALL_H = rules.WALL_ROWS * rules.TILE;
const DECK_Z = 32;
const SLAB = 6;
const PAD = 12;

/** Where a point of the room lands on screen, in art cells from the back corner. */
export function project(x: number, y: number, z = 0): { readonly x: number; readonly y: number } {
  return { x: (x - y) * HALF_W, y: (x + y) * HALF_H - z };
}

/** The drawing's size and where the back corner sits in it. */
export function worldOf(layout: rules.Layout): { readonly w: number; readonly h: number; readonly ox: number; readonly oy: number; readonly depth: number } {
  const depth = rules.floorRows(layout);
  const above = WALL_H + (layout.loft ? 24 : 0);
  return { w: (rules.COLS + depth) * HALF_W + PAD * 2, h: above + (rules.COLS + depth) * HALF_H + SLAB + PAD * 2, ox: depth * HALF_W + PAD, oy: above + PAD, depth };
}

/**
 * Where a standing piece of furniture is drawn: the box of its art as it faces, from the back corner.
 * A flat one (a rug) lies under everything else on its surface; the rest are layered by `layersOf`.
 */
export function drawnAt(standing: rules.Standing, item: Pick<rules.RoomItem, 'art'>): { readonly left: number; readonly top: number; readonly w: number; readonly h: number; readonly flat: boolean } {
  const rows = item.art.type === 'pixels' ? rules.sizeOf(item.art, standing.turn).h : HALF_H * 2;
  const wide = (standing.w + standing.h) * HALF_W;
  const tall = rows - (standing.w + standing.h) * HALF_H;
  const lofted = standing.surface === 'loft';
  const x = standing.x + (lofted ? rules.LOFT.x : 0);
  const y = standing.y + (lofted ? rules.LOFT.y : 0);
  const at = project(x, y, lofted ? DECK_Z : 0);
  return { left: at.x - standing.h * HALF_W, top: at.y - tall, w: wide, h: rows, flat: tall <= 3 };
}

/** The floor something stands on, seen from above: from its back corner to its front one, in tiles. */
interface Box {
  readonly id: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * Whether `a` is drawn before `b`: it ends where `b` begins along one side of the room and is not past
 * it along the other (two that are, stand apart on the screen and never cover each other).
 */
const behind = (a: Box, b: Box): boolean => (a.x1 <= b.x0 && b.y1 > a.y0) || (a.y1 <= b.y0 && b.x1 > a.x0);

/**
 * The order to draw what stands on one surface, back to front. The room is seen from its front
 * corner, so no one number sorts it: a long bed along the back wall is behind the chair in front of
 * it whatever their far corners add up to. Each is drawn once all that is behind it has been; among
 * those free to go next, the one nearest the back corner goes first. `before` names orders the floor
 * does not show (the loft's deck is over what stands under it), and where it speaks of two things it
 * is the order: the deck is over its own front post, which the floor alone would put in front of it.
 */
export function backToFront(boxes: readonly Box[], before: (a: Box, b: Box) => boolean = () => false): string[] {
  const left = [...boxes].sort((a, b) => a.x1 + a.y1 - (b.x1 + b.y1) || a.x0 + a.y0 - (b.x0 + b.y0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const first = (a: Box, b: Box): boolean => before(a, b) || (!before(b, a) && behind(a, b));
  const out: string[] = [];
  while (left.length > 0) {
    const free = left.findIndex((b) => !left.some((a) => a !== b && first(a, b)));
    // A ring of pieces each behind the next cannot stand on one floor; if one is ever handed in, it is cut at the back.
    const [next] = left.splice(free === -1 ? 0 : free, 1);
    if (next) out.push(next.id);
  }
  return out;
}

/** The layer of everything that stands in a room: each piece by its id, the loft (its deck and all on it), its three posts and the owner. */
export interface Layers {
  readonly pieces: ReadonlyMap<string, number>;
  readonly loft: number;
  readonly posts: readonly number[];
  readonly me: number;
  /** The same for each tile of `more`: the roommates of a shared room. */
  readonly more: readonly number[];
}

/** Where the loft's three posts stand: the corner by the long wall, the one by the short wall, and the front one. */
export const POSTS: ReadonlyArray<{ readonly x: number; readonly y: number }> = [
  { x: rules.LOFT.x + rules.LOFT.w, y: rules.LOFT.y },
  { x: rules.LOFT.x, y: rules.LOFT.y + rules.LOFT.h },
  { x: rules.LOFT.x + rules.LOFT.w, y: rules.LOFT.y + rules.LOFT.h },
];
/** Flat pieces lie on the floor under everything that stands; the first standing layer is over them. */
/** How far right of the deck its shadow falls on the floor, in cells: the light is the furniture's (iso.ts, NOON). */
const DECK_SHADE = 17;
const FLAT_LAYER = 9;
const FIRST_LAYER = 10;
const LOFT_ID = ' loft';
const ME_ID = ' me';
const MORE_ID = ' more';
const POST_ID = ' post';

/**
 * The layer each thing in a room is drawn on. On the floor: the pieces, the owner, the loft's posts and
 * the loft itself, which is one layer over whatever stands under its deck. On the deck: the pieces
 * there, layered among themselves inside the loft's layer. `flat` names the pieces that lie flat.
 */
export function layersOf(layout: rules.Layout, standing: readonly rules.Standing[], flat: ReadonlySet<string>, me: Tile | null, more: readonly Tile[] = []): Layers {
  const box = (id: string, x: number, y: number, w: number, h: number): Box => ({ id, x0: x, y0: y, x1: x + w, y1: y + h });
  const deck = box(LOFT_ID, rules.LOFT.x, rules.LOFT.y, rules.LOFT.w, rules.LOFT.h);
  const under = (a: Box): boolean => a.x0 < deck.x1 && deck.x0 < a.x1 && a.y0 < deck.y1 && deck.y0 < a.y1;
  const floor: Box[] = [];
  const up: Box[] = [];
  for (const s of standing) {
    if (flat.has(s.itemId)) continue;
    if (s.surface === 'floor') floor.push(box(s.itemId, s.x, s.y, s.w, s.h));
    if (s.surface === 'loft') up.push(box(s.itemId, s.x, s.y, s.w, s.h));
  }
  if (me) floor.push(box(ME_ID, me.x, me.y, 1, 1));
  more.forEach((who, i) => floor.push(box(`${MORE_ID}${i}`, who.x, who.y, 1, 1)));
  if (layout.loft) floor.push(deck, ...POSTS.map((post, i) => box(`${POST_ID}${i}`, post.x, post.y, 0, 0)));
  // The deck rests on its posts and is over all that stands under it, however far that reaches out.
  const order = backToFront(floor, (a, b) => b.id === LOFT_ID && (a.id.startsWith(POST_ID) || under(a)));
  const at = new Map(order.map((id, i) => [id, FIRST_LAYER + i]));
  const pieces = new Map<string, number>();
  for (const s of standing) {
    if (s.surface === 'floor') pieces.set(s.itemId, flat.has(s.itemId) ? FLAT_LAYER : (at.get(s.itemId) ?? FIRST_LAYER));
    if (s.surface === 'loft' && flat.has(s.itemId)) pieces.set(s.itemId, 1);
  }
  backToFront(up).forEach((id, i) => pieces.set(id, 2 + i));
  return { pieces, loft: at.get(LOFT_ID) ?? FIRST_LAYER, posts: POSTS.map((_, i) => at.get(`${POST_ID}${i}`) ?? FIRST_LAYER), me: at.get(ME_ID) ?? FIRST_LAYER, more: more.map((_, i) => at.get(`${MORE_ID}${i}`) ?? FIRST_LAYER) };
}

interface Tile {
  readonly x: number;
  readonly y: number;
}

/** The free tiles a character can stand on, the best first: at the front, nearest the middle. */
function freeTiles(view: Pick<rules.RoomView, 'layout' | 'standing'>): Tile[] {
  const out: Tile[] = [];
  for (let y = rules.floorRows(view.layout) - 1; y >= 0; y--) {
    for (const x of [3, 4, 2, 5, 1, 6, 0, 7]) {
      if (rules.spotProblem(view.layout, view.standing, { kind: 'furniture', w: 1, h: 1 }, { surface: 'floor', x, y }) === null) out.push({ x, y });
    }
  }
  return out;
}

/** The tile the owner's character stands on. Null in a packed room. */
export const standingTile = (view: Pick<rules.RoomView, 'layout' | 'standing'>): Tile | null => freeTiles(view)[0] ?? null;

/**
 * Where `n` roommates stand in the room they share: one alone where the owner of a room would, more round
 * the middle of the floor and apart on the screen, so nobody hides behind anybody. Fewer than `n` in a
 * packed room.
 */
export function standingTiles(view: Pick<rules.RoomView, 'layout' | 'standing'>, n: number): Tile[] {
  const free = freeTiles(view);
  if (n <= 1) return free.slice(0, n);
  const far = (a: Tile): number => Math.hypot(a.x - rules.COLS / 2, a.y - rules.floorRows(view.layout) / 2);
  free.sort((a, b) => far(a) - far(b));
  const out: Tile[] = [];
  // How many tiles apart, along the room and across it: closer only where the floor is too full for it.
  for (const apart of [3, 2, 1]) {
    for (const at of free) {
      if (out.length < n && out.every((b) => Math.abs(at.x - b.x) + Math.abs(at.y - b.y) >= apart && !(at.x - b.x === at.y - b.y && Math.abs(at.x - b.x) < 2))) out.push(at);
    }
  }
  return out;
}

// ---- The window --------------------------------------------------------------------------------------

/** What falls past the window, in cells of its drawing. */
const FALLS = {
  snow: { d: 'M9 13h2v2h-2zM17 34h1v1h-1zM24 17h1v1h-1zM12 41h1v1h-1zM26 38h2v2h-2zM38 13h1v1h-1zM44 34h2v2h-2zM52 18h2v2h-2zM55 40h1v1h-1zM37 40h1v1h-1zM48 9h1v1h-1zM20 8h1v1h-1z', fill: '#fff' },
  rain: { d: 'M9 8h1v5h-1zM15 20h1v5h-1zM22 9h1v5h-1zM26 32h1v5h-1zM11 36h1v5h-1zM19 41h1v4h-1zM37 12h1v5h-1zM43 34h1v5h-1zM49 8h1v5h-1zM54 18h1v5h-1zM56 38h1v5h-1zM39 40h1v5h-1z', fill: '#cfe2ff' },
  leaves: { d: 'M26 36h2v1h-2zM12 39h1v2h-1zM36 38h2v1h-2zM28 42h1v1h-1z', fill: '#ffa23f' },
} as const;

/** What is outside: the sky for the hour, a tree for the season, and the campus's own weather. */
export function WindowView({ sky }: { readonly sky: rules.Sky }): ReactElement {
  const { season, light, weather, white } = sky;
  const moon = sky.moon !== undefined;
  const art = useMemo(() => windowArt({ season, light, weather, white, moon }), [season, light, weather, white, moon]);
  const gray = weather !== undefined && weather !== 'clear';
  // With no report of the weather, a winter is a white one.
  const falls = weather === 'snow' || (weather === undefined && season === 'winter') ? FALLS.snow : weather === 'rain' ? FALLS.rain : season === 'fall' && !gray ? FALLS.leaves : null;
  return (
    <span className="rm-window" role="img" aria-label={`Outside: ${season}, ${light}${gray ? `, ${weather}` : ''}`}>
      <Pixels art={art} />
      {falls ? (
        <svg className="ac-pixels" viewBox="0 0 64 64" shapeRendering="crispEdges" aria-hidden="true">
          <path className="rm-fall" d={falls.d} fill={falls.fill} />
        </svg>
      ) : null}
    </span>
  );
}

// ---- The board it is moved on ------------------------------------------------------------------------

export interface Camera {
  readonly k: number;
  readonly x: number;
  readonly y: number;
}
interface Size {
  readonly w: number;
  readonly h: number;
}
/** How far past the room the board may be dragged to look along the building, in art cells: up to the viewer's own room, down to the lowest friend. */
export interface Reach {
  readonly up: number;
  readonly down: number;
}
/** The sky over the horizon that can be looked up at, in art cells. */
const SKY_UP = 84;
const NO_REACH: Reach = { up: 0, down: 0 };
/** How far out the board zooms, against the view it opens with: far enough to see a few floors at once. */
const ZOOM_OUT = 0.6;

/** The view a room opens with: all of it on a wide screen, a little larger than the screen is wide on a phone held upright. */
export function fitCamera(screen: Size, world: Size): Camera {
  const contain = Math.min(screen.w / world.w, (screen.h * 0.72) / world.h);
  // Upright, the empty edge round the room may hang off the sides; the room itself may not.
  const k = screen.h > screen.w ? Math.min(contain * 1.12, (screen.h * 0.6) / world.h, screen.w / (world.w - PAD * 2 + 4)) : contain;
  return { k, x: (screen.w - world.w * k) / 2, y: (screen.h - world.h * k) * (screen.h > screen.w ? 0.5 : 0.42) };
}

/** A part of the world, in its own cells. */
export interface Area {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The view from across the street: all of `box`, clear of the keys over and under it. */
export function wholeCamera(screen: Size, box: Area): Camera {
  const top = 76;
  const under = 132;
  const k = Math.min(screen.w / (box.x1 - box.x0), Math.max(1, screen.h - top - under) / (box.y1 - box.y0));
  return { k, x: (screen.w - (box.x0 + box.x1) * k) / 2, y: top + (screen.h - top - under - (box.y1 - box.y0) * k) / 2 - box.y0 * k };
}

/** Keep the camera inside its zoom, and at least a third of the room, or of the floors in reach, on the screen. */
export function clampCamera(camera: Camera, base: number, screen: Size, world: Size, reach: Reach = NO_REACH, least = base * ZOOM_OUT): Camera {
  const k = Math.min(base * 3, Math.max(least, camera.k));
  const keep = 0.35;
  const x = Math.min(screen.w * (1 - keep), Math.max(screen.w * keep - world.w * k, camera.x));
  const y = Math.min(screen.h * (1 - keep) + reach.up * k, Math.max(screen.h * keep - (world.h + reach.down) * k, camera.y));
  return { k, x, y };
}

/** How many floors a view travels at most when it arrives from another room: the move is felt, a long one is not sat through. */
const GLIDE_FLOORS = 2;
const GLIDE_MS = 4000;
/** The floor the last room on the board was on, and when it left: the next room's view starts there and glides over. */
let lastRoom: { readonly floor: number; readonly at: number } | null = null;

/**
 * How far from its resting place a room's view starts, in floors: a room reached from another floor of
 * the same building is come to from that side, so the building is felt to stand still. Up is positive.
 */
export function glideFrom(floor: number, last: { readonly floor: number; readonly at: number } | null, now: number): number {
  const from = last && now - last.at < GLIDE_MS ? last.floor : floor > 0 ? 0 : floor;
  return Math.max(-GLIDE_FLOORS, Math.min(GLIDE_FLOORS, floor - from));
}

interface Board {
  readonly camera: Camera | null;
  readonly screen: Size;
  /** True while the view is easing to its place after arriving from another floor. */
  readonly gliding: boolean;
  readonly settled: () => void;
  readonly handlers: {
    readonly onPointerDown: (e: ReactPointerEvent) => void;
    readonly onPointerMove: (e: ReactPointerEvent) => void;
    readonly onPointerUp: (e: ReactPointerEvent) => void;
    readonly onPointerCancel: (e: ReactPointerEvent) => void;
    readonly onClickCapture: (e: ReactMouseEvent) => void;
  };
  readonly zoom: (by: number) => void;
  /** Step back until `whole` is on the screen, or come back to the room. */
  readonly away: boolean;
  readonly stepBack: () => void;
}

/** Drag to move, pinch or wheel to zoom. A drag is not a tap: the press under it is dropped. `floor` is where the room is in the viewer's building, or null when it is not in it. */
function useBoard(ref: RefObject<HTMLDivElement | null>, world: Size, reach: Reach, floor: number | null, whole: Area): Board {
  const [camera, setCamera] = useState<Camera | null>(null);
  const [gliding, setGliding] = useState(false);
  const [away, setAway] = useState(false);
  const [screen, setScreen] = useState<Size>({ w: 0, h: 0 });
  const base = useRef(1);
  const size = useRef<Size>({ w: 0, h: 0 });
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const moved = useRef(false);
  const arrived = useRef(false);
  const starting = useRef(false);
  const origin = useRef<typeof lastRoom | undefined>(undefined);
  const { w, h } = world;
  const { up, down } = reach;
  const least = useCallback((): number => Math.min(base.current * ZOOM_OUT, wholeCamera(size.current, whole).k), [whole]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let frame = 0;
    if (origin.current === undefined) origin.current = lastRoom;
    const fit = (): void => {
      size.current = { w: el.clientWidth, h: el.clientHeight };
      setScreen(size.current);
      const next = fitCamera(size.current, { w, h });
      base.current = next.k;
      if (!arrived.current) {
        arrived.current = true;
        const still = floor === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const shift = still ? 0 : glideFrom(floor, origin.current ?? null, performance.now());
        if (shift !== 0) {
          // Start where the last room was, then let the view travel to this one.
          starting.current = true;
          setCamera({ ...next, y: next.y + shift * STORY * next.k });
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
              starting.current = false;
              setGliding(true);
              setCamera((was) => (was && !moved.current ? fitCamera(size.current, { w, h }) : was));
            });
          });
          return;
        }
      }
      if (starting.current) return; // the first frames of an arrival: the view is about to travel to its place
      // A board the player has moved keeps its place through a resize; one they have not is fitted again.
      setCamera((was) => (was && moved.current ? clampCamera(was, next.k, size.current, { w, h }, { up, down }, least()) : next));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      if (starting.current) arrived.current = false; // cut short before it began: the next run starts it again
      starting.current = false;
      watch.disconnect();
    };
  }, [ref, w, h, up, down, floor, least]);

  useEffect(() => {
    if (floor === null) return undefined;
    return () => {
      lastRoom = { floor, at: performance.now() };
    };
  }, [floor]);

  const zoomAt = useCallback(
    (by: number, cx: number, cy: number): void => {
      moved.current = true;
      setGliding(false);
      setCamera((was) => {
        if (!was) return was;
        const k = Math.min(base.current * 3, Math.max(least(), was.k * by));
        const ratio = k / was.k;
        return clampCamera({ k, x: cx - (cx - was.x) * ratio, y: cy - (cy - was.y) * ratio }, base.current, size.current, { w, h }, { up, down }, least());
      });
    },
    [w, h, up, down, least],
  );

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // React's wheel listener is passive, and the page must not scroll under the board.
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - box.left, e.clientY - box.top);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [ref, zoomAt]);

  const spread = (): { d: number; cx: number; cy: number } | null => {
    const [a, b] = [...touches.current.values()];
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 } : null;
  };

  const stepBack = (): void => {
    moved.current = !away;
    setAway(!away);
    setGliding(true);
    setCamera(away ? fitCamera(size.current, { w, h }) : wholeCamera(size.current, whole));
  };

  return {
    camera,
    screen,
    gliding,
    settled: () => setGliding(false),
    away,
    stepBack,
    zoom: (by) => zoomAt(by, size.current.w / 2, size.current.h / 2),
    handlers: {
      onPointerDown: (e) => {
        if (touches.current.size === 0) dragged.current = false;
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      },
      onPointerMove: (e) => {
        const was = touches.current.get(e.pointerId);
        if (!was) return;
        // A mouse let go over the controls never told the room: with no button down, the drag is over.
        if (e.pointerType === 'mouse' && e.buttons === 0) {
          touches.current.delete(e.pointerId);
          return;
        }
        const before = spread();
        touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.current.size >= 2 && before) {
          const after = spread();
          if (!after || before.d === 0) return;
          dragged.current = true;
          const box = ref.current?.getBoundingClientRect();
          zoomAt(after.d / before.d, after.cx - (box?.left ?? 0), after.cy - (box?.top ?? 0));
          return;
        }
        const dx = e.clientX - was.x;
        const dy = e.clientY - was.y;
        if (!dragged.current && Math.hypot(dx, dy) < 6) {
          touches.current.set(e.pointerId, was); // not a drag yet: keep measuring from where the press began
          return;
        }
        dragged.current = true;
        moved.current = true;
        setGliding(false);
        setCamera((c) => (c ? clampCamera({ ...c, x: c.x + dx, y: c.y + dy }, base.current, size.current, { w, h }, { up, down }, least()) : c));
      },
      onPointerUp: (e) => {
        touches.current.delete(e.pointerId);
      },
      onPointerCancel: (e) => {
        touches.current.delete(e.pointerId);
      },
      onClickCapture: (e) => {
        // From across the street the pieces are too small to press: a tap on the room goes back to it.
        if (away && !dragged.current && e.target instanceof Element && !e.target.closest('.rm-side, .rm-out-home, .rp-street')) {
          e.preventDefault();
          e.stopPropagation();
          stepBack();
          return;
        }
        if (!dragged.current) return;
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      },
    },
  };
}

// ---- Sliding a piece where it stands -----------------------------------------------------------------

/** How far a press on the picked piece travels before it is a slide and not a tap, in screen pixels. */
const SLIDE_AFTER = 6;
/** The arrow keys, as steps along the room: right and left along the long wall, down and up along the short one. */
const KEY_STEPS: Readonly<Record<string, readonly [number, number]>> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

/** How far across the floor a slide across the screen is, in tiles: `dx` and `dy` are in art cells. */
export function floorShift(dx: number, dy: number): { readonly x: number; readonly y: number } {
  return { x: (dx / HALF_W + dy / HALF_H) / 2, y: (dy / HALF_H - dx / HALF_W) / 2 };
}

/** The same on the long wall, which leans down to the right one cell in two: along it, and down it. */
export function wallShift(dx: number, dy: number): { readonly x: number; readonly y: number } {
  return { x: dx / rules.TILE, y: (dy - dx / 2) / rules.TILE };
}

/** The kind of piece that is slid on a surface: a wall piece hangs, furniture stands. */
const slides = (piece: Pick<rules.Standing, 'surface' | 'w' | 'h'>): { readonly kind: 'wall' | 'furniture'; readonly w: number; readonly h: number } => ({ kind: piece.surface === 'wall' ? 'wall' : 'furniture', w: piece.w, h: piece.h });

/** Where a piece slid `by` so many tiles is shown: on the nearest step, kept on its surface, and whether it can stand there. */
export function slideTo(view: Pick<rules.RoomView, 'layout' | 'standing'>, piece: rules.Standing, by: { readonly x: number; readonly y: number }): { readonly x: number; readonly y: number; readonly fits: boolean } {
  const grid = rules.gridOf(piece.surface, view.layout);
  const x = Math.min(Math.max(0, grid.w - piece.w), Math.max(0, rules.snap(piece.x + by.x)));
  const y = Math.min(Math.max(0, grid.h - piece.h), Math.max(0, rules.snap(piece.y + by.y)));
  const others = view.standing.filter((s) => s.itemId !== piece.itemId);
  return { x, y, fits: rules.spotProblem(view.layout, others, slides(piece), { surface: piece.surface, x, y }) === null };
}

interface Slid {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly fits: boolean;
}

/**
 * The picked piece under a finger: pressed and dragged it slides over the floor, or along the wall, a
 * quarter of a tile at a time, and let go it stays on the nearest step where it fits (or goes back when nothing near is
 * free). `scale` is how large the room is drawn. The board under it stays where it is meanwhile.
 */
function useSlide(view: Pick<rules.RoomView, 'layout' | 'standing'>, mover: rules.Standing | null, scale: number, taps: { readonly [K in 'onMove' | 'onNudge' | 'onTurn']: SceneProps[K] | undefined }): { readonly at: Slid | null; readonly grip: Grip | null } {
  const [slid, setSlid] = useState<Slid | null>(null);
  const press = useRef<{ pointer: number; x: number; y: number; from: rules.Standing; moved: boolean; /** The step it is over now. */ over: string } | null>(null);
  const wasSlide = useRef(false);
  // Locked, turned, stepped or put away with a finger still on it: that finger has let go of it, or the
  // next press would find the piece held for good.
  const where = mover ? `${mover.itemId} ${mover.surface} ${mover.x} ${mover.y} ${mover.turn}` : '';
  useEffect(
    () => () => {
      press.current = null;
      setSlid(null);
    },
    [where],
  );
  if (!mover) return { at: null, grip: null };
  const at = slid && slid.id === mover.itemId ? slid : null;
  const reach = (e: ReactPointerEvent, from: rules.Standing, start: { x: number; y: number }): ReturnType<typeof slideTo> => slideTo(view, from, (from.surface === 'wall' ? wallShift : floorShift)((e.clientX - start.x) / scale, (e.clientY - start.y) / scale));
  const { onMove, onNudge, onTurn } = taps;
  return {
    at,
    grip: {
      itemId: mover.itemId,
      fits: at?.fits ?? true,
      held: at !== null,
      slid: () => {
        const was = wasSlide.current;
        wasSlide.current = false;
        return was;
      },
      handlers: {
        onPointerDown: (e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (press.current) {
            e.stopPropagation(); // one finger has it: a second one on it is neither a slide nor a pinch
            return;
          }
          wasSlide.current = false;
          press.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, from: mover, moved: false, over: `${mover.x} ${mover.y}` };
          e.currentTarget.setPointerCapture(e.pointerId);
        },
        onPointerMove: (e) => {
          const p = press.current;
          if (!p || p.pointer !== e.pointerId) return;
          e.stopPropagation(); // the board stays put while a piece is slid over it
          if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < SLIDE_AFTER) return;
          p.moved = true;
          wasSlide.current = true;
          const next = reach(e, p.from, p);
          const over = `${next.x} ${next.y}`;
          if (over !== p.over) feel('pick'); // a tick for every step it passes
          p.over = over;
          setSlid((was) => (was && was.id === p.from.itemId && was.x === next.x && was.y === next.y && was.fits === next.fits ? was : { id: p.from.itemId, ...next }));
        },
        onPointerUp: (e) => {
          const p = press.current;
          if (!p || p.pointer !== e.pointerId) return;
          press.current = null;
          if (!p.moved) return;
          const last = reach(e, p.from, p);
          const others = view.standing.filter((s) => s.itemId !== p.from.itemId);
          const drop = rules.nearestFit(view.layout, others, slides(p.from), { surface: p.from.surface, x: last.x, y: last.y, turn: p.from.turn });
          setSlid(null);
          if (drop && (drop.x !== p.from.x || drop.y !== p.from.y)) onMove?.(p.from.itemId, drop);
        },
        onPointerCancel: (e) => {
          if (press.current?.pointer !== e.pointerId) return;
          press.current = null;
          setSlid(null);
        },
        onKeyDown: (e) => {
          if (e.metaKey || e.ctrlKey || e.altKey) return;
          const step = KEY_STEPS[e.key];
          if (step) {
            e.preventDefault();
            onNudge?.(mover.itemId, step[0], step[1]);
          } else if (e.key === 'r' || e.key === 'R') {
            e.preventDefault();
            onTurn?.(mover.itemId);
          }
        },
      },
    },
  };
}

// ---- The scene ---------------------------------------------------------------------------------------

function Piece({ item, turn = 0 }: { readonly item: Pick<rules.RoomItem, 'art'>; readonly turn?: rules.Turn }): ReactNode {
  if (item.art.type !== 'pixels') return null;
  return <Pixels art={turn === 0 ? item.art : { ...item.art, ...rules.viewOf(item.art, turn) }} />;
}

/** The picked piece while its owner can slide it where it is: it takes a drag and the arrow keys, and its footprint is lit. */
export interface Grip {
  readonly itemId: string;
  /** False while it is held somewhere it cannot stand. */
  readonly fits: boolean;
  /** True while a finger has it. */
  readonly held: boolean;
  readonly handlers: {
    readonly onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => void;
    readonly onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => void;
    readonly onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => void;
    readonly onPointerCancel: (e: ReactPointerEvent<HTMLButtonElement>) => void;
    readonly onKeyDown: (e: ReactKeyboardEvent<HTMLButtonElement>) => void;
  };
  /** Whether the press that just ended was a slide: its click is then not a tap on the piece. */
  readonly slid: () => boolean;
}

/** What a room is drawn from: its picture, the sky in its window and who stands in it. */
export type Drawn = Pick<rules.RoomView, 'layout' | 'floor' | 'wallpaper' | 'sky' | 'owner'> & {
  readonly standing: readonly rules.Standing[];
  readonly items: ReadonlyArray<Pick<rules.RoomItem, 'id' | 'kind' | 'name' | 'rarity' | 'art' | 'w' | 'h'>>;
  readonly stamps?: readonly rules.RoomStamp[];
};

interface ArtProps {
  /** The things in the owner's own room that open the rest of Afterclass (§13). Nobody else's room has any. */
  readonly places?: PlacesProps | undefined;
  readonly room: Drawn;
  /** Everyone in a room that is shared (docs/HOUSEHOLD.md §5). Left out, its owner is. */
  readonly people?: readonly platform.PlayerCard[] | undefined;
  /** Drawn on the room from its back corner, under its furniture: a shared room's dust or shine. */
  readonly extra?: ReactNode;
  /** The piece that is lit: looked at, or being placed. */
  readonly picked?: string | null;
  /** The empty tile the owner tapped, waiting for a piece from the tray. */
  readonly target?: rules.Spot | null;
  /** The picked piece, when its owner can slide it. */
  readonly grip?: Grip | null;
  /** The loft is looked through, so what stands under its deck shows and can be pressed. */
  readonly see?: boolean;
  /** A picture of a room: its pieces are drawn, never buttons, so the page has one room to press. */
  readonly still?: boolean;
  /** The light is on: the hour is off the room, so what is being placed, or tried from the shop, shows its own colors. */
  readonly lit?: boolean;
  readonly onPiece?: (itemId: string) => void;
  /** A tap on an empty floor tile. */
  readonly onTile?: (spot: rules.Spot) => void;
  readonly onBoard?: () => void;
  /** A tap on the loft's deck. */
  readonly onLoft?: () => void;
  readonly onStamp?: (handle: string) => void;
  /** A tap on the count of stamps the wall has no room for. */
  readonly onStamps?: () => void;
  readonly pickedStamp?: string | null;
  readonly stampInk?: Readonly<Record<rules.StampId, string>>;
}

export type SceneProps = Omit<ArtProps, 'room' | 'see' | 'still' | 'onLoft' | 'grip'> & {
  /** A shared room has no owner's side, no stamps and nobody's building round it (docs/HOUSEHOLD.md §5). */
  readonly view: Drawn & Pick<rules.RoomView, 'mine'> & Partial<Pick<rules.RoomView, 'building' | 'own' | 'hall'>>;
  /** More keys for the column down the right edge, over the ones the drawing has. */
  readonly aside?: ReactNode;
  /** The owner let go of the picked piece somewhere new on its surface. */
  readonly onMove?: (itemId: string, spot: rules.Spot) => void;
  /** An arrow key on the picked piece: one step along the room, `dx` toward the front right, `dy` toward the front left. */
  readonly onNudge?: (itemId: string, dx: number, dy: number) => void;
  /** The turn key on the picked piece. */
  readonly onTurn?: (itemId: string) => void;
};

/**
 * What the short wall holds: two rows of four, or the one row that shows over a loft. When there are more
 * stamps than places, the last place counts the rest and opens the whole list, so none is out of reach.
 */
export function stampWall<T>(stamps: readonly T[], loft: boolean): { readonly shown: readonly T[]; readonly more: number } {
  const places = loft ? 4 : 8;
  if (stamps.length <= places) return { shown: stamps, more: 0 };
  return { shown: stamps.slice(0, places - 1), more: stamps.length - (places - 1) };
}

const BARE_WALL: CSSProperties = { background: '#33408c' };
/** Boards along the long wall, the joints of one row half way along the next. */
const BARE_FLOOR: CSSProperties = {
  background: [
    // A joint is one board high: a quarter turn of ink with its corner a pixel along and a board down.
    'conic-gradient(from 270deg at 1px 14px, #7c4425 90deg, transparent 0) 0 0 / 84px 28px',
    'conic-gradient(from 270deg at 1px 14px, #7c4425 90deg, transparent 0) 42px 14px / 84px 28px',
    'linear-gradient(#efb877 1px, transparent 1px) 0 1px / 100% 14px',
    'linear-gradient(#7c4425 1px, transparent 1px) 0 0 / 100% 14px',
    'linear-gradient(#c07f4a 0 14px, #b57341 14px 28px) 0 0 / 100% 28px',
  ].join(', '),
};
/** The item patterns are sized for a banner; a floor or a wall shows them at the room's scale. */
const PATTERN_SCALE = 8 / 14;

function Surface({ art, bare, w, h }: { readonly art: Art.PatternArt | null; readonly bare: CSSProperties; readonly w: number; readonly h: number }): ReactElement {
  return <span className="rm-paint" style={{ ...(art ? patternStyle(art) : bare), width: w / PATTERN_SCALE, height: h / PATTERN_SCALE, transform: `scale(${PATTERN_SCALE})` }} aria-hidden="true" />;
}

/** The owner's character. Their shadow lies in the floor's one layer of shadows, with the furniture's. */
function Character({ card }: { readonly card: platform.PlayerCard }): ReactElement {
  return <RoomPerson look={card.look} />;
}

const CORK = corkArt();
/** The laptop on its tile of the floor: as wide as the tile, standing on its front corner. */
const laptopBox = (at: { readonly x: number; readonly y: number }): readonly [number, number, number, number] => {
  const tall = LAPTOP.rows.length / 2;
  return [at.x - HALF_W, at.y + HALF_H * 2 - tall, HALF_W * 2, tall];
};

const px = (left: number, top: number, w: number, h: number, z?: number): CSSProperties => ({ left, top, width: w, height: h, ...(z !== undefined ? { zIndex: z } : {}) });
/** A flat sheet laid on a plane of the room: which way each of its edges runs on screen, and where its corner lands. */
const plane = (a: number, b: number, c: number, d: number, at: { readonly x: number; readonly y: number }): string => `matrix(${a}, ${b}, ${c}, ${d}, ${at.x}, ${at.y})`;

/** Whether the loft has to be looked through for what the owner is doing to show: a piece or a tile under its deck is the one in hand. */
export function looksUnder(room: Pick<Drawn, 'layout' | 'standing'>, picked: string | null, target: rules.Spot | null): boolean {
  if (!room.layout.loft) return false;
  const piece = picked ? room.standing.find((s) => s.itemId === picked) : undefined;
  if (piece && rules.underLoft(room.layout, piece)) return true;
  return target !== null && rules.underLoft(room.layout, { ...target, w: 1, h: 1 });
}

/**
 * One room, drawn from its back corner: the walls, the floor, the loft and every piece. It is the room
 * being played, or `still`: a picture of a room (the viewer's own, seen through over a friend's).
 */
function RoomArt({ room, people = [room.owner], extra, picked = null, target = null, grip = null, see = false, still = false, lit = false, onPiece, onTile, onBoard, onLoft, onStamp, onStamps, pickedStamp = null, stampInk, places }: ArtProps): ReactElement {
  const id = useId();
  const depth = rules.floorRows(room.layout);
  const byId = new Map(room.items.map((i) => [i.id, i]));
  const pins = room.standing.filter((s) => s.surface === 'board');
  // The laptop is on the desk it came on, or on the floor beside its owner while that desk is put away.
  const desk = room.standing.some((s) => s.itemId === LAPTOP_ON);
  const tilesOf = standingTiles(room, people.length + (places && !desk ? 1 : 0));
  const spots = tilesOf.slice(0, people.length);
  const laptopAt = places && !desk ? tilesOf[people.length] : undefined;
  const T = rules.TILE;
  const long = rules.COLS * T;
  const short = depth * T;
  // A tile with any part of a piece on it is not an empty one: pieces stand on quarters of a tile.
  const taken = (x: number, y: number): boolean => rules.spotProblem(room.layout, room.standing, { kind: 'furniture', w: 1, h: 1 }, { surface: 'floor', x, y }) !== null;
  const drawn = new Map<string, ReturnType<typeof drawnAt>>();
  for (const s of room.standing) {
    const item = byId.get(s.itemId);
    if (item && (s.surface === 'floor' || s.surface === 'loft')) drawn.set(s.itemId, drawnAt(s, item));
  }
  const deskAt = drawn.get(LAPTOP_ON);
  const floorLaptop = laptopAt ? project(laptopAt.x, laptopAt.y) : null;
  const laptopTop = deskAt ? { x: deskAt.left + deskAt.w / 2 + 3, y: deskAt.top + deskAt.h * 0.12 } : floorLaptop ? { x: floorLaptop.x, y: floorLaptop.y } : null;
  const layers = layersOf(room.layout, room.standing, new Set([...drawn].filter(([, at]) => at.flat).map(([id]) => id)), null, tilesOf);
  const held = grip ? (room.standing.find((s) => s.itemId === grip.itemId) ?? null) : null;

  /** The empty tiles of the floor, each one a place to put something. */
  const tiles = (): ReactNode[] => {
    const out: ReactNode[] = [];
    for (let y = 0; y < depth; y++) {
      for (let x = 0; x < rules.COLS; x++) {
        const aimed = target?.surface === 'floor' && target.x === x && target.y === y;
        if (!aimed && (!onTile || taken(x, y))) continue;
        out.push(<button key={`${x}:${y}`} type="button" className="rm-tile" style={px(x * T, y * T, T, T)} {...(aimed ? { 'data-aimed': '' } : {})} onClick={() => onTile?.({ surface: 'floor', x, y })} aria-label={`Empty tile, column ${x + 1}, row ${y + 1}`} />);
      }
    }
    return out;
  };

  /** A piece where it stands: a button in the room being played, a drawing in a picture of one. */
  const piece = (s: rules.Standing, item: Drawn['items'][number], style: CSSProperties): ReactElement => {
    if (still) {
      return (
        <span key={s.itemId} className="rm-still" style={style}>
          <Piece item={item} turn={s.turn} />
        </span>
      );
    }
    const gripped = grip?.itemId === s.itemId ? grip : null;
    const laptop = places && !places.busy && s.itemId === LAPTOP_ON ? placeKey('laptop', places) : null;
    return (
      <button
        key={s.itemId}
        type="button"
        className={laptop ? 'rm-piece rp-thing' : 'rm-piece'}
        style={style}
        onClick={() => {
          if (laptop) return laptop.onClick();
          if (gripped?.slid()) return; // the end of a slide is not a tap
          onPiece?.(s.itemId);
        }}
        disabled={!onPiece}
        {...(laptop ? { 'aria-label': laptop['aria-label'], 'aria-expanded': laptop['aria-expanded'], 'data-place': 'laptop' } : { 'aria-pressed': picked === s.itemId, 'aria-label': item.name })}
        {...(gripped ? { ...gripped.handlers, 'data-grip': gripped.held ? 'held' : '', 'data-bad': gripped.fits ? undefined : '', 'aria-keyshortcuts': 'ArrowUp ArrowDown ArrowLeft ArrowRight R' } : {})}
      >
        <Piece item={item} turn={s.turn} />
      </button>
    );
  };
  const standing = (surface: 'floor' | 'loft'): ReactNode =>
    room.standing.map((s) => {
      const item = byId.get(s.itemId);
      const at = drawn.get(s.itemId);
      if (!item || !at || s.surface !== surface) return null;
      return piece(s, item, px(at.left, at.top, at.w, at.h, layers.pieces.get(s.itemId)));
    });
  /**
   * Under the piece being slid: the quarter steps of the tiles round it, and the floor (or wall) it
   * would take, lit where it can go and marked where it cannot.
   */
  const footing = (surface: 'floor' | 'loft' | 'wall', cols: number, rows: number): ReactNode => {
    if (!grip || !held || held.surface !== surface) return null;
    const x0 = Math.max(0, Math.floor(held.x) - 1);
    const y0 = Math.max(0, Math.floor(held.y) - 1);
    const x1 = Math.min(cols, Math.ceil(held.x + held.w) + 1);
    const y1 = Math.min(rows, Math.ceil(held.y + held.h) + 1);
    return (
      <>
        <span className="rm-steps" style={px(x0 * T, y0 * T, (x1 - x0) * T, (y1 - y0) * T)} aria-hidden="true" />
        <span className="rm-foot" style={px(held.x * T, held.y * T, held.w * T, held.h * T)} data-bad={grip.fits ? undefined : ''} aria-hidden="true" />
      </>
    );
  };

  // Friends' stamps go on the short wall: two rows of four, or the one row that shows over a loft.
  const { shown: shownStamps, more: moreStamps } = stampWall(room.stamps ?? [], room.layout.loft);
  const deckAt = project(rules.LOFT.x, rules.LOFT.y, DECK_Z);
  const postAt = (i: number): CSSProperties => {
    const foot = project(POSTS[i]?.x ?? 0, POSTS[i]?.y ?? 0);
    return px(foot.x - 1, foot.y - DECK_Z, 3, DECK_Z, layers.posts[i]);
  };
  const feet = spots.map((at) => project(at.x, at.y));
  const windowAt = px(rules.WINDOW.x * T, rules.WINDOW.y * T, rules.WINDOW.w * T, rules.WINDOW.h * T);
  const corkAt = px(rules.BOARD.x * T, rules.BOARD.y * T, rules.BOARD.w * T, rules.BOARD.h * T);
  const pinned = pins.map((pin) => {
    const item = byId.get(pin.itemId);
    return item ? (
      <span key={pin.itemId} className="rm-pin" style={px(3 + (pin.x % 3) * 9, 4 + Math.floor(pin.x / 3) * 13, 8, 8)}>
        <Piece item={item} />
      </span>
    ) : null;
  });

  // What the pieces do to the room round them (docs/ROOM.md §2c): their shadows on the floor and the deck, and
  // their lamps. A room that is only a picture over another has none of it: it would darken the one under it.
  const casts = (surface: 'floor' | 'loft'): Cast[] =>
    room.standing.flatMap((s) => {
      const item = byId.get(s.itemId);
      const at = drawn.get(s.itemId);
      if (s.surface !== surface || !at || item?.art.type !== 'pixels') return [];
      return [{ id: s.itemId, left: at.left, top: at.top, art: rules.viewOf(item.art, s.turn), fine: item.art.fine ?? 1 }];
    });
  // A lamp on the wall: a point of the wall lands on the page half as far down as it is along.
  const hung = room.standing.flatMap((s): Cast[] => {
    const item = byId.get(s.itemId);
    if (s.surface !== 'wall' || item?.art.type !== 'pixels' || !item.art.light) return [];
    const fine = item.art.fine ?? 1;
    const along = s.x * T + item.art.light.at[0] / fine;
    return [{ id: s.itemId, left: s.x * T, top: s.y * T - WALL_H + along / 2, art: item.art, fine }];
  });
  const onWall = room.standing.flatMap((s) => {
    const art = s.surface === 'wall' ? byId.get(s.itemId)?.art : undefined;
    return art?.type === 'pixels' ? [{ id: s.itemId, x: s.x * T, y: s.y * T, rows: art.rows, fine: art.fine ?? 1 }] : [];
  });
  const boxOf = ({ x, y, w, h }: typeof rules.BOARD | typeof rules.WINDOW): readonly [number, number, number, number] => [x * T, y * T, w * T, h * T];
  const corner = (x: number, y: number, z = 0): readonly [number, number] => {
    const at = project(x, y, z);
    return [at.x, at.y];
  };
  const ground = [corner(0, 0), corner(rules.COLS, 0), corner(rules.COLS, depth), corner(0, depth)];
  const whole = [corner(0, 0, WALL_H), corner(rules.COLS, 0, WALL_H), corner(rules.COLS, 0), corner(rules.COLS, depth), corner(0, depth), corner(0, depth, WALL_H)];
  const deckEdge = (z: number, slip = 0): readonly (readonly [number, number])[] => {
    const { x, y, w, h } = rules.LOFT;
    return [corner(x, y, z), corner(x + w, y, z), corner(x + w, y + h, z), corner(x, y + h, z)].map(([i, j]) => [i + slip, j]);
  };
  const underfoot = feet.map((at) => [[at.x - 7, at.y + HALF_H], [at.x + 3, at.y + HALF_H - 4], [at.x + 12, at.y + HALF_H], [at.x + 3, at.y + HALF_H + 4]] as const);

  return (
    <>
      {/* The two walls, leaning back from the corner. The long one takes the pieces; friends stamp the short one. */}
      <div className="rm-wall rm-wall--side" style={{ ...px(0, 0, short, WALL_H), transform: plane(-1, 0.5, 0, 1, { x: 0, y: -WALL_H }) }}>
        <Surface art={room.wallpaper} bare={BARE_WALL} w={short} h={WALL_H} />
        {still ? null : <span className="rm-skirt" aria-hidden="true" />}
        {shownStamps.map((s, i) => (
          <button
            key={s.by.handle}
            type="button"
            className="rm-sticker"
            style={{ ...px(short - 22 - (i % 4) * 17, 1 + Math.floor(i / 4) * 17, 14, 14), ...(stampInk ? { color: stampInk[s.stamp] } : {}) }}
            aria-pressed={pickedStamp === s.by.handle}
            aria-label={`Stamp from @${s.by.handle}`}
            onClick={() => onStamp?.(s.by.handle)}
            disabled={!onStamp}
          >
            <Sprite name={s.stamp} size={10} />
          </button>
        ))}
        {moreStamps > 0 ? (
          <button
            type="button"
            className="rm-sticker rm-sticker--more"
            style={px(short - 22 - (shownStamps.length % 4) * 17, 1 + Math.floor(shownStamps.length / 4) * 17, 14, 14)}
            aria-label={`${moreStamps} more stamps`}
            onClick={() => onStamps?.()}
            disabled={!onStamps}
          >
            <Sprite name="plus" size={10} />
          </button>
        ) : null}
      </div>
      <div className="rm-wall" style={{ ...px(0, 0, long, WALL_H), transform: plane(1, 0.5, 0, 1, { x: 0, y: -WALL_H }) }}>
        <Surface art={room.wallpaper} bare={BARE_WALL} w={long} h={WALL_H} />
        {still ? null : <span className="rm-skirt" aria-hidden="true" />}
        {still ? null : <WallShades hung={onWall} built={[boxOf(rules.WINDOW), boxOf(rules.BOARD)]} />}
        {places && !places.busy ? (
          <button type="button" className="rm-fixed rp-thing" style={windowAt} {...placeKey('window', places)}>
            <WindowView sky={room.sky} />
          </button>
        ) : (
          <div className="rm-fixed" style={windowAt}>
            <WindowView sky={room.sky} />
          </div>
        )}
        {still ? (
          <span className="rm-cork" style={corkAt}>
            <Pixels art={CORK} />
            {pinned}
          </span>
        ) : (
          <button
            type="button"
            className={places && !places.busy ? 'rm-cork rp-thing' : 'rm-cork'}
            style={corkAt}
            {...(places && !places.busy ? placeKey('board', places) : { onClick: onBoard, disabled: !onBoard, 'aria-label': pins.length === 1 ? 'Corkboard, 1 pin' : `Corkboard, ${pins.length} pins` })}
          >
            <Pixels art={CORK} />
            {places ? <Flyers on={places.on} pinned={pins.map((p) => p.x)} /> : null}
            {pinned}
          </button>
        )}
        {footing('wall', rules.COLS, rules.WALL_ROWS)}
        {room.standing.map((s) => {
          const item = byId.get(s.itemId);
          if (!item || s.surface !== 'wall' || item.art.type !== 'pixels') return null;
          const { w, h } = rules.sizeOf(item.art);
          return piece(s, item, px(s.x * T, s.y * T, w, h, 2));
        })}
      </div>

      {/* The floor: a square of tiles laid flat, and the two edges of its slab. */}
      <div className="rm-floor" style={{ ...px(0, 0, long, short), transform: plane(1, 0.5, -1, 0.5, { x: 0, y: 0 }) }}>
        <Surface art={room.floor} bare={BARE_FLOOR} w={long} h={short} />
        <span className="rm-grid" aria-hidden="true" />
        {still ? null : <Beam sky={room.sky} rows={depth} />}
        {footing('floor', rules.COLS, depth)}
        {still ? null : tiles()}
      </div>
      <span className="rm-slab rm-slab--left" style={{ ...px(0, 0, long, SLAB), transform: plane(1, 0.5, 0, 1, project(0, depth)) }} aria-hidden="true" />
      <span className="rm-slab rm-slab--right" style={{ ...px(0, 0, short, SLAB), transform: plane(-1, 0.5, 0, 1, project(rules.COLS, 0)) }} aria-hidden="true" />

      {still ? null : <Shades name={`${id}floor`} casts={casts('floor')} edge={ground} z={FLAT_LAYER} also={[...underfoot, ...(room.layout.loft ? [deckEdge(0, DECK_SHADE)] : [])]} />}

      {room.layout.loft ? (
        <>
          {POSTS.map((post, i) => (
            <span key={`${post.x}:${post.y}`} className="rm-post" style={postAt(i)} aria-hidden="true" />
          ))}
          {/* The deck and what stands on it are one layer, so the whole loft is looked through at once. */}
          <div className="rm-loft" style={{ zIndex: layers.loft }} data-see={see ? '' : undefined}>
            <div className="rm-deck" style={{ ...px(0, 0, rules.LOFT.w * T, rules.LOFT.h * T), transform: plane(1, 0.5, -1, 0.5, deckAt) }} onClick={still ? undefined : onLoft}>
              {footing('loft', rules.LOFT.w, rules.LOFT.h)}
            </div>
            <span className="rm-slab rm-slab--left rm-slab--deck" style={{ ...px(0, 0, rules.LOFT.w * T, 4), transform: plane(1, 0.5, 0, 1, project(rules.LOFT.x, rules.LOFT.y + rules.LOFT.h, DECK_Z)) }} aria-hidden="true" />
            <span className="rm-slab rm-slab--right rm-slab--deck" style={{ ...px(0, 0, rules.LOFT.h * T, 4), transform: plane(-1, 0.5, 0, 1, project(rules.LOFT.x + rules.LOFT.w, rules.LOFT.y, DECK_Z)) }} aria-hidden="true" />
            {still ? null : <Shades name={`${id}deck`} casts={casts('loft')} edge={deckEdge(DECK_Z)} z={1} />}
            {standing('loft')}
          </div>
        </>
      ) : null}

      {standing('floor')}

      {feet.map((at, i) => {
        const style = px(at.x - 10, at.y + HALF_H + 2 - 28, 20, 28, layers.more[i]);
        return places && !places.busy && people[i]!.handle === room.owner.handle ? (
          <button key={people[i]!.handle} type="button" className="rm-me rp-thing" style={style} {...placeKey('you', places)}>
            <Character card={people[i]!} />
          </button>
        ) : (
          <span key={people[i]!.handle} className="rm-me" style={style} aria-hidden="true">
            <Character card={people[i]!} />
          </span>
        );
      })}
      {places && floorLaptop ? (
        places.busy ? (
          <span className="rm-me" style={px(...laptopBox(floorLaptop), layers.more[people.length])} aria-hidden="true">
            <Pixels art={LAPTOP} />
          </span>
        ) : (
          <button type="button" className="rm-me rp-thing" style={px(...laptopBox(floorLaptop), layers.more[people.length])} {...placeKey('laptop', places)}>
            <Pixels art={LAPTOP} />
          </button>
        )
      ) : null}
      {extra}

      {still ? null : <Hour name={`${id}hour`} light={room.sky.light} edge={whole} lamps={[...casts('floor'), ...casts('loft'), ...hung]} off={lit} />}
      {places && !places.busy ? (
        <>
          <PlaceCount place="window" waiting={places.waiting} at={project(rules.WINDOW.x + rules.WINDOW.w, 0, WALL_H)} />
          {laptopTop ? <PlaceCount place="laptop" waiting={places.waiting} at={laptopTop} /> : null}
        </>
      ) : null}
    </>
  );
}

const EMPTY_ROOM: rules.RoomPicture = { layout: { loft: false, nook: false }, floor: null, wallpaper: null, standing: [], items: [] };

/** The size to draw at. A box with no size (hidden, or a window squeezed shut for a moment) keeps the last one, or the whole building would be drawn again on the way back. */
export const sizeKept = (was: Size | null, now: Size): Size | null => (now.w > 0 && now.h > 0 ? now : was);

/**
 * A room as a picture on a page: all of it, in the block of the building it is in, as large as its box
 * lets it be. Nothing in it answers a press; the page puts its own key over it.
 */
export function RoomPicture({ room, people, extra, sides = 0, hall, close = 1 }: { readonly room: Drawn; readonly people?: readonly platform.PlayerCard[]; readonly extra?: ReactNode; /** How much of the room's empty corners may hang off its box, in art cells a side. */ readonly sides?: number; /** The building round it. */ readonly hall?: rules.RoomView['hall']; /** How close to stand: 1 fits the whole room in its box, more fills the box and lets its edges hang off. */ readonly close?: number }): ReactElement {
  const box = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = (): void => setSize((was) => sizeKept(was, { w: el.clientWidth, h: el.clientHeight }));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const world = worldOf(room.layout);
  const k = size ? Math.min(size.w / (world.w - sides * 2), size.h / world.h) * close : 0;
  const at = size ? { x: (size.w - world.w * k) / 2, y: (size.h - world.h * k) / 2 } : { x: 0, y: 0 };
  return (
    <div className="rm-view rm-view--still" ref={box} data-light={room.sky.light} data-layout="free" aria-hidden="true" inert>
      {size && k > 0 ? (
        <div className="rm-world" style={{ width: world.w, height: world.h, transform: `translate(${at.x}px, ${at.y}px) scale(${k})` }}>
          <div className="rm-origin" style={{ left: world.ox, top: world.oy }}>
            <Outside depth={world.depth} sky={room.sky} floor={0} neighbors={[]} hall={hall} seen={{ x0: -at.x / k - world.ox, y0: -at.y / k - world.oy, x1: (size.w - at.x) / k - world.ox, y1: (size.h - at.y) / k - world.oy }} />
            <RoomArt room={room} people={people} extra={extra} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function Scene({ view, picked = null, target = null, aside, onMove, onNudge, onTurn, ...taps }: SceneProps): ReactElement {
  const world = worldOf(view.layout);
  const frame = useRef<HTMLDivElement | null>(null);
  // The building is the viewer's own: at its top in their room, on a floor of it in a friend's.
  const building = view.building;
  const floor = building?.floor ?? 0;
  const neighbors = building?.neighbors ?? view.own?.neighbors ?? [];
  const look = view.hall?.look ?? PLAIN_HALL;
  // Down to the street: the last storey, and the ground in front of the door.
  const { count } = storeysBelow(floor, neighbors, look.floors);
  const { places } = taps;
  // The whole hall, with some sky over it and the block in front of its door.
  const whole = useMemo<Area>(() => {
    const b = boundsOf(look, world.depth * rules.TILE, count);
    return { x0: world.ox + b.x0 - 24, y0: world.oy + Math.min(b.y0 - 24, -HORIZON - SKY_UP) - floor * STORY, x1: world.ox + b.x1 + 24, y1: world.oy + b.y1 + 48 };
  }, [look, world.depth, world.ox, world.oy, count, floor]);
  const board = useBoard(frame, world, { up: floor * STORY + SKY_UP, down: count * STORY }, building || view.mine ? floor : null, whole);
  const [under, setUnder] = useState(false);
  // The piece its owner has picked can be slid where it is: furniture on the floor or the loft, a wall
  // piece along the wall. A pin stays in its slot of the corkboard.
  const mover = onMove && picked ? (view.standing.find((s) => s.itemId === picked && s.surface !== 'board') ?? null) : null;
  const slide = useSlide(view, mover, board.camera?.k ?? 1, { onMove, onNudge, onTurn });
  const at = slide.at;
  const room = at ? { ...view, standing: view.standing.map((s) => (s.itemId === at.id ? { ...s, x: at.x, y: at.y } : s)) } : view;
  const see = under || looksUnder(room, picked, target);
  const depth = world.depth;
  const { camera, screen } = board;
  const shows = ({ x, y, k }: Camera): Seen => ({ x0: -x / k - world.ox, y0: -y / k - world.oy, x1: (screen.w - x) / k - world.ox, y1: (screen.h - y) / k - world.oy });
  const seen = camera && screen.w > 0 ? shows(camera) : null;
  const next = seen ? shows(wholeCamera(screen, whole)) : null;

  return (
    <div className="rm-view" ref={frame} {...board.handlers} data-light={view.sky.light} data-floor={building ? floor : undefined} data-layout="free">
      <div
        className="rm-world"
        style={{ width: world.w, height: world.h, visibility: board.camera ? 'visible' : 'hidden', ...(board.camera ? { transform: `translate(${board.camera.x}px, ${board.camera.y}px) scale(${board.camera.k})` } : {}) }}
        data-glide={board.gliding ? '' : undefined}
        onTransitionEnd={(e) => {
          if (e.target === e.currentTarget) board.settled();
        }}
      >
        <div className="rm-origin" style={{ left: world.ox, top: world.oy }}>
          <Outside depth={depth} sky={view.sky} floor={floor} neighbors={neighbors} hall={view.hall} seen={seen} next={next} board={places?.on.whatsOn === true} />
          <RoomArt room={room} picked={picked} target={target} grip={slide.grip} see={see} onLoft={() => setUnder((was) => !was)} {...taps} />
          {places && board.away ? <Street lot={look.lot} depth={depth * rules.TILE} under={count} on={places.on} scale={camera?.k ?? 1} /> : null}
          {building ? (
            <Above depth={depth} floor={floor} sky={view.sky} neighbors={neighbors}>
              <RoomArt room={{ ...(building.home ?? EMPTY_ROOM), sky: view.sky, owner: building.me }} still />
            </Above>
          ) : null}
        </div>
      </div>
      <Falling sky={view.sky} />
      <div className="rm-side">
        {aside}
        {view.layout.loft ? (
          <button type="button" className="rm-round rm-round--small rm-under" onClick={() => setUnder((was) => !was)} aria-pressed={see} aria-label="See under the loft">
            <Sprite name="eye" size={16} />
          </button>
        ) : null}
        <button type="button" className="rm-round rm-round--small rm-under" onClick={board.stepBack} aria-pressed={board.away} aria-label="See the whole building">
          <Sprite name="home" size={16} />
        </button>
        <div className="rm-zoom" role="group" aria-label="Zoom">
          <button type="button" className="rm-round rm-round--small" onClick={() => board.zoom(1.25)} aria-label="Zoom in">
            <Sprite name="plus" size={16} />
          </button>
          <button type="button" className="rm-round rm-round--small" onClick={() => board.zoom(0.8)} aria-label="Zoom out">
            <span className="rm-minus" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
