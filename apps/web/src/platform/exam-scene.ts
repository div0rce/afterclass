// apps/web — the exam hall in Eyes Down, drawn in three.js with the shared kit (`toon.ts`;
// docs/EYES_DOWN.md §6). Head up, it is seen from over the player's own shoulder: the board at the front,
// rows of backs, and a cone of light on the floor for everybody who could catch them, exactly as wide and
// as long as the rules say that person can see. Head down, the camera goes where the player's eyes are,
// and the cones are out of sight with the rest of the room. Everybody here is made up.
//
// The scene draws a run's state and decides nothing.
import { type BufferGeometry, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene as World, Shape, ShapeGeometry, TorusGeometry, Vector3, WebGLRenderer } from 'three';
import { exam } from '@quad/core';
import { BALL, BEAD, BOX, CONE, DOME, INK, PAPER, TUBE, bold, join, mix, paints, patch, placed, shape, type V3 } from './toon';

// One hundred units of the rules are one unit here. The board is at z = 0, the player at the near end.
const S = 0.01;
const WIDE = exam.WIDE * S;
const DEEP = exam.DEEP * S;
const wx = (x: number): number => x * S - WIDE / 2;

const FLOOR = '#47688a';
const FLOOR_2 = '#41607f';
const WALL = '#f3dfb4';
const BOARD = '#25604e';
const WOOD = '#e8a25f';
const WOOD_2 = '#c67f42';
const STEEL = '#26304f';
const GAZE = '#ffd635';
const CAUGHT = '#ff4d4d';
const SKIN = ['#f2c9a1', '#c98d62', '#8a5a3c', '#e3ad7f', '#6d4430', '#f6d7bb'] as const;
const HAIR = ['#2b1d17', '#5b3620', '#c98b3a', '#1c1c26', '#8a3d22', '#3a2a4a'] as const;
const SHIRT = ['#ff7a59', '#37c8ab', '#4d7cff', '#ff6fae', '#7ad35a', '#e8e3d6', '#ffb13d', '#8b6bff'] as const;
const at = <T>(list: readonly T[], n: number): T => list[((n % list.length) + list.length) % list.length] as T;

/** How high the cones lie: over the desks, under the faces. */
const GAZE_Y = 0.8;

// ---- People ------------------------------------------------------------------------------------------
// Built facing -z, toward the board, feet on y = 0. Big heads, read from behind and above at thumb size.

interface Dress {
  readonly skin: string;
  readonly hair: string;
  readonly shirt: string;
  readonly cut: number;
}
const dress = (n: number): Dress => ({ skin: at(SKIN, n * 5 + 1), hair: at(HAIR, n * 7 + 2), shirt: at(SHIRT, n * 3), cut: n % 4 });

/** A head, its chin at y = 0. */
function head(d: Dress, kind: 'student' | 'prof' | 'ta' | 'ear'): BufferGeometry {
  const parts = [shape(BALL, d.skin, [0, 0.25, 0], [0.27, 0.27, 0.26]), shape(BEAD, d.skin, [0, 0.22, -0.27], 0.055)];
  for (const s of [1, -1]) {
    parts.push(shape(BEAD, '#ffffff', [0.1 * s, 0.29, -0.215], [0.075, 0.085, 0.05]), shape(BEAD, INK, [0.1 * s, 0.28, -0.255], [0.035, 0.045, 0.03]));
    // Whoever listens has the ears for it.
    parts.push(kind === 'ear' ? shape(BALL, d.skin, [0.36 * s, 0.3, 0.02], [0.17, 0.2, 0.06], [0, 0.3 * s, 0]) : shape(BEAD, d.skin, [0.27 * s, 0.24, 0.01], [0.05, 0.07, 0.05]));
  }
  if (kind === 'prof') {
    parts.push(
      shape(BALL, '#d7d9e4', [0.2, 0.28, 0.07], [0.13, 0.17, 0.18]), shape(BALL, '#d7d9e4', [-0.2, 0.28, 0.07], [0.13, 0.17, 0.18]), shape(BALL, '#d7d9e4', [0, 0.24, 0.17], [0.22, 0.18, 0.13]),
      shape(new TorusGeometry(1, 0.2, 5, 12), INK, [0.1, 0.28, -0.25], 0.085), shape(new TorusGeometry(1, 0.2, 5, 12), INK, [-0.1, 0.28, -0.25], 0.085),
      shape(BOX, '#d7d9e4', [0, 0.14, -0.25], [0.2, 0.06, 0.06]),
    );
  } else if (d.cut === 0) parts.push(shape(DOME, d.hair, [0, 0.3, 0.03], [0.3, 0.27, 0.3]), shape(BALL, d.hair, [0, 0.16, 0.18], [0.25, 0.3, 0.13]));
  else if (d.cut === 1) parts.push(shape(DOME, d.hair, [0, 0.31, 0.03], [0.29, 0.25, 0.29]), shape(BALL, d.hair, [0, 0.22, 0.13], [0.25, 0.18, 0.15]), shape(BALL, d.hair, [0, 0.6, 0.08], 0.14));
  else if (d.cut === 2) parts.push(shape(DOME, d.shirt, [0, 0.32, 0.01], [0.3, 0.24, 0.3]), shape(BALL, d.shirt, [0, 0.27, 0.12], [0.27, 0.16, 0.18]), shape(BOX, d.shirt, [0, 0.34, -0.3], [0.34, 0.04, 0.22]));
  else parts.push(shape(DOME, d.hair, [0, 0.3, 0.02], [0.3, 0.28, 0.3]), shape(BALL, d.hair, [0, 0.2, 0.14], [0.26, 0.2, 0.15]), shape(BALL, d.hair, [0, 0.12, 0.3], [0.09, 0.22, 0.08]));
  return join(parts);
}

/** Shoulders, arms on the desk and a chair, for somebody sitting. The desk is its own shape. */
function seated(d: Dress): BufferGeometry {
  return join([
    shape(BALL, d.shirt, [0, 0.66, 0], [0.33, 0.36, 0.24]),
    shape(BALL, d.shirt, [0.3, 0.74, -0.2], [0.11, 0.11, 0.26], [0.2, 0.3, 0]),
    shape(BALL, d.shirt, [-0.3, 0.74, -0.2], [0.11, 0.11, 0.26], [0.2, -0.3, 0]),
    shape(BEAD, d.skin, [0.22, 0.74, -0.44], 0.085),
    shape(BEAD, d.skin, [-0.22, 0.74, -0.44], 0.085),
    shape(BOX, STEEL, [0, 0.36, 0.06], [0.46, 0.06, 0.42]),
    shape(BOX, STEEL, [0, 0.6, 0.27], [0.44, 0.3, 0.05]),
    shape(TUBE, STEEL, [0, 0.17, 0.06], [0.04, 0.34, 0.04]),
  ]);
}

/** Somebody on their feet: the professor in tweed, a TA with a clipboard and a lanyard. */
function standing(d: Dress, kind: 'prof' | 'ta'): BufferGeometry {
  const parts = [
    shape(TUBE, '#39395a', [0.12, 0.24, 0], [0.1, 0.48, 0.1]), shape(TUBE, '#39395a', [-0.12, 0.24, 0], [0.1, 0.48, 0.1]),
    shape(BEAD, INK, [0.12, 0.05, -0.05], [0.1, 0.06, 0.16]), shape(BEAD, INK, [-0.12, 0.05, -0.05], [0.1, 0.06, 0.16]),
    shape(BALL, d.shirt, [0, 0.82, 0], [0.34, 0.42, 0.25]),
  ];
  if (kind === 'prof') parts.push(shape(BALL, d.shirt, [0.34, 0.84, 0.1], [0.1, 0.27, 0.1], [0.5, 0, 0.2]), shape(BALL, d.shirt, [-0.34, 0.84, 0.1], [0.1, 0.27, 0.1], [0.5, 0, -0.2]), shape(BOX, '#b3202a', [0, 0.94, -0.24], [0.1, 0.3, 0.04]));
  else {
    parts.push(
      shape(BALL, d.shirt, [0.32, 0.84, -0.14], [0.1, 0.12, 0.27], [0.25, 0.25, 0]), shape(BALL, d.shirt, [-0.34, 0.76, 0.02], [0.1, 0.28, 0.1]),
      shape(BOX, '#a8713f', [0.2, 0.9, -0.42], [0.34, 0.44, 0.04], [0.5, 0, 0]), shape(BOX, '#ffffff', [0.2, 0.92, -0.45], [0.27, 0.34, 0.03], [0.5, 0, 0]),
      shape(BOX, CAUGHT, [0, 1.04, -0.23], [0.16, 0.24, 0.03]), shape(BOX, '#ffffff', [0, 0.86, -0.27], [0.15, 0.12, 0.03]),
    );
  }
  return join(parts);
}

function desk(wide = 0.94): BufferGeometry {
  return join([
    shape(BOX, WOOD, [0, 0.64, -0.5], [wide, 0.07, 0.56]),
    shape(BOX, WOOD_2, [0, 0.5, -0.76], [wide, 0.24, 0.04]),
    shape(BOX, STEEL, [wide / 2 - 0.06, 0.31, -0.5], [0.05, 0.62, 0.44]),
    shape(BOX, STEEL, [-wide / 2 + 0.06, 0.31, -0.5], [0.05, 0.62, 0.44]),
    shape(BOX, '#ffffff', [0, 0.69, -0.54], [0.3, 0.02, 0.36], [0, 0.06, 0]),
  ]);
}

/** The morning paper, held open. What the professor's eyes are doing behind it is the professor's business. */
function newspaper(): BufferGeometry {
  const parts = [shape(BOX, '#f4efe0', [0.3, 0, 0], [0.58, 0.74, 0.03], [0, 0.22, 0]), shape(BOX, '#f4efe0', [-0.3, 0, 0], [0.58, 0.74, 0.03], [0, -0.22, 0])];
  for (const s of [1, -1]) for (let i = 0; i < 4; i += 1) parts.push(shape(BOX, i ? '#9aa0b8' : INK, [0.3 * s, 0.24 - i * 0.15, -0.03], [0.4, i ? 0.05 : 0.1, 0.03], [0, 0.22 * s, 0]));
  return join(parts);
}

/** Somebody else's answers, big enough to read from the next desk. */
function answers(ink: string): BufferGeometry {
  const parts = [shape(BOX, '#ffffff', [0, 0, 0], [0.5, 0.02, 0.44])];
  for (let i = 0; i < 4; i += 1) parts.push(shape(BOX, ink, [0.06, 0.015, -0.15 + i * 0.1], [0.28, 0.012, 0.034]), shape(TUBE, ink, [-0.17, 0.015, -0.15 + i * 0.1], [0.032, 0.012, 0.032]));
  return join(parts);
}
/** The arm over them: a sleeve, a wrist and a hand, lying along x. */
const forearm = (d: Dress): BufferGeometry => join([shape(BALL, d.shirt, [-0.12, 0, 0], [0.34, 0.1, 0.13]), shape(BALL, d.skin, [0.24, 0, 0], [0.13, 0.085, 0.12]), shape(BALL, d.skin, [0.34, 0.01, -0.05], [0.07, 0.04, 0.05])]);

/** A cone of sight: a flat wedge, its point at the watcher, one unit long, and the line round it. */
function wedge(cos: number): { readonly fill: BufferGeometry; readonly rim: BufferGeometry } {
  const half = Math.acos(cos);
  const outer: Array<[number, number]> = [];
  for (let i = 0; i <= 14; i += 1) {
    const a = -half + (2 * half * i) / 14;
    outer.push([Math.sin(a), Math.cos(a)]);
  }
  const draw = (pts: ReadonlyArray<readonly [number, number]>): Shape => {
    const s = new Shape();
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    return s;
  };
  const lay = (s: Shape): BufferGeometry => new ShapeGeometry(s).rotateX(-Math.PI / 2);
  const inner = outer.map(([x, y]) => [x * 0.975, y * 0.975] as const);
  // The far edge only: where the look ends.
  const rim = draw([...outer, ...[...inner].reverse()]);
  return { fill: lay(draw([[0, 0], ...outer])), rim: lay(rim) };
}

/** The rows nobody can ask anything of: how far back, and where along each. */
const ROWS: ReadonlyArray<readonly [y: number, xs: readonly number[]]> = [[265, [130, 265, 400, 535, 670]], [365, [130, 265, 535, 670]], [490, [100, 400, 700]]];

export interface Frame {
  /** The page's clock in milliseconds: what idle motion runs on. */
  readonly now: number;
  readonly state: exam.State;
  /** Canvas pixels the page's own plates cover at the top and the bottom. */
  readonly top: number;
  readonly bottom: number;
  /** Nothing moves by itself: the picture is one held moment. */
  readonly still?: boolean;
  /** Where a note is being aimed, in the rules' own room. */
  readonly target?: { readonly x: number; readonly y: number } | null;
}

export interface HallScene {
  frame(f: Frame): void;
  /** Where somebody's head is on the canvas: a friend in front by their seat, a watcher by their id. */
  friend(i: number): { readonly x: number; readonly y: number };
  /** How many canvas pixels a step across the room is, for a thumb that aims. */
  scale(): number;
  watcher(id: number): { readonly x: number; readonly y: number } | null;
  dispose(): void;
}

interface Body {
  readonly root: Group;
  readonly neck: Group;
  readonly meshes: readonly Mesh[];
}
interface Gaze {
  readonly root: Group;
  readonly fill: Mesh;
  readonly rim: Mesh;
}

export function createHall(canvas: HTMLCanvasElement, opts: { readonly campus: string; readonly reduced: boolean }): HallScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const world = new World();
  const camera = new PerspectiveCamera(28, 1, 0.1, 120);
  const kit = paints(world);
  const { ground, line, shadeMatrix, solid, keep } = kit;
  const shadowOf = (m: Mesh): Mesh => m.userData['shadow'] as Mesh;
  const flat = (color: string, opacity: number): MeshBasicMaterial => keep(new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide }));
  const calm = [flat(GAZE, 0.42), flat(GAZE, 0.95)] as const;
  const close = [flat('#ff9d4d', 0.58), flat('#ff9d4d', 1)] as const;
  const hot = [flat(CAUGHT, 0.68), flat(CAUGHT, 1)] as const;
  const ringPaint = keep(new MeshBasicMaterial({ color: '#ffffff' }));
  const redPaint = keep(new MeshBasicMaterial({ color: CAUGHT }));

  // ---- The room ----
  {
    const parts: BufferGeometry[] = [patch(FLOOR, -40, -30, 40, 40, 0)];
    for (let z = -1, j = 0; z < DEEP + 6; z += 1, j += 1) for (let x = -14, i = 0; x < 14; x += 1, i += 1) if ((i + j) % 2) parts.push(patch(FLOOR_2, x, z, x + 1, z + 1, 0.003));
    world.add(new Mesh(keep(join(parts)), ground));
    const wall = solid(
      keep(join([
        shape(BOX, WALL, [0, 4, -0.5], [40, 8, 0.2]),
        shape(BOX, opts.campus, [0, 0.16, -0.37], [40, 0.32, 0.08]),
        shape(BOX, WOOD_2, [0, 1.55, -0.36], [5.5, 1.66, 0.08]),
        shape(BOX, BOARD, [0, 1.55, -0.31], [5.26, 1.42, 0.06]),
        // What is left of the lecture, and how long there is.
        ...[[-2.3, 2.0, 1.3], [-2.3, 1.78, 0.9], [-2.3, 1.56, 1.5], [1.1, 2.0, 1.1], [1.1, 1.78, 1.4]].map(([x, y, w]) => shape(BOX, '#cfe8dc', [(x as number) + (w as number) / 2, y as number, -0.27], [w as number, 0.05, 0.02])),
        shape(new TorusGeometry(1, 0.1, 5, 20), '#cfe8dc', [0.1, 1.72, -0.27], 0.32),
        shape(BOX, '#cfe8dc', [0.1, 1.72, -0.27], [0.5, 0.045, 0.02], [0, 0, 0.7]),
        shape(BOX, WOOD_2, [0, 0.84, -0.24], [5.2, 0.05, 0.14]),
        shape(TUBE, PAPER, [3.4, 1.7, -0.34], [0.36, 0.08, 0.36], [Math.PI / 2, 0, 0]),
        shape(BOX, INK, [3.4, 1.8, -0.28], [0.045, 0.24, 0.02]),
        shape(BOX, INK, [3.47, 1.7, -0.28], [0.17, 0.045, 0.02]),
        shape(BOX, '#7a4a2c', [-3.6, 1.1, -0.36], [1.0, 2.2, 0.1]),
        shape(BEAD, GAZE, [-3.25, 1.05, -0.28], 0.06),
        // The professor's table.
        shape(BOX, WOOD, [0, 0.66, 1.24], [1.9, 0.09, 0.5]),
        shape(BOX, WOOD_2, [0, 0.33, 1.42], [1.8, 0.62, 0.06]),
        shape(BOX, '#ffffff', [-0.62, 0.76, 1.22], [0.32, 0.14, 0.36]),
        shape(BALL, '#e0432f', [0.68, 0.8, 1.22], 0.1),
      ])),
      world,
    );
    shadowOf(wall).matrixWorld.copy(shadeMatrix);

    const people: BufferGeometry[] = [];
    let n = 3;
    for (const [y, xs] of ROWS) for (const x of xs) {
      const d = dress(n);
      // Each a little differently bent over their own paper.
      const turn = ((n * 13) % 7 - 3) * 0.05;
      people.push(placed(desk(), [wx(x), 0, y * S]), placed(seated(d), [wx(x), 0, y * S]), placed(head(d, 'student'), [wx(x) + turn * 0.4, 0.95, y * S - 0.08], [-0.34, turn, turn]));
      n += 1;
    }
    const mesh = solid(keep(join(people)), world);
    shadowOf(mesh).matrixWorld.copy(shadeMatrix);
  }

  // ---- The ones who move ----
  function body(shapeOf: BufferGeometry, headOf: BufferGeometry, chin: number): Body {
    const root = new Group();
    const neck = new Group();
    neck.position.y = chin;
    root.add(neck);
    world.add(root);
    return { root, neck, meshes: [solid(keep(bold(shapeOf)), root), solid(keep(bold(headOf)), neck)] };
  }
  const sit = (d: Dress): Body => body(seated(d), head(d, 'student'), 0.95);
  const tables: BufferGeometry[] = [];
  const friends = exam.SEATS.map((seat, i) => {
    tables.push(placed(desk(), [wx(seat.x), 0, seat.y * S]));
    return { ...sit(dress(i + 20)), x: wx(seat.x), up: 0 };
  });
  const neighbors = [200, 600].map((x, i) => {
    tables.push(placed(desk(), [wx(x), 0, exam.ME.y * S]));
    const d = dress(i * 3 + 31);
    const b = sit(d);
    b.root.position.set(wx(x), 0, exam.ME.y * S);
    // Their paper, in plain ink and in the ink it has when it can be read best, and the arm that is mostly over it.
    const [plain, clear] = ['#7f8bb5', '#e0432f'].map((ink) => {
      const m = solid(keep(answers(ink)), world, false);
      m.position.set(wx(x), 0.7, exam.ME.y * S - 0.54);
      return m;
    }) as [Mesh, Mesh];
    const arm = solid(keep(bold(forearm(d))), world, false);
    return { ...b, look: 0, plain, clear, arm, off: 0 };
  });
  const me = sit({ skin: at(SKIN, 3), hair: at(HAIR, 1), shirt: opts.campus, cut: 1 });
  me.root.position.set(wx(exam.ME.x), 0, exam.ME.y * S);
  tables.push(placed(desk(), [wx(exam.ME.x), 0, exam.ME.y * S]));
  shadowOf(solid(keep(join(tables)), world)).matrixWorld.copy(shadeMatrix);
  // What the phone is pointed at: the answers, folded small and taped under the desk's edge.
  const crib = solid(keep(answers('#2743ff')), world, false);
  crib.position.set(wx(exam.ME.x), 0.72, exam.ME.y * S - 0.54);
  const ring = new Mesh(keep(new TorusGeometry(0.78, 0.07, 6, 36).rotateX(Math.PI / 2)), ringPaint);
  ring.position.set(wx(exam.ME.x), 0.06, exam.ME.y * S - 0.24);
  world.add(ring);

  const prof = body(standing({ skin: at(SKIN, 0), hair: '#d7d9e4', shirt: '#8a6a4a', cut: 0 }, 'prof'), head({ skin: at(SKIN, 0), hair: '#d7d9e4', shirt: '#8a6a4a', cut: 0 }, 'prof'), 1.2);
  /** By their id less one: two TAs, and the one who listens. */
  const aides = [0, 1, 2].map((i) => {
    const ear = i === 2;
    const d: Dress = { skin: at(SKIN, 2 + i * 3), hair: at(HAIR, 3 + i), shirt: ear ? '#8b6bff' : '#f7f4ea', cut: i === 1 ? 0 : 3 };
    return body(standing(d, 'ta'), head(d, ear ? 'ear' : 'ta'), 1.2);
  });
  const news = solid(keep(bold(newspaper())), prof.root, false);
  news.position.set(0, 1.12, -0.5);
  const note = solid(keep(bold(join([shape(BOX, '#fff3b0', [0, 0, 0], [0.2, 0.06, 0.16], [0.2, 0.4, 0.1]), shape(BOX, '#e0432f', [0, 0.03, 0], [0.1, 0.03, 0.05], [0.2, 0.4, 0.1])]))), world, false);
  const aimRing = new Mesh(keep(new TorusGeometry(exam.LANDS * S, 0.05, 6, 32).rotateX(Math.PI / 2)), ringPaint);
  aimRing.visible = false;
  world.add(aimRing);
  // What whoever listens can hear, all round them.
  const hearing = new Mesh(keep(new TorusGeometry(exam.SIGHT.ear.far * S, 0.05, 6, 48).rotateX(Math.PI / 2)), keep(new MeshBasicMaterial({ color: '#b9a5ff' })));
  hearing.visible = false;
  world.add(hearing);

  const gazes = new Map<number, Gaze>();
  const wedges = new Map(Object.entries(exam.SIGHT).filter(([kind]) => kind !== 'ear').map(([kind, { cos }]) => {
    const w = wedge(cos);
    return [kind, { fill: keep(w.fill), rim: keep(w.rim) }] as const;
  }));
  function gazeOf(w: exam.Watcher): Gaze {
    let g = gazes.get(w.id);
    if (!g) {
      const cut = wedges.get(w.kind) as { fill: BufferGeometry; rim: BufferGeometry };
      const root = new Group();
      g = { root, fill: new Mesh(cut.fill, calm[0]), rim: new Mesh(cut.rim, calm[1]) };
      for (const m of [g.fill, g.rim]) {
        m.renderOrder = 4;
        root.add(m);
      }
      world.add(root);
      gazes.set(w.id, g);
    }
    return g;
  }
  // An exclamation mark over somebody about to look up.
  const bang = keep(join([shape(CONE, GAZE, [0, 0.42, 0], [0.11, 0.42, 0.11], [Math.PI, 0, 0]), shape(BEAD, GAZE, [0, 0.08, 0], 0.085)]));
  const bangs = [...neighbors.map(({ root }) => root), prof.root].map((root) => {
    const m = solid(bang, world, false);
    m.position.set(root.position.x, 1.75, root.position.z);
    m.visible = false;
    return m;
  });
  // ---- The camera: over the player's shoulder, the whole room between the page's plates ----
  let width = 0;
  let height = 0;
  let fitKey = '';
  const probe = new Vector3();
  function fit(top: number, bottom: number): void {
    const key = `${width}x${height}:${top}:${bottom}`;
    if (key === fitKey || !width || !height) return;
    fitKey = key;
    // A wide window looks more across the room, a tall one more down on it.
    const pitch = mix(0.98, 0.72, Math.max(0, Math.min(1, (width / height - 1.1) / 1.2)));
    const yTop = 1 - (2 * top) / height;
    const yBottom = -1 + (2 * bottom) / height;
    const corners: V3[] = [[-WIDE / 2 + 0.1, 0, DEEP - 0.1], [WIDE / 2 - 0.1, 0, DEEP - 0.1], [-WIDE / 2 + 0.1, 1.5, 0.4], [WIDE / 2 - 0.1, 1.5, 0.4]];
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
    let near = 6;
    let far = 90;
    for (let i = 0; i < 20; i += 1) {
      const mid = (near + far) / 2;
      if (tryAt(mid).ok) far = mid;
      else near = mid;
    }
    tryAt(far);
    roomLine = Math.max(0.016, far * 0.0011);
    roomAt.copy(camera.position);
    roomLook.set(0, 0, camera.position.z - Math.cos(pitch) * far);
  }
  // Where the head is now, between the room and whatever it is bent over.
  let roomLine = 0.016;
  const roomAt = new Vector3();
  const roomLook = new Vector3();
  const eyeAt = new Vector3();
  const eyeLook = new Vector3();
  const wantAt = new Vector3();
  const wantLook = new Vector3();
  let bent = 0;
  let pose = '';
  const deskZ = exam.ME.y * S;
  /** Put the camera where the player is looking. True while the room is out of sight. */
  function lookWith(s: exam.State, k: number): boolean {
    const side = s.side === 0 ? -1 : 1;
    const now = s.phase === 'face' || (s.phase === 'caught' && pose === 'face') ? 'face' : s.phase !== 'write' ? '' : s.act === 'peek' ? `peek${s.side}` : s.act === 'film' ? 'film' : '';
    if (now === 'face') {
      // They lean in the longer it goes on.
      const near = s.phase === 'caught' ? 1 : 1 - s.wait / exam.FACE;
      wantAt.set(0, 1.42, deskZ - 0.1);
      wantLook.set(0, 1.44 + near * 0.03, deskZ - 1.5);
    } else if (now === 'film') {
      wantAt.set(0, 2.5, deskZ + 0.35);
      wantLook.set(0, 0.7, deskZ - 0.5);
    } else if (now) {
      wantAt.set(side * 0.7, 2.15, deskZ - 0.35);
      wantLook.set(side * 1.9, 0.7, deskZ - 0.5);
    }
    if (now && now !== pose) {
      eyeAt.copy(bent > 0.05 ? camera.position : roomAt).lerp(wantAt, bent > 0.05 ? 0 : 0.5);
      eyeLook.copy(wantLook);
    }
    if (now) {
      eyeAt.lerp(wantAt, k);
      eyeLook.lerp(wantLook, k);
    }
    pose = now;
    bent = mix(bent, now ? 1 : 0, k);
    if (bent < 0.01) bent = 0;
    if (bent > 0.99) bent = 1;
    camera.position.lerpVectors(roomAt, eyeAt, bent);
    camera.lookAt(probe.lerpVectors(roomLook, eyeLook, bent));
    if (now === 'face') camera.rotateZ((s.slip / exam.CRACK) * 0.16);
    camera.updateMatrixWorld();
    line.value = mix(roomLine, 0.006, bent);
    return now !== '';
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
  let examNo = 0;
  const shadowMatrix = new Matrix4();
  const castShadow = (b: Body): void => {
    b.root.updateMatrixWorld(true);
    for (const m of b.meshes) shadowOf(m).matrixWorld.copy(shadowMatrix.multiplyMatrices(shadeMatrix, m.matrixWorld));
  };
  const show = (b: Body, on: boolean): void => {
    b.root.visible = on;
    for (const m of b.meshes) shadowOf(m).visible = on;
  };
  const heads = new Map<number, { x: number; y: number }>();
  const places = friends.map(() => ({ x: 0, y: 0 }));

  function frame(f: Frame): void {
    resize();
    if (!width || !height) return;
    fit(f.top, f.bottom);
    const s = f.state;
    const dt = Math.min(0.05, Math.max(0, (f.now - last) / 1000));
    last = f.now;
    const fresh = examNo !== s.exam;
    examNo = s.exam;
    // With reduced motion nobody glides or bobs: everyone is drawn where the rules have them.
    const snap = fresh || f.still || opts.reduced;
    const quick = snap ? 1 : 1 - Math.exp(-dt * 26);
    const soft = snap ? 1 : 1 - Math.exp(-dt * 12);
    const t = f.now / 1000;
    const out = s.act !== 'none' || s.mail > 0;
    let onMe = false;
    const down = lookWith(s, snap ? 1 : 1 - Math.exp(-dt * 22));
    const face = pose === 'face';

    for (const g of gazes.values()) g.root.visible = false;
    heads.clear();
    aides.forEach((a, i) => show(a, !face && s.watchers.some((w) => w.id === i + 1)));
    hearing.visible = false;
    for (const w of s.watchers) {
      // A cough turns every head the wrong way.
      const facing = s.fuss > 0 && s.phase === 'write' ? Math.atan2(w.x < 400 ? 1 : -1, 0.4) : Math.atan2(-w.dx, -w.dy);
      const x = wx(w.x);
      const z = w.y * S;
      const looking = w.mode === 'look' && s.fuss <= 0;
      if (w.kind === 'snitch') {
        const n = neighbors[w.x < exam.ME.x ? 0 : 1] as (typeof neighbors)[number];
        const turned = looking ? 1 : w.mode === 'stir' ? 0.3 : 0;
        n.look += (turned - n.look) * soft;
        n.neck.rotation.set(-0.34 * (1 - n.look), facing * n.look, 0);
        castShadow(n);
      } else {
        const b = w.kind === 'prof' ? prof : (aides[w.id - 1] as Body);
        if (fresh) b.root.position.set(x, 0, z);
        b.root.position.x += (x - b.root.position.x) * quick;
        b.root.position.z += (z - b.root.position.z) * quick;
        // A professor with a paper to read looks down at the table; on their feet they lean in.
        const away = w.mode === 'away';
        const walking = w.kind === 'ta' && w.hold <= 0 && s.phase === 'write' && !f.still && !opts.reduced;
        b.root.position.y = walking ? Math.abs(Math.sin(t * 7 + w.id)) * 0.05 : w.kind === 'prof' ? mix(b.root.position.y, s.stand > 0 ? 0.34 : 0, soft) : 0;
        b.root.rotation.y = facing;
        const reads = w.kind === 'prof' && exam.yearOf(s).quirk === 'news';
        b.neck.rotation.x += ((away && !reads ? -0.62 : w.mode === 'stir' && !reads ? -0.25 : 0) - b.neck.rotation.x) * soft;
        if (w.kind === 'prof') {
          // The paper goes down a little before the eyes come over it.
          news.visible = reads && !looking && !face;
          news.position.y = mix(news.position.y, w.mode === 'stir' ? 1.0 : 1.3, soft);
          if (face) {
            const near = s.phase === 'caught' ? 1 : 1 - s.wait / exam.FACE;
            b.root.position.set(0, 0, deskZ - mix(1.75, 1.15, near));
            b.root.rotation.y = Math.PI;
            b.neck.rotation.set(0, 0, (s.slip / exam.CRACK) * 0.3);
          }
        }
        if (w.kind === 'ear') {
          hearing.visible = !down && s.fuss <= 0;
          hearing.position.set(b.root.position.x, 0.07, b.root.position.z);
        }
        castShadow(b);
      }
      heads.set(w.id, onCanvas(x, 1.6, z));

      if (w.kind === 'ear') continue;
      const seen = s.phase !== 'graded' && s.phase !== 'over' && exam.sees(s, w);
      if (seen && out) onMe = true;
      const g = gazeOf(w);
      // Eyes down, or on a throw, and nobody can say where anybody else is looking.
      g.root.visible = looking && !down && s.act !== 'note' && !face;
      if (!g.root.visible) continue;
      // A friend's back ends a look where they are sitting.
      const mine = !seen && exam.sees({ ...s, friends: [] }, w);
      const row = exam.SEATS[s.friends.findIndex((o) => o.hold > 0)]?.y ?? exam.SEATS[0].y;
      const far = mine ? (((row - w.y) * S) / Math.max(0.3, w.dy)) : exam.SIGHT[w.kind].far * S;
      const from = w.kind === 'snitch' ? { x, z } : (w.kind === 'prof' ? prof : (aides[w.id - 1] as Body)).root.position;
      g.root.position.set(from.x, GAZE_Y + w.id * 0.004, from.z);
      g.root.rotation.y = facing;
      g.root.scale.set(far, 1, far);
      const [fill, rim] = seen ? (out ? hot : close) : calm;
      g.fill.material = fill;
      g.rim.material = rim;
    }
    // The one beside you who is not a problem in this exam.
    neighbors.forEach((n, i) => {
      const w = s.watchers.find((o) => o.kind === 'snitch' && (o.x < exam.ME.x ? 0 : 1) === i);
      if (!w) {
        n.neck.rotation.set(-0.34, 0, 0);
        castShadow(n);
      }
      const arm = s.arms[i] as exam.Arm;
      // Off the page they scratch their head; about to go, it twitches.
      n.off += ((arm.open ? 1 : arm.hold < 7 ? 0.12 : 0) - n.off) * (snap ? 1 : 1 - Math.exp(-dt * 30));
      const side = i === 0 ? 1 : -1;
      n.arm.position.set(wx(i === 0 ? 200 : 600) - side * n.off * 0.55, 0.8 + n.off * 0.16, deskZ - 0.52 + n.off * 0.3);
      n.arm.rotation.set(0, side > 0 ? 0.25 + n.off : Math.PI - 0.25 - n.off, 0);
      const best = arm.open && arm.hold * 3 >= exam.yearOf(s).open && arm.hold * 3 <= exam.yearOf(s).open * 2;
      n.plain.visible = !best;
      n.clear.visible = best;
    });
    bangs.forEach((m, i) => {
      const w = i === 2 ? s.watchers[0] : s.watchers.find((o) => o.kind === 'snitch' && exam.sideOf(o) === i);
      m.visible = w?.mode === 'stir' && s.phase === 'write' && s.fuss <= 0;
      if (!m.visible) return;
      if (i === 2) m.position.set(prof.root.position.x, 2, prof.root.position.z);
      m.scale.setScalar(opts.reduced ? 1 : 1 + Math.sin(t * 24) * 0.12);
    });

    friends.forEach((b, i) => {
      const seat = exam.SEATS[i] as (typeof exam.SEATS)[number];
      const moved = (s.friends[i]?.hold ?? 0) > 0;
      b.up += ((moved ? 1 : 0) - b.up) * soft;
      b.root.position.set(mix(wx(seat.x), wx(seat.to), b.up), b.up * 0.34, seat.y * S);
      b.root.scale.setScalar(1 + b.up * 0.14);
      b.neck.rotation.set(-0.34 * (1 - b.up), 0, (moved || (s.friends[i]?.busy ?? 0) > 0) && !f.still && !opts.reduced ? Math.sin(t * 9) * 0.1 : 0);
      castShadow(b);
      places[i] = onCanvas(b.root.position.x, 1.25 + b.up * 0.4, seat.y * S);
    });

    // A note on its way, and where the next one would come down.
    const fly = s.flight;
    note.visible = fly !== null;
    if (fly) {
      const gone = 1 - fly.left / exam.FLIGHT;
      const k = fly.back ? 1 - gone : gone;
      note.position.set(mix(wx(exam.ME.x), wx(fly.x), k), 0.9 + Math.sin(k * Math.PI) * 1.1, mix(deskZ - 0.4, fly.y * S, k));
      note.rotation.set(t * 9, t * 7, 0);
    }
    aimRing.visible = s.act === 'note' && f.target != null;
    if (f.target) {
      aimRing.position.set(wx(f.target.x), 0.95, f.target.y * S);
      aimRing.material = exam.SEATS.some((seat) => Math.hypot(seat.x - (f.target?.x ?? 0), seat.y - (f.target?.y ?? 0)) <= exam.LANDS) ? calm[1] : ringPaint;
    }
    show(me, pose === '' && bent < 0.5);
    crib.visible = pose === 'film';
    ring.visible = pose === '' && bent < 0.5;

    // The player: nose to the page, and a glance up when somebody is on them.
    me.neck.rotation.x += ((onMe ? 0.1 : -0.3) - me.neck.rotation.x) * soft;
    const shaken = s.phase === 'caught' && !opts.reduced && !f.still ? Math.sin(t * 60) * 0.03 : 0;
    me.root.position.x = wx(exam.ME.x) + shaken;
    castShadow(me);
    ring.material = onMe || s.phase === 'caught' ? redPaint : ringPaint;
    ring.scale.setScalar(onMe && !opts.reduced ? 1.1 + Math.sin(t * 20) * 0.08 : 1);
    renderer.render(world, camera);
  }

  return {
    frame,
    scale: () => {
      const a = onCanvas(-1, 0.8, 4);
      return Math.max(1, onCanvas(1, 0.8, 4).x - a.x) / 200;
    },
    friend: (i) => places[i] ?? { x: 0, y: 0 },
    watcher: (id) => heads.get(id) ?? null,
    dispose: () => {
      kit.dispose();
      renderer.dispose();
    },
  };
}
