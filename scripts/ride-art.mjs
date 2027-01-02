// Afterclass — draws the bus ride to a player's room (docs/FRONTEND.md, "The bus"): the red campus bus
// seen close from the kerb, by day, at sunset and at night. A solid model is marched pixel by pixel and
// painted in flat steps with ink edges, in the palette of the campus drawings. Metres: x runs along the
// bus (its nose is 0), y toward the kerb the viewer stands on, z up. The shape and colors come from what
// the real buses look like; the lettering on the side is ours, and the sign is left dark because the page
// lights it (apps/web/src/platform/ride-scene.tsx).
//
//   node scripts/ride-art.mjs            draws all of them into apps/web/src/platform/ride (about two minutes)
//   node scripts/ride-art.mjs night      draws one sky
//   node scripts/ride-art.mjs stop       draws the street first run opens on into platform/first (docs/FRONTEND.md §9b):
//                                        the day's, with the bumps along the kerb in brick, as most campus stops have them
//
// Each sky is a street with nobody on it, and the bus twice: driving right, seen from its door side, and
// driving left, seen from its street side. A bus is saved as the pixels it changes, so its shadow, its lamps and its
// reflection in the wet road drive along with it. The street is drawn once: driving left it is mirrored.
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
const OUT = path.join(path.dirname(HERE), '..', 'apps', 'web', 'src', 'platform', 'ride');
/** The iPhone app carries the phone's drawings itself, the very same files (docs/IOS.md §1c). */
const IOS = path.join(path.dirname(HERE), '..', 'apps', 'ios', 'Afterclass', 'Ride');
const SIZES = { phone: [440, 956, 390], wide: [960, 600, 430] };
const SKIES = ['day', 'dusk', 'night'];

if (!process.env.RIDE_ART) {
  for (const folder of [OUT, IOS]) mkdirSync(folder, { recursive: true });
  const stop = process.argv[2] === 'stop';
  const jobs = stop ? Object.keys(SIZES).map((size) => ({ sky: 'day', size, stop })) : SKIES.filter((s) => !process.argv[2] || s === process.argv[2]).flatMap((sky) => Object.keys(SIZES).map((size) => ({ sky, size })));
  const next = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      await new Promise((done, fail) => execFile(process.execPath, [HERE], { env: { ...process.env, RIDE_ART: JSON.stringify(job) } }, (err, said) => (err ? fail(err) : done(process.stdout.write(said)))));
    }
  };
  await Promise.all(cpus().map(next));
  process.exit(0);
}

const { sky: light, size, stop } = JSON.parse(process.env.RIDE_ART);
const [W, H, foc] = SIZES[size];
const dusk = light === 'dusk';
const night = light !== 'day'; // the lamps and rooms are lit from sunset on
let LEFT = false;
let EMPTY = false;
/** A steady scatter: the same cell always answers the same number. */
const hash = (a, b = 0, c = 0) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return (h ^ (h >>> 16)) >>> 0;
};
const { abs, max, min, hypot, floor, sqrt, PI } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, b) => [a[0] * b[0] / 255, a[1] * b[1] / 255, a[2] * b[2] / 255];
const INK = hex('#0b0d1c');
// 5 by 7 letters for the lamps and the lettering
const F = { A: '01110100011000111111100011000110001', F: '11111100001000011110100001000010000', T: '11111001000010000100001000010000100', E: '11111100001000011110100001000011111', R: '11110100011000111110101001001010001', C: '01111100001000010000100001000001111', L: '10000100001000010000100001000011111', S: '01111100001000001110000010000111110' };
const dot = (text, cx, cy) => { if (cy < 0 || cy > 6 || cx < 0) return false; const i = floor(cx / 6), u = cx - i * 6; if (u > 4 || i >= text.length) return false; return F[text[i]]?.[cy * 5 + u] === '1'; };

// ---- the solids ----
const rbox = (x, y, z, hx, hy, hz, r) => { const a = abs(x) - hx + r, b = abs(y) - hy + r, c = abs(z) - hz + r; return hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - r; };
const caps = (p, a, b, r) => { const pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], h = clamp((pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2), 0, 1); return hypot(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h) - r; };
const AX = [-2.75, -9.35], L = 12.2, HW = 1.3;
const nose = (y, z) => { const a = abs(y) / HW; return -0.09 * a * a - 0.2 * a ** 9 - (z > 1.2 ? 0.11 * (z - 1.2) + 0.12 * max(0, z - 2.3) ** 2 : 0); };
const O = { body: 1, hump: 2, wheel: 3, bump: 4, mirror: 5, rack: 6, arch: 7, ground: 8, kerb: 9, pole: 10, flag: 11, wall: 12, tree: 13, trunk: 14, lamp: 15, bulb: 16, sky: 17, hedge: 18, wiper: 19, trim: 20 };
function busSdf(x, y, z) {
  if (EMPTY) return [1e9, 0];
  // cheap bound
  const far = rbox(x + L / 2, y, z - 1.7, L / 2 + 1.1, 1.9, 1.8, 0.1); if (far > 1.2) return [far, 0];
  let body = max(rbox(x + L / 2, y, z - 1.66, L / 2, HW, 1.34, 0.16), (x - nose(y, z)) * 0.52);
  let o = O.body, d = body;
  for (const ax of AX) { const c = max(hypot(x - ax, z - 0.5) - 0.64, HW - 0.42 - abs(y)); if (-c > d) { d = -c; o = O.arch; } }
  const add = (v, id) => { if (v < d) { d = v; o = id; } };
  add(rbox(x + 7.6, y, z - 3.08, 2.7, 0.98, 0.2, 0.12), O.hump);
  add(rbox(x + 1.55, y, z - 3.0, 0.5, 0.42, 0.09, 0.05), O.hump);
  for (const ax of AX) for (const s of [-1, 1]) { const r = hypot(x - ax, z - 0.5), yy = y * s - (HW - 0.17); add(max(r - 0.5, abs(yy) - 0.15) - 0.02, O.wheel); }
  add(max(rbox(x + 0.25, y, z - 0.5, 0.42, HW + 0.02, 0.15, 0.06), x - nose(y, 0.5) - 0.12), O.bump);
  for (const s of [-1, 1]) { add(caps([x, y, z], [-0.42, s * 1.12, 2.86], [0.18, s * 1.5, 2.74], 0.035), O.mirror); add(rbox(x - 0.18, y - s * 1.53, z - 2.36, 0.07, 0.13, 0.29, 0.06), O.mirror); }
  for (const s of [-1, 1]) add(caps([x, y, z], [nose(s * 0.42, 1.36) + 0.03, s * 0.42, 1.34], [nose(s * 0.2, 2.2) + 0.03, s * 0.2, 2.2], 0.017), O.wiper);
  // the bike rack, folded up against the nose
  for (const s of [-1, 1]) { add(caps([x, y, z], [0.1, s * 0.5, 0.62], [0.16, s * 0.5, 1.1], 0.022), O.rack); add(caps([x, y, z], [0.16, s * 0.18, 0.66], [0.2, s * 0.18, 1.02], 0.018), O.rack); }
  add(caps([x, y, z], [0.16, -0.5, 1.1], [0.16, 0.5, 1.1], 0.022), O.rack); add(caps([x, y, z], [0.16, -0.62, 0.68], [0.16, 0.62, 0.68], 0.022), O.rack);
  return [d, o];
}
const ROADY = 1.75; // the kerb line
const TREES = [[-4.6, -11.6, 7.4, 3], [-13, -12, 7.8, 3.2], [9.5, -13, 5.6, 2.6], [-23, -12, 7.6, 3], [19, -13, 5.8, 2.9]];
const LAMPS = [[2.9, -9.2], [-8.6, -9.2], [-19, -9.2]], LH = 5.2;
function world(x, y, z) {
  let [d, o] = busSdf(x, y, z);
  const add = (v, id) => { if (v < d) { d = v; o = id; } };
  add(z - (y > ROADY || y < -8.4 ? 0.16 : 0), y > ROADY || y < -8.4 ? O.kerb : O.ground);
  if (y < -8) {
    add(y + 17 - (z > 12.2 ? 0.25 : 0) > -9 ? max(-(-(y + 17)), z - 12.6) : 9, O.wall);
    for (const [tx, ty, tz, r] of TREES) {
      const q = hypot(x - tx, y - ty, (z - tz) * 1.15); if (q > r + 1.4) { add(q - r - 1, O.tree); continue; }
      let t = q - r * 0.8; for (let i = 0; i < 7; i++) { const a = i * 0.9 + tx, b = ((i * 37 + abs(tx) * 13) % 10) / 10; t = min(t, hypot(x - tx - Math.cos(a) * r * 0.62, y - ty - Math.sin(a) * r * 0.5, z - tz - (b - 0.35) * r * 0.75) - r * 0.5); }
      add(t * 0.9, O.tree); add(max(hypot(x - tx, y - ty) - 0.17, z - tz), O.trunk);
    }
    for (const [lx, ly] of LAMPS) { add(max(hypot(x - lx, y - ly) - 0.06, z - LH + 0.25), O.lamp); add(rbox(x - lx, y - ly, z - LH, 0.17, 0.17, 0.24, 0.03), O.bulb); add(rbox(x - lx, y - ly, z - LH - 0.29, 0.26, 0.26, 0.06, 0.03), O.lamp); }
    add(rbox((((x % 1.3) + 1.95) % 1.3) - 0.65, y + 15.6, z - 0.5, 0.75, 0.7, 0.62, 0.45) * 0.9, O.hedge);
  } else add(max(-8 - y, 0) + (y + 8) * 0.98 + 0.05 > 0 ? (y + 8) + 0.05 : 9, 0);
  return [d, o];
}
function trace(ro, rd, tmax = 90) {
  let t = 0.02;
  for (let i = 0; i < 260; i++) {
    const x = ro[0] + rd[0] * t, y = ro[1] + rd[1] * t, z = ro[2] + rd[2] * t, [d, o] = world(x, y, z);
    if (d < 0.0012 * (1 + t * 0.3)) { if (o === 0) { t += 0.05; continue; } return { t, o, x, y, z }; }
    t += max(d * 0.92, 0.002); if (t > tmax || z > 30) break;
  }
  return null;
}
const nrm = (x, y, z) => { const e = 0.004, f = (a, b, c) => world(a, b, c)[0]; const n = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)], l = hypot(...n) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };

// ---- paint ----
const P = dusk ? { sun: [0.62, 0.55, 0.42], steps: [[92, 74, 138], [148, 112, 158], [236, 170, 150], [255, 214, 170]], skyA: hex('#3a3f8f'), skyB: hex('#ff9a6b'), road: '#565672', walk: '#c9b6b4' } : night
  ? { sun: [0.42, 0.62, 0.66], steps: [[84, 92, 168], [128, 136, 206], [178, 184, 234], [226, 228, 250]], skyA: hex('#090d2b'), skyB: hex('#27306f'), road: '#4a4c66', walk: '#a7a9c9' }
  : { sun: [0.35, 0.6, 0.72], steps: [[128, 126, 176], [178, 174, 206], [226, 222, 230], [255, 252, 244]], skyA: hex('#3fa4ee'), skyB: hex('#a8defa'), road: '#5d6070', walk: '#d9d0bf' };
{ const l = hypot(...P.sun); P.sun = P.sun.map((v) => v / l); }
const C = Object.fromEntries(Object.entries({ red: '#d8203a', red2: '#b3152f', red3: '#ef4552', white: '#f4f1e8', white2: '#d9d5cc', black: '#1c1d2b', black2: '#2b2d40', rubber: '#23232f', hub: '#c9cbd8', hub2: '#8d90a6', amber: '#ffb52e', warm: '#ffdf9a', glass: '#5d86ad', glass2: '#86b5d6', steel: '#5a5d72', yellow: '#ffd635', brick: '#a8432f', brick2: '#bd5640', brick3: '#8d3527', stone: '#e6dcc4', leaf: '#2f8a4c', leaf2: '#3fa45a', leaf3: '#226b3e', trunk: '#54352a', plate: '#f5e6a0' }).map(([k, v]) => [k, hex(v)]));
const wall = (x, z) => { // a hall across the street: brick, stone bands, lit rooms
  const f = floor((z - 0.8) / 3), zz = (z - 0.8) - f * 3, u = ((x % 2.6) + 2.6) % 2.6, c = floor(x / 2.6);
  if (z < 0.9 || z > 11.9) return [C.stone, 0]; if (zz < 0.14) return [C.stone, 0];
  if (u > 0.65 && u < 1.95 && zz > 0.75 && zz < 2.55) {
    if (zz < 0.88 || zz > 2.43) return [C.stone, 0]; if (u < 0.75 || u > 1.85 || abs(u - 1.3) < 0.05 || abs(zz - 1.7) < 0.05) return [C.white2, 0];
    const h = hash(c, f, 3) % 10; if (night && h < 5) { const cur = u < 0.95 || u > 1.65; return [cur ? hex(h < 2 ? '#e8894a' : '#f1b75c') : zz < 1.5 && hash(c, f, 8) % 3 === 0 && abs(u - 1.45) < 0.16 ? hex('#6b3a3c') : hex(h < 2 ? '#ffb765' : '#ffe08c'), 1]; }
    return [night ? hex('#1b2350') : (u + zz) % 1 < 0.2 ? C.glass2 : C.glass, night ? 1 : 0];
  }
  const row = floor(z / 0.16), b = hash(floor((x + (row % 2) * 0.22) / 0.44), row) % 9; return [b < 2 ? C.brick2 : b < 4 ? C.brick3 : C.brick, 0];
};
const PEOPLE = [ // seat x, seat side, hair, skin, shirt, long hair
  [-2.55, 0.82, '#5b3524', '#e8b08a', '#51e9f4', 1], [-3.75, 0.8, '#20202c', '#c98a5f', '#ffd635', 0], [-4.75, 0.8, '#e2b04a', '#f3c9a5', '#ff7fb0', 1], [-5.7, 0.35, '#20202c', '#8d5a3c', '#7be07b', 0], [-8.2, 0.8, '#a8472b', '#f3c9a5', '#7d8bff', 1], [-9.4, 0.8, '#2b2b38', '#d99b6c', '#f4f1e8', 0], [-10.4, 0.8, '#5b3524', '#e8b08a', '#ff5c5c', 0],
];
/** What is seen through a window: the lit cabin, its seats, rails and riders. */
function cabin(p, rd) {
  let best = 1e9, col = null; const hit = (t, c) => { if (t > 0.01 && t < best) { best = t; col = c; } };
  const at = (t) => [p[0] + rd[0] * t, p[1] + rd[1] * t, p[2] + rd[2] * t];
  const plane = (k, v, fn) => { if (abs(rd[k]) > 1e-6) { const t = (v - p[k]) / rd[k]; if (t > 0.01) { const q = at(t), c = fn(q); if (c) hit(t, c); } } };
  const lit = (c) => mul(c, night ? [255, 236, 200] : [150, 156, 176]);
  plane(2, 2.62, (q) => (abs(abs(q[1]) - 0.62) < 0.09 ? (night ? hex('#fffbe0') : hex('#c9ccd8')) : lit(hex('#d9cdb4'))));
  plane(1, LEFT ? 1.2 : -1.2, (q) => { const u = ((q[0] % 1.45) + 1.45) % 1.45; return q[2] > 1.3 && q[2] < 2.45 && u > 0.1 ? (night ? hex('#2a2f63') : hex('#a9cfe6')) : lit(hex('#c9b99a')); });
  plane(2, 0.4, () => lit(hex('#6b5f66'))); plane(0, -11.6, () => lit(hex('#b8a88c')));
  const s = LEFT ? -1 : 1, sph = (cx, cy, cz, r, fn) => { const o = [p[0] - cx, p[1] - cy, p[2] - cz], b = o[0] * rd[0] + o[1] * rd[1] + o[2] * rd[2], c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - r * r, D = b * b - c; if (D < 0) return; const t = -b - sqrt(D); if (t > 0.01) { const q = at(t); hit(t, fn(q[0] - cx, q[1] - cy, q[2] - cz, sqrt(D) / r)); } };
  for (let i = 0; i < 10; i++) { const sx = -3.3 - i * 0.85; if (sx < -11) break; plane(0, sx - 0.3, (q) => (abs(q[1]) > 0.35 && abs(q[1]) < 1.15 && q[2] > 0.8 && q[2] < 1.62 ? lit(q[2] > 1.55 ? hex('#3a3f7a') : hex('#4b55a8')) : null)); }
  for (const px of [-2.2, -4.2, -6.6, -8.8]) for (const py of [-0.4, 0.4]) { const a = rd[0] ** 2 + rd[1] ** 2, b = (p[0] - px) * rd[0] + (p[1] - py) * rd[1], c = (p[0] - px) ** 2 + (p[1] - py) ** 2 - 0.0006, D = b * b - a * c; if (D > 0) hit((-b - sqrt(D)) / a, night ? C.amber : hex('#c79a3a')); }
  for (const [px, py, hair, skin, shirt, long] of PEOPLE) {
    const y = py * s, Z = py < 0.5 ? 1.98 : 1.72;
    sph(px, y, Z, 0.25, (dx, dy, dz, g) => { if (g < 0.32) return INK; const f = dx * 0.8 + dy * s * 0.6, e = dy * s * 0.8 - dx * 0.6; if (dz > 0.09 || f < 0.05) return lit(hex(hair)); if (abs(dz + 0.03) < 0.034 && abs(abs(e) - 0.085) < 0.03) return dz > -0.018 && e > 0 === abs(e) > 0.085 ? [255, 255, 255] : INK; if (abs(dz + 0.03 + 0.055) < 0.018 && abs(abs(e) - 0.14) < 0.03) return hex('#f08a86'); if (abs(dz + 0.1) < 0.015 && abs(e) < 0.03) return hex('#a5483f'); return lit(hex(skin)); });
    if (long) sph(px - 0.1, y, Z - 0.17, 0.17, () => lit(hex(hair)));
    sph(px, y, Z - 0.42, 0.26, (dx, dy, dz, g) => (g < 0.25 ? INK : lit(hex(shirt))));
  }
  // the driver, on the street side of the nose
  sph(-0.95, LEFT ? 0.62 : -0.62, 1.8, 0.23, (dx, dy, dz, g) => { if (g < 0.34) return INK; if (dz > 0.04) return lit(hex(dz < 0.09 && dx > 0 ? '#8d1226' : '#d8203a')); if (abs(dz + 0.03) < 0.03 && (abs(dy - 0.07) < 0.025 || abs(dy + 0.05) < 0.025) && dx > 0) return INK; return lit(hex('#c98a5f')); });
  sph(-0.98, LEFT ? 0.62 : -0.62, 1.34, 0.28, (dx, dy, dz, g) => (g < 0.2 ? INK : lit(hex('#39407c'))));
  return col ?? lit(hex('#8a7a70'));
}
const NAME = 'AFTERCLASS';
/** How much of this pixel a letter covers, so small lettering seen at an angle keeps its shape. */
function cover(h, rd, n, axis, on) { const c = max(0.12, abs(rd[0] * n[0] + rd[1] * n[1] + rd[2] * n[2])), fz = h.t / foc, fw = fz / c; let k = 0; for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) if (on((axis ? h.y : h.x) + ((i + 0.5) / 5 - 0.5) * fw, h.z + ((j + 0.5) / 3 - 0.5) * fz)) k++; return k / 15; }
function skin(h, n, rd) { // the bus's own surface: [colour, how lit it is by itself, gloss]
  const { x, y, z } = h, front = x > -0.75 && (abs(y) < 1.18 || n[0] > 0.7);
  const glass = (b, tilt) => { const inside = cabin([x - n[0] * 0.02, y - n[1] * 0.02, z], rd), g = ((tilt % 1.9) + 1.9) % 1.9; const sheen = g < 0.16 || (g > 0.26 && g < 0.33); return [sheen ? mix(inside, night ? [150, 170, 235] : [235, 246, 255], night ? 0.22 : 0.45) : mix(inside, night ? [40, 50, 120] : [90, 140, 180], night ? 0.06 : 0.42), 1]; };
  if (n[2] > 0.75 && z > 2.5) return [C.white, 0];
  if (front) {
    if (z > 2.46 && z < 2.92 && abs(y) < 1.13) {
      if (z < 2.5 || z > 2.88 || abs(y) > 1.1) return [C.black2, 0];
      return [hex('#17121a'), 1];
    }
    if (z >= 2.92) return [C.white, 0];
    if (z > 1.3 && abs(y) < 1.17) { if (abs(y) > 1.13 || z < 1.34) return [C.black, 0]; return glass(1, y * 0.9 + z * 0.8); }
    if (z > 1.3) return [C.white, 0];
    const mask = 0.66 + 0.5 * (abs(y) / 0.95) ** 1.6; if (abs(y) < 0.92 && z > mask) return [z - mask < 0.03 ? C.black2 : C.black, 0];
    for (const s of [-1, 1]) { const a = hypot(y - s * 0.71, z - 0.83), b = hypot(y - s * 0.93, z - 0.85), c = hypot(y - s * 0.93, z - 1.05); if (a < 0.085 || b < 0.085) return [night ? hex('#fffbe6') : a < 0.05 || b < 0.05 ? hex('#fbfdff') : hex('#b9c3d6'), night ? 2 : 1]; if (a < 0.112 || b < 0.112) return [C.steel, 0]; if (c < 0.045) return [C.amber, 1]; if (c < 0.062) return [C.red2, 0]; }
        return [C.red, 0];
  }
  if (n[0] < -0.6) return [C.white, 0];
  const s = LEFT ? -1 : 1;
  if (z > 2.62) return [z > 2.66 ? C.white : C.white2, 0];
  // doors, only on the kerb side
  if (!LEFT) for (const [a, b] of [[-1.92, -0.78], [-7.55, -6.35]]) if (x > a && x < b && z > 0.36) {
    const u = (x - a) / (b - a), m = abs(u - 0.5) * (b - a);
    if (x - a < 0.05 || b - x < 0.05 || z > 2.56 || m < 0.035 || z < 0.44) return [C.black, 0];
    const e = min(x - a - 0.05, b - x - 0.05, m - 0.035, z - 0.44, 2.56 - z); if (e < 0.045) return [C.steel, 0];
    if (abs(m - 0.13) < 0.018 && z > 0.95 && z < 1.65) return [C.yellow, 0];
    return glass(1, x + z * 0.8);
  }
  if (z > 1.36) {
    if (z < 1.4 || z > 2.58) return [C.black, 0];
    if (LEFT && x > -1.75 && x < -0.55) return x > -0.62 || x < -1.68 || z < 1.46 ? [C.black, 0] : glass(1, x + z * 0.8);
    if (x > -0.78 || x < -11.2) return [x > -0.72 ? C.white : C.black, 0];
    const u = (((x + 1.75) % 1.55) + 1.55) % 1.55; if (u < 0.07 || u > 1.48) return [C.black, 0]; if (abs(z - 2.18) < 0.022) return [C.black2, 0]; return glass(1, x + z * 0.8);
  }
  const pw = 0.0485, k = z > 0.6 && z < 1.24 && x > -6.35 && x < -3.4 ? cover(h, rd, n, 0, (xx, zz) => dot(NAME, LEFT ? floor((-3.45 - xx) / pw) : floor((xx + 6.32) / pw), floor((1.2 - zz) / 0.08))) : 0; if (k > 0.2) return [k > 0.5 ? C.white : mix(C.red, C.white, k), 0];
  if (z > 1.31) return [C.red3, 0]; if (z < 0.42) return [C.black2, 0]; if (z < 0.47) return [C.red2, 0];
  if (abs(((x + 0.6) % 1.55)) < 0.012 || abs(z - 0.62) < 0.008) return [C.red2, 0];
  if (n[1] * s > 0.5 && x < -10.9 && x > -11.02 && z > 1 && z < 1.12) return [C.amber, 1];
  return [C.red, 0];
}
const shadowAt = (h, n) => { const o = [h.x + n[0] * 0.03, h.y + n[1] * 0.03, h.z + n[2] * 0.03]; let t = 0.03; for (let i = 0; i < 60; i++) { const [d] = world(o[0] + P.sun[0] * t, o[1] + P.sun[1] * t, o[2] + P.sun[2] * t); if (d < 0.004) return true; t += max(d, 0.02); if (t > 16) break; } return false; };
const GLOW = LAMPS.map(([x, y]) => [x, y, LH]);
// towering summer clouds: heaps of round puffs, the lower ones in front
const PUFFS = []; for (const [cx, base, w, tall, sd] of [[22, 13, 15, 27, 1], [-14, 10, 15, 14, 2], [3, 8, 14, 8, 3]]) for (let i = 0; i < 46; i++) { const h = (hash(i, sd) % 1000) / 1000, a = (hash(i, sd, 7) % 1000) / 500 - 1; PUFFS.push([cx + a * w * (1 - h * 0.72), base + h * tall, 2.6 + (1 - h) * 3.6 + (hash(i, sd, 3) % 100) / 60]); }
function sky(rd, px, py) {
  const e = clamp(rd[2] * 1.35, 0, 1), bay = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5][(py & 3) * 4 + (px & 3)] / 16, q = clamp(floor((1 - e) * 7 + bay * 0.9) / 7, 0, 1); let c = mix(P.skyA, P.skyB, q * q);
  const fw = max(0.05, rd[0] * FW[0] + rd[1] * FW[1] + rd[2] * FW[2]), u = -(rd[0] * R[0] + rd[1] * R[1] + rd[2] * R[2]) / fw * 50, v = (rd[0] * U[0] + rd[1] * U[1] + rd[2] * U[2]) / fw * 50 - 4;
  if (night && !dusk) { const m = hypot(u + 11, v - 38.5); if (m < 4.2) return [hypot(u + 9.6, v - 37.4) < 0.9 || hypot(u + 12.5, v - 40.1) < 0.7 || hypot(u + 11.9, v - 36.8) < 0.5 ? hex('#ddd3ad') : hex('#fbf3cf'), 1]; if (m < 6) c = mix(c, [120, 124, 180], m < 5 ? 0.42 : 0.25); if (hash(px, py) % 260 === 0) c = hash(px, py, 5) % 4 ? hex('#aab4f5') : [255, 255, 255]; }
  let best = null; for (const [a, b, q] of PUFFS) { const x = u - a, y = v - b, d = hypot(x, y * 1.08) / q; if (d < 1 && (!best || b - q * 0.4 < best[3])) best = [x / q, y / q, d, b - q * 0.4]; }
  if (best) { const t = best[0] * 0.55 + best[1] * 0.85 + (bay - 0.5) * 0.12, T = dusk ? ['#8a5f9c', '#d98796', '#ffbf9b', '#ffe3bd'] : night ? ['#141a48', '#1c2460', '#29337a', '#3b4796'] : ['#a9cdea', '#cfe5f6', '#eef7fd', '#ffffff']; c = hex(T[t > 0.45 ? 3 : t > 0 ? 2 : t > -0.45 ? 1 : 0]); }
  return [c, 1];
}
function shade(h, rd, px, py, deep) {
  const n = nrm(h.x, h.y, h.z); let base, lit = 0, w = 0;
  const { x, y, z, o } = h;
  if (o === O.body) [base, lit] = skin(h, n, rd);
  else if (o === O.hump) base = n[2] > 0.6 ? C.white : abs(z - 3.08) < 0.05 && x < -5 ? C.steel : C.white2;
  else if (o === O.arch) base = hex('#12121c');
  else if (o === O.wheel) {
    const ax = abs(x - AX[0]) < 0.7 ? AX[0] : AX[1], dx = x - ax, dz = z - 0.5, r = hypot(dx, dz), a = Math.atan2(dz, dx), k = ((a / (2 * PI)) * 10 + 20) % 1;
    base = r > 0.33 ? (r > 0.47 ? C.rubber : abs(r - 0.41) < 0.012 ? C.black2 : hex('#1a1a25')) : r > 0.29 ? C.hub : r > 0.2 ? (k < 0.42 ? INK : C.hub2) : r > 0.12 ? (k < 0.4 ? C.hub : C.hub2) : r > 0.09 ? C.steel : C.hub;
  } else if (o === O.bump) { base = z > 0.6 ? C.steel : C.black2; if (abs(y - (LEFT ? -0.02 : 0.02)) < 0.17 && z > 0.42 && z < 0.58 && n[0] > 0.5) base = abs(z - 0.5) < 0.03 && floor(y / 0.035) % 2 ? hex('#4c4a5e') : C.plate; }
  else if (o === O.mirror || o === O.wiper) base = C.black; else if (o === O.rack) base = hex('#454860');
  else if (o === O.ground) {
    base = hex(P.road); const s = hash(floor(x / 0.09), floor(y / 0.09)) % 23; if (s === 0) base = mix(base, [255, 255, 255], 0.08); else if (s === 1) base = mix(base, INK, 0.16);
    if (abs(y + 3.35) < 0.07 || abs(y + 3.62) < 0.07) base = hex('#e8b83a'); if (y > -1.95 && y < -1.83) base = hex('#d8d6da'); if (y > -1.83) base = mix(hex('#9c3440'), base, s < 2 ? 0.5 : 0.18);
    w = night ? 1 : 0.4;
  } else if (o === O.kerb) {
    base = hex(P.walk);
    if (y > 0) { if (n[2] < 0.6) base = C.stone; else if (y < ROADY + 0.14) base = hex('#efe6d0'); else if (y < ROADY + 0.62) { base = hex(stop ? '#a8324a' : '#f0b92c'); const u = ((x % 0.14) + 0.14) % 0.14 - 0.07, v = (((y - ROADY) % 0.14) + 0.14) % 0.14 - 0.07, r = hypot(u, v); if (r < 0.045) base = u + v > 0 ? hex(stop ? '#d5566a' : '#ffdc6a') : hex(stop ? '#7c2038' : '#c98f1c'); } else { const row = floor(y / 0.22), b = hash(floor((x + (row % 2) * 0.22) / 0.44), row) % 7; const uu = (((x + (row % 2) * 0.22) % 0.44) + 0.44) % 0.44, vv = ((y % 0.22) + 0.22) % 0.22; base = uu < 0.025 || vv < 0.025 ? hex('#7d3a35') : b < 2 ? hex('#b8604f') : b < 4 ? hex('#9c4a3f') : hex('#aa5546'); } }
    else if (y < -13.6) { base = hash(floor(x / 0.12), floor(y / 0.12)) % 5 ? hex('#3d9450') : hex('#4fa860'); }
    w = y > 0 ? 0.22 : 0;
  } else if (o === O.wall) [base, lit] = wall(x, z);
  else if (o === O.tree || o === O.hedge) { const s = hash(floor(x / 0.17), floor(z / 0.13), floor(y / 0.2)) % 6; base = s < 2 ? C.leaf3 : s < 4 ? C.leaf : C.leaf2; }
  else if (o === O.trunk) base = C.trunk; else if (o === O.lamp) base = C.black2; else if (o === O.bulb) { base = night ? hex('#fff3c0') : hex('#f2ecd6'); lit = night ? 1 : 0; }
  if (lit) return { c: base, o, n, lit };
  const nl = n[0] * P.sun[0] + n[1] * P.sun[1] + n[2] * P.sun[2], sh = nl > 0 && shadowAt(h, n);
  let k = sh || nl <= 0.02 ? (n[2] < -0.3 ? 0 : 1) : nl < 0.45 ? 2 : 3; if (nl <= -0.35) k = 0;
  let c = mul(base, P.steps[k]);
  if (night) for (const g of GLOW) { const d = hypot(x - g[0], y - g[1], z - g[2]); if (d < 6) { const i = floor((1 - d / 6) * 4) / 4; c = mix(c, mul(base, [255, 214, 140]), i * 0.75); } }
  if (night) { // warm spill from the windows on the walk, and the headlamps on the road
    if (o === O.kerb && y > 0 && x < 0 && n[2] > 0.6) { const u = (((x + 1.75) % 1.55) + 1.55) % 1.55, i = clamp(1 - (y - ROADY) / 3.6, 0, 1); if (u > 0.12 && i > 0) c = mix(c, mul(base, [255, 224, 160]), floor(i * 4 + 0.6) / 4 * 0.62); }
    if ((o === O.ground || o === O.kerb) && x > 0.1 && n[2] > 0.6) for (const s of [-0.9, 0.9]) { const q = (x - 0.1), v = abs(y - s) / (0.28 + q * 0.33); if (v < 1 && q < 9) c = mix(c, mul(base, [255, 244, 205]), floor((1 - v) * (1 - q / 9) * 5 + 0.5) / 5 * 0.95); }
  }
  if (w && !deep) { // the road is wet: it gives back what stands on it, in broken rows
    const row = hash(floor(x / 0.05) >> 2, floor(y / 0.06), 4) % 10, dry = hash(floor(x / 1.3), floor(y / 0.9), 9) % 5 === 0;
    if (n[2] > 0.6) { const rr = [rd[0] + ((row % 3) - 1) * 0.012, rd[1], -rd[2]], q = trace([x, y, z + 0.02], rr, 60); let rc; if (q) rc = shade(q, rr, px, py, true).c; else rc = sky(rr, px, py)[0]; const lum = (rc[0] + rc[1] + rc[2]) / 765; c = mix(c, rc, (dry ? 0.12 : 0.34 + (night ? 0.22 : 0) * lum) * w * (row < 1 ? 0.4 : 1)); }
  }
  return { c, o, n, lit };
}
// ---- the camera ----
const cam = { eye: [2.66, 3.5, 1.3], at: [-1.66, 0.1, 2.0], f: 1.0 };
const sub = (a, b) => a.map((v, i) => v - b[i]), nz = (a) => { const l = hypot(...a); return a.map((v) => v / l); }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const FW = nz(sub(cam.at, cam.eye)), R = nz(cr(FW, [0, 0, 1])), U = cr(R, FW);
const SHADES = 26;
/** One picture, as RGBA. */
function draw() {
const col = new Float32Array(W * H * 3), id = new Int16Array(W * H), dep = new Float32Array(W * H), nx = new Float32Array(W * H * 3), em = new Uint8Array(W * H);
for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const sx = LEFT ? W - 1 - px : px, a = -(sx + 0.5 - W / 2) / foc, b = (H * 0.5 - py - 0.5) / foc, rd = nz([FW[0] + a * R[0] + b * U[0], FW[1] + a * R[1] + b * U[1], FW[2] + a * R[2] + b * U[2]]), p = py * W + px;
  const h = trace(cam.eye, rd); if (!h) { const [c] = sky(rd, sx, py); col.set(c, p * 3); id[p] = 0; dep[p] = 99; continue; }
  const s = shade(h, rd, sx, py); col.set(s.c, p * 3); id[p] = h.o; dep[p] = h.t; nx.set(s.n, p * 3); em[p] = s.lit;
}
// ink where one thing stands in front of another, and where a surface breaks away from itself
const rgba = new Uint8Array(W * H * 4);
for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const p = py * W + px; let c = [col[p * 3], col[p * 3 + 1], col[p * 3 + 2]], ink = 0;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = px + dx, y = py + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue; const q = y * W + x, dd = dep[q] - dep[p]; if (id[p] && dd > 0.25 + dep[p] * 0.03 && id[p] !== O.ground && id[p] !== O.kerb) ink = 1; else if (id[p] !== id[q] && id[p] < 8 && id[p] && dd > 0.02) ink = 1; }
  if (ink) c = id[p] === O.tree || id[p] === O.hedge || id[p] === O.wall ? mix(c, INK, 0.72) : INK;
  c = c.map((v) => clamp(Math.round(v / (255 / SHADES)) * (255 / SHADES), 0, 255));
  // lamp halos, in rings
  rgba.set([c[0], c[1], c[2], 255], p * 4);
}
if (night) { const halo = (pt, r, colr, s) => { const d = sub(pt, cam.eye), z = d[0] * FW[0] + d[1] * FW[1] + d[2] * FW[2]; if (z <= 0) return; const sx = W / 2 - (d[0] * R[0] + d[1] * R[1] + d[2] * R[2]) / z * foc, sy = H / 2 - (d[0] * U[0] + d[1] * U[1] + d[2] * U[2]) / z * foc, rr = r / z * foc; for (let y = max(0, floor(sy - rr)); y < min(H, sy + rr); y++) for (let x = max(0, floor(sx - rr)); x < min(W, sx + rr); x++) { const q = hypot(x - sx, y - sy) / rr; if (q >= 1) continue; const p = y * W + x; if (dep[p] < z - 0.4) continue; const i = (floor((1 - q) * 4) + 1) / 4 * s; for (let k = 0; k < 3; k++) rgba[p * 4 + k] = min(255, rgba[p * 4 + k] + colr[k] * i); } }; for (const g of GLOW) halo(g, 1.0, [120, 104, 50], 0.8); if (!EMPTY) for (const y of [-0.9, 0.9]) halo([nose(y, 0.85) + 0.05, y, 0.85], 0.3, [120, 112, 84], 0.45); }
  return { rgba, id };
}

const { default: sharp } = await import(createRequire(createRequire(new URL('../apps/web/package.json', import.meta.url)).resolve('next/package.json')).resolve('sharp'));
/** Few enough colors to be an indexed PNG, which is what makes a full-screen drawing a small file. */
const save = async (name, rgba) => {
  const { size: bytes } = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png({ palette: true, colours: 64, dither: 0, compressionLevel: 9, effort: 10 }).toFile(path.join(OUT, `${name}.png`));
  if (size === 'phone') copyFileSync(path.join(OUT, `${name}.png`), path.join(IOS, `ride-${name}.png`));
  console.log(`${name}.png ${Math.round(bytes / 1024)} KB`);
};
EMPTY = true;
const { rgba: street } = draw();
if (stop) {
  const first = [OUT, IOS].map((folder) => path.join(folder, '..', folder === OUT ? 'first' : 'First'));
  for (const folder of first) mkdirSync(folder, { recursive: true });
  const file = path.join(first[0], `stop-${size}.png`);
  await sharp(street, { raw: { width: W, height: H, channels: 4 } }).png({ palette: true, colours: 64, dither: 0, compressionLevel: 9, effort: 10 }).toFile(file);
  if (size === 'phone') copyFileSync(file, path.join(first[1], `first-stop-${size}.png`));
  process.exit(0);
}
await save(`${light}-${size}`, street);
EMPTY = false;
for (const side of ['right', 'left']) {
  LEFT = side === 'left';
  const { rgba: bus, id } = draw();
  for (let p = 0; p < W * H; p++) {
    const q = LEFT ? p - (p % W) + (W - 1 - (p % W)) : p;
    if (id[p] && id[p] < O.ground) continue; // the bus itself, whole
    // Round it, only what it changes on the road it drives on: a reflection on the kerb would leave with the bus.
    if (id[p] === O.kerb || (bus[p * 4] === street[q * 4] && bus[p * 4 + 1] === street[q * 4 + 1] && bus[p * 4 + 2] === street[q * 4 + 2])) bus.fill(0, p * 4, p * 4 + 4);
  }
  await save(`${light}-${size}-${side}`, bus);
}
