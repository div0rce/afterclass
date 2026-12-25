// The pens the character art is drawn with (docs/CHARACTER.md §3). A drawing never names a real color: it
// names a role (skin, hair, top, ink), and the player's picks turn roles into colors when a character is
// put together. Coordinates are cells of the big picture, 40 across, with the head's top edge at y 5.5.

/** Every role, and the letter it is stored as in a sprite row. A dot is an empty cell. */
export const ROLES = {
  ink: 'k',
  skin: 's', // ears, hands, legs
  face: 'f', // the head itself: what a blush, a freckle or a beard may be painted on
  shade: 'd', // a nose
  blush: 'c',
  freckle: 'F',
  mole: 'M',
  scar: 'x',
  birthmark: 'X',
  patch: 'L', // skin that has lost its color
  hair: 'h',
  hairLight: 'i',
  hairDark: 'j',
  fade: 'H', // hair cut close enough to show the skin
  brow: 'r',
  beard: 'b',
  stubble: 'B',
  eye: 'e',
  white: 'w',
  pink: 'm', // the inside of a mouth
  lip: 'l',
  top: 't',
  topDark: 'u',
  trim: 'v',
  bottom: 'p',
  bottomDark: 'q',
  shoe: 'o',
  hat: 'a',
  hatDark: 'A',
  hatLight: 'E',
  frame: 'g',
  lens: 'G',
  metal: 'y',
  device: 'z',
  steel: 'n',
  steelDark: 'N',
  red: 'R',
  neck: 'K', // what is worn round the neck
  neckDark: 'D',
  shadow: 'S', // eye shadow, or a mark on the forehead
  erase: '_', // takes away what is under it
};

const NAMES = Object.keys(ROLES);
/** A stand-in color per role, so the rasterizer can tell them apart. */
export const R = Object.fromEntries(NAMES.map((name, i) => [name, `#0000${(i + 1).toString(16).padStart(2, '0')}`]));
export const LETTER = new Map(NAMES.map((name) => [R[name], ROLES[name]]));

const lined = ` stroke="${R.ink}"`;
/** A filled path, with the one-cell ink line round it unless told otherwise. */
export const path = (d, fill, line = true) => `<path d="${d}" fill="${fill}"${line ? lined : ''}/>`;
export const circle = (cx, cy, r, fill, line = true) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"${line ? lined : ''}/>`;
export const oval = (cx, cy, rx, ry, fill, line = true) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"${line ? lined : ''}/>`;
export const box = (x, y, w, h, rx, fill, line = true) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${line ? lined : ''}/>`;
/** A stroke with no fill: a run of cells. */
export const stroke = (d, color, w = 1) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}"/>`;
/** An arm or a leg: a thick stroke with the ink line round it. */
export const limb = (d, color, w) => stroke(d, R.ink, w + 2) + stroke(d, color, w);

/** Whole cells of the big picture. */
export const cell = (x, y, w = 1, h = 1, fill = R.ink) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
/** The same cells on the left and on the right. */
export const both = (x, y, w = 1, h = 1, fill = R.ink) => cell(x, y, w, h, fill) + cell(40 - x - w, y, w, h, fill);
/** Whole cells of the room's picture, which are two big cells each way. */
export const rcell = (x, y, w = 1, h = 1, fill = R.ink) => cell(x * 2, y * 2, w * 2, h * 2, fill);
export const rboth = (x, y, w = 1, h = 1, fill = R.ink) => rcell(x, y, w, h, fill) + rcell(20 - x - w, y, w, h, fill);

/** Shapes that are one mass: a single ink line goes round all of them together. */
export const mass = (color, ...shapes) => `<g union="" fill="${color}"${lined}>${shapes.join('')}</g>`;
/** A lumpy mass: bumps, and wider shapes that fill the middle. */
export const blob = (color, bumps, covers = []) => mass(color, ...bumps.map(([x, y, r]) => circle(x, y, r, color, false)), ...covers.map(([x, y, rx, ry]) => oval(x, y, rx, ry, color, false)));
/** Bumps set round part of an oval, from one angle to another (degrees, 0 at the right, 90 at the top). */
export const ring = (cx, cy, rx, ry, r, from, to, n) =>
  Array.from({ length: n }, (_, i) => {
    const a = ((from + ((to - from) * i) / (n - 1)) * Math.PI) / 180;
    return [Math.round((cx + Math.cos(a) * rx) * 10) / 10, Math.round((cy - Math.sin(a) * ry) * 10) / 10, r];
  });

/** One drawing for both sizes, with cells placed by hand for each where a shape alone would not read. */
export const art = (shape, big = '', room = '') => ({ big: shape + big, room: shape + room });
