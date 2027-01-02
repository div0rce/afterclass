// apps/web — Common Ground, drawn (docs/GROUND.md §8): one wood at night on a grid of square cells, the
// same cells the characters are made of. Two views of it: the camp, two fires with the common ground between
// them, and the clearing seen whole, for the twenty seconds of an evening. The clearing is one of four places,
// and the sky over either is the day's own.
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
const FUR = ['#9a6a44', '#74492f', '#4d2f22'] as const;
const GREY = ['#9aa0bd', '#6a7092', '#434866'] as const;
const block = (c: Cells, x: number, y: number, w: number, h: number, tones: readonly [string, string, string]): void => {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(c, x + i, y + j, shade(tones, i / w, x + i, y + j));
};
const dots = (c: Cells, color: string, at: readonly (readonly [number, number])[]): void => at.forEach(([x, y]) => put(c, x, y, color));

/** The bear. Asleep it is one round back with a nose on its paws; up, it comes at you on four legs. */
function bear(up: boolean): Cells {
  const c = grid(38, 25);
  if (!up) {
    ball(c, 21, 15, 15, 9, FUR);
    ball(c, 8, 18, 7, 5, FUR);
    ball(c, 6, 13, 2, 2, FUR);
    ball(c, 11, 13, 2, 2, FUR);
    ball(c, 4, 20, 3, 2, ['#d9b088', '#c0936a', '#a87c55']);
    dots(c, INK, [[2, 19], [3, 19], [7, 17], [8, 18], [9, 17]]);
    return inked(c);
  }
  for (const x of [9, 15, 24, 30]) block(c, x, 16, 5, 8, FUR);
  ball(c, 22, 12, 14, 8, FUR);
  ball(c, 8, 10, 7, 6, FUR);
  ball(c, 5, 4, 2, 2, FUR);
  ball(c, 12, 4, 2, 2, FUR);
  ball(c, 4, 13, 3, 3, ['#d9b088', '#c0936a', '#a87c55']);
  dots(c, INK, [[2, 11], [3, 11], [2, 12], [3, 15], [4, 15], [5, 15]]);
  dots(c, '#fff3b8', [[6, 8], [7, 8], [11, 8], [12, 8]]);
  dots(c, INK, [[6, 9], [7, 9], [11, 9], [12, 9]]);
  return inked(c);
}

/** A wolf, side on, looking left. */
function wolf(): Cells {
  const c = grid(31, 21);
  for (const x of [9, 12, 21, 24]) block(c, x, 12, 2, 8, GREY);
  ball(c, 17, 10, 9, 4, GREY);
  ball(c, 8, 7, 4, 4, GREY);
  block(c, 1, 7, 6, 3, GREY);
  dots(c, GREY[1], [[7, 2], [7, 3], [10, 2], [10, 3], [26, 8], [27, 7], [28, 6], [29, 5], [26, 9], [27, 8], [28, 7]]);
  dots(c, '#ffd635', [[6, 6], [7, 6]]);
  dots(c, INK, [[1, 7]]);
  return inked(c);
}

/** The dog, sitting, glad. */
function dog(): Cells {
  const c = grid(19, 20);
  const tan = ['#f0c088', '#d79a5b', '#a86f43'] as const;
  ball(c, 11, 14, 5, 5, tan);
  block(c, 6, 12, 3, 7, tan);
  ball(c, 7, 6, 5, 4, tan);
  ball(c, 3, 8, 2, 2, ['#fff3e0', '#fbe3c4', '#e7c49a']);
  block(c, 10, 4, 2, 6, [BARK[1], BARK[1], BARK[2]]);
  dots(c, tan[0], [[16, 13], [17, 12], [17, 11], [16, 14]]);
  dots(c, INK, [[5, 5], [5, 6], [1, 7], [2, 7]]);
  dots(c, '#ff6b6b', [[3, 11], [3, 12]]);
  return inked(c);
}

/** Somebody passing through: a wide hat, a long coat and a pack as big as they are. No face to guess at. */
function trader(): Cells {
  const c = grid(31, 34);
  const coat = ['#8e6fd0', '#6a4da8', '#49347c'] as const;
  block(c, 16, 9, 11, 19, BARK);
  block(c, 17, 6, 9, 3, ['#ffe2b8', '#e9c08c', '#c79a62']);
  for (let y = 13; y < 31; y++) for (let x = Math.ceil(11 - (y - 8) / 3.4); x <= 11 + (y - 8) / 3.4; x++) put(c, x, y, shade(coat, (x - 4) / 15, x, y));
  ball(c, 11, 10, 5, 4, [INK, INK, INK]);
  dots(c, '#ffd635', [[9, 10], [13, 10]]);
  block(c, 3, 6, 17, 2, ['#ffc06a', '#e5953f', '#a86224']);
  block(c, 7, 2, 9, 4, ['#ffc06a', '#e5953f', '#a86224']);
  for (const x of [7, 13]) block(c, x, 31, 3, 2, [BARK[2], BARK[2], BARK[2]]);
  return inked(c);
}

function sled(): Cells {
  const c = grid(31, 14);
  for (const y of [4, 6]) block(c, 5, y, 22, 2, BARK);
  for (const x of [8, 15, 22]) block(c, x, 8, 2, 2, BARK);
  block(c, 4, 10, 24, 2, GREY);
  dots(c, GREY[0], [[3, 9], [2, 8], [2, 7], [3, 6]]);
  return inked(c);
}

function smokehouse(): Cells {
  const c = grid(27, 33);
  for (let y = 12; y < 32; y++) for (let x = 4; x < 23; x++) put(c, x, y, (x - 4) % 5 === 4 ? BARK[2] : shade(BARK, (x - 4) / 19, x, y));
  for (let y = 1; y < 14; y++) for (let x = Math.ceil(13 - y * 0.95); x <= 13 + y * 0.95; x++) put(c, x, y, shade(STONE, (x - 13 + y) / (2 * y + 0.1), x, y));
  for (let y = 19; y < 32; y++) for (let x = 9; x < 18; x++) put(c, x, y, INK);
  // What is smoking in there.
  for (const x of [10, 13, 16]) dots(c, '#ff9a6b', [[x, 20], [x, 21], [x, 22], [x, 23]]);
  return inked(c);
}

function tower(): Cells {
  const c = grid(29, 68);
  for (let y = 26; y < 67; y++) {
    const out = Math.round((y - 26) / 9);
    for (const x of [7 - out, 20 + out]) { put(c, x, y, BARK[0]); put(c, x + 1, y, BARK[2]); }
    if (y % 13 === 0) for (let x = 7 - out; x < 21 + out; x++) put(c, x, y, BARK[1]);
    // The cross braces, and the ladder up the middle.
    const t = (y - 26) % 13;
    put(c, 8 + t, y, BARK[1]);
    put(c, 20 - t, y, BARK[1]);
  }
  block(c, 3, 22, 23, 4, BARK);
  for (const x of [5, 22]) block(c, x, 10, 2, 12, BARK);
  block(c, 5, 18, 19, 2, BARK);
  for (let y = 1; y < 11; y++) for (let x = Math.ceil(14 - y * 1.25); x <= 14 + y * 1.25; x++) put(c, x, y, shade(NEEDLES, (x - 14 + y * 1.25) / (2.5 * y + 0.1), x, y));
  return inked(c);
}

/** A post with a light on it, as the path home has. */
function post(): Cells {
  const c = grid(9, 19);
  block(c, 4, 7, 2, 11, BARK);
  block(c, 2, 2, 5, 5, ['#fff3b8', '#ffd635', '#ff9a3c']);
  return inked(c);
}

/** One okay on a string: lit for a promise kept, half lit for part of it, out for a broken one, and small and green for one made good later. */
function lantern(mark: ground.Mark): Cells {
  const c = grid(8, 11);
  dots(c, GREY[0], [[3, 1], [4, 1]]);
  if (mark === 'late') block(c, 2, 3, 4, 4, ['#d6ffb0', '#8fdc6a', '#4f9d46']);
  else if (mark === 'broken') {
    block(c, 1, 3, 6, 6, ['#4a4f70', '#3a3f5e', '#2a2e48']);
    dots(c, INK, [[2, 4], [3, 5], [4, 6], [5, 7]]);
  } else {
    block(c, 1, 3, 6, 6, ['#fff3b8', '#ffd635', '#ff9a3c']);
    if (mark === 'part') block(c, 1, 3, 6, 3, ['#4a4f70', '#3a3f5e', '#2a2e48']);
  }
  return inked(c);
}

/** A fish, swimming left. Its number is how big a meal it is. */
function fish(n: number): Cells {
  const long = Math.min(5, n);
  const c = grid(15 + long, 11);
  const scale = ['#ffd0a8', '#ff9a6b', '#d9603f'] as const;
  ball(c, 6 + long / 2, 5, 5 + long / 2, 3, scale);
  for (let i = 0; i < 4; i++) for (let j = -i; j <= i; j++) put(c, 10 + long + i, 5 + j, scale[2]);
  dots(c, INK, [[4, 4]]);
  return inked(c);
}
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

/** One okay, as the page shows it beside a name. */
export const markOf = (mark: ground.Mark): string => baked(lantern(mark)).toDataURL();

/** A place to gather as a picture on its key: a corner of the wood with what is particular to it. */
export function placeArt(place: ground.Place): string {
  const [w, h] = [72, 40];
  const el = soil(w, h, [], place.length * 7);
  const ctx = el.getContext('2d')!;
  const art = theArt();
  if (place === 'river') {
    for (const x of [6, 30, 54, 70]) stand(ctx, art.young, x, 15);
    water(ctx, 0, 15, w, 17, 3);
    stand(ctx, art.fish(4), 24, 28);
    stand(ctx, art.fish(2), 52, 24, true);
  } else if (place === 'den') {
    for (const x of [4, 20, 54, 68]) stand(ctx, art.pine, x, 20);
    stand(ctx, art.bear(false), 32, 37);
    stand(ctx, art.lying('food', 5), 60, 38);
  } else {
    for (const [x, y] of place === 'deep' ? ([[4, 22], [18, 18], [34, 20], [50, 17], [66, 22], [12, 38], [58, 40]] as const) : ([[6, 26], [66, 28], [52, 18]] as const)) stand(ctx, art.pine, x, y);
    stand(ctx, art.pile('wood', place === 'deep' ? 5 : 3), 34, 36);
    if (place === 'deep') darken(ctx, canvasOf(w, h), [[34, 30, 20]], 1);
  }
  return el.toDataURL();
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

const WATER = ['#3f8fc4', '#3179ac', '#26638f'] as const;
/** Running water: three blues in bands, a pale bank, and glints that go with the current. */
function water(ctx: Ctx, x: number, y: number, w: number, h: number, at: number): void {
  ctx.fillStyle = '#c9a877';
  ctx.fillRect(x, y - 2, w, h + 4);
  for (let j = 0; j < h; j++) {
    ctx.fillStyle = WATER[j < 2 || j > h - 3 ? 2 : Math.trunc(j / 5) % 2]!;
    ctx.fillRect(x, y + j, w, 1);
  }
  ctx.fillStyle = '#a8dcf2';
  for (let i = 0; i < (w * h) / 110; i++) {
    const gx = (speck(i, 4) * 37 + i * 23 + at) % (w + 12) - 6;
    ctx.fillRect(x + Math.max(0, gx), y + 2 + ((speck(i, 8) * 5 + i * 7) % Math.max(1, h - 4)), 4 + (i % 3), 1);
  }
}

/** Where light falls: a place and how far it reaches. */
type Light = readonly [x: number, y: number, r: number];

/** The dark, in four steps, with a hole round each light. `deep` 0 is day and 1 is the middle of the night. */
function darken(ctx: Ctx, dark: { readonly el: HTMLCanvasElement; readonly ctx: Ctx }, lights: readonly Light[], deep: number, color = '8, 9, 34'): void {
  if (deep <= 0) return;
  const { el, ctx: d } = dark;
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, el.width, el.height);
  d.fillStyle = `rgba(${color}, ${(0.86 * deep).toFixed(3)})`;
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
  readonly fish: (n: number) => HTMLCanvasElement;
  readonly bear: (up: boolean) => HTMLCanvasElement;
  readonly mark: (mark: ground.Mark) => HTMLCanvasElement;
  readonly wolf: HTMLCanvasElement;
  readonly dog: HTMLCanvasElement;
  readonly trader: HTMLCanvasElement;
  readonly sled: HTMLCanvasElement;
  readonly smokehouse: HTMLCanvasElement;
  readonly tower: HTMLCanvasElement;
  readonly post: HTMLCanvasElement;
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
    fish: (n) => once(`fish${Math.min(5, n)}`, () => baked(fish(n))), bear: (up) => once(`bear${up}`, () => baked(bear(up))), mark: (mark) => once(`mark${mark}`, () => baked(lantern(mark))),
    wolf: baked(wolf()), dog: baked(dog()), trader: baked(trader()), sled: baked(sled()), smokehouse: baked(smokehouse()), tower: baked(tower()), post: baked(post()),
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
  /** What stands here besides the huts. */
  readonly things?: readonly ground.Thing[];
  readonly sky?: ground.Sky;
  /** They come tonight. */
  readonly wolves?: boolean;
  /** Who is at the fire this morning, until they have been dealt with. */
  readonly visitor?: 'trader' | 'dog';
  /** What became of each okay, the newest last: lanterns strung over whoever gave them. */
  readonly word?: { readonly mine: readonly ground.Mark[]; readonly theirs: readonly ground.Mark[] };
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
  readonly sky?: ground.Sky;
}
export type Scene = CampScene | FieldScene;

/** Clearing units to one cell. */
const UNIT = 20;
const FIELD = { w: ground.FIELD.w / UNIT, h: ground.FIELD.h / UNIT } as const;
/** How many okays hang over a fire. The page says them all. */
const STRUNG = 5;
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
  /** The same for a place in the clearing, by its own units. */
  readonly spot: (at: { readonly x: number; readonly y: number }) => { readonly x: number; readonly y: number };
  readonly dispose: () => void;
}

export function createPainter(canvas: HTMLCanvasElement, reduced: boolean): Painter {
  const screen = canvas.getContext('2d');
  if (!screen) throw new Error('no canvas');
  const pictures = theArt();
  let small = canvasOf(1, 1);
  let dark = canvasOf(1, 1);
  let base: { readonly key: string; readonly el: HTMLCanvasElement } | null = null;
  let field = { x: 0, y: 0, css: 1 };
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
      const has = (thing: ground.Thing): boolean => scene.things?.includes(thing) ?? false;
      if (scene.sky === 'frost') frost(ctx, w, h);
      // Wolves at the edge of the wood, looking in.
      if (scene.wolves && scene.huts < 2) for (const [side, up] of [[-1, 0], [1, 9]] as const) {
        const x = mid.x + side * 47;
        shadow(ctx, x, mid.y - 16 - up, 11);
        stand(ctx, pictures.wolf, x, mid.y - 15 - up, side < 0);
      }
      if (has('tower')) {
        shadow(ctx, mid.x + 24, mid.y - 20, 12);
        stand(ctx, pictures.tower, mid.x + 24, mid.y - 19);
      }
      if (has('smokehouse')) {
        shadow(ctx, mid.x - 26, mid.y - 12, 11);
        stand(ctx, pictures.smokehouse, mid.x - 26, mid.y - 11);
        ctx.fillStyle = 'rgba(217, 218, 226, 0.5)';
        for (let i = 0; i < 4; i++) ctx.fillRect(Math.round(mid.x - 27 + Math.sin(beat / 5 + i) * 2), mid.y - 46 - i * 5 - (beat % 5), 3 + (i % 2), 3);
      }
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
      if (has('path')) for (const [dx, dy] of [[10, 54], [18, 62], [10, 70], [18, 78]] as const) stand(ctx, pictures.post, mid.x + dx, mid.y + dy);
      if (has('sled')) {
        shadow(ctx, yours.x + 2, mid.y + 60, 13);
        stand(ctx, pictures.sled, yours.x + 2, mid.y + 60);
      }
      const guest = scene.visitor === 'trader' ? pictures.trader : scene.visitor === 'dog' || has('dog') ? pictures.dog : null;
      if (guest) {
        shadow(ctx, mid.x, mid.y + 37, guest.width / 3);
        stand(ctx, guest, mid.x, mid.y + 37 - (!reduced && Math.floor(now / 480) % 2 === 0 ? 1 : 0));
      }
      const flick = reduced ? 0 : Math.sin(beat * 1.3) * 1.5;
      const strung = ([[mine.x, scene.word?.mine], [yours.x, scene.word?.theirs]] as const).map(([x, marks]) => ({ x, marks: marks?.slice(-STRUNG) ?? [] }));
      darken(ctx, dark, [
        [mine.x, mine.y, 62 + flick], ...(scene.them ? [[yours.x, yours.y, 62 - flick] as const] : []), ...(scene.huts ? [[mid.x, mid.y - 14, 34] as const] : []), ...(has('path') ? [[mid.x + 14, mid.y + 62, 24] as const] : []),
        ...(has('tower') ? [[mid.x + 24, mid.y - 72, 14] as const] : []),
      ], scene.deep);
      // Over the dark, because they are what is lit in it.
      for (const { x, marks } of strung) {
        if (!marks.length) continue;
        const [left, y] = [Math.round(x - (marks.length * 9) / 2), mid.y - 45];
        ctx.fillStyle = INK;
        for (let i = -4; i < marks.length * 9 + 4; i++) ctx.fillRect(left + i, y + Math.round(2 - ((i - marks.length * 4.5) / (marks.length * 4.5 + 4)) ** 2 * 3), 1, 1);
        marks.forEach((mark, i) => ctx.drawImage(pictures.mark(mark), left + i * 9, y + 1));
      }
      if (scene.wolves && scene.deep > 0.5) {
        ctx.fillStyle = '#ffd635';
        for (const [x, y] of [[-50, -62], [-22, -68], [4, -60], [46, -66]] as const) if (reduced || (beat + x) % 23 > 2) {
          ctx.fillRect(mid.x + x, mid.y + y, 2, 1);
          ctx.fillRect(mid.x + x + 4, mid.y + y, 2, 1);
        }
      }
      weather(ctx, w, h, scene.sky, reduced ? 0 : now);
      if (scene.storm) rain(ctx, w, h, reduced ? 0 : now);
    } else {
      const { clearing, run, from, part, deep } = scene;
      const [ox, oy] = [mid.x - FIELD.w / 2, mid.y - FIELD.h / 2 + 4];
      field = { x: ox, y: oy, css };
      const px = (x: number): number => ox + x / UNIT;
      const py = (y: number): number => oy + y / UNIT;
      const fire = { x: px(ground.FIRE.x), y: py(ground.FIRE.y) };
      const place = clearing.place ?? 'woods';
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
      if (scene.sky === 'frost') frost(ctx, w, h);
      if (place === 'river') water(ctx, 0, Math.round(py(ground.RIVER.top)), w, Math.round((ground.RIVER.bottom - ground.RIVER.top) / UNIT), reduced ? 0 : Math.floor(now / 60));
      stand(ctx, pictures.hearth, fire.x, fire.y + 7);
      flames(ctx, fire.x, fire.y + 1, beat);
      const at = { x: px(from.x + (run.x - from.x) * part), y: py(from.y + (run.y - from.y) * part) };
      const walking = run.heading !== ground.STILL;
      // Back to front, so whoever is behind a tree is behind it.
      const things: { readonly y: number; readonly draw: () => void }[] = [
        ...clearing.piles.flatMap((p, i) => (run.taken.includes(i) ? [] : [{ y: py(p.y) + 7, draw: () => {
          if (p.swims) {
            const [was, is] = [ground.pileAt(p, Math.max(0, run.tick - 1)), ground.pileAt(p, run.tick)];
            const [x, y] = [px(was.x + (is.x - was.x) * part), py(p.y) + 5];
            stand(ctx, pictures.fish(p.n), x, y + (beat % 6 < 3 ? 0 : 1), is.x > was.x);
            tag(ctx, x + 8, y - 15, p.n);
            return;
          }
          const of = pictures.lying(p.good, p.n);
          shadow(ctx, px(p.x), py(p.y) + 7, of.width / 2 - 2);
          stand(ctx, of, px(p.x), py(p.y) + 7);
          tag(ctx, px(p.x) + of.width / 2 - 1, py(p.y) + 6 - of.height, p.n);
        } }])),
        ...tall.map((t) => ({ y: py(t.y) + 6, draw: () => {
          shadow(ctx, px(t.x), py(t.y) + 7, t.r / UNIT);
          stand(ctx, pictures.young, px(t.x), py(t.y) + 8);
        } })),
        ...(place === 'den' ? [{ y: py(run.bear.y) + 10, draw: () => {
          const { x, y, up } = run.bear;
          const stirs = up || Math.hypot(x - ground.BEAR.x, y - ground.BEAR.y) > 60;
          const of = pictures.bear(stirs);
          shadow(ctx, px(x), py(y) + 11, 15);
          stand(ctx, of, px(x), py(y) + 12 - (stirs && !reduced ? Math.floor(now / 110) % 2 : 0), up ? run.x > x : stirs && ground.BEAR.x > x);
          if (!stirs) snore(ctx, px(x) - 14, py(y) - 8, reduced ? 2 : Math.floor(now / 500));
        } }] : []),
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
      // In the deep woods it is night from the first step, and what you carry is your own small light.
      darken(ctx, dark, [[fire.x, fire.y, 40 + (reduced ? 0 : Math.sin(beat * 1.3))], [at.x, at.y, place === 'deep' ? 46 - deep * 12 : 30 + (1 - deep) * 60]], place === 'deep' ? 0.94 : Math.max(0, deep * 1.15 - 0.15));
      if (scene.sky === 'fog') darken(ctx, dark, [[at.x, at.y, 44], [fire.x, fire.y, 26]], 1, '158, 172, 202');
      weather(ctx, w, h, scene.sky, reduced ? 0 : now, clearing.wind);
    }

    screen!.imageSmoothingEnabled = false;
    screen!.drawImage(small.el, 0, 0, w, h, 0, 0, w * cell, h * cell);
  }

  return { frame, head: (who) => heads[who], spot: ({ x, y }) => ({ x: (field.x + x / UNIT) * field.css, y: (field.y + y / UNIT) * field.css }), dispose: () => { base = null; } };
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

/** Z, and another Z. */
function snore(ctx: Ctx, x: number, y: number, at: number): void {
  for (let i = 0; i <= at % 3; i++) {
    const [left, top] = [Math.round(x - i * 5), Math.round(y - i * 6)];
    ctx.fillStyle = '#f7f4ea';
    for (const [a, b] of [[0, 0], [1, 0], [2, 0], [2, 1], [1, 2], [0, 3], [0, 4], [1, 4], [2, 4]] as const) ctx.fillRect(left + a, top + b, 1, 1);
  }
}

/** A cold morning lies on the ground: white on the blades and gone by the fires. */
function frost(ctx: Ctx, w: number, h: number): void {
  ctx.fillStyle = 'rgba(214, 236, 255, 0.26)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(240, 249, 255, 0.75)';
  for (let i = 0; i < (w * h) / 42; i++) ctx.fillRect((speck(i, 3) * 47 + i * 19) % w, (speck(i, 9) * 29 + i * 11) % h, 1 + (i % 2), 1);
}

/** What the sky does in front of everything. */
function weather(ctx: Ctx, w: number, h: number, sky: ground.Sky | undefined, now: number, blows = -ground.WIND): void {
  if (sky === 'fog') {
    // Long low banks of it, each made of a few strips, going by at their own speeds.
    ctx.fillStyle = 'rgba(176, 188, 214, 0.26)';
    for (let i = 0; i < h / 15; i++) {
      const long = 46 + speck(i, 4) * 5;
      const x = ((speck(i, 2) * 41 + i * 67 + Math.floor(now / (90 + speck(i, 6) * 9))) % (w + long)) - long;
      const y = i * 15 + speck(i, 1) / 2;
      for (let k = 0; k < 5; k++) ctx.fillRect(Math.round(x + Math.abs(k - 2) * 7 + speck(i, k)), Math.round(y + k * 3), long - Math.abs(k - 2) * 14, 3);
    }
  } else if (sky === 'wind') {
    const way = Math.sign(blows) || 1;
    for (let i = 0; i < (w * h) / 900; i++) {
      const along = (speck(i, 5) * 53 + i * 31 + Math.floor(now / 14)) % (w + 24);
      const [x, y] = [way > 0 ? along - 12 : w + 12 - along, (speck(i, 6) * 37 + i * 41) % h];
      ctx.fillStyle = i % 4 === 0 ? LEAVES[0] : 'rgba(247, 244, 234, 0.5)';
      if (i % 4 === 0) ctx.fillRect(x, y + (Math.floor(along / 7) % 3), 2, 2);
      else ctx.fillRect(x, y, 9, 1);
    }
  } else if (sky === 'plenty') {
    ctx.fillStyle = '#ffe98a';
    for (let i = 0; i < (w * h) / 1400; i++) {
      if ((Math.floor(now / 260) + i) % 5 > 1) continue;
      const [x, y] = [(speck(i, 7) * 43 + i * 59) % w, (speck(i, 2) * 61 + i * 37) % h];
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x, y - 1, 1, 3);
    }
  } else if (sky === 'frost') {
    ctx.fillStyle = '#f0f9ff';
    for (let i = 0; i < (w * h) / 500; i++) ctx.fillRect((speck(i, 1) * 53 + i * 17 + Math.floor(now / 170 + i)) % w, (speck(i, 2) * 71 + i * 31 + Math.floor(now / 70)) % h, 1, 1);
  }
}

function rain(ctx: Ctx, w: number, h: number, now: number): void {
  ctx.fillStyle = 'rgba(157, 209, 255, 0.55)';
  for (let i = 0; i < (w * h) / 260; i++) {
    const x = (speck(i, 1) * 53 + i * 17 + Math.floor(now / 60)) % w;
    const y = (speck(i, 2) * 71 + i * 31 + Math.floor(now / 9)) % h;
    ctx.fillRect(w - x, y, 1, 5);
  }
}
