// Every part a character can be made of (docs/CHARACTER.md §2 and §3), drawn once and laid on two grids: the
// big picture (40 cells across: the icon, the maker, the profile) and the room's picture (20 across: one cell
// is one pixel of the dorm room's art). Big soft shapes are curves, the same for both sizes. Small parts
// (eyes, mouths, glasses) are placed cell by cell, once for each size, so both sides of a face always match.
//
// The order of the options in each list is what a saved character stores. Add to the end of a list; never
// reorder or remove, or every saved character that uses a later option changes (CHARACTER-INV-2).
import { R, art, blob, both, box, cell, circle, limb, mass, oval, path, rboth, rcell, ring, stroke } from './draw.mjs';

/** The same path on the other side of the face. Absolute M, L and C only. */
const flip = (d) => d.replace(/(-?\d*\.?\d+) (-?\d*\.?\d+)/g, (_, x, y) => `${Math.round((40 - Number(x)) * 100) / 100} ${y}`);
const pair = (d, fill, line = true) => path(d, fill, line) + path(flip(d), fill, line);

// ---- The head --------------------------------------------------------------------------------------
// All heads share one top, so every hair fits every head. They differ in the cheeks and the chin.
export const HEADS = [
  ['Round', 'M7.4 16.5C7.4 9.5 12.5 5.5 20 5.5C27.5 5.5 32.6 9.5 32.6 16.5C32.6 24 28 27.5 20 27.5C12 27.5 7.4 24 7.4 16.5Z'],
  ['Oval', 'M8.4 15.5C8.4 9 13 5.5 20 5.5C27 5.5 31.6 9 31.6 15.5C31.6 22.5 27 27.8 20 27.8C13 27.8 8.4 22.5 8.4 15.5Z'],
  ['Heart', 'M7.4 14.5C7.4 9 12.5 5.5 20 5.5C27.5 5.5 32.6 9 32.6 14.5C32.6 19.5 25 28 20 28C15 28 7.4 19.5 7.4 14.5Z'],
  ['Square', 'M7.4 15C7.4 9 12 5.5 20 5.5C28 5.5 32.6 9 32.6 15L32.6 25.4L30.4 27.5L9.6 27.5L7.4 25.4Z'],
  ['Soft', 'M7.4 14.5C7.4 9 12.5 5.5 20 5.5C27.5 5.5 32.6 9 32.6 14.5C33.6 18 34 24.2 30.6 26.2C28 27.5 24 27.5 20 27.5C16 27.5 12 27.5 9.4 26.2C6 24.2 6.4 18 7.4 14.5Z'],
];

const ears = (cx, cy, r) => circle(cx, cy, r, R.skin) + circle(40 - cx, cy, r, R.skin);
/** The rows of the room's picture an ear takes, beside the head. */
const roomEars = (y, h) => rboth(2, y, 1, h, R.skin) + rboth(1, y, 1, h) + rboth(2, y - 1) + rboth(2, y + h);
export const EARS = [
  ['Regular', ears(6.8, 18.6, 1.9), roomEars(8, 2)],
  ['Small', box(5, 17.6, 4, 2.8, 0.6, R.skin) + box(31, 17.6, 4, 2.8, 0.6, R.skin), roomEars(9, 1)],
  ['Big', ears(6.2, 18.4, 2.5), roomEars(7, 3)],
];

// ---- The face --------------------------------------------------------------------------------------
/** Where the left eye starts, for eyes set as usual, closer and wider. */
export const GAPS = [12, 13, 11];
const glint = (x, y) => cell(x, y, 1, 1, R.white) + cell(40 - x - 2, y, 1, 1, R.white);
const roomTall = (x) => rboth(x, 8) + rboth(x, 9, 1, 1, R.eye);

export const EYES = [
  ['Dot', (x) => both(x, 17, 2, 1) + both(x, 18, 2, 1, R.eye), (x) => rboth(x, 8)],
  ['Tall', (x) => both(x, 16, 2, 2) + both(x, 18, 2, 1, R.eye) + glint(x, 16), roomTall],
  ['Almond', (x) => both(x, 16, 2, 2) + both(x, 18, 2, 1, R.eye) + glint(x, 16) + both(x - 1, 16), roomTall],
  ['Big', (x) => both(x, 15, 2, 3) + both(x, 18, 2, 1, R.eye) + glint(x, 15) + cell(x + 1, 17, 1, 1, R.white) + cell(40 - x - 1, 17, 1, 1, R.white), roomTall],
  ['Sleepy', (x) => both(x - 1, 16, 4, 1) + both(x, 17, 2, 1, R.eye), (x) => rboth(x, 8, 2, 1)],
  ['Happy', (x) => both(x - 1, 17) + both(x, 16, 2, 1) + both(x + 2, 17), (x) => rboth(x, 8, 2, 1)],
  ['Line', (x) => both(x - 1, 17, 4, 1), (x) => rboth(x, 8, 2, 1)],
  ['Lashes', (x) => both(x, 16, 2, 2) + both(x, 18, 2, 1, R.eye) + glint(x, 16) + both(x - 1, 16) + both(x - 2, 15), roomTall],
  ['Wink', (x) => cell(x - 1, 17) + cell(x, 16, 2, 1) + cell(x + 2, 17) + cell(40 - x - 2, 16, 2, 2) + cell(40 - x - 2, 18, 2, 1, R.eye) + cell(40 - x - 2, 16, 1, 1, R.white), (x) => rcell(x, 8, 2, 1) + rcell(20 - x - 1, 8) + rcell(20 - x - 1, 9, 1, 1, R.eye)],
  ['Wide', (x) => both(x - 1, 15, 4, 1) + both(x - 1, 16, 4, 3, R.white) + both(x, 16, 2, 2) + both(x, 18, 2, 1, R.eye), roomTall],
  ['Narrow', (x) => both(x - 1, 16, 4, 1) + both(x - 1, 17, 1, 1, R.white) + both(x, 17, 2, 1, R.eye) + both(x + 2, 17, 1, 1, R.white), (x) => rboth(x, 8, 2, 1)],
  ['Hooded', (x) => both(x - 1, 15, 4, 1, R.shade) + both(x, 16, 2, 2) + both(x, 18, 2, 1, R.eye) + glint(x, 16), roomTall],
  ['Downturned', (x) => both(x, 16, 2, 2) + both(x, 18, 2, 1, R.eye) + glint(x, 16) + both(x - 1, 17) + both(x - 2, 18), roomTall],
];

export const BROWS = [
  ['Soft', (x) => both(x, 14, 2, 1, R.brow), null],
  ['None', null, null],
  ['Thick', (x) => both(x - 1, 14, 3, 1, R.brow), (x) => rboth(x, 6, 1, 1, R.brow)],
  ['Bushy', (x) => both(x - 1, 14, 3, 1, R.brow) + both(x, 13, 2, 1, R.brow), (x) => rboth(x, 6, 1, 1, R.brow)],
  ['Arched', (x) => both(x - 1, 14, 1, 1, R.brow) + both(x, 13, 2, 1, R.brow) + both(x + 2, 14, 1, 1, R.brow), null],
  ['Straight', (x) => both(x - 1, 14, 4, 1, R.brow), (x) => rboth(x, 6, 1, 1, R.brow)],
  ['Raised', (x) => both(x - 1, 14, 2, 1, R.brow) + both(x + 1, 13, 2, 1, R.brow), null],
  ['Set', (x) => both(x - 1, 13, 2, 1, R.brow) + both(x + 1, 14, 2, 1, R.brow), (x) => rboth(x, 6, 1, 1, R.brow)],
];

// A nose ends at row 18 and a mouth starts at row 20, so there is always a row of face between the two. A
// mouth can be moved (`mouthAt`, draw.ts); a test holds every pair apart wherever it is.
export const NOSES = [
  ['None', '', ''],
  ['Dot', cell(19, 18, 2, 1, R.shade), ''],
  ['Nostrils', cell(18, 18, 1, 1, R.shade) + cell(21, 18, 1, 1, R.shade), ''],
  ['Line', cell(20, 16, 1, 3, R.shade), ''],
  ['Wide', cell(18, 18, 4, 1, R.shade), rcell(9, 8, 2, 1, R.shade)],
  ['Button', cell(19, 17, 2, 2, R.shade), rcell(9, 8, 2, 1, R.shade)],
  ['Pointed', cell(20, 17, 1, 1, R.shade) + cell(19, 18, 2, 1, R.shade), ''],
  ['Big', cell(18, 16, 1, 2, R.shade) + cell(21, 16, 1, 2, R.shade) + cell(17, 18, 6, 1, R.shade), rcell(9, 7, 2, 2, R.shade)],
];

const teeth = cell(17, 20, 6, 1) + cell(17, 21) + cell(22, 21) + cell(18, 21, 4, 1, R.white) + cell(18, 22, 4, 1);
const roomTeeth = rcell(8, 10) + rcell(9, 10, 2, 1, R.white) + rcell(11, 10);
export const MOUTHS = [
  ['Smile', both(18, 20) + cell(19, 21, 2, 1), rcell(9, 10, 2, 1)],
  ['Cat', both(17, 20) + both(19, 20) + both(18, 21), rcell(9, 10, 2, 1)],
  ['Flat', cell(18, 21, 4, 1), rcell(9, 10, 2, 1)],
  ['Oh', cell(19, 20, 2, 1) + cell(18, 21) + cell(21, 21) + cell(19, 21, 2, 1, R.pink) + cell(19, 22, 2, 1), rcell(9, 10, 2, 1)],
  ['Grin', cell(18, 20, 4, 1) + cell(18, 21) + cell(21, 21) + cell(19, 21, 2, 1, R.pink) + cell(19, 22, 2, 1), rcell(9, 10, 2, 1, R.pink)],
  ['Teeth', teeth, roomTeeth],
  ['Lips', both(18, 20) + cell(19, 20, 2, 2, R.lip) + cell(19, 22, 2, 1), rcell(9, 10, 2, 1, R.lip)],
  ['Smirk', cell(18, 21, 3, 1) + cell(21, 20), rcell(9, 10, 2, 1)],
  ['Tongue', both(18, 20) + cell(19, 21, 2, 1) + cell(19, 22, 2, 1, R.pink), rcell(9, 10, 2, 1, R.pink)],
  ['Braces', teeth + cell(18, 21, 1, 1, R.steel) + cell(20, 21, 1, 1, R.steel), roomTeeth],
  ['Frown', both(18, 21) + cell(19, 20, 2, 1), rcell(9, 10, 2, 1)],
  ['Full lips', cell(18, 20, 4, 1, R.lip) + cell(17, 21, 6, 1) + cell(18, 22, 4, 1, R.lip), rcell(9, 10, 2, 1, R.lip) + rcell(9, 11, 2, 1, R.lip)],
  ['Laugh', cell(17, 20, 6, 1) + both(17, 21) + cell(18, 21, 4, 1, R.white) + both(18, 22) + cell(19, 22, 2, 1, R.pink) + cell(19, 23, 2, 1), rcell(9, 10, 2, 1) + rcell(9, 11, 2, 1, R.pink)],
];

/** Blush. The second drawing sits one cell in, for when a scarf covers the edge of the face. */
export const CHEEKS = [
  ['Blush', [both(9, 20, 3, 2, R.blush), both(10, 20, 3, 2, R.blush)], [rboth(5, 10, 1, 1, R.blush), rboth(6, 10, 1, 1, R.blush)]],
  ['None', null, null],
  ['Rosy', [both(8, 19, 4, 3, R.blush), both(10, 19, 3, 3, R.blush)], [rboth(4, 10, 2, 1, R.blush), rboth(6, 10, 1, 1, R.blush)]],
];

export const FRECKLES = [
  ['None', ''],
  ['A few', both(9, 18, 1, 1, R.freckle) + both(11, 17, 1, 1, R.freckle)],
  ['Many', both(9, 18, 1, 1, R.freckle) + both(11, 17, 1, 1, R.freckle) + both(10, 19, 1, 1, R.freckle) + both(13, 19, 1, 1, R.freckle) + cell(18, 18, 1, 1, R.freckle) + cell(21, 18, 1, 1, R.freckle)],
];

/** Marks on the skin. `under` is painted on the bare face; `over` is painted after the brows. */
export const MARKS = [
  ['None', {}],
  ['Mole, cheek', { under: art('', cell(11, 23, 1, 1, R.mole)) }],
  ['Mole, other cheek', { under: art('', cell(28, 23, 1, 1, R.mole)) }],
  ['Mole, lip', { under: art('', cell(23, 19, 1, 1, R.mole)) }],
  ['Scar, brow', { over: art('', cell(27, 12, 1, 4, R.scar), rcell(13, 6, 1, 1, R.scar)) }],
  ['Scar, cheek', { under: art('', cell(10, 22, 1, 1, R.scar) + cell(11, 23, 1, 1, R.scar) + cell(12, 24, 1, 1, R.scar), rcell(5, 11, 1, 1, R.scar)) }],
  ['Birthmark', { under: art(path('M8 13C10.2 12 12.6 13 12.6 15.6C12.6 18.2 11 20.6 9.4 21.2C8.4 20 7.4 16 8 13Z', R.birthmark, false)) }],
  ['Vitiligo', { under: art(oval(27, 17.4, 3.2, 3.4, R.patch, false) + oval(15, 23.4, 2.6, 2, R.patch, false) + oval(12.4, 9.6, 2.4, 1.8, R.patch, false)) }],
  ['Dimples', { under: art('', both(14, 21, 1, 2, R.shade)) }],
  ['Tired eyes', { under: art('', both(12, 19, 3, 1, R.shade)) }],
  ['Spots', { under: art('', cell(11, 23, 1, 1, R.scar) + cell(14, 24, 1, 1, R.scar) + cell(27, 22, 1, 1, R.scar) + cell(24, 13, 1, 1, R.scar) + cell(17, 13, 1, 1, R.scar)) }],
  ['Cleft chin', { under: art('', cell(19, 25, 2, 1, R.shade)) }],
];

const BEARD_FULL = 'M5 19.2C9 22 12 22.6 14.5 22C16 21.6 16.6 19.4 20 19.4C23.4 19.4 24 21.6 25.5 22C28 22.6 31 22 35 19.2L35 30L5 30Z';
const moustache = cell(17, 19, 6, 1, R.beard) + both(16, 20, 1, 1, R.beard);
const roomMoustache = rcell(8, 9, 4, 1, R.beard);
/** Facial hair. `on` is painted only where the face is; `hang` is a shape of its own below the chin. */
export const BEARDS = [
  ['None', {}],
  ['Stubble', { on: art(path(BEARD_FULL, R.stubble, false)) }],
  ['Moustache', { on: art('', moustache, roomMoustache) }],
  ['Goatee', { on: art(path('M16.4 22.6L23.6 22.6L23.2 28L16.8 28Z', R.beard, false), moustache + both(16, 21, 1, 2, R.beard), roomMoustache) }],
  ['Chin strap', { on: art(path('M4 17L8.8 17C8.8 24.4 13 25.8 20 25.8C27 25.8 31.2 24.4 31.2 17L36 17L36 30L4 30Z', R.beard, false)) }],
  ['Short beard', { on: art(path('M4 20.4C10 23 14 23.6 20 23.6C26 23.6 30 23 36 20.4L36 30L4 30Z', R.beard, false)) }],
  ['Full beard', { on: art(path(BEARD_FULL, R.beard, false)) }],
  [
    'Long beard',
    {
      hang: art(path('M10.4 24.5C10.4 31 15 35 20 35.5C25 35 29.6 31 29.6 24.5Z', R.beard, false) + stroke('M9.9 25C9.9 31.6 15 35.7 20 36.1C25 35.7 30.1 31.6 30.1 25', R.ink)),
      on: art(path(BEARD_FULL, R.beard, false)),
    },
  ],
  ['Sideburns', { on: art('', both(6, 15, 3, 6, R.beard) + both(8, 20, 2, 1, R.beard), rboth(4, 7, 1, 4, R.beard)) }],
  ['Handlebar', { on: art('', cell(17, 19, 6, 1, R.beard) + both(15, 20, 2, 1, R.beard) + both(14, 19, 1, 1, R.beard), roomMoustache + rboth(7, 8, 1, 1, R.beard)) }],
];

const bridge = cell(16, 16, 8, 1, R.frame);
const roomRing = rboth(5, 7, 3, 1, R.frame) + rboth(5, 9, 3, 1, R.frame) + rboth(5, 8, 1, 1, R.frame) + rboth(7, 8, 1, 1, R.frame) + rcell(8, 8, 4, 1, R.frame);
const squareFrame = both(10, 15, 6, 1, R.frame) + both(10, 20, 6, 1, R.frame) + both(10, 16, 1, 4, R.frame) + both(15, 16, 1, 4, R.frame);
/** Glasses. The arms are a part of their own, so hair at the temples can cover them. */
export const GLASSES = [
  ['None', '', ''],
  ['Round', both(11, 15, 4, 1, R.frame) + both(11, 20, 4, 1, R.frame) + both(10, 16, 1, 4, R.frame) + both(15, 16, 1, 4, R.frame) + bridge, roomRing],
  ['Square', squareFrame + bridge, roomRing],
  ['Big', both(10, 14, 5, 1, R.frame) + both(10, 21, 5, 1, R.frame) + both(9, 15, 1, 6, R.frame) + both(15, 15, 1, 6, R.frame) + bridge, roomRing],
  ['Half rim', both(10, 15, 6, 1, R.frame) + both(10, 16, 1, 3, R.frame) + both(15, 16, 1, 3, R.frame) + bridge, rboth(5, 7, 3, 1, R.frame) + rcell(8, 7, 4, 1, R.frame)],
  ['Shades', both(11, 16, 4, 4, R.lens) + squareFrame + bridge, rboth(5, 8, 3, 2, R.lens) + rboth(5, 7, 3, 1, R.frame) + rcell(8, 7, 4, 1, R.frame)],
  ['Thin', both(11, 16, 4, 1, R.frame) + both(11, 19, 4, 1, R.frame) + both(10, 17, 1, 2, R.frame) + both(15, 17, 1, 2, R.frame) + bridge, roomRing],
];
export const GLASSES_ARMS = art('', both(8, 17, 2, 1, R.frame), rboth(3, 8, 2, 1, R.frame));

export const EARRINGS = [
  ['None', '', ''],
  ['Studs', both(6, 20, 1, 1, R.metal), rboth(2, 10, 1, 1, R.metal)],
  ['Hoops', both(5, 21, 2, 2, R.metal), rboth(2, 11, 1, 1, R.metal)],
  ['Drops', both(6, 21, 1, 3, R.metal), rboth(2, 11, 1, 1, R.metal)],
  ['One stud', cell(6, 20, 1, 1, R.metal), rcell(2, 10, 1, 1, R.metal)],
];

export const PIERCINGS = [
  ['None', ''],
  ['Nose stud', cell(21, 18, 1, 1, R.metal)],
  ['Septum', cell(19, 18, 2, 1, R.metal)],
  ['Brow', cell(29, 13, 1, 2, R.metal)],
  ['Lip', cell(22, 21, 1, 1, R.metal)],
];

/** Over the eye and round its outer corner, so the color still shows inside a pair of glasses. */
const lids = (x) => both(x - 1, 15, 4, 1, R.shadow) + both(x - 1, 16, 1, 1, R.shadow);
/** What is painted on the face. The lids sit over the eyes, so they move with them. */
export const MAKEUP = [
  ['None', null],
  ['Liner', (x) => both(x - 1, 16, 1, 1) + both(x - 2, 15, 1, 1)],
  ['Pink lids', lids],
  ['Blue lids', lids],
  ['Violet lids', lids],
  ['Gold lids', lids],
  ['Bindi', () => cell(19, 14, 2, 2, R.shadow), rcell(9, 6, 2, 1, R.shadow)],
  ['Tilak', () => cell(19, 11, 2, 5, R.shadow), rcell(9, 5, 2, 2, R.shadow)],
  ['Glitter', () => both(10, 18, 1, 1, R.shadow) + both(8, 17, 1, 1, R.shadow) + both(9, 16, 1, 1, R.shadow)],
];

/** Hearing devices, worn where they are worn. */
export const AIDS = [
  ['None', '', ''],
  ['Hearing aids', both(5, 16, 1, 3, R.device) + both(6, 15, 1, 1, R.device), rboth(1, 8, 1, 2, R.device) + rboth(2, 7, 1, 1, R.device)],
  ['Hearing aid', cell(34, 16, 1, 3, R.device) + cell(33, 15, 1, 1, R.device), rcell(18, 8, 1, 2, R.device) + rcell(17, 7, 1, 1, R.device)],
  ['Cochlear implant', circle(32.4, 11.6, 1.6, R.device) + cell(34, 14, 1, 5, R.device), rcell(16, 4, 2, 2, R.device) + rcell(18, 7, 1, 3, R.device)],
];

// ---- Hair ------------------------------------------------------------------------------------------
// A hair is up to five parts: `behind` the whole person, `drape` over the shoulders, `back` behind the head
// and `front` over the forehead. `pressed` takes the place of `back` when a hat flattens it.
const cap = (top = 5, line = 10.5, side = 15.5, half = 13) =>
  `M${20 - half} ${side}C${20 - half} ${top + 3.5} ${20 - half + 5.5} ${top} 20 ${top}C${20 + half - 5.5} ${top} ${20 + half} ${top + 3.5} ${20 + half} ${side}C${20 + half - 3} ${line + 1.3} 26 ${line} 20 ${line}C14 ${line} ${20 - half + 3} ${line + 1.3} ${20 - half} ${side}Z`;
const curtain = (top = 4, side = 17, part = 8.4) => `M6.5 ${side}C6 ${top + 4} 12 ${top} 20 ${top}C28 ${top} 34 ${top + 4} 33.5 ${side}L31.5 ${side}C31 13 27 10 20 ${part}C13 10 9 13 8.5 ${side}Z`;
const FRINGE = 'M6.6 17.5C5.8 8 12 4.3 20 4.3C28 4.3 34.2 8 33.4 17.5L31.6 17.5L31.2 13.5L27 13.5L27 12.5L22 12.5L22 13.5L15 13.5L15 12.5L10 12.5L10 13.5L8.8 13.5L8.4 17.5Z';
const SWOOP = 'M6.5 17C6 8 12 4 20 4C28 4 34 8 33.5 17L31.5 17C31.4 15 31 14 30 13C24 13.5 16 12.5 12 9.2C10 11 8.8 13.5 8.5 17Z';
const BUZZ = 'M7.7 14.5C8 8.6 13 5.3 20 5.3C27 5.3 32 8.6 32.3 14.5C29.6 10.8 25.6 9.8 20 9.8C14.4 9.8 10.4 10.8 7.7 14.5Z';
const BOB = 'M5.5 15C5.5 7 12 3.4 20 3.4C28 3.4 34.5 7 34.5 15L35 26.5C35 28 33 28.5 31 28L9 28C7 28.5 5 28 5 26.5Z';
const LONG = 'M5.5 15C5.5 7 12 3.4 20 3.4C28 3.4 34.5 7 34.5 15C35.5 24 34.5 33 32 38L8 38C5.5 33 4.5 24 5.5 15Z';
const roomShine = rcell(6, 3, 2, 1, R.hairLight);
const shine = cell(12, 7, 5, 1, R.hairLight) + cell(11, 8, 1, 1, R.hairLight);
const curls = blob(R.hair, [[10.6, 10.2, 2.5], [15.4, 11, 2.5], [20.4, 11.2, 2.5], [25.4, 10.8, 2.5], [29.6, 9.8, 2.3]], [[20.3, 8.6, 10.6, 2.6]]);
/** What is left of big curly hair on either side of a hat. */
const pressed = art(blob(R.hair, [[7.4, 14.6, 3], [6, 18, 3], [7.6, 21, 2.4], [32.6, 14.6, 3], [34, 18, 3], [32.4, 21, 2.4]]), both(5, 16, 2, 1, R.hairDark) + both(6, 20, 1, 1, R.hairDark));
/** Hides the top of a fringe's line, so it runs into the hair behind it. */
const melt = (y, rx = 11, ry = 4) => oval(20, y, rx, ry, R.hair, false);
/** The same in the room, where a curl is one darker cell. */
const roomCoils = (...at) => at.map(([x, y]) => rcell(x, y, 1, 1, R.hairDark)).join('');
/** Short dark arcs: the curls inside a mass of hair. */
const coils = (...at) => at.map(([x, y]) => cell(x, y, 2, 1, R.hairDark) + cell(x + 2, y + 1, 1, 1, R.hairDark)).join('');
const puff = (cx, cy) => blob(R.hair, ring(cx, cy, 4, 4, 2.6, 0, 315, 8), [[cx, cy, 4.7, 4.7]]);
const locs = [[8.6, 9.5, 5.5], [11.6, 9.8, 4.2], [14.8, 9.8, 3.4], [22.6, 9.8, 3.4], [25.8, 9.8, 4.2], [28.8, 9.5, 5.5]].map(([x, y, h]) => box(x, y, 2.6, h, 1.3, R.hair)).join('');
/** Locks that fall in front of the shoulders. In the room, hair behind the arms would be hidden by them. */
const roomLocks = (to, extra = '') => rboth(3, 11, 2, to - 11, R.hair) + rboth(2, 11, 1, to - 11) + rboth(5, 13, 1, to - 13) + rboth(3, to, 2, 1) + extra;
const roomOnly = (room) => ({ big: '', room });
const roomLocs = mass(R.hair, box(6.4, 9, 27.2, 4, 1, R.hair, false), box(6.4, 9, 4, 7, 1, R.hair, false), box(29.6, 9, 4, 7, 1, R.hair, false)) + [5, 7, 9, 11, 13].map((x) => rcell(x, 4, 1, 2, R.hairDark)).join('');
const strands = (bottoms) => bottoms.map((to, i) => box(4.4 + i * 3.16, 14, 2.8, to - 14, 1.4, R.hair)).join('');

const LOCS = { big: path(cap(4.6, 10, 15.2), R.hair) + locs, room: path(cap(4.6, 10, 15.2), R.hair) + roomLocs };

export const HAIR = [
  ['Bald', {}],
  ['Buzz', { front: art(path(BUZZ, R.hair)) }],
  ['Crop', { front: art(path(cap(4.6), R.hair), shine, roomShine) }],
  ['Flat top', { front: art(path(BUZZ, R.fade) + path('M10.2 9.8L10.6 4.6C10.8 3.2 12 2.6 13.5 2.6L26.5 2.6C28 2.6 29.2 3.2 29.4 4.6L29.8 9.8C26.5 8.8 13.5 8.8 10.2 9.8Z', R.hair), cell(13, 4, 4, 1, R.hairLight)) }],
  ['Bowl', { front: art(path(FRINGE, R.hair), shine, roomShine) }],
  ['Side part', { front: art(path(SWOOP, R.hair), cell(16, 6, 5, 1, R.hairLight) + cell(15, 7, 1, 1, R.hairLight)) }],
  ['Quiff', { front: art(path('M7.2 15C6.4 9.5 8.5 4 14.5 2C21 -0.2 31 2.6 32.8 15C30.4 11.6 27.5 10.4 22.5 10.6C17.5 10.8 13.5 9.6 11.6 12.6C10.4 13 8.6 13.4 7.2 15Z', R.hair), cell(14, 4, 4, 1, R.hairLight) + cell(13, 5, 1, 1, R.hairLight) + stroke('M12.5 10C15 7 21 6.6 28 7.6', R.hairDark)) }],
  ['Spiky', { front: art(path('M7 15L7.6 8.5L10.4 10.4L12 4.2L15.4 8.2L18 1.8L21 7.6L24.6 2.4L26.6 8.2L30.2 5L31.2 10.6L33 15C30 11.6 26 10.6 20 10.6C14 10.6 10 11.6 7 15Z', R.hair)) }],
  ['Messy', { front: art(path('M17 4L18.2 0.9L19.8 3.8Z', R.hair) + path('M22.4 3.8L24.8 1.2L25.2 4.2Z', R.hair) + path('M6.6 15.4C5.8 8 12 3.4 20 3.4C28 3.4 34.2 8 33.4 15.4L31.2 12.8L29.6 14.6L27 11.4L24.4 14L21.4 11L18.6 13.8L15.6 11.2L13 14.4L10.6 12.2L8.6 15.4Z', R.hair), shine, roomShine) }],
  [
    'Curls',
    {
      pressed,
      back: art(blob(R.hair, [[8.5, 10, 3.6], [11.5, 6.2, 3.8], [16.5, 3.8, 4], [22, 3.4, 4], [27.5, 5, 3.9], [31, 8.5, 3.6], [32.6, 13, 3], [7.2, 14, 3]], [[20, 9, 11.5, 6]])),
      front: art(path('M6.4 13.5C6.4 7.5 12.5 3.6 20 3.6C27.5 3.6 33.6 7.5 33.6 13.5Z', R.hair, false) + curls + melt(7.2), cell(12, 3, 3, 1, R.hairLight) + cell(11, 4, 1, 1, R.hairLight) + coils([16, 5], [22, 3], [27, 6], [12, 7], [20, 8], [30, 10], [7, 11]), rcell(6, 1, 2, 1, R.hairLight) + roomCoils([9, 2], [12, 1], [14, 3], [5, 3], [8, 4], [11, 4])),
    },
  ],
  ['Curly top', { front: art(path(BUZZ, R.fade) + blob(R.hair, [[12.5, 7.4, 3], [16, 4.6, 3.3], [20.5, 3.6, 3.4], [25, 4.8, 3.2], [28, 7.6, 2.9]], [[20.3, 7.4, 7.8, 3.4]]), cell(17, 3, 2, 1, R.hairLight)) }],
  [
    'Afro',
    {
      pressed,
      back: art(blob(R.hair, ring(20, 10.5, 13.6, 10.4, 3.5, -28, 208, 15), [[20, 10.5, 13.6, 10.4]])),
      front: art(path(cap(5, 11, 16), R.hair, false) + blob(R.hair, [[11, 11, 2.2], [15.4, 11.9, 2.2], [20, 12.2, 2.2], [24.6, 11.9, 2.2], [29, 11, 2.2]], [[20, 9.4, 10.6, 2.6]]) + melt(8, 12, 4), cell(13, 2, 3, 1, R.hairLight) + cell(12, 3, 1, 1, R.hairLight) + coils([19, 1], [25, 3], [30, 7], [9, 7], [16, 6], [22, 8]), rcell(6, 1, 2, 1, R.hairLight) + roomCoils([10, 0], [13, 1], [15, 3], [4, 3], [8, 3], [12, 3], [6, 5], [10, 5], [14, 5])),
    },
  ],
  [
    'Short afro',
    {
      pressed,
      back: art(blob(R.hair, ring(20, 10, 12.6, 8.2, 3, -18, 198, 13), [[20, 10, 12.6, 8.2]])),
      front: art(path(cap(5, 10.6, 15), R.hair, false) + blob(R.hair, [[11.4, 10.6, 1.9], [15.6, 11.3, 1.9], [20, 11.5, 1.9], [24.4, 11.3, 1.9], [28.6, 10.6, 1.9]], [[20, 9.2, 10.2, 2.2]]) + melt(7.6, 11.4, 3.6), cell(13, 3, 3, 1, R.hairLight) + cell(12, 4, 1, 1, R.hairLight) + coils([20, 3], [26, 5], [10, 7], [18, 7], [30, 9]), rcell(6, 2, 2, 1, R.hairLight) + roomCoils([10, 1], [13, 2], [5, 4], [9, 4], [12, 4], [15, 4])),
    },
  ],
  ['Waves', { front: art(path(BUZZ, R.hair), cell(12, 7, 3, 1, R.hairLight) + cell(17, 6, 3, 1, R.hairLight) + cell(22, 6, 3, 1, R.hairLight) + cell(27, 7, 2, 1, R.hairLight) + cell(14, 8, 2, 1, R.hairLight) + cell(19, 8, 3, 1, R.hairLight) + cell(25, 8, 2, 1, R.hairLight)) }],
  ['Bob', { back: art(path(BOB, R.hair)), front: art(path(curtain(), R.hair), shine, roomShine) }],
  ['Bob with a fringe', { back: art(path(BOB, R.hair)), front: art(path(FRINGE, R.hair), shine, roomShine) }],
  ['Long', { behind: art(path(LONG, R.hair)), drape: roomOnly(roomLocks(17)), front: art(path(curtain(), R.hair), shine, roomShine) }],
  ['Long with a fringe', { behind: art(path(LONG, R.hair)), drape: roomOnly(roomLocks(17)), front: art(path(FRINGE, R.hair), shine, roomShine) }],
  [
    'Long waves',
    {
      behind: art(path('M5.5 15C5.5 7 12 3.4 20 3.4C28 3.4 34.5 7 34.5 15L34 37.5L6 37.5Z', R.hair) + blob(R.hair, [[5.6, 17, 3], [4.8, 22, 3], [5.6, 27, 3], [5, 32, 3], [6.4, 36.5, 3], [34.4, 17, 3], [35.2, 22, 3], [34.4, 27, 3], [35, 32, 3], [33.6, 36.5, 3]]) + box(7, 14, 26, 23.4, 0, R.hair, false), both(4, 19, 2, 1, R.hairDark) + both(6, 24, 2, 1, R.hairDark) + both(4, 29, 2, 1, R.hairDark) + both(6, 33, 2, 1, R.hairDark)),
      drape: roomOnly(roomLocks(18, rboth(2, 13, 1, 1, R.hair) + rboth(1, 13) + rboth(2, 16, 1, 1, R.hair) + rboth(1, 16))),
      front: art(path(SWOOP, R.hair), cell(16, 6, 5, 1, R.hairLight) + cell(15, 7, 1, 1, R.hairLight)),
    },
  ],
  [
    'Long curls',
    {
      behind: art(blob(R.hair, [...ring(20, 10.5, 13.6, 10, 3.6, -10, 190, 11), [4.6, 20, 3.6], [4.2, 25.5, 3.6], [5, 31, 3.6], [6.8, 36, 3.4], [35.4, 20, 3.6], [35.8, 25.5, 3.6], [35, 31, 3.6], [33.2, 36, 3.4]], [[20, 10.5, 13.6, 10], [20, 25, 14.4, 12.4]]), both(3, 19, 2, 1, R.hairDark) + both(5, 20, 1, 1, R.hairDark) + both(5, 25, 2, 1, R.hairDark) + both(7, 26, 1, 1, R.hairDark) + both(2, 27, 2, 1, R.hairDark) + both(5, 31, 2, 1, R.hairDark) + both(7, 32, 1, 1, R.hairDark)),
      drape: roomOnly(roomLocks(18, rboth(2, 12, 1, 2, R.hair) + rboth(1, 12, 1, 2) + rboth(2, 15, 1, 2, R.hair) + rboth(1, 15, 1, 2))),
      front: art(path('M6.4 13.5C6.4 7.5 12.5 3.6 20 3.6C27.5 3.6 33.6 7.5 33.6 13.5Z', R.hair, false) + curls + melt(7.2), cell(12, 2, 3, 1, R.hairLight) + cell(11, 3, 1, 1, R.hairLight) + coils([16, 5], [22, 3], [27, 6], [12, 7], [20, 8]), rcell(6, 1, 2, 1, R.hairLight) + roomCoils([9, 2], [12, 1], [14, 3], [5, 3], [8, 4], [11, 4])),
    },
  ],
  [
    'To one side',
    {
      back: art(path('M5.8 15C5.8 7 12 3.4 20 3.4C28 3.4 34.2 7 34.2 15L34.6 24L5.4 24Z', R.hair)),
      drape: art(path('M30.5 22C34 24 35.5 30 34 36.5C33 38.6 30 38.4 29.4 36C30.4 31 30 27 28.5 25Z', R.hair)),
      front: art(path(SWOOP, R.hair), cell(16, 6, 5, 1, R.hairLight) + cell(15, 7, 1, 1, R.hairLight)),
    },
  ],
  ['High ponytail', { back: art(path('M26 4.5C30 0.5 36.5 2 36.8 8C37 14 35.5 19.5 33.5 23C32.6 20 32.8 15 32 11C31 8 28.5 6.8 26 4.5Z', R.hair)), front: art(path(cap(4.8, 10, 15.2), R.hair), shine, roomShine) }],
  ['Low ponytail', { drape: art(path('M27.5 25.5C31 26 32.6 30 31.6 36C31 38 28.6 37.8 28.2 35.6C28.8 32 28.4 29 26.6 27Z', R.hair)), front: art(path(curtain(4.4, 16, 9), R.hair), shine, roomShine) }],
  ['Pigtails', { back: art(pair('M6.5 17C3.5 18 2.6 23 3.4 29.5C3.8 31.8 6.6 31.6 6.8 29.4C6.6 25.5 7.4 22 8.6 19.5Z', R.hair)), front: art(path(curtain(4.2, 16.5, 8.6), R.hair), shine, roomShine) }],
  ['Puffs', { back: art(puff(9.5, 4.5) + puff(30.5, 4.5), coils([11, 3], [7, 7], [30, 2], [33, 6])), front: art(path(cap(), R.hair), both(7, 2, 2, 1, R.hairLight) + both(6, 3, 1, 1, R.hairLight)) }],
  ['Top bun', { back: art(circle(20, 2.6, 4.2, R.hair)), front: art(path(cap(4.8, 10.2, 15.4), R.hair), shine, roomShine) }],
  ['Two buns', { back: art(circle(10, 3.6, 3.9, R.hair) + circle(30, 3.6, 3.9, R.hair)), front: art(path(curtain(4.2, 16, 8.6), R.hair), shine, roomShine) }],
  [
    'Box braids',
    {
      behind: art(path(LONG, R.hair), both(6, 17, 1, 20, R.hairDark) + both(8, 30, 1, 8, R.hairDark) + both(6, 37, 1, 1, R.metal) + both(9, 37, 1, 1, R.metal)),
      drape: roomOnly(roomLocks(18, rboth(4, 12, 1, 5, R.hairDark) + rboth(3, 17, 1, 1, R.metal))),
      front: art(path(curtain(), R.hair), stroke('M13.4 6.4L9.6 15', R.hairDark) + stroke('M26.6 6.4L30.4 15', R.hairDark) + stroke('M16.6 5.2L14.2 9.4', R.hairDark) + stroke('M23.4 5.2L25.8 9.4', R.hairDark)),
    },
  ],
  [
    'Two braids',
    {
      drape: art(blob(R.hair, [[9.4, 25, 2.1], [9, 28.4, 2.1], [9.4, 31.8, 2.1], [9, 35.2, 2], [30.6, 25, 2.1], [31, 28.4, 2.1], [30.6, 31.8, 2.1], [31, 35.2, 2]])),
      front: art(path(curtain(), R.hair), shine, roomShine),
    },
  ],
  ['Cornrows', { front: art(path(cap(5.2, 10.2, 15, 12.6), R.hair), stroke('M20 5.4L20 9.6', R.fade) + stroke('M16 5.9L14.6 10', R.fade) + stroke('M24 5.9L25.4 10', R.fade) + stroke('M12.4 7.2L10.2 11.2', R.fade) + stroke('M27.6 7.2L29.8 11.2', R.fade)) }],
  ['Short locs', { back: art(box(4.6, 12, 3, 9.5, 1.5, R.hair) + box(32.4, 12, 3, 9.5, 1.5, R.hair)), front: LOCS }],
  ['Long locs', { behind: art(strands([35, 37, 34, 36, 33, 36, 34, 37, 35, 36])), drape: roomOnly(roomLocks(18, rboth(4, 12, 1, 6, R.hairDark))), front: LOCS }],
  ['Half up', { behind: art(path(LONG, R.hair)), drape: roomOnly(roomLocks(17)), back: art(circle(20, 2.8, 3.4, R.hair)), front: art(path(cap(4.8, 10.2, 15.4), R.hair), shine, roomShine) }],
  ['Mohawk', { front: art(path(BUZZ, R.fade) + path('M15.6 11C15 4 17 -0.4 20 -0.4C23 -0.4 25 4 24.4 11C22.5 10.2 17.5 10.2 15.6 11Z', R.hair), cell(18, 2, 1, 4, R.hairLight)) }],
  ['Curtains', { front: art(path('M6 17.5C4.8 8 11 2.6 20 2.6C29 2.6 35.2 8 34 17.5L31.8 17.5C31.6 13.5 28 10.6 20.6 9.2L20 6.5L19.4 9.2C12 10.6 8.4 13.5 8.2 17.5Z', R.hair), cell(11, 6, 4, 1, R.hairLight) + cell(10, 7, 1, 1, R.hairLight)) }],
  ['Pixie', { front: art(path('M7 16C6.2 8 12 4 20 4C28 4 33.8 8 33 16L31.4 13.4C29 11.4 26.5 12.6 24 10.4C20 12.6 14 13.4 10.5 11.2C9 12.4 8 14 7 16Z', R.hair), shine, roomShine) }],
  ['Receding', { front: art(path('M7.7 15.5C7.4 9 12 5.2 20 5.2C28 5.2 32.6 9 32.3 15.5C31.8 12.4 30.4 10.6 28.6 9.4L26.4 7.6C24.6 9.2 23 9.8 20 9.8C17 9.8 15.4 9.2 13.6 7.6L11.4 9.4C9.6 10.6 8.2 12.4 7.7 15.5Z', R.hair)) }],
  ['Sides only', { front: art(pair('M7.2 17.4C6.4 13 8 10 10.4 8.4C10.8 10.6 10 13.4 9 17.4Z', R.hair), '', rboth(3, 5, 2, 3, R.hair) + rboth(2, 5, 1, 3) + rboth(3, 4, 2, 1)) }],
  [
    'Twists',
    {
      back: art(blob(R.hair, [[9, 6, 1.7], [13, 3.4, 1.7], [17.4, 1.8, 1.7], [22.6, 1.8, 1.7], [27, 3.4, 1.7], [31, 6, 1.7], [6.8, 10, 1.7], [33.2, 10, 1.7], [6.6, 14, 1.6], [33.4, 14, 1.6]], [[20, 9.6, 12.8, 6.4]])),
      front: art(blob(R.hair, [[10.4, 10.6, 1.7], [14.2, 11.6, 1.7], [18, 12, 1.7], [22, 12, 1.7], [25.8, 11.6, 1.7], [29.6, 10.6, 1.7]], [[20, 8.6, 10.8, 3]]) + melt(7.4, 11.6, 3.6), coils([12, 5], [17, 4], [23, 4], [28, 6], [15, 8], [21, 7], [26, 9]), rcell(6, 2, 2, 1, R.hairLight) + roomCoils([9, 1], [12, 2], [5, 3], [8, 4], [11, 4], [14, 4])),
      pressed,
    },
  ],
  ['Mullet', { drape: art(pair('M7 21C5.6 25 5.8 30 7.6 32.6C9.6 32 10.4 28 10 24Z', R.hair), '', ''), front: art(path('M6.8 15.4C6 8 12 3.8 20 3.8C28 3.8 34 8 33.2 15.4L31 12.6L28.4 13.4L26 11.2L22.6 13L20 11L17.4 13L14 11.2L11.6 13.4L9 12.6Z', R.hair), shine, roomShine) }],
  ['One long braid', { drape: art(blob(R.hair, [[29.6, 25, 2.3], [30.4, 28.6, 2.3], [30, 32.2, 2.3], [30.6, 35.8, 2.1]]), cell(29, 38, 3, 1, R.metal)), front: art(path(curtain(4.4, 16, 9), R.hair), shine, roomShine) }],
  ['Wolf cut', { behind: art(path('M5.5 15C5.5 7 12 3.4 20 3.4C28 3.4 34.5 7 34.5 15L36 24L33.6 23.6L34.4 31L31.4 29L30.6 33L9.4 33L8.6 29L5.6 31L6.4 23.6L4 24Z', R.hair)), drape: roomOnly(roomLocks(15)), front: art(path('M6.6 17C5.8 8 12 3.6 20 3.6C28 3.6 34.2 8 33.4 17L31.4 13.6L29.4 15L27 11.8L24 13.6L20.6 11.4L17.2 13.6L14 11.8L10.6 15L8.6 13.6Z', R.hair), shine, roomShine) }],
];

// ---- What is worn on the head --------------------------------------------------------------------------
// `hair` says what happens to the hair under it: kept, hidden, or cut off above a row. `ears` false hides
// the ears and what hangs from them. `tuck` moves the blush in from the edge of the face.
const HOOD = 'M5.2 17C5.2 6 12 2.8 20 2.8C28 2.8 34.8 6 34.8 17C34.8 24.5 30.5 29.8 20 30.4C9.5 29.8 5.2 24.5 5.2 17Z';
const WINDOW = 'M8.2 17.6C8.2 10.8 13 8 20 8C27 8 31.8 10.8 31.8 17.6C31.8 24.2 27 27.6 20 27.6C13 27.6 8.2 24.2 8.2 17.6Z';
const band = cell(14, 10, 12, 1, R.hatDark) + both(12, 11, 2, 1, R.hatDark) + both(11, 12, 1, 1, R.hatDark);
const hood = (extra = '', roomExtra = '') => art(path(HOOD + WINDOW, R.hat), cell(10, 5, 3, 1, R.hatLight) + cell(9, 6, 1, 1, R.hatLight) + extra, roomExtra);
const CROWN = 'M7.6 12.2C7.2 6 12.6 2.6 20 2.6C27.4 2.6 32.8 6 32.4 12.2Z';
const petals = ring(11, 6, 2.2, 2.2, 1.5, 0, 288, 5).map(([x, y, r]) => circle(x, y, r, R.hat)).join('');

export const HATS = [
  ['None', { hair: 'keep', ears: true, tuck: false }, {}],
  [
    'Hijab',
    { hair: 'hide', ears: false, tuck: true },
    {
      cloth: art(path('M10 26C7.4 30 7.4 35 10.5 37.4C14 38.8 16.4 38.6 18 42.6C20.4 38.6 26 39 29.5 36.6C32.6 34 32.6 30 30 26Z', R.hat), stroke('M23.6 31.5C23 35 20.6 37 18.6 40.4', R.hatDark) + stroke('M12.4 31.5C12 33.6 12.4 35 13.4 36.2', R.hatDark)),
      front: hood(band, rcell(7, 5, 6, 1, R.hatDark)),
    },
  ],
  [
    'Long hijab',
    { hair: 'hide', ears: false, tuck: true },
    {
      cloth: art(path('M9 26C4.6 31 4.2 38 6.4 42L33.6 42C35.8 38 35.4 31 31 26Z', R.hat), stroke('M14 31C13 35 13.4 38.5 14.4 41.4', R.hatDark) + stroke('M26 31C27 35 26.6 38.5 25.6 41.4', R.hatDark)),
      front: hood(),
    },
  ],
  [
    'Head wrap',
    { hair: 'hide', ears: true, tuck: false },
    { front: art(path('M6.2 14.8C5.2 6.5 11.5 1.6 20 1.6C28.5 1.6 34.8 6.5 33.8 14.8C30.5 11.2 26.5 9.8 20 9.8C13.5 9.8 9.5 11.2 6.2 14.8Z', R.hat) + oval(20, 6.6, 3.2, 2.3, R.hat), stroke('M9 10C12.6 7.2 15 6.4 16.4 6.8', R.hatDark) + stroke('M31 10C27.4 7.2 25 6.4 23.6 6.8', R.hatDark)) },
  ],
  [
    'Turban',
    { hair: 'hide', ears: true, tuck: false },
    {
      front: art(
        path('M5.6 15.2C4.2 6.5 11 0.6 20 0.6C29 0.6 35.8 6.5 34.4 15.2C32 12.4 27.5 9.6 20 6.8C12.5 9.6 8 12.4 5.6 15.2Z', R.hat),
        stroke('M8.4 11C12 8 16 5.4 20 3.4', R.hatDark) + stroke('M31.6 11C28 8 24 5.4 20 3.4', R.hatDark) + cell(19, 7, 2, 2, R.hatLight),
        rcell(9, 3, 2, 1, R.hatLight),
      ),
    },
  ],
  ['Patka', { hair: 'hide', ears: true, tuck: false }, { front: art(path(cap(4.6, 10.2, 14.8), R.hat) + circle(20, 3.4, 2.8, R.hat)) }],
  ['Kippah', { hair: 'keep', ears: true, tuck: false }, { front: art(path('M13.4 6.6C13.8 3.6 16.6 2.4 20 2.4C23.4 2.4 26.2 3.6 26.6 6.6C24.4 5.6 15.6 5.6 13.4 6.6Z', R.hat)) }],
  [
    'Durag',
    { hair: 'hide', ears: true, tuck: false },
    { cloth: art(path('M29.6 22.5L33.4 23.4L33 33L30.2 32Z', R.hat)), front: art(path(cap(4.6, 9.6, 14.5), R.hat), stroke('M20 4.6L20 9.6', R.hatDark)) },
  ],
  [
    'Beanie',
    { hair: 12, ears: true, tuck: false },
    { front: art(circle(20, 1.6, 2.2, R.hatLight) + path('M6.6 12.8C6.2 5.6 12 1.6 20 1.6C28 1.6 33.8 5.6 33.4 12.8Z', R.hat) + box(6.2, 10.6, 27.6, 3.8, 1.6, R.hat), [9, 12, 15, 18, 21, 24, 27, 30].map((x) => cell(x, 11, 1, 3, R.hatDark)).join('')) },
  ],
  [
    'Cap',
    { hair: 12, ears: true, tuck: false },
    {
      front: art(
        path(CROWN, R.hat) + path('M9 11C13 9.6 27 9.6 31 11C33.6 12 34.4 15 32.6 15.4C27 13.6 13 13.6 7.4 15.4C5.6 15 6.4 12 9 11Z', R.hatDark),
        cell(17, 5, 6, 3, R.hatLight) + cell(19, 2, 2, 1, R.hatDark),
        rcell(9, 3, 2, 1, R.hatLight),
      ),
    },
  ],
  [
    'Cap, backwards',
    { hair: 12, ears: true, tuck: false },
    { front: art(path(`${CROWN}M15.6 11.6C15.6 8.6 17.2 7.2 20 7.2C22.8 7.2 24.4 8.6 24.4 11.6Z`, R.hat) + box(7.6, 11.4, 24.8, 1.6, 0.6, R.hatDark), cell(19, 2, 2, 1, R.hatDark)) },
  ],
  [
    'Bucket hat',
    { hair: 13, ears: true, tuck: false },
    { front: art(path('M9.6 11.4C9.6 5.4 13.8 2.2 20 2.2C26.2 2.2 30.4 5.4 30.4 11.4Z', R.hat) + path('M3.8 15.8C5 12.4 8 10.4 11 10.4L29 10.4C32 10.4 35 12.4 36.2 15.8C30 13.6 10 13.6 3.8 15.8Z', R.hat), cell(11, 10, 18, 1, R.hatDark)) },
  ],
  ['Headband', { hair: 'keep', ears: true, tuck: false }, { front: art(path('M6.4 13.2C8 7.6 13.4 5 20 5C26.6 5 32 7.6 33.6 13.2L31.6 13.6C30.4 9.2 25.6 7.2 20 7.2C14.4 7.2 9.6 9.2 8.4 13.6Z', R.hat)) }],
  ['Bow', { hair: 'keep', ears: true, tuck: false }, { front: art(path('M27.5 4.6L23 1.6L23 7.6Z', R.hat) + path('M27.5 4.6L32 1.6L32 7.6Z', R.hat) + circle(27.5, 4.6, 1.3, R.hatDark)) }],
  [
    'Headphones',
    { hair: 'keep', ears: false, tuck: false },
    { front: art(path('M5.4 16C5 6.5 11.5 1.4 20 1.4C28.5 1.4 35 6.5 34.6 16L32.6 16C33 8 27.5 3.6 20 3.6C12.5 3.6 7 8 7.4 16Z', R.hat) + box(3.2, 14.4, 4.6, 7.6, 2, R.hat) + box(32.2, 14.4, 4.6, 7.6, 2, R.hat), both(5, 16, 1, 4, R.hatDark)) },
  ],
  ['Flower', { hair: 'keep', ears: true, tuck: false }, { front: art(petals + circle(11, 6, 1.2, R.hatLight, false)) }],
];

// ---- The body --------------------------------------------------------------------------------------
/** How wide the body is, in big cells, and its half width on the room's grid. */
export const BUILDS = [
  ['Slim', 11, 3.5, 3],
  ['Medium', 13, 4.5, 4],
  ['Curvy', 15, 6, 4],
  ['Broad', 17, 4.5, 5],
];
/**
 * How tall a person is: rows the legs gain or lose (big, room), and rows the body slides up under the chin
 * (big, room). A short person loses some of both, so shorts and skirts still show.
 */
export const HEIGHTS = [
  ['Short', -1, 0, 1, 1],
  ['Medium', 0, 0, 0, 0],
  ['Tall', 2, 1, 0, 0],
];

const torso = (b, h = 12.5) => {
  const [, w, rx] = BUILDS[b];
  return `x="${20 - w / 2}" y="27.5" width="${w}" height="${h}" rx="${rx}"`;
};
const roomTorso = (b, h = 12) => {
  const [, , rx, half] = BUILDS[b];
  return `x="${20 - half * 2}" y="28" width="${half * 4}" height="${h}" rx="${rx > 5 ? 4 : 2}"`;
};
/** A top on a body: the shape, then what is drawn on it for each size. */
const shirt = (b, big = '', room = '', h) => ({
  big: `<rect ${torso(b, h)} fill="${R.top}" stroke="${R.ink}"/>${big}`,
  room: `<rect ${roomTorso(b, h === undefined ? undefined : h - 0.5)} fill="${R.top}" stroke="${R.ink}"/>${room}`,
});
const clipped = (b, id, inner) => `<clipPath id="${id}"><rect ${torso(b)}/></clipPath><g clip-path="url(#${id})">${inner}</g>`;
/** Cells across the body on the room's grid. */
const across = (b, y, h, fill) => rcell(10 - BUILDS[b][3], y, BUILDS[b][3] * 2, h, fill);

/** Tops: the name, the sleeves it has, and its drawing on each body. */
export const TOPS = [
  ['Hoodie', 'long', (b) => shirt(b, cell(17, 35, 6, 3, R.topDark) + cell(18, 30, 1, 2, R.trim) + cell(21, 30, 1, 2, R.trim), rcell(8, 17, 4, 2, R.topDark) + rboth(9, 15, 1, 1, R.trim))],
  ['Crew neck', 'long', (b) => shirt(b, cell(17, 29, 6, 1, R.topDark), rcell(8, 14, 4, 1, R.topDark))],
  ['T-shirt', 'short', (b) => shirt(b, cell(18, 29, 4, 1, R.topDark))],
  ['Stripes', 'long', (b) => shirt(b, clipped(b, 'st', cell(0, 31, 40, 1, R.topDark) + cell(0, 34, 40, 1, R.topDark) + cell(0, 37, 40, 1, R.topDark)), across(b, 15, 1, R.topDark) + across(b, 17, 1, R.topDark))],
  ['Jacket', 'long', (b) => shirt(b, path('M17.4 28L20 34.5L22.6 28Z', R.trim, false) + cell(20, 35, 1, 5, R.topDark), rcell(9, 14, 2, 3, R.trim))],
  [
    'Flannel',
    'long',
    (b) => {
      const [, w] = BUILDS[b];
      const x0 = 20 - w / 2;
      return shirt(
        b,
        clipped(b, 'fl', stroke(`M${x0 + 3.5} 26L${x0 + 3.5} 42M${x0 + w - 3.5} 26L${x0 + w - 3.5} 42M0 32.5L40 32.5M0 36.5L40 36.5`, R.topDark)) + path('M17.4 28L20 36L22.6 28Z', R.ink, false),
        rboth(7, 16, 1, 1, R.topDark) + rboth(8, 18, 1, 1, R.topDark) + rboth(7, 14, 1, 1, R.topDark) + rcell(9, 14, 2, 4, R.ink),
      );
    },
  ],
  ['Tank top', 'none', (b) => shirt(b)],
  ['Jersey', 'short', (b) => shirt(b, cell(18, 29, 4, 1, R.trim) + cell(18, 32, 4, 1, R.trim) + cell(21, 33, 1, 1, R.trim) + cell(20, 34, 1, 1, R.trim) + cell(19, 35, 1, 2, R.trim), rcell(9, 16, 2, 2, R.trim))],
  ['Turtleneck', 'long', (b) => shirt(b, cell(16, 29, 8, 2, R.topDark), rcell(8, 14, 4, 1, R.topDark))],
  ['Tunic', 'long', (b) => shirt(b, cell(20, 29, 1, 8, R.topDark) + cell(19, 30, 1, 1, R.trim) + cell(19, 33, 1, 1, R.trim), rcell(9, 14, 2, 4, R.topDark), 16)],
  ['Cardigan', 'long', (b) => shirt(b, cell(19, 29, 2, 11, R.trim) + cell(18, 32, 1, 1, R.topDark) + cell(18, 35, 1, 1, R.topDark) + cell(18, 38, 1, 1, R.topDark), rcell(9, 14, 2, 6, R.trim))],
  [
    'Dress',
    'short',
    (b) => {
      const [, w] = BUILDS[b];
      const x0 = 20 - w / 2;
      const d = `M${x0 + 2} 27.5L${x0 + w - 2} 27.5C${x0 + w} 27.5 ${x0 + w} 29 ${x0 + w} 30L${x0 + w - 0.5} 36L${x0 + w + 2.5} 44.2L${x0 - 2.5} 44.2L${x0 + 0.5} 36L${x0} 30C${x0} 29 ${x0} 27.5 ${x0 + 2} 27.5Z`;
      return art(path(d, R.top), cell(18, 29, 4, 1, R.topDark));
    },
  ],
  ['Varsity', 'trim', (b) => shirt(b, clipped(b, 'va', cell(0, 38, 40, 1, R.trim)) + cell(20, 29, 1, 9, R.topDark), across(b, 18, 1, R.trim))],
];

/** Round the neck, over the top. */
const chain = both(16, 29, 1, 1, R.metal) + both(17, 30, 1, 1, R.metal) + cell(18, 31, 4, 1, R.metal);
export const NECKS = [
  ['None', '', ''],
  ['Chain', chain, rcell(8, 15, 1, 1, R.metal) + rcell(11, 15, 1, 1, R.metal) + rcell(9, 16, 2, 1, R.metal)],
  ['Pendant', chain + cell(19, 32, 2, 2, R.metal), rcell(8, 15, 1, 1, R.metal) + rcell(11, 15, 1, 1, R.metal) + rcell(9, 16, 2, 2, R.metal)],
  ['Pearls', both(16, 29, 1, 1, R.white) + both(18, 30, 1, 1, R.white) + both(17, 30, 1, 1, R.steel) + cell(19, 31, 2, 1, R.white) + both(18, 31, 1, 1, R.steel), rcell(8, 15, 4, 1, R.white)],
  ['Lanyard', both(17, 29, 1, 2, R.neck) + both(18, 31, 1, 2, R.neck) + box(18, 33, 4, 4, 0, R.white) + cell(18, 34, 2, 2, R.neck), rboth(8, 15, 1, 2, R.neck) + rcell(9, 17, 2, 2, R.white)],
  ['Scarf', box(21.6, 30, 3.2, 7, 0.6, R.neck) + box(13.4, 27, 13.2, 3.6, 1.6, R.neck) + cell(22, 35, 3, 1, R.neckDark) + cell(16, 29, 1, 1, R.neckDark) + cell(20, 29, 1, 1, R.neckDark), rcell(6, 15, 8, 1, R.neck) + rcell(11, 16, 2, 3, R.neck) + rcell(11, 17, 2, 1, R.neckDark)],
  ['Tie', cell(18, 29, 4, 1, R.white) + cell(19, 29, 2, 1, R.neckDark) + cell(19, 30, 2, 7, R.neck) + both(18, 34, 1, 3, R.neck) + cell(19, 37, 2, 1, R.neck), rcell(9, 15, 2, 4, R.neck)],
  ['Bow tie', cell(19, 30, 2, 1, R.neckDark) + both(16, 29, 3, 3, R.neck) + both(18, 29, 1, 1, R.neckDark) + both(18, 31, 1, 1, R.neckDark), rcell(8, 15, 1, 1, R.neck) + rcell(11, 15, 1, 1, R.neck) + rcell(9, 15, 2, 1, R.neckDark)],
  ['Headphones', both(13, 28, 4, 1, R.neckDark) + box(13.6, 28.6, 3, 4.4, 1.2, R.neck) + box(23.4, 28.6, 3, 4.4, 1.2, R.neck), rboth(6, 15, 2, 2, R.neck) + rboth(7, 15, 1, 1, R.neckDark)],
];

/** Arms for each kind of sleeve, on each body. */
export const SLEEVES = ['long', 'short', 'none', 'trim'];
export function arms(sleeve, b) {
  const [, w, , half] = BUILDS[b];
  const x0 = 20 - w / 2;
  const whole = [`M${x0 + 0.8} 30.5L${x0 - 1.6} 36`, `M${x0 + w - 0.8} 30.5L${x0 + w + 1.6} 36`];
  const upper = [`M${x0 + 0.8} 30.5L${x0 - 0.4} 33.2`, `M${x0 + w - 0.8} 30.5L${x0 + w + 0.4} 33.2`];
  const hands = circle(x0 - 1.9, 37.3, 1.3, R.skin) + circle(x0 + w + 1.9, 37.3, 1.3, R.skin);
  const cloth = sleeve === 'trim' ? R.trim : R.top;
  let big;
  if (sleeve === 'none') big = whole.map((d) => limb(d, R.skin, 2.6)).join('');
  else if (sleeve === 'short') big = whole.map((d) => limb(d, R.skin, 2.6)).join('') + upper.map((d) => stroke(d, cloth, 2.6)).join('');
  else big = whole.map((d) => limb(d, cloth, 2.6)).join('');
  const col = 10 - half - 2;
  const covered = sleeve === 'none' ? 0 : sleeve === 'short' ? 1 : 3;
  const room = rboth(col, 15, 1, 4, R.skin) + (covered ? rboth(col, 15, 1, covered, cloth) : '') + rboth(col - 1, 15, 1, 4) + rboth(col, 19) + rboth(col, 14);
  return { big: big + hands, room };
}

const LEGS = [17.2, 22.8];
const leg = (to, fill, w = 3.2, xs = LEGS) => xs.map((x) => limb(`M${x} 40L${x} ${to}`, fill, w)).join('');
/** A leg of the room's picture: `rows` of it, in one color, with ink at its sides. */
const roomLegs = (rows, fill, from = 20) => (rows > 0 ? rboth(7, from, 2, rows, fill) + rboth(6, from, 1, rows) + rcell(9, from, 2, rows) : '');
const skirt = (b, to) => {
  const [, w] = BUILDS[b];
  const x0 = 20 - w / 2;
  return path(`M${x0 + 0.5} 37L${x0 - 1.5} ${to}L${x0 + w + 1.5} ${to}L${x0 + w - 0.5} 37Z`, R.bottom);
};
const roomSkirt = (b, rows) => {
  const half = BUILDS[b][3];
  return rcell(10 - half, 20, half * 2, rows, R.bottom) + rboth(10 - half - 1, 20, 1, rows);
};

/** Bottoms, drawn for a body and a height. The legs start at row 40 and end `e` rows lower or higher. */
export const BOTTOMS = [
  ['Trousers', (b, e, re) => ({ big: leg(44 + e, R.bottom), room: roomLegs(2 + re, R.bottom) })],
  ['Shorts', (b, e, re) => ({ big: leg(44 + e, R.skin) + leg(41.4, R.bottom), room: roomLegs(2 + re, R.skin) + roomLegs(1, R.bottom) })],
  ['Skirt', (b, e, re) => ({ big: leg(44 + e, R.skin) + skirt(b, 42.4) + cell(17, 41, 1, 1, R.bottomDark) + cell(22, 41, 1, 1, R.bottomDark), room: roomLegs(2 + re, R.skin) + roomSkirt(b, 1) })],
  ['Long skirt', (b, e, re) => ({ big: skirt(b, 44.6 + e) + cell(17, 41, 1, 3 + e, R.bottomDark) + cell(22, 41, 1, 3 + e, R.bottomDark), room: roomSkirt(b, 2 + re) + rcell(10 - BUILDS[b][3] - 1, 22 + re, BUILDS[b][3] * 2 + 2, 1) })],
  ['Joggers', (b, e, re) => ({ big: leg(44 + e, R.bottom) + cell(16, 42 + Math.max(e, 0), 3, 1, R.bottomDark) + cell(21, 42 + Math.max(e, 0), 3, 1, R.bottomDark), room: roomLegs(2 + re, R.bottom) + rboth(7, 21 + re, 2, 1, R.bottomDark) })],
  ['Wide leg', (b, e, re) => ({ big: leg(44 + e, R.bottom, 4.4, [16.8, 23.2]), room: roomLegs(2 + re, R.bottom) })],
];
/** Sitting, for a wheelchair: a lap and two short shins. */
export const SEATED = { big: leg(44, R.bottom) + box(13.8, 38.6, 12.4, 4, 1.6, R.bottom), room: roomLegs(2, R.bottom) + rcell(7, 20, 6, 1, R.bottom) };

/** Two knees toward us, for someone on a couch: the thighs run straight at whoever is looking, over the body. */
const knees = (fill, w = 6.4) => [16.4, 23.6].map((x) => box(x - w / 2, 37.2, w, 5.4, 2.2, fill)).join('');
const lap = (x, w, fill, fold) => box(x, 37.2, w, 5.4, 2.2, fill) + cell(17, 39, 1, 3, fold) + cell(22, 39, 1, 3, fold);
/**
 * Sitting on something low, facing us, in each of the bottoms: the shins hang in front of the seat. Its top
 * edge goes at row 46 of the big picture, and the soles come out at row 53. The second drawing is for a top
 * long enough to cover the knees: a tunic or a dress.
 */
export const LAPS = Object.fromEntries(
  [
    ['Trousers', leg(44, R.bottom), knees(R.bottom)],
    ['Shorts', leg(44, R.skin), knees(R.bottom)],
    ['Skirt', leg(44, R.skin), lap(12.8, 14.4, R.bottom, R.bottomDark)],
    ['Long skirt', '', path('M14.6 37.2L25.4 37.2C27 37.2 27.4 38.4 27.6 40L28.2 44.8L11.8 44.8L12.4 40C12.6 38.4 13 37.2 14.6 37.2Z', R.bottom) + cell(17, 40, 1, 5, R.bottomDark) + cell(22, 40, 1, 5, R.bottomDark)],
    ['Joggers', leg(44, R.bottom) + cell(16, 43, 3, 1, R.bottomDark) + cell(21, 43, 3, 1, R.bottomDark), knees(R.bottom)],
    ['Wide leg', leg(44, R.bottom, 4.4, [16.8, 23.2]), knees(R.bottom, 6.8)],
  ].map(([name, shins, over]) => [name, [shins + over, (shins || leg(44, R.bottom)) + lap(12.8, 14.4, R.top, R.topDark)]]),
);

/**
 * One arm doing something, for each sleeve and body: `up` in the air beside the head, `hold` with the hand
 * in front of the body, `belly` with it held in from laughing, `down` at the side as in `arms`. `side` 0 is
 * the left of the picture. Only the big picture has them.
 */
export const GESTURES = ['down', 'up', 'hold', 'belly'];
export function gesture(kind, side, sleeve, b) {
  const [, w] = BUILDS[b];
  const out = w / 2; // from the middle to the shoulder
  // From the shoulder to the elbow and on to the hand, for the arm on the right; the left is its mirror.
  const joints = {
    down: [[out - 0.8, 30.5], [out + 0.4, 33.2], [out + 1.6, 36], [out + 1.9, 37.3]],
    up: [[out - 1, 30.5], [Math.max(out + 4.4, 12), 28.4], [16.2, 20.6], [16.4, 18.4]],
    hold: [[out - 0.8, 30.5], [out + 0.6, 34.4], [6.2, 35.6], [5.2, 35.8]],
    belly: [[out - 0.8, 30.5], [out + 0.8, 34], [4.6, 36], [3, 36]],
  }[kind].map(([x, y]) => [20 + (side ? x : -x), y]);
  const [from, bend, to, hand] = joints;
  const line = (...points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
  const whole = line(from, bend, to);
  const cloth = sleeve === 'trim' ? R.trim : R.top;
  const arm = sleeve === 'none' ? limb(whole, R.skin, 2.6) : sleeve === 'short' ? limb(whole, R.skin, 2.6) + stroke(line(from, bend), cloth, 2.6) : limb(whole, cloth, 2.6);
  return arm + circle(hand[0], hand[1], 1.5, R.skin);
}
/** What two hands hold in front of a person who is playing: a phone on its side, its back to us, the camera in the corner. */
export const PHONE = box(14.6, 32.8, 10.8, 5, 1.2, R.steelDark) + cell(16, 34, 9, 1, R.steel) + cell(17, 35, 2, 2, R.ink) + cell(17, 35, 1, 1, R.device);

const shoe = (y, h, fill, extra = '') => [14.3, 20.8].map((x) => box(x, y, 4.9, h, 1.2, fill)).join('') + extra;
const sole = [14.3, 20.8].map((x) => box(x, 45.8, 4.9, 1, 0.4, R.white, false)).join('');
const boots = [[15.4, 14.4], [21, 20.8]].map(([shaft, foot]) => mass(R.shoe, box(shaft, 41.4, 3.6, 4, 0, R.shoe, false), box(foot, 43.8, 4.8, 2.2, 1, R.shoe, false)) + box(foot, 45.8, 4.8, 1, 0.2, R.steelDark, false)).join('');
const roomShoe = (fill, extra = '') => rboth(6, 22, 3, 1, fill) + rboth(5, 22) + rboth(9, 22) + rboth(6, 23, 3, 1) + extra;
/** Shoes, drawn where a person of medium height stands. */
export const SHOES = [
  ['Sneakers', { big: shoe(44.2, 2.6, R.shoe, sole), room: roomShoe(R.shoe) }],
  ['Boots', { big: boots, room: roomShoe(R.shoe) + rboth(7, 21, 2, 1, R.shoe) }],
  ['Slides', { big: shoe(44.4, 2.4, R.skin, cell(15, 45, 4, 1, R.shoe) + cell(21, 45, 4, 1, R.shoe)), room: roomShoe(R.skin, rboth(7, 22, 1, 1, R.shoe)) }],
  ['High tops', { big: shoe(43.2, 3.6, R.shoe, sole + cell(15, 45, 2, 1, R.white) + cell(21, 45, 2, 1, R.white)), room: roomShoe(R.shoe, rboth(6, 22, 1, 1, R.white)) }],
];

// ---- Getting around -----------------------------------------------------------------------------------
export const MOVES = ['None', 'Wheelchair', 'Cane', 'White cane', 'Prosthetic leg', 'Prosthetic leg, other side'];

export const WHEELCHAIR = {
  back: {
    big: both(9, 27, 2, 5, R.steelDark) + both(8, 27, 1, 5) + both(11, 27, 1, 5) + both(9, 26, 2, 1) + box(6.4, 32.6, 3.6, 14.2, 1.8, R.steelDark) + box(30, 32.6, 3.6, 14.2, 1.8, R.steelDark) + both(8, 35, 1, 9, R.steel),
    room: rboth(2, 16, 2, 7, R.steelDark) + rboth(1, 16, 1, 7) + rboth(4, 16, 1, 7) + rboth(2, 15, 2, 1) + rboth(2, 23, 2, 1) + rboth(4, 13, 1, 3, R.steelDark),
  },
  front: { big: box(13.4, 46, 13.2, 1.4, 0.6, R.steel), room: rcell(6, 23, 8, 1, R.steel) },
};

/** A cane in the right hand, for a body and a height. */
export function cane(white, b, e, re) {
  const [, w, , half] = BUILDS[b];
  const x = 20 + w / 2 + 2.6;
  const col = 10 + half + 1;
  const big = limb(`M${x} 36.4L${x} ${46.4 + e}`, white ? R.white : R.steelDark, 1) + (white ? cell(Math.floor(x), 44 + e, 1, 2, R.red) : cell(Math.floor(x) - 1, 35, 2, 1, R.steelDark));
  const room = rcell(col + 1, 18, 1, 5 + re, white ? R.white : R.steelDark) + (white ? rcell(col + 1, 22 + re, 1, 1, R.red) : '');
  return { big, room };
}

/** A prosthetic lower leg: the trouser leg gives way to a rod. `side` 0 is the left of the picture. */
export function prosthetic(side, e, re) {
  const x = side === 0 ? 15 : 20;
  const rows = 3 + e;
  const col = side === 0 ? 7 : 11;
  const big = cell(x, 41, 5, rows, R.erase) + cell(x + 1, 41, 3, 1) + cell(x + 1, 42, 1, rows - 1) + cell(x + 3, 42, 1, rows - 1) + cell(x + 2, 42, 1, rows - 1, R.steel);
  const room = re >= 0 ? rcell(col, 21, 2, 1 + re, R.steel) : rcell(col, 20, 2, 1, R.steel);
  return { big, room };
}
