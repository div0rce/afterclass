// Afterclass — draws the places first run happens in (docs/FRONTEND.md §9b), in the look of the ride to a
// player's room (scripts/ride-art.mjs): a solid model marched pixel by pixel, painted in flat steps with ink edges.
// Metres: x runs to the right, y up, and z toward whoever is looking.
//
//   node scripts/start-art.mjs            draws all of it into apps/web/src/platform/first (about a minute)
//   node scripts/start-art.mjs cabin      draws one place
//
//   cabin    the inside of the bus at sunset: the bench everybody sits on, its windows left open
//   town     what goes by outside them, one length of street that joins up with itself
//   room     a dorm room at night, and each piece a new room is given, as the pixels it changes
//
// The people are not in any of it: they are the players' own characters, drawn by the page (first-people.ts).
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
const OUT = process.env.FIRST_OUT ?? path.join(path.dirname(HERE), '..', 'apps', 'web', 'src', 'platform', 'first');
/** The iPhone app carries the phone's drawings itself, the very same files (docs/IOS.md §1l). */
const IOS = process.env.FIRST_OUT ? null : path.join(path.dirname(HERE), '..', 'apps', 'ios', 'Afterclass', 'First');
const SIZES = { phone: [440, 956], wide: [960, 720] };
/** One metre where the people are, in pixels of the drawing: 50 of a character's cells at three pixels each. */
const METRE = 150;

if (!process.env.FIRST_ART) {
  for (const folder of [OUT, IOS]) if (folder) mkdirSync(folder, { recursive: true });
  const wanted = process.argv[2];
  const only = process.argv[3];
  const jobs = [{ place: 'town', size: 'phone' }, ...['cabin', 'room'].flatMap((place) => Object.keys(SIZES).map((size) => ({ place, size })))].filter((j) => (!wanted || j.place === wanted) && (!only || j.size === only));
  const next = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      await new Promise((done, fail) => execFile(process.execPath, [HERE], { env: { ...process.env, FIRST_ART: JSON.stringify(job) } }, (err, said) => (err ? fail(err) : done(process.stdout.write(said)))));
    }
  };
  await Promise.all(cpus().map(next));
  process.exit(0);
}

const { place, size } = JSON.parse(process.env.FIRST_ART);
const [W, H] = SIZES[size];
const { abs, max, min, hypot, floor, sin, cos } = Math;
/** A steady scatter: the same cell always answers the same number. */
const hash = (a, b = 0, c = 0) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return (h ^ (h >>> 16)) >>> 0;
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (v, by) => ((v % by) + by) % by;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, b) => [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
const unit = (a) => { const l = hypot(...a); return a.map((v) => v / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const INK = hex('#0b0d1c');
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x, y) => BAYER[(y & 3) * 4 + (x & 3)] / 16;

// ---- solids ----
const box = (x, y, z, hx, hy, hz, r = 0.02) => { const a = abs(x) - hx + r, b = abs(y) - hy + r, c = abs(z) - hz + r; return hypot(max(a, 0), max(b, 0), max(c, 0)) + min(max(a, b, c), 0) - r; };
const rod = (p, a, b, r) => { const pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], h = clamp(dot(pa, ba) / dot(ba, ba), 0, 1); return hypot(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h) - r; };
const ring = (x, y, z, R, r) => hypot(hypot(x, y) - R, z) - r;

/** The eighteen cells a poster is made of, each a pixel heart, a die, a crown and the like: games, and none in particular. */
const POSTERS = [
  { back: '#d8203a', ink: '#f4f1e8', rows: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'] },
  { back: '#2f6fd0', ink: '#f4f1e8', rows: ['#..#..#', '#######', '#######', '#######', '.#####.', '.#####.'] },
  { back: '#3f9a57', ink: '#f4f1e8', rows: ['.#...#.', '.#####.', '##.#.##', '#######', '#.###.#', '..#.#..'] },
  { back: '#f4f1e8', ink: '#d8203a', rows: ['...#...', '...##..', '######.', '#######', '######.', '...##..'] },
  { back: '#8a5fc7', ink: '#f4f1e8', rows: ['#.....#', '##...##', '.##.##.', '..###..', '.##.##.', '##...##'] },
];

// ---- a place: its solids, its paint, its light and its camera ----
const DUSK = [[92, 74, 138], [148, 112, 158], [236, 170, 150], [255, 214, 170]];
const NIGHT = [[84, 92, 168], [128, 136, 206], [200, 186, 214], [255, 232, 200]];

/** The bench: the top of its cushion, and the middle of each place on it. The third one is yours. */
const SEAT_Y = 0.5;
const SEATS = [-0.94, -0.32, 0.32, 0.94];
const PANE = { from: 0.96, to: 1.9, wide: 1.28, z: -0.46 };
/** Whether a point of the far wall is open to the street: between two frames, over the seats and under the rail. */
const open = (x, y) => y > PANE.from && y < PANE.to && abs(wrap(x, PANE.wide) - PANE.wide / 2) < PANE.wide / 2 - 0.05;

const cabin = {
  eye: [0.16, 1.3, 2.6],
  at: [0.03, 1.2, 0],
  steps: DUSK,
  sun: unit([-0.45, 0.62, 0.64]),
  solids(x, y, z) {
    let d = 1e9, o = 0;
    const add = (v, id) => { if (v < d) { d = v; o = id; } };
    add(y, 'floor');
    add(2.3 - y + (z > 0.2 && z < 1.1 ? 0.03 : 0), 'ceiling');
    // the wall, with its windows cut out
    const u = wrap(x, PANE.wide) - PANE.wide / 2;
    const hole = max(abs(u) - (PANE.wide / 2 - 0.05), abs(y - (PANE.from + PANE.to) / 2) - (PANE.to - PANE.from) / 2) - 0.0;
    add(max(z - PANE.z, -hole), 'wall');
    // the cove over them, leaning out, with the posters on it
    add((rod([0, y, z], [0, 2.02, -0.42], [0, 2.3, -0.16], 0.035)), 'cove');
    // the bench: a cushion and a back to each place
    const s = wrap(x, 0.62) - 0.31;
    add(box(s, y - SEAT_Y + 0.07, z + 0.06, 0.3, 0.07, 0.25, 0.05), 'cushion');
    add(box(s, y - 0.76, z + 0.34 + (y - 0.5) * 0.12, 0.3, 0.27, 0.05, 0.05), 'back');
    add(box(x, y - 0.2, z + 0.16, 99, 0.2, 0.18, 0.03), 'base');
    add(rod([0, y, z], [0, 1.045, -0.37], [0, 1.0451, -0.37], 0.018), 'rail');
    // a pole at each end of the four, and the rail the straps hang from
    for (const px of [-1.27, 1.27]) { add(rod([x, y, z], [px, 0, 0.42], [px, 2.3, 0.42], 0.024), 'pole'); }
    add(rod([0, y, z], [0, 2.1, 0.42], [0, 2.1001, 0.42], 0.018), 'pole');
    for (const px of [-2.2, -1.65, -0.74, 0.02, 0.78, 1.7, 2.25]) {
      const lean = sin(px * 9) * 0.03;
      add(box(x - px - lean * 0.5, y - 2.0, z - 0.42, 0.017, 0.11, 0.008, 0.004), 'strap');
      add(ring(x - px - lean, y - 1.815, z - 0.42, 0.072, 0.014), 'grip');
    }
    // a screen at each end of the bench
    for (const px of [-1.27, 1.27]) add(box(x - px, y - 0.72, z + 0.02, 0.018, 0.34, 0.36, 0.015), 'screen');
    return [d, o];
  },
  paint({ x, y, z, o, n }) {
    if (o === 'floor') {
      const s = hash(floor(x / 0.035), floor(z / 0.05)) % 31;
      return [s === 0 ? hex('#6b7096') : s < 2 ? hex('#444866') : hex('#4f5478'), 0];
    }
    if (o === 'ceiling') {
      if (abs(z - 0.65) < 0.41) return [wrap(x, 1.5) < 0.05 ? hex('#cfb9b0') : hex('#fff4d8'), 1];
      if (abs(z - 0.65) < 0.46) return [hex('#9a7f9a'), 1];
      // lit by its own lamps, so paler near them
      const far = floor((abs(z - 0.65) - 0.46) * 5) / 5;
      return [wrap(x, 0.75) < 0.02 ? hex('#a98aa6') : mix(hex('#f0cfc0'), hex('#a684ab'), clamp(far * 1.3, 0, 1)), 1];
    }
    if (o === 'cove') {
      const u = wrap(x + 0.26, 0.52), p = POSTERS[wrap(floor((x + 0.26) / 0.52), POSTERS.length)], v = (y - 2.035) / 0.235;
      if (u < 0.03 || u > 0.49 || v < 0.06 || v > 0.94) return [hex('#cfc8c4'), 0];
      const cx = floor((u - 0.26) / 0.032 + 3.5), cy = floor((0.9 - v) / 0.135);
      return [hex(p.rows[cy]?.[cx] === '#' ? p.ink : p.back), 0];
    }
    if (o === 'wall') {
      if (y > PANE.from - 0.03 && y < PANE.to + 0.03) return [hex('#2b2d40'), 0];
      return [y > PANE.to ? hex('#ded7d2') : hex('#c9c3c8'), 0];
    }
    if (o === 'cushion' || o === 'back') {
      const u = wrap(x, 0.62) - 0.31;
      if (abs(u) > 0.262) return [hex('#2f3f93'), 0];
      const s = hash(floor(x / 0.04), floor((y + z) / 0.04), 2) % 17;
      return [s === 0 ? hex('#6f84dc') : s === 1 ? hex('#d8455c') : hex('#4259bd'), 0];
    }
    if (o === 'base') return [hex('#8d8a9e'), 0];
    if (o === 'pole') return [hex('#ef4552'), 0];
    if (o === 'rail') return [hex('#c9cbd8'), 0];
    if (o === 'strap') return [hex('#2b2d40'), 0];
    if (o === 'grip') return [hex('#ef4552'), 0];
    if (o === 'screen') return [n[0] > 0.5 || n[0] < -0.5 ? hex('#a7b4d6') : hex('#c9cbd8'), 0];
    return [[255, 0, 255], 1];
  },
  /** The low sun comes in between the frames and lies across the floor and the bench. */
  glow({ x, y, z, o }) {
    if (o === 'ceiling' || o === 'cove' || o === 'wall') return null;
    const t = (z - PANE.z) / 1.0, px = x - 0.55 * t, py = y + 0.62 * t;
    return z > PANE.z + 0.05 && open(px, py) ? [255, 196, 138] : null;
  },
  shiny: new Set(['floor']),
  clear: true,
};


/* ---- What goes by outside -------------------------------------------------------------------------------------- */

/** One length of street, in metres at TOWN pixels to one: it joins up with itself, so it can go by for ever. */
const TOWN = 9;
const HALLS = [ // from, to, how tall, brick, the gap in front of it, what is on the roof
  [1, 27, 11.2, ['#a8432f', '#bd5640', '#8d3527'], 0, 'flat'],
  [33, 47, 14.4, ['#b9603c', '#cc7650', '#9c4b2e'], 1.5, 'gable'],
  [52, 76, 8.4, ['#8f3a34', '#a54c43', '#782d2b'], 0, 'flat'],
  [82, 100, 12.6, ['#a8432f', '#bd5640', '#8d3527'], 0.8, 'tower'],
];
const TREES = [[30, 5.4, 2.5], [49.6, 6, 2.6], [79, 5.2, 2.7], [103.5, 5.8, 2.6], [64, 3.6, 1.8], [12, 3.4, 1.7]];
const LAMPS = [6, 24, 42, 60, 88];
const town = {
  steps: DUSK,
  sun: unit([-0.5, 0.45, 0.74]),
  solids(x, y, z) {
    let d = 1e9, o = 0;
    const add = (v, id) => { if (v < d) { d = v; o = id; } };
    for (const [a, b, tall, , back, roof] of HALLS) {
      const mid = (a + b) / 2, half = (b - a) / 2;
      add(box(x - mid, y - tall / 2, z + 6 + back, half, tall / 2, 3, 0.05), 'hall');
      add(box(x - mid, y - tall, z + 6 + back, half + 0.3, 0.22, 3.3, 0.05), 'stone');
      if (roof === 'gable') add(max(box(x - mid, y - tall, z + 6 + back, half, 4, 3, 0.05), (abs(x - mid) / half) * 2.1 + (y - tall) / 1.2 - 2.1), 'slate');
      if (roof === 'tower') { add(box(x - mid, y - tall - 1.4, z + 6 + back, 1.6, 1.5, 1.6, 0.05), 'stone'); add(max(box(x - mid, y - tall - 3.4, z + 6 + back, 1.9, 1.2, 1.9, 0.05), abs(x - mid) + (y - tall - 4.6) * 1.1 - 0), 'slate'); }
    }
    for (const [tx, ty, r] of TREES) {
      let t = hypot(x - tx, y - ty, z + 1.4) - r * 0.8;
      for (let i = 0; i < 7; i++) { const a = i * 0.9 + tx; t = min(t, hypot(x - tx - cos(a) * r * 0.62, y - ty - sin(a) * r * 0.5 - 0.2, z + 1.4 - cos(a * 2) * r * 0.4) - r * 0.5); }
      add(t, 'tree');
      add(max(hypot(x - tx, z + 1.4) - 0.2, y - ty), 'trunk');
    }
    for (const lx of LAMPS) { add(max(hypot(x - lx, z - 0.4) - 0.09, y - 4), 'post'); add(hypot(x - lx, y - 4.2, z - 0.4) - 0.34, 'bulb'); }
    add(box(wrap(x, 1.6) - 0.8, y - 0.5, z + 0.9, 0.95, 0.75, 0.6, 0.4), 'hedge');
    return [d, o];
  },
  paint({ x, y, o }) {
    if (o === 'stone') return [hex('#e6dcc4'), 0];
    if (o === 'slate') return [floor(y / 0.35) % 2 ? hex('#5a5d7c') : hex('#4c4f6d'), 0];
    if (o === 'tree' || o === 'hedge') { const s = hash(floor(x / 0.33), floor(y / 0.33)) % 6; return [hex(s < 2 ? '#226b3e' : s < 4 ? '#2f8a4c' : '#3fa45a'), 0]; }
    if (o === 'trunk') return [hex('#54352a'), 0];
    if (o === 'post') return [INK, 1];
    if (o === 'bulb') return [hex('#fff3c0'), 1];
    const i = HALLS.findIndex(([a, b]) => x > a - 0.5 && x < b + 0.5), brick = HALLS[i][3];
    const f = floor((y - 0.9) / 2.8), v = y - 0.9 - f * 2.8, u = wrap(x - HALLS[i][0] - 0.2, 2.4), c = floor((x - HALLS[i][0]) / 2.4);
    if (y < 1 || v < 0.2) return [hex('#e6dcc4'), 0];
    if (u > 0.65 && u < 1.9 && v > 0.8 && v < 2.4) {
      if (abs(u - 1.27) < 0.06 || v < 0.92) return [hex('#f4f1e8'), 0];
      const h = hash(c, f, 3 + i) % 10;
      return [hex(h < 3 ? '#ffe08c' : h < 5 ? '#ffb765' : v - u > 0.55 ? '#c98aa0' : '#7d5f98'), 1];
    }
    const row = floor(y / 0.34), b = hash(floor((x + (row % 2) * 0.5) / 1), row) % 9;
    return [hex(b < 2 ? brick[1] : b < 4 ? brick[2] : brick[0]), 0];
  },
  shiny: new Set(),
};

/* ---- Your room ------------------------------------------------------------------------------------------------- */

/** Which of the pieces are in it: they are drawn one at a time. */
const IN = { desk: false, whiteboard: false, fern: false };
const room = {
  eye: [3.62, 1.62, 3.62],
  at: [1.0, 0.72, 1.0],
  // the middle of the rug is where you stand
  far: hypot(3.62 - 1.72, 3.62 - 1.72),
  steps: NIGHT,
  sun: unit([0.25, 0.85, 0.5]),
  solids(x, y, z) {
    let d = 1e9, o = 0;
    const add = (v, id) => { if (v < d) { d = v; o = id; } };
    add(y, 'floor');
    // the window is a hole in the left wall
    const pane = max(abs(z - 1.18) - 0.42, abs(y - 1.42) - 0.4);
    add(max(x, -pane), 'left');
    add(z, 'right');
    add(max(box(x + 0.01, y - 1.42, z - 1.18, 0.05, 0.46, 0.48, 0.02), -pane), 'frame');
    add(box(x, y - 1.42, z - 1.18, 0.02, 0.4, 0.018, 0.005), 'frame');
    add(box(x, y - 1.45, z - 1.18, 0.02, 0.018, 0.42, 0.005), 'frame');
    add(box(x - 0.06, y - 0.98, z - 1.18, 0.11, 0.025, 0.54, 0.015), 'frame');
    for (const [a, b] of [[0, 1], [1, 0]]) add(box(a ? x - 2 : x - 0.01, y - 0.05, b ? z - 2 : z - 0.01, a ? 2 : 0.025, 0.05, b ? 2 : 0.025, 0.01), 'skirt');
    // the bed, along the right wall with its head in the corner
    const bx = x - 1.36, bz = z - 0.47;
    add(box(bx, y - 0.15, bz, 1.03, 0.1, 0.45, 0.02), 'wood');
    add(box(bx + 1.03, y - 0.36, bz, 0.035, 0.34, 0.46, 0.03), 'wood');
    add(box(bx, y - 0.3, bz, 1.0, 0.08, 0.43, 0.05), 'sheet');
    add(box(bx - 0.24, y - 0.335, bz + 0.015, 0.77, 0.085, 0.455, 0.06) + 0.008 * sin(x * 13) * sin(z * 9), 'quilt');
    add(box(bx + 0.74, y - 0.44, bz - 0.02, 0.18, 0.075, 0.3, 0.07), 'pillow');
    // the rug you stand on, and a cushion for whoever comes round
    add(max(hypot(x - 1.78, z - 1.78) - 0.92, y - 0.018), 'rug');
    for (const [cx, cz, id] of CUSHIONS) add((hypot(hypot(max(hypot(x - cx, z - cz) - 0.17, 0), (y - 0.075) * 1.5)) - 0.1) * 0.66, id);
    // a string of lights, hung from wall to wall
    const along = x < z ? z : x, sag = 2.2 - 0.13 * abs(sin(along * 3.3)), wall = min(x, z);
    add(hypot(y - sag, wall - 0.03) * 0.5 - 0.004, 'wire');
    const bulb = wrap(along, 0.24) - 0.12;
    add(hypot(bulb, y - (2.2 - 0.13 * abs(sin((along - bulb) * 3.3))) + 0.035, wall - 0.05) - 0.03, 'bulb');
    add(box(x - 1.05, y - 1.36, z - 0.01, 0.25, 0.33, 0.015, 0.005), 'poster');
    if (IN.desk) {
      add(box(x - 0.3, y - 0.52, z - 2.13, 0.28, 0.025, 0.46, 0.015), 'wood');
      for (const [lx, lz] of [[0.08, 1.72], [0.52, 1.72], [0.08, 2.54], [0.52, 2.54]]) add(box(x - lx, y - 0.25, z - lz, 0.025, 0.26, 0.025, 0.01), 'wood');
      add(box(x - 0.2, y - 0.77, z - 2.1, 0.018, 0.17, 0.27, 0.015), 'screen');
      add(box(x - 0.2, y - 0.57, z - 2.1, 0.06, 0.03, 0.05, 0.01), 'dark');
      add(box(x - 0.41, y - 0.553, z - 2.1, 0.07, 0.012, 0.2, 0.008), 'keys');
    }
    if (IN.whiteboard) add(box(x - 1.98, y - 1.36, z - 0.015, 0.44, 0.3, 0.02, 0.01), 'board');
    if (IN.fern) {
      const fx = x - 0.34, fz = z - 1.32 + 0.0;
      add(max(hypot(fx, fz) - (0.1 + y * 0.16), y - 0.3, 0.02 - y) * 0.8, 'pot');
      for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.3, r = 0.2 + (i % 3) * 0.07, up = 0.72 - (i % 3) * 0.13; add(rod([fx, y, fz], [0, 0.28, 0], [cos(a) * r * 0.55, up, sin(a) * r * 0.55], 0.022), 'leaf'); add(rod([fx, y, fz], [cos(a) * r * 0.55, up, sin(a) * r * 0.55], [cos(a) * r * 1.25, up - 0.1, sin(a) * r * 1.25], 0.034), 'leaf'); }
    }
    return [d, o];
  },
  paint({ x, y, z, o, n }) {
    if (o === 'floor') { const row = floor(z / 0.16), s = hash(floor((x + (row % 3) * 0.5) / 1.1), row) % 4; return [wrap(z, 0.16) < 0.012 ? hex('#7a4630') : hex(['#b06f48', '#a86742', '#b9784f', '#a86742'][s]), 0]; }
    if (o === 'left') return [hex('#3d5aa8'), 0];
    if (o === 'right') return [hex('#4a6bc0'), 0];
    if (o === 'frame' || o === 'skirt') return [hex('#f4f1e8'), 0];
    if (o === 'wood' || o === 'dark') return [o === 'dark' ? hex('#2b2d40') : hex('#9a5b3a'), 0];
    if (o === 'sheet' || o === 'pillow') return [hex('#f4f1e8'), 0];
    if (o === 'quilt') return [wrap(x, 0.3) < 0.05 || wrap(z, 0.3) < 0.05 ? hex('#ef6a6f') : hex('#d8203a'), 0];
    if (o === 'rug') { const r = hypot(x - 1.78, z - 1.78); return [hex(r > 0.84 ? '#f4f1e8' : r > 0.74 ? '#d8203a' : r > 0.44 && r < 0.5 ? '#d8203a' : '#e9d9c4'), 0]; }
    if (o === 'cushionA') return [hex('#3fa4ee'), 0];
    if (o === 'cushionB') return [hex('#3f9a57'), 0];
    if (o === 'cushionC') return [hex('#8a5fc7'), 0];
    if (o === 'wire') return [hex('#1b2350'), 1];
    if (o === 'bulb') return [hex('#ffe9ad'), 1];
    if (o === 'poster') { const p = POSTERS[3], cx = floor((x - 1.05) / 0.06 + 3.5), cy = floor((1.56 - y) / 0.065); return [abs(x - 1.05) > 0.23 || abs(y - 1.36) > 0.31 ? hex('#f4f1e8') : hex(p.rows[cy]?.[cx] === '#' ? '#f4f1e8' : '#d8203a'), 0]; }
    if (o === 'screen') return n[0] > 0.6 && abs(z - 2.1) < 0.245 && abs(y - 0.77) < 0.145 ? [hex(hypot(z - 2.1, y - 0.77) < 0.07 ? '#f4f1e8' : '#5fd0f4'), 1] : [hex('#2b2d40'), 0];
    if (o === 'keys') return [hex('#e6e4ec'), 0];
    if (o === 'board') { const u = x - 1.98, v = y - 1.36; if (abs(u) > 0.41 || abs(v) > 0.27) return [hex('#8f93b0'), 0]; const line = [[0.16, 0.26, '#d8203a'], [0.05, 0.3, '#3f6fd0'], [-0.06, 0.18, '#3f6fd0']].find(([at, w]) => abs(v - at) < 0.018 && u > -0.33 && u < -0.33 + w * 2); return [hex(line ? line[2] : '#fbfaf6'), 0]; }
    if (o === 'pot') return [y > 0.25 ? hex('#f4f1e8') : hex('#d8203a'), 0];
    if (o === 'leaf') { const s = hash(floor(x / 0.04), floor(y / 0.04), floor(z / 0.04)) % 5; return [hex(s < 2 ? '#2f8a4c' : '#3fa45a'), 0]; }
    return [[255, 0, 255], 1];
  },
  /** Under the lights the top of the walls is warm, and the moon lies on the floor. */
  glow({ x, y, z, o }) {
    if (o === 'left' || o === 'right') {
      const along = o === 'left' ? z : x, off = abs(y - 2.17 + 0.13 * abs(sin(along * 3.3)));
      return off < 0.1 ? [255, 206, 190] : off < 0.24 ? [208, 176, 214] : null;
    }
    const t = x / 1.0, on = abs(z - 0.16 * t - 1.18 - 0.1 * t) < 0.4 && abs(y + 0.9 * t - 1.42) < 0.38;
    return on && (o === 'floor' || o === 'rug') ? [190, 206, 255] : null;
  },
  shiny: new Set(),
  night: true,
};
const CUSHIONS = [[2.52, 0.98, 'cushionA'], [0.98, 2.52, 'cushionB'], [1.28, 1.02, 'cushionC']];

const PLACES = { cabin, town, room };
const here = PLACES[place];

// ---- the light ----
const solids = (x, y, z) => here.solids(x, y, z);
function trace(ro, rd, tmax = 14) {
  let t = 0.01;
  for (let i = 0; i < 300; i++) {
    const x = ro[0] + rd[0] * t, y = ro[1] + rd[1] * t, z = ro[2] + rd[2] * t, [d, o] = solids(x, y, z);
    if (d < 0.0006 * (1 + t)) return { t, o, x, y, z };
    t += max(d * 0.85, 0.0006);
    if (t > tmax || (here.clear && z < PANE.z - 0.14) || (here.night && x < -0.1)) return null;
  }
  return null;
}
const normal = (x, y, z) => { const e = 0.002, f = (a, b, c) => solids(a, b, c)[0]; return unit([f(x + e, y, z) - f(x - e, y, z) + 1e-9, f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)]); };
function shaded(h, n, sun) {
  let t = 0.02;
  for (let i = 0; i < 50; i++) {
    const [d, o] = solids(h.x + n[0] * 0.012 + sun[0] * t, h.y + n[1] * 0.012 + sun[1] * t, h.z + n[2] * 0.012 + sun[2] * t);
    if (o === 'ceiling' && d < 0.05) return false;
    if (d < 0.002) return true;
    t += max(d, 0.01);
    if (t > 3) break;
  }
  return false;
}
function shade(h, rd, px, py, deep) {
  const n = normal(h.x, h.y, h.z);
  const [base, lit] = here.paint({ ...h, n });
  if (lit) return { c: base, n };
  const nl = dot(n, here.sun), dark = nl > 0 && shaded(h, n, here.sun);
  let k = dark || nl <= 0.02 ? 1 : nl < 0.5 ? 2 : 3;
  if (nl <= -0.35) k = 0;
  let c = mul(base, here.steps[k]);
  const warm = here.glow?.({ ...h, n });
  if (warm) c = mix(c, mul(mix(base, [255, 255, 255], 0.25), warm), 0.8);
  if (here.shiny.has(h.o) && !deep && n[1] > 0.6) {
    const row = hash(floor(h.x / 0.06), floor(h.z / 0.045), 4) % 10;
    const rr = [rd[0] + ((row % 3) - 1) * 0.008, -rd[1], rd[2]], q = trace([h.x, h.y + 0.01, h.z], rr);
    c = mix(c, q ? shade(q, rr, px, py, true).c : [255, 190, 140], row < 1 ? 0.08 : 0.2);
  }
  return { c, n };
}

// ---- the camera: a metre at the people is METRE pixels ----
const FW = place === 'town' ? [0, 0, -1] : unit([here.at[0] - here.eye[0], here.at[1] - here.eye[1], here.at[2] - here.eye[2]]), R = unit(cross(FW, [0, 1, 0])), U = cross(R, FW);
const lens = METRE * (here.far ?? here.eye?.[2] ?? 1);
/** Where a point of the place lands in the drawing. */
const lands = (p) => { const d = [p[0] - here.eye[0], p[1] - here.eye[1], p[2] - here.eye[2]], deep = dot(d, FW); return [W / 2 + (dot(d, R) / deep) * lens, H / 2 - (dot(d, U) / deep) * lens]; };
const SHADES = 26;
function draw() {
  const col = new Float32Array(W * H * 3), id = new Array(W * H).fill(null), dep = new Float32Array(W * H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const a = (px + 0.5 - W / 2) / lens, b = (H / 2 - py - 0.5) / lens, rd = unit([FW[0] + a * R[0] + b * U[0], FW[1] + a * R[1] + b * U[1], FW[2] + a * R[2] + b * U[2]]), p = py * W + px;
    const h = trace(here.eye, rd);
    if (!h) { dep[p] = 99; continue; }
    col.set(shade(h, rd, px, py).c, p * 3);
    id[p] = h.o;
    dep[p] = h.t;
  }
  const rgba = new Uint8Array(W * H * 4);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const p = py * W + px;
    if (!id[p]) { // a pane: two streaks of light across it, and nothing else
      if (here.night) { // the night over campus, and its moon
        const m = hypot(px - W / 2 + 118, py - H / 2 + 110);
        const star = hash(px, py) % 190 === 0;
        rgba.set([...(m < 15 ? (hypot(px - W / 2 + 112, py - H / 2 + 106) < 3 ? hex('#ddd3ad') : hex('#fbf3cf')) : m < 22 ? hex('#3a4488') : star ? hex('#dfe5ff') : hex(py + bayer(px, py) * 40 > H / 2 - 90 ? '#27306f' : '#141a48')), 255], p * 4);
        continue;
      }
      if (!here.clear) continue;
      const g = wrap(px * 0.9 + py, 190);
      if (g < 26 || (g > 36 && g < 42)) rgba.set([255, 246, 232, 52], p * 4);
      continue;
    }
    let c = [col[p * 3], col[p * 3 + 1], col[p * 3 + 2]], ink = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = px + dx, y = py + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const dd = dep[y * W + x] - dep[p];
      if (dd > 0.05 + dep[p] * 0.02 || (id[y * W + x] !== id[p] && dd > 0.012)) ink = true;
    }
    if (ink) c = INK;
    c = c.map((v) => clamp(Math.round(v / (255 / SHADES)) * (255 / SHADES), 0, 255));
    rgba.set([...c, 255], p * 4);
  }
  return rgba;
}

const { default: sharp } = await import(createRequire(createRequire(new URL('../apps/web/package.json', import.meta.url)).resolve('next/package.json')).resolve('sharp'));
const save = async (name, rgba, w = W, h = H) => {
  const { size: bytes } = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png({ palette: true, colours: 64, dither: 0, compressionLevel: 9, effort: 10 }).toFile(path.join(OUT, `${name}.png`));
  if (IOS && size === 'phone') copyFileSync(path.join(OUT, `${name}.png`), path.join(IOS, `first-${name}.png`));
  console.log(`${name}.png ${Math.round(bytes / 1024)} KB`);
};
if (place === 'town') {
  const [w, h] = [960, 190], rgba = new Uint8Array(w * h * 4), col = new Float32Array(w * h * 3), dep = new Float32Array(w * h).fill(99), id = new Array(w * h).fill(null);
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const p = py * w + px, hit = trace([(px + 0.5) / TOWN, (h - py - 0.5) / TOWN, 6], [0, 0, -1], 30);
    if (!hit) continue;
    col.set(shade(hit, [0, 0, -1], px, py).c, p * 3);
    [dep[p], id[p]] = [hit.t, hit.o];
  }
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const p = py * w + px;
    if (!id[p]) continue;
    const ink = [[1, 0], [w - 1, 0], [0, 1], [0, -1]].some(([dx, dy]) => py + dy >= 0 && py + dy < h && dep[(py + dy) * w + ((px + dx) % w)] - dep[p] > 0.7);
    const c = [0, 1, 2].map((i) => clamp(Math.round(col[p * 3 + i] / (255 / SHADES)) * (255 / SHADES), 0, 255));
    rgba.set([...(ink ? mix(c, INK, 0.72) : c), 255], p * 4);
  }
  await save('town', rgba, w, h);
} else if (place === 'cabin') {
  console.log('seats at', SEATS.map((x) => lands([x, SEAT_Y, 0]).map((v) => Math.round(v))).join(' '));
  await save(`cabin-${size}`, draw());
} else {
  console.log('stand at', lands([1.72, 0, 1.72]).map(Math.round), 'cushions', CUSHIONS.map(([x, z]) => lands([x, 0.13, z]).map(Math.round)).join(' '));
  const bare = draw();
  await save(`room-${size}`, bare);
  for (const piece of Object.keys(IN)) {
    IN[piece] = true;
    const with_ = draw();
    IN[piece] = false;
    for (let p = 0; p < W * H; p++) if ([0, 1, 2].every((i) => with_[p * 4 + i] === bare[p * 4 + i])) with_.fill(0, p * 4, p * 4 + 4);
    await save(`room-${size}-${piece}`, with_);
  }
}
