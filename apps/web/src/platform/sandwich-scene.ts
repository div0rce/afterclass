// apps/web — Fat Sandwich, drawn (docs/SANDWICH.md §6): two sandwiches on a grease truck's counter at dusk,
// seen from the corner like the halls, in square pixels. The food is one sheet (public/sandwich/food.png,
// baked by scripts/build-sandwich-art.mjs); the sky, the counter and everything that moves are drawn here.
//
// The scene shows a run and decides nothing. What is only for the eye (the camera that climbs, crumbs, a
// shake, the top bun) lives here and never in the rules.
import * as sw from '@quad/sandwich';
import list from './sandwich-food.json';

const INK = '#0b0e24';
const GLOW = '#fff08c';
/** Cells to a unit across, along the counter's edge, and up: the view the food was baked in. */
const ACROSS = 1.25;
const DOWN = 0.625;
const UP = 1.5;
/** The fewest cells a stage shows, across and high. */
const CELLS_ACROSS = 292;
const CELLS_HIGH = 430;
/** The furthest a sandwich stands from the middle. */
const WIDEST = 120;
/** From the bottom of the stage to the counter. */
const FLOOR = 62;
const SKY_HIGH = 900;
const BUN_MS = 350;

type Picture = keyof typeof list.at;
interface Crumb { x: number; y: number; vx: number; vy: number; left: number; readonly color: string }
interface View { cam: number; shake: number; crumbs: Crumb[] }
export type Face = 'ok' | 'happy' | 'worried' | 'sad';

export interface Kitchen {
  /** Draw a run as it stands. */
  readonly frame: (state: sw.State, now: number) => void;
  readonly dispose: () => void;
}
export interface KitchenOptions {
  readonly reduced: boolean;
  /** Something happened in the run: once each, as it is drawn. */
  readonly onEvent?: (fx: sw.Fx) => void;
}

// ---- The place -------------------------------------------------------------------------------------

/** The sky from the horizon up. It gets later as a sandwich climbs. */
const SKY = ['#ffb36b', '#ff9668', '#f77a72', '#dc6282', '#b2528f', '#844792', '#5b3f8c', '#3c3479', '#292b63', '#1b2150', '#121840', '#0d1234'];
const GRAIN = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const CLOUDS = [
  [0.18, 250, 26, '#8d5a9c', '#b9779f'], [0.8, 330, 34, '#5a4a92', '#7a62a5'], [0.3, 420, 30, '#3e3c7e', '#575397'],
  [0.6, 600, 38, '#232a5e', '#343c78'], [0.15, 720, 30, '#1c2354', '#2a3269'],
] as const;
const PUFFS = [[-0.7, 0.24], [-0.25, 0.42], [0.25, 0.34], [0.7, 0.2]] as const;
const BULBS = ['#ffd86b', '#ff8f6b', '#8fe0d0'];

const rgb = (hex: string): readonly number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function sheetOf(w: number, h: number): readonly [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('no 2d canvas');
  return [c, g];
}
function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
const scatter = (n: number): number => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function paintSky(w: number): HTMLCanvasElement {
  const [c, g] = sheetOf(w, SKY_HIGH);
  const image = g.createImageData(w, SKY_HIGH);
  const tones = SKY.map(rgb);
  for (let y = 0; y < SKY_HIGH; y += 1) {
    const k = Math.min(SKY.length - 1.001, (y / 62) ** 0.92);
    for (let x = 0; x < w; x += 1) {
      const tone = tones[Math.max(0, Math.min(SKY.length - 1, Math.floor(k + ((GRAIN[(y & 3) * 4 + (x & 3)] as number) / 16 - 0.5) * 0.55)))] as readonly number[];
      image.data.set([...tone, 255], ((SKY_HIGH - 1 - y) * w + x) * 4);
    }
  }
  g.putImageData(image, 0, 0);
  const row = (x: number, y: number, n: number, color: string): void => box(g, Math.floor(x), SKY_HIGH - Math.floor(y) - 1, n, 1, color);
  const disc = (cx: number, cy: number, r: number, color: string): void => {
    for (let y = -r; y <= r; y += 1) {
      const n = Math.floor(Math.sqrt(r * r - y * y + r * 0.6));
      row(cx - n, cy + y, n * 2 + 1, color);
    }
  };
  const moon = Math.round(w * 0.72);
  disc(moon, 470, 17, '#e9d9a8');
  disc(moon + 1, 471, 15, '#fff3cd');
  for (const [x, y, r] of [[-6, 5, 4], [6, -4, 3], [3, 10, 2]] as const) disc(moon + x, 470 + y, r, '#f0dfae');
  for (const [x, y, n, dark, lit] of CLOUDS)
    for (const [at, r] of PUFFS) {
      const R = Math.round(n * r);
      for (let k = 0; k <= R; k += 1) {
        const q = Math.floor(Math.sqrt(R * R - k * k));
        row(w * x + n * at - q, y + k, q * 2 + 1, k > R - 3 ? lit : dark);
      }
    }
  return c;
}

/** The far trees, and the truck's bulbs on their string. */
function paintBack(w: number): HTMLCanvasElement {
  const high = 150;
  const [c, g] = sheetOf(w, high);
  const up = (x: number, t: number, color: string): void => box(g, x, Math.floor(high - t), 1, t + 1, color);
  for (let x = 0; x < w; x += 1) {
    const t = 30 + Math.sin(x / 11) * 5 + Math.sin(x / 4.3 + 1) * 3 + scatter(x >> 2) * 5;
    up(x, t, '#6a3a72');
    box(g, x, Math.floor(high - t), 1, 2, '#8a4a7c');
  }
  for (let x = 0; x < w; x += 1) up(x, 14 + Math.sin(x / 7 + 2) * 4 + scatter((x + 91) >> 1) * 4, '#43295f');
  const line = (x: number): number => 48 + Math.round(((x % 74) - 37) ** 2 / -110);
  for (let x = 0; x < w; x += 1) box(g, x, line(x), 1, 1, INK);
  for (let x = 9, i = 0; x < w; x += 18, i += 1) {
    const y = line(x);
    for (const [dx, dy, a, b, color] of [[-1, 1, 3, 2, INK], [-3, 3, 7, 7, INK], [-2, 2, 5, 9, INK], [-2, 3, 5, 7, BULBS[i % 3] as string], [-1, 4, 2, 2, '#fff8df']] as const) box(g, x + dx, y + dy, a, b, color);
  }
  return c;
}

function paintCounter(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  box(g, x, y, w, h, '#c33b3f');
  box(g, x, y, w, 1, INK);
  box(g, x, y + 1, w, 7, '#b4bfdd');
  box(g, x, y + 1, w, 2, '#e8eefc');
  box(g, x, y + 8, w, 1, INK);
  for (let i = -16; i < w; i += 32) box(g, x + i, y + 9, 16, h, '#fff1dc');
  box(g, x, y + 9, w, 3, '#7c2440');
  for (let i = -16; i < w; i += 32) box(g, x + i, y + 9, 16, 3, '#cdb1a8');
}

// ---- The food --------------------------------------------------------------------------------------

let sheet: Promise<HTMLImageElement> | null = null;
/** The food, fetched once a visit. */
export function loadFood(): Promise<HTMLImageElement> {
  sheet ??= new Promise((done, failed) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => {
      sheet = null;
      failed(new Error('the food did not load'));
    };
    image.src = '/sandwich/food.png';
  });
  return sheet;
}

/** What the iron has been on is toasted. */
function toasted(from: HTMLImageElement): HTMLCanvasElement {
  const [c, g] = sheetOf(list.w, list.h);
  g.drawImage(from, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(96, 32, 0, 0.2)';
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Cells on the stage, and how big one is on the page. Whole device pixels, so every cell is the same size. */
export function cellsOf(width: number, height: number, ratio: number): { readonly cell: number; readonly w: number; readonly h: number } {
  const cell = Math.max(1, Math.round(Math.min(width / CELLS_ACROSS, height / CELLS_HIGH) * ratio)) / ratio;
  return { cell, w: Math.ceil(width / cell), h: Math.ceil(height / cell) };
}

export function createKitchen(canvas: HTMLCanvasElement, food: HTMLImageElement, { reduced, onEvent }: KitchenOptions): Kitchen {
  const g = canvas.getContext('2d');
  if (!g) throw new Error('no 2d canvas');
  const brown = toasted(food);
  let [W, HT] = [0, 0];
  let shape = '';
  let sky: HTMLCanvasElement | null = null;
  let back: HTMLCanvasElement | null = null;
  let run: sw.State | null = null;
  let views: readonly [View, View] = [fresh(), fresh()];
  let seen = 0;
  let last = 0;
  let owed = 0;
  let ended = 0;

  function fresh(): View {
    return { cam: 0, shake: 0, crumbs: [] };
  }
  function fit(): void {
    const around = canvas.parentElement ?? canvas;
    const [cw, ch, ratio] = [around.clientWidth, around.clientHeight, window.devicePixelRatio || 1];
    const now = `${cw}x${ch}@${ratio}`;
    if (now === shape || cw < 10 || ch < 10) return;
    shape = now;
    const { cell, w, h } = cellsOf(cw, ch, ratio);
    [W, HT] = [w, h];
    canvas.width = W;
    canvas.height = HT;
    canvas.style.width = `${W * cell}px`;
    canvas.style.height = `${HT * cell}px`;
    sky = paintSky(Math.ceil(W / 2));
    back = paintBack(Math.ceil(W / 2));
  }
  const pic = (k: Picture, x: number, y: number, toast = false): void => {
    const [from, high, foot] = list.at[k] as [number, number, number];
    g.drawImage(toast ? brown : food, 0, from, list.w, high, Math.round(x - list.middle), Math.round(y - foot), list.w, high);
  };

  function crumble(v: View, x: number, y: number, n: number, color: string): void {
    if (reduced) return;
    for (let i = 0; i < n; i += 1) v.crumbs.push({ x: x + (Math.random() - 0.5) * 40, y, vx: (Math.random() - 0.5) * 70, vy: 30 + Math.random() * 60, left: 0.35 + Math.random() * 0.25, color });
  }
  function happened(f: sw.Fx): void {
    const v = views[f.seat];
    if (f.t === 'clean') crumble(v, f.x, f.y, 8, '#fff8ea');
    else if (f.t === 'splat') crumble(v, f.x, f.y, 12, '#f0d94a');
    else if (f.t === 'squash') crumble(v, f.x, f.y, 18, '#ffd86b');
    if (f.t === 'splat') v.shake = 0.25;
    else if (f.t === 'fell' || f.t === 'slip' || f.t === 'squash') v.shake = 0.35;
    onEvent?.(f);
  }

  /** What only the eye keeps, brought up to now. */
  function live(state: sw.State, now: number): void {
    if (state !== run) {
      run = state;
      views = [fresh(), fresh()];
      for (const i of [0, 1] as const) views[i].cam = aim(state.sides[i]);
      seen = state.at;
      last = now;
      ended = 0;
    }
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    for (const f of state.fx) if (f.at > seen) happened(f);
    seen = state.at;
    if (sw.over(state)) {
      ended ||= now;
      for (owed += dt; owed >= 1 / sw.TPS; owed -= 1 / sw.TPS) sw.settle(state);
    }
    for (const i of [0, 1] as const) {
      const v = views[i];
      v.cam += (aim(state.sides[i]) - v.cam) * Math.min(1, dt * 6);
      v.shake = Math.max(0, v.shake - dt);
      for (const b of v.crumbs) {
        b.left -= dt;
        b.vy -= 240 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      v.crumbs = v.crumbs.filter((b) => b.left > 0);
    }
  }
  const aim = (s: sw.Side): number => Math.max(0, sw.height(s) - ((HT - FLOOR) * 0.42) / UP);

  /** Where a sandwich stands. On a wide screen the two keep close, so one look takes in both. */
  const standsAt = (n: sw.Seat): number => W / 2 + (n === 0 ? -1 : 1) * Math.min(W / 4, WIDEST);

  function side(state: sw.State, n: sw.Seat, now: number): void {
    const s = state.sides[n];
    const v = views[n];
    const half = W / 2;
    const left = n * half;
    const cam = Math.round(v.cam * UP);
    const floor = HT - FLOOR;
    const wide = Math.ceil(half);
    const jolt = v.shake > 0 && !reduced ? Math.round(Math.sin(now / 14) * 9 * v.shake) : 0;
    const middle = standsAt(n) + jolt;
    /** Where a point of the run is on the stage. */
    const at = (x: number, y: number): readonly [number, number] => [middle + (x - s.pan) * ACROSS, floor + cam + x * DOWN - y * UP];
    const put = (k: Picture, x: number, y: number, turn = 0, toast = false): void => {
      const [px, py] = at(x, y);
      if (!turn) return pic(k, px, py, toast);
      const mid = ((sw.H as Readonly<Partial<Record<Picture, number>>>)[k] ?? 0) * 0.5 * UP;
      g!.save();
      g!.translate(Math.round(px), Math.round(py - mid));
      g!.rotate(-turn);
      pic(k, 0, mid, toast);
      g!.restore();
    };

    g!.save();
    g!.beginPath();
    g!.rect(left, 0, half, HT);
    g!.clip();
    if (sky) g!.drawImage(sky, 0, SKY_HIGH - HT - Math.max(0, Math.min(SKY_HIGH - HT, Math.round(cam * 0.34))), wide, HT, left, 0, wide, HT);
    if (back) g!.drawImage(back, left, floor - 138 + Math.round(cam * 0.7));
    if (floor + cam < HT) paintCounter(g!, left, floor + cam + 2, wide, FLOOR + 8);

    put('board', 0, 0);
    for (const l of s.stack) {
      const young = !reduced && state.at - l.at < 8 && l.k !== 'bottom';
      put(l.k, l.x, l.y - (young ? 0.6 : 0), l.a, l.held > 0);
      if (l.greased) put('grease', l.x, l.y + sw.tall(l) + 0.5, l.a);
    }
    const top = sw.topOf(s);
    const roof = sw.height(s);

    if (ended) {
      // The bell has gone: each sandwich gets its top bun.
      const since = now - ended - BUN_MS;
      if (since > 0 || reduced) put('top', top.x, roof + (reduced ? 0 : Math.max(0, 1 - since / 140) * 60), top.a);
    } else {
      const { press: p, cur: c } = s;
      if (p) {
        const y = roof + (p.t < 0.16 ? (0.16 - p.t) * 520 : p.t > 0.5 ? (p.t - 0.5) * 420 : 0);
        const [px, py] = at(top.x, y);
        put('iron', top.x, y);
        pic('glove', px, py - 21);
        if (p.t > 0.3 && !reduced)
          for (let i = 0; i < 12; i += 1) {
            const out = (p.t - 0.3) * 90;
            box(g!, px + (i % 2 ? 1 : -1) * (44 + out + (i % 3) * 7), py + 14 + ((i * 37) % 60) - out * 0.4, 4, 4, i % 3 ? '#fff8ea' : '#e3d6e8');
          }
      } else if (s.pause <= 0) {
        // Its shadow, on what it would land on.
        const [px, py] = at(c.x, roof);
        const n2 = c.k === 'burger' ? 36 : 26;
        g!.fillStyle = 'rgba(11, 14, 36, 0.2)';
        for (let d = -n2; d <= n2; d += 1) {
          const w = (n2 - Math.abs(d)) * 2;
          g!.fillRect(Math.round(px - w), Math.round(py + d), w * 2, 1);
        }
      }
      const good = !c.drop && s.pause <= 0 && Math.abs(c.x - top.x) <= sw.cleanFor(s);
      if (!c.drop) {
        const [px, py] = at(c.x, c.y + sw.H[c.k]);
        for (const d of [-26, 26]) {
          box(g!, px + d - 1, 0, 3, py + 1, INK);
          box(g!, px + d, 0, 1, py, good ? GLOW : '#7d8ab5');
        }
      }
      put(c.k, c.x, c.y);
      if (good && !s.cook) {
        const [px, py] = at(top.x, roof);
        const out = Math.round(((sw.wide(top) - sw.T.width) * ACROSS) / 2);
        for (const d of [-64 - out, 58 + out]) {
          box(g!, px + d, py - 3, 6, 6, INK);
          box(g!, px + d + 1, py - 2, 4, 4, GLOW);
        }
      }
    }
    for (const f of s.fall) {
      put(f.k, f.x, f.y, reduced ? 0 : f.a, f.flat < 1);
      if (f.greased) put('grease', f.x, f.y + sw.tall(f), reduced ? 0 : f.a);
    }
    for (const b of v.crumbs) {
      const [px, py] = at(b.x, b.y);
      box(g!, px, py, 3, 3, INK);
      box(g!, px, py, 2, 2, b.color);
    }
    g!.restore();
  }

  function frame(state: sw.State, now: number): void {
    fit();
    if (!g || !W) return;
    live(state, now);
    g.imageSmoothingEnabled = false;
    side(state, 0, now);
    side(state, 1, now);
    box(g, W / 2 - 1, 0, 3, HT, INK);
    for (const b of state.blobs) {
      const spot = (i: sw.Seat): readonly [number, number] => [standsAt(i), HT - FLOOR + Math.round(views[i].cam * UP) - (sw.height(state.sides[i]) + 12) * UP];
      const [ax, ay] = spot(b.from);
      const [bx, by] = spot(b.from === 0 ? 1 : 0);
      g.save();
      g.translate(Math.round(ax + (bx - ax) * b.t), Math.round(ay + (by - ay) * b.t - Math.sin(b.t * Math.PI) * 70));
      if (bx < ax) g.scale(-1, 1);
      pic('glob', 0, 0);
      g.restore();
    }
  }
  return { frame, dispose: () => { run = null; } };
}

// ---- The bun that watches over a sandwich ----------------------------------------------------------

/** What is on a sandwich's face: how the last thing went, or how close it is to tipping. */
export function faceOf(state: sw.State, seat: sw.Seat): Face {
  if (sw.over(state)) {
    const [mine, theirs] = [sw.count(state.sides[seat]), sw.count(state.sides[seat === 0 ? 1 : 0])];
    return mine > theirs ? 'happy' : mine < theirs ? 'sad' : 'ok';
  }
  const ticks = (s: number): number => s * sw.TPS;
  for (let i = state.fx.length - 1; i >= 0; i -= 1) {
    const f = state.fx[i] as sw.Fx;
    if (f.seat !== seat) continue;
    const ago = state.at - f.at;
    if (ago > ticks(1.2)) break;
    if ((f.t === 'fell' && ago < ticks(1.1)) || (f.t === 'miss' && ago < ticks(0.8))) return 'sad';
    if (f.t === 'splat') return 'worried';
    if (f.t === 'clean' && ago < ticks(0.6)) return 'happy';
  }
  return Math.abs(sw.lean(state.sides[seat])) > 0.72 ? 'worried' : 'ok';
}

const BUN = [8, 11, 13, 14, 15, 15, 16, 16, 16, 16, 16, 16, 15, 14];
export const BUN_SIZE = [26, 22] as const;
export function drawBun(g: CanvasRenderingContext2D, face: Face, now: number, reduced: boolean): void {
  const R = (x: number, y: number, w: number, h: number, color: string): void => box(g, x, y, w, h, color);
  const hop = face === 'happy' && !reduced ? Math.round(Math.abs(Math.sin(now / 90)) * 2) : 0;
  g.clearRect(0, 0, ...BUN_SIZE);
  BUN.forEach((w, i) => {
    R(10 - (w >> 1), 6 + i - hop, w + 6, 1, INK);
    R(11 - (w >> 1), 6 + i - hop, w + 4, 1, i < 2 ? '#f8cd84' : i < 5 ? '#e8a552' : i > 11 ? '#a85a24' : '#dd9444');
  });
  R(6, 5 - hop, 14, 1, INK);
  R(7, 20 - hop, 12, 1, INK);
  for (const [x, y] of [[8, 7], [13, 6], [17, 8]] as const) R(x, y - hop, 2, 1, '#fff6dd');
  const y = 11 - hop;
  if (face === 'happy') {
    for (const x of [7, 16]) {
      R(x, y, 1, 2, INK);
      R(x + 1, y - 1, 1, 1, INK);
      R(x + 2, y, 1, 2, INK);
    }
    R(11, y + 2, 4, 1, INK);
    R(12, y + 3, 2, 1, '#d93a34');
  } else if (face === 'sad') {
    for (const x of [7, 16]) for (const [dx, dy] of [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]] as const) R(x + dx, y + dy, 1, 1, INK);
    R(11, y + 4, 1, 1, INK);
    R(12, y + 3, 2, 1, INK);
    R(14, y + 4, 1, 1, INK);
  } else {
    const blink = !reduced && face === 'ok' && now % 3100 < 110;
    for (const x of [8, 16]) {
      if (blink) R(x, y + 1, 2, 1, INK);
      else {
        R(x, y - 1, 2, 3, INK);
        R(x, y - 1, 1, 1, '#fff');
      }
    }
    if (face === 'worried') {
      for (const [x, dy] of [[11, 3], [12, 2], [13, 3], [14, 2]] as const) R(x, y + dy, 1, 1, INK);
      R(20, y - 3, 1, 3, '#8fd0ff');
    } else R(12, y + 2, 2, 1, INK);
  }
  R(6, y + 2, 2, 1, '#f0634b');
  R(18, y + 2, 2, 1, '#f0634b');
}

// ---- The month's sandwich --------------------------------------------------------------------------

/** One layer for each cook beaten, first to last. */
const BUILT: readonly sw.Food[] = ['steak', 'cheese', 'egg', 'lettuce', 'chicken', 'tomato', 'fries'];
const BUILT_WIDE = 124;
const risen = (k: sw.Food): number => sw.H[k] * UP * 0.8;
/** How big a picture of it is: as tall as what is in it. */
export const builtSize = (beaten: number): readonly [number, number] => [
  BUILT_WIDE,
  Math.ceil(66 + [...BUILT.slice(0, beaten)].reduce((y, k) => y + risen(k), risen('bottom')) + (beaten >= BUILT.length ? 20 : 0)),
];
/** The sandwich a player builds in a month: a layer a cook, and the top bun once the last one is beaten. */
export function drawBuilt(g: CanvasRenderingContext2D, food: HTMLImageElement, beaten: number): void {
  const [w, h] = builtSize(beaten);
  g.clearRect(0, 0, w, h);
  const put = (k: sw.Food, y: number): void => {
    const [from, high, foot] = list.at[k] as [number, number, number];
    g.drawImage(food, 0, from, list.w, high, w / 2 - list.middle, Math.round(h - 24 - y - foot), list.w, high);
  };
  let y = 0;
  put('bottom', y);
  y += risen('bottom');
  for (const k of BUILT.slice(0, beaten)) {
    put(k, y);
    y += risen(k);
  }
  if (beaten >= BUILT.length) put('top', y);
}
