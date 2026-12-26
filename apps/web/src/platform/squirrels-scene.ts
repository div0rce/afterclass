// apps/web — the Squirrels lawn, drawn in three.js (docs/SQUIRRELS.md §7). Everything is built here
// from plain shapes: no model files, no textures, no photographs. Flat color in three bands, an ink
// line around every form, and one hard shadow that falls down and to the right, like the rest of
// Afterclass. The place is the College Avenue lawn as a student would sketch it: two lawns either
// side of a walk, a bronze figure on a stone base, lampposts with banners, hedges, a brick hall.
//
// The scene draws a match's state and nothing else: it never decides anything. `frame` is given the
// state as of now and shows it; what changed since the last frame (a tap landing, a fry gone) is
// read off the two states and turned into a puff of stars here and a note to the page (`onEvent`).
import {
  AmbientLight, BackSide, Box3, BoxGeometry, BufferAttribute, type BufferGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture,
  DirectionalLight, DynamicDrawUsage, Group, InstancedMesh, KeepStencilOp, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter,
  NotEqualStencilFunc, Object3D, PerspectiveCamera, PlaneGeometry, Quaternion, Euler, RedFormat, ReplaceStencilOp, Scene as World, SphereGeometry,
  TorusGeometry, Vector3, WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { squirrels as sq, type duel } from '@quad/core';

// ---- The lawn in the world -------------------------------------------------------------------------
// World: x to the right, y up, z toward the player. A lawn point (x -100..100, y 0..100 from the walk)
// lands on the near lawn for the player at the bottom of the screen and, turned half round, on the far one.

const SX = 0.05;
const SY = 0.085;
const WALK = 1.3;
const EDGE_X = 100 * SX;
const EDGE_Z = WALK + 100 * SY;
const HEDGE_X = EDGE_X + 0.75;
const HEDGE_Z = EDGE_Z + 0.7;

function toWorld(p: sq.Point, near: boolean, out: Vector3): Vector3 {
  const s = near ? 1 : -1;
  return out.set(s * p.x * SX, 0, s * (WALK + p.y * SY));
}

// ---- Color -----------------------------------------------------------------------------------------

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const GRASS = ['#6cc24a', '#62b843'] as const;
const GRASS_OUT = '#4f9f3d';
const GRASS_FAR = '#3f8736';
const DIRT = '#b8935a';
const CONCRETE = '#ddd5c4';
const JOINT = '#c5bca8';
const CURB = '#b7ad98';
const HEDGE = '#2f7f3c';
const LEAF = '#46a04c';
const BRICK = '#ab4a34';
const STONE = '#d9cfbb';
const SLATE = '#59627a';
const COPPER = '#63b59b';
const IRON = '#1c1e2c';
const FRY = '#ffcf40';

interface Look {
  readonly fur: string;
  readonly dark: string;
  readonly belly: string;
  readonly tail: string;
  readonly tip: string;
  readonly scale: number;
  readonly fat: number;
  readonly long: number;
  readonly head: number;
  /** Milliseconds a stride takes, and how high it bounds. */
  readonly stride: number;
  readonly hop: number;
}

const LOOK: Readonly<Record<sq.Kind, Look>> = {
  gray: { fur: '#8d91a6', dark: '#6d7188', belly: '#f6eedc', tail: '#a5a9bd', tip: '#c9ccdb', scale: 1.12, fat: 1, long: 1, head: 1, stride: 250, hop: 0.2 },
  sprinter: { fur: '#e9812f', dark: '#c4621c', belly: '#fff3de', tail: '#f39d4c', tip: '#ffe0b8', scale: 1.02, fat: 0.82, long: 1.2, head: 0.96, stride: 150, hop: 0.12 },
  chonk: { fur: '#8d5b3a', dark: '#6f4429', belly: '#f4dfc2', tail: '#a67048', tip: '#dfb890', scale: 1.6, fat: 1.5, long: 0.98, head: 0.78, stride: 430, hop: 0.07 },
  hoodie: { fur: '#8d91a6', dark: '#6d7188', belly: '#f6eedc', tail: '#a5a9bd', tip: '#c9ccdb', scale: 1.16, fat: 1, long: 0.96, head: 1, stride: 520, hop: 0.05 },
  baby: { fur: '#d7ab7c', dark: '#b98958', belly: '#fff6e6', tail: '#e6c096', tip: '#fff6e6', scale: 0.7, fat: 0.96, long: 0.88, head: 1.28, stride: 170, hop: 0.2 },
  mustard: { fur: '#585b70', dark: '#42455a', belly: '#e9e3d6', tail: '#6e7189', tip: '#bfc2d3', scale: 1.1, fat: 1.04, long: 1, head: 1, stride: 270, hop: 0.16 },
  digger: { fur: '#a66f45', dark: '#855231', belly: '#f4dfc2', tail: '#ba8257', tip: '#e8c9a6', scale: 1.04, fat: 1.02, long: 0.98, head: 1.02, stride: 140, hop: 0.1 },
};

// ---- Shapes ----------------------------------------------------------------------------------------

const BALL = new SphereGeometry(1, 12, 8);
const BEAD = new SphereGeometry(1, 8, 6);
const DOME = new SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2);
const BOX = new BoxGeometry(1, 1, 1);
const TUBE = new CylinderGeometry(1, 1, 1, 12);
const CONE = new ConeGeometry(1, 1, 10);
/** A hipped roof, one unit square at the eaves. */
const ROOF = new CylinderGeometry(0.52 * Math.SQRT1_2, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4);

type V3 = readonly [number, number, number];
const mat = new Matrix4();
const normalMat = new Matrix3();
const quat = new Quaternion();
const euler = new Euler();
const va = new Vector3();
const vb = new Vector3();
const tint = new Color();

/**
 * One shape, placed and colored, ready to be merged with others into a single drawn thing. Every
 * shape also carries the direction its ink line grows in: the corner's own direction, the same for
 * every face that meets there, so the line stays closed around a box.
 */
function shape(src: BufferGeometry, color: string, at: V3, size: V3 | number = 1, turn: V3 = [0, 0, 0], lit = true): BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.deleteAttribute('uv');
  euler.set(turn[0], turn[1], turn[2]);
  g.applyMatrix4(mat.compose(va.set(at[0], at[1], at[2]), quat.setFromEuler(euler), typeof size === 'number' ? vb.setScalar(size) : vb.set(size[0], size[1], size[2])));
  const pos = g.getAttribute('position');
  const n = pos.count;
  tint.set(color);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) colors.set([tint.r, tint.g, tint.b], i * 3);
  g.setAttribute('color', new BufferAttribute(colors, 3));
  if (!lit) return g;
  const normal = g.getAttribute('normal');
  const sums = new Map<string, [number, number, number]>();
  const keys: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const key = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    keys.push(key);
    const sum = sums.get(key);
    if (sum) {
      sum[0] += normal.getX(i);
      sum[1] += normal.getY(i);
      sum[2] += normal.getZ(i);
    } else sums.set(key, [normal.getX(i), normal.getY(i), normal.getZ(i)]);
  }
  const edge = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    const s = sums.get(keys[i] as string) as [number, number, number];
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    edge.set([s[0] / len, s[1] / len, s[2] / len], i * 3);
  }
  g.setAttribute('edge', new BufferAttribute(edge, 3));
  return g;
}

function join(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('shapes did not merge');
  return merged;
}

/** Move a finished thing (several merged shapes) to its place. Its ink line turns with it. */
function placed(g: BufferGeometry, at: V3, turn: V3 | number = 0, size = 1): BufferGeometry {
  const out = g.clone();
  if (typeof turn === 'number') euler.set(0, turn, 0);
  else euler.set(turn[0], turn[1], turn[2]);
  out.applyMatrix4(mat.compose(va.set(at[0], at[1], at[2]), quat.setFromEuler(euler), vb.setScalar(size)));
  if (out.hasAttribute('edge')) (out.getAttribute('edge') as BufferAttribute).applyNormalMatrix(normalMat.getNormalMatrix(mat));
  return out;
}

/** A flat patch of ground. */
function patch(color: string, x0: number, z0: number, x1: number, z1: number, y: number): BufferGeometry {
  return shape(new PlaneGeometry(1, 1), color, [(x0 + x1) / 2, y, (z0 + z1) / 2], [Math.abs(x1 - x0), Math.abs(z1 - z0), 1], [-Math.PI / 2, 0, 0], false);
}

function blot(color: string, x: number, z: number, rx: number, rz: number, y: number, turnY = 0): BufferGeometry {
  const g = shape(new CircleGeometry(1, 14), color, [0, 0, 0], [rx, rz, 1], [-Math.PI / 2, 0, 0], false);
  g.applyMatrix4(mat.compose(va.set(x, y, z), quat.setFromEuler(euler.set(0, turnY, 0)), vb.setScalar(1)));
  return g;
}

// ---- A squirrel ------------------------------------------------------------------------------------
// Built facing +z, standing on y = 0, in three pieces so it can sit up and still look where it is
// going: the body turns on its haunch, the head on its neck, the tail on its root. Big head, big eyes,
// a tail as large as the rest of it: it has to read as a squirrel at the size of a thumbnail.
// `campus` colors the hoodie.

const HAUNCH: V3 = [0, 0.14, -0.2];
const TAIL_ROOT: V3 = [0, 0.2, -0.32];
const neckOf = (k: Look): V3 => [0, 0.36 * k.fat, 0.22 * k.long];
/** Squirrels are drawn larger than life: a lawn of true-sized ones is a lawn of dots. */
const BIG = 1.4;
/** And with a heavier line than the scenery. */
const BOLD = 1.9;

function bold(g: BufferGeometry): BufferGeometry {
  const edge = g.getAttribute('edge');
  for (let i = 0; i < edge.count; i += 1) edge.setXYZ(i, edge.getX(i) * BOLD, edge.getY(i) * BOLD, edge.getZ(i) * BOLD);
  return g;
}

function squirrelBody(kind: sq.Kind, campus: string): BufferGeometry {
  const k = LOOK[kind];
  const f = k.fat;
  const l = k.long;
  const parts: BufferGeometry[] = [
    shape(BALL, k.fur, [0, 0.29 * f, 0], [0.29 * f, 0.27 * f, 0.36 * l]),
    shape(BALL, k.belly, [0, 0.2 * f, 0.07], [0.23 * f, 0.19 * f, 0.3 * l]),
    shape(BALL, k.fur, [0.2 * f, 0.18, -0.16 * l], [0.15, 0.18, 0.2]),
    shape(BALL, k.fur, [-0.2 * f, 0.18, -0.16 * l], [0.15, 0.18, 0.2]),
    shape(BEAD, k.dark, [0.23 * f, 0.045, -0.02 * l], [0.075, 0.045, 0.14]),
    shape(BEAD, k.dark, [-0.23 * f, 0.045, -0.02 * l], [0.075, 0.045, 0.14]),
    shape(BEAD, k.dark, [0.17 * f, 0.2 * f, 0.27 * l], [0.065, 0.065, 0.1]),
    shape(BEAD, k.dark, [-0.17 * f, 0.2 * f, 0.27 * l], [0.065, 0.065, 0.1]),
  ];
  if (kind === 'hoodie') {
    const dark = `#${new Color(campus).multiplyScalar(0.72).getHexString()}`;
    parts.push(
      shape(BALL, campus, [0, 0.3, -0.01], [0.325, 0.3, 0.385]),
      shape(BALL, dark, [0, 0.19, 0.25], [0.18, 0.085, 0.13]),
      shape(BEAD, PAPER, [0.07, 0.37, 0.34], 0.03),
      shape(BEAD, PAPER, [-0.07, 0.37, 0.34], 0.03),
    );
  }
  if (kind === 'mustard') {
    // The bottle rides on its back, nozzle forward.
    const bottle = join([
      shape(TUBE, '#ffd21f', [0, 0, 0], [0.14, 0.52, 0.14]),
      shape(TUBE, '#fff6c9', [0, -0.04, 0], [0.146, 0.16, 0.146]),
      shape(CONE, '#e0432f', [0, 0.34, 0], [0.085, 0.18, 0.085]),
    ]);
    parts.push(placed(bottle, [0.2, 0.6, -0.1], [1.1, 0, -0.3]), shape(TUBE, '#2c1f1a', [0, 0.3, -0.04], [0.305, 0.07, 0.29], [Math.PI / 2, 0, 0]));
    bottle.dispose();
  }
  const g = bold(join(parts));
  const s = k.scale * BIG;
  g.translate(-HAUNCH[0], -HAUNCH[1], -HAUNCH[2]);
  g.scale(s, s, s);
  return g;
}

/** The head, turning on its neck. */
function squirrelHead(kind: sq.Kind, campus: string): BufferGeometry {
  const k = LOOK[kind];
  const h = k.head;
  const hooded = kind === 'hoodie';
  const parts: BufferGeometry[] = [
    shape(BALL, k.fur, [0, 0.1 * h, 0.16 * h], 0.27 * h),
    shape(BALL, k.belly, [0.13 * h, 0, 0.29 * h], 0.115 * h),
    shape(BALL, k.belly, [-0.13 * h, 0, 0.29 * h], 0.115 * h),
    shape(BALL, k.belly, [0, 0.02 * h, 0.35 * h], [0.12 * h, 0.09 * h, 0.1 * h]),
    shape(BEAD, '#2c1f1a', [0, 0.065 * h, 0.445 * h], 0.042 * h),
    shape(BEAD, INK, [0.155 * h, 0.2 * h, 0.32 * h], 0.062 * h),
    shape(BEAD, INK, [-0.155 * h, 0.2 * h, 0.32 * h], 0.062 * h),
    shape(BEAD, '#ffffff', [0.17 * h, 0.235 * h, 0.36 * h], 0.022 * h),
    shape(BEAD, '#ffffff', [-0.14 * h, 0.235 * h, 0.36 * h], 0.022 * h),
  ];
  if (kind !== 'digger' && !hooded) {
    for (const side of [1, -1]) {
      parts.push(
        shape(CONE, k.fur, [side * 0.155 * h, 0.38 * h, 0.1 * h], [0.09 * h, 0.22 * h, 0.07 * h], [0, 0, side * -0.25]),
        shape(CONE, k.dark, [side * 0.155 * h, 0.365 * h, 0.125 * h], [0.05 * h, 0.14 * h, 0.04 * h], [0, 0, side * -0.25]),
      );
    }
  }
  if (kind === 'sprinter') {
    // A sweatband, and its knot.
    parts.push(shape(new TorusGeometry(1, 0.16, 6, 16), PAPER, [0, 0.2 * h, 0.15 * h], 0.245 * h, [Math.PI / 2 - 0.3, 0, 0]), shape(BEAD, '#ff4d5e', [0, 0.14 * h, -0.1 * h], [0.06, 0.05, 0.08]));
  }
  if (kind === 'chonk') parts.push(shape(BALL, k.belly, [0, -0.12, 0.2], [0.2, 0.11, 0.16]));
  if (hooded) {
    // The hood, up: only the face shows.
    parts.push(
      shape(BALL, campus, [0, 0.12, 0.09], 0.305),
      shape(CONE, campus, [0.16, 0.38, 0.08], [0.105, 0.2, 0.085], [0, 0, -0.25]),
      shape(CONE, campus, [-0.16, 0.38, 0.08], [0.105, 0.2, 0.085], [0, 0, 0.25]),
    );
  }
  if (kind === 'digger') {
    parts.push(shape(DOME, '#ffd635', [0, 0.27 * h, 0.13 * h], [0.285, 0.22, 0.285]), shape(TUBE, '#ffd635', [0, 0.285 * h, 0.17 * h], [0.345, 0.035, 0.345]), shape(BEAD, '#ffffff', [0, 0.36 * h, 0.38 * h], 0.065));
  }
  const g = bold(join(parts));
  const s = k.scale * BIG;
  g.scale(s, s, s);
  return g;
}

function squirrelTail(kind: sq.Kind): BufferGeometry {
  const k = LOOK[kind];
  const w = kind === 'sprinter' ? 0.84 : kind === 'chonk' ? 0.9 : kind === 'baby' ? 0.92 : 1;
  const g = bold(
    join([
      shape(BALL, k.tail, [0, 0.04, -0.1], 0.15 * w),
      shape(BALL, k.tail, [0, 0.18, -0.25], 0.21 * w),
      shape(BALL, k.tail, [0, 0.38, -0.33], 0.27 * w),
      shape(BALL, k.tail, [0, 0.58, -0.3], 0.28 * w),
      shape(BALL, k.tip, [0, 0.76, -0.18], 0.24 * w),
      shape(BALL, k.tip, [0, 0.85, -0.01], 0.17 * w),
    ]),
  );
  const s = k.scale * BIG;
  g.scale(s, s, s);
  return g;
}

// ---- The place -------------------------------------------------------------------------------------

function bush(): BufferGeometry {
  return join([
    shape(BALL, HEDGE, [0, 0.3, 0], [0.52, 0.44, 0.5]),
    shape(BALL, HEDGE, [-0.42, 0.24, 0.08], [0.38, 0.32, 0.36]),
    shape(BALL, HEDGE, [0.4, 0.22, -0.06], [0.36, 0.3, 0.36]),
    shape(BEAD, LEAF, [0.08, 0.62, 0.1], 0.16),
    shape(BEAD, LEAF, [-0.3, 0.46, 0.2], 0.12),
  ]);
}

function hedge(length: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const n = Math.max(2, Math.round(length / 0.62));
  for (let i = 0; i < n; i += 1) {
    const t = (i + 0.5) / n - 0.5;
    const wobble = Math.sin(i * 2.4) * 0.04;
    parts.push(shape(BALL, i % 5 === 2 ? LEAF : HEDGE, [t * length, 0.27 + wobble, wobble], [0.42, 0.37 + wobble, 0.38]));
  }
  return join(parts);
}

function tree(blossom: boolean, size: number): BufferGeometry {
  const leaf = blossom ? ['#f4a9c6', '#f8c6d9', '#ee8fb4'] : ['#3d9442', '#4fa94f', '#368a3c'];
  return join([
    shape(new CylinderGeometry(0.2, 0.3, 2.3, 8), '#4b382b', [0, 1.15, 0]),
    shape(BALL, leaf[0] as string, [0, 3.1 * size, 0], [1.5 * size, 1.25 * size, 1.5 * size]),
    shape(BALL, leaf[2] as string, [-0.95 * size, 2.6 * size, 0.35], 1.05 * size),
    shape(BALL, leaf[0] as string, [0.9 * size, 2.7 * size, -0.3], 1.1 * size),
    shape(BALL, leaf[1] as string, [0.2 * size, 3.7 * size, 0.2], 0.95 * size),
  ]);
}

function lamppost(campus: string): BufferGeometry {
  return join([
    shape(new CylinderGeometry(0.13, 0.19, 0.34, 8), IRON, [0, 0.17, 0]),
    shape(TUBE, IRON, [0, 1.3, 0], [0.05, 2.3, 0.05]),
    shape(BEAD, IRON, [0, 2.42, 0], [0.1, 0.06, 0.1]),
    shape(BOX, '#ffeeb4', [0, 2.64, 0], [0.24, 0.32, 0.24]),
    shape(new ConeGeometry(1, 1, 4), IRON, [0, 2.92, 0], [0.24, 0.22, 0.24], [0, Math.PI / 4, 0]),
    shape(BEAD, IRON, [0, 3.06, 0], 0.045),
    // The banner, on its arm.
    shape(BOX, IRON, [0.26, 2.2, 0], [0.5, 0.035, 0.035]),
    shape(BOX, campus, [0.3, 1.78, 0], [0.4, 0.8, 0.035]),
    shape(BOX, PAPER, [0.3, 1.5, 0], [0.4, 0.1, 0.045]),
  ]);
}

function bench(): BufferGeometry {
  const wood = '#8a5630';
  return join([
    shape(BOX, wood, [0, 0.42, 0.06], [1.56, 0.06, 0.16]),
    shape(BOX, wood, [0, 0.42, -0.12], [1.56, 0.06, 0.16]),
    shape(BOX, wood, [0, 0.66, -0.25], [1.56, 0.12, 0.05]),
    shape(BOX, wood, [0, 0.84, -0.27], [1.56, 0.12, 0.05]),
    shape(BOX, IRON, [-0.72, 0.21, -0.02], [0.07, 0.42, 0.5]),
    shape(BOX, IRON, [0.72, 0.21, -0.02], [0.07, 0.42, 0.5]),
    shape(BOX, IRON, [-0.72, 0.68, -0.27], [0.07, 0.56, 0.07]),
    shape(BOX, IRON, [0.72, 0.68, -0.27], [0.07, 0.56, 0.07]),
  ]);
}

/** The bronze on the mall: a cloaked figure in a brimmed hat, a small dog at his feet, on a stepped stone base. */
function statue(): BufferGeometry {
  const bronze = COPPER;
  const deep = '#4a9a82';
  return join([
    shape(BOX, '#c3bcae', [0, 0.09, 0], [1.4, 0.18, 1.4]),
    shape(BOX, '#b58f7d', [0, 0.36, 0], [1.1, 0.36, 1.1]),
    shape(BOX, '#d5d0c5', [0, 0.99, 0], [0.86, 0.9, 0.86]),
    shape(BOX, '#e4dfd4', [0, 1.49, 0], [1.02, 0.1, 1.02]),
    shape(new CylinderGeometry(0.2, 0.37, 1.0, 10), bronze, [0, 2.04, 0]),
    shape(BALL, deep, [0, 2.56, 0], [0.25, 0.26, 0.2]),
    shape(BALL, bronze, [0, 2.9, 0.01], 0.15),
    shape(TUBE, deep, [0, 3.0, 0], [0.26, 0.03, 0.26]),
    shape(TUBE, deep, [0, 3.08, 0], [0.14, 0.14, 0.14]),
    // One arm out, palm down.
    shape(BEAD, bronze, [0.27, 2.48, 0.12], [0.09, 0.09, 0.2], [0.5, 0.5, 0]),
    shape(BEAD, bronze, [0.36, 2.38, 0.3], 0.07),
    // The dog.
    shape(BEAD, deep, [-0.26, 1.66, 0.26], [0.09, 0.1, 0.16]),
    shape(BEAD, deep, [-0.26, 1.78, 0.38], 0.075),
  ]);
}

/** The brick hall at the far end: stone base, white trim, arched windows, a hipped slate roof, a copper cupola. */
function hall(): BufferGeometry {
  const white = '#f3eee2';
  const glass = '#28324e';
  const parts: BufferGeometry[] = [
    shape(BOX, STONE, [0, 0.16, 0], [11.4, 0.32, 2.9]),
    shape(BOX, BRICK, [0, 1.92, 0], [11.1, 3.2, 2.6]),
    shape(BOX, white, [0, 3.6, 0], [11.5, 0.17, 3.0]),
    shape(ROOF, SLATE, [0, 4.25, 0], [11.5, 1.15, 3.0]),
    // The middle bay stands forward under a gable.
    shape(BOX, BRICK, [0, 2.0, 1.45], [3.1, 3.36, 0.5]),
    shape(BOX, white, [0, 3.72, 1.48], [3.3, 0.14, 0.62]),
    shape(new CylinderGeometry(1, 1, 1, 3), white, [0, 4.12, 1.46], [1.9, 0.5, 0.66], [Math.PI / 2, 0, Math.PI]),
    // The door, its stone surround and the steps down to the lawn.
    shape(BOX, white, [0, 0.98, 1.72], [1.0, 1.66, 0.08]),
    shape(TUBE, white, [0, 1.8, 1.72], [0.5, 0.08, 0.5], [Math.PI / 2, 0, 0]),
    shape(BOX, '#b3202a', [0, 0.92, 1.75], [0.66, 1.44, 0.08]),
    shape(BOX, STONE, [0, 0.1, 2.05], [1.9, 0.2, 0.6]),
    shape(BOX, STONE, [0, 0.05, 2.45], [2.3, 0.1, 0.4]),
    // The cupola.
    shape(BOX, white, [0, 5.05, 0], [0.95, 0.56, 0.95]),
    shape(TUBE, white, [0, 5.56, 0], [0.36, 0.5, 0.36]),
    shape(DOME, COPPER, [0, 5.8, 0], [0.45, 0.5, 0.45]),
    shape(BEAD, COPPER, [0, 6.36, 0], 0.07),
  ];
  const window = (x: number, y: number, z: number, arched: boolean): void => {
    parts.push(shape(BOX, white, [x, y, z], [0.56, 0.9, 0.06]), shape(BOX, glass, [x, y, z + 0.02], [0.4, 0.74, 0.06]));
    if (arched) parts.push(shape(TUBE, white, [x, y + 0.45, z], [0.28, 0.06, 0.28], [Math.PI / 2, 0, 0]), shape(TUBE, glass, [x, y + 0.45, z + 0.02], [0.2, 0.06, 0.2], [Math.PI / 2, 0, 0]));
  };
  for (const x of [-4.7, -3.6, -2.5, 2.5, 3.6, 4.7]) {
    window(x, 1.05, 1.31, true);
    window(x, 2.6, 1.31, false);
  }
  window(-0.95, 2.7, 1.71, false);
  window(0.95, 2.7, 1.71, false);
  for (const x of [-3.6, 0, 3.6]) {
    // Dormers in the roof.
    parts.push(shape(BOX, white, [x, 4.05, 1.12], [0.6, 0.5, 0.5]), shape(BOX, glass, [x, 4.05, 1.38], [0.36, 0.32, 0.04]), shape(new CylinderGeometry(1, 1, 1, 3), SLATE, [x, 4.4, 1.12], [0.42, 0.2, 0.56], [Math.PI / 2, 0, Math.PI]));
  }
  return join(parts);
}

/** A cafeteria tray on the grass: the paper boat the fries stand in, a drink, a cup of ketchup. */
function tray(campus: string): BufferGeometry {
  return join([
    shape(BOX, '#c63a2c', [0, 0.05, 0], [1.56, 0.06, 1.04]),
    shape(BOX, '#a82c20', [0, 0.085, 0], [1.4, 0.02, 0.88]),
    shape(BOX, PAPER, [0, 0.2, 0], [0.96, 0.24, 0.5]),
    shape(BOX, campus, [0, 0.16, 0], [0.98, 0.07, 0.52]),
    shape(new CylinderGeometry(0.15, 0.12, 0.42, 10), PAPER, [-0.56, 0.3, -0.26]),
    shape(TUBE, campus, [-0.56, 0.28, -0.26], [0.145, 0.12, 0.145]),
    shape(TUBE, '#e9e4d8', [-0.56, 0.52, -0.26], [0.165, 0.03, 0.165]),
    shape(TUBE, '#ff4d5e', [-0.53, 0.68, -0.26], [0.02, 0.34, 0.02], [0, 0, -0.2]),
    shape(new CylinderGeometry(0.11, 0.09, 0.1, 10), PAPER, [0.58, 0.14, 0.3]),
    shape(TUBE, '#d92b2b', [0.58, 0.19, 0.3], [0.095, 0.02, 0.095]),
  ]);
}

function mound(): BufferGeometry {
  return join([
    shape(BALL, '#8f673c', [0, 0.02, 0], [0.46, 0.2, 0.44]),
    shape(BEAD, '#a97c4c', [0.26, 0.04, 0.2], [0.14, 0.08, 0.13]),
    shape(BEAD, '#a97c4c', [-0.3, 0.03, -0.12], [0.12, 0.07, 0.12]),
    shape(BEAD, '#7a5631', [0.02, 0.16, 0.02], [0.2, 0.06, 0.19]),
  ]);
}

function star(): BufferGeometry {
  return join([shape(BEAD, '#ffffff', [0, 0, 0], [0.16, 0.05, 0.05]), shape(BEAD, '#ffffff', [0, 0, 0], [0.05, 0.16, 0.05]), shape(BEAD, '#ffffff', [0, 0, 0], [0.05, 0.05, 0.16])]);
}

// ---- What the page hears ---------------------------------------------------------------------------

export type SceneEvent =
  /** A tap on this player's lawn paid out: `n` acorns, from this point on the canvas. */
  | { readonly t: 'acorn'; readonly x: number; readonly y: number; readonly n: number }
  /** A short word over the lawn. */
  | { readonly t: 'word'; readonly x: number; readonly y: number; readonly text: string; readonly tone: 'good' | 'bad' | 'plain' }
  /** This player's tray lost fries. */
  | { readonly t: 'bitten' }
  | { readonly t: 'thump' }
  | { readonly t: 'sent' };

export interface Frame {
  /** This page's clock, in milliseconds: what idle motion runs on. */
  readonly now: number;
  readonly state: sq.State | null;
  /** Whose lawn is at the bottom of the screen. */
  readonly seat: duel.Seat;
  /** `lobby`: the low, wide look at the place. `play`: over the lawn. */
  readonly mode: 'lobby' | 'play';
  /** The squirrel the keyboard is aimed at. */
  readonly aim: number | null;
  /** The match is decided: whoever is still standing hops. */
  readonly party: boolean;
  /** Canvas pixels the page's own bars cover, top and bottom. */
  readonly top: number;
  readonly bottom: number;
}

export interface LawnScene {
  frame(f: Frame): void;
  /** The squirrel on this player's lawn under a point on the canvas, with a thumb's margin. Null: none. */
  pick(x: number, y: number): number | null;
  /** Where this player's tray is on the canvas. */
  trayPoint(): { readonly x: number; readonly y: number };
  /** Each squirrel sitting up, as a small picture for a card. */
  portraits(): Readonly<Record<sq.Kind, string>>;
  dispose(): void;
}

interface Visual {
  id: number;
  kind: sq.Kind;
  root: Group;
  tilt: Group;
  body: Mesh;
  neck: Group;
  head: Mesh;
  tailPivot: Group;
  tail: Mesh;
  fry: Mesh;
  mound: Mesh | null;
  shadows: [Mesh, Mesh, Mesh];
  seen: number;
  hp: number;
  out: sq.Squirrel['out'];
  hitAt: number;
  phase: number;
}

interface Puff {
  mesh: Mesh;
  born: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const back = (t: number): number => (t >= 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The shadow falls this far right and this far toward the player for each unit of height. */
const SHADE_X = 0.5;
const SHADE_Z = 0.36;
const SHADE_Y = 0.03;

export function createLawn(canvas: HTMLCanvasElement, opts: { readonly campus: string; readonly reduced: boolean; readonly onEvent: (e: SceneEvent) => void }): LawnScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const world = new World();
  const camera = new PerspectiveCamera(34, 1, 1, 120);
  const campus = opts.campus;

  // ---- Paint: three flat bands of light, an ink hull, a flat ground, one shadow color -----------------
  const bands = new DataTexture(new Uint8Array([118, 196, 255]), 3, 1, RedFormat);
  bands.minFilter = NearestFilter;
  bands.magFilter = NearestFilter;
  bands.needsUpdate = true;
  const toon = new MeshToonMaterial({ vertexColors: true, gradientMap: bands });
  const ground = new MeshBasicMaterial({ vertexColors: true });
  const line = { value: 0.03 };
  const ink = new MeshBasicMaterial({ color: INK, side: BackSide });
  ink.onBeforeCompile = (shader) => {
    shader.uniforms['uLine'] = line;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 edge;\nuniform float uLine;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += edge * uLine;');
  };
  const shade = new MeshBasicMaterial({
    color: INK, transparent: true, opacity: 0.26, depthWrite: false,
    // Wherever two shadows overlap the ground is darkened once.
    stencilWrite: true, stencilRef: 1, stencilFunc: NotEqualStencilFunc, stencilZPass: ReplaceStencilOp, stencilFail: KeepStencilOp, stencilZFail: KeepStencilOp,
  });
  const fryPaint = new MeshToonMaterial({ color: FRY, gradientMap: bands });
  const ring = new MeshBasicMaterial({ color: '#ffffff' });
  const flatWhite = new MeshBasicMaterial({ color: '#ffffff' });
  const flatGold = new MeshBasicMaterial({ color: FRY });
  const flatDirt = new MeshBasicMaterial({ color: '#8f673c' });

  world.add(new AmbientLight(0xffffff, 1.4));
  const sun = new DirectionalLight(0xffffff, 1.85);
  sun.position.set(-SHADE_X, 1, -SHADE_Z).multiplyScalar(30);
  world.add(sun);

  const shadeMatrix = new Matrix4().set(1, SHADE_X, 0, -SHADE_X * SHADE_Y, 0, 0, 0, SHADE_Y, 0, SHADE_Z, 1, -SHADE_Z * SHADE_Y, 0, 0, 0, 1);

  const owned: Array<{ dispose(): void }> = [bands, toon, ground, ink, shade, fryPaint, ring, flatWhite, flatGold, flatDirt];
  const keep = <T extends BufferGeometry>(g: T): T => {
    owned.push(g);
    return g;
  };

  /** A lit thing: its color, its ink line, and (unless told not to) its shadow on the ground. */
  function solid(g: BufferGeometry, parent: Object3D, shadow = true): Mesh {
    const mesh = new Mesh(g, toon);
    const hull = new Mesh(g, ink);
    hull.frustumCulled = false;
    mesh.add(hull);
    parent.add(mesh);
    if (shadow) {
      const s = new Mesh(g, shade);
      s.matrixAutoUpdate = false;
      s.matrixWorldAutoUpdate = false;
      s.frustumCulled = false;
      s.renderOrder = 2;
      mesh.userData['shadow'] = s;
      world.add(s);
    }
    return mesh;
  }

  // ---- The ground ---------------------------------------------------------------------------------
  {
    const parts: BufferGeometry[] = [patch(GRASS_FAR, -60, -60, 60, 40, -0.02), patch(GRASS_OUT, -60, -HEDGE_Z - 1.6, 60, HEDGE_Z + 3, -0.01)];
    for (const s of [1, -1]) {
      const bandsOf = 10;
      for (let i = 0; i < bandsOf; i += 1) {
        const z0 = WALK + (i / bandsOf) * (EDGE_Z - WALK);
        const z1 = WALK + ((i + 1) / bandsOf) * (EDGE_Z - WALK);
        parts.push(patch(GRASS[i % 2] as string, -EDGE_X - 0.4, s * z0, EDGE_X + 0.4, s * z1, 0));
      }
      // Where feet have worn the grass down: at the walk, and round the tray.
      for (const [x, z, rx, rz, turn] of [[-2.9, 1.9, 0.9, 0.42, 0.2], [0.2, 1.75, 0.7, 0.34, -0.1], [3.2, 2.0, 0.95, 0.4, 0.15], [-4.2, 8.6, 0.8, 0.5, 0.5], [3.9, 8.9, 0.7, 0.4, -0.4]] as const) {
        parts.push(blot(DIRT, s * x, s * z, rx, rz, 0.004, turn));
      }
      // The blanket, in the campus's color, a little crooked.
      const center = toWorld(sq.TRAY, s === 1, new Vector3());
      const cols = 8;
      const rows = 6;
      const cw = 2.72 / cols;
      const ch = 2.04 / rows;
      const pale = `#${new Color(campus).lerp(new Color(PAPER), 0.55).getHexString()}`;
      for (let i = 0; i < cols; i += 1) {
        for (let j = 0; j < rows; j += 1) {
          const cell = patch(i % 2 && j % 2 ? campus : i % 2 || j % 2 ? pale : PAPER, (i - cols / 2) * cw, (j - rows / 2) * ch, (i + 1 - cols / 2) * cw, (j + 1 - rows / 2) * ch, 0.012);
          cell.applyMatrix4(mat.compose(va.set(center.x, 0, center.z), quat.setFromEuler(euler.set(0, s * 0.1, 0)), vb.setScalar(1)));
          parts.push(cell);
        }
      }
      for (const hole of sq.HOLES) {
        const p = toWorld(hole, s === 1, new Vector3());
        parts.push(blot('#a47d4b', p.x, p.z, 0.46, 0.4, 0.016), blot('#5d3f25', p.x, p.z, 0.3, 0.25, 0.02));
      }
    }
    parts.push(patch(CONCRETE, -60, -WALK, 60, WALK, 0.006));
    for (let x = -24; x <= 24; x += 1.62) parts.push(patch(JOINT, x - 0.025, -WALK, x + 0.025, WALK, 0.008));
    parts.push(patch(CURB, -60, WALK - 0.11, 60, WALK, 0.009), patch(CURB, -60, -WALK, 60, -WALK + 0.11, 0.009));
    // The paved round the figure stands in, and the path up to the hall's door.
    parts.push(blot(CONCRETE, -4.55, 0, 1.25, 1.25, 0.007), blot(JOINT, -4.55, 0, 1.05, 1.05, 0.0075), blot(CONCRETE, -4.55, 0, 1.0, 1.0, 0.008));
    parts.push(patch(CONCRETE, -1.1, -HEDGE_Z - 2.2, 1.1, -HEDGE_Z - 0.4, 0.006));
    const mesh = new Mesh(keep(join(parts)), ground);
    world.add(mesh);
  }

  // ---- What stands on it --------------------------------------------------------------------------
  {
    const parts: BufferGeometry[] = [];
    const add = (g: BufferGeometry, at: V3, turnY = 0, size = 1): void => {
      parts.push(placed(g, at, turnY, size));
    };
    const aBush = bush();
    const aTray = tray(campus);
    const sideHedge = hedge(EDGE_Z - WALK - 0.2);
    const endHedge = hedge(2 * HEDGE_X + 0.6);
    for (const s of [1, -1]) {
      const zMid = s * (WALK + (EDGE_Z - WALK) / 2 + 0.1);
      add(sideHedge, [-HEDGE_X, 0, zMid], Math.PI / 2);
      add(sideHedge, [HEDGE_X, 0, zMid], -Math.PI / 2);
      add(endHedge, [0, 0, s * HEDGE_Z], s === 1 ? 0 : Math.PI);
      // A bush where squirrels come out of the hedge.
      sq.SPOTS.forEach((spot, i) => {
        if (i < 3) return;
        const p = toWorld(spot, s === 1, new Vector3());
        const sideways = Math.abs(spot.x) === 100;
        add(aBush, [p.x + (sideways ? Math.sign(p.x) * 0.62 : 0), 0, p.z + (sideways ? 0 : Math.sign(p.z) * 0.55)], i * 1.3, 1.06);
      });
      const t = toWorld(sq.TRAY, s === 1, new Vector3());
      add(aTray, [t.x, 0.012, t.z], s === 1 ? 0.1 : Math.PI + 0.1);
    }
    const aPost = lamppost(campus);
    add(aPost, [4.55, 0, WALK - 0.22], 0);
    add(aPost, [4.55, 0, -WALK + 0.22], 0);
    add(aPost, [-7.4, 0, WALK - 0.22], Math.PI);
    add(aPost, [-7.4, 0, -WALK + 0.22], Math.PI);
    const aBench = bench();
    add(aBench, [-1.5, 0, -0.55], 0);
    add(aBench, [1.5, 0, 0.55], Math.PI);
    add(statue(), [-4.55, 0, 0], 0.35);
    add(hall(), [0, 0, -HEDGE_Z - 3.9], 0);
    // The mall's trees stand outside the hedges, and a magnolia or two among them.
    const elm = tree(false, 1);
    const tall = tree(false, 1.2);
    const magnolia = tree(true, 0.8);
    for (const [x, z, kind] of [[-8.2, 5.6, 0], [-8.6, -4.4, 1], [8.3, 6.6, 1], [8.4, -5.8, 0], [-8.0, 10.6, 2], [8.1, 1.4, 2], [-9.4, 0.4, 0], [9.6, -11.4, 1], [-9.2, -11.8, 2], [-6.9, -13.9, 0], [7.0, -14.2, 0]] as const) {
      add(kind === 0 ? elm : kind === 1 ? tall : magnolia, [x, 0, z], x * 1.7);
    }
    for (const g of [aBush, aTray, sideHedge, endHedge, aPost, aBench, elm, tall, magnolia]) g.dispose();
    const mesh = solid(keep(join(parts)), world);
    (mesh.userData['shadow'] as Mesh).matrixWorld.copy(shadeMatrix);
  }

  // ---- The fries: twenty to a tray, gone one at a time ------------------------------------------------
  const fryShape = keep(shape(BOX, FRY, [0, 0, 0], [0.075, 0.5, 0.075]));
  const frySeat = new Object3D();
  const trays = ([0, 1] as const).map((field) => {
    const fill = new InstancedMesh(fryShape, fryPaint, sq.FRIES);
    const hull = new InstancedMesh(fryShape, ink, sq.FRIES);
    for (const m of [fill, hull]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      world.add(m);
    }
    return { field, fill, hull, shown: -1, jolt: -1e9 };
  });
  function layFries(t: (typeof trays)[number], near: boolean, count: number, now: number): void {
    const c = toWorld(sq.TRAY, near, va);
    const turn = (near ? 0.1 : Math.PI + 0.1);
    const jolt = Math.max(0, 1 - (now - t.jolt) / 320);
    for (let i = 0; i < sq.FRIES; i += 1) {
      // Two rows of ten, each leaning its own way. The last ones in are the first to go.
      const col = i % 10;
      const row = i < 10 ? -1 : 1;
      const lean = Math.sin(i * 12.9898) * 0.5;
      const lx = (col - 4.5) * 0.086 + Math.sin(i * 7.1) * 0.012;
      const lz = row * 0.09 + Math.cos(i * 3.7) * 0.02;
      frySeat.position.set(c.x + lx * Math.cos(turn) + lz * Math.sin(turn), 0.42 + Math.abs(Math.sin(i * 4.4)) * 0.09 + jolt * 0.08 * Math.abs(Math.sin(i * 2.2 + now / 40)), c.z - lx * Math.sin(turn) + lz * Math.cos(turn));
      frySeat.rotation.set(lean * 0.36 + row * 0.12, turn, Math.cos(i * 5.3) * 0.3);
      frySeat.scale.setScalar(1);
      frySeat.updateMatrix();
      t.fill.setMatrixAt(i, frySeat.matrix);
      t.hull.setMatrixAt(i, frySeat.matrix);
    }
    t.fill.count = count;
    t.hull.count = count;
    t.fill.instanceMatrix.needsUpdate = true;
    t.hull.instanceMatrix.needsUpdate = true;
  }

  // ---- Squirrels, kept and reused -------------------------------------------------------------------
  type Pieces = { readonly body: BufferGeometry; readonly head: BufferGeometry; readonly tail: BufferGeometry };
  const shapes = new Map<sq.Kind, Pieces>();
  const shapeOf = (kind: sq.Kind): Pieces => {
    let s = shapes.get(kind);
    if (!s) {
      s = { body: keep(squirrelBody(kind, campus)), head: keep(squirrelHead(kind, campus)), tail: keep(squirrelTail(kind)) };
      shapes.set(kind, s);
    }
    return s;
  };
  /** A squirrel's joints, wherever one is put together: the lawn, or a card's picture. */
  function jointed(kind: sq.Kind): { tilt: Group; neck: Group; tailPivot: Group } {
    const k = LOOK[kind];
    const s = k.scale * BIG;
    const n = neckOf(k);
    const tilt = new Group();
    tilt.position.set(HAUNCH[0] * s, HAUNCH[1] * s, HAUNCH[2] * s);
    const neck = new Group();
    neck.position.set((n[0] - HAUNCH[0]) * s, (n[1] - HAUNCH[1]) * s, (n[2] - HAUNCH[2]) * s);
    const tailPivot = new Group();
    tailPivot.position.set((TAIL_ROOT[0] - HAUNCH[0]) * s, (TAIL_ROOT[1] * k.fat - HAUNCH[1]) * s, (TAIL_ROOT[2] * k.long - HAUNCH[2]) * s);
    tilt.add(neck, tailPivot);
    return { tilt, neck, tailPivot };
  }
  const moundShape = keep(mound());
  const carried = keep(shape(BOX, FRY, [0, 0, 0], [0.42, 0.07, 0.07]));
  const visuals = new Map<number, Visual>();
  const spare = new Map<sq.Kind, Visual[]>();

  function make(kind: sq.Kind): Visual {
    const k = LOOK[kind];
    const g = shapeOf(kind);
    const root = new Group();
    const { tilt, neck, tailPivot } = jointed(kind);
    root.add(tilt);
    const body = solid(g.body, tilt);
    const head = solid(g.head, neck);
    const tail = solid(g.tail, tailPivot);
    const fry = new Mesh(carried, fryPaint);
    fry.position.set(0, 0.02 * k.head * k.scale * BIG, 0.5 * k.head * k.scale * BIG);
    fry.visible = false;
    neck.add(fry);
    let hill: Mesh | null = null;
    if (kind === 'digger') {
      hill = solid(moundShape, world, false);
      hill.visible = false;
    }
    world.add(root);
    return { id: -1, kind, root, tilt, body, neck, head, tailPivot, tail, fry, mound: hill, shadows: [body.userData['shadow'] as Mesh, head.userData['shadow'] as Mesh, tail.userData['shadow'] as Mesh], seen: 0, hp: 0, out: null, hitAt: -1e9, phase: 0 };
  }

  function show(v: Visual, on: boolean): void {
    v.root.visible = on;
    for (const s of v.shadows) s.visible = on;
  }

  function take(q: sq.Squirrel): Visual {
    const v = spare.get(q.kind)?.pop() ?? make(q.kind);
    v.id = q.id;
    v.hp = q.hp;
    v.out = q.out;
    v.hitAt = -1e9;
    v.phase = (q.id * 0.618) % 1;
    v.fry.visible = false;
    visuals.set(q.id, v);
    return v;
  }

  function release(v: Visual): void {
    show(v, false);
    if (v.mound) v.mound.visible = false;
    visuals.delete(v.id);
    const list = spare.get(v.kind) ?? [];
    list.push(v);
    spare.set(v.kind, list);
  }

  // ---- Bits that fly ---------------------------------------------------------------------------------
  const starShape = keep(star());
  const crumb = keep(new SphereGeometry(0.07, 5, 4));
  const puffs: Puff[] = [];
  const idle: Mesh[] = [];
  function burst(at: Vector3, paint: MeshBasicMaterial, n: number, now: number, speed = 1): void {
    if (opts.reduced) n = Math.min(n, 2);
    for (let i = 0; i < n; i += 1) {
      const mesh = idle.pop() ?? new Mesh(starShape, paint);
      mesh.geometry = paint === flatWhite ? starShape : crumb;
      mesh.material = paint;
      mesh.position.copy(at);
      mesh.visible = true;
      if (!mesh.parent) world.add(mesh);
      const a = (i / n) * Math.PI * 2 + now * 0.01;
      puffs.push({ mesh, born: now, life: 380 + (i % 3) * 90, vx: Math.cos(a) * 2.6 * speed, vy: 3.2 + (i % 2) * 1.4, vz: Math.sin(a) * 2.6 * speed });
    }
  }

  // The ring under the squirrel the keyboard is aimed at.
  const aimRing = new Mesh(keep(new TorusGeometry(0.62, 0.05, 6, 24)), ring);
  aimRing.rotation.x = Math.PI / 2;
  aimRing.visible = false;
  world.add(aimRing);

  // ---- The camera -------------------------------------------------------------------------------------
  // The lobby looks down the lawn from over the near hedge: the tray, the walk, the hall behind.
  const lobby = { pos: new Vector3(6, 7.5, 16.5), look: new Vector3(-0.3, 0, 4.2), fov: 40 };
  const eye = { pos: lobby.pos.clone(), look: lobby.look.clone(), fov: lobby.fov };
  const play = { pos: new Vector3(), look: new Vector3(), fov: 30 };
  let blend = 0;
  let width = 0;
  let height = 0;
  let fitKey = '';
  const probe = new PerspectiveCamera();
  const corner = new Vector3();

  /** Over the lawn, as close as shows both lawns between the page's bars. */
  function fit(top: number, bottom: number): void {
    const key = `${width}x${height}:${top}:${bottom}`;
    if (key === fitKey || !width || !height) return;
    fitKey = key;
    const pitch = 0.98;
    const dir = va.set(0, Math.sin(pitch), Math.cos(pitch)).clone();
    probe.fov = play.fov;
    probe.aspect = width / height;
    probe.near = 1;
    probe.far = 200;
    probe.updateProjectionMatrix();
    const yTop = 1 - (2 * (top + 6)) / height;
    const yBottom = -1 + (2 * (bottom + 4)) / height;
    const points: V3[] = [[-HEDGE_X - 0.5, 0, HEDGE_Z + 0.2], [HEDGE_X + 0.5, 0, HEDGE_Z + 0.2], [-HEDGE_X - 0.5, 0.9, -HEDGE_Z - 0.3], [HEDGE_X + 0.5, 0.9, -HEDGE_Z - 0.3]];
    const tryAt = (dist: number): { ok: boolean; z: number } => {
      // Slide along the lawn until the two ends sit evenly between the bars, then see if the sides fit.
      let z = 0;
      let ok = false;
      for (let pass = 0; pass < 12; pass += 1) {
        probe.position.set(0, 0, z).addScaledVector(dir, dist);
        probe.lookAt(0, 0, z);
        probe.updateMatrixWorld();
        let lo = Infinity;
        let hi = -Infinity;
        let wide = 0;
        for (const p of points) {
          corner.set(p[0], p[1], p[2]).project(probe);
          lo = Math.min(lo, corner.y);
          hi = Math.max(hi, corner.y);
          wide = Math.max(wide, Math.abs(corner.x));
        }
        ok = wide <= 1 && hi - lo <= yTop - yBottom;
        const off = (hi + lo) / 2 - (yTop + yBottom) / 2;
        if (Math.abs(off) < 0.002) break;
        z -= off * dist * 0.36;
      }
      return { ok, z };
    };
    let near = 8;
    let far = 140;
    for (let i = 0; i < 22; i += 1) {
      const mid = (near + far) / 2;
      if (tryAt(mid).ok) far = mid;
      else near = mid;
    }
    const best = tryAt(far);
    play.look.set(0, 0, best.z);
    play.pos.set(0, 0, best.z).addScaledVector(dir, far);
  }

  function resize(): void {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === width && h === height) return;
    width = w;
    height = h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
  }

  const point = new Vector3();
  function onCanvas(p: Vector3): { x: number; y: number } {
    point.copy(p).project(camera);
    return { x: (point.x * 0.5 + 0.5) * width, y: (0.5 - point.y * 0.5) * height };
  }

  // ---- One frame --------------------------------------------------------------------------------------
  const reach: Array<{ id: number; x: number; y: number; r: number }> = [];
  const from = new Vector3();
  const to = new Vector3();
  const here = new Vector3();
  const head = new Vector3();
  let last = 0;
  let frames = 0;
  let shakeAt = -1e9;
  let lastSends: [number, number] = [0, 0];
  let lastSeed = -1;

  function drawSquirrel(q: sq.Squirrel, state: sq.State, f: Frame): void {
    const at = state.at;
    const near = q.field === f.seat;
    let v = visuals.get(q.id);
    // One that came on its own is nowhere until it shows.
    if (q.sentAt === null && at < q.bornAt) {
      if (v) release(v);
      return;
    }
    if (!v) v = take(q);
    v.seen = frames;
    const k = LOOK[q.kind];
    const big = k.scale * BIG;
    const digger = q.kind === 'digger';
    const spot = ((digger ? sq.HOLES : sq.SPOTS)[q.spot] ?? sq.TRAY) as sq.Point;
    toWorld(spot, near, from);
    toWorld(sq.TRAY, near, to);
    const t = f.now / 1000 + v.phase * 7;
    let x = from.x;
    let z = from.z;
    let y = 0;
    let yaw = Math.atan2(to.x - from.x, to.z - from.z);
    let pitch = 0;
    let tailLean = -0.28;
    let look = 0;
    let size = 1;
    let squash = 1;
    let sink = 0;
    let visible = true;
    const stride = (ms: number): number => (ms / k.stride) % 1;
    const bound = (phase: number): void => {
      y = Math.abs(Math.sin(phase * Math.PI)) * k.hop * big;
      pitch = -0.16 * Math.cos(phase * Math.PI * 2) * (q.kind === 'chonk' ? 0.4 : 1);
      squash = 1 + 0.1 * Math.sin(phase * Math.PI * 2);
      tailLean = -0.28 + 0.14 * Math.sin(phase * Math.PI * 2);
    };

    if (q.out === 'tapped') {
      const since = at - q.outAt;
      const p = sq.place(q, at);
      toWorld(p, near, here);
      x = here.x;
      z = here.z;
      // Flattened, then flung.
      const fling = ease(since / 420);
      squash = since < 110 ? mix(1, 0.4, since / 110) : mix(0.4, 1.1, ease((since - 110) / 160));
      y = Math.sin(fling * Math.PI) * 1.1;
      yaw += fling * 9;
      size = since < 260 ? 1 : Math.max(0, 1 - (since - 260) / 180);
      visible = since < 440;
    } else if (q.out === 'bit') {
      // Off with a fry, back the way it came, faster than it arrived.
      const since = at - q.outAt;
      const go = ease(Math.min(1, since / 1050));
      x = mix(to.x, from.x, go);
      z = mix(to.z, from.z, go);
      yaw += Math.PI;
      bound(stride(since * 1.5));
      v.fry.visible = true;
      size = since > 1050 ? Math.max(0, 1 - (since - 1050) / 200) : 1;
      visible = since < 1250;
      if (digger) sink = -ease(Math.max(0, (since - 700) / 350)) * 0.7 * big;
    } else if (q.out === 'left') {
      // The student strolls on past the tray.
      const since = at - q.outAt;
      const far = since / 1500;
      x = to.x + Math.sin(yaw) * far * 2.4;
      z = to.z + Math.cos(yaw) * far * 2.4;
      pitch = -0.85;
      tailLean = 0.2;
      y = Math.abs(Math.sin(stride(since) * Math.PI)) * 0.05;
      size = Math.max(0, Math.min(1, (1500 - since) / 260));
    } else if (at < q.bornAt) {
      // Sent, and on its way over the walk.
      const p = sq.place(q, at);
      toWorld(p, near, here);
      x = here.x;
      z = here.z;
      yaw = near ? 0 : Math.PI;
      if (digger) visible = false;
      else if (q.kind === 'hoodie') {
        pitch = -0.85;
        tailLean = 0.2;
        y = Math.abs(Math.sin(stride(at - (q.sentAt ?? 0)) * Math.PI)) * 0.05;
      } else bound(stride(at - (q.sentAt ?? 0)));
      size = Math.min(1, (at - (q.sentAt ?? 0)) / 200);
    } else if (at < q.goAt) {
      // Up on its haunches at the edge, looking about.
      const since = at - q.bornAt;
      pitch = -0.9;
      tailLean = 0.22 + 0.08 * Math.sin(t * 5);
      look = Math.sin(since / 120) * 0.7;
      size = q.sentAt === null ? back(Math.min(1, since / 190)) : 1;
      if (digger) sink = -mix(0.62, 0.3, ease(since / Math.max(1, q.goAt - q.bornAt))) * big;
    } else {
      const run = (at - q.goAt) / Math.max(1, q.hitAt - q.goAt);
      x = mix(from.x, to.x, run);
      z = mix(from.z, to.z, run);
      if (q.kind === 'hoodie') {
        // A student walks. Upright, hands in the pocket, in no hurry.
        pitch = -0.85;
        tailLean = 0.2 + 0.1 * Math.sin(t * 4);
        y = Math.abs(Math.sin(stride(at - q.goAt) * Math.PI)) * 0.05;
        yaw += Math.sin((at - q.goAt) / 260) * 0.08;
      } else {
        bound(stride(at - q.goAt));
        if (q.kind === 'chonk') v.tilt.rotation.z = Math.sin(((at - q.goAt) / k.stride) * Math.PI) * 0.1;
        if (digger) sink = -Math.max(0, 0.3 - (at - q.goAt) / 300) * big;
      }
    }
    if (f.party && !q.out && at >= q.bornAt) {
      y += Math.abs(Math.sin(t * 6)) * 0.3;
      pitch = -0.9;
      tailLean = 0.2;
    }
    // A tap that did not finish it: it flinches.
    const flinch = Math.max(0, 1 - (f.now - v.hitAt) / 220);
    if (flinch > 0) squash *= 1 - 0.3 * Math.sin(flinch * Math.PI);
    // A chonk loses air with every tap.
    if (q.kind === 'chonk') size *= 0.8 + 0.2 * (q.hp / sq.KIND.chonk.hp);

    show(v, visible && size > 0.01);
    v.root.position.set(x, y + sink, z);
    v.root.rotation.y = yaw;
    v.root.scale.setScalar(Math.max(0.01, size));
    v.tilt.rotation.x = pitch;
    v.neck.rotation.set(-pitch * 0.92, look, 0);
    if (q.kind !== 'chonk' || q.out || at < q.goAt) v.tilt.rotation.z = 0;
    v.tilt.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    v.tailPivot.rotation.x = tailLean - pitch + Math.sin(t * 9) * 0.05;
    v.tailPivot.rotation.z = Math.sin(t * 6.5) * 0.12;

    if (v.mound) {
      // Its hill is there from the moment it is sent until it is gone.
      const grown = q.sentAt === null ? 1 : ease((at - q.sentAt) / Math.max(1, q.bornAt - q.sentAt));
      const gone = q.out ? Math.max(0, 1 - (at - q.outAt) / 900) : 1;
      v.mound.visible = grown * gone > 0.02;
      v.mound.position.set(from.x, 0, from.z);
      const tremble = !q.out && at < q.goAt ? 1 + Math.sin(f.now / 38) * 0.05 * grown : 1;
      v.mound.scale.set(grown * gone * tremble, grown * gone * (2 - tremble), grown * gone * tremble);
    }

    // What just happened to it, since the last frame.
    head.set(x, 0.55 * big, z);
    if (q.hp < v.hp && !q.out) {
      v.hitAt = f.now;
      burst(head, flatWhite, 4, f.now, 0.7);
      if (near) {
        const c = onCanvas(head);
        opts.onEvent({ t: 'word', x: c.x, y: c.y, text: String(q.hp), tone: 'plain' });
        opts.onEvent({ t: 'thump' });
      }
    }
    if (q.out && v.out === null) {
      const c = onCanvas(head);
      if (q.out === 'tapped') {
        burst(head, flatWhite, 7, f.now);
        if (near && q.kind === 'hoodie') {
          opts.onEvent({ t: 'word', x: c.x, y: c.y, text: `-${sq.HOODIE_COST}`, tone: 'bad' });
          opts.onEvent({ t: 'bitten' });
          shakeAt = f.now;
        } else if (near) {
          opts.onEvent({ t: 'acorn', x: c.x, y: c.y, n: sq.KIND[q.kind].bounty });
          opts.onEvent({ t: 'thump' });
        }
      } else if (q.out === 'bit') {
        toWorld(sq.TRAY, near, here).setY(0.5);
        burst(here, flatGold, 6, f.now, 0.8);
        const tr = trays[q.field] as (typeof trays)[number];
        tr.jolt = f.now;
        const tc = onCanvas(here);
        opts.onEvent({ t: 'word', x: tc.x, y: tc.y, text: `-${sq.KIND[q.kind].bite}`, tone: near ? 'bad' : 'good' });
        if (near) {
          opts.onEvent({ t: 'bitten' });
          shakeAt = f.now;
        }
      }
    }
    if (digger && !q.out && v.hp === q.hp && at >= q.goAt && at - q.goAt < 40) burst(head.set(from.x, 0.2, from.z), flatDirt, 5, f.now, 0.6);
    v.hp = q.hp;
    v.out = q.out;

    if (near && !q.out && at >= q.bornAt && visible) {
      head.set(x, y + 0.42 * big, z);
      const c = onCanvas(head);
      here.set(x + 0.5 * big, y + 0.42 * big, z);
      const edge = onCanvas(here);
      reach.push({ id: q.id, x: c.x, y: c.y, r: Math.max(30, Math.abs(edge.x - c.x) * 1.5 + 10) });
      if (f.aim === q.id) {
        aimRing.visible = true;
        aimRing.position.set(x, 0.05, z);
        aimRing.scale.setScalar(big * (1 + Math.sin(f.now / 120) * 0.06));
      }
    }
  }

  function frame(f: Frame): void {
    resize();
    if (!width || !height) return;
    const dt = Math.min(0.1, last ? (f.now - last) / 1000 : 0);
    last = f.now;
    frames += 1;
    fit(f.top, f.bottom);

    // The camera: down from the lobby's look to over the lawn, and back.
    const want = f.mode === 'play' ? 1 : 0;
    blend = opts.reduced ? want : blend + Math.sign(want - blend) * Math.min(Math.abs(want - blend), dt / 1.5);
    const b = ease(blend);
    const drift = opts.reduced ? 0 : Math.sin(f.now / 5200) * 0.5 * (1 - b);
    eye.pos.lerpVectors(lobby.pos, play.pos, b);
    eye.pos.x += drift;
    eye.look.lerpVectors(lobby.look, play.look, b);
    eye.fov = mix(lobby.fov, play.fov, b);
    const shake = opts.reduced ? 0 : Math.max(0, 1 - (f.now - shakeAt) / 260);
    camera.position.copy(eye.pos);
    if (shake > 0) camera.position.x += Math.sin(f.now / 14) * 0.16 * shake;
    camera.fov = eye.fov;
    camera.lookAt(eye.look);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    reach.length = 0;
    aimRing.visible = false;
    const state = f.state;
    if (state) {
      if (state.seed !== lastSeed) {
        // Another match: nothing carries over.
        lastSeed = state.seed;
        lastSends = [state.sides[0].sends, state.sides[1].sends];
        for (const v of [...visuals.values()]) release(v);
      }
      for (const q of state.squirrels) drawSquirrel(q, state, f);
      for (const t of trays) {
        const side = state.sides[t.field];
        const jolting = f.now - t.jolt < 340;
        if (t.shown !== side.fries || jolting || t.field !== trays.indexOf(t)) layFries(t, t.field === f.seat, side.fries, f.now);
        t.shown = jolting ? -1 : side.fries;
      }
      for (const seat of [0, 1] as const) {
        if (state.sides[seat].sends > lastSends[seat] && seat === f.seat) opts.onEvent({ t: 'sent' });
        lastSends[seat] = state.sides[seat].sends;
      }
    }
    for (const v of [...visuals.values()]) if (v.seen !== frames) release(v);

    for (let i = puffs.length - 1; i >= 0; i -= 1) {
      const p = puffs[i] as Puff;
      const age = (f.now - p.born) / p.life;
      if (age >= 1) {
        p.mesh.visible = false;
        idle.push(p.mesh);
        puffs.splice(i, 1);
        continue;
      }
      p.vy -= 12 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.set(age * 6, age * 4, 0);
      p.mesh.scale.setScalar(1 - age * age);
    }

    // Each squirrel's shadow is the squirrel itself, laid flat along the light.
    world.updateMatrixWorld();
    for (const v of visuals.values()) {
      if (!v.root.visible) continue;
      v.shadows[0].matrixWorld.multiplyMatrices(shadeMatrix, v.body.matrixWorld);
      v.shadows[1].matrixWorld.multiplyMatrices(shadeMatrix, v.head.matrixWorld);
      v.shadows[2].matrixWorld.multiplyMatrices(shadeMatrix, v.tail.matrixWorld);
    }
    // The ink line keeps its weight on the screen whether the camera is near or far.
    line.value = mix(0.024, 0.034, b);
    renderer.render(world, camera);
  }

  function pick(x: number, y: number): number | null {
    let best: number | null = null;
    let bestScore = 1;
    for (const r of reach) {
      const score = Math.hypot(r.x - x, r.y - y) / r.r;
      if (score < bestScore) {
        bestScore = score;
        best = r.id;
      }
    }
    return best;
  }

  function trayPoint(): { x: number; y: number } {
    return onCanvas(toWorld(sq.TRAY, true, here).setY(0.5));
  }

  function portraits(): Readonly<Record<sq.Kind, string>> {
    const out = {} as Record<sq.Kind, string>;
    const booth = new World();
    booth.add(new AmbientLight(0xffffff, 1.4));
    const key = new DirectionalLight(0xffffff, 1.85);
    key.position.set(-3, 6, 5);
    booth.add(key);
    const lens = new PerspectiveCamera(26, 1, 0.1, 40);
    const frameBox = new Box3();
    renderer.setPixelRatio(1);
    renderer.setSize(192, 192, false);
    line.value = 0.03;
    for (const kind of Object.keys(LOOK) as sq.Kind[]) {
      const g = shapeOf(kind);
      const root = new Group();
      root.rotation.y = -0.6;
      const { tilt, neck, tailPivot } = jointed(kind);
      tilt.rotation.x = -0.85;
      neck.rotation.x = 0.8;
      tailPivot.rotation.x = 0.95;
      for (const [piece, joint] of [[g.body, tilt], [g.head, neck], [g.tail, tailPivot]] as const) {
        const mesh = new Mesh(piece, toon);
        mesh.add(new Mesh(piece, ink));
        joint.add(mesh);
      }
      root.add(tilt);
      booth.add(root);
      booth.updateMatrixWorld(true);
      const box = frameBox.setFromObject(root);
      const mid = box.getCenter(va);
      const reach = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 0.58;
      const away = reach / Math.tan((lens.fov * Math.PI) / 360);
      lens.position.set(mid.x + away * 0.1, mid.y + away * 0.3, mid.z + away * 0.95);
      lens.lookAt(mid);
      renderer.render(booth, lens);
      out[kind] = canvas.toDataURL('image/png');
      booth.remove(root);
    }
    // The next frame sizes the canvas for the lawn again.
    width = 0;
    height = 0;
    return out;
  }

  function dispose(): void {
    for (const o of owned) o.dispose();
    renderer.dispose();
  }

  for (const t of trays) layFries(t, t.field === 0, sq.FRIES, 0);
  return { frame, pick, trayPoint, portraits, dispose };
}
