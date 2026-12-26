// Puts a character together from its picks (docs/CHARACTER.md §3). The art is a set of sprites, small grids of
// role letters, in two sizes. A character is those sprites painted one over the other in a fixed order, and
// the roles are turned into the player's colors last. Pure and the same everywhere: the server never draws,
// but a test can, and a page draws the same picture on the server and in the browser.
import { BIG, HATS, HEIGHTS, ROLES, ROOM, SLEEVES, SPRITES } from './parts.js';
import type { Field, Picks } from './look.js';
import { CLOTH, EYE, FRAMES, HAIR, INK, LIPS, METAL, PAINT, SKIN, TILES, light, mix } from './palette.js';

/** `big` is the picture an icon is cut from; `room` is drawn on the dorm room's own pixels. */
export type Size = 'big' | 'room';
/**
 * What the big picture's person is doing. `sit` is on something low, facing us: its top edge goes at row
 * `SEAT` and the soles are at row 53, whatever the person's height. `play` and `laugh` sit too, with a game
 * pad in both hands, and with one arm up and one on the belly. `cheer` stands. Someone in a wheelchair stays
 * in it, in every pose.
 */
export type Pose = 'stand' | 'sit' | 'play' | 'laugh' | 'cheer';
/** The row of the big picture where the top edge of what a sitting person sits on goes. */
export const SEAT = 46;
export interface Picture {
  readonly w: number;
  readonly h: number;
  /** One color per cell, row by row. Null is an empty cell. */
  readonly cells: readonly (string | null)[];
}

/** The size of each picture, and how far down the drawing starts for a short, medium and tall person. */
export const FRAME = {
  big: { w: 40, h: 54, top: [8, 6, 4] },
  room: { w: 20, h: 27, top: [4, 3, 2] },
} as const;
/** The icon is this many rows of the big picture, starting two rows above a medium person's drawing. */
export const ICON = 40;

interface Layer {
  readonly key: string;
  /** Rows to move it down, on top of the frame's own. */
  readonly dy?: number;
  /** Painted only where the bare face is. */
  readonly face?: boolean;
  /** A small part laid on the face: the light never falls on it. */
  readonly feature?: boolean;
  /** Thin lines on the face, a mouth or a closed eye: on the deepest skin they are drawn light, or ink would lose them. */
  readonly line?: boolean;
  /** Hair: what is worn on the head may hide it or cut it off. */
  readonly hair?: boolean;
  /** Nothing of it above this row of the drawing: a nose starts under the bridge of a pair of glasses. */
  readonly from?: number;
}

const WHEELCHAIR = 1;
/**
 * Where a mouth can be (`mouthAt`): the rows it moves down from where it is drawn, in the big picture and in
 * the room's, whose rows are twice as tall. When it goes up the nose goes with it, so the two never meet.
 */
const MOUTH_AT = [[0, 0], [-1, 0], [1, 1], [2, 1]] as const;
/** What belongs to the mouth and goes where it goes: a mole by the lip and dimples, and a lip piercing. */
const BY_THE_MOUTH = { mark: new Set([3, 8]), piercing: new Set([4]) } as const;
/** What belongs to the nose: the stud and the septum ring. */
const IN_THE_NOSE = new Set([1, 2]);
/** The beards with hair on the lip. It stays between the nose and the mouth. */
const MOUSTACHE = new Set([1, 2, 3, 6, 7, 9]);
/** The row of the big drawing where a pair of glasses crosses the nose. */
const BRIDGE = 16;
/** Tops that reach over the knees of someone sitting: a tunic and a dress. */
const LONG_TOPS = new Set([9, 11]);
/** The eyes that are only a line: Happy and Line. */
const CLOSED = new Set([5, 6]);
/** Stands for ink in a thin line on the face, until the colors are filled in. */
const LINE = 'line';
/** The same on a beard, which can be as dark as ink itself. */
const LINE_ON_BEARD = 'lineOnBeard';
/** Skin deeper than this gets light lines. */
const DEEP = 0.25;
const R = ROLES;
/** What counts as bare face for a part that is painted "on the face". */
const FACE = new Set<string>([R.face, R.blush, R.freckle, R.mole, R.scar, R.birthmark, R.patch, R.shade, R.stubble, R.beard]);

/** The parts of a character, in the order they are painted. */
function stack(p: Picks, size: Size, pose: Pose): { layers: Layer[]; height: number } {
  const hat = HATS[p.hat]!;
  const chair = p.move === WHEELCHAIR;
  const couch = !chair && (pose === 'sit' || pose === 'play' || pose === 'laugh');
  const seated = chair || couch;
  const height = seated ? 1 : p.height;
  const [big, small, bigUp, smallUp] = HEIGHTS[height]!;
  const [legs, up] = size === 'big' ? [big, bigUp] : [small, smallUp];
  const tuck = hat.tuck ? 1 : 0;
  // On the room's grid a pair of glasses is a ring round one cell, so the eye has to be that cell.
  const gap = size === 'room' && p.glasses > 0 ? 0 : p.eyeGap;
  const mouth = MOUTH_AT[p.mouthAt]![size === 'big' ? 0 : 1];
  const nose = Math.min(0, mouth);
  const layers: Layer[] = [];
  const add = (key: string, more: Omit<Layer, 'key'> = {}): void => void layers.push({ key, ...more });

  const cane = p.move === 2 || p.move === 3;
  // What each arm does, left and right. A cane stays in its hand unless both are needed.
  const [left, right] = { stand: ['', ''], sit: ['', ''], play: ['hold', 'hold'], laugh: ['belly', cane ? 'down' : 'up'], cheer: ['up', cane ? 'down' : 'up'] }[pose];

  if (chair) add('chair.back');
  add(`hair.${p.hair}.behind`, { hair: true });
  if (!couch) add(chair ? 'legs.seat' : `legs.${p.bottom}.${p.build}.${height}`, { dy: -up });
  if (!seated && (p.move === 4 || p.move === 5)) add(`limb.${p.move - 4}.${height}`, { dy: -up });
  if (!couch) add(`shoes.${p.shoes}`, { dy: legs - up });
  if (!left) add(`arms.${SLEEVES[p.top]}.${p.build}`, { dy: -up });
  add(`top.${p.top}.${p.build}`, { dy: -up });
  if (couch) {
    // The knees are nearer to us than the body is.
    add(`lap.${p.bottom}.${LONG_TOPS.has(p.top) ? 1 : 0}`);
    if (p.move === 4 || p.move === 5) add(`limb.${p.move - 4}.1`);
    add(`shoes.${p.shoes}`);
  }
  add(`neck.${p.neck}`, { dy: -up });
  add(`hair.${p.hair}.drape`, { hair: true });
  add(`hat.${p.hat}.cloth`, { dy: -up });
  // Big curly hair under a hat is not cut flat: it is pressed out at the sides instead.
  const flat = `hair.${p.hair}.pressed`;
  if (typeof hat.hair === 'number' && flat in BIG) add(flat);
  else add(`hair.${p.hair}.back`, { hair: true });
  if (hat.ears) add(`ears.${p.ears}`);
  add(`head.${p.head}`);
  add(`mark.${p.mark}.under`, { face: true, feature: true, dy: BY_THE_MOUTH.mark.has(p.mark) ? mouth : 0 });
  add(`freckles.${p.freckles}`, { face: true, feature: true });
  add(`cheeks.${p.cheeks}.${tuck}`, { face: true, feature: true });
  add(`beard.${p.beard}.hang`);
  add(`beard.${p.beard}.on`, { face: true, dy: MOUSTACHE.has(p.beard) ? nose : 0 });
  add(`nose.${p.nose}`, { feature: true, dy: nose, ...(size === 'big' && p.glasses > 0 ? { from: BRIDGE + 1 } : {}) });
  add(`mouth.${p.mouth}`, { feature: true, line: true, dy: mouth });
  add(`eyes.${p.eyes}.${gap}`, { feature: true, line: CLOSED.has(p.eyes) });
  add(`makeup.${p.makeup}.${gap}`, { feature: true });
  add(`brows.${p.brows}.${gap}`, { feature: true });
  add(`mark.${p.mark}.over`, { feature: true });
  if (p.glasses > 0 && hat.ears) add('glasses.arms', { feature: true });
  add(`hair.${p.hair}.front`, { hair: true });
  add(`hat.${p.hat}.front`);
  add(`glasses.${p.glasses}`, { feature: true });
  if (hat.ears) {
    add(`earrings.${p.earrings}`, { feature: true });
    add(`aid.${p.aid}`, { feature: true });
  }
  add(`piercing.${p.piercing}`, { feature: true, dy: BY_THE_MOUTH.piercing.has(p.piercing) ? mouth : IN_THE_NOSE.has(p.piercing) ? nose : 0 });
  if (chair) add('chair.front');
  // Arms that do something are in front of everything: the body, and long hair.
  if (pose === 'play') add('pad', { dy: -up });
  if (left) add(`arm.${left}.0.${SLEEVES[p.top]}.${p.build}`, { dy: -up });
  if (right) add(`arm.${right}.1.${SLEEVES[p.top]}.${p.build}`, { dy: -up });
  if (cane) add(`cane.${p.move - 2}.${p.build}.${height}`, { dy: -up });
  return { layers, height };
}

/** Every role's color for these picks. */
function colors(p: Picks, size: Size): Record<string, string> {
  const skin = SKIN[p.skin]!;
  const hair = HAIR[p.hairColor]![1];
  const beard = p.beardColor === 0 ? hair : HAIR[p.beardColor - 1]![1];
  const top = CLOTH[p.topColor]![1];
  const bottom = CLOTH[p.bottomColor]![1];
  const hat = CLOTH[p.hatColor]![1];
  const neck = CLOTH[p.neckColor]![1];
  const frame = FRAMES[p.glassesColor]![1];
  const dark = (c: string): string => mix(c, INK, 0.3);
  const line = (on: string): string => (light(on) < DEEP ? mix(on, '#ffc9b8', 0.5) : INK);
  return {
    [R.ink]: INK,
    [LINE]: line(skin),
    [LINE_ON_BEARD]: line(beard),
    [R.skin]: skin,
    [R.face]: skin,
    [R.shade]: mix(skin, '#7a2f2a', 0.3),
    [R.blush]: mix(skin, '#ff3d77', 0.42),
    [R.freckle]: mix(skin, '#7a3b1e', 0.5),
    [R.mole]: mix(skin, INK, 0.65),
    [R.scar]: mix(skin, '#ff8fa0', light(skin) > 0.5 ? 0.6 : 0.45),
    [R.birthmark]: mix(skin, '#b0304a', 0.42),
    [R.patch]: mix(skin, '#fff1e6', 0.72),
    [R.hair]: hair,
    [R.hairLight]: mix(hair, '#ffffff', 0.28),
    [R.hairDark]: mix(hair, INK, 0.35),
    [R.fade]: mix(skin, hair, 0.5),
    [R.brow]: light(hair) > 0.55 ? mix(hair, '#5a3a22', 0.55) : mix(hair, INK, 0.45),
    [R.beard]: beard,
    [R.stubble]: mix(skin, beard, 0.4),
    [R.eye]: EYE[p.eyeColor]![1],
    [R.white]: '#ffffff',
    [R.pink]: '#ff6f91',
    [R.lip]: LIPS[p.lips]![1] ?? natural(skin),
    [R.top]: top,
    [R.topDark]: dark(top),
    [R.trim]: light(top) > 0.8 ? mix(top, INK, 0.45) : '#f7f4ea',
    [R.bottom]: bottom,
    [R.bottomDark]: dark(bottom),
    [R.shoe]: CLOTH[p.shoeColor]![1],
    [R.hat]: hat,
    [R.hatDark]: dark(hat),
    [R.hatLight]: mix(hat, '#ffffff', 0.4),
    // A frame in the room is one cell thick round a one-cell eye: softened, or the eye would be lost in it.
    [R.frame]: size === 'room' ? mix(frame, '#ffffff', 0.34) : frame,
    [R.lens]: '#2a2f4d',
    [R.metal]: METAL[p.metal]![1],
    [R.device]: '#d8dcef',
    [R.steel]: '#aab3c8',
    [R.steelDark]: '#59617d',
    [R.red]: '#e63946',
    [R.neck]: neck,
    [R.neckDark]: dark(neck),
    [R.shadow]: PAINT[p.makeup]!,
  };
}

/** The color the room's light leaves on the side away from it. */
const shaded = (c: string): string => mix(c, '#1a1040', 0.24);

function paint(p: Picks, size: Size, pose: Pose = 'stand', forced?: number): Picture {
  const frame = FRAME[size];
  const keys = size === 'big' ? BIG : ROOM;
  const hat = HATS[p.hat]!;
  const { layers, height } = stack(forced === undefined ? p : { ...p, height: forced }, size, pose);
  const top = frame.top[forced ?? height]!;
  const cut = typeof hat.hair === 'number' ? (size === 'big' ? hat.hair : Math.floor(hat.hair / 2)) : null;
  const roles: string[] = new Array<string>(frame.w * frame.h).fill('');
  const small = new Uint8Array(frame.w * frame.h);

  for (const layer of layers) {
    if (layer.hair && hat.hair === 'hide') continue;
    const at = keys[layer.key];
    if (at === undefined) continue;
    const [x0, y0, text] = SPRITES[at]!;
    const rows = text.split('/');
    for (let r = 0; r < rows.length; r++) {
      if (layer.hair && cut !== null && y0 + r < cut) continue;
      const y = y0 + r + top + (layer.dy ?? 0);
      if (y < 0 || y >= frame.h || y - top < (layer.from ?? y - top)) continue;
      const row = rows[r]!;
      for (let c = 0; c < row.length; c++) {
        const role = row[c]!;
        const x = x0 + c;
        if (role === '.' || x < 0 || x >= frame.w) continue;
        const i = y * frame.w + x;
        if (layer.face && !FACE.has(roles[i]!)) continue;
        // Hair pressed down by a hat gets a line along the top, where it comes out from under it.
        roles[i] = role === R.erase ? '' : layer.hair && y0 + r === cut ? R.ink : layer.line && role === R.ink ? (roles[i] === R.beard ? LINE_ON_BEARD : LINE) : role;
        small[i] = layer.feature ? 1 : 0;
      }
    }
  }

  const palette = colors(p, size);
  const cells: (string | null)[] = roles.map((role) => (role === '' ? null : (palette[role] ?? INK)));
  if (size === 'room') {
    // The room's furniture is lit from the upper left, so the cell just inside a person's right edge is darker.
    for (let y = 0; y < frame.h; y++) {
      for (let x = 0; x < frame.w - 1; x++) {
        const i = y * frame.w + x;
        if (roles[i] === '' || roles[i] === R.ink || small[i]) continue;
        if (roles[i + 1] !== R.ink || small[i + 1]) continue;
        // An arm is one cell wide: the one on the lit side keeps its color.
        const thin = x === 0 || roles[i - 1] === R.ink || roles[i - 1] === '';
        if (!thin || x >= frame.w / 2) cells[i] = shaded(cells[i]!);
      }
    }
  }
  return { w: frame.w, h: frame.h, cells };
}

const from = (list: readonly (readonly [string, string])[]): readonly string[] => list.map((c) => c[1]);
const natural = (skin: string): string => mix(skin, '#c2475a', 0.5);

/** Every color a field offers, as it comes out on this person. Null for a field that is not a color. */
export function swatches(field: Field, p: Picks): readonly string[] | null {
  switch (field) {
    case 'skin':
      return SKIN;
    case 'eyeColor':
      return from(EYE);
    case 'lips':
      return LIPS.map(([, color]) => color ?? natural(SKIN[p.skin]!));
    case 'hairColor':
      return from(HAIR);
    case 'beardColor':
      return [HAIR[p.hairColor]![1], ...from(HAIR)];
    case 'glassesColor':
      return from(FRAMES);
    case 'metal':
      return from(METAL);
    case 'hatColor':
    case 'topColor':
    case 'bottomColor':
    case 'shoeColor':
    case 'neckColor':
      return from(CLOTH);
    case 'tile':
      return from(TILES);
    default:
      return null;
  }
}

/** What the headwear covers entirely: hair and ears that a player picks under it would not be seen. */
export function covered(picks: Picks): { readonly hair: boolean; readonly ears: boolean } {
  const hat = HATS[picks.hat]!;
  return { hair: hat.hair === 'hide', ears: !hat.ears };
}

/** The whole person, nothing behind them. Only the big picture has poses. */
export function figure(picks: Picks, size: Size, pose: Pose = 'stand'): Picture {
  return paint(picks, size, size === 'big' ? pose : 'stand');
}

/** The icon: the head and shoulders, cut from the big picture. The same face whatever the person's height. */
export function icon(picks: Picks): Picture {
  const whole = paint(picks, 'big', 'stand', 1);
  const from = (FRAME.big.top[1] - 4) * whole.w;
  return { w: whole.w, h: ICON, cells: whole.cells.slice(from, from + ICON * whole.w) };
}

/** The color of the tile an icon sits on. */
export function tile(picks: Picks): string {
  return TILES[picks.tile]![1];
}

/** A picture as SVG paths, one per color: each is a run of cells per row. For a view box of `w` by `h`. */
export function paths(picture: Picture): readonly { readonly fill: string; readonly d: string }[] {
  const by = new Map<string, string>();
  for (let y = 0; y < picture.h; y++) {
    let x = 0;
    while (x < picture.w) {
      const color = picture.cells[y * picture.w + x];
      if (!color) {
        x++;
        continue;
      }
      let n = 1;
      while (x + n < picture.w && picture.cells[y * picture.w + x + n] === color) n++;
      by.set(color, `${by.get(color) ?? ''}M${x} ${y}h${n}v1h-${n}z`);
      x += n;
    }
  }
  return [...by].map(([fill, d]) => ({ fill, d }));
}
