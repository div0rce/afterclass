// Fat Sandwich's food, seen from the corner like the halls, in square pixels (docs/SANDWICH.md §6). Each
// food is a solid shape in food.mjs: this walks a ray through every pixel to it, lights it from the upper
// left, grains the shading and inks the outline. scripts/build-sandwich-art.mjs writes the picture.
import { FOOD, MORE, TONE, normal } from './food.mjs';

const INK = [11, 14, 36];
/** S pixels to a unit across, V pixels to a unit up. `w`, `up` and `down`: room round the food. */
const VIEW = { S: 1.25, V: 1.5, dir: [1, 1.25 / 1.5, 1], at: (sx, sy) => [sx / 1.25 / 2, -sy / 1.5, -sx / 1.25 / 2], light: [-0.12, 0.86, 0.5], w: 220, up: 72, down: 68 };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function sprite(f, far) {
  const v = VIEW, w = v.w, h = Math.ceil(f.h * v.V) + v.up + v.down, ax = w / 2, ay = h - v.down;
  const out = new Uint8Array(w * h * 4), depth = new Float32Array(w * h).fill(-1e9), id = new Array(w * h);
  const l = Math.hypot(...v.light), L = v.light.map((c) => c / l), step = 0.4 / Math.hypot(...v.dir);
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const b = v.at(px + 0.5 - ax, py + 0.5 - ay);
    let t = far, hit = false;
    const len = Math.hypot(...v.dir); for (let go = step; t > -far; t -= go) { const d = f.d(b[0] + v.dir[0] * t, b[1] + v.dir[1] * t, b[2] + v.dir[2] * t); if (d < 0) { hit = true; break; } go = Math.max(step, d * 0.6 / len); }
    if (!hit) continue;
    let a = t, c = t + step;
    for (let i = 0; i < 6; i++) { const m = (a + c) / 2; if (f.d(b[0] + v.dir[0] * m, b[1] + v.dir[1] * m, b[2] + v.dir[2] * m) < 0) a = m; else c = m; }
    const p = b.map((q, i) => q + v.dir[i] * a), n = normal(f.d, ...p);
    const [ramp, add] = f.m(...p);
    // how shut in the spot is: feel outward along the normal
    let shut = 0; for (const e of [1.5, 3.5]) shut += Math.max(0, e - f.d(p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e)) / e;
    const lit = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
    let k = 0.7 + lit * 2.75 + add * 0.62 - shut * 0.7;
    k += (BAYER[(py & 3) * 4 + (px & 3)] / 16 - 0.47) * (ramp === 'white' || ramp === 'steel' || ramp === 'grease' || ramp === 'yolk' || ramp === 'cheese' ? 0.12 : 0.34);
    const tone = TONE[ramp][Math.max(0, Math.min(4, Math.floor(k)))], i = py * w + px;
    out.set([...tone, 255], i * 4); depth[i] = a; id[i] = ramp;
  }
  // ink round the outside, a dark seam where one thing passes in front of another
  const edge = out.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => (x + a < 0 || y + b < 0 || x + a >= w || y + b >= h ? -1 : (y + b) * w + x + a));
    if (!out[i * 4 + 3]) { if (nb.some((j) => j >= 0 && out[j * 4 + 3])) edge.set([...INK, 255], i * 4); }
    else if (nb.some((j) => j >= 0 && out[j * 4 + 3] && depth[j] - depth[i] > 3.2)) edge.set([...TONE[id[i]][0], 255], i * 4);
  }
  return { w, h, data: edge, ax, ay };
}
/** Every food in one sheet, one under the other, trimmed to what is drawn. `at`: where its picture starts, how tall it is, and where the middle of its bottom is in it. */
export function sheet() {
  const data = [], at = {};
  let y = 0, w = 0;
  // The giant's wide burger takes the place of the plain one.
  for (const [name, [food, far]] of Object.entries({ ...Object.fromEntries(Object.entries(FOOD).map(([k, f]) => [k, [f, 46]])), ...Object.fromEntries(Object.entries(MORE).map(([k, f]) => [k, [f, 60]])) })) {
    const s = sprite(food, far);
    const used = (v) => s.data.subarray(v * s.w * 4, (v + 1) * s.w * 4).some((b) => b > 0);
    let from = 0, to = s.h;
    while (!used(from)) from += 1;
    while (!used(to - 1)) to -= 1;
    data.push(s.data.subarray(from * s.w * 4, to * s.w * 4));
    at[name] = [y, to - from, s.ay - from];
    y += to - from;
    w = s.w;
  }
  return { w, h: y, middle: w / 2, at, data: Buffer.concat(data) };
}
