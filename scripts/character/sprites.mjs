// Turns the drawings in parts.mjs into sprites: small grids of role letters, cut down to the cells they use,
// in two sizes. This is what scripts/build-character-art.mjs writes into packages/core, and what its test
// compares with the file that is checked in.
import { LETTER, ROLES } from './draw.mjs';
import * as P from './parts.mjs';
import { pixelate } from './pixelate.mjs';

/** Rows above the top of a drawing, so tall hair is not cut off while it is drawn. */
const PAD = 8;
const BOX = [40, 72];

function lay(svg, cols) {
  if (!svg) return null;
  const grid = pixelate(`<g transform="translate(0 ${PAD})">${svg}</g>`, BOX, cols);
  let [x0, y0, x1, y1] = [grid.w, grid.h, -1, -1];
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      if (!grid.cells[y * grid.w + x]) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;
  const rows = [];
  for (let y = y0; y <= y1; y++) {
    let row = '';
    for (let x = x0; x <= x1; x++) {
      const c = grid.cells[y * grid.w + x];
      const letter = c ? LETTER.get(c) : '.';
      if (!letter) throw new Error(`a drawing used a color that is not a role: ${c}`);
      row += letter;
    }
    rows.push(row);
  }
  return [x0, y0 - (PAD * cols) / 40, rows.join('/')];
}

/** Every sprite, by key, for the big picture and for the room's. */
export function sprites() {
  const big = {};
  const room = {};
  const put = (key, drawing) => {
    if (!drawing) return;
    const b = lay(drawing.big, 40);
    const r = lay(drawing.room, 20);
    if (b) big[key] = b;
    if (r) room[key] = r;
  };
  const cells = (b, r = '') => ({ big: b ?? '', room: r ?? '' });
  const path = (d, fill) => `<path d="${d}" fill="${fill}" stroke="#000001"/>`;

  P.HEADS.forEach(([, d], i) => put(`head.${i}`, { big: path(d, color('face')), room: path(d, color('face')) }));
  P.EARS.forEach(([, b, r], i) => put(`ears.${i}`, cells(b, r)));
  P.EYES.forEach(([, b, r], i) => P.GAPS.forEach((x, g) => put(`eyes.${i}.${g}`, cells(b(x), r([6, 7, 5][g])))));
  P.BROWS.forEach(([, b, r], i) => P.GAPS.forEach((x, g) => put(`brows.${i}.${g}`, cells(b?.(x), r?.([6, 7, 5][g])))));
  P.NOSES.forEach(([, b, r], i) => put(`nose.${i}`, cells(b, r)));
  P.MOUTHS.forEach(([, b, r], i) => put(`mouth.${i}`, cells(b, r)));
  P.CHEEKS.forEach(([, b, r], i) => [0, 1].forEach((t) => put(`cheeks.${i}.${t}`, cells(b?.[t], r?.[t]))));
  P.FRECKLES.forEach(([, b], i) => put(`freckles.${i}`, cells(b)));
  P.MARKS.forEach(([, m], i) => Object.entries(m).forEach(([slot, a]) => put(`mark.${i}.${slot}`, a)));
  P.BEARDS.forEach(([, m], i) => Object.entries(m).forEach(([slot, a]) => put(`beard.${i}.${slot}`, a)));
  P.GLASSES.forEach(([, b, r], i) => put(`glasses.${i}`, cells(b, r)));
  put('glasses.arms', P.GLASSES_ARMS);
  P.EARRINGS.forEach(([, b, r], i) => put(`earrings.${i}`, cells(b, r)));
  P.PIERCINGS.forEach(([, b], i) => put(`piercing.${i}`, cells(b)));
  P.MAKEUP.forEach(([, b, r], i) => P.GAPS.forEach((x, g) => put(`makeup.${i}.${g}`, cells(b?.(x), r))));
  P.NECKS.forEach(([, b, r], i) => put(`neck.${i}`, cells(b, r)));
  P.AIDS.forEach(([, b, r], i) => put(`aid.${i}`, cells(b, r)));
  P.HAIR.forEach(([, m], i) => Object.entries(m).forEach(([slot, a]) => put(`hair.${i}.${slot}`, a)));
  P.HATS.forEach(([, , m], i) => Object.entries(m).forEach(([slot, a]) => put(`hat.${i}.${slot}`, a)));
  P.BUILDS.forEach((_, b) => {
    P.TOPS.forEach(([, , draw], i) => put(`top.${i}.${b}`, draw(b)));
    P.SLEEVES.forEach((sleeve, s) => put(`arms.${s}.${b}`, P.arms(sleeve, b)));
    P.HEIGHTS.forEach(([, e, re], h) => {
      P.BOTTOMS.forEach(([, draw], i) => put(`legs.${i}.${b}.${h}`, draw(b, e, re)));
      put(`cane.0.${b}.${h}`, P.cane(false, b, e, re));
      put(`cane.1.${b}.${h}`, P.cane(true, b, e, re));
    });
  });
  P.HEIGHTS.forEach(([, e, re], h) => [0, 1].forEach((side) => put(`limb.${side}.${h}`, P.prosthetic(side, e, re))));
  put('legs.seat', P.SEATED);
  P.BOTTOMS.forEach(([name], i) => P.LAPS[name].forEach((lap, long) => put(`lap.${i}.${long}`, cells(lap))));
  P.BUILDS.forEach((_, b) => P.SLEEVES.forEach((sleeve, s) => P.GESTURES.forEach((kind) => [0, 1].forEach((side) => put(`arm.${kind}.${side}.${s}.${b}`, cells(P.gesture(kind, side, sleeve, b)))))));
  put('phone', cells(P.PHONE));
  P.SHOES.forEach(([, a], i) => put(`shoes.${i}`, a));
  put('chair.back', P.WHEELCHAIR.back);
  put('chair.front', P.WHEELCHAIR.front);
  return { big, room };
}

function color(role) {
  const letter = ROLES[role];
  for (const [hex, l] of LETTER) if (l === letter) return hex;
  throw new Error(role);
}

/** What the options are called, in the order a saved character stores them. */
export function names() {
  const first = (list) => list.map((o) => o[0]);
  return {
    head: first(P.HEADS),
    ears: first(P.EARS),
    cheeks: first(P.CHEEKS),
    freckles: first(P.FRECKLES),
    mark: first(P.MARKS),
    eyes: first(P.EYES),
    eyeGap: ['Usual', 'Closer', 'Wider'],
    brows: first(P.BROWS),
    nose: first(P.NOSES),
    mouth: first(P.MOUTHS),
    mouthAt: ['Usual', 'Higher', 'Lower', 'Lowest'],
    hair: first(P.HAIR),
    beard: first(P.BEARDS),
    glasses: first(P.GLASSES),
    hat: first(P.HATS),
    earrings: first(P.EARRINGS),
    piercing: first(P.PIERCINGS),
    aid: first(P.AIDS),
    makeup: first(P.MAKEUP),
    neck: first(P.NECKS),
    build: first(P.BUILDS),
    height: first(P.HEIGHTS),
    top: first(P.TOPS),
    bottom: first(P.BOTTOMS),
    shoes: first(P.SHOES),
    move: P.MOVES,
  };
}

/** The file packages/core keeps: every sprite once, the keys that point at them, and the rules that go with the art. */
export function source() {
  const { big, room } = sprites();
  const pool = [];
  const seen = new Map();
  const index = (sprite) => {
    const id = JSON.stringify(sprite);
    if (!seen.has(id)) {
      seen.set(id, pool.length);
      pool.push(sprite);
    }
    return seen.get(id);
  };
  const keys = (set) => Object.fromEntries(Object.keys(set).sort().map((k) => [k, index(set[k])]));
  const bigKeys = keys(big);
  const roomKeys = keys(room);
  const lines = [
    '// Generated by scripts/build-character-art.mjs from scripts/character/parts.mjs. Do not edit: change the',
    '// drawings there and run the script. A test fails when this file and the drawings disagree.',
    '',
    '/** A sprite: the column and row of its top left cell, then its rows of role letters, split by a slash. */',
    'export type Sprite = readonly [number, number, string];',
    '',
    `export const ROLES = ${JSON.stringify(ROLES)} as const;`,
    '',
    `export const NAMES = ${JSON.stringify(names())} as const;`,
    '',
    '/** What a thing worn on the head does to the hair, the ears and the blush under it. */',
    `export const HATS: readonly { readonly hair: 'keep' | 'hide' | number; readonly ears: boolean; readonly tuck: boolean }[] = ${JSON.stringify(P.HATS.map((h) => h[1]))};`,
    '',
    '/** The sleeves each top has: an index into the arm sprites. */',
    `export const SLEEVES: readonly number[] = ${JSON.stringify(P.TOPS.map((t) => P.SLEEVES.indexOf(t[1])))};`,
    '',
    '/** For each height: rows the legs gain or lose (big, room) and rows the body slides up under the chin (big, room). */',
    `export const HEIGHTS: readonly (readonly [number, number, number, number])[] = ${JSON.stringify(P.HEIGHTS.map(([, ...rows]) => rows))};`,
    '',
    'export const SPRITES: readonly Sprite[] = [',
    ...pool.map((s) => `  ${JSON.stringify(s)},`),
    '];',
    '',
    `export const BIG: Readonly<Record<string, number>> = ${JSON.stringify(bigKeys)};`,
    '',
    `export const ROOM: Readonly<Record<string, number>> = ${JSON.stringify(roomKeys)};`,
    '',
  ];
  return lines.join('\n');
}
