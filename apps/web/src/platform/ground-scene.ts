// apps/web — Common Ground, drawn (docs/GROUND.md §8): one wood at night on a grid of square cells, the
// same cells the characters are made of. Two views of it: the camp, two fires with the common ground between
// them, and the clearing seen whole, for the twenty seconds of an evening.
//
// Everything is made here from a few shaded shapes with an ink edge. The dark is real: it is laid over the
// picture last, in steps, with a hole cut round each fire, and the evening closes it in on the player.
import { character, ground } from '@quad/core';
import { picksOf } from './character';

const INK = '#0b0d1c';
type Cells = { readonly w: number; readonly h: number; readonly at: (string | null)[] };

// ---- Shapes ------------------------------------------------------------------------------------------

const grid = (w: number, h: number): Cells => ({ w, h, at: new Array<string | null>(w * h).fill(null) });
const put = (c: Cells, x: number, y: number, color: string): void => {
  if (x >= 0 && y >= 0 && x < c.w && y < c.h) c.at[Math.trunc(y) * c.w + Math.trunc(x)] = color;
};
/** Every empty cell beside a filled one turns to ink, so each thing has one hard edge. */
function inked(c: Cells): Cells {
  const full = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < c.w && y < c.h && c.at[y * c.w + x] !== null;
  return { ...c, at: c.at.map((cell, i) => {
    if (cell) return cell;
    const [x, y] = [i % c.w, Math.trunc(i / c.w)];
    return full(x - 1, y) || full(x + 1, y) || full(x, y - 1) || full(x, y + 1) ? INK : null;
  }) };
}
/** The same unevenness every time, for bark, leaves and grass. */
const speck = (x: number, y: number): number => (Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 16) & 15;
/** Lit from the upper left: the light, middle or dark of a color by how far across a shape a cell is. */
const shade = (tones: readonly [string, string, string], t: number, x: number, y: number): string => tones[t + (speck(x, y) - 7) / 60 < 0.36 ? 0 : t + (speck(x, y) - 7) / 60 < 0.68 ? 1 : 2];

const NEEDLES = ['#3f8f5a', '#2b6b4a', '#1c4a3c'] as const;
const BARK = ['#a86f43', '#7d4d30', '#543322'] as const;
const LEAVES = ['#6fae4f', '#467f42', '#2b5938'] as const;

function pine(w: number, h: number): Cells {
  const c = grid(w, h);
  const mid = Math.trunc(w / 2);
  const foot = Math.max(4, Math.round(h * 0.14));
  for (let y = h - foot - 2; y < h - 1; y++) for (let x = mid - 2; x <= mid + 1; x++) put(c, x, y, shade(BARK, (x - mid + 2) / 4, x, y));
  const tall = h - foot - 1;
  for (let y = 1; y < tall; y++) {
    // Three skirts, each wider than the one above and stepping in under it.
    const part = (y / tall) * 3;
    const wide = Math.max(0.6, ((Math.trunc(part) * 0.55 + (part % 1) + 0.25) / 2.35) * (w / 2 - 1));
    for (let x = Math.ceil(mid - wide); x <= mid + wide; x++) put(c, x, y, shade(NEEDLES, ((x - mid + wide) / (2 * wide)) * 0.75 + (part % 1) * 0.3, x, y));
  }
  return inked(c);
}

function ball(c: Cells, cx: number, cy: number, rx: number, ry: number, tones: readonly [string, string, string]): void {
  for (let y = Math.ceil(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.ceil(cx - rx); x <= cx + rx; x++) {
      const [dx, dy] = [(x - cx) / rx, (y - cy) / ry];
      if (dx * dx + dy * dy <= 1) put(c, x, y, shade(tones, (dx + dy * 1.2 + 1.7) / 3.4, x, y));
    }
  }
}

/** A log on its side, 11 cells long, its cut end to the left. */
function log(c: Cells, x: number, y: number): void {
  for (let j = 0; j < 4; j++) for (let i = 0; i < 11; i++) put(c, x + i, y + j, BARK[j === 0 ? 0 : j < 3 ? 1 : 2]);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (!((i === 0 || i === 3) && (j === 0 || j === 3))) put(c, x + i, y + j, '#e9c08c');
  put(c, x + 1, y + 1, '#a86f43');
  put(c, x + 2, y + 2, '#a86f43');
  for (let i = 4; i < 11; i++) put(c, x + i, y + 3, INK);
}

/** So many logs, stacked three to a row at most. The count beside a pile says the rest. */
function woodpile(n: number): Cells {
  const rows = n <= 1 ? [1] : n === 2 ? [2] : n <= 4 ? [2, 1] : [3, 2, 1];
  const c = grid(rows[0]! * 12 + 2, rows.length * 4 + 3);
  rows.forEach((many, row) => {
    for (let i = 0; i < many; i++) log(c, 1 + Math.round(((rows[0]! - many) * 12) / 2) + i * 12, c.h - 6 - row * 4);
  });
  return inked(c);
}

const RED = ['#ff8a6b', '#e5403a', '#a32436'] as const;
function apple(c: Cells, x: number, y: number): void {
  ball(c, x, y, 3, 3, RED);
  put(c, x, y - 3, BARK[2]);
  put(c, x + 1, y - 4, LEAVES[0]);
  put(c, x + 2, y - 4, LEAVES[0]);
  put(c, x - 1, y - 1, '#ffd9c4');
}
function apples(n: number): Cells {
  const rows = n <= 1 ? [1] : n === 2 ? [2] : n <= 4 ? [2, 1] : [3, 2, 1];
  const c = grid(rows[0]! * 7 + 4, rows.length * 5 + 6);
  rows.forEach((many, row) => {
    for (let i = 0; i < many; i++) apple(c, 5 + Math.round(((rows[0]! - many) * 7) / 2) + i * 7, c.h - 5 - row * 5);
  });
  return inked(c);
}

/** A bush with its fruit still on it, as food lies in the clearing. */
function bush(n: number): Cells {
  const c = grid(25, 19);
  ball(c, 12, 11, 11, 7, LEAVES);
  ball(c, 8, 8, 6, 5, LEAVES);
  ball(c, 16, 7, 6, 5, LEAVES);
  const at = [[7, 9], [16, 8], [12, 13], [19, 12], [5, 13]] as const;
  for (const [x, y] of at.slice(0, Math.max(1, Math.min(at.length, n)))) ball(c, x, y, 1.6, 1.6, RED);
  return inked(c);
}

function hut(): Cells {
  const c = grid(46, 40);
  for (let y = 14; y < 38; y++) for (let x = 6; x < 40; x++) put(c, x, y, (y - 14) % 5 === 4 ? BARK[2] : shade(BARK, (x - 6) / 34, x, y));
  for (let y = 22; y < 38; y++) for (let x = 18; x < 28; x++) put(c, x, y, x === 18 || x === 27 || y === 22 ? BARK[2] : '#ffcf6b');
  // The roof: boughs, wider than the walls, with the light on its left.
  for (let y = 1; y < 17; y++) for (let x = Math.ceil(23 - y * 1.35); x <= 23 + y * 1.35; x++) put(c, x, y, (y % 4 === 3 && speck(x, y) < 11 ? NEEDLES[2] : shade(NEEDLES, (x - 23 + y * 1.35) / (2.7 * y + 0.1), x, y)));
  return inked(c);
}

const STONE = ['#b9bed3', '#8a90ab', '#5d6280'] as const;
/** The fire's stones and logs. What burns on it is drawn over them each frame. */
function hearth(): Cells {
  const c = grid(31, 15);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    ball(c, 15 + Math.cos(a) * 12, 8 + Math.sin(a) * 4, 2.6, 2.2, STONE);
  }
  for (let i = 0; i < 15; i++) {
    put(c, 8 + i, 6 + Math.trunc(i / 4), BARK[1]);
    put(c, 8 + i, 7 + Math.trunc(i / 4), BARK[2]);
    put(c, 22 - i, 6 + Math.trunc(i / 4), BARK[0]);
    put(c, 22 - i, 7 + Math.trunc(i / 4), BARK[1]);
  }
  return inked(c);
}

// ---- Paint -------------------------------------------------------------------------------------------

type Ctx = CanvasRenderingContext2D;
function canvasOf(w: number, h: number): { readonly el: HTMLCanvasElement; readonly ctx: Ctx } {
  const el = document.createElement('canvas');
  el.width = Math.max(1, w);
  el.height = Math.max(1, h);
  const ctx = el.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  return { el, ctx };
}
function baked(c: { readonly w: number; readonly h: number; readonly cells?: readonly (string | null)[]; readonly at?: readonly (string | null)[] }): HTMLCanvasElement {
  const { el, ctx } = canvasOf(c.w, c.h);
  (c.at ?? c.cells ?? []).forEach((color, i) => {
    if (!color) return;
    ctx.fillStyle = color;
    ctx.fillRect(i % c.w, Math.trunc(i / c.w), 1, 1);
  });
  return el;
}

/** One piece of art as a picture a page can show: the same log and the same apple beside every number. */
export function iconOf(good: ground.Good): string {
  return baked(good === 'wood' ? woodpile(1) : apples(1)).toDataURL();
}

const GRASS = ['#2f5d46', '#2a5441', '#254b3c', '#3b7050'] as const;
const DIRT = ['#6b5340', '#5f4938', '#7a604a'] as const;

/** The ground: grass in two tones with tufts, and bare earth round each fire. */
function soil(w: number, h: number, bare: readonly (readonly [number, number, number])[], seed: number): HTMLCanvasElement {
  const { el, ctx } = canvasOf(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = speck(x + seed, y);
      const near = Math.min(...bare.map(([cx, cy, r]) => Math.hypot(x - cx, (y - cy) * 1.5) / r));
      const earth = near + (s - 7) / 90 < 1;
      ctx.fillStyle = earth ? DIRT[s < 2 ? 2 : s < 10 ? 0 : 1] : GRASS[(speck((x + seed) >> 3, y >> 2) & 1) + (s === 3 ? 1 : 0)]!;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  for (let i = 0; i < (w * h) / 180; i++) {
    const [x, y] = [speck(i, seed) * 61 + speck(i * 7, 3) * 7 + i * 13, speck(i * 3, seed + 9) * 37 + i * 29];
    const [tx, ty] = [x % w, y % h];
    if (bare.some(([cx, cy, r]) => Math.hypot(tx - cx, (ty - cy) * 1.5) < r + 4)) continue;
    ctx.fillStyle = GRASS[3];
    ctx.fillRect(tx, ty, 1, 2);
    ctx.fillRect(tx + 2, ty - 1, 1, 3);
    ctx.fillRect(tx + 4, ty, 1, 2);
  }
  return el;
}

/** Where light falls: a place and how far it reaches. */
type Light = readonly [x: number, y: number, r: number];

/** The dark, in four steps, with a hole round each light. `deep` 0 is day and 1 is the middle of the night. */
function darken(ctx: Ctx, dark: { readonly el: HTMLCanvasElement; readonly ctx: Ctx }, lights: readonly Light[], deep: number): void {
  if (deep <= 0) return;
  const { el, ctx: d } = dark;
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, el.width, el.height);
  d.fillStyle = `rgba(8, 9, 34, ${(0.86 * deep).toFixed(3)})`;
  d.fillRect(0, 0, el.width, el.height);
  d.globalCompositeOperation = 'destination-out';
  for (const [x, y, r] of lights) {
    for (const [reach, strength] of [[1, 0.3], [0.8, 0.4], [0.6, 0.6], [0.42, 1]] as const) {
      // Rows, not a smooth circle: the edge of the light is made of the same cells as the rest.
      const rr = r * reach;
      d.fillStyle = `rgba(0, 0, 0, ${strength})`;
      for (let j = -Math.floor(rr); j <= rr; j++) {
        const half = Math.floor(Math.sqrt(Math.max(0, rr * rr - j * j)));
        d.fillRect(Math.round(x) - half, Math.round(y + j), half * 2, 1);
      }
    }
  }
  ctx.drawImage(el, 0, 0);
}

const FLAME = ['#e0432f', '#ff9a3c', '#ffd635', '#fff3b8'] as const;
function flames(ctx: Ctx, x: number, y: number, beat: number, size = 1): void {
  const lean = Math.round(Math.sin(beat * 1.7));
  FLAME.forEach((color, i) => {
    ctx.fillStyle = color;
    const tall = Math.round((19 - i * 5 + Math.round(Math.sin(beat * 2.3 + i) * 1.5)) * size);
    const wide = (8 - i * 2) * size;
    for (let j = 0; j < tall; j++) {
      const t = j / tall;
      const half = Math.max(0, Math.round(wide * (t < 0.3 ? 0.75 + t : 1.05 - (t - 0.3) * 1.45)));
      ctx.fillRect(x - half + Math.round(lean * t * 2), y - j, half * 2, 1);
    }
  });
}

/** What both views are told about a person. */
export interface Folk {
  /** Null: the computer, drawn as the grey somebody it is. */
  readonly look: string | null;
}

/** The computer: a lantern-eyed machine on two legs, never to be taken for a student. */
function robot(): HTMLCanvasElement {
  const c = grid(20, 27);
  const steel = ['#d9dae2', '#a9adc4', '#6f7493'] as const;
  const box = (x: number, y: number, w: number, h: number): void => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(c, x + i, y + j, shade(steel, i / w, x + i, y + j));
  };
  box(3, 5, 14, 9);
  box(5, 15, 10, 7);
  box(6, 22, 3, 4);
  box(11, 22, 3, 4);
  box(2, 16, 2, 5);
  box(16, 16, 2, 5);
  for (let y = 7; y < 12; y++) for (let x = 5; x < 15; x++) put(c, x, y, INK);
  for (const x of [7, 12]) for (const y of [8, 9, 10]) put(c, x, y, '#51e9f4');
  put(c, 10, 3, steel[1]);
  put(c, 10, 4, steel[1]);
  put(c, 10, 2, '#ff6b6b');
  put(c, 10, 1, '#ff6b6b');
  return baked(inked(c));
}

interface Art {
  readonly person: (who: Folk) => HTMLCanvasElement;
  readonly pine: HTMLCanvasElement;
  readonly young: HTMLCanvasElement;
  readonly hut: HTMLCanvasElement;
  readonly hearth: HTMLCanvasElement;
  readonly pile: (good: ground.Good, n: number) => HTMLCanvasElement;
  readonly lying: (good: ground.Good, n: number) => HTMLCanvasElement;
}
let art: Art | null = null;
function theArt(): Art {
  if (art) return art;
  const kept = new Map<string, HTMLCanvasElement>();
  const once = (key: string, make: () => HTMLCanvasElement): HTMLCanvasElement => {
    const known = kept.get(key);
    if (known) return known;
    const made = make();
    if (kept.size > 200) kept.clear();
    kept.set(key, made);
    return made;
  };
  art = {
    person: ({ look }) => (look === null ? once('robot', robot) : once(`p${look}`, () => baked(character.figure(picksOf(look), 'room')))),
    pine: baked(pine(31, 46)), young: baked(pine(21, 30)), hut: baked(hut()), hearth: baked(hearth()),
    pile: (good, n) => once(`${good}${Math.min(5, n)}`, () => baked(good === 'wood' ? woodpile(n) : apples(n))),
    lying: (good, n) => (good === 'wood' ? once(`wood${Math.min(5, n)}`, () => baked(woodpile(n))) : once(`bush${Math.min(5, n)}`, () => baked(bush(n)))),
  };
  return art;
}

/** Draw a picture with the middle of its foot at x, y. */
const stand = (ctx: Ctx, of: HTMLCanvasElement, x: number, y: number, flip = false): void => {
  const [left, top] = [Math.round(x - of.width / 2), Math.round(y - of.height)];
  if (!flip) return ctx.drawImage(of, left, top);
  ctx.save();
  ctx.translate(left + of.width, top);
  ctx.scale(-1, 1);
  ctx.drawImage(of, 0, 0);
  ctx.restore();
};
const shadow = (ctx: Ctx, x: number, y: number, half: number): void => {
  ctx.fillStyle = 'rgba(11, 13, 28, 0.45)';
  ctx.fillRect(Math.round(x - half + 2), Math.round(y - 1), half * 2, 2);
  ctx.fillRect(Math.round(x - half + 4), Math.round(y + 1), half * 2 - 4, 1);
};

// ---- The two views -----------------------------------------------------------------------------------

/** The camp, as it stands now. */
export interface CampScene {
  readonly view: 'camp';
  readonly me: Folk;
  /** Left out: nobody is at the other fire yet. */
  readonly them?: Folk;
  readonly wood: number;
  readonly food: number;
  readonly huts: number;
  /** 0 is the morning, 1 the night. */
  readonly deep: number;
  readonly storm?: boolean;
}
/** The clearing, mid-evening. */
export interface FieldScene {
  readonly view: 'field';
  readonly me: Folk;
  readonly clearing: ground.Clearing;
  readonly run: ground.Run;
  /** Where the player stood a tick ago, and how far between then and now this frame is. */
  readonly from: { readonly x: number; readonly y: number };
  readonly part: number;
  /** 0 when they set out, 1 when it is dark. */
  readonly deep: number;
}
export type Scene = CampScene | FieldScene;

/** Clearing units to one cell. */
const UNIT = 20;
const FIELD = { w: ground.FIELD.w / UNIT, h: ground.FIELD.h / UNIT } as const;
/** Cells the camp needs across and down, and the clearing. */
const CAMP = { w: 118, h: 150 } as const;

export interface Over {
  readonly top: number;
  readonly bottom: number;
  readonly right: number;
}
export interface Painter {
  /** Draw a moment. `over` is what the page lays over the picture's edges, in CSS pixels. */
  readonly frame: (scene: Scene, now: number, over: Over) => void;
  /** Where a place in the camp is, in CSS pixels: over each head. */
  readonly head: (who: 'me' | 'them') => { readonly x: number; readonly y: number };
  readonly dispose: () => void;
}

export function createPainter(canvas: HTMLCanvasElement, reduced: boolean): Painter {
  const screen = canvas.getContext('2d');
  if (!screen) throw new Error('no canvas');
  const pictures = theArt();
  let small = canvasOf(1, 1);
  let dark = canvasOf(1, 1);
  let base: { readonly key: string; readonly el: HTMLCanvasElement } | null = null;
  const heads = { me: { x: 0, y: 0 }, them: { x: 0, y: 0 } };

  const ground_ = (key: string, make: () => HTMLCanvasElement): HTMLCanvasElement => {
    if (base?.key !== key) base = { key, el: make() };
    return base.el;
  };

  function frame(scene: Scene, now: number, { top, bottom, right }: Over): void {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
    if (!cw || !ch) return;
    const [pw, ph] = [Math.round(cw * dpr), Math.round(ch * dpr)];
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    // Whole device pixels to a cell, so no cell is wider than its neighbor.
    const need = scene.view === 'camp' ? CAMP : { w: FIELD.w + 4, h: FIELD.h + 4 };
    const cell = Math.max(1, Math.floor(Math.min((pw - right * dpr) / need.w, Math.max(ph * 0.45, ph - (top + bottom) * dpr) / need.h)));
    const [w, h] = [Math.ceil(pw / cell), Math.ceil(ph / cell)];
    if (small.el.width !== w || small.el.height !== h) {
      small = canvasOf(w, h);
      dark = canvasOf(w, h);
      base = null;
    }
    const { ctx } = small;
    const css = cell / dpr;
    // The middle of what the page leaves open.
    const mid = { x: Math.round((cw - right) / css / 2), y: Math.round((top + (ch - top - bottom) / 2) / css) };
    const beat = reduced ? 0 : Math.floor(now / 130);

    if (scene.view === 'camp') {
      const [mine, yours] = [{ x: mid.x - 34, y: mid.y + 30 }, { x: mid.x + 34, y: mid.y + 30 }];
      ctx.drawImage(ground_(`camp${w}x${h}@${mid.x},${mid.y}`, () => {
        const el = soil(w, h, [[mine.x, mine.y, 32], [yours.x, yours.y, 32], [mid.x, mid.y + 24, 40]], 5);
        const on = el.getContext('2d')!;
        // The wood stands round the camp: thick behind it, and a few in front at the edges.
        const line = mid.y - 30;
        for (let y = -6; y < line; y += 13) for (let x = -12 + ((y / 13) & 1) * 11; x < w + 16; x += 22) stand(on, pictures.pine, x + speck(x, y) / 3, y + 20 + speck(y, x) / 3);
        for (let y = line; y < h + 40; y += 20) {
          const out = Math.max(66, 64 + (y - line) / 5);
          for (let k = 0; k < w / 21; k++) {
            stand(on, k % 2 ? pictures.young : pictures.pine, mid.x - out - k * 21 - speck(y, k) / 2, y + 18 + speck(k, y) / 2);
            stand(on, k % 2 ? pictures.pine : pictures.young, mid.x + out + k * 21 + speck(k, y) / 2, y + 16 + speck(y, k) / 2);
          }
        }
        return el;
      }), 0, 0);
      // Huts on the common ground, the first in the middle.
      [0, -1, 1].slice(0, scene.huts).forEach((side) => {
        const x = mid.x + side * 42;
        const y = mid.y - 8 + Math.abs(side) * -6;
        shadow(ctx, x, y, 20);
        stand(ctx, pictures.hut, x, y);
      });
      const person = (who: Folk, x: number, y: number, flip: boolean, key: 'me' | 'them'): void => {
        const of = pictures.person(who);
        const up = !reduced && Math.floor(now / 620 + (flip ? 1 : 0)) % 2 === 0 ? 1 : 0;
        shadow(ctx, x, y, 8);
        stand(ctx, of, x, y - up, flip);
        heads[key] = { x: x * css, y: (y - of.height) * css };
      };
      for (const [at, lit] of [[mine, true], [yours, scene.them !== undefined]] as const) {
        stand(ctx, pictures.hearth, at.x, at.y + 6);
        if (lit) flames(ctx, at.x, at.y, beat + at.x);
      }
      if (scene.them) person(scene.them, yours.x - 4, yours.y - 12, true, 'them');
      person(scene.me, mine.x + 4, mine.y - 12, false, 'me');
      // What you have is beside your fire. What they have is theirs to know.
      if (scene.wood > 0) stand(ctx, pictures.pile('wood', scene.wood), mine.x - 4, mine.y + 30);
      if (scene.food > 0) stand(ctx, pictures.pile('food', scene.food), mine.x + 27, mine.y + 29);
      const flick = reduced ? 0 : Math.sin(beat * 1.3) * 1.5;
      darken(ctx, dark, [[mine.x, mine.y, 62 + flick], ...(scene.them ? [[yours.x, yours.y, 62 - flick] as const] : []), ...(scene.huts ? [[mid.x, mid.y - 14, 34] as const] : [])], scene.deep);
      if (scene.storm) rain(ctx, w, h, reduced ? 0 : now);
    } else {
      const { clearing, run, from, part, deep } = scene;
      const [ox, oy] = [mid.x - FIELD.w / 2, mid.y - FIELD.h / 2 + 4];
      const px = (x: number): number => ox + x / UNIT;
      const py = (y: number): number => oy + y / UNIT;
      const fire = { x: px(ground.FIRE.x), y: py(ground.FIRE.y) };
      const tall = [...clearing.trees].sort((a, b) => a.y - b.y);
      ctx.drawImage(ground_(`field${w}x${h}@${ox},${oy}:${clearing.piles.map((p) => p.x).join()}`, () => {
        const el = soil(w, h, [[fire.x, fire.y, 24]], 11);
        const on = el.getContext('2d')!;
        for (let y = oy - 200; y < h + 46; y += 14) {
          for (let x = ox - 12 * 46 + ((Math.round(y / 14) & 1) * 11); x < w + 20; x += 23) {
            const inside = x > ox - 6 && x < ox + FIELD.w + 6 && y > oy + 4 && y < oy + FIELD.h + 34;
            if (!inside && x > -20 && y > -4) stand(on, pictures.pine, x, y);
          }
        }
        return el;
      }), 0, 0);
      stand(ctx, pictures.hearth, fire.x, fire.y + 7);
      flames(ctx, fire.x, fire.y + 1, beat);
      const at = { x: px(from.x + (run.x - from.x) * part), y: py(from.y + (run.y - from.y) * part) };
      const walking = run.heading !== ground.STILL;
      // Back to front, so whoever is behind a tree is behind it.
      const things: { readonly y: number; readonly draw: () => void }[] = [
        ...clearing.piles.flatMap((p, i) => (run.taken.includes(i) ? [] : [{ y: py(p.y) + 7, draw: () => {
          const of = pictures.lying(p.good, p.n);
          shadow(ctx, px(p.x), py(p.y) + 7, of.width / 2 - 2);
          stand(ctx, of, px(p.x), py(p.y) + 7);
          tag(ctx, px(p.x) + of.width / 2 - 1, py(p.y) + 6 - of.height, p.n);
        } }])),
        ...tall.map((t) => ({ y: py(t.y) + 6, draw: () => {
          shadow(ctx, px(t.x), py(t.y) + 7, t.r / UNIT);
          stand(ctx, pictures.young, px(t.x), py(t.y) + 8);
        } })),
        { y: at.y + 10, draw: () => {
          const held = run.carrying.wood + run.carrying.food;
          const bob = walking && !reduced ? (Math.floor(now / 90) % 2) : 0;
          shadow(ctx, at.x, at.y + 10, 8);
          stand(ctx, pictures.person(scene.me), at.x, at.y + 10 - bob, run.heading > 4 && run.heading < 12);
          if (held > 0) {
            // Carried on the head, a log or an apple for each, as high as it gets.
            const logs = Math.min(6, run.carrying.wood);
            ctx.fillStyle = INK;
            for (let i = 0; i < logs; i++) {
              ctx.fillStyle = INK;
              ctx.fillRect(Math.round(at.x) - 8, Math.round(at.y) - 19 - i * 3 - bob, 16, 4);
              ctx.fillStyle = BARK[i % 2 ? 1 : 0];
              ctx.fillRect(Math.round(at.x) - 7, Math.round(at.y) - 18 - i * 3 - bob, 14, 2);
            }
            for (let i = 0; i < Math.min(4, run.carrying.food); i++) {
              const [fx, fy] = [Math.round(at.x) - 7 + i * 4, Math.round(at.y) - 20 - logs * 3 - bob];
              ctx.fillStyle = INK;
              ctx.fillRect(fx - 1, fy - 1, 5, 5);
              ctx.fillStyle = RED[1];
              ctx.fillRect(fx, fy, 3, 3);
            }
          }
        } },
      ];
      things.sort((a, b) => a.y - b.y).forEach((t) => t.draw());
      heads.me = { x: at.x * css, y: (at.y - 30) * css };
      darken(ctx, dark, [[fire.x, fire.y, 40 + (reduced ? 0 : Math.sin(beat * 1.3))], [at.x, at.y, 30 + (1 - deep) * 60]], Math.max(0, deep * 1.15 - 0.15));
    }

    screen!.imageSmoothingEnabled = false;
    screen!.drawImage(small.el, 0, 0, w, h, 0, 0, w * cell, h * cell);
  }

  return { frame, head: (who) => heads[who], dispose: () => { base = null; } };
}

/** Digits three cells by five, for how many lie in a pile. */
const ROWS: Readonly<Record<string, readonly string[]>> = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '011', '001', '111'], 4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
};
function tag(ctx: Ctx, x: number, y: number, n: number): void {
  const text = String(n);
  const [left, top] = [Math.round(x), Math.round(y)];
  ctx.fillStyle = INK;
  ctx.fillRect(left - 2, top - 2, text.length * 4 + 3, 9);
  ctx.fillStyle = '#f7f4ea';
  [...text].forEach((d, i) => ROWS[d]?.forEach((row, j) => [...row].forEach((on, k) => on === '1' && ctx.fillRect(left + i * 4 + k, top + j, 1, 1))));
}

function rain(ctx: Ctx, w: number, h: number, now: number): void {
  ctx.fillStyle = 'rgba(157, 209, 255, 0.55)';
  for (let i = 0; i < (w * h) / 260; i++) {
    const x = (speck(i, 1) * 53 + i * 17 + Math.floor(now / 60)) % w;
    const y = (speck(i, 2) * 71 + i * 31 + Math.floor(now / 9)) % h;
    ctx.fillRect(w - x, y, 1, 5);
  }
}
