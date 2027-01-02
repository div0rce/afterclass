// @quad/config — the block a hall stands on (docs/ROOM.md §2b): the buildings next to it and over the
// road, the road itself with its bus stop, and the walks people take. A neighbor that is a hall on the
// list is that hall's own drawing stood beside this one; the rest are plain buildings of a kind. Like a
// hall, nothing here is a sign, a logo or a word, and nothing says who lives anywhere.
import { hall } from '@quad/core';
import { FLAT, NIGHT, SLATE, STONE, WALLS as W, WHITE, skin, unit, win } from './build.js';

/** A building that can be stood anywhere: its wings name their own skins, floors and roof. */
export type Body = hall.Around;

const nameOf = (look: hall.HallLook, wing: hall.Wing): Required<Pick<hall.Wing, 'ground' | 'main' | 'top'>> => ({
  ground: wing.ground ?? wing.main ?? look.ground,
  main: wing.main ?? look.main,
  top: wing.top ?? wing.main ?? look.top ?? look.main,
});

/** Any look as a building to stand beside another. */
export function bodyOf(look: hall.HallLook): Body {
  const used = look.wings.map((w) => ({ ...w, ...nameOf(look, w), floors: Math.max(1, w.floors ?? look.floors + (w.rise ?? 0)), cap: look.roof }));
  return {
    skins: look.skins,
    wings: used.map(({ rise, ...w }) => (void rise, w)),
    ...(look.features ? { features: look.features } : {}),
    ...(look.blocks ? { blocks: look.blocks.map((b) => (b.each !== undefined ? { ...b, to: b.to ?? look.floors } : b)) } : {}),
  };
}

export const boxOf = (b: Body): { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; readonly tall: number } => ({
  x0: Math.min(...b.wings.map((w) => w.x0)),
  y0: Math.min(...b.wings.map((w) => w.y0)),
  x1: Math.max(...b.wings.map((w) => w.x1)),
  y1: Math.max(...b.wings.map((w) => w.y1)),
  tall: Math.max(...b.wings.map((w) => (w.floors ?? 1) * hall.STOREY + ((w.roof ?? 'flat') === 'flat' ? 10 : 50))),
});

export const shift = (b: Body, dx: number, dy: number): Body => ({
  ...b,
  wings: b.wings.map((w) => ({ ...w, x0: w.x0 + dx, x1: w.x1 + dx, y0: w.y0 + dy, y1: w.y1 + dy })),
  ...(b.blocks ? { blocks: b.blocks.map((k) => ({ ...k, x: k.x + dx, y: k.y + dy })) } : {}),
});

/** Several buildings as one list, their skins told apart; a skin two of them share is carried once. */
export function joined(bodies: readonly Body[]): Body {
  const skins: Record<string, hall.Skin> = {};
  const names = new Map<string, string>();
  const wings: hall.Wing[] = [];
  const features: hall.Feature[] = [];
  const blocks: hall.Block[] = [];
  for (const b of bodies) {
    const to = (name: string | undefined): string => {
      const s = b.skins[name ?? ''];
      if (!s) throw new Error(`no skin ${String(name)}`);
      const key = JSON.stringify(s);
      let n = names.get(key);
      if (!n) {
        n = `b${names.size}`;
        names.set(key, n);
        skins[n] = s;
      }
      return n;
    };
    const first = wings.length;
    for (const w of b.wings) wings.push({ ...w, ground: to(w.ground), main: to(w.main), top: to(w.top) });
    for (const f of b.features ?? []) features.push({ ...f, wing: f.wing + first });
    blocks.push(...(b.blocks ?? []));
  }
  return { skins, wings, features, blocks };
}

// ---- buildings of a kind -----------------------------------------------------------------------------

type Skins = Readonly<Record<string, hall.Skin>> & { readonly main: hall.Skin };
const kind = (floors: number, skins: Skins, wings: readonly hall.Wing[], roof: hall.Roof, more: Pick<hall.HallLook, 'blocks' | 'features'> = {}): Body =>
  bodyOf({ floors, skins, ground: skins['ground'] ? 'ground' : 'main', main: 'main', wings, roof, lot: { strips: [], trees: [], far: 'trees' }, ...more });

/** Somewhere to eat: one tall glass floor under a wide roof. */
export const DINING = kind(1, { main: skin(W.glass), end: skin(W.orange) }, [{ x0: -300, y0: -170, x1: 0, y1: 0 }, { x0: -380, y0: -140, x1: -296, y1: -20, floors: 2, ground: 'end', main: 'end', top: 'end' }], FLAT('#a8a29a', '#ebe1c6', 14), { blocks: [unit(-120, -110, 60, 40, 16), unit(-230, -100, 30, 30, 12)] });
/** A student center: brick and glass, a tall entrance at the corner. */
export const CENTER = kind(2, { main: skin(W.red, win(48, 34, 30, 8, 'three', NIGHT, { foot: STONE }), { bands: [{ at: 0, h: 3, color: STONE }] }), glass: skin(W.glass) }, [{ x0: -360, y0: -200, x1: 0, y1: 0 }, { x0: -90, y0: -90, x1: 14, y1: 14, floors: 3, ground: 'glass', main: 'glass', top: 'glass' }], FLAT('#9b948d', STONE, 10), { blocks: [unit(-220, -130, 60, 44, 18)] });
/** A lecture hall: pale concrete with long dark windows. */
export const LECTURES = kind(3, { main: skin(W.stone, win(56, 46, 16, 20, 'three', NIGHT), { bands: [{ at: 0, h: 3, color: '#bdb39f' }] }) }, [{ x0: -280, y0: -180, x1: 0, y1: 0 }], FLAT('#a39c94', '#c8bfab', 12), { blocks: [unit(-150, -110, 50, 40, 20)], features: [{ wing: 0, face: 0, at: 110, w: 56, h: 40, z: 0, kind: 'glass', color: '#3a3f4f' }] });
/** A library: glass between brick piers. */
export const LIBRARY = kind(4, { main: skin(W.tan, win(40, 24, 36, 6, 'two', NIGHT), { piers: { gap: 40, w: 8, from: 36, color: '#9b7757' } }) }, [{ x0: -260, y0: -220, x1: 0, y1: 0 }], FLAT('#a39c94', '#e3dccb', 14), { blocks: [unit(-150, -140, 70, 60, 26, '#9b7757')] });
/** The old campus: a stone-trimmed brick hall with a cupola. */
export const OLD_HALL = kind(3, { main: skin(W.dark, win(40, 18, 30, 10, 'sash', WHITE, { head: '#ebe4d4', foot: '#ebe4d4' }), { bands: [{ at: 0, h: 5, color: '#cfc7b4' }] }) }, [{ x0: -260, y0: -150, x1: 0, y1: 0, roof: 'hip' }], SLATE({ pitch: 0.6, dormers: 86 }), { features: [{ wing: 0, face: 0, at: 112, w: 36, h: 44, z: 0, kind: 'arch', color: '#f6f4ee' }], blocks: [{ x: -142, y: -86, w: 24, d: 24, h: 28, z: 'roof', color: '#f1efe6' }, { x: -138, y: -82, w: 16, d: 16, h: 48, z: 'roof', color: '#8fb0a0' }] });
/** A chapel: one tall gabled room and a white steeple. */
export const CHAPEL = kind(2, { main: skin(W.red, win(40, 16, 36, 8, 'four', WHITE, { head: '#ebe4d4' })) }, [{ x0: -130, y0: -220, x1: 0, y1: 0, roof: 'gable-y' }], SLATE({ pitch: 0.9 }), { features: [{ wing: 0, face: 0, at: 50, w: 30, h: 50, z: 0, kind: 'arch', color: '#f6f4ee' }], blocks: [{ x: -84, y: -44, w: 38, d: 38, h: 40, z: 'roof', color: '#f1efe6' }, { x: -76, y: -36, w: 22, d: 22, h: 76, z: 'roof', color: '#f6f4ee' }, { x: -68, y: -28, w: 6, d: 6, h: 120, z: 'roof', color: '#5e6f82' }] });
/** A gym: a long brick box with a round-shouldered roof. */
export const GYM = kind(2, { main: skin(W.deep, win(52, 30, 22, 20, 'four', '#d9d2c1'), { piers: { gap: 52, w: 8, from: 47, color: '#7b372c' } }) }, [{ x0: -320, y0: -190, x1: 0, y1: 0, roof: 'gable-x' }], { color: '#8f949c', line: '#7f848c', edge: '#d9d2c1', pitch: 0.25 }, { features: [{ wing: 0, face: 1, at: 78, w: 36, h: 42, z: 0, kind: 'door', color: '#d9d2c1' }] });
/** An engineering and science building: grey panels and a glass stair. */
export const LABS = kind(4, { main: skin(W.white, win(44, 36, 24, 13, 'three', NIGHT), { bands: [{ at: 0, h: 3, color: '#c6c2b8' }] }), glass: skin(W.glass) }, [{ x0: -320, y0: -170, x1: 0, y1: 0 }, { x0: -200, y0: -40, x1: -140, y1: 20, rise: 1, ground: 'glass', main: 'glass', top: 'glass' }], FLAT('#a8a8a8', '#8f98a3', 10), { blocks: [unit(-90, -110, 44, 36, 22), unit(-280, -110, 44, 36, 30)] });
/** Parked cars in layers. */
export const DECK = kind(4, { main: skin(W.lime, win(36, 30, 20, 20, 'one', '#cfc5a8')) }, [{ x0: -260, y0: -200, x1: 0, y1: 0 }], FLAT('#8f8f94', '#d8cdb0', 8));
/** A street of shops with flats over them. */
export const SHOPS = kind(3, { ground: skin(W.charcoal, win(52, 42, 34, 4, 'two', NIGHT), { bands: [{ at: 40, h: 6, color: '#b5532f' }] }), main: skin(W.red, win(34, 16, 28, 11, 'sash', WHITE, { head: STONE })), pale: skin(W.sand, win(34, 16, 28, 11, 'sash', WHITE, { head: STONE })) }, [{ x0: -110, y0: -150, x1: 0, y1: 0 }, { x0: -220, y0: -150, x1: -110, y1: 0, rise: -1, main: 'pale', ground: 'ground', top: 'pale' }, { x0: -330, y0: -150, x1: -220, y1: 0, main: 'main', ground: 'ground' }], FLAT('#8f8a84', '#e3dccb', 14));
/** Offices in town. */
export const OFFICES = kind(7, { ground: skin(W.glass), main: skin(W.sand, win(36, 26, 26, 12, 'two', NIGHT), { bands: [{ at: 0, h: 4, color: '#bda47c' }] }) }, [{ x0: -220, y0: -200, x1: 0, y1: 0 }], FLAT('#9b948d', '#cdb48c', 12), { blocks: [unit(-130, -130, 60, 50, 26)] });
/** A barn and its silo, for the side of campus with a farm on it. */
export const BARN = kind(2, { main: skin(W.copper, win(70, 18, 20, 16, 'four', WHITE)) }, [{ x0: -220, y0: -130, x1: 0, y1: 0, roof: 'gable-x' }], { color: '#6b7280', line: '#5d6472', edge: '#f1efe6', pitch: 0.9 }, { features: [{ wing: 0, face: 0, at: 86, w: 48, h: 60, z: 0, kind: 'door', color: '#f1efe6' }], blocks: [{ x: -262, y: -60, w: 34, d: 34, h: 130, z: 0, color: '#c9ced4' }, { x: -258, y: -56, w: 26, d: 26, h: 138, z: 0, color: '#9aa3ab' }] });
/** Long glass houses. */
export const GLASSHOUSE = kind(1, { main: skin(W.glass) }, [{ x0: -260, y0: -70, x1: 0, y1: 0, roof: 'gable-x' }, { x0: -260, y0: -150, x1: 0, y1: -80, roof: 'gable-x' }], { color: '#9cc6da', line: '#dfe9ee', edge: '#e9f2f5', pitch: 0.6 });

// ---- houses ------------------------------------------------------------------------------------------

export interface HouseStyle {
  readonly wall: hall.Wall;
  readonly trim?: string;
  readonly door: string;
  readonly roof?: Partial<hall.Roof>;
  readonly floors: 2 | 3;
  readonly shutters?: string;
}
/** A student house: a gable to the street, a lower part at the back, and a porch. Made up; none in particular. */
export function house({ wall, trim = WHITE, door, roof = {}, floors, shutters }: HouseStyle): Omit<hall.HallLook, 'lot'> {
  const post = (x: number): hall.Block => ({ x, y: 22, w: 3, d: 3, h: 40, color: trim });
  return {
    floors,
    skins: { main: skin(wall, win(44, 18, 28, 11, 'sash', trim, { head: trim, foot: trim, ...(shutters ? { shutters } : {}) }), { bands: [{ at: 0, h: 4, color: trim }] }) },
    ground: 'main',
    main: 'main',
    wings: [{ x0: -140, y0: -180, x1: 0, y1: 0, roof: 'gable-y' }, { x0: -200, y0: -150, x1: -130, y1: -50, floors: floors - 1, roof: 'gable-x' }],
    roof: SLATE({ pitch: 0.9, edge: trim, ...roof }),
    features: [{ wing: 0, face: 0, at: 64, w: 22, h: 36, z: 4, kind: 'door', color: door }],
    blocks: [
      { x: -132, y: 0, w: 124, d: 27, h: 4, color: '#b9ae97' },
      { x: -136, y: 0, w: 132, d: 29, h: 5, z: 42, color: trim },
      { x: -88, y: 27, w: 28, d: 7, h: 2, color: '#b9ae97' },
      ...[-130, -92, -58, -13].map(post),
      { x: -130, y: 24, w: 38, d: 2, h: 3, z: 15, color: trim },
      { x: -58, y: 24, w: 46, d: 2, h: 3, z: 15, color: trim },
      { x: -52, y: -126, w: 14, d: 16, h: 26, z: 'roof', color: '#9c4232' },
    ],
  };
}
const SIDING = { white: { ...W.clapboard, color: '#eceadf', light: '#f6f4ea', dark: '#dedbcd', line: '#c4c0b0' }, yellow: { ...W.clapboard, color: '#e8c565', light: '#f0d27c', dark: '#d8b455', line: '#bd9a42' }, blue: { ...W.clapboard, color: '#6f93b8', light: '#80a3c6', dark: '#6184a8', line: '#4f6f90' }, green: { ...W.clapboard, color: '#7f9c74', light: '#8fab84', dark: '#708c66', line: '#5b7552' }, grey: { ...W.clapboard, color: '#8f949c', light: '#9fa4ac', dark: '#81868e', line: '#6b7078' } } as const;
export const HOUSES = {
  white: house({ wall: SIDING.white, door: '#2f6b57', floors: 2, shutters: '#2f6b57' }),
  brick: house({ wall: W.red, door: '#1f2a44', floors: 2, roof: { color: '#6b5048', line: '#5a423b' } }),
  yellow: house({ wall: SIDING.yellow, door: '#b5532f', floors: 2, roof: { color: '#7a4a3c', line: '#69402f' } }),
  blue: house({ wall: SIDING.blue, door: '#f2c230', floors: 3 }),
  green: house({ wall: SIDING.green, door: '#7a2f2a', floors: 2, roof: { color: '#4f5560', line: '#434955' } }),
  grey: house({ wall: SIDING.grey, door: '#b0282e', floors: 3, roof: { color: '#4f5560', line: '#434955' } }),
} as const;
const sketch: hall.Lot = { strips: [], trees: [], far: 'trees' };
export const houseBody = (name: keyof typeof HOUSES): Body => bodyOf({ ...HOUSES[name], lot: sketch });

// ---- the block ---------------------------------------------------------------------------------------

type Strip = hall.Lot['strips'][number];
export interface Plan {
  /** On the hall's own side of the road, nearest first. One with no room there goes over the road. */
  readonly near?: readonly Body[];
  /** Over the road. */
  readonly across?: readonly Body[];
  /** Where a hall on a lawn has its road, if not the usual place. */
  readonly road?: number;
  readonly gap?: number;
}

/** Where the road in front of a lawn runs. */
const LAWN_ROAD = 300;
const ROAD_W = 58;
const isRoad = (s: Strip): boolean => s.kind === 'road';

/**
 * The block put round a hall. Buildings over a road stand at least as far back from it as they are
 * tall, because from up here a building hides that much of the ground behind it: the road, its bus
 * and the people on the walk stay in sight.
 */
export function blockRound(h: hall.Hall, plan: Plan): hall.Hall {
  const { look } = h;
  const own = boxOf(bodyOf(look));
  const gap = plan.gap ?? 90;
  // The road a bus takes: the one the hall is on, or one laid in front of its lawn.
  const has = look.lot.strips.find((s) => isRoad(s) && s.at > 0 && s.from === undefined);
  const at = plan.road ?? LAWN_ROAD;
  const added: Strip[] = has ? [] : [{ run: 'x', at: at - 22, w: ROAD_W + 44, kind: 'path' }, { run: 'x', at, w: ROAD_W, kind: 'road' }];
  const road = has ?? added[1]!;
  const strips = [...look.lot.strips, ...added];
  const far = (run: 'x' | 'y'): number => Math.max(0, ...strips.filter((s) => isRoad(s) && s.run === run && s.at > 0).map((s) => s.at + s.w));

  // Four rows, each filled from the hall outward: on past its left end, behind its right end, over the road on the right, and in front.
  const bodies: Body[] = [];
  const left = { at: own.x0 - gap };
  const back = { at: own.y0 - gap };
  const over = { at: far('x') ? far('x') - ROAD_W - 60 : 60 };
  const front = { at: far('y') ? far('y') - ROAD_W - 60 : 60 };
  const right = far('y') || Math.max(150, own.x1 + 60);
  const fore = far('x') || Math.max(200, own.y1 + 60);
  const horizon = -2 * (96 + 104 + (look.floors - 1) * hall.STOREY) + 8;
  const taken = [own];
  const put = (b: Body, x1: number, y1: number): boolean => {
    const box = boxOf(b);
    const to = { ...box, x0: box.x0 - box.x1 + x1, y0: box.y0 - box.y1 + y1, x1, y1 };
    // It has ground under it all the way round, stands clear of the others, and is on no road or river.
    if (to.x0 + y1 <= horizon || x1 + to.y0 <= horizon) return false;
    if (taken.some((t) => to.x0 < t.x1 + 30 && x1 > t.x0 - 30 && to.y0 < t.y1 + 30 && y1 > t.y0 - 30)) return false;
    if (strips.some((s) => ['road', 'river', 'track'].includes(s.kind) && (s.run === 'x' ? to.y0 < s.at + s.w + 6 && y1 > s.at - 6 && to.x0 < (s.to ?? Infinity) && x1 > (s.from ?? -Infinity) : to.x0 < s.at + s.w + 6 && x1 > s.at - 6 && to.y0 < (s.to ?? Infinity) && y1 > (s.from ?? -Infinity)))) return false;
    taken.push(to);
    bodies.push(shift(b, x1 - box.x1, y1 - box.y1));
    return true;
  };
  const size = (b: Body): { w: number; d: number; tall: number } => {
    const box = boxOf(b);
    return { w: box.x1 - box.x0, d: box.y1 - box.y0, tall: box.tall };
  };
  const beside = (b: Body): boolean => {
    const { w, d } = size(b);
    if (put(b, left.at, Math.min(0, own.y1))) left.at -= w + gap;
    else if (put(b, Math.min(0, own.x1), back.at)) back.at -= d + gap;
    else return false;
    return true;
  };
  let turn = 0;
  /** Over the road on the right, in front, and then past the crossing between the two. */
  const beyond = (b: Body): void => {
    const { w, d, tall } = size(b);
    const stand = Math.max(36, tall - ROAD_W / 2);
    for (let i = 0; i < 3; i++) {
      const row = turn++ % 3;
      if (row === 0 && put(b, right + stand + w, over.at)) {
        over.at -= d + gap;
        return;
      }
      if (row === 1 && put(b, front.at, fore + stand + d)) {
        front.at -= w + gap;
        return;
      }
      if (row === 2 && put(b, right + 50 + w, fore + stand + d)) return;
    }
    throw new Error(`${h.id}: a neighbor has nowhere to stand`);
  };
  for (const b of plan.near ?? []) if (!beside(b)) beyond(b);
  for (const b of plan.across ?? []) beyond(b);

  // Facing down the picture a bus keeps to its right: the far lane of a road along the left face, the near one of a road along the right.
  const lane = road.run === 'x' ? road.at + road.w - 17 : road.at + 17;
  const stop = road.run === 'x' ? 20 : 40;
  const bus = { run: road.run, at: lane, from: -900, to: 900, stop };
  const walkAt = road.run === 'x' ? road.at - 11 : road.at + road.w + 11;
  const folk: hall.Lane[] = [{ run: road.run, at: walkAt, from: -700, to: 700 }];
  const cross = look.lot.strips.find((s) => s.kind !== 'road' && (s.kind === 'path' || s.kind === 'brick') && s.run !== road.run && s.at > 0 && s.from === undefined);
  if (cross) folk.push({ run: cross.run, at: cross.at + (cross.w >> 1), from: -600, to: (road.run === 'x' ? road.at : 400) - 12 });

  const around = joined(bodies);
  const wings = [...look.wings, ...around.wings];
  const onRoad = (a: number, b: number): boolean => strips.some((s) => isRoad(s) && (s.run === 'x' ? b : a) > s.at - 24 && (s.run === 'x' ? b : a) < s.at + s.w + 24 && (s.run === 'x' ? a : b) >= (s.from ?? -Infinity) && (s.run === 'x' ? a : b) < (s.to ?? Infinity));
  const inWall = (a: number, b: number, by: number): boolean => wings.some((w) => a > w.x0 - by && a < w.x1 + by && b > w.y0 - by && b < w.y1 + by);
  // A tree or a lamp just in front of the lane would have the bus drawn over it.
  const inFront = (a: number, b: number, tall: number): boolean => (road.run === 'x' ? b - road.at - road.w : a - road.at - road.w) > -24 && (road.run === 'x' ? b : a) < lane + tall;
  const onWalk = (a: number, b: number, by: number): boolean => folk.some((f) => Math.abs((f.run === 'x' ? b : a) - f.at) < by);
  return {
    ...h,
    look: {
      ...look,
      around,
      lot: {
        ...look.lot,
        strips,
        trees: look.lot.trees.filter(([a, b]) => !(onRoad(a, b) && !has) && !inWall(a, b, 20) && !onWalk(a, b, 12) && !inFront(a, b, 110)),
        ...(look.lot.lamps ? { lamps: look.lot.lamps.filter(([a, b]) => !inWall(a, b, 6) && !onWalk(a, b, 9) && !inFront(a, b, 60)) } : {}),
        bus,
        folk,
      },
    },
  };
}
