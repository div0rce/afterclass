// apps/web — the stop in Last Bus, drawn in three.js with the shared kit (`toon.ts`; docs/LAST_BUS.md
// §6): a few big figures on a plain floor, a lit bus, and the light from its doors lying on the ground,
// which narrows as they shut. Each stop's floor is in `bus-places.ts`. When the player lets it out the
// camera drops to their eyes, in the same scene with the same people in it. Everybody here is made up.
//
// The scene draws a run's state and decides nothing. It reads what just happened from `state.fx`.
import {
  type BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene as World, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer,
} from 'three';
import { bus } from '@quad/core';
import { DEEP, KERB, PLACES, S, WIDE, groundOf, standingOf } from './bus-places';
import { BALL, BEAD, BOX, DOME, INK, PAPER, TUBE, back, blot, bold, ease, join, mix, paints, shape, type V3 } from './toon';

/** People are drawn this much bigger than the room they take: they are read from above, at thumb size. */
const BIG = 1.16;
const ROAD_LINE = '#d9c46a';
const LIGHT = '#ffd98a';
const GLASS = '#ffe9b0';
const SKIN = ['#f2c9a1', '#c98d62', '#8a5a3c', '#e3ad7f', '#6d4430', '#f6d7bb'] as const;
const HAIR = ['#2b1d17', '#5b3620', '#c98b3a', '#1c1c26', '#8a3d22', '#3a2a4a'] as const;
const SHIRT = ['#ff7a59', '#37c8ab', '#ffcf40', '#4d7cff', '#ff6fae', '#7ad35a', '#e8e3d6', '#a56bff'] as const;
const LEGS = ['#2c3560', '#39395a', '#5a4a3a', '#22293f'] as const;
const at = <T>(list: readonly T[], n: number): T => list[((n % list.length) + list.length) % list.length] as T;

// ---- People ----------------------------------------------------------------------------------------
// Built facing -z, toward the bus, feet on y = 0. Big heads: they are read from above, at thumb size.

interface Dress {
  readonly skin: string;
  readonly hair: string;
  readonly shirt: string;
  readonly legs: string;
  readonly cut: number;
}

/** A small thing with no ink line of its own. */
function thin(g: BufferGeometry): BufferGeometry {
  const edge = g.getAttribute('edge');
  for (let i = 0; i < edge.count; i += 1) edge.setXYZ(i, 0, 0, 0);
  return g;
}

function person(d: Dress, kind: bus.Kind | 'me'): BufferGeometry {
  const big = kind === 'athlete' ? 1.28 : 1;
  const parts: BufferGeometry[] = [
    shape(TUBE, d.legs, [0.13 * big, 0.17, 0], [0.095 * big, 0.34, 0.1]),
    shape(TUBE, d.legs, [-0.13 * big, 0.17, 0], [0.095 * big, 0.34, 0.1]),
    shape(BEAD, PAPER, [0.13 * big, 0.05, -0.05], [0.1, 0.06, 0.15]),
    shape(BEAD, PAPER, [-0.13 * big, 0.05, -0.05], [0.1, 0.06, 0.15]),
    shape(BALL, d.shirt, [0, 0.58 * (big > 1 ? 1.06 : 1), 0], [0.3 * big, 0.33, 0.22 * big]),
    shape(BALL, d.skin, [0, 1.06 + (big - 1) * 0.5, -0.02], [0.27, 0.27, 0.26]),
    // A nose, so it is plain which way they face, and eyes for when the player is down among them.
    thin(shape(BEAD, INK, [0.1, 1.11 + (big - 1) * 0.5, -0.252], [0.038, 0.056, 0.02])),
    thin(shape(BEAD, INK, [-0.1, 1.11 + (big - 1) * 0.5, -0.252], [0.038, 0.056, 0.02])),
    shape(BEAD, d.skin, [0, 1.03 + (big - 1) * 0.5, -0.28], 0.05),
  ];
  const head = 1.06 + (big - 1) * 0.5;
  if (kind === 'prof') {
    // Gray at the sides, bald on top, glasses, a tweed jacket and a tote bag.
    parts.push(
      shape(BALL, '#c9ccd8', [0.2, head + 0.02, 0.05], [0.12, 0.16, 0.18]),
      shape(BALL, '#c9ccd8', [-0.2, head + 0.02, 0.05], [0.12, 0.16, 0.18]),
      shape(BALL, '#c9ccd8', [0, head - 0.02, 0.16], [0.22, 0.17, 0.13]),
      shape(new TorusGeometry(1, 0.2, 5, 12), INK, [0.1, head + 0.03, -0.25], 0.075),
      shape(new TorusGeometry(1, 0.2, 5, 12), INK, [-0.1, head + 0.03, -0.25], 0.075),
      shape(BOX, '#f2ead2', [0.42, 0.42, 0.02], [0.12, 0.42, 0.4]),
      shape(BOX, '#b3202a', [0.485, 0.42, 0.02], [0.02, 0.16, 0.2]),
    );
  } else if (kind === 'athlete') {
    parts.push(
      shape(DOME, d.hair, [0, head + 0.05, 0.02], [0.285, 0.25, 0.28]),
      // Shoulders, a number, a duffel.
      shape(BALL, d.shirt, [0.33, 0.78, 0], [0.17, 0.15, 0.17]),
      shape(BALL, d.shirt, [-0.33, 0.78, 0], [0.17, 0.15, 0.17]),
      shape(BOX, PAPER, [0, 0.66, 0.26], [0.26, 0.24, 0.05]),
      shape(TUBE, '#22293f', [0.1, 0.34, 0.4], [0.16, 0.66, 0.16], [0, 0, Math.PI / 2]),
    );
  } else if (d.cut === 0) parts.push(shape(DOME, d.hair, [0, head + 0.04, 0.03], [0.3, 0.27, 0.3]), shape(BALL, d.hair, [0, head - 0.08, 0.19], [0.24, 0.26, 0.12]));
  else if (d.cut === 1) parts.push(shape(DOME, d.hair, [0, head + 0.05, 0.03], [0.29, 0.25, 0.29]), shape(BALL, d.hair, [0, head + 0.34, 0.08], 0.13));
  else if (d.cut === 2) parts.push(shape(DOME, d.shirt, [0, head + 0.07, 0.01], [0.3, 0.24, 0.3]), shape(BOX, d.shirt, [0, head + 0.09, -0.3], [0.34, 0.04, 0.22]));
  else parts.push(shape(DOME, d.hair, [0, head + 0.04, 0.04], [0.3, 0.3, 0.3]), shape(BEAD, d.hair, [0.16, head + 0.2, -0.1], 0.13), shape(BEAD, d.hair, [-0.1, head + 0.25, -0.08], 0.14), shape(BEAD, d.hair, [0.02, head + 0.27, 0.12], 0.15));
  if (kind === 'student' || kind === 'me' || kind === 'coffee') {
    const pack = at(['#22293f', '#b3202a', '#2f6d62', '#6a4bbd'], d.cut + d.shirt.length + d.legs.charCodeAt(2));
    parts.push(shape(BOX, pack, [0, 0.62, 0.27], [0.36, 0.42, 0.2]), shape(BOX, PAPER, [0, 0.52, 0.385], [0.22, 0.14, 0.04]));
  }
  if (kind === 'coffee') {
    parts.push(
      shape(new CylinderGeometry(0.1, 0.075, 0.27, 10), '#a8713f', [0.34, 0.74, -0.24]),
      shape(TUBE, PAPER, [0.34, 0.9, -0.24], [0.115, 0.04, 0.115]),
      shape(TUBE, '#37c8ab', [0.36, 1.02, -0.24], [0.02, 0.26, 0.02], [0, 0, -0.2]),
    );
  }
  if (kind === 'crutches') {
    for (const side of [1, -1]) {
      parts.push(
        shape(TUBE, '#d8dce8', [side * 0.42, 0.42, -0.06], [0.035, 0.84, 0.035], [0, 0, side * 0.12]),
        shape(BOX, '#d8dce8', [side * 0.37, 0.85, -0.06], [0.07, 0.06, 0.24]),
      );
    }
    // The cast, and it is signed.
    parts.push(shape(TUBE, '#ffffff', [0.14, 0.2, -0.04], [0.14, 0.36, 0.15]), shape(BOX, '#ff6fae', [0.14, 0.24, -0.19], [0.1, 0.04, 0.02]));
  }
  if (kind === 'me') parts.push(shape(BALL, PAPER, [0, head + 0.35, 0.02], 0.12), shape(TUBE, PAPER, [0, head + 0.09, 0.01], [0.31, 0.07, 0.31]));
  if (kind === 'rider') {
    // A helmet, and the scooter under them.
    parts.push(shape(DOME, d.shirt, [0, head + 0.06, 0], [0.32, 0.3, 0.33]), shape(BOX, INK, [0, 0.1, -0.05], [0.24, 0.07, 1.25]), shape(TUBE, INK, [0, 0.55, -0.62], [0.04, 1, 0.04]), shape(BOX, INK, [0, 1.02, -0.6], [0.62, 0.07, 0.07]), shape(TUBE, '#c9ccd8', [0, 0.12, -0.66], [0.13, 0.08, 0.13], [0, 0, Math.PI / 2]), shape(TUBE, '#c9ccd8', [0, 0.12, 0.56], [0.13, 0.08, 0.13], [0, 0, Math.PI / 2]));
  }
  // Arms, hanging.
  if (kind !== 'me') {
    for (const side of [1, -1]) {
      const held = kind === 'coffee' && side === 1;
      parts.push(shape(BEAD, d.shirt, [side * 0.32 * big, held ? 0.68 : 0.56, held ? -0.1 : 0], [0.09, held ? 0.1 : 0.22, held ? 0.2 : 0.1]), shape(BEAD, d.skin, [side * 0.34 * big, held ? 0.7 : 0.34, held ? -0.24 : -0.02], 0.075));
    }
  }
  return bold(join(parts));
}

/** Whoever is in the costume: a big round creature in the campus's color, its head as wide as a doorway. */
function mascot(campus: string): BufferGeometry {
  const fur = '#f0b95a';
  const parts = [
    shape(BALL, campus, [0, 0.72, 0], [0.52, 0.6, 0.44]), shape(BOX, PAPER, [0, 0.8, 0.4], [0.36, 0.34, 0.08]), shape(BALL, fur, [0, 1.62, 0], [0.62, 0.56, 0.56]),
    shape(BALL, PAPER, [0, 1.46, -0.44], [0.3, 0.22, 0.2]), shape(BEAD, INK, [0, 1.56, -0.62], [0.1, 0.07, 0.07]), shape(BOX, INK, [0, 1.36, -0.61], [0.26, 0.035, 0.05]),
  ];
  for (const s of [1, -1]) {
    parts.push(
      shape(BALL, fur, [s * 0.44, 2.08, 0.04], [0.2, 0.22, 0.12]), shape(BEAD, PAPER, [s * 0.22, 1.76, -0.44], [0.15, 0.18, 0.1]), shape(BEAD, INK, [s * 0.2, 1.75, -0.53], [0.06, 0.09, 0.04]),
      shape(BALL, fur, [s * 0.6, 0.8, -0.1], [0.18, 0.32, 0.18]), shape(BALL, fur, [s * 0.25, 0.14, -0.06], [0.22, 0.16, 0.32]),
    );
  }
  return bold(join(parts));
}

/** One arm of the player, from the shoulder forward, so it can push. */
function arm(shirt: string, skin: string): BufferGeometry {
  return bold(join([shape(BEAD, shirt, [0, 0, -0.17], [0.1, 0.1, 0.24]), shape(BEAD, skin, [0, 0, -0.42], 0.1)]));
}

/** The looks there are for each kind. Few enough to be built once, enough that a crowd is not a pattern. */
const LOOKS: Readonly<Record<bus.Kind, number>> = { student: 12, prof: 1, coffee: 3, crutches: 1, athlete: 2, mascot: 1, rider: 3 };
function dressOf(kind: bus.Kind, n: number): Dress {
  if (kind === 'prof') return { skin: at(SKIN, 3), hair: '#c9ccd8', shirt: '#8a6a4a', legs: '#4a4336', cut: 0 };
  if (kind === 'athlete') return { skin: at(SKIN, n + 1), hair: at(HAIR, n), shirt: '#22293f', legs: '#39395a', cut: 0 };
  return { skin: at(SKIN, n * 5 + 1), hair: at(HAIR, n * 7 + 2), shirt: at(SHIRT, n * 3 + (kind === 'coffee' ? 4 : 0)), legs: at(LEGS, n), cut: n % 4 };
}

// ---- The bus ---------------------------------------------------------------------------------------

const BUS_LONG = 15;
const BUS_HIGH = 2.7;
const DOOR_HIGH = 2.15;
const HALF = bus.DOOR * S;

/** Built with the middle of its doorway at x = 0, its side along z = 0, its nose to the right. */
function busBody(campus: string): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const left = -BUS_LONG * 0.62;
  const right = BUS_LONG + left;
  const side = (x0: number, x1: number, y0: number, y1: number, color: string, z = -0.09, deep = 0.18): void => {
    parts.push(shape(BOX, color, [(x0 + x1) / 2, (y0 + y1) / 2, z], [x1 - x0, y1 - y0, deep]));
  };
  // The side in two halves round the doorway, and the strip over it.
  for (const [x0, x1] of [[left, -HALF - 0.12], [HALF + 0.12, right]] as const) {
    side(x0, x1, 0.32, 1.2, campus);
    side(x0, x1, 1.2, 2.2, '#2a2850');
    side(x0, x1, 2.2, BUS_HIGH, PAPER);
    side(x0, x1, 1.02, 1.14, PAPER, -0.02, 0.1);
  }
  side(-HALF - 0.12, HALF + 0.12, DOOR_HIGH, BUS_HIGH, PAPER);
  for (const s of [1, -1]) side(s * (HALF + 0.12) - 0.07, s * (HALF + 0.12) + 0.07, 0.2, BUS_HIGH, INK, -0.05, 0.22);
  // Roof and floor, the far side, the ends.
  parts.push(
    shape(BOX, PAPER, [(left + right) / 2, BUS_HIGH + 0.06, -1.35], [BUS_LONG, 0.14, 2.7]),
    shape(BOX, '#e4dfd0', [(left + right) / 2 - 1, BUS_HIGH + 0.24, -1.4], [3.4, 0.26, 1.5]),
    shape(BOX, campus, [left + 0.06, 1.4, -1.35], [0.14, 2.2, 2.7]),
    shape(BOX, campus, [right - 0.06, 0.85, -1.35], [0.16, 1.1, 2.7]),
    shape(BOX, GLASS, [right - 0.05, 1.8, -1.35], [0.14, 0.9, 2.3]),
    // Inside: a warm wall, a rail, the steps.
    shape(BOX, '#f0b95a', [0, 1.3, -1.5], [HALF * 2 + 1.2, 2.3, 0.1]),
    shape(BOX, '#6a4bbd', [-0.55, 0.95, -1.3], [0.5, 0.7, 0.3]),
    shape(BOX, '#6a4bbd', [0.55, 0.95, -1.3], [0.5, 0.7, 0.3]),
    shape(TUBE, LIGHT, [0.28, 1.3, -0.7], [0.04, 2.2, 0.04]),
    shape(BOX, '#55527f', [0, 0.14, -0.4], [HALF * 2, 0.24, 0.8]),
    shape(BOX, ROAD_LINE, [0, 0.27, -0.03], [HALF * 2, 0.04, 0.1]),
    shape(BOX, '#ffcf40', [right - 0.02, 0.62, -0.5], [0.12, 0.22, 0.4]),
    shape(BOX, '#ffcf40', [right - 0.02, 0.62, -2.2], [0.12, 0.22, 0.4]),
    // The mirror.
    shape(BOX, INK, [right + 0.1, 2.0, 0.28], [0.1, 0.42, 0.24]),
  );
  // Windows, lit, with a head in some of them.
  for (let x = left + 0.8, i = 0; x < right - 0.7; x += 1.25, i += 1) {
    if (Math.abs(x) < HALF + 0.75) continue;
    parts.push(shape(BOX, GLASS, [x, 1.72, 0], [0.98, 0.78, 0.06]));
    if (i % 3 !== 1) parts.push(shape(BEAD, at(SKIN, i * 2), [x + 0.1, 1.52, 0.03], [0.2, 0.24, 0.06]), shape(DOME, at(HAIR, i), [x + 0.1, 1.58, 0.035], [0.22, 0.22, 0.07]));
  }
  for (const x of [left + 2.1, right - 2.3]) {
    parts.push(shape(TUBE, INK, [x, 0.42, 0.02], [0.46, 0.26, 0.46], [Math.PI / 2, 0, 0]), shape(TUBE, '#c9ccd8', [x, 0.42, 0.14], [0.22, 0.08, 0.22], [Math.PI / 2, 0, 0]));
  }
  return bold(join(parts));
}

function leaf(): BufferGeometry {
  return join([
    shape(BOX, '#2a2850', [0, DOOR_HIGH / 2 + 0.1, 0], [HALF, DOOR_HIGH - 0.2, 0.08]),
    shape(BOX, GLASS, [0, DOOR_HIGH / 2 + 0.34, 0.02], [HALF * 0.66, DOOR_HIGH * 0.5, 0.08]),
    shape(BOX, ROAD_LINE, [0, 0.5, 0.03], [HALF * 0.7, 0.08, 0.08]),
  ]);
}

// ---- What the page is told -------------------------------------------------------------------------

export interface SceneEvent {
  readonly fx: bus.Fx;
  /** Where on the canvas. */
  readonly x: number;
  readonly y: number;
}

export interface Frame {
  /** The page's clock in milliseconds: what idle motion runs on. */
  readonly now: number;
  readonly state: bus.State;
  /** Canvas pixels the page's own plates cover at the top. */
  readonly top: number;
  readonly bottom: number;
  /** An aim being drawn with a thumb, -1 to 1 each way. */
  readonly aim: { readonly x: number; readonly y: number } | null;
  /** Nothing moves by itself: the picture is one held moment. */
  readonly still?: boolean;
}

export interface StopScene {
  frame(f: Frame): void;
  /** Draw a new run from its first tick: nothing carries over from the last one. */
  reset(): void;
  dispose(): void;
}

interface Body {
  readonly root: Group;
  readonly tilt: Group;
  readonly mesh: Mesh;
  readonly gape: Mesh;
  readonly key: string;
  id: number;
  x: number;
  z: number;
  spin: number;
  lean: number;
  seen: number;
  phase: number;
}

interface Bit {
  readonly mesh: Mesh;
  born: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
}

export function createStop(canvas: HTMLCanvasElement, opts: { readonly campus: string; readonly route: string | null; readonly reduced: boolean; readonly onEvent: (e: SceneEvent) => void }): StopScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const world = new World();
  const camera = new PerspectiveCamera(30, 1, 0.1, 160);
  const { campus } = opts;
  const kit = paints(world);
  const { ground, line, shadeMatrix, solid, keep } = kit;
  const sky = new Color();
  const hot = new Color('#ff3b2f');
  const ringPaint = keep(new MeshBasicMaterial({ color: '#ffffff' }));
  const white = keep(new MeshBasicMaterial({ color: '#ffffff' }));
  const gold = keep(new MeshBasicMaterial({ color: '#ffcf40' }));
  const brown = keep(new MeshBasicMaterial({ color: '#8a5630' }));
  const glow = keep(new MeshBasicMaterial({ color: LIGHT, transparent: true, opacity: 0.6, depthWrite: false }));
  const mark = keep(new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false }));
  const dark = keep(new MeshBasicMaterial({ color: '#5b1420' }));
  const wet = keep(new MeshBasicMaterial({ color: '#dbe8fa', transparent: true, opacity: 0.8, depthWrite: false }));
  const shadowOf = (m: Mesh): Mesh => m.userData['shadow'] as Mesh;

  // ---- Where this is: built when the run gets there ----
  const floor = new Mesh<BufferGeometry>(undefined, ground);
  const standing = solid(keep(shape(BOX, INK, [0, -50, 0], 0.01)), world, false);
  world.add(floor);
  let placeNo = -1;
  function goTo(place: number): void {
    if (place === placeNo) return;
    placeNo = place;
    const at = PLACES[place] ?? (PLACES[0] as (typeof PLACES)[number]);
    floor.geometry.dispose();
    floor.geometry = groundOf(at, campus);
    const stood = standing.geometry;
    const next = standingOf(at, campus);
    standing.geometry = next;
    for (const hull of standing.children) (hull as Mesh).geometry = next;
    stood.dispose();
    renderer.setClearColor(sky.set(at.sky), 1);
  }

  // ---- The bus, its doors, its sign, its light on the ground ----
  const coach = new Group();
  world.add(coach);
  const hullOfBus = solid(keep(busBody(campus)), coach);
  const leafShape = keep(leaf());
  const leaves = [solid(leafShape, coach, false), solid(leafShape, coach, false)] as const;
  if (opts.route) {
    const sign = document.createElement('canvas');
    sign.width = 256;
    sign.height = 64;
    const pen = sign.getContext('2d');
    if (pen) {
      pen.fillStyle = INK;
      pen.fillRect(0, 0, 256, 64);
      pen.fillStyle = '#ffcf40';
      pen.font = '900 52px "Arial Black", Arial, sans-serif';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.fillText(opts.route, 128, 35);
      const face = keep(new MeshBasicMaterial({ map: keep(new CanvasTexture(sign)) }));
      const plate = new Mesh(keep(new PlaneGeometry(1.9, 0.475)), face);
      plate.position.set(0, 2.43, 0.06);
      coach.add(plate);
      // And on the roof, where somebody looking down can read it.
      const top = new Mesh(keep(new PlaneGeometry(3.6, 0.9)), face);
      top.rotation.x = -Math.PI / 2;
      top.position.set(0, 2.76, -0.75);
      coach.add(top);
    }
  }
  const spill = new Mesh(keep(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5)), glow);
  spill.renderOrder = 1;
  world.add(spill);

  // ---- People, kept and reused ----
  const gapeShape = keep(shape(BEAD, INK, [0, 0, 0], [0.075, 0.1, 0.04], [0, 0, 0], false));
  const shapes = new Map<string, BufferGeometry>();
  const spare = new Map<string, Body[]>();
  const shown = new Map<number, Body>();
  function make(key: string, kind: bus.Kind, look: number): Body {
    let g = shapes.get(key);
    if (!g) {
      g = keep(kind === 'mascot' ? mascot(campus) : person(key.startsWith('fan') ? { ...dressOf(kind, look), shirt: campus } : dressOf(kind, look), kind));
      shapes.set(key, g);
    }
    const rootGroup = new Group();
    const tilt = new Group();
    rootGroup.add(tilt);
    const mesh = solid(g, tilt);
    // Open in alarm, and only seen from up close.
    const gape = new Mesh(gapeShape, dark);
    gape.position.set(0, kind === 'mascot' ? 1.36 : kind === 'athlete' ? 1.07 : 0.95, kind === 'mascot' ? -0.63 : -0.27);
    gape.scale.setScalar(kind === 'mascot' ? 1.8 : 1);
    gape.visible = false;
    mesh.add(gape);
    world.add(rootGroup);
    return { root: rootGroup, tilt, mesh, gape, key, id: -1, x: 0, z: 0, spin: 0, lean: 0, seen: 0, phase: 0 };
  }
  function visible(b: Body, on: boolean): void {
    b.root.visible = on;
    shadowOf(b.mesh).visible = on;
  }
  function release(b: Body): void {
    visible(b, false);
    shown.delete(b.id);
    const list = spare.get(b.key) ?? [];
    list.push(b);
    spare.set(b.key, list);
  }

  // ---- The player: the campus's color, a ring on the ground, two arms that push ----
  const meDress: Dress = { skin: at(SKIN, 3), hair: at(HAIR, 3), shirt: campus, legs: '#22293f', cut: 2 };
  const me = new Group();
  const meTilt = new Group();
  me.add(meTilt);
  const meMesh = solid(keep(person(meDress, 'me')), meTilt);
  const armShape = keep(arm(meDress.shirt, meDress.skin));
  const arms = [solid(armShape, meTilt), solid(armShape, meTilt)] as const;
  arms[0].position.set(0.3, 0.76, 0);
  arms[1].position.set(-0.3, 0.76, 0);
  world.add(me);
  // What they have earned shows: a bag that grows, and shoes that change color.
  const bagShape = keep(bold(join([shape(BOX, '#22293f', [0, 0, 0.14], [0.4, 0.5, 0.28]), shape(BOX, PAPER, [0, -0.08, 0.29], [0.24, 0.16, 0.04]), shape(BOX, '#ffcf40', [0, 0.2, 0.29], [0.3, 0.05, 0.03])])));
  const bag = solid(bagShape, meTilt);
  const shoes = new Mesh(keep(join([1, -1].map((s) => shape(BEAD, '#ffffff', [s * 0.13, 0.07, -0.06], [0.125, 0.09, 0.19], [0, 0, 0], false)))), white);
  shoes.visible = false;
  meTilt.add(shoes);

  // ---- From their own eyes: two hands, the bag when it is swung, and what comes out of them ----
  const eyes = new Group();
  world.add(eyes);
  const handShape = keep(join([shape(TUBE, campus, [0, 0, 0.55], [0.13, 0.9, 0.13], [Math.PI / 2, 0, 0]), shape(BALL, meDress.skin, [0, 0, 0], [0.15, 0.14, 0.18]), shape(BEAD, meDress.skin, [0.1, 0.07, 0.02], [0.06, 0.06, 0.1])]));
  const hands = [solid(handShape, eyes, false), solid(handShape, eyes, false)] as const;
  const swung = solid(bagShape, eyes, false);
  const ringShape = keep(new TorusGeometry(1, 0.045, 6, 40));
  const loud = keep(new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false }));
  const rings = [0, 1, 2, 3].map(() => {
    const m = new Mesh(ringShape, loud);
    m.visible = false;
    world.add(m);
    return m;
  });
  const drops = new InstancedMesh(keep(shape(BOX, '#ffffff', [0, 0, 0], [0.03, 0.62, 0.03], [0, 0, 0], false)), wet, 70);
  drops.frustumCulled = false;
  drops.visible = false;
  world.add(drops);
  /** A scooter about to come in from the side. */
  const warns = [0, 1].map(() => {
    const m = new Mesh(keep(new CircleGeometry(0.42, 3).rotateX(-Math.PI / 2)), keep(new MeshBasicMaterial({ color: '#ffcf40' })));
    m.visible = false;
    world.add(m);
    return m;
  });
  const ringMesh = new Mesh(keep(new TorusGeometry(0.58, 0.075, 6, 28).rotateX(Math.PI / 2)), ringPaint);
  world.add(ringMesh);
  // Three chevrons that grow the way a thumb is pulling.
  const chevron = keep(new CircleGeometry(0.34, 3).rotateX(-Math.PI / 2).rotateY(Math.PI / 2));
  const chevrons = [0, 1, 2].map(() => {
    const m = new Mesh(chevron, mark);
    m.visible = false;
    m.renderOrder = 3;
    world.add(m);
    return m;
  });
  const wave = new Mesh(keep(new TorusGeometry(1, 0.07, 5, 24, Math.PI * 0.72).rotateX(Math.PI / 2)), mark);
  wave.visible = false;
  world.add(wave);

  const puddleShape = keep(join([blot('#8a5630', 0, 0, 0.52, 0.4, 0.014, 0.3), blot('#a8713f', 0.06, -0.04, 0.36, 0.26, 0.018, 0.3), blot('#e6f3ff', -0.14, 0.06, 0.09, 0.07, 0.022), blot('#e6f3ff', 0.16, -0.1, 0.07, 0.07, 0.022)]));
  const rainShape = keep(join([blot('#7f97c9', 0, 0, 0.56, 0.42, 0.014, 0.3), blot('#b9cdf0', -0.12, 0.06, 0.2, 0.1, 0.02)]));
  const puddles = Array.from({ length: 6 }, () => {
    const m = new Mesh(puddleShape, ground);
    m.visible = false;
    world.add(m);
    return m;
  });

  // ---- Bits that fly ----
  const starShape = keep(join([shape(BEAD, '#ffffff', [0, 0, 0], [0.2, 0.06, 0.06]), shape(BEAD, '#ffffff', [0, 0, 0], [0.06, 0.2, 0.06]), shape(BEAD, '#ffffff', [0, 0, 0], [0.06, 0.06, 0.2])]));
  const drop = keep(new SphereGeometry(0.08, 5, 4));
  const bits: Bit[] = [];
  const idle: Mesh[] = [];
  function burst(x: number, y: number, z: number, paint: MeshBasicMaterial, n: number, now: number, speed = 1): void {
    for (let i = 0; i < (opts.reduced ? Math.min(n, 2) : n); i += 1) {
      const mesh = idle.pop() ?? new Mesh(starShape, paint);
      mesh.geometry = paint === brown ? drop : starShape;
      mesh.material = paint;
      mesh.position.set(x, y, z);
      mesh.visible = true;
      if (!mesh.parent) world.add(mesh);
      const a = (i / n) * Math.PI * 2 + now * 0.01;
      bits.push({ mesh, born: now, life: 360 + (i % 3) * 90, vx: Math.cos(a) * 2.8 * speed, vy: 3 + (i % 2) * 1.5, vz: Math.sin(a) * 2.8 * speed });
    }
  }

  // ---- The camera: over the stop, the whole of it between the page's plates ----
  let width = 0;
  let height = 0;
  let fitKey = '';
  const EYE = 1.5;
  let farLine = 0.03;
  const look = new Vector3();
  const facing = new Vector3(0, 0, -1);
  const home = new Vector3();
  const aimAt = new Vector3();
  const probe = new Vector3();
  function fit(top: number, bottom: number): void {
    const key = `${width}x${height}:${top}:${bottom}`;
    if (key === fitKey || !width || !height) return;
    fitKey = key;
    const pitch = 0.9;
    camera.fov = 30;
    const yTop = 1 - (2 * top) / height;
    const yBottom = -1 + (2 * bottom) / height;
    const corners: V3[] = [[-WIDE / 2 - 0.1, 0, DEEP + 0.25], [WIDE / 2 + 0.1, 0, DEEP + 0.25], [-WIDE / 2 - 0.1, 2.7, -1.2], [WIDE / 2 + 0.1, 2.7, -1.2]];
    const tryAt = (dist: number): { ok: boolean; z: number } => {
      let z = DEEP / 2;
      let ok = false;
      for (let pass = 0; pass < 14; pass += 1) {
        camera.position.set(0, Math.sin(pitch) * dist, z + Math.cos(pitch) * dist);
        camera.lookAt(0, 0, z);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        let lo = Infinity;
        let hi = -Infinity;
        let wide = 0;
        for (const c of corners) {
          probe.set(c[0], c[1], c[2]).project(camera);
          lo = Math.min(lo, probe.y);
          hi = Math.max(hi, probe.y);
          wide = Math.max(wide, Math.abs(probe.x));
        }
        ok = wide <= 1 && hi - lo <= yTop - yBottom;
        const off = (hi + lo) / 2 - (yTop + yBottom) / 2;
        if (Math.abs(off) < 0.002) break;
        z -= off * dist * 0.3;
      }
      return { ok, z };
    };
    let near = 10;
    let far = 150;
    for (let i = 0; i < 20; i += 1) {
      const mid = (near + far) / 2;
      if (tryAt(mid).ok) far = mid;
      else near = mid;
    }
    const { z } = tryAt(far);
    home.set(0, Math.sin(pitch) * far, z + Math.cos(pitch) * far);
    aimAt.set(0, 0, z);
    farLine = Math.max(0.022, far * 0.0011);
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
  const onCanvas = (x: number, y: number, z: number): { x: number; y: number } => {
    probe.set(x, y, z).project(camera);
    return { x: (probe.x * 0.5 + 0.5) * width, y: (0.5 - probe.y * 0.5) * height };
  };

  // ---- One frame ----
  let last = 0;
  let frames = 0;
  let fxAt = -1;
  let fxSeen = 0;
  let shakeAt = -1e9;
  let shakeBy = 0;
  let shoveAt = -1e9;
  let fell = -1e9;
  let blastAt = -1e9;
  let blastBy = 0;
  let swingAt = -1e9;
  let swingTo = 1;
  let stepAt = -1e9;
  /** 0 over the stop, 1 behind the player's eyes. */
  let down = 0;
  let busNo = 0;
  let meX = 0;
  let meZ = 0;
  const wx = (x: number): number => x * S - WIDE / 2;
  const shadowMatrix = new Matrix4();
  const rainAt = new Matrix4();
  const castShadow = (m: Mesh): void => {
    shadowOf(m).matrixWorld.copy(shadowMatrix.multiplyMatrices(shadeMatrix, m.matrixWorld));
  };

  function reset(): void {
    for (const b of [...shown.values()]) release(b);
    fxAt = -1;
    fxSeen = 0;
    busNo = 0;
    shakeAt = -1e9;
    blastAt = -1e9;
    swingAt = -1e9;
    down = 0;
  }

  /** Each thing that happened is told once: by its tick, and by its place among that tick's. */
  function hear(f: Frame): void {
    const list = f.state.fx;
    const told = { at: fxAt, n: fxSeen };
    let n = 0;
    let tick = -1;
    for (const fx of list) {
      n = fx.at === tick ? n + 1 : 1;
      tick = fx.at;
      if (fx.at < told.at || (fx.at === told.at && n <= told.n)) continue;
      fxAt = fx.at;
      fxSeen = n;
      const x = wx(fx.x);
      const z = fx.y * S;
      if (fx.t === 'shove') shoveAt = f.now;
      else if (fx.t === 'fall') {
        burst(x, 0.9, z, fx.points > 0 ? white : gold, 5, f.now);
        shakeAt = f.now;
        shakeBy = Math.min(1, 0.35 + fx.link * 0.12);
      } else if (fx.t === 'bonk') burst(x, 0.7, z, white, 4, f.now, 0.7);
      else if (fx.t === 'back' || fx.t === 'slip') {
        burst(x, 0.6, z, fx.t === 'slip' ? brown : gold, 7, f.now);
        fell = f.now;
        shakeAt = f.now;
        shakeBy = 1;
      } else if (fx.t === 'on') burst(x, 1.4, z, gold, 12, f.now, 1.4);
      else if (fx.t === 'hit') {
        burst(x, 0.6, z, gold, 9, f.now);
        fell = f.now;
        shakeAt = f.now;
        shakeBy = 1.2;
      } else if (fx.t === 'bump') burst(x, 1.2, z, white, 6, f.now);
      else if (fx.t === 'blast') {
        blastAt = f.now;
        blastBy = fx.link / 100;
        shakeAt = f.now;
        shakeBy = 1 + blastBy;
      } else if (fx.t === 'swing') {
        swingAt = f.now;
        swingTo = fx.link;
        shakeAt = f.now;
        shakeBy = 0.8;
      } else if (fx.t === 'step') stepAt = f.now;
      opts.onEvent({ fx, ...onCanvas(x, 1.3, z) });
    }
  }

  /** The player's hands and what comes out of them, seen from behind their eyes. */
  function seeOut(f: Frame, s: bus.State, dip: number): void {
    const r = s.rage;
    eyes.visible = dip > 0.5;
    eyes.position.copy(camera.position);
    eyes.quaternion.copy(camera.quaternion);
    const swinging = r?.move === 'swing';
    // Held breath: the hands come up to the mouth and shake. Let go: they are thrown wide.
    const held = r?.move === 'scream' && !r.done ? bus.breath(r.n) / 100 : 0;
    const out = ease((f.now - blastAt) / 160) * Math.max(0, 1 - (f.now - blastAt) / 1100);
    const shake = opts.reduced ? 0 : Math.sin(f.now * 0.09) * 0.012 * held;
    const run = r?.move === 'charge' && r.n > 0.5 ? Math.sin((f.now - stepAt) / 60 + Math.PI / 2) * 0.12 : 0;
    for (const [i, h] of hands.entries()) {
      const side = i ? -1 : 1;
      h.visible = !swinging;
      h.position.set(side * (0.33 - held * 0.1 + out * 0.34) + shake, -0.5 + held * 0.16 + out * 0.3 + (r?.move === 'charge' ? 0.08 + side * run : 0), -0.78 - out * 0.12);
      h.rotation.set(0.35 + out * 0.5, side * (0.3 - out * 0.7), 0);
    }
    swung.visible = swinging;
    const sw = Math.min(1, (f.now - swingAt) / 260);
    const across = (sw < 1 ? mix(-1, 1, ease(sw)) : 1) * swingTo;
    swung.position.set(f.now - swingAt > 1e6 ? 0.45 : across * 0.62, -0.28 + Math.cos(across * 1.4) * 0.12, -0.95);
    swung.rotation.set(0.2, Math.PI, across * -0.6);
    for (const [i, m] of rings.entries()) {
      const k = (f.now - blastAt - i * 90) / 620;
      m.visible = k > 0 && k < 1;
      if (!m.visible) continue;
      const d = 0.8 + k * 7;
      m.position.set(meX + facing.x * d, EYE - 0.1, meZ + facing.z * d);
      m.rotation.y = Math.atan2(facing.x, facing.z);
      m.scale.setScalar(0.25 + k * (1.6 + blastBy * 1.6));
    }
    loud.opacity = Math.max(0, 0.85 * (1 - (f.now - blastAt) / 900));
  }

  function frame(f: Frame): void {
    resize();
    if (!width || !height) return;
    fit(f.top, f.bottom);
    const dt = Math.min(0.05, Math.max(0, (f.now - last) / 1000));
    last = f.now;
    frames += 1;
    const s = f.state;
    const t = f.now / 1000;
    const fresh = busNo !== s.bus;
    busNo = s.bus;
    const here = bus.stopOf(s);
    goTo(s.route[s.bus - 1] ?? 0);
    const r = s.rage;
    const follow = fresh || f.still ? 1 : 1 - Math.exp(-dt * 26);

    // Over the stop, leaning a little after the player; or down at their eyes, looking at the doors.
    const wantDown = r ? 1 : 0;
    down = opts.reduced || f.still ? wantDown : down + (wantDown - down) * (1 - Math.exp(-dt * (r ? 11 : 8)));
    if (Math.abs(down - wantDown) < 0.004) down = wantDown;
    const dip = down * down * (3 - 2 * down);
    const lean = opts.reduced || f.still ? 0 : 0.05;
    let pan = 0;
    if (!opts.reduced && !f.still) {
      // On the bus, along the line, and off at the next stop.
      if (s.phase === 'ride' && s.wait < 12) pan = ease(1 - s.wait / 12) * 16;
      else if (s.phase === 'board' && s.t < 9 && s.bus > 1) pan = -(1 - ease(s.t / 9)) * 16;
    }
    camera.position.set(home.x + wx(s.me.x) * lean + pan, home.y, home.z);
    look.set(aimAt.x + wx(s.me.x) * lean + pan, aimAt.y, aimAt.z);
    if (r) facing.set(r.ux, 0, r.uy);
    if (dip > 0) {
      const bob = r && r.move === 'charge' ? Math.abs(Math.sin(t * 11)) * 0.09 * Math.min(1, r.n / 6) : 0;
      probe.set(meX - facing.x * 0.25, EYE + bob, meZ - facing.z * 0.25);
      camera.position.lerp(probe, dip);
      look.lerp(probe.add(facing).setY(EYE + bob - 0.2), dip);
    }
    const punch = opts.reduced ? 0 : Math.max(0, 1 - (f.now - blastAt) / 420) * blastBy;
    const sight = mix(30, width > height ? 62 : 76, dip) + punch * 14;
    if (Math.abs(sight - camera.fov) > 0.01) {
      camera.fov = sight;
      camera.updateProjectionMatrix();
    }
    const since = (f.now - shakeAt) / (r ? 420 : 260);
    if (since < 1 && !opts.reduced) {
      const k = (1 - since) * shakeBy * mix(0.16, 0.05, dip);
      camera.position.x += Math.sin(f.now * 0.11) * k;
      camera.position.y += Math.cos(f.now * 0.13) * k;
    }
    camera.lookAt(look);
    line.value = mix(farLine, 0.012, dip);
    camera.updateMatrixWorld();

    // The bus: in from the left, and off to the right when it is done here.
    const ticks = s.t;
    const doorX = wx(s.doorX);
    let off = 0;
    if (s.phase === 'board' && ticks < 24) off = -(1 - ease(ticks / 24)) * 22;
    const gone = s.phase === 'ride' ? (bus.RIDE - s.wait) / bus.RIDE : s.phase === 'missed' || s.phase === 'over' ? (bus.MISSED - s.wait) / bus.MISSED : 0;
    if (gone > 0.25) off = ((gone - 0.25) / 0.75) ** 2 * 24;
    coach.position.set(doorX + off, s.phase === 'board' && !f.still ? Math.sin(t * 22) * 0.008 : 0, KERB - 0.16);
    const open = s.phase === 'board' ? (ticks < 24 ? 0 : Math.min(ease((ticks - 24) / 12), bus.doorOpen(s))) : 0;
    coach.updateMatrixWorld(true);
    castShadow(hullOfBus);
    leaves[0].position.set(HALF * (0.5 + open * 0.94), 0, 0.03);
    leaves[1].position.set(-HALF * (0.5 + open * 0.94), 0, 0.03);
    spill.position.set(doorX, 0.03, KERB + 0.1);
    spill.scale.set(Math.max(0.001, HALF * 2 * open), 1, 4.6 * open);
    spill.visible = open > 0.02;

    for (const p of s.people) {
      let b = shown.get(p.id);
      if (p.pose === 'on') {
        if (b) release(b);
        continue;
      }
      const warned = p.pose === 'ride' && p.hold > 0;
      const look = p.look % LOOKS[p.kind];
      const key = `${here.quirks.includes('game') && p.kind === 'student' && look % 3 ? 'fan' : p.kind}:${look}`;
      if (b && b.key !== key) {
        release(b);
        b = undefined;
      }
      if (!b) {
        b = spare.get(key)?.pop() ?? make(key, p.kind, look);
        b.id = p.id;
        b.x = wx(p.x);
        b.z = p.y * S;
        b.spin = 0;
        b.lean = 0;
        b.phase = (p.look % 97) / 97;
        shown.set(p.id, b);
        visible(b, true);
      }
      b.seen = frames;
      // First person: whoever is right against the eye is a wall of elbow, so they are left out.
      const close = r !== null && Math.hypot(wx(p.x) - meX, p.y * S - meZ) < 1.15;
      visible(b, !warned && !close);
      b.gape.visible = r !== null;
      if (fresh) {
        b.x = wx(p.x);
        b.z = p.y * S;
      }
      b.x += (wx(p.x) - b.x) * follow;
      b.z += (p.y * S - b.z) * follow;
      const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      const size = BIG * (0.94 + ((p.look >> 7) % 5) * 0.035);
      let y = 0;
      if (p.pose === 'fly') {
        b.lean += (1.45 - b.lean) * Math.min(1, dt * 14);
        b.spin += dt * (opts.reduced ? 0 : 7) * (p.look % 2 ? 1 : -1);
        y = Math.min(r ? 2.1 : 0.75, speed * (r ? 0.075 : 0.022));
        b.root.rotation.y = Math.atan2(-p.vx, -p.vy);
      } else if (p.pose === 'ride') {
        b.lean = 0;
        b.spin = 0;
        b.root.rotation.y = p.vx > 0 ? -Math.PI / 2 : Math.PI / 2;
      } else if (p.pose === 'down') {
        // Flat out, then up on an elbow, then up.
        b.lean = p.hold < 14 ? 1.45 * (p.hold / 14) : 1.45;
        b.spin *= 1 - Math.min(1, dt * 8);
        y = 0.1;
      } else {
        b.lean *= 1 - Math.min(1, dt * 10);
        b.spin = 0;
        const to = Math.atan2(-(s.doorX - p.x), p.y);
        b.root.rotation.y = p.cross || r ? Math.atan2(-(s.me.x - p.x), -(s.me.y - p.y)) : to;
        y = p.hold > 0 || f.still || r ? 0 : Math.abs(Math.sin((t * 2.1 + b.phase * 3) * Math.PI)) * 0.05;
      }
      b.root.position.set(b.x, y, b.z);
      b.root.scale.setScalar(size * (fresh || ticks > 8 ? 1 : back(ticks / 8)));
      b.tilt.rotation.set(-b.lean, 0, 0);
      b.mesh.rotation.y = b.spin;
      b.root.updateMatrixWorld(true);
      castShadow(b.mesh);
    }
    for (const b of [...shown.values()]) if (b.seen !== frames) release(b);

    for (const [i, m] of warns.entries()) {
      const p = s.people.filter((q) => q.pose === 'ride' && q.hold > 0)[i];
      m.visible = p !== undefined && Math.floor(t * 7) % 2 === 0;
      if (!p) continue;
      const side = p.vx > 0 ? -1 : 1;
      m.position.set(side * (WIDE / 2 - 0.35), 0.05, p.y * S);
      m.rotation.y = side < 0 ? 0 : Math.PI;
    }
    drops.visible = here.quirks.includes('rain');
    if (drops.visible) {
      for (let i = 0; i < 70; i += 1) {
        const fall = f.still || opts.reduced ? (i * 0.37) % 1 : (t * 1.5 + i * 0.37) % 1;
        // Round the player when the camera is down with them, and over the whole stop when it is not.
        const wideR = mix(WIDE + 1.5, 6, dip);
        rainAt.makeTranslation(((i * 0.618) % 1 - 0.5) * wideR + meX * dip, (1 - fall) * mix(6, 3.4, dip), mix(((i * 0.381) % 1) * DEEP, meZ - ((i * 0.381) % 1) * 6 - 0.6, dip));
        drops.setMatrixAt(i, rainAt);
      }
      drops.instanceMatrix.needsUpdate = true;
    }

    for (let i = 0; i < puddles.length; i += 1) {
      const p = s.puddles[i];
      const m = puddles[i] as Mesh;
      m.visible = p !== undefined;
      m.geometry = here.quirks.includes('rain') ? rainShape : puddleShape;
      if (p) m.position.set(wx(p.x), 0, p.y * S);
    }

    // The player.
    meX = fresh ? wx(s.me.x) : meX + (wx(s.me.x) - meX) * follow;
    meZ = fresh ? s.me.y * S : meZ + (s.me.y * S - meZ) * follow;
    const aboard = s.phase === 'ride' || (s.phase === 'over' && s.caught === s.route.length);
    const hidden = aboard || dip > 0.45;
    me.visible = !hidden;
    for (const m of [meMesh, bag, ...arms]) shadowOf(m).visible = !hidden;
    const worn = s.kit ?? {};
    bag.position.set(0, 0.66, 0.2);
    bag.scale.setScalar(0.9 + 0.17 * (worn['bag'] ?? 0));
    shoes.visible = (worn['shoes'] ?? 0) > 0;
    shoes.material = (worn['shoes'] ?? 0) > 2 ? gold : white;
    const push = (f.now - shoveAt) / 230;
    const pushing = push < 1 ? Math.sin(push * Math.PI) : 0;
    const face = push < 1.6 ? Math.atan2(-s.me.faceX, -s.me.faceY) : Math.atan2(-(s.doorX - s.me.x), s.me.y);
    let turn = face - me.rotation.y;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    me.rotation.y += turn * (fresh ? 1 : Math.min(1, dt * 18));
    const sat = s.me.stun > 0 ? Math.min(1, (f.now - fell) / 120) : 0;
    const beaten = s.phase === 'missed' || (s.phase === 'over' && s.caught < s.route.length);
    me.position.set(meX, s.phase === 'board' && !sat && !f.still ? Math.abs(Math.sin(t * 9)) * 0.06 : 0, meZ);
    meTilt.rotation.x = sat ? 1.1 * sat : beaten ? -0.12 : -pushing * 0.34;
    for (const [i, a] of arms.entries()) {
      // Out in front to push; over the head when the bus leaves without them.
      a.rotation.x = beaten ? 1.9 + (f.still ? 0 : Math.sin(t * 13 + i) * 0.22) : mix(-0.95, 0.1, pushing);
      a.position.z = -pushing * 0.16;
      a.scale.setScalar(1 + 0.12 * (worn['arms'] ?? 0));
    }
    me.updateMatrixWorld(true);
    for (const m of [meMesh, bag, ...arms]) castShadow(m);
    ringMesh.visible = !hidden;
    ringMesh.position.set(meX, 0.03, meZ);
    // The ring is the stress: it fills in red, and beats when it is full.
    ringPaint.color.set('#ffffff').lerp(hot, Math.min(1, s.stress / bus.FULL));
    ringMesh.scale.setScalar(BIG * (s.stress >= bus.FULL && !f.still ? 1.15 + Math.sin(t * 12) * 0.12 : 1));
    me.scale.setScalar(BIG);
    seeOut(f, s, dip);
    wave.visible = push < 1 && !hidden;
    if (wave.visible) {
      wave.position.set(meX, 0.5, meZ);
      wave.rotation.y = Math.atan2(-s.me.faceX, -s.me.faceY) + Math.PI * 0.14;
      wave.scale.setScalar(0.5 + push * 1.1);
    }
    const pull = f.aim ? Math.min(1, Math.hypot(f.aim.x, f.aim.y)) : 0;
    chevrons.forEach((m, i) => {
      m.visible = pull > 0.15 && !hidden;
      if (!f.aim || !m.visible) return;
      const a = Math.atan2(f.aim.x, f.aim.y);
      const d = 0.95 + i * 0.5 * pull;
      m.position.set(meX + Math.sin(a) * d, 0.05 + i * 0.01, meZ + Math.cos(a) * d);
      m.rotation.y = a;
      m.scale.setScalar((0.5 + 0.5 * pull) * (1 - i * 0.18));
    });

    hear(f);
    for (let i = bits.length - 1; i >= 0; i -= 1) {
      const b = bits[i] as Bit;
      const age = f.now - b.born;
      if (age > b.life) {
        b.mesh.visible = false;
        idle.push(b.mesh);
        bits.splice(i, 1);
        continue;
      }
      b.vy -= 11 * dt;
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y = Math.max(0.05, b.mesh.position.y + b.vy * dt);
      b.mesh.position.z += b.vz * dt;
      b.mesh.rotation.y += dt * 8;
      b.mesh.scale.setScalar(1 - age / b.life);
    }
    renderer.render(world, camera);
  }

  return {
    frame, reset,
    dispose: () => {
      floor.geometry.dispose();
      standing.geometry.dispose();
      drops.dispose();
      kit.dispose();
      renderer.dispose();
    },
  };
}
