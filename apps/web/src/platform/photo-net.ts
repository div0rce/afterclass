// apps/web — runs the three small nets a photo is read with (docs/CHARACTER.md §4a): where a face is, where
// its parts are, and which part of the picture is hair, skin or clothes. Pure: numbers in, numbers out, in the
// player's own browser. apps/ios/Afterclass/Rules/PhotoNet.swift is the same thing in Swift, held to the same
// answers by native-photo.test.ts. The file it runs is made by scripts/photo-nets.py, which says where from.

/** One step of a net. `o` is the step's answer, `z` its size (one, rows, columns, channels), `i` and `j` what it takes. */
interface Step {
  readonly k: 'conv' | 'deep' | 'twice' | 'add' | 'mul' | 'prelu' | 'relu' | 'pool' | 'widen' | 'smooth' | 'repeat' | 'shape' | 'turn' | 'soft' | 'sum' | 'join';
  readonly i: number;
  readonly j?: number;
  readonly o: number;
  readonly z: readonly number[];
  /** A filter's rows and columns, its step, and the empty rows and columns before the picture starts. */
  readonly f?: readonly [number, number];
  readonly s?: number;
  readonly p?: readonly [number, number];
  /** Channels in and out. */
  readonly c?: readonly [number, number];
  /** Where in the file: the weights (one byte each), what one of them is worth per channel out, what is added, other numbers. */
  readonly w?: number;
  readonly q?: number;
  readonly b?: number;
  readonly v?: number;
  /** Nothing under zero. */
  readonly r?: 1;
}
interface Net {
  readonly input: number;
  readonly size: readonly number[];
  readonly out: readonly number[];
  readonly ops: readonly Step[];
}
export type Name = 'find' | 'points' | 'parts';
export interface Nets {
  readonly nets: Readonly<Record<Name, Net>>;
  readonly data: ArrayBuffer;
  readonly from: number;
}

export function open(file: ArrayBuffer): Nets {
  const head = new DataView(file).getUint32(0, true);
  return { nets: JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, head))) as Nets['nets'], data: file, from: 4 + head };
}

/** Adds to `out` the row `x` (from `at`, `n` long) times the table `w`. Most of what a net holds is zero, and is passed over. */
function multiply(x: Float32Array, at: number, n: number, w: Float32Array, out: Float32Array, to: number, m: number): void {
  let i = 0;
  while (i < n) {
    let [a, b, c, d] = [0, 0, 0, 0];
    let [p, q, r, s] = [0, 0, 0, 0];
    while (i < n && (a = x[at + i]!) === 0) i++;
    p = i++ * m;
    while (i < n && (b = x[at + i]!) === 0) i++;
    q = i++ * m;
    while (i < n && (c = x[at + i]!) === 0) i++;
    r = i++ * m;
    while (i < n && (d = x[at + i]!) === 0) i++;
    s = i++ * m;
    if (q >= n * m) q = b = 0;
    if (r >= n * m) r = c = 0;
    if (s >= n * m) s = d = 0;
    if (p >= n * m) return;
    for (let j = 0; j < m; j++) out[to + j]! += a * w[p + j]! + b * w[q + j]! + c * w[r + j]! + d * w[s + j]!;
  }
}

/** Runs a net on one picture. It stops to let the page draw whenever it has worked for a while. */
export async function run({ nets, data, from }: Nets, name: Name, picture: Float32Array, breathe: () => Promise<void>): Promise<readonly Float32Array[]> {
  const net = nets[name];
  const held = new Map<number, Float32Array>([[net.input, picture]]);
  const sizes = new Map<number, readonly number[]>([[net.input, net.size]]);
  // What is not needed again is dropped, so a phone holds a few megabytes and not a few hundred.
  const last = new Map<number, number>();
  net.ops.forEach((step, n) => {
    last.set(step.i, n);
    if (step.j !== undefined) last.set(step.j, n);
  });
  for (const id of net.out) last.set(id, net.ops.length);
  const floats = (at: number, n: number): Float32Array => new Float32Array(data, from + at, n);
  /** A filter's weights as numbers: a byte times what it is worth in its channel. */
  const weights = (step: Step, n: number, channels: number): Float32Array => {
    const bytes = new Int8Array(data, from + step.w!, n);
    const worth = floats(step.q!, channels);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i += channels) for (let c = 0; c < channels; c++) out[i + c] = bytes[i + c]! * worth[c]!;
    return out;
  };
  let since = performance.now();

  for (const [n, step] of net.ops.entries()) {
    const x = held.get(step.i)!;
    const was = sizes.get(step.i)!;
    const [, rows = 1, cols = 1, channels = 1] = step.z;
    const size = step.z.reduce((p, q) => p * q, 1);
    let out = new Float32Array(0);
    switch (step.k) {
      case 'conv': {
        const [fr, fc] = step.f!;
        const [from_, to] = step.c!;
        const w = weights(step, fr * fc * from_ * to, to);
        const added = floats(step.b!, to);
        const [, inRows = 1, inCols = 1] = was;
        out = new Float32Array(size);
        for (let y = 0; y < rows; y++) {
          for (let c = 0; c < cols; c++) {
            const at = (y * cols + c) * to;
            out.set(added, at);
            for (let fy = 0; fy < fr; fy++) {
              const sy = y * step.s! - step.p![0] + fy;
              if (sy < 0 || sy >= inRows) continue;
              for (let fx = 0; fx < fc; fx++) {
                const sx = c * step.s! - step.p![1] + fx;
                if (sx < 0 || sx >= inCols) continue;
                multiply(x, (sy * inCols + sx) * from_, from_, fr * fc === 1 ? w : w.subarray((fy * fc + fx) * from_ * to), out, at, to);
              }
            }
          }
          if (performance.now() - since > 40) {
            await breathe();
            since = performance.now();
          }
        }
        break;
      }
      case 'deep': {
        const [fr, fc] = step.f!;
        const w = weights(step, fr * fc * channels, channels);
        const added = floats(step.b!, channels);
        const [, inRows = 1, inCols = 1] = was;
        out = new Float32Array(size);
        for (let y = 0; y < rows; y++) {
          for (let c = 0; c < cols; c++) {
            const at = (y * cols + c) * channels;
            out.set(added, at);
            for (let fy = 0; fy < fr; fy++) {
              const sy = y * step.s! - step.p![0] + fy;
              if (sy < 0 || sy >= inRows) continue;
              for (let fx = 0; fx < fc; fx++) {
                const sx = c * step.s! - step.p![1] + fx;
                if (sx < 0 || sx >= inCols) continue;
                const px = (sy * inCols + sx) * channels;
                const pw = (fy * fc + fx) * channels;
                for (let k = 0; k < channels; k++) out[at + k]! += x[px + k]! * w[pw + k]!;
              }
            }
          }
        }
        break;
      }
      case 'twice': {
        // Each cell of the picture becomes four, each with weights of its own.
        const [from_, to] = step.c!;
        const w = weights(step, 4 * from_ * to, to);
        const added = floats(step.b!, to);
        out = new Float32Array(size);
        for (let y = 0; y < rows; y++) {
          for (let c = 0; c < cols; c++) {
            const at = (y * cols + c) * to;
            out.set(added, at);
            multiply(x, ((y >> 1) * was[2]! + (c >> 1)) * from_, from_, w.subarray(((y & 1) * 2 + (c & 1)) * from_ * to), out, at, to);
          }
        }
        break;
      }
      case 'add':
      case 'mul': {
        out = new Float32Array(size);
        const sum = step.k === 'add';
        if (step.j === undefined) {
          const v = floats(step.v!, channels);
          for (let i = 0; i < size; i += channels) for (let c = 0; c < channels; c++) out[i + c] = sum ? x[i + c]! + v[c]! : x[i + c]! * v[c]!;
        } else {
          // The second may be one column, or one channel, standing for all.
          const y = held.get(step.j)!;
          const [, , yCols = 1, yChannels = 1] = sizes.get(step.j)!;
          for (let r = 0, i = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const at = (r * yCols + (yCols === 1 ? 0 : c)) * yChannels;
              for (let k = 0; k < channels; k++, i++) {
                const other = y[at + (yChannels === 1 ? 0 : k)]!;
                out[i] = sum ? x[i]! + other : x[i]! * other;
              }
            }
          }
        }
        break;
      }
      case 'prelu': {
        const v = floats(step.v!, channels);
        out = new Float32Array(size);
        for (let i = 0; i < size; i += channels) for (let c = 0; c < channels; c++) out[i + c] = x[i + c]! < 0 ? x[i + c]! * v[c]! : x[i + c]!;
        break;
      }
      case 'relu':
        out = x.map((value) => (value < 0 ? 0 : value));
        break;
      case 'pool':
        out = new Float32Array(size);
        for (let y = 0, i = 0; y < rows; y++) {
          for (let c = 0; c < cols; c++) {
            const at = (y * 2 * was[2]! + c * 2) * channels;
            const under = at + was[2]! * channels;
            for (let k = 0; k < channels; k++, i++) out[i] = Math.max(x[at + k]!, x[at + channels + k]!, x[under + k]!, x[under + channels + k]!);
          }
        }
        break;
      case 'widen': {
        const had = was[3]!;
        out = new Float32Array(size);
        for (let i = 0; i < rows * cols; i++) for (let k = 0; k < had; k++) out[i * channels + k] = x[i * had + k]!;
        break;
      }
      case 'smooth':
      case 'repeat': {
        const [, inRows = 1, inCols = 1] = was;
        out = new Float32Array(size);
        for (let y = 0, i = 0; y < rows; y++) {
          const fy = Math.max(0, ((y + 0.5) * inRows) / rows - 0.5);
          const y0 = step.k === 'repeat' ? Math.floor((y * inRows) / rows) : Math.floor(fy);
          const y1 = Math.min(inRows - 1, y0 + 1);
          const ty = step.k === 'repeat' ? 0 : fy - y0;
          for (let c = 0; c < cols; c++) {
            const fx = Math.max(0, ((c + 0.5) * inCols) / cols - 0.5);
            const x0 = step.k === 'repeat' ? Math.floor((c * inCols) / cols) : Math.floor(fx);
            const x1 = Math.min(inCols - 1, x0 + 1);
            const tx = step.k === 'repeat' ? 0 : fx - x0;
            for (let k = 0; k < channels; k++, i++) {
              const above = x[(y0 * inCols + x0) * channels + k]! * (1 - tx) + x[(y0 * inCols + x1) * channels + k]! * tx;
              const below = x[(y1 * inCols + x0) * channels + k]! * (1 - tx) + x[(y1 * inCols + x1) * channels + k]! * tx;
              out[i] = above * (1 - ty) + below * ty;
            }
          }
        }
        break;
      }
      case 'shape':
        out = x;
        break;
      case 'turn': {
        // Rows become columns, in each of the tables it holds.
        const [tables = 1, a = 1, b = 1, k = 1] = was;
        out = new Float32Array(size);
        for (let t = 0; t < tables; t++) {
          for (let r = 0; r < a; r++) for (let c = 0; c < b; c++) out.set(x.subarray((((t * a + r) * b + c) * k), (((t * a + r) * b + c) * k) + k), ((t * b + c) * a + r) * k);
        }
        break;
      }
      case 'soft':
        out = new Float32Array(size);
        for (let i = 0; i < size; i += channels) {
          let most = -Infinity;
          for (let k = 0; k < channels; k++) most = Math.max(most, x[i + k]!);
          let all = 0;
          for (let k = 0; k < channels; k++) all += out[i + k] = Math.exp(x[i + k]! - most);
          for (let k = 0; k < channels; k++) out[i + k]! /= all;
        }
        break;
      case 'sum':
        // Every column of a row into one.
        out = new Float32Array(size);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < was[2]!; c++) for (let k = 0; k < channels; k++) out[r * channels + k]! += x[(r * was[2]! + c) * channels + k]!;
        }
        break;
      case 'join': {
        const y = held.get(step.j!)!;
        out = new Float32Array(x.length + y.length);
        out.set(x);
        out.set(y, x.length);
        break;
      }
    }
    if (step.r) for (let i = 0; i < size; i++) if (out[i]! < 0) out[i] = 0;
    held.set(step.o, out);
    sizes.set(step.o, step.z);
    for (const id of [step.i, step.j]) if (id !== undefined && last.get(id) === n) held.delete(id);
    if (performance.now() - since > 40) {
      await breathe();
      since = performance.now();
    }
  }
  return net.out.map((id) => held.get(id)!);
}
