// apps/web — the Squirrels lawn, drawn in three.js (docs/SQUIRRELS.md §7). Everything is built here
// from plain shapes: no model files, no textures, no photographs. Flat color in three bands, an ink
// line around every form, and one hard shadow that falls down and to the right, like the rest of
// Afterclass. The place is the College Avenue lawn as a student would sketch it: two lawns either
// side of a walk, a bronze figure on a stone base, lampposts with banners, hedges, a brick hall.
//
// The scene draws a match's state and nothing else: it never decides anything. `frame` is given the
// state as of now and shows it; what changed since the last frame (a tap landing, a fry gone) is
// read off the two states and turned into a puff of stars here and a note to the page (`onEvent`).
import { AmbientLight, Box3, type BufferGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DynamicDrawUsage, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshToonMaterial, Object3D, PerspectiveCamera, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer, Scene as World } from 'three';
import { squirrels as sq, type duel } from '@quad/core';
import { BALL, BEAD, BOX, CONE, DOME, INK, PAPER, ROOF, TUBE, back, blot, bold, ease, euler, join, mat, mix, paints, patch, placed, quat, shape, va, vb, type V3 } from './toon';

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
  balloon: { fur: '#5d86b8', dark: '#426795', belly: '#eef4fb', tail: '#7ba1cd', tip: '#d3e3f4', scale: 0.86, fat: 0.94, long: 0.9, head: 1.14, stride: 400, hop: 0 },
  coat: { fur: '#d7ab7c', dark: '#b98958', belly: '#fff6e6', tail: '#e6c096', tip: '#fff6e6', scale: 1.34, fat: 1, long: 1, head: 0.94, stride: 420, hop: 0.06 },
  goose: { fur: '#8c7460', dark: '#3a3230', belly: '#efe4d0', tail: '#3a3230', tip: '#ffffff', scale: 1.3, fat: 1, long: 1, head: 1, stride: 360, hop: 0.05 },
};
/** The ones that get about on two feet: upright, and walking. */
const UPRIGHT: readonly sq.Kind[] = ['hoodie', 'coat'];
/** How high a balloon carries its squirrel. */
const ALOFT = 1.15;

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
function squirrelBody(kind: sq.Kind, campus: string): BufferGeometry {
  const k = LOOK[kind];
  if (kind === 'goose') return sized(k, gooseBody(k), HAUNCH);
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
  if (kind === 'coat') {
    // Three in a trench coat. The one in the middle can see out between the buttons.
    const cloth = '#c79a5b';
    const fold = '#a57a40';
    parts.push(
      shape(BALL, cloth, [0, 0.31, -0.02], [0.36, 0.33, 0.43]),
      shape(TUBE, fold, [0, 0.3, 0.02], [0.372, 0.075, 0.35], [Math.PI / 2, 0, 0]),
      shape(BOX, '#ffcf40', [0, -0.02, 0.05], [0.13, 0.06, 0.12]),
      shape(BALL, fold, [0.15, 0.4, 0.3], [0.15, 0.1, 0.12]),
      shape(BALL, fold, [-0.15, 0.4, 0.3], [0.15, 0.1, 0.12]),
      shape(BALL, INK, [0, 0.03, 0.2], [0.17, 0.06, 0.09]),
      shape(BEAD, '#ffffff', [0.065, -0.005, 0.22], 0.05),
      shape(BEAD, '#ffffff', [-0.065, -0.005, 0.22], 0.05),
      shape(BEAD, INK, [0.065, -0.04, 0.235], 0.026),
      shape(BEAD, INK, [-0.065, -0.04, 0.235], 0.026),
    );
  }
  return sized(k, join(parts), HAUNCH);
}

/** A finished piece at its squirrel's size, turning on `joint`. */
function sized(k: Look, piece: BufferGeometry, joint: V3 = [0, 0, 0]): BufferGeometry {
  const g = bold(piece);
  const s = k.scale * BIG;
  g.translate(-joint[0], -joint[1], -joint[2]);
  g.scale(s, s, s);
  return g;
}

/** A goose off the river: all breast, and a neck like a periscope. */
function gooseBody(k: Look): BufferGeometry {
  return join([
    shape(BALL, k.fur, [0, 0.34, -0.04], [0.29, 0.26, 0.42]),
    shape(BALL, k.belly, [0, 0.28, 0.16], [0.24, 0.22, 0.27]),
    shape(BALL, '#75604f', [0.24, 0.38, -0.08], [0.09, 0.17, 0.33], [0.15, 0, 0]),
    shape(BALL, '#75604f', [-0.24, 0.38, -0.08], [0.09, 0.17, 0.33], [0.15, 0, 0]),
    shape(TUBE, '#ee8a1d', [0.11, 0.08, 0.02], [0.03, 0.18, 0.03]),
    shape(TUBE, '#ee8a1d', [-0.11, 0.08, 0.02], [0.03, 0.18, 0.03]),
    shape(BEAD, '#ee8a1d', [0.11, 0.025, 0.08], [0.08, 0.025, 0.12]),
    shape(BEAD, '#ee8a1d', [-0.11, 0.025, 0.08], [0.08, 0.025, 0.12]),
  ]);
}

function gooseHead(k: Look): BufferGeometry {
  return join([
    shape(BALL, k.dark, [0, 0.08, 0.03], [0.1, 0.16, 0.1]),
    shape(BALL, k.dark, [0, 0.28, 0.06], [0.085, 0.18, 0.085]),
    shape(BALL, k.dark, [0, 0.48, 0.08], [0.085, 0.16, 0.085]),
    shape(BALL, k.dark, [0, 0.62, 0.13], [0.13, 0.12, 0.17]),
    shape(BALL, '#ffffff', [0, 0.585, 0.12], [0.145, 0.07, 0.1]),
    shape(CONE, '#ee8a1d', [0, 0.6, 0.35], [0.07, 0.2, 0.05], [Math.PI / 2, 0, 0]),
    shape(BEAD, '#ffffff', [0.1, 0.67, 0.2], 0.04),
    shape(BEAD, '#ffffff', [-0.1, 0.67, 0.2], 0.04),
    shape(BEAD, INK, [0.12, 0.67, 0.225], 0.025),
    shape(BEAD, INK, [-0.12, 0.67, 0.225], 0.025),
  ]);
}

/** The head, turning on its neck. */
function squirrelHead(kind: sq.Kind, campus: string): BufferGeometry {
  const k = LOOK[kind];
  if (kind === 'goose') return sized(k, gooseHead(k));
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
  if (kind === 'balloon') {
    // Tied on behind, so it can see where it is going.
    parts.push(
      shape(BALL, '#ff4d5e', [0, 1.14, -0.3], [0.44, 0.5, 0.44]),
      shape(BEAD, '#ffb3ba', [-0.16, 1.34, -0.02], [0.08, 0.12, 0.06]),
      shape(CONE, '#d92b3c', [0, 0.63, -0.3], [0.08, 0.1, 0.08]),
      shape(TUBE, PAPER, [0, 0.36, -0.2], [0.018, 0.5, 0.018], [-0.36, 0, 0]),
    );
  }
  if (kind === 'coat') {
    parts.push(shape(TUBE, '#6b4a2a', [0, 0.32 * h, 0.13 * h], [0.4, 0.035, 0.4], [0.12, 0, 0]), shape(TUBE, '#6b4a2a', [0, 0.42 * h, 0.12 * h], [0.22, 0.2, 0.22], [0.12, 0, 0]), shape(TUBE, '#2c1f1a', [0, 0.37 * h, 0.125 * h], [0.228, 0.06, 0.228], [0.12, 0, 0]));
  }
  return sized(k, join(parts));
}

function squirrelTail(kind: sq.Kind): BufferGeometry {
  const k = LOOK[kind];
  if (kind === 'goose') return sized(k, join([shape(BALL, k.tip, [0, 0.12, -0.12], [0.16, 0.08, 0.14]), shape(CONE, k.tail, [0, 0.16, -0.26], [0.16, 0.24, 0.06], [-1.25, 0, 0])]));
  const w = kind === 'sprinter' ? 0.84 : kind === 'chonk' ? 0.9 : kind === 'baby' ? 0.92 : 1;
  return sized(
    k,
    join([
      shape(BALL, k.tail, [0, 0.04, -0.1], 0.15 * w),
      shape(BALL, k.tail, [0, 0.18, -0.25], 0.21 * w),
      shape(BALL, k.tail, [0, 0.38, -0.33], 0.27 * w),
      shape(BALL, k.tail, [0, 0.58, -0.3], 0.28 * w),
      shape(BALL, k.tip, [0, 0.76, -0.18], 0.24 * w),
      shape(BALL, k.tip, [0, 0.85, -0.01], 0.17 * w),
    ]),
  );
}

// ---- Guards ------------------------------------------------------------------------------------------

/** What stands on a lawn for its player. The part that moves is apart from the part that stays. */
interface GuardPieces {
  readonly still: BufferGeometry;
  readonly moving: BufferGeometry | null;
}

/** A beagle sitting up, facing +z. The head turns. */
function beagle(campus: string): GuardPieces {
  const tan = '#c9803f';
  const black = '#33302f';
  const still = join([
    shape(BALL, PAPER, [0, 0.34, 0.04], [0.27, 0.36, 0.29]),
    shape(BALL, black, [0, 0.42, -0.1], [0.28, 0.31, 0.25]),
    shape(BALL, tan, [0.2, 0.18, -0.1], [0.16, 0.18, 0.22]),
    shape(BALL, tan, [-0.2, 0.18, -0.1], [0.16, 0.18, 0.22]),
    shape(BEAD, PAPER, [0.13, 0.16, 0.24], [0.075, 0.17, 0.085]),
    shape(BEAD, PAPER, [-0.13, 0.16, 0.24], [0.075, 0.17, 0.085]),
    shape(BEAD, PAPER, [0.13, 0.04, 0.3], [0.09, 0.05, 0.11]),
    shape(BEAD, PAPER, [-0.13, 0.04, 0.3], [0.09, 0.05, 0.11]),
    shape(BEAD, black, [0, 0.3, -0.38], [0.05, 0.05, 0.16], [0.9, 0, 0]),
    shape(BEAD, PAPER, [0, 0.43, -0.46], 0.06),
    shape(TUBE, campus, [0, 0.62, 0.02], [0.19, 0.07, 0.19]),
    shape(BEAD, '#ffcf40', [0, 0.57, 0.21], 0.055),
  ]);
  const moving = join([
    shape(BALL, tan, [0, 0.19, 0.04], [0.26, 0.24, 0.26]),
    shape(BALL, PAPER, [0, 0.13, 0.24], [0.13, 0.11, 0.17]),
    shape(BALL, PAPER, [0, 0.27, 0.21], [0.055, 0.14, 0.09]),
    shape(BEAD, INK, [0, 0.18, 0.41], [0.065, 0.05, 0.05]),
    shape(BEAD, '#ff8fa0', [0, 0.05, 0.33], [0.05, 0.02, 0.08]),
    shape(BEAD, INK, [0.115, 0.25, 0.25], 0.045),
    shape(BEAD, INK, [-0.115, 0.25, 0.25], 0.045),
    shape(BALL, '#8f5426', [0.26, 0.12, 0.02], [0.075, 0.23, 0.13], [0, 0, 0.22]),
    shape(BALL, '#8f5426', [-0.26, 0.12, 0.02], [0.075, 0.23, 0.13], [0, 0, -0.22]),
  ]);
  still.scale(1.7, 1.7, 1.7);
  moving.scale(1.7, 1.7, 1.7);
  return { still: bold(still), moving: bold(moving) };
}
const BEAGLE_NECK = 0.64 * 1.7;

/** A lawn sprinkler: the head goes round and throws water off both ends. */
function sprinkler(near = false): GuardPieces {
  const drops: BufferGeometry[] = [];
  for (const side of [1, -1]) {
    for (let i = 0; i < (near ? 2 : 5); i += 1) {
      const out = 0.55 + i * (near ? 0.2 : 0.34);
      drops.push(shape(BEAD, i % 2 ? '#e4f6ff' : '#8fd6ff', [side * out, 0.5 + Math.sin((i / 4) * Math.PI) * 0.3 - i * 0.05, side * i * 0.1], 0.1 - i * 0.008));
    }
  }
  const pieces = {
    still: bold(join([shape(CONE, IRON, [0.18, 0.14, 0.1], [0.05, 0.4, 0.05], [0, 0, 0.9]), shape(CONE, IRON, [-0.18, 0.14, 0.1], [0.05, 0.4, 0.05], [0, 0, -0.9]), shape(CONE, IRON, [0, 0.14, -0.2], [0.05, 0.4, 0.05], [-0.9, 0, 0]), shape(TUBE, '#2f9e58', [0, 0.3, 0], [0.13, 0.3, 0.13])])),
    moving: bold(join([shape(TUBE, '#ffcf40', [0, 0.5, 0], [0.16, 0.12, 0.16]), shape(TUBE, '#ffcf40', [0, 0.52, 0], [0.055, 0.8, 0.055], [0, 0, Math.PI / 2]), ...drops])),
  };
  for (const g of [pieces.still, pieces.moving]) g.scale(1.45, 1.45, 1.45);
  return pieces;
}

/** An everything bagel the size of a hubcap, with `left` quarters of it to go. */
function bagel(left: number): GuardPieces {
  const arc = (Math.PI * 2 * left) / sq.BAGEL_BITES;
  const flat: V3 = [-Math.PI / 2, 0, 0];
  const parts = [
    shape(BOX, PAPER, [0, 0.02, 0], [1.5, 0.03, 1.3], [0, 0.3, 0]),
    shape(new TorusGeometry(0.42, 0.21, 8, 20, arc), '#d08a3f', [0, 0.18, 0], [1, 1, 0.9], flat),
    shape(new TorusGeometry(0.42, 0.215, 8, 20, arc), '#fff8ea', [0, 0.25, 0], [1, 1, 0.42], flat),
    shape(new TorusGeometry(0.42, 0.2, 8, 20, arc), '#b8702c', [0, 0.34, 0], [1, 1, 0.7], flat),
  ];
  for (let i = 0; i < left * 4; i += 1) {
    const a = ((i + 0.5) / (left * 4)) * arc;
    const r = 0.42 + Math.sin(i * 5.1) * 0.09;
    parts.push(shape(BEAD, i % 3 ? '#fff3d0' : INK, [Math.cos(a) * r, 0.485, -Math.sin(a) * r], [0.035, 0.02, 0.022], [0, i, 0]));
  }
  return { still: bold(join(parts)), moving: null };
}

/** Acorns in the ground, and one too many to cover. */
function stash(): BufferGeometry {
  const nut = (x: number, y: number, z: number, turn: number): BufferGeometry =>
    placed(join([shape(BALL, '#e5aa63', [0, 0, 0], [0.16, 0.21, 0.16]), shape(DOME, '#7a5230', [0, 0.04, 0], [0.195, 0.17, 0.195]), shape(TUBE, '#4b382b', [0, 0.24, 0], [0.025, 0.1, 0.025])]), [x, y, z], [turn, turn * 2, 0.4]);
  return bold(join([shape(BALL, '#8f673c', [0, 0, 0], [0.5, 0.2, 0.46]), shape(BEAD, '#a97c4c', [0.34, 0.03, 0.16], [0.15, 0.08, 0.13]), nut(0, 0.25, 0.04, 0.2), nut(0.22, 0.17, 0.16, 0.9), nut(-0.22, 0.17, 0.1, -0.7)]));
}
/** Where a player's stashes are, in the order they are buried. */
const STASHES: readonly sq.Point[] = [{ x: -42, y: 58 }, { x: 42, y: 58 }, { x: 0, y: 88 }];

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
  /** A guard waiting to be put down: the places it can go are marked on this player's lawn. */
  readonly placing: sq.GuardKind | null;
  /** The place the thumb or the keyboard is over, of those. */
  readonly pad: number | null;
  /** The match is decided: whoever is still standing hops. */
  readonly party: boolean;
  /** Canvas pixels the page's own bars cover, top and bottom. */
  readonly top: number;
  readonly bottom: number;
}

export type Portraits = Readonly<Record<sq.Kind | sq.GuardKind, string>>;

export interface LawnScene {
  frame(f: Frame): void;
  /** The squirrel on this player's lawn under a point on the canvas, with a thumb's margin. Null: none. */
  pick(x: number, y: number): number | null;
  /** The place for a guard on this player's lawn nearest a point on the canvas, with a thumb's margin. Null: none that near. */
  pickPad(x: number, y: number): number | null;
  /** Where this player's tray is on the canvas. */
  trayPoint(): { readonly x: number; readonly y: number };
  /** Where a squirrel is on the screen, for a pointer. */
  squirrelPoint(id: number): { readonly x: number; readonly y: number } | null;
  /** Where one of the near lawn's places for a guard is on the screen. */
  padPoint(pad: number): { readonly x: number; readonly y: number } | null;
  /** Each squirrel and each guard, as a small picture for a card. */
  portraits(): Portraits;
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
  wet: number | null;
  honked: boolean;
  hitAt: number;
  phase: number;
}

interface GuardVisual {
  readonly root: Group;
  readonly parts: Mesh[];
  readonly moving: Mesh | null;
  readonly kind: sq.GuardKind;
  left: number;
  seen: number;
  /** Where it last was, for the dust when it goes. */
  readonly at: Vector3;
  actedAt: number;
  /** Which way it jumped. */
  to: { x: number; z: number };
}

interface Puff {
  mesh: Mesh;
  born: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

export function createLawn(canvas: HTMLCanvasElement, opts: { readonly campus: string; readonly reduced: boolean; readonly onEvent: (e: SceneEvent) => void }): LawnScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const world = new World();
  const camera = new PerspectiveCamera(34, 1, 1, 120);
  const campus = opts.campus;

  const kit = paints(world);
  const { bands, toon, ground, ink, line, shadeMatrix, solid, keep } = kit;
  const fryPaint = new MeshToonMaterial({ color: FRY, gradientMap: bands });
  const ring = new MeshBasicMaterial({ color: '#ffffff' });
  const flatWhite = new MeshBasicMaterial({ color: '#ffffff' });
  const flatGold = new MeshBasicMaterial({ color: FRY });
  const flatDirt = new MeshBasicMaterial({ color: '#8f673c' });
  const flatWater = new MeshBasicMaterial({ color: '#8fd6ff' });
  for (const paint of [fryPaint, ring, flatWhite, flatGold, flatDirt, flatWater]) keep(paint);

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
      // A paler round of grass wherever a guard can stand.
      for (const pad of sq.PADS) {
        const p = toWorld(pad, s === 1, new Vector3());
        parts.push(blot('#7acb57', p.x, p.z, 0.62, 0.54, 0.006));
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
    return { id: -1, kind, root, tilt, body, neck, head, tailPivot, tail, fry, mound: hill, shadows: [body.userData['shadow'] as Mesh, head.userData['shadow'] as Mesh, tail.userData['shadow'] as Mesh], seen: 0, hp: 0, out: null, wet: null, honked: false, hitAt: -1e9, phase: 0 };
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
    v.wet = q.wetAt;
    v.honked = false;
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

  // ---- Guards, stashes, and where a guard can go -------------------------------------------------------
  const guardShapes = new Map<string, GuardPieces>();
  const guardShape = (kind: sq.GuardKind, left: number): GuardPieces => {
    const key = kind === 'bagel' ? `bagel${Math.max(1, left)}` : kind;
    let g = guardShapes.get(key);
    if (!g) {
      g = kind === 'beagle' ? beagle(campus) : kind === 'sprinkler' ? sprinkler() : bagel(Math.max(1, left));
      keep(g.still);
      if (g.moving) keep(g.moving);
      guardShapes.set(key, g);
    }
    return g;
  };
  const guards = new Map<string, GuardVisual>();
  function makeGuard(g: sq.Guard): GuardVisual {
    const pieces = guardShape(g.kind, g.left);
    const root = new Group();
    world.add(root);
    const parts = [solid(pieces.still, root)];
    let moving: Mesh | null = null;
    if (pieces.moving) {
      moving = solid(pieces.moving, root);
      if (g.kind === 'beagle') moving.position.y = BEAGLE_NECK;
      parts.push(moving);
    }
    return { root, parts, moving, kind: g.kind, left: g.left, seen: 0, at: new Vector3(), actedAt: -1, to: { x: 0, z: 0 } };
  }
  function dropGuard(key: string, v: GuardVisual): void {
    world.remove(v.root);
    for (const m of v.parts) (m.userData['shadow'] as Mesh).removeFromParent();
    guards.delete(key);
  }
  function drawGuard(g: sq.Guard, field: duel.Seat, state: sq.State, f: Frame): void {
    const key = `${field}:${g.pad}`;
    const near = field === f.seat;
    let v = guards.get(key);
    if (v && (v.kind !== g.kind || v.left !== g.left)) {
      dropGuard(key, v);
      v = undefined;
    }
    const at = state.at;
    if (!v) {
      v = makeGuard(g);
      v.actedAt = g.actedAt;
      guards.set(key, v);
      if (at - g.bornAt < 150) burst(toWorld(sq.PADS[g.pad] as sq.Point, near, va).setY(0.3).clone(), flatWhite, 6, f.now, 0.8);
    }
    v.seen = frames;
    const spot = toWorld(sq.PADS[g.pad] as sq.Point, near, v.at);
    const t = f.now / 1000;
    const grown = back(Math.min(1, (at - g.bornAt) / 240));
    // About to go: it gets restless.
    const last = Math.max(0, 1 - (g.goneAt - at) / 2_500);
    let [x, y, z] = [spot.x, 0, spot.z];
    let yaw = near ? Math.PI : 0;
    if (g.kind === 'beagle') {
      // It watches the walk, and goes for whoever comes near.
      if (g.actedAt !== v.actedAt) {
        v.actedAt = g.actedAt;
        const q = state.squirrels.find((e) => e.field === field && e.out === 'chased' && e.outAt === g.actedAt) ?? [...state.squirrels].filter((e) => e.field === field && !e.out && at >= e.goAt).sort((a, b) => sq.apart(sq.place(a, at), sq.PADS[g.pad] as sq.Point) - sq.apart(sq.place(b, at), sq.PADS[g.pad] as sq.Point))[0];
        const p = toWorld(q ? sq.place(q, g.actedAt) : sq.TRAY, near, va);
        v.to = { x: p.x - spot.x, z: p.z - spot.z };
        const c = onCanvas(vb.set(spot.x, 1.6, spot.z));
        opts.onEvent({ t: 'word', x: c.x, y: c.y, text: 'Woof', tone: 'plain' });
      }
      const leap = Math.max(0, Math.min(1, (at - g.actedAt) / 620));
      if (leap < 1) {
        const there = Math.sin(leap * Math.PI);
        x += v.to.x * 0.8 * there;
        z += v.to.z * 0.8 * there;
        y = Math.abs(Math.sin(leap * Math.PI * 2)) * 0.5;
        yaw = Math.atan2(v.to.x, v.to.z) + (leap > 0.5 ? Math.PI : 0);
      }
      if (v.moving) v.moving.rotation.set(Math.sin(t * 2.1 + g.pad) * 0.06, leap < 1 ? 0 : Math.sin(t * 1.3 + g.pad * 2) * 0.5, Math.sin(t * 0.9 + g.pad) * 0.12);
    } else if (g.kind === 'sprinkler') {
      if (v.moving) v.moving.rotation.y = opts.reduced ? 0.4 : t * 3.4;
    } else yaw = g.pad;
    v.root.position.set(x, y, z);
    v.root.rotation.set(0, yaw, Math.sin(f.now / 45) * 0.06 * last);
    v.root.scale.setScalar(Math.max(0.01, grown));
  }

  const stashShape = keep(stash());
  const stashes = ([0, 1] as const).map((field) => STASHES.map((spot) => ({ field, spot, mesh: solid(stashShape, world), grown: 0 })));
  const robbed: [number, number] = [0, 0];

  const padMarks = sq.PADS.map((pad) => {
    const g = new Group();
    const rim = new Mesh(keep(new TorusGeometry(0.72, 0.07, 6, 28)), flatGold);
    rim.rotation.x = Math.PI / 2;
    const reach = new Mesh(keep(new TorusGeometry(1, 0.025, 5, 56)), ring);
    reach.rotation.x = Math.PI / 2;
    g.add(rim, reach);
    toWorld(pad, true, g.position).setY(0.05);
    g.visible = false;
    world.add(g);
    return { group: g, rim, reach };
  });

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
  let lastPlays: [number, number] = [0, 0];
  let free: readonly number[] = [];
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
    const upright = UPRIGHT.includes(q.kind);
    const p = sq.place(q, at);
    toWorld(q.start, near, from);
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

    if (q.out === 'tapped' && q.kind === 'coat') {
      // The coat falls empty. Whoever was in it is off already.
      const since = at - q.outAt;
      toWorld(p, near, here);
      x = here.x;
      z = here.z;
      pitch = -0.85;
      squash = Math.max(0.12, 1 - since / 160);
      size = since < 500 ? 1 : Math.max(0, 1 - (since - 500) / 200);
      visible = since < 700;
    } else if (q.out === 'chased' || q.out === 'fed') {
      // Off the way it came: in a hurry with a dog behind it, or at its ease with a mouth full of bagel.
      const since = at - q.outAt - (q.out === 'fed' ? 500 : 0);
      toWorld(p, near, here);
      const go = ease(Math.max(0, since) / (q.out === 'fed' ? 950 : 600));
      x = mix(here.x, from.x, go);
      z = mix(here.z, from.z, go);
      if (since < 0) {
        pitch = -0.7 + Math.sin(f.now / 45) * 0.1;
        tailLean = 0.2;
      } else {
        yaw += Math.PI;
        bound(stride(since * 1.6));
      }
      size = Math.max(0, Math.min(1, (1400 - (at - q.outAt)) / 200)) * (go < 0.97 ? 1 : 0.6);
      visible = at - q.outAt < 1400 && !(q.kind === 'coat' && q.out === 'chased');
    } else if (q.out === 'tapped') {
      const since = at - q.outAt;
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
      toWorld(p, near, here);
      x = here.x;
      z = here.z;
      yaw = near ? 0 : Math.PI;
      if (digger) visible = false;
      else if (upright) {
        pitch = -0.85;
        tailLean = 0.2;
        y = Math.abs(Math.sin(stride(at - (q.sentAt ?? 0)) * Math.PI)) * 0.05;
      } else bound(stride(at - (q.sentAt ?? 0)));
      size = Math.min(1, (at - (q.sentAt ?? 0)) / 200);
    } else if (at < q.goAt) {
      // Up on its haunches at the edge, looking about.
      const since = at - q.bornAt;
      pitch = q.kind === 'goose' ? -0.1 - 0.3 * ease(since / Math.max(1, q.goAt - q.bornAt)) : -0.9;
      tailLean = 0.22 + 0.08 * Math.sin(t * 5);
      look = Math.sin(since / 120) * (q.kind === 'goose' ? 0.25 : 0.7);
      size = q.sentAt === null ? back(Math.min(1, since / 190)) : 1;
      if (digger) sink = -mix(0.62, 0.3, ease(since / Math.max(1, q.goAt - q.bornAt))) * big;
    } else {
      toWorld(p, near, here);
      x = here.x;
      z = here.z;
      if (p.stage === 'wet') {
        // Stopped dead, shaking it off.
        pitch = -0.5;
        yaw += Math.sin(f.now / 22) * 0.45;
        tailLean = 0.3 + Math.sin(f.now / 26) * 0.3;
        if (!opts.reduced && frames % 7 === 0) burst(head.set(x, 0.6 * big, z), flatWater, 2, f.now, 0.6);
      } else if (upright) {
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
    if (q.kind === 'balloon') {
      // It hangs under its balloon, feet off the grass, and sets down for nothing but fries.
      const up = q.out === 'tapped' ? Math.max(0, 1 - (at - q.outAt) / 160) : at < q.bornAt ? Math.min(1, (at - (q.sentAt ?? 0)) / 500) : 1;
      y += up * (ALOFT + Math.sin(t * 2.6) * 0.1);
      pitch = -0.75;
      tailLean = 0.1;
      yaw += Math.sin(t * 1.9) * 0.16;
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
    if (q.kind === 'goose' && v.tilt.rotation.z === 0 && !q.out && at >= q.goAt) v.tilt.rotation.z = Math.sin(((at - q.goAt) / k.stride) * Math.PI) * 0.16;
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
    head.set(x, y + 0.55 * big, z);
    if (q.hp < v.hp && !q.out) {
      v.hitAt = f.now;
      burst(head, flatWhite, 4, f.now, 0.7);
      if (near) {
        const c = onCanvas(head);
        opts.onEvent({ t: 'word', x: c.x, y: c.y, text: String(q.hp), tone: 'plain' });
        opts.onEvent({ t: 'thump' });
      }
    }
    if (q.wetAt !== null && v.wet !== q.wetAt) burst(head, flatWater, 8, f.now, 0.8);
    v.wet = q.wetAt;
    if (q.kind === 'goose' && !q.out && at >= q.goAt && !v.honked) {
      v.honked = true;
      const c = onCanvas(head);
      if (at - q.goAt < 400) opts.onEvent({ t: 'word', x: c.x, y: c.y, text: 'HONK', tone: near ? 'bad' : 'good' });
    }
    if (q.out && v.out === null) {
      const c = onCanvas(head);
      if (q.out === 'chased') burst(head.setY(0.2), flatDirt, 6, f.now, 0.8);
      else if (q.out === 'fed') burst(head, flatGold, 5, f.now, 0.5);
      else if (q.out === 'tapped') {
        burst(head, flatWhite, 7, f.now);
        if (near && q.kind === 'hoodie') {
          opts.onEvent({ t: 'word', x: c.x, y: c.y, text: `-${sq.HOODIE_COST}`, tone: 'bad' });
          opts.onEvent({ t: 'bitten' });
          shakeAt = f.now;
        } else if (near) {
          opts.onEvent({ t: 'acorn', x: c.x, y: c.y, n: sq.KIND[q.kind].bounty * sq.worth(state) });
          opts.onEvent({ t: 'thump' });
        }
      } else if (q.out === 'bit') {
        toWorld(sq.TRAY, near, here).setY(0.5);
        burst(here, flatGold, 6, f.now, 0.8);
        const tr = trays[q.field] as (typeof trays)[number];
        tr.jolt = f.now;
        const tc = onCanvas(here);
        // A digger that found acorns took those, and left the fries.
        const dug = digger && state.sides[q.field].robbedAt === q.outAt;
        opts.onEvent({ t: 'word', x: tc.x, y: tc.y, text: dug ? 'Stash gone' : `-${sq.KIND[q.kind].bite}`, tone: near ? 'bad' : 'good' });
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
    const dt = Math.max(0, Math.min(0.1, last ? (f.now - last) / 1000 : 0));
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
        lastPlays = [state.sides[0].plays, state.sides[1].plays];
        robbed[0] = state.sides[0].robbedAt;
        robbed[1] = state.sides[1].robbedAt;
        for (const v of [...visuals.values()]) release(v);
        for (const [key, v] of [...guards]) dropGuard(key, v);
      }
      for (const q of state.squirrels) drawSquirrel(q, state, f);
      for (const t of trays) {
        const side = state.sides[t.field];
        const jolting = f.now - t.jolt < 340;
        if (t.shown !== side.fries || jolting || t.field !== trays.indexOf(t)) layFries(t, t.field === f.seat, side.fries, f.now);
        t.shown = jolting ? -1 : side.fries;
      }
      for (const seat of [0, 1] as const) {
        const side = state.sides[seat];
        if (side.plays > lastPlays[seat] && seat === f.seat) opts.onEvent({ t: 'sent' });
        lastPlays[seat] = side.plays;
        for (const g of side.guards) drawGuard(g, seat, state, f);
        // One that has gone leaves dust: the dog is off, the bagel is eaten.
        for (const [key, v] of [...guards]) {
          if (!key.startsWith(`${seat}:`) || v.seen === frames) continue;
          burst(v.at.clone().setY(0.3), v.kind === 'bagel' ? flatGold : flatDirt, 7, f.now, 0.9);
          dropGuard(key, v);
        }
        const dug = side.robbedAt > robbed[seat];
        robbed[seat] = side.robbedAt;
        (stashes[seat] as (typeof stashes)[number]).forEach((s, i) => {
          const want = i < side.stash ? 1 : 0;
          toWorld(s.spot, seat === f.seat, s.mesh.position);
          if (want && s.grown === 0) burst(s.mesh.position.clone().setY(0.2), flatDirt, 6, f.now, 0.7);
          if (!want && s.grown > 0 && dug) burst(s.mesh.position.clone().setY(0.2), flatDirt, 9, f.now);
          s.grown = want ? Math.min(1, s.grown + dt * 4) : 0;
          s.mesh.visible = s.grown > 0;
          s.mesh.scale.setScalar(Math.max(0.01, back(s.grown)) * 1.5);
        });
      }
      free = f.mode === 'play' ? sq.PADS.map((_, i) => i).filter((i) => !state.sides[f.seat].guards.some((g) => g.pad === i)) : [];
    }
    for (const v of [...visuals.values()]) if (v.seen !== frames) release(v);
    padMarks.forEach((mark, i) => {
      mark.group.visible = f.placing !== null && Boolean(state) && free.includes(i);
      if (!mark.group.visible || !f.placing) return;
      const over = f.pad === i;
      mark.rim.scale.setScalar(over ? 1.3 : 1 + (opts.reduced ? 0 : Math.sin(f.now / 150 + i) * 0.1));
      mark.rim.material = over ? flatWhite : flatGold;
      mark.reach.visible = over;
      mark.reach.scale.setScalar(sq.GUARD[f.placing].reach / 100);
    });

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
    for (const v of guards.values()) for (const m of v.parts) (m.userData['shadow'] as Mesh).matrixWorld.multiplyMatrices(shadeMatrix, m.matrixWorld);
    for (const s of stashes.flat()) {
      const shade = s.mesh.userData['shadow'] as Mesh;
      shade.visible = s.mesh.visible;
      if (shade.visible) shade.matrixWorld.multiplyMatrices(shadeMatrix, s.mesh.matrixWorld);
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

  function pickPad(x: number, y: number): number | null {
    let best: number | null = null;
    let bestAt = Math.max(44, width * 0.13);
    for (const i of free) {
      const p = onCanvas(toWorld(sq.PADS[i] as sq.Point, true, here));
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestAt) [best, bestAt] = [i, d];
    }
    return best;
  }

  function trayPoint(): { x: number; y: number } {
    return onCanvas(toWorld(sq.TRAY, true, here).setY(0.5));
  }

  function squirrelPoint(id: number): { x: number; y: number } | null {
    return reach.find((r) => r.id === id) ?? null;
  }

  function padPoint(pad: number): { x: number; y: number } | null {
    const at = sq.PADS[pad];
    return at ? onCanvas(toWorld(at, true, here)) : null;
  }

  function portraits(): Portraits {
    const out = {} as Record<sq.Kind | sq.GuardKind, string>;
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
    const inked = (piece: BufferGeometry, joint: Group): void => {
      const mesh = new Mesh(piece, toon);
      mesh.add(new Mesh(piece, ink));
      joint.add(mesh);
    };
    const shoot = (kind: sq.Kind | sq.GuardKind, root: Group, above: number, room = 0.58): void => {
      booth.add(root);
      booth.updateMatrixWorld(true);
      const box = frameBox.setFromObject(root);
      const mid = box.getCenter(va);
      const reach = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * room;
      const away = reach / Math.tan((lens.fov * Math.PI) / 360);
      lens.position.set(mid.x + away * 0.1, mid.y + away * above, mid.z + away * Math.sqrt(1 - above * above));
      lens.lookAt(mid);
      renderer.render(booth, lens);
      out[kind] = canvas.toDataURL('image/png');
      booth.remove(root);
    };
    for (const kind of Object.keys(LOOK) as sq.Kind[]) {
      const g = shapeOf(kind);
      const root = new Group();
      root.rotation.y = -0.6;
      const { tilt, neck, tailPivot } = jointed(kind);
      const up = kind === 'goose' ? 0.15 : 0.85;
      tilt.rotation.x = -up;
      neck.rotation.x = up * 0.94;
      tailPivot.rotation.x = kind === 'goose' ? 0 : 0.95;
      inked(g.body, tilt);
      inked(g.head, neck);
      inked(g.tail, tailPivot);
      root.add(tilt);
      shoot(kind, root, 0.3);
    }
    const nozzle = sprinkler(true);
    for (const kind of sq.GUARDS) {
      const pieces = kind === 'sprinkler' ? nozzle : guardShape(kind, sq.BAGEL_BITES);
      const root = new Group();
      root.rotation.y = -0.5;
      inked(pieces.still, root);
      if (pieces.moving) {
        const moving = new Group();
        if (kind === 'beagle') moving.position.y = BEAGLE_NECK;
        inked(pieces.moving, moving);
        root.add(moving);
      }
      shoot(kind, root, kind === 'bagel' ? 0.75 : 0.3, kind === 'sprinkler' ? 0.56 : 0.68);
    }
    nozzle.still.dispose();
    nozzle.moving?.dispose();
    // The next frame sizes the canvas for the lawn again.
    width = 0;
    height = 0;
    return out;
  }

  function dispose(): void {
    kit.dispose();
    renderer.dispose();
  }

  for (const t of trays) layFries(t, t.field === 0, sq.FRIES, 0);
  return { frame, pick, pickPad, trayPoint, squirrelPoint, padPoint, portraits, dispose };
}
