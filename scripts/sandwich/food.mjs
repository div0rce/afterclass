// Every food in Fat Sandwich as one solid shape: a signed distance and a material (docs/SANDWICH.md §6).
// scripts/sandwich/bake.mjs looks at each from the corner and draws it in square pixels.
// x is the way a layer swings, y is up from the layer's bottom, z comes at the viewer. A slice is 44 wide.
const { abs, max, min, hypot, sin, cos, atan2, floor, sqrt } = Math;
const hash = (x, y, z) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647 ^ 91); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const s1 = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
export function noise(x, y, z) {
  const i = floor(x), j = floor(y), k = floor(z), u = s1(x - i), v = s1(y - j), w = s1(z - k);
  const n = (a, b, c) => hash(i + a, j + b, k + c);
  return mix(mix(mix(n(0, 0, 0), n(1, 0, 0), u), mix(n(0, 1, 0), n(1, 1, 0), u), v), mix(mix(n(0, 0, 1), n(1, 0, 1), u), mix(n(0, 1, 1), n(1, 1, 1), u), v), w);
}
const rbox = (x, y, z, a, b, c, r) => { const p = max(abs(x) - a + r, 0), q = max(abs(y) - b + r, 0), s = max(abs(z) - c + r, 0); return hypot(p, q, s) + min(max(abs(x) - a + r, abs(y) - b + r, abs(z) - c + r), 0) - r; };
const caps = (x, y, z, l, r) => hypot(max(abs(x) - l, 0), y, z) - r; // along x
const ell = (x, y, z, a, b, c) => { const k = hypot(x / a, y / b, z / c); return (k - 1) * min(a, b, c); };
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
/** A slab with bread's rounded-square outline. */
const slab = (x, y, z, w, h, r, corner) => { const q = hypot(max(abs(x) - w + corner, 0), max(abs(z) - w + corner, 0)) - corner; const d2 = abs(y - h / 2) - h / 2; const a = q + r, b = d2 + r; return min(max(a, b), 0) + hypot(max(a, 0), max(b, 0)) - r; };

/** Dark to light. */
export const RAMP = {
  crust: ['#7c3d1c', '#a85a24', '#cf8136', '#e8a552', '#f8cd84'],
  crumb: ['#c08a4c', '#e0b473', '#f3d49b', '#fbe7bd', '#fff6dc'],
  seed: ['#c9a66a', '#e6cb94', '#f6e6bf', '#fff6dd', '#fffdf2'],
  steak: ['#3c1a18', '#5a2a22', '#7c4030', '#a05f43', '#c78a63'],
  patty: ['#341713', '#4f241b', '#6d3726', '#8d5236', '#ad7550'],
  cheese: ['#c2700e', '#e8930f', '#ffb81f', '#ffd24a', '#ffec96'],
  fry: ['#b36a14', '#dc9522', '#f7bd3c', '#ffd968', '#fff0ab'],
  crispy: ['#6d3210', '#99501a', '#c57527', '#e39b41', '#f7c677'],
  mozz: ['#c9b48e', '#e8d9b8', '#f8f0da', '#fffaf0', '#ffffff'],
  white: ['#b9b3cc', '#d8d4e2', '#f0eef4', '#fdfcfd', '#ffffff'],
  yolk: ['#c9650a', '#ee8a0f', '#ffab1c', '#ffc94a', '#fff0b0'],
  leaf: ['#235c2a', '#3a8436', '#5cab3f', '#8bcf52', '#c6ee86'],
  tomato: ['#7d1424', '#ad1f2b', '#d93a34', '#f0634b', '#ff9b7c'],
  flesh: ['#a83030', '#d2503f', '#ec7a5e', '#f9a283', '#ffd0b4'],
  grease: ['#a37a12', '#d3b02a', '#f0d94a', '#fdf08a', '#fffde2'],
  steel: ['#2a3157', '#4b5684', '#7d8ab5', '#b4bfdd', '#e8eefc'],
};

const fries = Array.from({ length: 9 }, (_, i) => ({ z: -19 + i * 4.75, a: (hash(i, 3, 1) - 0.5) * 0.22, s: (hash(i, 5, 2) - 0.5) * 5, y: 2.6 }))
  .concat(Array.from({ length: 7 }, (_, i) => ({ z: -16.5 + i * 5.5, a: (hash(i, 7, 3) - 0.5) * 0.7, s: (hash(i, 9, 4) - 0.5) * 7, y: 6.6 })));
const nearest = (list) => { let best = [1e9, 0]; for (let i = 0; i < list.length; i++) if (list[i] < best[0]) best = [list[i], i]; return best; };

/** h: how much taller the sandwich gets. d: distance. m: [ramp, lighter or darker by so many steps]. */
export const FOOD = {
  bottom: { h: 11, d: (x, y, z) => slab(x, y, z, 22, 11, 4.5, 9), m: (x, y, z) => (y > 10.1 ? ['crumb', noise(x * 0.7, 0, z * 0.7) * 0.9 - 0.2] : y > 8.2 ? ['crumb', -0.6] : ['crust', noise(x * 0.25, y * 0.4, z * 0.25) * 0.7 - 0.2]) },
  top: {
    h: 21,
    d: (x, y, z) => { const q = (abs(x / 22.5) ** 2.7 + abs(z / 22.5) ** 2.7) ** (1 / 2.7); const roof = 20 * sqrt(max(0, 1 - min(q, 1) ** 2.4)); let d = max((q - 1) * 20, y - max(roof, 3), -y) * 0.6; for (const [a, b] of SEEDS) { const r = 20 * sqrt(max(0, 1 - hypot(a, b) ** 2.4)); d = min(d, ell(x - a * 22, y - r - 0.1, z - b * 22, 2, 1, 1.3)); } return d; },
    m: (x, y, z) => { for (const [a, b] of SEEDS) { const r = 20 * sqrt(max(0, 1 - hypot(a, b) ** 2.4)); if (ell(x - a * 22, y - r - 0.1, z - b * 22, 2, 1, 1.3) < 0.15) return ['seed', 0.5]; } return y < 1.6 ? ['crumb', -0.5] : ['crust', y / 24 + noise(x * 0.2, y * 0.3, z * 0.2) * 0.5 - 0.2]; },
  },
  steak: {
    h: 9,
    d: (x, y, z) => { const n = noise(x * 0.22 + 4, y * 0.3, z * 0.3) * 5 + noise(x * 0.6, y * 0.9, z * 0.6) * 1.6; const w = 4.4 + sin(x * 0.5 + z * 0.22) * 1.2; return (slab(x, y, z, 23.5 - n * 0.55, w + 4.2 - n * 0.35, 3, 9)) * 0.7; },
    m: (x, y, z) => ['steak', noise(x * 0.5, y * 0.8, z * 0.25) * 2 - 0.9],
  },
  cheese: {
    h: 4,
    d: (x, y, z) => { const a = (x + z) * 0.7071, b = (x - z) * 0.7071; const out = max(abs(x), abs(z)); const sag = max(0, out - 19.5) ** 1.2 * 0.62; const edge = noise(x * 0.3, 1, z * 0.3) * 0.6; return rbox(a, y + sag - 2, b, 20.6 - edge, 1.9, 20.6 - edge, 1.5) * 0.6; },
    m: (x, y) => ['cheese', y < 0 ? -0.2 : 0.2],
  },
  fries: {
    h: 9,
    d: (x, y, z) => nearest(fries.map((f) => { const c = cos(f.a), s = sin(f.a), dz = z - f.z; const u = (x - f.s) * c + dz * s, v = -(x - f.s) * s + dz * c; return rbox(u, y - f.y, v, 20.5, 2.25, 2.2, 0.5); }))[0],
    m: (x, y, z) => { const [, i] = nearest(fries.map((f) => { const c = cos(f.a), s = sin(f.a), dz = z - f.z; return rbox((x - f.s) * c + dz * s, y - f.y, -(x - f.s) * s + dz * c, 20.5, 2.25, 2.2, 0.5); })); return ['fry', (i % 3) * 0.35 - 0.3 - (abs(x) > 17 ? 0.6 : 0)]; },
  },
  sticks: {
    h: 10,
    d: (x, y, z) => { const r = 4.75 + noise(x * 0.9, y * 0.9, z * 0.9) * 0.55; return nearest([-17, -5.7, 5.7, 17].map((c, i) => caps(z - (i % 2 ? 1 : -1), y - 5, x - c, 16.5, r)))[0] * 0.8; },
    m: (x, y, z) => (z > 18.8 && hypot(((x + 22.7) % 11.35) - 5.7, y - 4.8) < 3 ? ['mozz', 0.2] : ['crispy', noise(x * 1.1, y * 1.1, z * 1.1) * 1.8 - 0.8]),
  },
  egg: {
    h: 7,
    d: (x, y, z) => { const a = atan2(z, x); const r = 21.5 + sin(a * 3 + 1) * 1.6 + sin(a * 5) * 1.1; const q = hypot(x, z); return min(max(q - r, abs(y - 1.6 - max(0, 14 - q) * 0.08) - 1.7) - 0.4, ell(x + 1, y - 2.6, z - 1, 10, 6.2, 10)) * 0.8; },
    m: (x, y, z) => (ell(x + 1, y - 2.6, z - 1, 10, 6.2, 10) < 0.3 ? ['yolk', 0.1] : ['white', hypot(x, z) > 20 ? -0.9 : 0.1]),
  },
  chicken: {
    h: 11,
    d: (x, y, z) => { const n = noise(x * 0.55, y * 0.55, z * 0.55) * 2 + noise(x * 1.3, y * 1.3, z * 1.3) * 0.7; return nearest([[-14.5, 0.05], [0, -0.08], [14.5, 0.1]].map(([c, t]) => caps(z + 1, (y - 5.4) * 1.18, x - c - z * t, 14.5, 7 - n * 0.75)))[0] * 0.7; },
    m: (x, y, z) => ['crispy', noise(x * 0.8, y * 0.8, z * 0.8) * 2.6 - 1.2],
  },
  lettuce: {
    h: 5,
    d: (x, y, z) => { const a = atan2(z, x), q = max(hypot(x, z) * 0.93, max(abs(x), abs(z)) * 0.99); const e = max(0, (q - 11) / 12); const wave = (sin(a * 11) + sin(a * 7 + 2) * 0.6) * 1.8 * e; return (max(q - 23.5 - sin(a * 17) * 0.8, abs(y - 2.4 - wave) - 1.25)) * 0.5; },
    m: (x, y, z) => { const a = atan2(z, x), q = hypot(x, z); return ['leaf', (abs(sin(a * 5)) < 0.12 ? 0.9 : 0) + (q > 21 ? 0.7 : 0) + noise(x * 0.4, y, z * 0.4) - 0.6]; },
  },
  tomato: {
    h: 5,
    d: (x, y, z) => nearest([[-10.5, -10.5], [10.5, -10.5], [-10.5, 10.5], [10.5, 10.5]].map(([a, b], i) => { const q = hypot(x - a, z - b); const p = max(q - 11.6, abs(y - 2.3 - (i % 2) * 0.3) - 2.2) + 0.6; return hypot(max(p, 0), 0) + min(p, 0) - 0.6; }))[0],
    m: (x, y, z) => { const a = x < 0 ? -10.5 : 10.5, b = z < 0 ? -10.5 : 10.5, q = hypot(x - a, z - b), t = atan2(z - b, x - a); if (q > 9.6 || y < 4) return ['tomato', 0.1]; return q > 3 && q < 8.2 && abs(sin(t * 3)) > 0.35 ? (noise(x, 0, z) > 0.62 ? ['cheese', 0.8] : ['tomato', 0.6]) : ['flesh', 0.4]; },
  },
  /** What is not eaten: thrown grease, the iron, and the board it all stands on. */
  grease: {
    h: 0,
    d: (x, y, z) => { const a = atan2(z, x), q = (abs(x) ** 4 + abs(z) ** 4) ** 0.25; const r = 21 + sin(a * 5 + 1) * 1; const drip = nearest(DRIPS.map(([u, v, l]) => { const yy = max(-l, min(0.6, y)); return hypot(x - u, y - yy, z - v) - 1.9 - max(0, 1.5 - abs(y + l)) * 0.5; }))[0]; return smin(max(q - r, abs(y - 0.9) - 1.3), drip, 4.5) * 0.7; },
    m: () => ['grease', 1.15],
  },
  glob: { h: 0, d: (x, y, z) => smin(hypot(x, y, z) - 6.5, hypot(x + 8, y + 3, z) - 3.2, 5), m: () => ['grease', 0.8] },
  iron: { h: 0, d: (x, y, z) => min(slab(x, y, z, 25, 6, 1.5, 6), rbox(x, y - 14, z, 14, 2.4, 2.4, 2), rbox(abs(x) - 11, y - 9, z, 1.6, 5, 1.6, 0.8)), m: (x, y) => (y > 11.4 ? ['patty', 0.3] : ['steel', 0.1]) },
  board: { h: 0, d: (x, y, z) => min(slab(x, y + 5, z, 30, 5, 1.4, 5), 99), m: (x, y, z) => ['steel', y > -0.6 && max(abs(x), abs(z)) < 27 ? 0.2 : -0.3] },
  /** A whole cheeseburger: the giant. */
  burger: {
    h: 24,
    d: (x, y, z) => { const n = noise(x * 0.5, y * 0.5, z * 0.5) * 1.4; const p = (b) => slab(x, y - b, z, 23.5 - n, 9.5, 4, 14) * 0.8; const sag = max(0, max(abs(x), abs(z)) - 19.5) ** 1.2 * 0.62; const c = (b) => rbox((x + z) * 0.7071, y + sag - b, (x - z) * 0.7071, 21, 1.6, 21, 1.3) * 0.6; return min(p(0), p(11), c(10.4), c(21.6)); },
    m: (x, y, z) => { const sag = max(0, max(abs(x), abs(z)) - 19.5) ** 1.2 * 0.62; const c = (b) => rbox((x + z) * 0.7071, y + sag - b, (x - z) * 0.7071, 21, 1.6, 21, 1.3) * 0.6; return min(c(10.4), c(21.6)) < 0.25 ? ['cheese', 0.1] : ['patty', noise(x * 0.7, y * 0.7, z * 0.7) * 2 - 0.8]; },
  },
};
const DRIPS = [[-15, 20.5, 4], [-8, 21, 7], [2, 21, 3], [11, 20.5, 6], [18, 19.5, 3], [21, 8, 5], [21, -4, 3], [20.5, -14, 6], [-21, 10, 5], [-21, -6, 3]];
const SEEDS = [[0, 0], [-0.32, 0.22], [0.3, 0.3], [0.05, -0.38], [-0.45, -0.25], [0.5, -0.12], [-0.12, 0.55], [0.32, 0.68], [-0.6, 0.45], [0.66, 0.42], [-0.25, 0.82], [-0.72, 0.05], [0.75, 0.08], [0.02, 0.28], [0.42, -0.55]].filter(([a, b]) => hypot(a, b) < 0.93);

/** The picked prizes' own things. The giant burger is wider than the bread, a floor to build on, and a cook's glove leans on the iron. */
const WIDE = 1.36, seg = (x, y, z, a, b, r) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], p = [x - a[0], y - a[1], z - a[2]], t = max(0, min(1, (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2))); return hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - r; };
const palm = (x, y, z) => { const u = (x - z) * 0.7071, w = (x + z) * 0.7071; let d = ell(u, y - 23, w + 2, 12.5, 8.5, 9); for (const [i, t] of [[-10, 3], [-3.4, 6], [3.4, 6], [10, 3]]) { d = smin(d, seg(u, y, w, [i * 0.9, 21, 4], [i * 1.25, 12, t + 6], 3.6), 2.2); d = smin(d, seg(u, y, w, [i * 1.25, 12, t + 6], [i * 1.1, 3.5, t + 3], 3.3), 1.6); } return d; };
const cuff = (x, y, z) => max(hypot((x - z) * 0.7071, ((x + z) * 0.7071 + 3) * 1.1) - 9.2, abs(y - 35) - 4.6) * 0.8;
export const MORE = {
  burger: { h: 24, d: (x, y, z) => FOOD.burger.d(x / WIDE, y, z / WIDE), m: (x, y, z) => FOOD.burger.m(x / WIDE, y, z / WIDE) },
  glove: { h: 0, d: (x, y, z) => min(palm(x, y, z), cuff(x, y, z)) * 0.8, m: (x, y, z) => (cuff(x, y, z) < 0.3 ? ['tomato', abs(y - 35) < 1.4 ? 1.6 : 0] : ['white', 0.1]) },
};

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const TONE = Object.fromEntries(Object.entries(RAMP).map(([k, v]) => [k, v.map(hex)]));
export function normal(d, x, y, z) {
  const e = 0.5, a = d(x + e, y, z) - d(x - e, y, z), b = d(x, y + e, z) - d(x, y - e, z), c = d(x, y, z + e) - d(x, y, z - e), l = hypot(a, b, c) || 1;
  return [a / l, b / l, c / l];
}
