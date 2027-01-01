// apps/web — the kit the three.js games are drawn with (docs/DESIGN.md §10). Everything is built from
// plain shapes: no model files, no textures, no photographs. Flat color in three bands, an ink line
// around every form, and one hard shadow that falls down and to the right, like the rest of Afterclass.
import {
  AmbientLight, BackSide, BoxGeometry, BufferAttribute, type BufferGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture, DirectionalLight,
  Euler, KeepStencilOp, Matrix3, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter, NotEqualStencilFunc, type Object3D, PlaneGeometry, Quaternion,
  RedFormat, ReplaceStencilOp, type Scene as World, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const INK = '#0b0d1c';
export const PAPER = '#f7f4ea';

// ---- Shapes ----------------------------------------------------------------------------------------

export const BALL = new SphereGeometry(1, 12, 8);
export const BEAD = new SphereGeometry(1, 8, 6);
export const DOME = new SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2);
export const BOX = new BoxGeometry(1, 1, 1);
export const TUBE = new CylinderGeometry(1, 1, 1, 12);
export const CONE = new ConeGeometry(1, 1, 10);
/** A hipped roof, one unit square at the eaves. */
export const ROOF = new CylinderGeometry(0.52 * Math.SQRT1_2, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4);

export type V3 = readonly [number, number, number];
export const mat = new Matrix4();
export const normalMat = new Matrix3();
export const quat = new Quaternion();
export const euler = new Euler();
export const va = new Vector3();
export const vb = new Vector3();
export const tint = new Color();

/**
 * One shape, placed and colored, ready to be merged with others into a single drawn thing. Every
 * shape also carries the direction its ink line grows in: the corner's own direction, the same for
 * every face that meets there, so the line stays closed around a box.
 */
export function shape(src: BufferGeometry, color: string, at: V3, size: V3 | number = 1, turn: V3 = [0, 0, 0], lit = true): BufferGeometry {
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

export function join(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('shapes did not merge');
  return merged;
}

/** Move a finished thing (several merged shapes) to its place. Its ink line turns with it. */
export function placed(g: BufferGeometry, at: V3, turn: V3 | number = 0, size = 1): BufferGeometry {
  const out = g.clone();
  if (typeof turn === 'number') euler.set(0, turn, 0);
  else euler.set(turn[0], turn[1], turn[2]);
  out.applyMatrix4(mat.compose(va.set(at[0], at[1], at[2]), quat.setFromEuler(euler), vb.setScalar(size)));
  if (out.hasAttribute('edge')) (out.getAttribute('edge') as BufferAttribute).applyNormalMatrix(normalMat.getNormalMatrix(mat));
  return out;
}

/** A flat patch of ground. */
export function patch(color: string, x0: number, z0: number, x1: number, z1: number, y: number): BufferGeometry {
  return shape(new PlaneGeometry(1, 1), color, [(x0 + x1) / 2, y, (z0 + z1) / 2], [Math.abs(x1 - x0), Math.abs(z1 - z0), 1], [-Math.PI / 2, 0, 0], false);
}

export function blot(color: string, x: number, z: number, rx: number, rz: number, y: number, turnY = 0): BufferGeometry {
  const g = shape(new CircleGeometry(1, 14), color, [0, 0, 0], [rx, rz, 1], [-Math.PI / 2, 0, 0], false);
  g.applyMatrix4(mat.compose(va.set(x, y, z), quat.setFromEuler(euler.set(0, turnY, 0)), vb.setScalar(1)));
  return g;
}

/** And with a heavier line than the scenery. */
export const BOLD = 1.9;

export function bold(g: BufferGeometry): BufferGeometry {
  const edge = g.getAttribute('edge');
  for (let i = 0; i < edge.count; i += 1) edge.setXYZ(i, edge.getX(i) * BOLD, edge.getY(i) * BOLD, edge.getZ(i) * BOLD);
  return g;
}

export const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const back = (t: number): number => (t >= 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The shadow falls this far right and this far toward the player for each unit of height. */
export const SHADE_X = 0.5;
export const SHADE_Z = 0.36;
export const SHADE_Y = 0.03;

// ---- Paint: three flat bands of light, an ink hull, a flat ground, one shadow color -------------------

export interface Paints {
  readonly bands: DataTexture;
  readonly toon: MeshToonMaterial;
  readonly ground: MeshBasicMaterial;
  readonly ink: MeshBasicMaterial;
  /** How thick the ink line is, in world units. */
  readonly line: { value: number };
  /** Lays a shape flat on the ground, down and to the right. */
  readonly shadeMatrix: Matrix4;
  /** A lit thing: its color, its ink line, and (unless told not to) its shadow on the ground, kept in `userData.shadow`. */
  readonly solid: (g: BufferGeometry, parent: Object3D, shadow?: boolean) => Mesh;
  /** Anything given to `keep` is put back with the rest. */
  readonly keep: <T extends { dispose(): void }>(thing: T) => T;
  readonly dispose: () => void;
}

/** The light and the materials of one scene. */
export function paints(world: World): Paints {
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

  world.add(new AmbientLight(0xffffff, 1.4));
  const sun = new DirectionalLight(0xffffff, 1.85);
  sun.position.set(-SHADE_X, 1, -SHADE_Z).multiplyScalar(30);
  world.add(sun);

  const shadeMatrix = new Matrix4().set(1, SHADE_X, 0, -SHADE_X * SHADE_Y, 0, 0, 0, SHADE_Y, 0, SHADE_Z, 1, -SHADE_Z * SHADE_Y, 0, 0, 0, 1);

  const owned: Array<{ dispose(): void }> = [bands, toon, ground, ink, shade];
  const keep = <T extends { dispose(): void }>(g: T): T => {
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

  return {
    bands, toon, ground, ink, line, shadeMatrix, solid, keep,
    dispose: () => {
      for (const o of owned) o.dispose();
    },
  };
}
