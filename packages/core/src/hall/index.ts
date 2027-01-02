// @quad/core — a hall (docs/ROOM.md §2b): how the building round a room looks and the ground it stands
// on, as data. A hall is written once in the campus's own configuration (`@quad/config`), sent by the
// API like any other art, and drawn by the page (apps/web/src/platform/world). Nothing here names a campus.
//
// Everything is in the room's art cells. The building's near corner, the one the room is cut into, is
// the origin: `x` runs along the left face and `y` along the right one, both negative into the building
// and positive out in front of it. A storey is as high as a room's walls.
export const STOREY = 48;

/** `#rrggbb`. */
export type Ink = string;

export interface Wall {
  readonly kind: 'brick' | 'block' | 'panel' | 'smooth' | 'siding' | 'glass';
  readonly color: Ink;
  /** The odd brick or panel that is lighter, and the one that is darker. */
  readonly light: Ink;
  readonly dark: Ink;
  /** The line between bricks, blocks or panels. */
  readonly line: Ink;
}

export interface Windows {
  /** From one window to the next, its size, and how high its sill is over the floor. */
  readonly gap: number;
  readonly w: number;
  readonly h: number;
  readonly sill: number;
  readonly panes: 'one' | 'two' | 'three' | 'four' | 'sash';
  readonly frame: Ink;
  /** How far each storey's windows step along from the regular place, repeating up the building. */
  readonly steps?: readonly number[];
  /** A panel under each window, down to `underTo` cells over the floor. */
  readonly under?: Ink;
  readonly underTo?: number;
  /** A lintel over each window, a stone sill under it, and shutters beside it. */
  readonly head?: Ink;
  readonly foot?: Ink;
  readonly shutters?: Ink;
}

export interface Band {
  readonly at: number;
  readonly h: number;
  readonly color: Ink;
}

/** One storey's wall. */
export interface Skin {
  readonly wall: Wall;
  readonly windows?: Windows;
  /** Lines right round the storey: how high over its floor, how thick. */
  readonly bands?: readonly Band[];
  /** Upright strips of another color, floor to ceiling. */
  readonly piers?: { readonly gap: number; readonly w: number; readonly from: number; readonly color: Ink };
}

export interface Wing {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** Storeys more (or fewer) than the part of the building the room is in. */
  readonly rise?: number;
  /** A part that keeps its own height, in storeys, however tall the rest is. */
  readonly floors?: number;
  readonly roof?: 'flat' | 'gable-x' | 'gable-y' | 'hip';
  /** Skins by name: the ground floor's, the rest, and the top floor's. Left out, the hall's own. */
  readonly ground?: string;
  readonly main?: string;
  readonly top?: string;
  /** A roof of its own, for a building that is not the hall. Left out, the hall's. */
  readonly cap?: Roof;
}

export interface Roof {
  readonly color: Ink;
  readonly line: Ink;
  readonly edge: Ink;
  readonly lip?: number;
  readonly pitch?: number;
  readonly dormers?: number;
}

/** A solid block: on the ground, or on the roof of the wing under it. */
export interface Block {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Cells over the ground, or `roof` to stand on the roof. */
  readonly z?: number | 'roof';
  /** Once for each storey from this one up, the same height over each floor: balconies. */
  readonly each?: number;
  /** With `each`: up to this storey, for a building that is not as tall as the hall. */
  readonly to?: number;
  readonly color: Ink;
}

/** Something on a wall: `face` 0 is the left one, 1 the right one. `at` counts from the near corner of `wing`. */
export interface Feature {
  readonly wing: number;
  readonly face: 0 | 1;
  readonly at: number;
  readonly w: number;
  readonly h: number;
  readonly z: number;
  /** `glass` runs from `z` to the top of the wall when `h` is 0. */
  readonly kind: 'door' | 'glass' | 'plain' | 'arch' | 'clock';
  readonly color: Ink;
}

export type GroundKind = 'path' | 'road' | 'river' | 'brick' | 'bed' | 'lawn' | 'bus' | 'track';

/** What the hall stands on: strips and rounds laid over grass in order, then trees and lamps. */
export interface Lot {
  /** `x` strips run along the left face's direction at a fixed `y`; `y` strips the other way. */
  readonly strips: ReadonlyArray<{ readonly run: 'x' | 'y'; readonly at: number; readonly w: number; readonly kind: GroundKind; readonly from?: number; readonly to?: number }>;
  readonly rounds?: ReadonlyArray<{ readonly x: number; readonly y: number; readonly r: number; readonly hole?: number; readonly kind: GroundKind }>;
  /** [x, y, size, 1 when it blossoms in spring]. */
  readonly trees: ReadonlyArray<readonly [number, number, number, (0 | 1)?]>;
  /** One tree in so many plots of grass further out. 0 for none. */
  readonly woods?: number;
  readonly lamps?: ReadonlyArray<readonly [number, number]>;
  readonly benches?: ReadonlyArray<readonly [number, number, 'x' | 'y']>;
  readonly shrubs?: ReadonlyArray<readonly [number, number, number]>;
  /** What stands on the horizon. */
  readonly far: 'trees' | 'town';
  /** A lane a bus comes along, from one end to the other, and where on it the bus stops. */
  readonly bus?: Lane & { readonly stop: number };
  /** Walks people go along. */
  readonly folk?: readonly Lane[];
}

/** A line over the ground: `x` runs along x at a fixed y, `y` the other way. */
export interface Lane {
  readonly run: 'x' | 'y';
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

export interface HallLook {
  /** Storeys the real building has. */
  readonly floors: number;
  readonly skins: Readonly<Record<string, Skin>>;
  readonly ground: string;
  readonly main: string;
  readonly top?: string;
  readonly wings: readonly Wing[];
  readonly roof: Roof;
  readonly blocks?: readonly Block[];
  readonly features?: readonly Feature[];
  readonly lot: Lot;
  /** The buildings next to it and over the road. */
  readonly around?: Around;
}

/** The block a hall stands on: buildings nobody here lives in, each wing with its own floors, skins and roof. */
export interface Around {
  readonly skins: Readonly<Record<string, Skin>>;
  readonly wings: readonly Wing[];
  /** `wing` counts within `wings` here. */
  readonly features?: readonly Feature[];
  readonly blocks?: readonly Block[];
}

/** A hall a player can say they live in. */
export interface Hall {
  readonly id: string;
  readonly name: string;
  /** The part of campus it is on. */
  readonly zone: string;
  /** For a hall that is not on campus: the part of campus nearest to it. */
  readonly near?: string;
  readonly look: HallLook;
}

/** What is stored for a player who would rather not say where they live. */
export const NO_HALL = 'none';
/** The hall for a player whose building is not on the campus's list: a made-up house, offered under every part of campus. */
export const OTHER_HALL = 'somewhere-else';

/** A house off campus. It comes in a few looks, `house-…`, and only the look is kept. */
export const HOUSE = 'house';
/** What counts as one place in the hall race: the looks of a house are one, since nobody lives in "the brick one". */
export const placeOf = (id: string): string => (id.startsWith(`${HOUSE}-`) ? HOUSE : id);
/** The halls a picker shows for one part of campus, the one for everybody else last. */
export const hallsIn = (all: readonly Hall[], zone: string | null): Hall[] => [...all.filter((h) => h.zone === zone && h.id !== OTHER_HALL), ...all.filter((h) => h.id === OTHER_HALL)];

/** Where the windows of a storey start along a wall `width` wide that begins at the near corner: only whole ones, clear of both ends. */
export function windowsAlong(windows: Windows, storey: number, width: number): number[] {
  const out: number[] = [];
  const step = windows.steps?.[storey % windows.steps.length] ?? 0;
  const first = Math.round((windows.gap - windows.w) / 2) + step;
  for (let a = first - windows.gap * 2; a + windows.w <= width - 2; a += windows.gap) if (a >= 2) out.push(a);
  return out;
}

/** The skin of one storey of a wing that is `floors` storeys high. */
export function skinOf(look: HallLook, wing: Wing, storey: number, floors: number): Skin | undefined {
  const name = storey === 0 ? (wing.ground ?? (wing.main ? wing.main : look.ground)) : storey === floors - 1 ? (wing.top ?? (wing.main ? wing.main : (look.top ?? look.main))) : (wing.main ?? look.main);
  return look.skins[name];
}

/** A hall and its block as one building plan, for drawing: the hall's own wings come first and keep their numbers. */
export function withAround(look: HallLook): HallLook {
  const { around, ...own } = look;
  if (!around) return look;
  const n = look.wings.length;
  return {
    ...own,
    skins: { ...around.skins, ...look.skins },
    wings: [...look.wings, ...around.wings],
    features: [...(look.features ?? []), ...(around.features ?? []).map((f) => ({ ...f, wing: f.wing + n }))],
    blocks: [...(look.blocks ?? []), ...(around.blocks ?? [])],
  };
}

/** A hall without its block: all a small picture of it needs. */
export function alone(look: HallLook): HallLook {
  const { around, ...own } = look;
  void around;
  return own;
}
