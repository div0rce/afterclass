'use client';

// apps/web — the room itself (docs/ROOM.md §2, docs/DESIGN.md): seen corner-on, the floor a diamond
// of tiles, two walls meeting at the back, every piece drawn from the art the API sent. It fills the
// screen and is dragged and pinched like a game board. Nothing here decides anything: where a piece
// may go is `rules.spotProblem`, the same check the server makes.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { room as rules, type art as Art, type platform } from '@quad/core';
import { Pixels, Sprite, identicon, patternStyle } from './pixels';
import { Outside } from './room-outside';

/** A tile on screen: a diamond 32 art cells wide and 16 high. */
const HALF_W = 16;
const HALF_H = 8;
/** How high the walls stand and the loft's deck sits, in art cells. */
const WALL_H = rules.WALL_ROWS * rules.TILE;
const DECK_Z = 32;
const SLAB = 6;
const PAD = 12;

export interface Carry {
  readonly item: rules.RoomItem;
}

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

const DECK_LAYER = 10 + (rules.LOFT.x + rules.LOFT.w + rules.LOFT.y + rules.LOFT.h) * 4 + 1;

/**
 * Where a standing piece of furniture is drawn: the box of its art, from the back corner, and how far
 * forward it is (a piece nearer the front is drawn over one behind it; a flat one lies under them all).
 */
export function drawnAt(standing: rules.Standing, item: rules.RoomItem): { readonly left: number; readonly top: number; readonly w: number; readonly h: number; readonly z: number } {
  const rows = item.art.type === 'pixels' ? item.art.rows.length : HALF_H * 2;
  const wide = (standing.w + standing.h) * HALF_W;
  const tall = rows - (standing.w + standing.h) * HALF_H;
  const lofted = standing.surface === 'loft';
  const x = standing.x + (lofted ? rules.LOFT.x : 0);
  const y = standing.y + (lofted ? rules.LOFT.y : 0);
  const at = project(x, y, lofted ? DECK_Z : 0);
  const front = x + standing.w + y + standing.h;
  const z = lofted ? DECK_LAYER + 1 + front : tall <= 3 ? 9 : 10 + front * 4;
  return { left: at.x - standing.h * HALF_W, top: at.y - tall, w: wide, h: rows, z };
}

/** Every spot the carried piece could be set down. */
export function openSpots(view: Pick<rules.RoomView, 'layout' | 'standing'>, item: rules.RoomItem): rules.Spot[] {
  const others = view.standing.filter((s) => s.itemId !== item.id);
  const piece = { kind: item.kind, w: item.w, h: item.h };
  const out: rules.Spot[] = [];
  for (const surface of rules.surfacesFor(item.kind)) {
    if (surface === 'board') continue; // the corkboard is one target: the server takes the first free slot
    const grid = rules.gridOf(surface, view.layout);
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        if (rules.spotProblem(view.layout, others, piece, { surface, x, y }) === null) out.push({ surface, x, y });
      }
    }
  }
  return out;
}

/** The tile the owner's character stands on: a free one at the front, nearest the middle. Null in a packed room. */
export function standingTile(view: Pick<rules.RoomView, 'layout' | 'standing'>): { readonly x: number; readonly y: number } | null {
  const front = rules.floorRows(view.layout) - 1;
  for (let y = front; y >= 0; y--) {
    for (const x of [3, 4, 2, 5, 1, 6, 0, 7]) {
      if (rules.spotProblem(view.layout, view.standing, { kind: 'furniture', w: 1, h: 1 }, { surface: 'floor', x, y }) === null) return { x, y };
    }
  }
  return null;
}

// ---- The window --------------------------------------------------------------------------------------

const SKY: Readonly<Record<rules.Light, readonly [string, string]>> = {
  dawn: ['#ffb35c', '#ff9cc0'],
  day: ['#7fd3ff', '#c2fbff'],
  dusk: ['#ff7a1a', '#8a45d6'],
  night: ['#0b0d1c', '#1e2456'],
};
const TREE: Readonly<Record<rules.Season, string | null>> = { winter: null, spring: '#ff9cc0', summer: '#3ddc84', fall: '#ff7a1a' };

/** What is outside: the sky for the hour, a tree for the season, and the weather that goes with it. */
export function WindowView({ sky }: { readonly sky: rules.Sky }): ReactElement {
  const [high, low] = SKY[sky.light];
  const dark = sky.light === 'night';
  const leaf = TREE[sky.season];
  return (
    <svg className="rm-window" viewBox="0 0 32 32" shapeRendering="crispEdges" role="img" aria-label={`Outside: ${sky.season}, ${sky.light}`}>
      <rect x="2" y="2" width="28" height="13" fill={high} />
      <rect x="2" y="15" width="28" height="13" fill={low} />
      {dark ? <path d="M6 5h1v1h-1zM12 8h1v1h-1zM22 4h1v1h-1zM26 10h1v1h-1zM17 6h1v1h-1z" fill="#f7f4ea" /> : null}
      {dark ? <path d="M21 7h4v4h-4z" fill="#fff3a6" /> : <path d="M20 9h5v5h-5z" fill={sky.light === 'day' ? '#ffd635' : '#fff3a6'} />}
      {/* The quad outside: ground, and one tree that keeps the season. */}
      <rect x="2" y="23" width="28" height="5" fill={sky.season === 'winter' ? '#f7f4ea' : dark ? '#1f8f4f' : '#3ddc84'} />
      <path d="M8 16h2v8h-2z" fill="#6b3a1e" />
      {leaf ? <path d="M5 11h8v6h-8zM7 9h4v2h-4z" fill={leaf} /> : <path d="M6 14h2v1h-2zM10 13h3v1h-3zM7 11h1v3h-1zM10 10h1v4h-1z" fill="#6b3a1e" />}
      {sky.season === 'winter' ? <path className="rm-fall" d="M4 6h1v1h-1zM14 9h1v1h-1zM23 15h1v1h-1zM17 12h1v1h-1zM27 5h1v1h-1zM11 3h1v1h-1zM20 20h1v1h-1z" fill="#fff" /> : null}
      {sky.season === 'fall' ? <path className="rm-fall" d="M15 14h1v1h-1zM18 19h1v1h-1zM13 21h1v1h-1z" fill="#ffd635" /> : null}
      {/* The frame and its bars, and the sill it sits on. */}
      <path d="M0 0h32v32h-32zM2 2v26h28v-26z" fill="#f7f4ea" fillRule="evenodd" />
      <path d="M15 2h2v26h-2zM2 14h28v2h-28z" fill="#f7f4ea" />
      <rect x="0" y="28" width="32" height="4" fill="#cfcbe0" />
      <path d="M0 0h32v1h-32zM0 0h1v32h-1zM31 0h1v32h-1zM0 31h32v1h-32z" fill="#0b0d1c" />
    </svg>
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

/** The view a room opens with: all of it on a wide screen, a little larger than the screen is wide on a phone held upright. */
export function fitCamera(screen: Size, world: Size): Camera {
  const contain = Math.min(screen.w / world.w, (screen.h * 0.72) / world.h);
  // Upright, the empty edge round the room may hang off the sides; the room itself may not.
  const k = screen.h > screen.w ? Math.min(contain * 1.12, (screen.h * 0.6) / world.h, screen.w / (world.w - PAD * 2 + 4)) : contain;
  return { k, x: (screen.w - world.w * k) / 2, y: (screen.h - world.h * k) * 0.42 };
}

/** Keep the camera inside its zoom, and at least a third of the room on the screen. */
export function clampCamera(camera: Camera, base: number, screen: Size, world: Size): Camera {
  const k = Math.min(base * 3, Math.max(base * 0.8, camera.k));
  const keep = 0.35;
  const x = Math.min(screen.w * (1 - keep), Math.max(screen.w * keep - world.w * k, camera.x));
  const y = Math.min(screen.h * (1 - keep), Math.max(screen.h * keep - world.h * k, camera.y));
  return { k, x, y };
}

interface Board {
  readonly camera: Camera | null;
  readonly handlers: {
    readonly onPointerDown: (e: ReactPointerEvent) => void;
    readonly onPointerMove: (e: ReactPointerEvent) => void;
    readonly onPointerUp: (e: ReactPointerEvent) => void;
    readonly onPointerCancel: (e: ReactPointerEvent) => void;
    readonly onClickCapture: (e: ReactMouseEvent) => void;
  };
  readonly zoom: (by: number) => void;
}

/** Drag to move, pinch or wheel to zoom. A drag is not a tap: the press under it is dropped. */
function useBoard(ref: RefObject<HTMLDivElement | null>, world: Size): Board {
  const [camera, setCamera] = useState<Camera | null>(null);
  const base = useRef(1);
  const size = useRef<Size>({ w: 0, h: 0 });
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const moved = useRef(false);
  const { w, h } = world;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const fit = (): void => {
      size.current = { w: el.clientWidth, h: el.clientHeight };
      const next = fitCamera(size.current, { w, h });
      base.current = next.k;
      // A board the player has moved keeps its place through a resize; one they have not is fitted again.
      setCamera((was) => (was && moved.current ? clampCamera(was, next.k, size.current, { w, h }) : next));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, w, h]);

  const zoomAt = useCallback(
    (by: number, cx: number, cy: number): void => {
      moved.current = true;
      setCamera((was) => {
        if (!was) return was;
        const k = Math.min(base.current * 3, Math.max(base.current * 0.8, was.k * by));
        const ratio = k / was.k;
        return clampCamera({ k, x: cx - (cx - was.x) * ratio, y: cy - (cy - was.y) * ratio }, base.current, size.current, { w, h });
      });
    },
    [w, h],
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

  return {
    camera,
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
        setCamera((c) => (c ? clampCamera({ ...c, x: c.x + dx, y: c.y + dy }, base.current, size.current, { w, h }) : c));
      },
      onPointerUp: (e) => {
        touches.current.delete(e.pointerId);
      },
      onPointerCancel: (e) => {
        touches.current.delete(e.pointerId);
      },
      onClickCapture: (e) => {
        if (!dragged.current) return;
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      },
    },
  };
}

// ---- The scene ---------------------------------------------------------------------------------------

function Piece({ item }: { readonly item: rules.RoomItem }): ReactNode {
  return item.art.type === 'pixels' ? <Pixels art={item.art} /> : null;
}

export interface SceneProps {
  readonly view: rules.RoomView;
  /** The piece that is lit: looked at, or being carried. */
  readonly picked?: string | null;
  /** The piece being carried to a new spot, when the owner is moving one. */
  readonly carry?: Carry | null;
  /** The empty tile the owner tapped, waiting for a piece from the tray. */
  readonly target?: rules.Spot | null;
  readonly onPiece?: (itemId: string) => void;
  readonly onSpot?: (spot: rules.Spot) => void;
  /** A tap on an empty floor tile with nothing carried. */
  readonly onTile?: (spot: rules.Spot) => void;
  readonly onBoard?: () => void;
  readonly onStamp?: (handle: string) => void;
  /** A tap on the count of stamps the wall has no room for. */
  readonly onStamps?: () => void;
  readonly pickedStamp?: string | null;
  readonly stampInk?: Readonly<Record<rules.StampId, string>>;
}

/**
 * What the short wall holds: two rows of four, or the one row that shows over a loft. When there are more
 * stamps than places, the last place counts the rest and opens the whole list, so none is out of reach.
 */
export function stampWall<T>(stamps: readonly T[], loft: boolean): { readonly shown: readonly T[]; readonly more: number } {
  const places = loft ? 4 : 8;
  if (stamps.length <= places) return { shown: stamps, more: 0 };
  return { shown: stamps.slice(0, places - 1), more: stamps.length - (places - 1) };
}

const BARE_WALL: CSSProperties = { background: '#2a3070' };
const BARE_FLOOR: CSSProperties = { background: 'repeating-linear-gradient(90deg, #a85a2e 0 26px, #8f4a24 26px 28px)' };
/** The item patterns are sized for a banner; a floor or a wall shows them at the room's scale. */
const PATTERN_SCALE = 8 / 14;

function Surface({ art, bare, w, h }: { readonly art: Art.PatternArt | null; readonly bare: CSSProperties; readonly w: number; readonly h: number }): ReactElement {
  return <span className="rm-paint" style={{ ...(art ? patternStyle(art) : bare), width: w / PATTERN_SCALE, height: h / PATTERN_SCALE, transform: `scale(${PATTERN_SCALE})` }} aria-hidden="true" />;
}

/** The owner's character: their avatar for a head, on a small body in the room's color. */
function Character({ card }: { readonly card: platform.PlayerCard }): ReactElement {
  const own: Art.PixelArt = card.avatar?.type === 'pixels' ? card.avatar : identicon(card.handle);
  return (
    <>
      <span className="rm-me-head">
        <Pixels art={own} />
      </span>
      <svg className="rm-me-body" viewBox="0 0 10 8" shapeRendering="crispEdges" aria-hidden="true">
        <path d="M1 0h8v5h-8z" fill="#0b0d1c" />
        <path d="M2 0h6v4h-6z" fill="var(--room)" />
        <path d="M0 1h2v3h-2zM8 1h2v3h-2z" fill="#0b0d1c" />
        <path d="M2 5h2v3h-2zM6 5h2v3h-2z" fill="#0b0d1c" />
      </svg>
    </>
  );
}

const px = (left: number, top: number, w: number, h: number, z?: number): CSSProperties => ({ left, top, width: w, height: h, ...(z !== undefined ? { zIndex: z } : {}) });
/** A flat sheet laid on a plane of the room: which way each of its edges runs on screen, and where its corner lands. */
const plane = (a: number, b: number, c: number, d: number, at: { readonly x: number; readonly y: number }): string => `matrix(${a}, ${b}, ${c}, ${d}, ${at.x}, ${at.y})`;

export function Scene({ view, picked = null, carry = null, target = null, onPiece, onSpot, onTile, onBoard, onStamp, onStamps, pickedStamp = null, stampInk }: SceneProps): ReactElement {
  const world = worldOf(view.layout);
  const frame = useRef<HTMLDivElement | null>(null);
  const board = useBoard(frame, world);
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const pins = view.standing.filter((s) => s.surface === 'board');
  const spots = carry && onSpot ? openSpots(view, carry.item) : [];
  const lit = new Set(spots.map((s) => `${s.surface}:${s.x}:${s.y}`));
  const toBoard = carry?.item.kind === 'collectible';
  const me = standingTile(view);
  const T = rules.TILE;
  const depth = world.depth;
  const long = rules.COLS * T;
  const short = depth * T;
  const taken = new Set<string>();
  for (const s of view.standing) {
    if (s.surface !== 'floor') continue;
    for (let dy = 0; dy < s.h; dy++) for (let dx = 0; dx < s.w; dx++) taken.add(`${s.x + dx}:${s.y + dy}`);
  }

  const tiles = (surface: 'floor' | 'loft', cols: number, rows: number): ReactNode[] => {
    const out: ReactNode[] = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const open = lit.has(`${surface}:${x}:${y}`);
        const free = surface === 'floor' && !carry && onTile !== undefined && !taken.has(`${x}:${y}`);
        const aimed = target?.surface === surface && target.x === x && target.y === y;
        if (!open && !free && !aimed) continue;
        out.push(
          <button
            key={`${x}:${y}`}
            type="button"
            className={open ? 'rm-tile rm-tile--lit' : 'rm-tile'}
            style={px(x * T, y * T, T, T)}
            {...(aimed ? { 'data-aimed': '' } : {})}
            onClick={() => (open ? onSpot?.({ surface, x, y }) : onTile?.({ surface, x, y }))}
            aria-label={open ? `Put it here: ${surface}, column ${x + 1}, row ${y + 1}` : `Empty tile, column ${x + 1}, row ${y + 1}`}
          />,
        );
      }
    }
    return out;
  };

  // Friends' stamps go on the short wall: two rows of four, or the one row that shows over a loft.
  const { shown: shownStamps, more: moreStamps } = stampWall(view.stamps, view.layout.loft);
  const deckAt = project(rules.LOFT.x, rules.LOFT.y, DECK_Z);
  const postAt = (x: number, y: number): CSSProperties => {
    const foot = project(x, y);
    return px(foot.x - 1, foot.y - DECK_Z, 3, DECK_Z, 10 + (x + y) * 4);
  };
  const stand = me ? project(me.x, me.y) : null;

  return (
    <div className="rm-view" ref={frame} {...board.handlers} data-carrying={carry ? '' : undefined} data-light={view.sky.light} data-layout="free">
      <div
        className="rm-world"
        style={{ width: world.w, height: world.h, visibility: board.camera ? 'visible' : 'hidden', ...(board.camera ? { transform: `translate(${board.camera.x}px, ${board.camera.y}px) scale(${board.camera.k})` } : {}) }}
      >
        <div className="rm-origin" style={{ left: world.ox, top: world.oy }}>
          <Outside depth={depth} sky={view.sky} {...(view.own ? { neighbors: view.own.neighbors } : {})} />

          {/* The two walls, leaning back from the corner. The long one takes the pieces; friends stamp the short one. */}
          <div className="rm-wall rm-wall--side" style={{ ...px(0, 0, short, WALL_H), transform: plane(-1, 0.5, 0, 1, { x: 0, y: -WALL_H }) }}>
            <Surface art={view.wallpaper} bare={BARE_WALL} w={short} h={WALL_H} />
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
            <Surface art={view.wallpaper} bare={BARE_WALL} w={long} h={WALL_H} />
            <div className="rm-fixed" style={px(rules.WINDOW.x * T, rules.WINDOW.y * T, rules.WINDOW.w * T, rules.WINDOW.h * T)}>
              <WindowView sky={view.sky} />
            </div>
            <button
              type="button"
              className="rm-cork"
              style={px(rules.BOARD.x * T, rules.BOARD.y * T, rules.BOARD.w * T, rules.BOARD.h * T)}
              onClick={onBoard}
              disabled={!onBoard}
              data-open={toBoard ? '' : undefined}
              aria-label={toBoard ? `Pin ${carry?.item.name ?? 'it'} to the corkboard` : pins.length === 1 ? 'Corkboard, 1 pin' : `Corkboard, ${pins.length} pins`}
            >
              {pins.map((pin) => {
                const item = byId.get(pin.itemId);
                return item ? (
                  <span key={pin.itemId} className="rm-pin" style={px(3 + (pin.x % 3) * 9, 4 + Math.floor(pin.x / 3) * 13, 8, 8)}>
                    <Piece item={item} />
                  </span>
                ) : null;
              })}
            </button>
            {view.standing.map((s) => {
              const item = byId.get(s.itemId);
              if (!item || s.surface !== 'wall' || item.art.type !== 'pixels') return null;
              return (
                <button
                  key={s.itemId}
                  type="button"
                  className="rm-piece"
                  style={px(s.x * T, s.y * T, item.art.rows[0]?.length ?? T, item.art.rows.length, 2)}
                  onClick={() => onPiece?.(s.itemId)}
                  disabled={!onPiece || carry !== null}
                  aria-pressed={picked === s.itemId}
                  aria-label={item.name}
                  data-moving={carry?.item.id === s.itemId ? '' : undefined}
                >
                  <Piece item={item} />
                </button>
              );
            })}
            {spots
              .filter((s) => s.surface === 'wall')
              .map((s) => (
                <button key={`w:${s.x}:${s.y}`} type="button" className="rm-tile rm-tile--lit" style={px(s.x * T, s.y * T, T, T, 8)} onClick={() => onSpot?.(s)} aria-label={`Put it here: wall, column ${s.x + 1}, row ${s.y + 1}`} />
              ))}
          </div>

          {/* The floor: a square of tiles laid flat, and the two edges of its slab. */}
          <div className="rm-floor" style={{ ...px(0, 0, long, short), transform: plane(1, 0.5, -1, 0.5, { x: 0, y: 0 }) }}>
            <Surface art={view.floor} bare={BARE_FLOOR} w={long} h={short} />
            <span className="rm-grid" aria-hidden="true" />
            {tiles('floor', rules.COLS, depth)}
          </div>
          <span className="rm-slab rm-slab--left" style={{ ...px(0, 0, long, SLAB), transform: plane(1, 0.5, 0, 1, project(0, depth)) }} aria-hidden="true" />
          <span className="rm-slab rm-slab--right" style={{ ...px(0, 0, short, SLAB), transform: plane(-1, 0.5, 0, 1, project(rules.COLS, 0)) }} aria-hidden="true" />

          {view.layout.loft ? (
            <>
              <span className="rm-post" style={postAt(rules.LOFT.x + rules.LOFT.w, rules.LOFT.y)} aria-hidden="true" />
              <span className="rm-post" style={postAt(rules.LOFT.x, rules.LOFT.y + rules.LOFT.h)} aria-hidden="true" />
              <span className="rm-post" style={postAt(rules.LOFT.x + rules.LOFT.w, rules.LOFT.y + rules.LOFT.h)} aria-hidden="true" />
              <div className="rm-deck" style={{ ...px(0, 0, rules.LOFT.w * T, rules.LOFT.h * T, DECK_LAYER), transform: plane(1, 0.5, -1, 0.5, deckAt) }}>
                {tiles('loft', rules.LOFT.w, rules.LOFT.h)}
              </div>
              <span className="rm-slab rm-slab--left rm-slab--deck" style={{ ...px(0, 0, rules.LOFT.w * T, 4, DECK_LAYER), transform: plane(1, 0.5, 0, 1, project(rules.LOFT.x, rules.LOFT.y + rules.LOFT.h, DECK_Z)) }} aria-hidden="true" />
              <span className="rm-slab rm-slab--right rm-slab--deck" style={{ ...px(0, 0, rules.LOFT.h * T, 4, DECK_LAYER), transform: plane(-1, 0.5, 0, 1, project(rules.LOFT.x + rules.LOFT.w, rules.LOFT.y, DECK_Z)) }} aria-hidden="true" />
            </>
          ) : null}

          {view.standing.map((s) => {
            const item = byId.get(s.itemId);
            if (!item || (s.surface !== 'floor' && s.surface !== 'loft')) return null;
            const at = drawnAt(s, item);
            return (
              <button
                key={s.itemId}
                type="button"
                className="rm-piece"
                style={px(at.left, at.top, at.w, at.h, at.z)}
                onClick={() => onPiece?.(s.itemId)}
                disabled={!onPiece || carry !== null}
                aria-pressed={picked === s.itemId}
                aria-label={item.name}
                data-moving={carry?.item.id === s.itemId ? '' : undefined}
              >
                <Piece item={item} />
              </button>
            );
          })}

          {me && stand ? (
            <span className="rm-me" style={px(stand.x - 7, stand.y + HALF_H + 2 - 24, 14, 24, 10 + (me.x + me.y + 2) * 4 - 1)} aria-hidden="true">
              <Character card={view.owner} />
            </span>
          ) : null}
        </div>
      </div>
      <div className="rm-zoom" role="group" aria-label="Zoom">
        <button type="button" className="rm-round rm-round--small" onClick={() => board.zoom(1.25)} aria-label="Zoom in">
          <Sprite name="plus" size={16} />
        </button>
        <button type="button" className="rm-round rm-round--small" onClick={() => board.zoom(0.8)} aria-label="Zoom out">
          <span className="rm-minus" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
