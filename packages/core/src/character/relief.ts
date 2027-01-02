// A character as a solid thing in a scene with light in it (docs/FRONTEND.md §9b): the same cells as everywhere
// else, each drawn as nine finer ones with its corners cut, and lit in flat steps from one side. For the places
// that are drawn from a model, such as the bus in first run, where flat cells three pixels wide would look stuck on.
import type { Picture } from './draw.js';
import { INK } from './palette.js';

/** How many fine cells a cell becomes, each way. */
export const FINE = 3;

/** What falls on a person: the color of the light, of the shade, and of the edge the light comes from behind. */
export interface Light {
  readonly lit: string;
  readonly body: string;
  readonly shade: string;
  readonly rim: string;
  /** Which side it comes from: 1 is the left, -1 the right. */
  readonly from: 1 | -1;
}

const rgb = (hex: string): readonly [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** Each cell as nine, the corner ones taking the color of two neighbors that agree: an edge becomes a slope, not stairs (Scale3x). */
function finer({ w, h, cells }: Picture): (string | null)[] {
  const at = (x: number, y: number): string | null => (x < 0 || y < 0 || x >= w ? null : (cells[Math.min(y, h - 1) * w + x] ?? null));
  const out: (string | null)[] = new Array<string | null>(w * h * 9).fill(null);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [a, b, c, d, e, f, g, i, j] = [at(x - 1, y - 1), at(x, y - 1), at(x + 1, y - 1), at(x - 1, y), at(x, y), at(x + 1, y), at(x - 1, y + 1), at(x, y + 1), at(x + 1, y + 1)];
      const nine: (string | null)[] = [e, e, e, e, e, e, e, e, e];
      if (b !== i && d !== f) {
        if (d === b) nine[0] = d;
        if ((d === b && e !== c) || (b === f && e !== a)) nine[1] = b;
        if (b === f) nine[2] = f;
        if ((d === b && e !== g) || (d === i && e !== a)) nine[3] = d;
        if ((b === f && e !== j) || (i === f && e !== c)) nine[5] = f;
        if (d === i) nine[6] = d;
        if ((d === i && e !== j) || (i === f && e !== g)) nine[7] = i;
        if (i === f) nine[8] = f;
      }
      nine.forEach((color, n) => (out[(y * FINE + Math.floor(n / FINE)) * w * FINE + x * FINE + (n % FINE)] = color));
    }
  }
  return out;
}

/** How deep a fine cell has to be in its own color, toward the light and away from it, to be out of its edge. */
const DEEP = 4;
/** An area of one color narrower than this is a feature of a face or a line, and is left as it is. */
const THIN = 5;

/** The picture, lit: red, green, blue and opacity to a fine cell, row by row, `FINE` times as wide and as tall. */
export function relief(picture: Picture, light: Light): { readonly w: number; readonly h: number; readonly rgba: Uint8ClampedArray } {
  const [w, h] = [picture.w * FINE, picture.h * FINE];
  const fine = finer(picture);
  const at = (x: number, y: number): string | null => (x < 0 || y < 0 || x >= w || y >= h ? null : fine[y * w + x]!);
  const rgba = new Uint8ClampedArray(w * h * 4);
  const [lit, body, shade, rim] = [rgb(light.lit), rgb(light.body), rgb(light.shade), rgb(light.rim)];
  const run = (x: number, y: number, dx: number, dy: number, color: string, most: number): number => {
    let n = 0;
    while (n < most && at(x + dx * (n + 1), y + dy * (n + 1)) === color) n++;
    return n;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const color = at(x, y);
      if (!color) continue;
      const p = (y * w + x) * 4;
      let by = body;
      if (color === INK) {
        // The line round somebody catches the light that comes from behind them.
        const out = at(x - light.from, y) === null && at(x - light.from, y - 1) === null && at(x, y - 1) === null;
        by = body;
        rgba.set(out ? [...rim, 255] : [...rgb(INK), 255], p);
        continue;
      }
      const side = light.from;
      const wide = run(x, y, 1, 0, color, THIN * 2) + run(x, y, -1, 0, color, THIN * 2) + 1;
      const tall = run(x, y, 0, 1, color, THIN * 2) + run(x, y, 0, -1, color, THIN * 2) + 1;
      if (wide > THIN && tall > THIN) {
        const away = Math.min(run(x, y, side, 0, color, DEEP), run(x, y, 0, 1, color, DEEP));
        const toward = Math.min(run(x, y, -side, 0, color, DEEP), run(x, y, 0, -1, color, DEEP));
        if (away < DEEP && toward >= DEEP) by = shade;
        else if (toward < DEEP && away >= DEEP) by = lit;
      }
      const [r, g, b] = rgb(color);
      rgba.set([(r * by[0]) / 255, (g * by[1]) / 255, (b * by[2]) / 255, 255], p);
    }
  }
  return { w, h, rgba };
}
