// Blackout's four halls (docs/BLACKOUT.md §5), drawn by the same code that draws a player's own hall
// (apps/web/src/platform/world/draw.ts) and cut into two pictures each: the hall with every light off,
// and a sheet holding each window lit. The page lays lit windows over the dark hall, so it never has to
// draw a building or ship one's plan. scripts/build-blackout-art.mjs writes what this returns.
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { hallsOf } from '../../packages/config/dist/halls/index.js';
import { boundsOf, draw } from '../../apps/web/src/platform/world/draw.ts';

/** The art name a campus's config uses (`launch.blackout`), and the hall it is drawn from. */
export const DRAWN = [
  { art: 'busch', campus: 'ten_rutgers', hall: 'mccormick' },
  { art: 'livi', campus: 'ten_rutgers', hall: 'quad-3' },
  { art: 'cac', campus: 'ten_rutgers', hall: 'campbell' },
  { art: 'cook', campus: 'ten_rutgers', hall: 'katzenbach' },
];

/** Art cells: how wide every picture is, the ground kept under the building, and the sky over it. */
const WIDTH = 1000;
const UNDER = 150;
const OVER = 40;
/** How far under the roof's top the ground meets the sky. */
const HORIZON = 0.3;
/** With the power out: the street is this much darker than an ordinary night. */
const OUT = [0.56, 0.56, 0.7];
/** The most a sheet of lit windows is wide. */
const SHEET = 512;
/** A window with less than this share of an ordinary one showing is a sliver nobody can be given. */
const SLIVER = 0.45;

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

export function bakeHall({ art, campus, hall }, width = WIDTH) {
  const found = hallsOf(campus).find((h) => h.id === hall);
  if (!found) throw new Error(`no hall called ${hall}`);
  // The lamps are on the same power as the rooms.
  const look = { ...found.look, lot: { ...found.look.lot, lamps: [] } };
  const under = look.floors - 1;
  const box = boundsOf(look, 0, under);
  const tall = box.y1 - box.y0;
  const w = width;
  const h = Math.ceil(tall + UNDER + OVER);
  const frame = { w, h, ox: Math.round(w / 2 - (box.x0 + box.x1) / 2), oy: Math.round(OVER - box.y0), horizon: Math.round(OVER + tall * HORIZON) };
  const scene = { look, depth: 0, under, whole: true, season: 'winter', light: 'night', weather: 'clear' };

  const seeds = new Set();
  const dark = draw({ ...scene, litWindow: (n) => (seeds.add(n), false) }, frame).data;
  const lit = draw({ ...scene, litWindow: () => true }, frame).data;
  // Which window every cell belongs to, read back one binary digit at a time.
  const numbers = new Map([...seeds].map((n, i) => [n, i + 1]));
  const owner = new Uint16Array(w * h);
  for (let bit = 0; 2 ** bit <= numbers.size; bit++) {
    const some = draw({ ...scene, litWindow: (n) => ((numbers.get(n) >> bit) & 1) === 1 }, frame).data;
    for (let p = 0; p < owner.length; p++) if (some[p * 4] !== dark[p * 4] || some[p * 4 + 1] !== dark[p * 4 + 1]) owner[p] |= 1 << bit;
  }
  const seen = new Map();
  for (let p = 0; p < owner.length; p++) {
    if (owner[p] === 0) continue;
    const x = p % w;
    const y = Math.floor(p / w);
    const it = seen.get(owner[p]) ?? { id: owner[p], x0: x, y0: y, x1: x, y1: y, size: 0 };
    seen.set(owner[p], { ...it, x0: Math.min(it.x0, x), y0: Math.min(it.y0, y), x1: Math.max(it.x1, x), y1: Math.max(it.y1, y), size: it.size + 1 });
  }
  const door = numbers.get(0);
  const usual = median([...seen.values()].map((s) => s.size));
  const windows = [...seen.values()].filter((s) => s.id !== door && s.size >= usual * SLIVER).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  // The door and the slivers light together, once the hall is full.
  const rest = [...seen.values()].filter((s) => !windows.includes(s)).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  // Lay the lit windows on a sheet, in rows.
  let x = 0;
  let y = 0;
  let row = 0;
  const place = (s) => {
    const sw = s.x1 - s.x0 + 1;
    const sh = s.y1 - s.y0 + 1;
    if (x + sw > SHEET) {
      x = 0;
      y += row;
      row = 0;
    }
    const at = [s.x0, s.y0, sw, sh, x, y];
    x += sw;
    row = Math.max(row, sh);
    return { s, at };
  };
  const placed = [...windows, ...rest].map(place);
  const sheet = { w: SHEET, h: y + row, data: new Uint8Array(SHEET * (y + row) * 4) };
  for (const { s, at } of placed) {
    for (let j = 0; j < at[3]; j++) {
      for (let i = 0; i < at[2]; i++) {
        const p = (at[1] + j) * w + at[0] + i;
        if (owner[p] !== s.id) continue;
        sheet.data.set(lit.subarray(p * 4, p * 4 + 4), ((at[5] + j) * SHEET + at[4] + i) * 4);
      }
    }
  }
  for (let p = 0; p < owner.length; p++) for (let c = 0; c < 3; c++) dark[p * 4 + c] *= OUT[c];

  const spots = placed.map(({ at }) => at);
  return {
    art,
    name: found.name,
    w,
    h,
    /** Where the building stands in the picture. */
    hall: [frame.ox + box.x0, frame.oy + box.y0, box.x1 - box.x0, tall],
    windows: spots.slice(0, windows.length),
    rest: spots.slice(windows.length),
    pictures: { [`${art}.png`]: { w, h, data: dark }, [`${art}-lit.png`]: sheet },
  };
}

/** The hall on the link preview, and what its middle stands over: the event's name is set to the left of it. */
export const CARD = 'busch';
const CARD_MIDDLE = 900;

/** The link preview's picture (`/blackout` pasted in a chat): a hall at night with some windows on. */
export function bakeCard(each, { w = 1200, h = 630, top = 24, on = 5 } = {}) {
  const { hall, windows, pictures } = bakeHall(each, 1800);
  const [dark, sheet] = Object.values(pictures);
  const left = Math.round(hall[0] + hall[2] / 2) - CARD_MIDDLE;
  const data = new Uint8Array(w * h * 4);
  const put = (from, at, x, y) => {
    if (x >= 0 && y >= 0 && x < w && y < h && from[at + 3]) data.set(from.subarray(at, at + 4), (y * w + x) * 4);
  };
  const down = top - Math.round(hall[1]);
  for (let y = 0; y < dark.h; y++) for (let x = 0; x < w; x++) put(dark.data, (y * dark.w + left + x) * 4, x, y + down);
  // Five of every ten windows, scattered: a picture, not a count of anybody.
  for (const [i, [x, y, ww, hh, sx, sy]] of windows.entries()) {
    if ((i * 7) % 10 >= on) continue;
    for (let j = 0; j < hh; j++) for (let k = 0; k < ww; k++) put(sheet.data, ((sy + j) * sheet.w + sx + k) * 4, x + k - left, y + j + down);
  }
  return { w, h, data };
}

export const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

function crc(bytes) {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  body.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, body.length + 8)), body.length + 8);
  return out;
}

/** A picture as a PNG: with a palette when it has few enough colors, which these do once each channel is rounded to 5 bits. */
export function png({ w, h, data }) {
  const colors = new Map();
  const index = Buffer.alloc((w + 1) * h);
  for (let p = 0; p < w * h; p++) {
    const clear = data[p * 4 + 3] === 0;
    const key = clear ? -1 : (data[p * 4] << 16) | (data[p * 4 + 1] << 8) | data[p * 4 + 2];
    if (!colors.has(key)) colors.set(key, colors.size);
    index[Math.floor(p / w) * (w + 1) + 1 + (p % w)] = Math.min(255, colors.get(key));
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  const parts = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])];
  if (colors.size <= 256) {
    head[9] = 3;
    const keys = [...colors.keys()];
    parts.push(chunk('IHDR', head), chunk('PLTE', Buffer.from(keys.flatMap((k) => (k < 0 ? [0, 0, 0] : [k >> 16, (k >> 8) & 255, k & 255])))));
    parts.push(chunk('tRNS', Buffer.from(keys.map((k) => (k < 0 ? 0 : 255)))), chunk('IDAT', deflateSync(index, { level: 9 })));
  } else {
    head[9] = 6;
    const raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
    parts.push(chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })));
  }
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}
