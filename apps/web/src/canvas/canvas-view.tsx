'use client';

// apps/web — the Quad game screen: the live canvas, its HUD and the paint tray. Drives the
// framework-agnostic CanvasClient and paints the buffer's dirty regions to a <canvas>. Placement is
// deliberate (FE-INV-8): hold a color, pick a cell, then press Place — the write POSTs to the server
// (the authoritative path) with the session cookie and an idempotency key, and the result returns as
// a WS delta. Visitors are sent to sign in (no anonymous writes). Server-authoritative: the UI never
// mutates locally. Layout lives in game.css — one DOM, arranged for a desk, a phone on its side and
// a phone upright.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { gameplay, type domain, type dto, type platform, type ws } from '@quad/core';
import { colorHexForValue, colorNameForValue, encodeCustomColor, getPaletteByKey } from '@quad/config';
import type { CanvasBuffer, Viewport } from '@quad/render';
import { EMPTY_CELL, zoomAt, clampScale } from '@quad/render';
import { CanvasClient, type SocketLike } from './canvas-client';
import {
  cellFromPoint,
  moveCell,
  placeState,
  placementIntentIsSettled,
  placementStatusMessage,
  type Cell,
  type CellArrowKey,
} from './placement';
import { fetchCurrentPixel, quickLookLabel, type CurrentPixelResult } from './quick-look-client';
import { clampAxis, crispCell, fitCell, maxZoom, pinchScale, restAt, tagSpot, type Pads } from './gestures';
import { ColorMixer } from './color-mixer';
import { LandingArt } from './landing-art';
import { DROP_MS, LANDING_MS } from './landing';
import { hexToHsv, hsvToHex, type Hsv } from './mixer';
import {
  isCanvasMetaResponse,
  isCanvasRecentPlacementsResponse,
  isCooldownResponse,
  isCanvasSnapshotResponse,
  isPlacePixelResultResponse,
  isRecord,
} from '@/lib/api-response';
import { apiBase, apiPath, websocketApiBase } from '@/lib/api-base';
import { fetchSession, type SessionInfo } from '@/auth/auth-client';
import { AppBar } from '@/components/ui/app-bar';
import { PixelLogo } from '@/components/ui/pixel-logo';
import { mainNav } from '@/components/main-nav';
import { formatCountdown, remainingMs } from './cooldown';
import { ReportControl } from './report-control';
import { PixelTag } from './pixel-tag';
import { api } from '@/platform/api';
import { shouldOffer, tutorialSeen } from '@/tutorial/tutorial';
import { armedRect, banner as eventBanner, isPlacementGame, jumpTarget, isPowerupResponse, PLACED, placedMessage, refillProgress, refusalMessage, shieldAt, turn } from './game';
import { Battery, EventBanner, HowItWorks, PowerupSlots } from './game-hud';
import { QUAD_TUTORIAL_VERSION, QuadTutorial } from './quad-tutorial';
import { accountChanged, GameBack, GameMeView, useAccount } from '@/components/game-bar';
import { bleed, feel } from '@/platform/native';
import { Sprite } from '@/platform/pixels';
import { SessionShare } from './session-share';
import { play, setSoundOn, soundOn, subscribeSound, unlock } from './sound';
import { useGame } from './use-game';
import { LiveNow } from '@/platform/live-client';
import { CheersFor } from '@/platform/cheer';

const SCALE_MIN = 1; // the whole board fits the stage
const TAP_CELL_PX = 16; // a finger can't single out a cell drawn smaller than this
const FOCUS_CELL_PX = 28; // where a touch on too-small cells zooms to
const GRID_CELL_PX = 10; // cell lines only once cells are big enough to carry them
const STATUS_MS = 5000; // how long a placement message stays up
const GLIDE_MS = 220; // a view jump's animation; game.css's .quad-glide uses the same number
const JUMP_OUTLINE_MS = 6000; // how long a region opened from Quad Pulse stays outlined
// The three arrangements; the queries are game.css's.
const COMPACT = '(max-width: 760px), (max-height: 520px), (max-width: 1024px) and (orientation: portrait)';
const STACKED = '(max-width: 540px), (max-width: 1024px) and (orientation: portrait)';
type Layout = 'roomy' | 'rail' | 'stacked';
// The strips of floating controls a fitted board rests clear of when it can (game.css puts them
// there): the HUD row over a stacked board, and the row of keys (the way back, Bring a friend, the
// view key) under a phone's board. At a desk nothing floats over the stage: the rail carries it all.
const HUD_GAP = 8;
const KEYS_STRIP = 72;
const BANNER_STRIP = 40; // the event banner's line over the board, while there is one (game.css)
// The table left showing around a fitted board, so its frame and the shadow it throws stay in sight.
const TABLE = 12;
const PADS: Record<Layout, Pads> = {
  roomy: { top: 0, right: 0, bottom: 0 },
  rail: { top: 0, right: 0, bottom: KEYS_STRIP },
  stacked: { top: 0, right: 0, bottom: KEYS_STRIP }, // and the HUD row, as tall as this phone makes it
};
const CELL_PX = 8;
const EMPTY_HEX = '#F4F4F4';
const FIRST_MIX = '#1D70B8'; // where the mixer opens with no color in hand
const PLACEMENT_FEED_STORAGE_KEY = 'quad:canvas:just-placed:v1';
interface Dims {
  readonly width: number;
  readonly height: number;
  readonly palette: string;
}

interface StageSize {
  readonly width: number;
  readonly height: number;
  /** How much of the top the HUD row covers, the phone's own status bar included. */
  readonly hud: number;
}

interface BoardFit {
  readonly width: number;
  readonly height: number;
  readonly cell: number;
  readonly baseX: number;
  readonly baseY: number;
  readonly pads: Pads;
}

interface PlacementFeedEntry {
  readonly id: string;
  readonly hex: string;
  readonly by: string;
  readonly coord: string;
}

function paint(canvas: HTMLCanvasElement | null, buffer: CanvasBuffer, paletteKey: string): void {
  if (!canvas) return;
  if (canvas.width !== buffer.width * CELL_PX) canvas.width = buffer.width * CELL_PX;
  if (canvas.height !== buffer.height * CELL_PX) canvas.height = buffer.height * CELL_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  for (const cell of buffer.drainDirty()) {
    const hex = cell.color === EMPTY_CELL ? EMPTY_HEX : colorHexForValue(paletteKey, cell.color, EMPTY_HEX);
    ctx.fillStyle = hex;
    ctx.fillRect(cell.x * CELL_PX, cell.y * CELL_PX, CELL_PX, CELL_PX);
  }
}

/** The nearest whole pixel of the screen, so the board's cells and the lines between them share edges. */
function onScreenPixel(value: number): number {
  const dpr = window.devicePixelRatio || 1;
  return Math.round(value * dpr) / dpr;
}

function currentPixelLabel(result: CurrentPixelResult, paletteKey: string): string {
  const colorName = result.kind === 'pixel' ? colorNameForValue(paletteKey, result.pixel.color) : undefined;
  return quickLookLabel(result, colorName);
}

function clampCanvasPan(vp: Viewport, stage: StageSize, fit: BoardFit, maxScale: number): Viewport {
  const scale = clampScale(vp.scale, SCALE_MIN, maxScale);
  return {
    scale,
    offsetX: clampAxis(vp.offsetX, stage.width, fit.width, fit.baseX, scale, 0, fit.pads.right),
    offsetY: clampAxis(vp.offsetY, stage.height, fit.height, fit.baseY, scale, fit.pads.top, fit.pads.bottom),
  };
}

function placementActorLabel(identity: domain.PublicIdentity | undefined): string {
  if (identity?.displayName) return identity.displayName;
  if (identity?.handle) return `@${identity.handle.replace(/^@/, '')}`;
  return 'Someone';
}

function sessionIdentity(session: SessionInfo | null): domain.PublicIdentity | undefined {
  if (!session?.authenticated || !session.handle) return undefined;
  return { handle: session.handle.replace(/^@/, '') as domain.PublicHandle };
}

function feedEntryFromPlacement(message: ws.PixelPlaced, paletteKey: string): PlacementFeedEntry {
  return {
    id: String(message.seq),
    hex: colorHexForValue(paletteKey, message.color, EMPTY_HEX),
    by: placementActorLabel(message.by),
    coord: `(${message.at.x}, ${message.at.y})`,
  };
}

function feedEntryFromRecentPlacement(entry: dto.CanvasRecentPlacement, paletteKey: string): PlacementFeedEntry {
  return {
    id: String(entry.seq),
    hex: colorHexForValue(paletteKey, entry.color, EMPTY_HEX),
    by: placementActorLabel(entry.owner),
    coord: `(${entry.at.x}, ${entry.at.y})`,
  };
}

function mergePlacementFeeds(
  primary: readonly PlacementFeedEntry[],
  fallback: readonly PlacementFeedEntry[],
): readonly PlacementFeedEntry[] {
  const seen = new Set<string>();
  const merged: PlacementFeedEntry[] = [];
  for (const entry of [...primary, ...fallback]) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    merged.push(entry);
    if (merged.length === 5) break;
  }
  return merged;
}

/** The server's newest placements (rollbacks already left out), or null when they could not be read. */
async function fetchRecentPlacementFeed(paletteKey: string): Promise<readonly PlacementFeedEntry[] | null> {
  try {
    const res = await fetch(apiPath('/api/v1/canvas/current/placements/recent?limit=5'));
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    return isCanvasRecentPlacementsResponse(body)
      ? body.data.map((entry) => feedEntryFromRecentPlacement(entry, paletteKey))
      : null;
  } catch {
    return null;
  }
}

function readStoredPlacementFeed(): readonly PlacementFeedEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PLACEMENT_FEED_STORAGE_KEY) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const id = entry['id'];
      const hex = entry['hex'];
      const by = entry['by'];
      const coord = entry['coord'];
      return typeof id === 'string' && typeof hex === 'string' && typeof by === 'string' && typeof coord === 'string'
        ? [{ id, hex, by, coord }]
        : [];
    }).slice(0, 5);
  } catch {
    return [];
  }
}

function writeStoredPlacementFeed(entries: readonly PlacementFeedEntry[]): void {
  try {
    window.localStorage.setItem(PLACEMENT_FEED_STORAGE_KEY, JSON.stringify(entries.slice(0, 5)));
  } catch {
    // Storage can be unavailable in private contexts; the live feed still works in memory.
  }
}

function readLayout(): Layout {
  if (window.matchMedia(STACKED).matches) return 'stacked';
  return window.matchMedia(COMPACT).matches ? 'rail' : 'roomy';
}

function subscribeLayout(onChange: () => void): () => void {
  const queries = [window.matchMedia(COMPACT), window.matchMedia(STACKED)];
  for (const query of queries) query.addEventListener('change', onChange);
  return () => {
    for (const query of queries) query.removeEventListener('change', onChange);
  };
}

/** The cell a live-feed entry names ("(12, 34)"). */
function feedCell(entry: PlacementFeedEntry): Cell | null {
  const at = /^\((\d+), (\d+)\)$/.exec(entry.coord);
  return at ? { x: Number(at[1]), y: Number(at[2]) } : null;
}

/** An unlock that flashed here has been told: its notice is read, so Afterclass does not flash it again. */
function cheered(id: string): void {
  void api('POST', '/api/v1/notifications/read', { ids: [id] }).then((res) => {
    if (res.ok) accountChanged();
  });
}

export function CanvasView({ tenantLabel = null }: { readonly tenantLabel?: string | null }): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const placementDialogRef = useRef<HTMLDivElement>(null);
  const clientRef = useRef<CanvasClient | null>(null);
  const placementIntentRef = useRef<{ fingerprint: string; key: string } | null>(null);
  // Pan/zoom (P-AC-11) — declared up here so the click/hover handlers below can read them.
  const hudRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Viewport>({ scale: SCALE_MIN, offsetX: 0, offsetY: 0 });
  const [stageSize, setStageSize] = useState<StageSize>({ width: 0, height: 0, hud: 0 });
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<number | null>(null);
  const dragMoved = useRef(false);
  const dragStart = useRef<{ x: number; y: number } | null>(null); // pointer-down origin (cumulative-distance tap test)
  const multiTouched = useRef(false); // a second pointer touched during this gesture → not a tap
  const [dims, setDims] = useState<Dims | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [board, setBoard] = useState<{ readonly buffer: CanvasBuffer; readonly seq: number } | null>(null); // the cells as last painted
  const [selected, setSelected] = useState<Cell | null>(null);
  const [pointerCell, setPointerCell] = useState<Cell | null>(null);
  const [keyboardCell, setKeyboardCell] = useState<Cell | null>(null);
  const [pendingColor, setPendingColor] = useState<number | null>(null);
  const [mixing, setMixing] = useState(false); // the mixer stands where the given colors stood
  const [mix, setMix] = useState<Hsv>(() => hexToHsv(FIRST_MIX));
  const [dropping, setDropping] = useState(false); // the eyedropper is out: the next painted pixel pressed gives its color
  const [status, setStatus] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [glide, setGlide] = useState(false); // animate the next viewport change (a jump, not a drag)
  // A pixel of yours landing (`color`), or a cell the feed points out with a ring.
  const [popAt, setPopAt] = useState<(Cell & { readonly w?: number; readonly h?: number; readonly color?: string; readonly at: number }) | null>(null);
  const layout = useSyncExternalStore(subscribeLayout, readLayout, (): Layout => 'roomy');
  const roomy = layout === 'roomy';
  const gridRef = useRef<HTMLCanvasElement>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0); // epoch ms the cooldown ends (display only)
  const [cooldownSpan, setCooldownSpan] = useState(0); // its full length, for the recharge bar
  const [nowTick, setNowTick] = useState(0); // latest clock sample; updated outside render only
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [placementFeed, setPlacementFeed] = useState<readonly PlacementFeedEntry[]>([]);
  // The arcade layer (docs/GAMEPLAY.md): the battery, power-ups in hand, events and shields, all as
  // the server reports them and on the server's clock.
  const arcade = useGame();
  const { onMessage: onGameMessage, setMe: setStanding, reload: reloadGame } = arcade;
  const g = arcade.game;
  const me = g?.me;
  const serverNow = arcade.now;
  const [armed, setArmed] = useState<number | null>(null); // the slot of the power-up the button will use
  const armedKind = armed !== null ? (me?.powerups[armed] ?? null) : null;
  const liveBanner = g && serverNow ? eventBanner(g.events, serverNow) : null;
  const paused = g?.rules.enabled === false;
  const hasBanner = liveBanner !== null || paused;
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const howRef = useRef<HTMLDialogElement>(null);
  const sound = useSyncExternalStore(subscribeSound, soundOn, () => true);

  const boardFit = useMemo<BoardFit | null>(() => {
    if (!dims || stageSize.width <= 0 || stageSize.height <= 0) return null;
    const pads = { ...PADS[layout], top: (layout === 'stacked' ? stageSize.hud : 0) + (hasBanner ? BANNER_STRIP : 0) };
    const cell = crispCell(
      fitCell(stageSize.width - 2 * TABLE, stageSize.height - 2 * TABLE, dims.width, dims.height, pads),
      window.devicePixelRatio || 1,
    );
    const width = dims.width * cell;
    const height = dims.height * cell;
    return {
      width,
      height,
      cell,
      baseX: restAt(stageSize.width, width, 0, pads.right),
      baseY: restAt(stageSize.height, height, pads.top, pads.bottom),
      pads,
    };
  }, [dims, hasBanner, layout, stageSize]);
  const maxScale = maxZoom(boardFit?.cell ?? 1);

  // Re-clamp the offset (and pin scale ≥ fit) against the stage's current size.
  const settle = useCallback((vp: Viewport): Viewport => {
    if (!boardFit || stageSize.width <= 0 || stageSize.height <= 0) {
      return { scale: clampScale(vp.scale, SCALE_MIN, maxScale), offsetX: 0, offsetY: 0 };
    }
    return clampCanvasPan(vp, stageSize, boardFit, maxScale);
  }, [boardFit, maxScale, stageSize]);

  // The viewport that puts `cell` in the middle of the stage at `scale`.
  const centerOn = useCallback((cell: Cell, scale: number): Viewport => {
    if (!boardFit) return settle({ scale, offsetX: 0, offsetY: 0 });
    const size = boardFit.cell * scale;
    return settle({
      scale,
      offsetX: stageSize.width / 2 - boardFit.baseX - (cell.x + 0.5) * size,
      offsetY: stageSize.height / 2 - boardFit.baseY - (cell.y + 0.5) * size,
    });
  }, [boardFit, settle, stageSize]);

  // A jump (zoom button, tap-to-focus) animates; a drag or a pinch must not lag behind the finger.
  const glideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startGlide = useCallback(() => {
    setGlide(true);
    if (glideTimer.current) clearTimeout(glideTimer.current);
    glideTimer.current = setTimeout(() => setGlide(false), GLIDE_MS + 40);
  }, []);

  // Tick once a second while a cooldown is pending so the countdown updates (server still enforces).
  useEffect(() => {
    if (cooldownUntil === 0) return;
    const id = setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= cooldownUntil) {
        clearInterval(id);
        setStatus('Your next pixel is ready.');
      }
    }, 1000);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  const cooldownRemainingMs = remainingMs(cooldownUntil, nowTick);
  const startCooldown = useCallback((durationMs: number, spanMs = durationMs) => {
    const now = Date.now();
    setNowTick(now);
    setCooldownUntil(now + durationMs);
    setCooldownSpan(Math.max(spanMs, durationMs));
  }, []);

  useEffect(() => {
    if (!popAt) return undefined;
    const hit = setTimeout(() => feel('thud'), DROP_MS); // felt under the thumb as it lands, where the phone can
    const id = setTimeout(() => setPopAt(null), LANDING_MS + 100);
    return () => {
      clearTimeout(hit);
      clearTimeout(id);
    };
  }, [popAt]);

  // In the iPhone app the board is the whole screen, island and home bar included (game.css pads for them).
  useEffect(() => {
    bleed(true);
    return () => bleed(false);
  }, []);

  // A placement message is a toast, not a fixture.
  useEffect(() => {
    if (!status) return undefined;
    const id = setTimeout(() => setStatus(''), STATUS_MS);
    return () => clearTimeout(id);
  }, [status]);

  useEffect(() => {
    let active = true;
    void fetchSession().then((next) => {
      if (active) setSession(next);
    });
    return () => {
      active = false;
    };
  }, []);

  // A returning player may still be cooling down from before this page load: ask once who they are
  // is known, so the Place button never offers a press the server would refuse.
  const signedIn = session?.authenticated === true;
  useEffect(() => {
    if (!signedIn) return undefined;
    let active = true;
    void fetch(apiPath('/api/v1/canvas/current/cooldown'), { credentials: 'include' })
      .then((res) => (res.ok ? (res.json() as Promise<unknown>) : null))
      .then((body) => {
        if (active && isCooldownResponse(body) && body.remainingMs > 0) startCooldown(body.remainingMs, body.cooldownMs);
      })
      .catch(() => undefined); // display only: a failed read just leaves the button as it was
    return () => {
      active = false;
    };
  }, [signedIn, startCooldown]);

  const hydrateStoredPlacementFeed = useCallback(() => {
    const stored = readStoredPlacementFeed();
    if (stored.length > 0) setPlacementFeed((items) => mergePlacementFeeds(items, stored));
  }, []);

  useEffect(() => {
    if (placementFeed.length > 0) writeStoredPlacementFeed(placementFeed);
  }, [placementFeed]);

  const addPlacementToFeed = useCallback((message: ws.PixelPlaced, paletteKey: string) => {
    const entry = feedEntryFromPlacement(message, paletteKey);
    setPlacementFeed((items) => [entry, ...items.filter((item) => item.id !== entry.id)].slice(0, 5));
  }, []);

  // A moderator's rollback can take a listed placement off the canvas. The server's list already leaves
  // it out (docs/MODERATION.md §9), so take that list as the truth, keeping only live placements newer
  // than its newest one.
  const refreshFeedAfterRollback = useCallback((paletteKey: string) => {
    void fetchRecentPlacementFeed(paletteKey).then((entries) => {
      if (!entries) return;
      const newest = entries[0] ? Number(entries[0].id) : Infinity;
      setPlacementFeed((items) => [...items.filter((item) => Number(item.id) > newest), ...entries].slice(0, 5));
      if (entries.length === 0) writeStoredPlacementFeed([]);
    });
  }, []);

  useEffect(() => {
    if (!dims) return undefined;
    let active = true;
    const refresh = (): void => {
      hydrateStoredPlacementFeed();
      void fetchRecentPlacementFeed(dims.palette).then((entries) => {
        if (active && entries && entries.length > 0) {
          setPlacementFeed((items) => mergePlacementFeeds(entries, mergePlacementFeeds(items, readStoredPlacementFeed())));
        }
      });
    };
    const onVisibilityChange = (): void => {
      if (!document.hidden) refresh();
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [dims, hydrateStoredPlacementFeed]);

  useEffect(() => {
    const base = apiBase();
    const wsBase = (websocketApiBase() || window.location.origin).replace(/^http/, 'ws');
    const client = new CanvasClient({
      fetchMeta: async () => {
        const res = await fetch(`${base}/api/v1/canvas/current`);
        if (!res.ok) throw new Error(`canvas metadata request failed (${res.status})`);
        const meta = (await res.json()) as unknown;
        if (!isCanvasMetaResponse(meta)) throw new Error('canvas metadata response was malformed');
        setDims({ width: meta.width, height: meta.height, palette: meta.palette });
        return meta;
      },
      fetchSnapshot: async () => {
        const res = await fetch(`${base}/api/v1/canvas/current/snapshot`);
        if (!res.ok) throw new Error(`canvas snapshot request failed (${res.status})`);
        const snapshot = (await res.json()) as unknown;
        if (!isCanvasSnapshotResponse(snapshot)) throw new Error('canvas snapshot response was malformed');
        return snapshot;
      },
      openSocket: () => new WebSocket(`${wsBase}/api/v1/canvas/current/ws`) as unknown as SocketLike,
      onUpdate: (buffer, ctx) => {
        paint(canvasRef.current, buffer, ctx.palette);
        setBoard({ buffer, seq: buffer.seq });
        setLoadState('ready');
      },
      onPlacement: (message, ctx) => addPlacementToFeed(message, ctx.palette),
      onRollback: (ctx) => refreshFeedAfterRollback(ctx.palette),
      onGame: onGameMessage,
    });
    clientRef.current = client;
    // Surface a load failure instead of leaving a blank canvas, and never let the initial load reject
    // unhandled (a down/erroring API would otherwise be a silent blank screen + an unhandled rejection).
    client.start().catch(() => setLoadState('error'));
    return () => {
      client.stop();
      clientRef.current = null;
    };
  }, [addPlacementToFeed, refreshFeedAfterRollback, onGameMessage]);

  // Quick-look: whose pixel a mouse is over, and since when. A finger has no hover (the mouse events a
  // tap leaves behind are not one): it taps, and the pixel's tag says more. Pinch-zoom/drag-pan is P-AC-11.
  const [hover, setHover] = useState<{ label: string; left: number; top: number } | null>(null);
  const hoverCell = useRef<string>('');
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byMouse = useRef(true); // what the last pointer event came from

  // The eyedropper takes the color of a painted pixel, exactly, and goes back in its place. It reads the
  // board itself, so it works on every phone (the browser's own eyedropper is on no iPhone).
  const takeColor = useCallback(
    (cell: Cell) => {
      const color = clientRef.current?.buffer?.colorAt(cell.x, cell.y) ?? EMPTY_CELL;
      if (color === EMPTY_CELL || !dims) {
        setStatus('Nothing painted there. Tap a colored pixel.');
        return;
      }
      setPendingColor(color);
      setMix((was) => hexToHsv(colorHexForValue(dims.palette, color, EMPTY_HEX), was));
      setDropping(false);
      setStatus(`Picked up ${colorNameForValue(dims.palette, color)}.`);
    },
    [dims],
  );

  // Select the cell at a screen point. Driven by pointer-UP (a tap), not click — with pointer capture a
  // click can target the capturing container rather than the canvas, which would break selection.
  const selectAt = useCallback(
    (clientX: number, clientY: number, pointerType: string) => {
      const canvas = canvasRef.current;
      if (!canvas || !dims || loadState !== 'ready' || submitting) return; // ignore until loaded / while placing
      const cell = cellFromPoint(canvas.getBoundingClientRect(), clientX, clientY, dims.width, dims.height);
      if (!cell) {
        setSelected(null); // the table beside the board: let go of the pixel
        return;
      }
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      hoverCell.current = '';
      setHover(null);
      setStatus('');
      // A finger can't single out a 2px cell: the first touch dives to where cells are tappable and
      // the next one picks exactly. A mouse is precise at any zoom, so it never moves the view.
      const tooSmall = pointerType !== 'mouse' && boardFit !== null && boardFit.cell * viewport.scale < TAP_CELL_PX;
      if (tooSmall) {
        startGlide();
        setViewport(centerOn(cell, clampScale(FOCUS_CELL_PX / boardFit.cell, SCALE_MIN, maxScale)));
      }
      if (dropping) {
        if (!tooSmall) takeColor(cell);
        return;
      }
      setKeyboardCell(cell);
      // Picking a cell never places: Place is its own press (FE-INV-8). Pressing it again lets it go.
      setSelected((was) => (was && was.x === cell.x && was.y === cell.y ? null : cell));
    },
    [boardFit, centerOn, dims, dropping, loadState, maxScale, startGlide, submitting, takeColor, viewport.scale],
  );

  // The tray is always on screen, so picking a cell never hides the deliberate second step. Move
  // focus to it without scrolling; Escape and Cancel hand focus back to the keyboard-operable canvas.
  useEffect(() => {
    if (!selected) return;
    placementDialogRef.current?.focus({ preventScroll: true });
  }, [selected]);

  const onCanvasMove = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas || !dims) return;
      if (pointers.current.size > 0 || !byMouse.current) return; // panning, pinching and tapping are not hovering
      const rect = canvas.getBoundingClientRect();
      const cell = cellFromPoint(rect, event.clientX, event.clientY, dims.width, dims.height);
      setPointerCell(cell);
      if (selected) return; // selected-cell quick-look owns the same information
      const key = cell ? `${cell.x},${cell.y}` : '';
      if (key === hoverCell.current) return; // only refetch/reposition when the cell changes
      hoverCell.current = key;
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      setHover(null); // hide the previous cell's label at once — never show a stale one during the debounce
      if (!cell) return;
      // Position the tooltip in the (non-transformed) container, relative to its top-left.
      const crect = containerRef.current?.getBoundingClientRect();
      const left = crect ? event.clientX - crect.left : event.clientX - rect.left;
      const top = crect ? event.clientY - crect.top : event.clientY - rect.top;
      hoverTimer.current = setTimeout(() => {
        void fetchCurrentPixel(cell.x, cell.y).then((result) => {
          if (hoverCell.current === key) {
            setHover({ label: currentPixelLabel(result, dims.palette), left, top });
          }
        });
      }, 120);
    },
    [dims, selected],
  );

  const onCanvasLeave = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverCell.current = '';
    setPointerCell(null);
    setHover(null);
  }, []);

  // Pointer-up can queue a mousemove before React commits the selection. Cancel that pending hover
  // lookup once the selected-cell quick-look becomes the single owner of the same information.
  useEffect(() => {
    if (!selected) return;
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    hoverCell.current = '';
  }, [selected]);

  // Cancel pending timers on unmount (no setState-after-unmount / timer leak).
  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    if (glideTimer.current) clearTimeout(glideTimer.current);
  }, []);

  // --- Pan / zoom (P-AC-11). The canvas + selected highlight live in a transformed layer; the
  // screen↔cell mapping (cellFromPoint) still works because getBoundingClientRect reflects the
  // transform. Pointer events unify mouse + touch; two pointers pinch-zoom, one pointer drags. ---
  const containerPoint = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const rect = containerRef.current?.getBoundingClientRect();
    return rect ? { x: clientX - rect.left, y: clientY - rect.top } : { x: clientX, y: clientY };
  }, []);

  const zoomViewportAt = useCallback(
    (vp: Viewport, anchorX: number, anchorY: number, nextScale: number): Viewport => {
      if (!boardFit) return settle({ scale: nextScale, offsetX: vp.offsetX, offsetY: vp.offsetY });
      const absolute = {
        scale: vp.scale,
        offsetX: boardFit.baseX + vp.offsetX,
        offsetY: boardFit.baseY + vp.offsetY,
      };
      const zoomed = zoomAt(absolute, anchorX, anchorY, nextScale);
      return settle({
        scale: nextScale,
        offsetX: zoomed.offsetX - boardFit.baseX,
        offsetY: zoomed.offsetY - boardFit.baseY,
      });
    },
    [boardFit, settle],
  );

  const fitView = useCallback(() => {
    startGlide();
    setViewport({ scale: SCALE_MIN, offsetX: 0, offsetY: 0 });
  }, [startGlide]);

  // The − / + buttons: halve or double inside the same continuous, clamped zoom model, anchored on
  // the selected cell when there is one (so zooming never loses it), else on the stage center.
  const zoomBy = useCallback(
    (factor: number) => {
      startGlide();
      setViewport((vp) => {
        const next = clampScale(vp.scale * factor, SCALE_MIN, maxScale);
        if (!boardFit) return settle({ scale: next, offsetX: vp.offsetX, offsetY: vp.offsetY });
        const size = boardFit.cell * vp.scale;
        const anchorX = selected ? boardFit.baseX + vp.offsetX + (selected.x + 0.5) * size : stageSize.width / 2;
        const anchorY = selected ? boardFit.baseY + vp.offsetY + (selected.y + 0.5) * size : stageSize.height / 2;
        return zoomViewportAt(vp, anchorX, anchorY, next);
      });
    },
    [boardFit, maxScale, selected, settle, stageSize, startGlide, zoomViewportAt],
  );

  // The live feed is a map as much as a list: pressing an entry flies to the pixel it names.
  const showPlacement = useCallback(
    (entry: PlacementFeedEntry) => {
      const cell = feedCell(entry);
      if (!cell || !boardFit) return;
      startGlide();
      setSelected(null);
      setKeyboardCell(cell);
      setPopAt({ ...cell, at: Date.now() });
      setViewport(centerOn(cell, clampScale(Math.max(viewport.scale, FOCUS_CELL_PX / boardFit.cell), SCALE_MIN, maxScale)));
    },
    [boardFit, centerOn, maxScale, startGlide, viewport.scale],
  );

  // Wheel zoom needs a non-passive listener so the page doesn't scroll.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      setGlide(false);
      const anchor = containerPoint(e.clientX, e.clientY);
      setViewport((vp) =>
        zoomViewportAt(vp, anchor.x, anchor.y, clampScale(vp.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), SCALE_MIN, maxScale)),
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [containerPoint, maxScale, zoomViewportAt]);

  // Re-clamp the viewport when the container resizes (window resize / orientation change) — an old
  // panned offset can fall outside the new valid range.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const measured = (): StageSize => {
      const hud = hudRef.current;
      return { width: el.clientWidth, height: el.clientHeight, hud: hud ? hud.offsetTop + hud.offsetHeight + HUD_GAP : 0 };
    };
    setStageSize(measured());
    // Flushed at once, before the new size is painted: the board, its lines and its marks answer in the
    // same frame. A frame late, the lines were stretched off their cells and the board then jumped.
    const ro = new ResizeObserver(() => flushSync(() => setStageSize(measured())));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Whenever the stage or the cell in play changes, settle the view again. A stage that changed size
  // (the tray grew, the phone turned) re-fits a fitted board; a zoomed-in one keeps its cells the
  // size they were and the same spot in the middle. The cell in play is never left off screen.
  const lastStage = useRef<{ fit: BoardFit; stage: StageSize } | null>(null);
  useLayoutEffect(() => {
    const before = lastStage.current;
    if (boardFit) lastStage.current = { fit: boardFit, stage: stageSize };
    const resized = before !== null && before.fit !== boardFit;
    const cell = selected ?? (document.activeElement === canvasRef.current ? keyboardCell : null);
    setViewport((vp) => {
      if (!boardFit) return settle(vp);
      let next = vp;
      if (before && resized && vp.scale > SCALE_MIN) {
        const scale = clampScale((vp.scale * before.fit.cell) / boardFit.cell, SCALE_MIN, maxScale);
        const was = before.fit.cell * vp.scale;
        const size = boardFit.cell * scale;
        next = {
          scale,
          offsetX: stageSize.width / 2 - boardFit.baseX - ((before.stage.width / 2 - before.fit.baseX - vp.offsetX) / was) * size,
          offsetY: stageSize.height / 2 - boardFit.baseY - ((before.stage.height / 2 - before.fit.baseY - vp.offsetY) / was) * size,
        };
      }
      next = settle(next);
      if (!cell) return next;
      if (selected && resized) return centerOn(cell, next.scale);
      const size = boardFit.cell * next.scale;
      const left = boardFit.baseX + next.offsetX + cell.x * size;
      const top = boardFit.baseY + next.offsetY + cell.y * size;
      const inView = left >= 0 && top >= 0 && left + size <= stageSize.width && top + size <= stageSize.height;
      return inView ? next : centerOn(cell, next.scale);
    });
  }, [boardFit, centerOn, keyboardCell, maxScale, selected, settle, stageSize]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    byMouse.current = e.pointerType === 'mouse';
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverCell.current = '';
    setHover(null);
    unlock(); // a press: from here the game may make its sounds
    setGlide(false); // a finger on the board takes over from any animation in flight
    try {
      containerRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      // a non-active / synthetic pointer can't be captured — harmless
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragMoved.current = false;
    dragStart.current = { x: e.clientX, y: e.clientY };
    if (pointers.current.size === 2) {
      multiTouched.current = true; // a pinch — the eventual pointer-up is never a tap
      const [a, b] = [...pointers.current.values()];
      if (a && b) pinchRef.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  }, []);

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      byMouse.current = e.pointerType === 'mouse';
      const prev = pointers.current.get(e.pointerId);
      if (!prev) return; // not dragging — let the hover handler run
      const cur = { x: e.clientX, y: e.clientY };
      pointers.current.set(e.pointerId, cur);
      if (pointers.current.size >= 2) {
        const [a, b] = [...pointers.current.values()];
        if (!a || !b) return;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const prevDist = pinchRef.current ?? dist;
        pinchRef.current = dist;
        const mid = containerPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
        dragMoved.current = true;
        setViewport((vp) => zoomViewportAt(vp, mid.x, mid.y, pinchScale(vp.scale, dist, prevDist, SCALE_MIN, maxScale)));
        return;
      }
      // Cumulative distance from the press origin — a slow multi-step drag still counts as a drag, not a tap.
      const start = dragStart.current;
      if (start && Math.hypot(cur.x - start.x, cur.y - start.y) > 4) dragMoved.current = true;
      if (!dragMoved.current) return; // still within the tap dead-zone — don't pan on jitter
      setViewport((vp) => settle({ scale: vp.scale, offsetX: vp.offsetX + (cur.x - prev.x), offsetY: vp.offsetY + (cur.y - prev.y) }));
    },
    [containerPoint, maxScale, settle, zoomViewportAt],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      const wasSingle = pointers.current.size === 1;
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) pinchRef.current = null;
      // A tap: the last pointer lifted, it never dragged, and no second pointer touched this gesture.
      if (wasSingle && !dragMoved.current && !multiTouched.current) selectAt(e.clientX, e.clientY, e.pointerType);
      if (pointers.current.size === 0) multiTouched.current = false; // reset for the next gesture
    },
    [selectAt],
  );

  // Pointer CANCEL (the OS/browser aborted the gesture, e.g. a scroll/zoom takeover). Same state
  // cleanup as onPointerUp but WITHOUT selectAt — a canceled gesture is not a tap, so it must not
  // place a selection. (Reusing onPointerUp here would register a spurious cell selection; dropping
  // the handler entirely would leak the pointer and wedge the next gesture.)
  const onPointerCancel = useCallback((e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchRef.current = null;
    if (pointers.current.size === 0) multiTouched.current = false;
  }, []);

  const onCanvasFocus = useCallback(() => {
    if (pointers.current.size > 0) return; // pointer selection initializes the actual clicked cell on pointer-up
    if (dims && loadState === 'ready') setKeyboardCell((cell) => cell ?? selected ?? { x: 0, y: 0 });
  }, [dims, loadState, selected]);

  const onCanvasKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLCanvasElement>) => {
      if (!dims || loadState !== 'ready' || submitting) return;
      const cell = keyboardCell ?? selected ?? { x: 0, y: 0 };
      const arrows: readonly CellArrowKey[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (arrows.includes(event.key as CellArrowKey)) {
        event.preventDefault();
        setKeyboardCell(moveCell(cell, event.key as CellArrowKey, dims.width, dims.height));
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (dropping) {
          takeColor(cell);
          return;
        }
        setKeyboardCell(cell);
        setSelected(cell);
        setStatus('');
      }
    },
    [dims, dropping, keyboardCell, loadState, selected, submitting, takeColor],
  );

  // The mixer opens on the color in hand and changes nothing until it is touched. With an empty hand it
  // hands over the color it shows.
  const openMixer = (): void => {
    if (pendingColor === null) setPendingColor(encodeCustomColor(hsvToHex(mix)));
    else if (pendingColor !== encodeCustomColor(hsvToHex(mix)) && dims) setMix(hexToHsv(colorHexForValue(dims.palette, pendingColor, FIRST_MIX), mix));
    setMixing(true);
  };
  const closeMixer = (): void => {
    setMixing(false);
    setDropping(false);
  };
  const mixTo = (color: Hsv): void => {
    setMix(color);
    setPendingColor(encodeCustomColor(hsvToHex(color)));
  };
  const toggleDropper = (): void => {
    setSelected(null); // the board has to be clear to read
    setStatus(dropping ? '' : 'Tap a pixel to take its color.');
    setDropping(!dropping);
  };

  // A new player is offered the practice round once; the menu replays it any time.
  useEffect(() => {
    if (!signedIn) return undefined;
    let active = true;
    void api<platform.TutorialResponse>('GET', '/api/v1/tutorials/quad').then((res) => {
      if (active && shouldOffer(res.data, tutorialSeen('quad', QUAD_TUTORIAL_VERSION))) setTutorialOpen(true);
    });
    return () => {
      active = false;
    };
  }, [signedIn]);

  // An event starting is heard once (only after a press has let the page make sound).
  const runningEvent = liveBanner?.running ? liveBanner.id : '';
  const heardEvent = useRef('');
  useEffect(() => {
    if (runningEvent && heardEvent.current !== runningEvent) play('event');
    heardEvent.current = runningEvent;
  }, [runningEvent]);

  const pendingHex = pendingColor !== null && dims ? colorHexForValue(dims.palette, pendingColor, EMPTY_HEX) : undefined;

  // The one button does the one thing in hand: place, or the armed power-up (arm, then act). Every
  // press is one idempotent command; pressing again after a lost answer repeats the same key.
  const confirm = useCallback(async () => {
    if (submitting) return; // single in-flight play only
    const act = armedKind ?? 'place';
    const paints = act === 'place' || act === 'burst';
    if ((act !== 'second_wind' && !selected) || (paints && pendingColor === null)) return;
    unlock();
    setSubmitting(true);
    setStatus(''); // the Place button itself says "Placing…"
    const fingerprint = JSON.stringify([act, selected?.x, selected?.y, paints ? pendingColor : null]);
    const placementCanvasId = clientRef.current?.canvasId ?? null;
    const priorIntent = placementIntentRef.current;
    const idempotencyKey = priorIntent?.fingerprint === fingerprint ? priorIntent.key : crypto.randomUUID();
    placementIntentRef.current = { fingerprint, key: idempotencyKey };
    const path = paints ? 'pixels' : act === 'shield' ? 'shields' : 'powerups/second-wind';
    const command = paints ? { at: selected, color: pendingColor, ...(act === 'burst' ? { use: 'burst' } : {}) } : act === 'shield' ? { at: selected } : {};
    try {
      const res = await fetch(apiPath(`/api/v1/canvas/current/${path}`), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
        credentials: 'include', // send the session cookie; anonymous → 401
        body: JSON.stringify(command),
      });
      const body = (await res.json().catch(() => null)) as unknown;
      if (res.ok && !paints) {
        if (!isPowerupResponse(body)) {
          setStatus('The server returned an invalid response. Try again.');
          return;
        }
        placementIntentRef.current = null;
        if (body.me) setStanding(body.me, body.now);
        else reloadGame();
        setArmed(null);
        play('earn');
        if (body.shield) {
          onGameMessage({ type: 'ShieldRaised', shield: body.shield, now: body.now });
          setStatus(`Shield up for ${formatCountdown(body.shield.endsAt - body.now)}.`);
          setSelected(null);
          canvasRef.current?.focus({ preventScroll: true });
        } else {
          setStatus('Second Wind: one charge back.');
        }
      } else if (res.status === 201 && selected) {
        // Feed the REST result through the controller's normal sequence/gap guard. It may apply the
        // next contiguous event immediately; if another user's lower sequence is missing, it will
        // resnapshot instead of painting stale state or advancing past the gap.
        const validResult = isPlacePixelResultResponse(body);
        if (placementIntentIsSettled(res.status, validResult)) placementIntentRef.current = null;
        if (!validResult) {
          setStatus('The server returned an invalid placement response. Try again.');
          return;
        }
        clientRef.current?.applyConfirmedPlacement(body, placementCanvasId, sessionIdentity(session));
        const result = isPlacementGame(body.game) ? body.game : undefined;
        if (result?.me) setStanding(result.me, result.now);
        else if (me) reloadGame(); // a replayed command carries no standing: ask
        else if (body.cooldownMs > 0) startCooldown(body.cooldownMs); // display the countdown
        setArmed(null);
        setStatus(placedMessage(body.cells?.length ?? 1, result));
        play(result && result.earned.length > 0 ? 'earn' : 'place', DROP_MS);
        accountChanged(); // a placement pays tickets: the count in the corner asks the server again
        // Let go of the cell so the new pixel shows unobstructed and a stray press can't spend the
        // next charge on the same spot; the color stays in hand for the next one.
        const landed = act === 'burst' && g && dims ? armedRect(g, 'burst', selected, dims.width, dims.height) : null;
        setPopAt({ ...(landed ?? selected), ...(pendingHex ? { color: pendingHex } : {}), at: Date.now() });
        setSelected(null);
        canvasRef.current?.focus({ preventScroll: true });
      } else {
        if (placementIntentIsSettled(res.status, false)) placementIntentRef.current = null;
        const error = isRecord(body) && isRecord(body['error']) ? body['error'] : null;
        const details = error && isRecord(error['details']) ? error['details'] : null;
        // The server knows better than the screen did: with a battery, ask where it stands; without
        // one, reflect its retry-after as the countdown.
        const retryAfterMs = details?.['retryAfterMs'];
        if (me && (res.status === 409 || res.status === 429)) reloadGame();
        else if (typeof retryAfterMs === 'number' && retryAfterMs > 0) startCooldown(retryAfterMs);
        if (details?.['reason'] === 'no_powerup') setArmed(null);
        const code = typeof error?.['code'] === 'string' ? error['code'] : undefined;
        const message = typeof error?.['message'] === 'string' ? error['message'] : undefined;
        setStatus(refusalMessage(details?.['reason']) ?? placementStatusMessage(res.status, code, message));
      }
    } catch {
      setStatus('Network error — could not reach the server.');
    } finally {
      setSubmitting(false);
    }
  }, [armedKind, dims, g, me, onGameMessage, reloadGame, setStanding, selected, pendingColor, pendingHex, submitting, startCooldown, session]);

  const cancel = useCallback(() => {
    setSelected(null);
    setStatus('');
    canvasRef.current?.focus({ preventScroll: true });
  }, []);

  const palette = dims ? getPaletteByKey(dims.palette) : null;
  const pickerColors = palette?.colors.slice(0, 15) ?? [];
  const mixedInHand = pendingColor !== null && !pickerColors.some((c) => c.index === pendingColor);
  // What the button is for: a placement, or the power-up in hand. A Second Wind needs neither a cell
  // nor a color, a Shield no color; neither waits on the battery.
  const act = armedKind ?? 'place';
  const paints = act === 'place' || act === 'burst';
  const shield = g && act !== 'second_wind' ? shieldAt(g.shields, selected, serverNow) : null;
  const myTurn = g && me && serverNow ? turn(g, selected, serverNow, act === 'burst') : null;
  const waitMs = myTurn ? (myTurn.can ? 0 : myTurn.waitMs) : cooldownRemainingMs;
  const state = placeState({
    load: loadState,
    signedOut: session !== null && !session.authenticated,
    submitting,
    cooldownMs: paints ? waitMs : 0,
    hasCell: act === 'second_wind' || selected !== null,
    hasColor: !paints || pendingColor !== null,
    blocked: act === 'second_wind' ? me !== undefined && me.charges >= me.cap : act !== 'burst' && shield !== null,
  });
  const countdown = formatCountdown(waitMs);
  const placeLabel = {
    loading: 'Pick a color',
    offline: 'Offline',
    signin: 'Sign in to place',
    placing: 'Placing…',
    cooldown: `Next in ${countdown}`,
    'pick-color': 'Pick a color',
    'pick-pixel': act === 'shield' ? 'Pick a spot' : 'Pick a pixel',
    blocked: shield ? `Shielded ${formatCountdown(shield.endsAt - serverNow)}` : 'Battery full',
    ready: act === 'burst' ? 'Burst here' : act === 'shield' ? 'Raise shield' : act === 'second_wind' ? 'Use Second Wind' : myTurn?.free ? 'Place free pixel' : 'Place pixel',
  }[state];
  // 0 → 1 as the next charge (or the plain cooldown) comes back.
  const charge = me && serverNow ? refillProgress(me, serverNow) : cooldownSpan > 0 ? 1 - cooldownRemainingMs / cooldownSpan : 1;
  const coordinateCell = pointerCell ?? selected ?? keyboardCell;
  const coordinateLabel = coordinateCell ? `(${coordinateCell.x}, ${coordinateCell.y})` : '(--, --)';
  // Where the board and its cells sit on the stage, in real screen pixels. The marks drawn from these
  // (cell lines, the selection reticle) stay hairline-sharp at any zoom because they are never scaled.
  const cellSize = boardFit ? boardFit.cell * viewport.scale : 0;
  const boardLeft = boardFit ? onScreenPixel(boardFit.baseX + viewport.offsetX) : 0;
  const boardTop = boardFit ? onScreenPixel(boardFit.baseY + viewport.offsetY) : 0;
  const rectBox = (rect: gameplay.Rect): React.CSSProperties => ({
    left: boardLeft + rect.x * cellSize,
    top: boardTop + rect.y * cellSize,
    width: rect.w * cellSize,
    height: rect.h * cellSize,
  });
  const cellBox = (cell: Cell & { readonly w?: number; readonly h?: number }): React.CSSProperties => rectBox({ x: cell.x, y: cell.y, w: cell.w ?? 1, h: cell.h ?? 1 });
  const preview = g && dims ? armedRect(g, armedKind, selected, dims.width, dims.height) : null;
  const zone = liveBanner?.zone ?? null;
  // Quad Pulse's jump (ADR-0022): opened from the homepage card with `?at=x,y,w,h`, the canvas glides to
  // that region once it is drawn and outlines it for a few seconds. Once per page load.
  const jumped = useRef(false);
  const [jumpRect, setJumpRect] = useState<gameplay.Rect | null>(null);
  useEffect(() => {
    if (jumped.current || !boardFit || !dims || loadState !== 'ready' || stageSize.width <= 0) return;
    jumped.current = true;
    const at = jumpTarget(window.location.search, dims.width, dims.height);
    if (!at) return;
    // On the next frame, as the stage-resize effect above does, so the jump is one render, not a cascade.
    const scale = Math.min(stageSize.width, stageSize.height) / (boardFit.cell * Math.max(at.w, at.h, 8) * 1.5);
    const view = centerOn({ x: at.x + Math.floor(at.w / 2), y: at.y + Math.floor(at.h / 2) }, clampScale(scale, SCALE_MIN, maxScale));
    requestAnimationFrame(() => {
      startGlide();
      setViewport(view);
      setJumpRect(at);
    });
  }, [boardFit, centerOn, dims, loadState, maxScale, stageSize, startGlide]);
  useEffect(() => {
    if (!jumpRect) return;
    const t = setTimeout(() => setJumpRect(null), JUMP_OUTLINE_MS);
    return () => clearTimeout(t);
  }, [jumpRect]);
  const showZone = (): void => {
    if (!zone || !boardFit) return;
    startGlide();
    const scale = Math.min(stageSize.width, stageSize.height) / (boardFit.cell * Math.max(zone.w, zone.h) * 1.5);
    setViewport(centerOn({ x: zone.x + Math.floor(zone.w / 2), y: zone.y + Math.floor(zone.h / 2) }, clampScale(scale, SCALE_MIN, maxScale)));
  };
  // The game's own corner of the menu: the rules, the practice round, the sound switch.
  const extras = (
    <>
      <button type="button" popoverTarget="quad-game-menu" popoverTargetAction="hide" disabled={!g} onClick={() => howRef.current?.showModal()}>
        How it works
      </button>
      <button type="button" popoverTarget="quad-game-menu" popoverTargetAction="hide" onClick={() => setTutorialOpen(true)}>
        Practice round
      </button>
      <button
        type="button"
        aria-pressed={sound}
        onClick={() => {
          unlock();
          setSoundOn(!sound);
        }}
      >
        Sound: {sound ? 'on' : 'off'}
      </button>
    </>
  );
  const pickedColor = selected && board ? board.buffer.colorAt(selected.x, selected.y) : EMPTY_CELL;
  const around = preview ?? (selected ? { ...selected, h: 1 } : null); // the block a power-up would paint, else the pixel
  const spot =
    selected && around && boardFit
      ? tagSpot(
          { middle: boardLeft + (selected.x + 0.5) * cellSize, top: boardTop + around.y * cellSize, height: around.h * cellSize },
          stageSize.width,
          stageSize.height,
          boardFit.pads,
        )
      : null;
  const spent = signedIn && me?.charges === 0;
  const nav = mainNav('canvas');
  // One account read for both places the player shows: the bar at a desk, the HUD on a phone.
  const account = useAccount();
  const live = (
    <span className="quad-live">
      {/* Steady while connected; only loading blinks, so a dot caught mid-blink never reads as a dropped line. */}
      <span className={loadState === 'loading' ? 'quad-dot quad-blink' : 'quad-dot'} style={{ background: loadState === 'ready' ? 'var(--live-red)' : 'var(--status-orange)' }} />
      {loadState === 'loading' ? <span role="img" aria-label="Loading">···</span> : <span>{loadState === 'ready' ? 'LIVE' : 'OFFLINE'}</span>}
      {/* A real count of signed-in players here, or the next live hour; nothing below Quad's minimum. */}
      <LiveNow gameId="quad" className="quad-live-now" short />
    </span>
  );
  // One key for the view on a phone, where two fingers do the rest: in to cells a thumb can press, and
  // back out to the whole board.
  const zoomedIn = viewport.scale > SCALE_MIN + 0.001;
  const viewKey = (
    <button
      type="button"
      className="quad-hud-btn"
      aria-label={zoomedIn ? 'Fit the whole canvas' : 'Zoom in'}
      disabled={!boardFit}
      onClick={() => (zoomedIn ? fitView() : zoomBy(Math.max(2, FOCUS_CELL_PX / (boardFit?.cell ?? FOCUS_CELL_PX))))}
    >
      <svg aria-hidden width="20" height="20" viewBox="0 0 10 10" shapeRendering="crispEdges">
        <path d={zoomedIn ? 'M0 0h4v1H1v3H0zM6 0h4v4H9V1H6zM0 6h1v3h3v1H0zM9 6h1v4H6V9h3zM3 3h4v4H3z' : 'M2 0h3v1H2zM1 1h1v1H1zM5 1h1v1H5zM0 2h1v3H0zM6 2h1v3H6zM1 5h1v1H1zM5 5h1v1H5zM2 6h3v1H2zM6 6h1v1h1v1h1v1h1v1H8V9H7V8H6zM3 2h1v1h1v1H4v1H3V4H2V3h1z'} fill="currentColor" />
      </svg>
    </button>
  );
  // In the rail's top bar at a desk, where nothing floats over the board.
  const zoom = (
    <div className="quad-zoom">
      <button
        type="button"
        className="quad-hud-btn"
        aria-label="Zoom out"
        disabled={viewport.scale <= SCALE_MIN + 0.001}
        onClick={() => zoomBy(0.5)}
      >
        <svg aria-hidden width="14" height="14" viewBox="0 0 7 7" shapeRendering="crispEdges">
          <path d="M1 3h5v1H1z" fill="currentColor" />
        </svg>
      </button>
      <button
        type="button"
        className="quad-hud-btn"
        aria-label="Zoom in"
        disabled={viewport.scale >= maxScale - 0.001}
        onClick={() => zoomBy(2)}
      >
        <svg aria-hidden width="14" height="14" viewBox="0 0 7 7" shapeRendering="crispEdges">
          <path d="M1 3h2V1h1v2h2v1H4v2H3V4H1z" fill="currentColor" />
        </svg>
      </button>
      <button type="button" className="quad-hud-btn" aria-label="Fit the whole canvas" onClick={fitView}>
        <svg aria-hidden width="14" height="14" viewBox="0 0 7 7" shapeRendering="crispEdges">
          <path d="M0 0h3v1H1v2H0zM4 0h3v3H6V1H4zM0 4h1v2h2v1H0zM6 4h1v3H4V6h2z" fill="currentColor" />
        </svg>
      </button>
    </div>
  );
  // Cell lines, drawn straight onto device pixels: a line never blurs or goes missing at an odd zoom.
  useLayoutEffect(() => {
    const canvas = gridRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !dims) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(stageSize.width * dpr);
    const height = Math.round(stageSize.height * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    // Its own size, not the stage's: should the stage ever change first, the lines are cut, never stretched.
    canvas.style.width = `${width / dpr}px`;
    canvas.style.height = `${height / dpr}px`;
    ctx.clearRect(0, 0, width, height);
    if (cellSize < GRID_CELL_PX) return;
    const px = (value: number): number => Math.round(value * dpr);
    const line = Math.max(1, Math.round(dpr / 1.5)); // a hairline on any screen
    const left = Math.max(0, px(boardLeft));
    const top = Math.max(0, px(boardTop));
    const right = Math.min(width, px(boardLeft + dims.width * cellSize));
    const bottom = Math.min(height, px(boardTop + dims.height * cellSize));
    ctx.beginPath(); // one path, so crossings are no darker than the lines
    for (let x = Math.max(0, Math.ceil(-boardLeft / cellSize)); x <= dims.width && px(boardLeft + x * cellSize) <= width; x += 1) {
      ctx.rect(px(boardLeft + x * cellSize), top, line, bottom - top);
    }
    for (let y = Math.max(0, Math.ceil(-boardTop / cellSize)); y <= dims.height && px(boardTop + y * cellSize) <= height; y += 1) {
      ctx.rect(left, px(boardTop + y * cellSize), right - left, line);
    }
    ctx.fillStyle = '#0000002e';
    ctx.fill();
  }, [boardLeft, boardTop, cellSize, dims, stageSize]);

  return (
    <div className="quad-game">
      {account?.authenticated ? <CheersFor key={account.card.handle} handle={account.card.handle} unread={account.unread} onShown={cheered} /> : null}
      <AppBar tenantLabel={tenantLabel} nav={nav} right={<GameMeView account={account} />} />
      <h1 className="quad-sr-only">Live canvas</h1>
      <div className="quad-game-body">
        <div ref={hudRef} className="quad-game-hud">
          <div>
            {/* The plate: the game's name over its live line. Pressing it opens the game's menu. */}
            <button type="button" className="quad-plate" popoverTarget="quad-game-menu" aria-label="Quad menu">
              <span className="quad-plate__name">
                <PixelLogo size={6} />
                <span className="quad-wordmark">Quad</span>
                <span aria-hidden className="quad-plate__caret">
                  ▾
                </span>
              </span>
              {live}
            </button>
          </div>
          <div>
            <GameMeView account={account} />
          </div>
        </div>
        <nav id="quad-game-menu" popover="auto" className="quad-game-menu" aria-label="Quad">
          {nav.map((item) =>
            item.away ? (
              <a key={item.href} href={item.href}>
                {item.label}
              </a>
            ) : (
              <Link key={item.href} href={item.href} aria-current={item.active ? 'page' : undefined}>
                {item.label}
              </Link>
            ),
          )}
          {extras}
        </nav>

        <div className="quad-game-board">
          <div
            ref={containerRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            className="quad-canvas-stage"
            style={{ touchAction: 'none', cursor: loadState === 'ready' ? 'grab' : 'default' }}
          >
            {/* The board at its real size, never a scaled picture of it: a phone may soften a scaled layer. */}
            <div className={glide ? 'quad-canvas-layer quad-glide' : 'quad-canvas-layer'} style={boardFit && dims ? rectBox({ x: 0, y: 0, w: dims.width, h: dims.height }) : { inset: 0 }}>
              <canvas
                ref={canvasRef}
                tabIndex={0}
                onMouseMove={onCanvasMove}
                onMouseLeave={onCanvasLeave}
                onFocus={onCanvasFocus}
                onKeyDown={onCanvasKeyDown}
                aria-busy={loadState === 'loading'}
                aria-label="Live canvas — focus the canvas to navigate cells with the arrow keys, then press Enter to choose a color; tap a cell to place; drag to pan, pinch or scroll to zoom"
                className="quad-canvas"
                style={{ width: '100%', height: '100%', display: 'block', cursor: dims && loadState === 'ready' ? 'crosshair' : 'default' }}
              />
            </div>

            {boardFit && dims && (
              <div aria-hidden className={glide ? 'quad-canvas-marks quad-glide' : 'quad-canvas-marks'}>
                {/* The board's frame and the shadow it throws on the table. */}
                <div className="quad-frame" style={rectBox({ x: 0, y: 0, w: dims.width, h: dims.height })} />
                <canvas ref={gridRef} className="quad-canvas-grid" />
                {zone && <div className="quad-zone" style={rectBox(zone)} />}
                {jumpRect && <div className="quad-jump" style={rectBox(jumpRect)} />}
                {g?.shields.filter((s) => serverNow < s.endsAt).map((s) => <div key={s.id} className="quad-shield" style={rectBox(s)} />)}
                {preview && <div className="quad-armed" data-kind={armedKind} style={rectBox(preview)} />}
                {selected ? (
                  // The reticle's ring holds still; the color in hand blinks inside it: a preview,
                  // never mistaken for a placed pixel.
                  <div className="quad-marquee" data-placing={submitting ? '' : undefined} style={{ ...cellBox(selected), '--fill': pendingHex } as React.CSSProperties} />
                ) : keyboardCell ? (
                  <div className="quad-keycell" style={cellBox(keyboardCell)} />
                ) : null}
                {popAt && (
                  <LandingArt
                    key={popAt.at}
                    left={boardLeft + popAt.x * cellSize}
                    top={boardTop + popAt.y * cellSize}
                    width={(popAt.w ?? 1) * cellSize}
                    height={(popAt.h ?? 1) * cellSize}
                    cell={cellSize}
                    color={popAt.color ?? null}
                  />
                )}
              </div>
            )}

            {loadState !== 'ready' && (
              <div role={loadState === 'error' ? 'alert' : 'status'} className="quad-canvas-veil">
                {/* Until the board is here: a board, blank. */}
                {loadState === 'error' ? 'Could not load the canvas. Please refresh to retry.' : <span role="img" aria-label="Loading the board" className="quad-ghost" />}
              </div>
            )}

            {hover && (
              <div
                role="status"
                className="quad-tooltip"
                style={{ left: hover.left, top: hover.top, transform: 'translate(12px, 12px)' }}
              >
                {hover.label}
              </div>
            )}
          </div>

          <EventBanner banner={liveBanner} paused={paused} {...(zone ? { onShowZone: showZone } : {})} />
          {/* It steps aside the moment Place is pressed: the landing has the stage. */}
          {selected && spot && dims && !submitting && (
            <PixelTag
              key={`${selected.x},${selected.y}`}
              x={selected.x}
              y={selected.y}
              color={pickedColor === EMPTY_CELL ? null : pickedColor}
              palette={dims.palette}
              spot={spot}
              gliding={glide}
              me={sessionIdentity(session)?.handle ?? null}
              onClose={cancel}
            >
              <div className="quad-report-slot">
                <ReportControl x={selected.x} y={selected.y} />
              </div>
            </PixelTag>
          )}
          {/* A phone's keys, along the foot of the board: the way back at the left as everywhere in
              Afterclass, your link once the battery is spent, and the view key. */}
          <div className="quad-game-keys">
            <GameBack />
            {!roomy && spent && <SessionShare onSaid={setStatus} />}
            {!roomy && viewKey}
          </div>
          {/* The landing says it for the eye; a screen reader still hears it. */}
          <p role="status" aria-live="polite" className="quad-toast" data-quiet={status === PLACED ? '' : undefined}>
            {status}
          </p>
        </div>

        <div
          ref={placementDialogRef}
          role={selected ? 'dialog' : 'region'}
          aria-label={selected ? 'Place a pixel' : 'Your next pixel'}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && selected && !submitting) cancel();
          }}
          className="quad-game-dock"
        >
          <div className="quad-dock-bar">
            {live}
            <span className="quad-coordinate-readout quad-pixel">{coordinateLabel}</span>
            {zoom}
          </div>

          {mixing ? (
            <ColorMixer color={mix} dropping={dropping} disabled={submitting} onMix={mixTo} onDrop={toggleDropper} onClose={closeMixer} />
          ) : (
            <div role="group" aria-label="Choose a color" className="quad-color-grid">
              {pickerColors.map((c) => (
                <button
                  key={c.index}
                  type="button"
                  data-palette-color
                  aria-label={c.name}
                  aria-pressed={pendingColor === c.index}
                  disabled={submitting}
                  onClick={() => setPendingColor(c.index)}
                  className={pendingColor === c.index ? 'quad-swatch quad-swatch--selected' : 'quad-swatch'}
                  style={{ background: c.hex }}
                />
              ))}
              {/* Any other color. Once one is mixed the key wears it. */}
              <button
                type="button"
                aria-label="Mix a color"
                aria-expanded={false}
                title="Mix a color"
                disabled={submitting}
                onClick={openMixer}
                className={mixedInHand ? 'quad-swatch quad-swatch--mix quad-swatch--selected' : 'quad-swatch quad-swatch--mix'}
                style={mixedInHand ? { background: pendingHex } : undefined}
              >
                <Sprite name="plus" size={18} />
              </button>
            </div>
          )}

          <div className="quad-act">
            {state === 'signin' ? (
              <a className="quad-place" data-state="signin" href="/signin">
                <span className="quad-place__label">{placeLabel}</span>
              </a>
            ) : (
              <button
                type="button"
                className="quad-place"
                data-state={state}
                disabled={state !== 'ready'}
                onClick={() => void confirm()}
                style={state === 'cooldown' ? ({ '--charge': charge } as React.CSSProperties) : undefined}
              >
                <span className="quad-place__label">{placeLabel}</span>
                {/* An empty battery is the key itself, filling. */}
                {me && serverNow > 0 && state !== 'cooldown' && <Battery me={me} now={serverNow} />}
              </button>
            )}
            {me && serverNow > 0 && (
              <PowerupSlots
                held={me.powerups}
                armed={armed}
                disabled={submitting}
                onArm={(slot) => {
                  unlock();
                  setArmed(slot);
                }}
              />
            )}
          </div>
          {/* The battery is spent: the end of a play session, and the moment to pass the link on. */}
          {roomy && spent && <SessionShare roomy />}
          <div className="quad-dock-extras">{extras}</div>

          <div className="quad-just-placed">
            <div className="quad-just-placed__title">
              <span className="quad-dot quad-blink" style={{ background: 'var(--live-red)' }} />
              <span>Just placed</span>
            </div>
            <div className="quad-just-placed__list">
              {placementFeed.length > 0 ? (
                placementFeed.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="quad-just-placed__row"
                    aria-label={`${entry.by} placed ${entry.coord}. Show this pixel`}
                    onClick={() => showPlacement(entry)}
                  >
                    <span className="quad-just-placed__swatch" style={{ background: entry.hex }} />
                    <span>{entry.by}</span>
                    <span>{entry.coord}</span>
                  </button>
                ))
              ) : (
                <div className="quad-just-placed__empty">Waiting for live placements.</div>
              )}
            </div>
          </div>
        </div>
      </div>
      <dialog ref={howRef} className="quad-sheet" aria-labelledby="quad-how-title">
        <header>
          <h2 id="quad-how-title">How Quad works</h2>
          <form method="dialog">
            <button type="submit" className="quad-dock-close" aria-label="Close">
              ✕
            </button>
          </form>
        </header>
        {g && <HowItWorks game={g} />}
      </dialog>
      {tutorialOpen && (
        <QuadTutorial
          paletteKey={dims?.palette ?? 'default'}
          report={signedIn}
          onClose={() => {
            setTutorialOpen(false);
            if (signedIn) accountChanged(); // finishing it pays once: show the new count
          }}
        />
      )}
    </div>
  );
}
