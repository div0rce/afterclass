// apps/web — finds the face in a photo and stands it upright (docs/CHARACTER.md §4a). Pure: pixels in, a small
// square picture of the head out, with where the parts of the face are and what each pixel is. It says where a
// face is and never whose. apps/ios/Afterclass/Rules/PhotoFace.swift is the same in Swift.
import { run, type Nets } from './photo-net';

export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** Four bytes to a pixel, red first. */
  readonly data: Uint8ClampedArray | Uint8Array;
}
export interface Spot {
  readonly x: number;
  readonly y: number;
}
/** A square of the photo: its middle, its side, and how far it is turned, in radians. */
export interface Square extends Spot {
  readonly side: number;
  readonly turn: number;
}
/** What a pixel is, as the net numbers them. */
export const PART = { back: 0, hair: 1, body: 2, face: 3, cloth: 4, worn: 5 } as const;
/** The side of the picture of the head, in pixels. */
export const HEAD = 256;
/** The side of that square, in heights of the face: room for big hair, and for the top of what is worn. */
const AROUND = 3.3;
/** The side of the close picture of each eye, in pixels: the colored ring reaches half way to its edge. */
export const EYE = 32;

export interface Head {
  /** Red, green and blue of each pixel, 0 to 255. */
  readonly color: Float32Array;
  /** What each pixel is (PART), and -1 past the edge of the photo. */
  readonly parts: Int8Array;
  /** 478 places on the face, in pixels of the picture. */
  readonly points: readonly Spot[];
  /** Each eye from close by, with the pupil in the middle, as `color`. The head's own picture has three pixels for it. */
  readonly eyes: readonly [Float32Array, Float32Array];
}

/** The square as a picture `size` pixels wide, three numbers a pixel. Each is the middle of several looks, so a big photo does not turn to noise. */
export function crop(photo: Pixels, { x, y, side, turn }: Square, size: number): Float32Array {
  const out = new Float32Array(size * size * 3);
  const by = side / size;
  const looks = Math.min(6, Math.max(1, Math.ceil(by)));
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  for (let r = 0, i = 0; r < size; r++) {
    for (let c = 0; c < size; c++, i += 3) {
      for (let a = 0; a < looks; a++) {
        for (let b = 0; b < looks; b++) {
          const u = (c + (b + 0.5) / looks) * by - side / 2;
          const v = (r + (a + 0.5) / looks) * by - side / 2;
          // Past the edge, the edge goes on.
          const px = Math.min(photo.width - 1, Math.max(0, x + u * cos - v * sin - 0.5));
          const py = Math.min(photo.height - 1, Math.max(0, y + u * sin + v * cos - 0.5));
          const [x0, y0] = [Math.floor(px), Math.floor(py)];
          const [x1, y1] = [Math.min(photo.width - 1, x0 + 1), Math.min(photo.height - 1, y0 + 1)];
          const [tx, ty] = [px - x0, py - y0];
          for (let k = 0; k < 3; k++) {
            const above = photo.data[(y0 * photo.width + x0) * 4 + k]! * (1 - tx) + photo.data[(y0 * photo.width + x1) * 4 + k]! * tx;
            const below = photo.data[(y1 * photo.width + x0) * 4 + k]! * (1 - tx) + photo.data[(y1 * photo.width + x1) * 4 + k]! * tx;
            out[i + k]! += above * (1 - ty) + below * ty;
          }
        }
      }
      for (let k = 0; k < 3; k++) out[i + k]! /= looks * looks;
    }
  }
  return out;
}

/** A place in a square's picture, in pixels of the photo. */
function placed({ x, y, side, turn }: Square, size: number, u: number, v: number): Spot {
  const [dx, dy] = [(u / size - 0.5) * side, (v / size - 0.5) * side];
  return { x: x + dx * Math.cos(turn) - dy * Math.sin(turn), y: y + dx * Math.sin(turn) + dy * Math.cos(turn) };
}

interface Found {
  readonly score: number;
  readonly square: Square;
}

const FIND = 128;
/** The face in one square of the photo that the net is surest of and that is biggest. */
async function look(nets: Nets, photo: Pixels, at: Square, breathe: () => Promise<void>): Promise<Found | null> {
  const [boxes, scores] = (await run(nets, 'find', crop(photo, at, FIND).map((v) => v / 127.5 - 1), breathe)) as [Float32Array, Float32Array];
  let best: Found | null = null;
  for (let i = 0; i < scores.length; i++) {
    const score = 1 / (1 + Math.exp(-scores[i]!));
    if (score < 0.5) continue;
    // The net looks from 16 by 16 places, two looks each, then from 8 by 8, six each.
    const [n, cell] = i < 512 ? [16, i >> 1] : [8, Math.floor((i - 512) / 6)];
    const [ax, ay] = [(((cell % n) + 0.5) / n) * FIND, ((Math.floor(cell / n) + 0.5) / n) * FIND];
    const value = (k: number): number => boxes[i * 16 + k]!;
    const side = Math.max(value(2), value(3));
    const weight = score * Math.sqrt(side);
    if (best && best.score >= weight) continue;
    const middle = placed(at, FIND, ax + value(0), ay + value(1));
    const [right, left] = [placed(at, FIND, ax + value(4), ay + value(5)), placed(at, FIND, ax + value(6), ay + value(7))];
    best = { score: weight, square: { ...middle, side: (side / FIND) * at.side * 1.5, turn: Math.atan2(left.y - right.y, left.x - right.x) } };
  }
  return best;
}

/** Where the face is: the whole photo first, then closer, for somebody standing further away. Null when there is none. */
export async function find(nets: Nets, photo: Pixels, breathe: () => Promise<void>): Promise<Square | null> {
  const [w, h] = [photo.width, photo.height];
  const whole = { x: w / 2, y: h / 2, side: Math.max(w, h), turn: 0 };
  const found = await look(nets, photo, whole, breathe);
  if (found) return found.square;
  const side = Math.min(w, h);
  const nearer: Square[] = [];
  for (const part of [1, 0.55]) {
    const step = (side * part) / 2;
    for (let y = (side * part) / 2; y <= h - (side * part) / 2 + 1; y += step) {
      for (let x = (side * part) / 2; x <= w - (side * part) / 2 + 1; x += step) nearer.push({ x, y, side: side * part, turn: 0 });
    }
  }
  let best: Found | null = null;
  for (const at of nearer) {
    const next = await look(nets, photo, at, breathe);
    if (next && (!best || next.score * next.square.side > best.score * best.square.side)) best = next;
  }
  return best?.square ?? null;
}

const POINTS = 256;
/** The head in a picture of its own, upright. Null when what was found is not a face after all. */
export async function head(nets: Nets, photo: Pixels, at: Square, breathe: () => Promise<void>): Promise<Head | null> {
  let square = at;
  let points: readonly Spot[] = [];
  // Twice: the second look starts from where the face really is.
  for (let pass = 0; pass < 2; pass++) {
    const [flat, sure] = (await run(nets, 'points', crop(photo, square, POINTS).map((v) => v / 255), breathe)) as [Float32Array, Float32Array];
    if (sure[0]! < 0.5) return null;
    points = Array.from({ length: flat.length / 3 }, (_, i) => placed(square, POINTS, flat[i * 3]!, flat[i * 3 + 1]!));
    const [right, left] = [points[33]!, points[263]!];
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] as const;
    square = { x: (box[0] + box[1]) / 2, y: (box[2] + box[3]) / 2, side: Math.max(box[1] - box[0], box[3] - box[2]) * 1.5, turn: Math.atan2(left.y - right.y, left.x - right.x) };
  }
  const [top, chin] = [points[10]!, points[152]!];
  const tall = Math.hypot(chin.x - top.x, chin.y - top.y);
  const side = tall * AROUND;
  // The face sits a little above the middle, so the shoulders fit.
  const down = tall * 0.2;
  const frame: Square = { x: (top.x + chin.x) / 2 - down * Math.sin(square.turn), y: (top.y + chin.y) / 2 + down * Math.cos(square.turn), side, turn: square.turn };
  const color = crop(photo, frame, HEAD);
  const [chances] = (await run(nets, 'parts', color.map((v) => v / 255), breathe)) as [Float32Array];
  const parts = new Int8Array(HEAD * HEAD);
  for (let i = 0; i < parts.length; i++) {
    const spot = placed(frame, HEAD, (i % HEAD) + 0.5, Math.floor(i / HEAD) + 0.5);
    if (spot.x < 0 || spot.y < 0 || spot.x >= photo.width || spot.y >= photo.height) {
      parts[i] = -1;
      continue;
    }
    let most = 0;
    for (let k = 1; k < 6; k++) if (chances[i * 6 + k]! > chances[i * 6 + most]!) most = k;
    parts[i] = most;
  }
  const [cos, sin] = [Math.cos(frame.turn), Math.sin(frame.turn)];
  const eye = (at: number): Float32Array => {
    const [pupil, rim] = [points[at]!, points[at + 1]!];
    return crop(photo, { ...pupil, side: Math.max(4, Math.hypot(rim.x - pupil.x, rim.y - pupil.y) * 4), turn: frame.turn }, EYE);
  };
  return {
    color,
    parts,
    eyes: [eye(468), eye(473)],
    points: points.map((p) => {
      const [dx, dy] = [p.x - frame.x, p.y - frame.y];
      return { x: ((dx * cos + dy * sin) / side + 0.5) * HEAD, y: ((-dx * sin + dy * cos) / side + 0.5) * HEAD };
    }),
  };
}
