// @quad/config — the halls and buildings Rutgers–New Brunswick students live in (tenant #1 data only).
// Written from the photographs and floor counts on the university's housing pages
// (https://ruoncampus.rutgers.edu/living-on-campus, read 2026-12-25) and, off campus, from the
// buildings' own pages and photographs. Towers over 12 storeys are drawn 12 high, so the street under
// them is not a long way off the screen. Off-campus buildings are places students live, not partners.
import { hall } from '@quad/core';
import { HOUSES } from './block.js';
import { onTheirBlocks } from './rutgers-blocks.js';
import { FLAT, NIGHT, SLATE, STONE, WALLS as W, WHITE, bar, corner, ell, hedge, lawn, riverside, skin, street, unit, win, woods } from './build.js';

type Skins = { readonly [name: string]: hall.Skin; readonly main: hall.Skin; readonly ground?: hall.Skin; readonly top?: hall.Skin };

const CA = 'College Ave';
const BU = 'Busch';
const LI = 'Livingston';
const CD = 'Cook/Douglass';
const OFF = 'Off campus';

const hallOf = (id: string, name: string, zone: string, floors: number, skins: Skins, wings: hall.Wing[], roof: hall.HallLook['roof'], lot: hall.Lot, more: { readonly blocks?: readonly hall.Block[]; readonly features?: readonly hall.Feature[] } = {}): hall.Hall => ({
  id,
  name,
  zone,
  ...(zone === OFF ? { near: CA } : {}),
  look: { floors, skins, ground: skins.ground ? 'ground' : 'main', main: 'main', ...(skins.top ? { top: 'top' } : {}), wings, roof, lot, ...more },
});

// ---- College Ave -------------------------------------------------------------------------------------

/** Brick over a cream ground floor, each floor's windows a step along from the one below, a concrete panel under each. */
const stepped = (brick: hall.Wall, steps: readonly number[]): Skins => ({
  ground: skin(W.cream, win(64, 22, 24, 14, 'two'), { bands: [{ at: 46, h: 2, color: '#c9bfa6' }] }),
  main: skin(brick, win(58, 22, 25, 19, 'two', WHITE, { steps, under: STONE }), { bands: [{ at: 0, h: 1, color: '#dccdb2' }] }),
});
const BISHOP = lawn({
  strips: [{ run: 'y', at: 40, w: 36, kind: 'path' }, { run: 'x', at: 250, w: 32, kind: 'path' }],
  rounds: [{ x: 244, y: -40, r: 158, hole: 126, kind: 'path' }, { x: 244, y: -40, r: 40, kind: 'brick' }, { x: 244, y: -40, r: 34, kind: 'bed' }],
  trees: [[98, -380, 1.15], [92, 60, 1.1, 1], [-48, 94, 0.95], [-68, 330, 1.2, 1], [-280, 320, 1.2], [172, 176, 1.2, 1], [372, 80, 1.2, 1], [420, -130, 1.1]],
  lamps: [[84, -34], [84, -250], [84, 190], [-98, 244]],
  benches: [[86, -10, 'y'], [86, -210, 'y'], [204, 0, 'x']],
});

/** Six floors of dark brick on a pale ground floor, wide windows, a stack of white balconies, the river behind. */
const river = (id: string, name: string, at: number, brick: hall.Wall, lot: hall.Lot): hall.Hall =>
  hallOf(
    id, name, CA, 6,
    {
      ground: skin(W.lime, win(42, 36, 32, 6, 'three', NIGHT)),
      main: skin(brick, win(43, 34, 18, 17, 'three', '#d9d6cc')),
    },
    bar(430, 150), FLAT('#8f8a84', '#d9d2c1', 8), lot,
    {
      features: [{ wing: 0, face: 0, at, w: 40, h: 0, z: 48, kind: 'plain', color: '#5b3a34' }],
      blocks: [{ x: -at - 42, y: 0, w: 44, d: 13, h: 3, z: 0, each: 1, color: '#efece4' }, { x: -at - 42, y: 11, w: 44, d: 2, h: 13, z: 3, each: 1, color: '#f6f4ee' }, unit(-280, -120, 70, 60, 26, '#8f4336')],
    },
  );

/** The old quad: Georgian brick, white sash windows with stone over them, dormers in a slate roof. */
const georgian = (brick: hall.Wall, more: Partial<hall.Windows> = {}): Skins => ({
  ground: skin(brick, win(40, 18, 28, 11, 'sash', WHITE, { head: '#ebe4d4', foot: '#ebe4d4', ...more }), { bands: [{ at: 0, h: 6, color: '#cfc7b4' }, { at: 46, h: 2, color: '#e3dccb' }] }),
  main: skin(brick, win(40, 18, 25, 13, 'sash', WHITE, { head: '#ebe4d4', foot: '#ebe4d4', ...more })),
});
const QUAD = lawn({ strips: [{ run: 'y', at: 44, w: 26, kind: 'brick' }, { run: 'x', at: 112, w: 26, kind: 'brick' }] });

const collegeAve: hall.Hall[] = [
  hallOf('brett', 'Brett Hall', CA, 4, stepped(W.deep, [0, 14, 28, 42]), [{ x0: -420, y0: -170, x1: 0, y1: 0 }, { x0: -170, y0: -330, x1: 0, y1: -160 }], FLAT('#9b948d', '#cfc6b2'), lawn(), { blocks: [unit(-120, -120), unit(-300, -110, 34, 30)] }),
  river('campbell', 'Campbell Hall', 196, W.dark, riverside()),
  hallOf(
    'clothier', 'Clothier Hall', CA, 8,
    { ground: skin(W.lime, win(32, 24, 34, 5, 'one', NIGHT)), main: skin(W.orange, win(32, 13, 24, 18, 'one', '#e9e4d8', { under: '#ece7da', underTo: 4 })) },
    ell(420, 340, 170), FLAT('#a39c94', '#e3dccb', 8), street(), { blocks: [unit(-120, -200, 60, 50, 30, '#aa5136')] },
  ),
  hallOf(
    'demarest', 'Demarest Hall', CA, 3,
    georgian(W.deep, { shutters: '#ece9e2' }),
    [{ x0: -160, y0: -300, x1: 0, y1: 0, roof: 'gable-y' }, { x0: -460, y0: -240, x1: -150, y1: -90, roof: 'gable-x' }], SLATE({ dormers: 80, edge: '#f1efe6' }),
    lawn({ plus: [{ run: 'x', at: 0, w: 0, kind: 'path' }] }),
    { features: [{ wing: 0, face: 1, at: 128, w: 26, h: 40, z: 0, kind: 'door', color: '#f6f4ee' }], blocks: [{ x: -90, y: -176, w: 20, d: 20, h: 26, z: 'roof', color: '#f1efe6' }, { x: -86, y: -172, w: 12, d: 12, h: 48, z: 'roof', color: '#dfe5ea' }, { x: -81, y: -167, w: 2, d: 2, h: 66, z: 'roof', color: '#c9a24a' }, { x: -300, y: -172, w: 16, d: 24, h: 30, z: 'roof', color: '#7b372c' }] },
  ),
  river('frelinghuysen', 'Frelinghuysen Hall', 150, W.deep, riverside({ trees: [[74, -70, 1.1], [70, 26, 0.95], [-230, 38, 1, 1], [40, 190, 1.1, 1], [-120, 190, 1.05], [180, 180, 1.2], [140, -200, 1.2]] })),
  river('hardenbergh', 'Hardenbergh Hall', 238, W.umber, riverside({ trees: [[74, -70, 1.1, 1], [70, 26, 0.95, 1], [-150, 38, 1], [40, 190, 1.1], [-120, 190, 1.05, 1], [180, 180, 1.2, 1], [140, -200, 1.2]] })),
  hallOf(
    'hegeman', 'Hegeman Hall', CA, 3, georgian(W.red), [{ x0: -170, y0: -330, x1: 0, y1: 0, roof: 'gable-y' }, { x0: -300, y0: -330, x1: -160, y1: -180, roof: 'gable-x' }], SLATE({ dormers: 80 }), QUAD,
    { features: [{ wing: 0, face: 0, at: 134, w: 30, h: 42, z: 0, kind: 'arch', color: '#f6f4ee' }], blocks: [{ x: -100, y: -250, w: 26, d: 20, h: 28, z: 'roof', color: '#9c4232' }] },
  ),
  hallOf(
    'honors-college', 'Honors College', CA, 5,
    {
      ground: skin(W.lime, win(40, 26, 32, 8, 'three', NIGHT), { bands: [{ at: 44, h: 4, color: '#d8cdb0' }] }),
      main: skin(wall5(), win(40, 20, 24, 12, 'four', NIGHT, { head: '#cfc7b4', foot: '#cfc7b4' })),
      end: skin(W.lime, undefined),
    },
    [{ x0: -330, y0: -150, x1: 0, y1: 0, roof: 'gable-x' }, { x0: -470, y0: -150, x1: -320, y1: 330, roof: 'gable-y' }], SLATE({ dormers: 80, pitch: 0.7 }),
    street({
      strips: [{ run: 'y', at: 52, w: 110, kind: 'path' }, { run: 'y', at: 74, w: 60, kind: 'road' }, { run: 'x', at: 0, w: 22, kind: 'path', from: -320, to: 52 }, { run: 'y', at: -190, w: 22, kind: 'path', from: 0, to: 400 }, { run: 'x', at: 150, w: 22, kind: 'path', from: -320, to: 52 }],
      rounds: [{ x: -179, y: 161, r: 46, kind: 'path' }, { x: -179, y: 161, r: 24, kind: 'bed' }],
      trees: [[-94, 66, 1, 1], [-250, 70, 1], [-90, 230, 1.05], [-260, 240, 1.05, 1], [188, -90, 1.1], [190, 110, 1.15], [34, 84, 0.85]],
      lamps: [[40, 28], [40, 180], [-140, 30], [-240, 180]], benches: [[-150, 176, 'x']], shrubs: [],
    }),
    {
      features: [{ wing: 0, face: 1, at: 54, w: 46, h: 0, z: 0, kind: 'glass', color: '#56607a' }, { wing: 0, face: 0, at: 170, w: 40, h: 36, z: 0, kind: 'door', color: '#d9d2c1' }],
      blocks: [{ x: -290, y: -110, w: 40, d: 40, h: 60, z: 'roof', color: '#93392f' }, { x: -292, y: -112, w: 44, d: 44, h: 5, z: 'roof', color: '#ebe1c6' }],
    },
  ),
  hallOf(
    'leupp', 'Leupp Hall', CA, 3, georgian(W.deep), [{ x0: -180, y0: -190, x1: 0, y1: 0, roof: 'hip' }, { x0: -330, y0: -170, x1: -174, y1: -40, roof: 'gable-x' }], SLATE({ dormers: 62, pitch: 1 }), QUAD,
    { features: [{ wing: 0, face: 1, at: 92, w: 34, h: 42, z: 0, kind: 'arch', color: '#f6f4ee' }] },
  ),
  hallOf(
    'mettler', 'Mettler Hall', CA, 4,
    { ground: skin(W.lime, win(64, 38, 28, 10, 'three', NIGHT)), main: skin(W.orange, win(64, 34, 30, 9, 'four', '#e3dccb')) },
    [{ x0: -170, y0: -330, x1: 0, y1: 0 }, { x0: -430, y0: -20, x1: -164, y1: 150 }], FLAT('#a39c94', '#aa5136', 10),
    lawn({ rounds: [{ x: 30, y: 60, r: 26, kind: 'bed' }] }),
    { features: [{ wing: 0, face: 1, at: 130, w: 34, h: 38, z: 0, kind: 'door', color: '#a8302c' }], blocks: [unit(-120, -200)] },
  ),
  hallOf(
    'pell', 'Pell Hall', CA, 3, georgian(W.red), [{ x0: -330, y0: -160, x1: 0, y1: 0, roof: 'gable-x' }], SLATE({ dormers: 82 }), lawn({ strips: [{ run: 'y', at: 44, w: 26, kind: 'brick' }, { run: 'x', at: 60, w: 26, kind: 'brick' }] }),
    { features: [{ wing: 0, face: 0, at: 132, w: 38, h: 44, z: 0, kind: 'arch', color: '#f6f4ee' }], blocks: [{ x: -300, y: -92, w: 16, d: 26, h: 30, z: 'roof', color: '#9c4232' }, { x: -40, y: -92, w: 16, d: 26, h: 30, z: 'roof', color: '#9c4232' }] },
  ),
  hallOf(
    'sojourner-truth', 'Sojourner Truth Apartments', CA, 12,
    {
      ground: skin(W.charcoal, win(40, 34, 38, 4, 'two', '#2f323d')),
      main: skin(W.copper, win(40, 22, 32, 9, 'two', NIGHT)),
      grey: skin(W.slate, win(32, 16, 32, 9, 'one', NIGHT)),
    },
    [{ x0: -190, y0: -210, x1: 0, y1: 0 }, { x0: -480, y0: -200, x1: -180, y1: -60, rise: -4, main: 'grey', ground: 'ground' }], FLAT('#8f949c', '#3b3f4b', 8),
    corner({ rounds: [{ x: -300, y: 20, r: 60, kind: 'lawn' }] }),
    { blocks: [unit(-140, -160, 60, 50, 24, '#464a57')] },
  ),
  hallOf(
    'stonier', 'Stonier Hall', CA, 5,
    { ground: skin(W.lime, win(30, 14, 34, 6, 'one', NIGHT)), main: skin(W.deep, win(30, 14, 26, 20, 'one', '#4a3a3a', { under: '#efece4', underTo: 2 })) },
    bar(300, 170, {}), FLAT('#9b948d', '#7b372c', 8), street({ far: 'town' }),
    { features: [{ wing: 0, face: 1, at: 146, w: 24, h: 0, z: 0, kind: 'plain', color: '#efece4' }], blocks: [unit(-200, -110)] },
  ),
  hallOf('tinsley', 'Tinsley Hall', CA, 4, stepped(W.red, [0, 4, -18, 2]), [{ x0: -198, y0: -420, x1: 0, y1: 0 }, { x0: -558, y0: -18, x1: -134, y1: 182 }], FLAT('#9b948d', '#e3dccb'), BISHOP, {
    features: [
      { wing: 0, face: 1, at: 168, w: 108, h: 34, z: 8, kind: 'glass', color: '#f1efe6' },
      { wing: 0, face: 1, at: 318, w: 42, h: 40, z: 0, kind: 'door', color: '#b0282e' },
      { wing: 1, face: 1, at: 62, w: 58, h: 36, z: 103, kind: 'glass', color: '#f1efe6' },
      { wing: 1, face: 1, at: 62, w: 58, h: 36, z: 151, kind: 'glass', color: '#f1efe6' },
    ],
    blocks: [unit(-108, -230), unit(-158, -342, 30, 30, 14), unit(-278, 50, 46, 36), unit(-408, 80, 26, 26, 12)],
  }),
  hallOf(
    'university-center', 'University Center at Easton Avenue', CA, 12,
    {
      ground: skin(W.mauve, win(42, 34, 34, 6, 'three', '#e9e4d8'), { bands: [{ at: 42, h: 6, color: '#b35a4c' }] }),
      main: skin(W.mauve, win(40, 28, 24, 13, 'three', '#e9e4d8'), { bands: [{ at: 2, h: 5, color: '#b35a4c' }] }),
    },
    ell(360, 240, 170), FLAT('#a89c94', '#b6988d', 10), corner(), { features: [{ wing: 0, face: 1, at: 84, w: 40, h: 0, z: 0, kind: 'glass', color: '#e9e4d8' }], blocks: [unit(-120, -170, 60, 50, 28, '#c4a79c')] },
  ),
  hallOf(
    'wessels', 'Wessels Hall', CA, 3, georgian(W.orange), [{ x0: -160, y0: -330, x1: 0, y1: 0, roof: 'gable-y' }], SLATE({ dormers: 40, pitch: 0.9 }), lawn({ strips: [{ run: 'x', at: 44, w: 26, kind: 'brick' }, { run: 'y', at: 70, w: 26, kind: 'brick' }] }),
    { features: [{ wing: 0, face: 0, at: 60, w: 40, h: 40, z: 0, kind: 'door', color: '#f6f4ee' }], blocks: [{ x: -70, y: -300, w: 26, d: 18, h: 32, z: 'roof', color: '#aa5136' }] },
  ),
];
function wall5(): hall.Wall {
  return { kind: 'brick', color: '#a8463a', light: '#b85748', dark: '#93392f', line: '#7d3027' };
}

// ---- Busch -------------------------------------------------------------------------------------------

/** Four painted floors with a buff band between them and windows in pairs. */
const banded = (id: string, name: string, paint: hall.Wall, wings: hall.Wing[], lot: hall.Lot, pane: Partial<hall.Windows> = {}): hall.Hall =>
  hallOf(id, name, BU, 4, { main: skin(paint, { ...win(62, 30, 24, 15, 'two', '#e9e4d8'), ...pane }, { bands: [{ at: 0, h: 5, color: '#d8b98f' }] }) }, wings, FLAT('#8f8a84', '#4a3f3c', 8), lot, {
    features: [{ wing: 0, face: 1, at: 86, w: 3, h: 0, z: 0, kind: 'plain', color: '#4a3f3c' }, { wing: 0, face: 0, at: 134, w: 3, h: 0, z: 0, kind: 'plain', color: '#4a3f3c' }, { wing: 0, face: 1, at: 100, w: 22, h: 38, z: 0, kind: 'door', color: '#4a3f3c' }],
    blocks: [unit(-110, -110, 36, 30, 14)],
  });

/** The suites: big square brick, buff stone lines and lintels, tall dark windows. */
const suites = (id: string, name: string, wings: hall.Wing[], lot: hall.Lot, small: boolean): hall.Hall =>
  hallOf(
    id, name, BU, 4,
    {
      ground: skin(W.suite, win(44, 20, 32, 8, 'one', NIGHT, { head: '#d9c5a4' }), { bands: [{ at: 0, h: 4, color: '#d9c5a4' }, { at: 45, h: 3, color: '#d9c5a4' }] }),
      main: skin(W.suite, win(44, 18, 28, 12, 'one', NIGHT, { head: '#d9c5a4', foot: '#d9c5a4', ...(small ? { steps: [0, 6] } : {}) })),
      top: skin(W.suite, win(44, 18, 26, 12, 'one', NIGHT, { foot: '#d9c5a4', ...(small ? { steps: [0, 6] } : {}) }), { bands: [{ at: 2, h: 3, color: '#d9c5a4' }] }),
    },
    wings, FLAT('#9b948d', '#c9b08a', 10), lot, { blocks: [unit(-110, -120, 40, 34, 16)], features: [{ wing: 0, face: 1, at: 88, w: 26, h: 40, z: 0, kind: 'door', color: '#d9c5a4' }] },
  );

const busch: hall.Hall[] = [
  banded('allen', 'Allen Hall', W.salmon, ell(360, 300, 160), lawn(), { gap: 43, w: 16, h: 28, sill: 12, panes: 'one', frame: '#4a3f3c' }),
  banded('barr', 'Barr Hall', W.clay, bar(380, 170), lawn({ trees: [[98, -96, 1.1, 1], [96, 56, 1.15], [118, 190, 1.2, 1], [-170, 200, 1.15], [-40, 190, 1, 1]] })),
  hallOf(
    'best', 'B.E.S.T. Halls', BU, 4,
    {
      ground: skin(W.orange, win(42, 26, 32, 7, 'three', NIGHT, { head: STONE }), { bands: [{ at: 44, h: 4, color: STONE }] }),
      main: skin(W.orange, win(42, 22, 26, 12, 'two', NIGHT, { head: STONE, foot: STONE })),
    },
    [{ x0: -170, y0: -210, x1: 0, y1: 0, roof: 'gable-x' }, { x0: -430, y0: -190, x1: -160, y1: -40, roof: 'gable-x' }], { color: '#9aa3ab', line: '#838c94', edge: STONE, pitch: 0.6, dormers: 84 },
    lawn({ strips: [{ run: 'y', at: 40, w: 40, kind: 'brick' }, { run: 'x', at: 60, w: 40, kind: 'brick' }] }), { features: [{ wing: 0, face: 1, at: 88, w: 40, h: 88, z: 0, kind: 'glass', color: '#56607a' }] },
  ),
  hallOf(
    'buell', 'Buell Apartments', BU, 3, { main: skin(W.brown, win(64, 44, 26, 10, 'three', WHITE), { bands: [{ at: 40, h: 8, color: '#dccdb2' }] }) },
    [{ x0: -170, y0: -160, x1: 0, y1: 0 }, { x0: -210, y0: -60, x1: -164, y1: 30, rise: 0 }, { x0: -400, y0: -160, x1: -204, y1: 0 }], FLAT('#8f8a84', '#cfc6b2', 8), lawn(),
    { features: [{ wing: 1, face: 0, at: 10, w: 26, h: 0, z: 0, kind: 'glass', color: '#3a3f4f' }] },
  ),
  suites('crosby', 'Crosby Suites', bar(400, 170), lawn(), false),
  hallOf(
    'johnson', 'Johnson Apartments', BU, 2, { main: skin(W.brown, win(64, 40, 26, 12, 'three', WHITE, { under: '#dcc3a2', underTo: 0 })) },
    [{ x0: -190, y0: -170, x1: 0, y1: 0, roof: 'hip' }, { x0: -420, y0: -170, x1: -210, y1: -20, roof: 'hip' }], { color: '#8a5f4d', line: '#76503f', edge: '#a4543c', pitch: 0.3 }, lawn(),
    { features: [{ wing: 0, face: 0, at: 140, w: 24, h: 40, z: 0, kind: 'door', color: '#3a3f4f' }] },
  ),
  suites('judson', 'Judson Suites', ell(380, 290, 160), woods(), false),
  hallOf(
    'marvin', 'Marvin Apartments', BU, 3, { main: skin(W.paint, win(64, 26, 26, 14, 'two', NIGHT), { bands: [{ at: 42, h: 6, color: '#ddb08a' }] }) },
    [{ x0: -150, y0: -160, x1: 0, y1: 0 }, { x0: -300, y0: -190, x1: -140, y1: -36 }, { x0: -450, y0: -220, x1: -290, y1: -72 }], FLAT('#8f8a84', '#4a3f3c', 6), lawn(),
    { features: [{ wing: 0, face: 1, at: 108, w: 26, h: 38, z: 0, kind: 'door', color: '#4a2f2a' }] },
  ),
  banded('mattia', 'Mattia Hall', W.rose, [{ x0: -160, y0: -330, x1: 0, y1: 0 }], woods(), { gap: 42, w: 18, h: 28, sill: 12 }),
  hallOf(
    'mccormick', 'McCormick Suites', BU, 10,
    {
      ground: skin(W.suite, win(44, 24, 32, 8, 'two', NIGHT, { head: '#d9c5a4' }), { bands: [{ at: 14, h: 3, color: '#d9c5a4' }, { at: 44, h: 4, color: '#d9c5a4' }] }),
      main: skin(W.tan, win(40, 22, 28, 11, 'two', NIGHT, { head: '#d9c5a4', foot: '#d9c5a4' })),
    },
    [{ x0: -190, y0: -200, x1: 0, y1: 0 }, { x0: -330, y0: -160, x1: -184, y1: -30, rise: -2 }, { x0: -110, y0: -10, x1: -20, y1: 46, floors: 1 }], FLAT('#9b948d', '#c9b08a', 10), lawn(), { blocks: [unit(-140, -150, 50, 44, 26, '#9b7757')] },
  ),
  banded('metzger', 'Metzger Hall', W.paint, [{ x0: -330, y0: -160, x1: 0, y1: 0 }, { x0: -330, y0: -330, x1: -170, y1: -150 }], lawn({ trees: [[98, -96, 1.2], [96, 56, 1.15, 1], [-130, 78, 1.05], [118, 190, 1.2], [-40, 190, 1, 1]] })),
  suites('morrow', 'Morrow Suites', [{ x0: -160, y0: -330, x1: 0, y1: 0 }], lawn(), true),
  hallOf(
    'nichols', 'Nichols Apartments', BU, 3,
    { ground: skin(W.sand, win(62, 24, 26, 12, 'two', NIGHT), { bands: [{ at: 45, h: 3, color: '#b9a075' }] }), main: skin(W.cream, win(62, 24, 28, 11, 'two', NIGHT)) },
    bar(400, 170), FLAT('#a39c94', '#8f949c', 8), lawn(), { features: [{ wing: 0, face: 0, at: 132, w: 30, h: 0, z: 0, kind: 'glass', color: '#3a3f4f' }] },
  ),
  hallOf(
    'richardson', 'Richardson Apartments', BU, 3, { main: skin(W.umber, win(64, 42, 28, 10, 'two', WHITE), { bands: [{ at: 0, h: 6, color: '#d9d2c1' }] }) },
    [{ x0: -170, y0: -190, x1: 0, y1: 0 }, { x0: -200, y0: -120, x1: -164, y1: 26 }, { x0: -390, y0: -190, x1: -196, y1: -10 }], FLAT('#8f8a84', '#d9d2c1', 8), woods(),
    { features: [{ wing: 1, face: 0, at: 11, w: 14, h: 0, z: 6, kind: 'glass', color: '#d9d2c1' }] },
  ),
  hallOf(
    'silvers', 'Silvers Apartments', BU, 4, { main: skin(W.paint, win(62, 26, 26, 14, 'two', WHITE), { bands: [{ at: 0, h: 4, color: '#dcb48e' }] }) },
    bar(420, 170), FLAT('#8f8a84', '#6b3f34', 8), lawn({ shrubs: hedge(8, 5, 13) }), { features: [{ wing: 0, face: 0, at: 134, w: 32, h: 0, z: 0, kind: 'plain', color: '#7a4a3c' }, { wing: 0, face: 0, at: 296, w: 32, h: 0, z: 0, kind: 'plain', color: '#7a4a3c' }] },
  ),
  suites('thomas', 'Thomas Suites', [{ x0: -400, y0: -160, x1: 0, y1: 0 }, { x0: -160, y0: -300, x1: 0, y1: -150 }], lawn(), true),
  suites('winkler', 'Winkler Suites', ell(420, 200, 160), lawn({ trees: [[98, -96, 1.1, 1], [-86, 82, 1], [96, 56, 1.15], [118, 190, 1.2, 1], [210, -190, 1.2], [-40, 190, 1, 1]] }), false),
];

// ---- Livingston --------------------------------------------------------------------------------------

/** The Quads: brown brick piers between bays of cream concrete and long windows. */
const quads = (id: string, name: string, frame: string, wings: hall.Wing[], lot: hall.Lot): hall.Hall =>
  hallOf(id, name, LI, 5, { main: skin(W.stone, win(64, 40, 20, 16, 'three', frame), { piers: { gap: 64, w: 11, from: 58, color: '#7a5346' }, bands: [{ at: 0, h: 2, color: '#b9ae97' }, { at: 40, h: 2, color: '#b9ae97' }] }) }, wings, FLAT('#9b948d', '#c8bfab', 12), lot, { blocks: [unit(-110, -120, 36, 30, 14)] });
/** Lynton Towers: seven floors of brown brick, thin stacks of windows, a glass stair. */
const lynton = (id: string, name: string, color: string, wings: hall.Wing[]): hall.Hall =>
  hallOf(
    id, name, LI, 7, { ground: skin(W.lime, win(44, 30, 32, 6, 'two', NIGHT)), main: skin(W.tan, win(44, 15, 24, 18, 'two', WHITE, { under: '#e3dccb', underTo: 8 })) }, wings, FLAT('#9b948d', '#d9d2c1', 8), lawn(),
    { features: [{ wing: 1, face: 0, at: 4, w: 40, h: 0, z: 0, kind: 'glass', color }], blocks: [unit(-120, -130, 60, 50, 40, '#9b7757')] },
  );
const livingston: hall.Hall[] = [
  hallOf(
    'livingston-apartments', 'Livingston Apartments', LI, 7,
    {
      ground: skin(W.stone, win(42, 34, 36, 4, 'two', NIGHT)),
      main: skin(W.stone, win(42, 24, 30, 9, 'two', NIGHT)),
      glass: skin(W.glass), tower: skin(W.clay, win(40, 20, 40, 4, 'one', NIGHT)),
    },
    [{ x0: -170, y0: -300, x1: 0, y1: 0 }, { x0: -270, y0: -150, x1: -164, y1: -40, rise: -1, ground: 'glass', main: 'glass', top: 'glass' }, { x0: -350, y0: -170, x1: -264, y1: -16, rise: 1, ground: 'tower', main: 'tower', top: 'tower' }], FLAT('#a8a29a', '#c8bfab', 8), lawn({ far: 'trees' }),
    { blocks: [unit(-110, -200, 50, 40, 20)] },
  ),
  lynton('lynton-north', 'Lynton Towers North', '#a8302c', [{ x0: -170, y0: -300, x1: 0, y1: 0 }, { x0: -216, y0: -130, x1: -164, y1: -16 }, { x0: -380, y0: -170, x1: -210, y1: 0 }]),
  lynton('lynton-south', 'Lynton Towers South', '#3f5f8a', [{ x0: -170, y0: -170, x1: 0, y1: 0 }, { x0: -216, y0: -130, x1: -164, y1: 10 }, { x0: -380, y0: -300, x1: -210, y1: 0 }]),
  quads('quad-1', 'Quad I', WHITE, ell(400, 300, 170), lawn()),
  quads('quad-2', 'Quad II', NIGHT, [{ x0: -170, y0: -190, x1: 0, y1: 0 }, { x0: -230, y0: -190, x1: -160, y1: -40 }, { x0: -420, y0: -190, x1: -220, y1: 0 }], lawn({ shrubs: hedge(8, 6, 13) })),
  quads('quad-3', 'Quad III', NIGHT, [{ x0: -170, y0: -330, x1: 0, y1: 0 }, { x0: -330, y0: -330, x1: -160, y1: -170 }], woods({ woods: 2 })),
];

// ---- Cook/Douglass -----------------------------------------------------------------------------------

/** Cream panels between thin dark stacks of windows, a line at each floor. */
const ribbed = (id: string, name: string, frame: string, wings: hall.Wing[]): hall.Hall =>
  hallOf(id, name, CD, 4, { main: skin(W.ivory, win(32, 15, 38, 5, 'four', frame, { under: '#5a5f6b', underTo: 3 }), { bands: [{ at: 0, h: 3, color: '#cbbfa4' }] }) }, wings, FLAT('#a39c94', '#cbbfa4', 6), lawn(), { features: [], blocks: [unit(-120, -110, 40, 34, 14)] });
/** White walls with grey stacks of windows over a cream ground floor. */
const pale = (id: string, name: string, base: hall.Wall, wings: hall.Wing[], lot: hall.Lot): hall.Hall =>
  hallOf(id, name, CD, 4, { ground: skin(base, win(42, 16, 28, 10, 'two', NIGHT), { bands: [{ at: 46, h: 2, color: '#bdb39f' }] }), main: skin(W.white, win(42, 18, 26, 13, 'two', NIGHT), { piers: { gap: 42, w: 22, from: 10, color: '#8f98a3' } }) }, wings, FLAT('#a8a8a8', '#8f98a3', 8), lot, { blocks: [unit(-110, -110, 40, 34, 16)] });

const cookDouglass: hall.Hall[] = [
  hallOf(
    'helyar', 'Helyar House', CD, 2, { main: skin(W.umber, win(64, 30, 24, 14, 'two', NIGHT)) }, [{ x0: -160, y0: -170, x1: 0, y1: 0 }, { x0: -420, y0: -150, x1: -150, y1: -30, floors: 1 }], FLAT('#8f8a84', '#d9d2c1', 8), woods(),
    { features: [{ wing: 0, face: 1, at: 100, w: 28, h: 40, z: 0, kind: 'door', color: '#d9d2c1' }] },
  ),
  hallOf(
    'henderson', 'Henderson Apartments', CD, 4, { main: skin(W.clay, win(62, 28, 26, 13, 'two', NIGHT, { under: '#8c4a40', underTo: 5 }), { bands: [{ at: 0, h: 3, color: '#dcb99a' }] }), glass: skin(W.glass) },
    [{ x0: -170, y0: -300, x1: 0, y1: 0 }, { x0: -230, y0: -120, x1: -164, y1: 24, ground: 'glass', main: 'glass', top: 'glass' }, { x0: -400, y0: -170, x1: -224, y1: 0 }], FLAT('#9b948d', '#8c4a40', 8), street(), { blocks: [{ x: -238, y: 20, w: 84, d: 30, h: 5, z: 44, color: '#8f949c' }] },
  ),
  hallOf(
    'jameson', 'Jameson Hall', CD, 3, georgian(W.dark), [{ x0: -160, y0: -320, x1: 0, y1: 0, roof: 'gable-y' }, { x0: -300, y0: -190, x1: -150, y1: -60, roof: 'gable-x' }], SLATE({ dormers: 80, edge: '#f1efe6', pitch: 0.95 }), lawn({ strips: [{ run: 'y', at: 40, w: 24, kind: 'brick' }, { run: 'x', at: 118, w: 24, kind: 'brick' }] }),
    { features: [{ wing: 0, face: 1, at: 100, w: 28, h: 44, z: 0, kind: 'door', color: '#f6f4ee' }], blocks: [{ x: 0, y: -132, w: 11, d: 36, h: 3, z: 48, color: '#2d2a45' }, { x: 9, y: -132, w: 2, d: 36, h: 12, z: 51, color: '#2d2a45' }, { x: -90, y: -290, w: 24, d: 16, h: 30, z: 'roof', color: '#67362e' }] },
  ),
  ribbed('katzenbach', 'Katzenbach Hall', '#5a5f6b', [{ x0: -420, y0: -170, x1: 0, y1: 0 }, { x0: -330, y0: -10, x1: -190, y1: 70, floors: 1 }]),
  ribbed('lippincott', 'Lippincott Hall', '#e3dccb', ell(300, 380, 170)),
  hallOf(
    'new-gibbons', 'New Gibbons', CD, 3, { main: skin(W.umber, win(64, 28, 28, 11, 'three', WHITE, { under: '#6b2f33', underTo: 0 })) },
    [{ x0: -170, y0: -190, x1: 0, y1: 0, roof: 'gable-x' }, { x0: -350, y0: -250, x1: -190, y1: -60, roof: 'gable-x' }], { color: '#6b5048', line: '#5a423b', edge: '#4e3430', pitch: 0.35 }, woods({ strips: [{ run: 'y', at: 44, w: 30, kind: 'brick' }, { run: 'x', at: 132, w: 24, kind: 'brick' }] }),
  ),
  hallOf(
    'newell', 'Newell Apartments', CD, 2, { ground: skin(W.stone, win(62, 24, 30, 9, 'two', NIGHT)), main: skin(W.cream, win(62, 24, 28, 10, 'two', NIGHT)) },
    [{ x0: -170, y0: -150, x1: 0, y1: 0, roof: 'gable-x' }, { x0: -350, y0: -150, x1: -190, y1: -20, roof: 'gable-x' }, { x0: -170, y0: -340, x1: -20, y1: -190, roof: 'gable-x' }], { color: '#8a7568', line: '#766357', edge: '#d9d2c1', pitch: 0.5 }, lawn({ woods: 2 }),
    { features: [{ wing: 0, face: 0, at: 132, w: 26, h: 40, z: 0, kind: 'door', color: '#7a3b2e' }], blocks: [{ x: -166, y: 0, w: 36, d: 20, h: 4, z: 46, color: '#7a3b2e' }, { x: -164, y: 16, w: 3, d: 3, h: 46, color: '#7a3b2e' }, { x: -135, y: 16, w: 3, d: 3, h: 46, color: '#7a3b2e' }] },
  ),
  hallOf(
    'nicholas', 'Nicholas Hall', CD, 3, { main: skin(W.deep, win(32, 30, 20, 17, 'two', '#dfe3e6', { foot: '#d9d2c1' }), { bands: [{ at: 0, h: 2, color: '#d9d2c1' }] }), tower: skin(W.dark) },
    [{ x0: -170, y0: -380, x1: 0, y1: 0 }, { x0: -200, y0: -120, x1: -160, y1: 30, rise: 1, ground: 'tower', main: 'tower', top: 'tower' }, { x0: -330, y0: -140, x1: -194, y1: -10, floors: 1 }], FLAT('#9b948d', '#e3dccb', 6), lawn(),
  ),
  pale('perry', 'Perry Hall', W.stone, bar(380, 170), lawn({ far: 'trees', woods: 4 })),
  hallOf(
    'starkey', 'Starkey Apartments', CD, 3, { main: skin(W.brown, win(64, 44, 30, 8, 'three', WHITE, { under: '#e9e4d8', underTo: 0 }), { bands: [{ at: 44, h: 4, color: '#e3dccb' }] }), stair: skin(W.brown) },
    [{ x0: -170, y0: -170, x1: 0, y1: 0 }, { x0: -204, y0: -110, x1: -164, y1: 34, ground: 'stair', main: 'stair', top: 'stair' }, { x0: -390, y0: -170, x1: -198, y1: -14 }], FLAT('#8f8a84', '#e3dccb', 8), woods({ woods: 2 }),
    { features: [{ wing: 1, face: 0, at: 12, w: 16, h: 0, z: 4, kind: 'glass', color: '#e3dccb' }] },
  ),
  pale('voorhees', 'Voorhees Residence Hall', W.cream, ell(360, 300, 160), lawn({ rounds: [{ x: 56, y: 56, r: 60, kind: 'path' }] })),
  hallOf(
    'woodbury', 'Woodbury Bunting-Cobb Hall', CD, 3, { main: skin(W.deep, win(64, 22, 32, 9, 'four', WHITE, { under: '#6f8fae', underTo: 0 })) },
    [{ x0: -160, y0: -330, x1: 0, y1: 0 }, { x0: -330, y0: -140, x1: -150, y1: 60, floors: 1 }, { x0: -480, y0: -160, x1: -320, y1: 0, floors: 2 }], FLAT('#9b948d', '#e9e4d8', 8), woods({ woods: 2 }),
    { features: [{ wing: 1, face: 0, at: 30, w: 34, h: 40, z: 0, kind: 'door', color: '#e9e4d8' }] },
  ),
];

// ---- Off campus --------------------------------------------------------------------------------------

const offCampus: hall.Hall[] = [
  hallOf(
    'aspire', 'The Aspire', OFF, 12,
    { ground: skin(W.lime, win(42, 34, 36, 4, 'two', NIGHT)), main: skin(W.orange, win(40, 22, 28, 11, 'two', WHITE, { head: STONE, foot: STONE })), pale: skin(W.sand, win(40, 24, 30, 10, 'two', WHITE)) },
    [{ x0: -170, y0: -240, x1: 0, y1: 0 }, { x0: -400, y0: -210, x1: -160, y1: -30, rise: 1, main: 'pale', ground: 'ground', top: 'pale' }], FLAT('#a39c94', '#cdb48c', 10), corner(), { blocks: [unit(-120, -170, 60, 50, 30, '#cdb48c')] },
  ),
  hallOf(
    'premiere', 'Premiere Residences', OFF, 12,
    { ground: skin(W.glass), main: skin(W.ivory, win(32, 24, 34, 7, 'two', '#5d6472'), { bands: [{ at: 0, h: 3, color: '#cfc8b8' }] }) },
    [{ x0: -200, y0: -170, x1: 0, y1: 0 }, { x0: -420, y0: -240, x1: -190, y1: 20, floors: 3 }], FLAT('#9b948d', '#e9e4d8', 10), corner({ rounds: [{ x: 200, y: 200, r: 70, kind: 'lawn' }] }), { blocks: [unit(-150, -130, 80, 70, 30, '#5d6472')] },
  ),
  hallOf(
    'rockoff', 'Rockoff Hall', OFF, 12,
    { ground: skin(W.lime, win(42, 34, 36, 4, 'two', NIGHT)), main: skin(W.tan, win(40, 22, 28, 11, 'two', WHITE), { bands: [{ at: 0, h: 2, color: '#d9c5a4' }] }), red: skin(W.red, win(40, 22, 28, 11, 'two', WHITE)) },
    [{ x0: -170, y0: -420, x1: 0, y1: 0 }, { x0: -420, y0: -170, x1: -160, y1: -10, main: 'red', ground: 'ground', top: 'red' }], FLAT('#a39c94', '#d9c5a4', 10), corner(), { features: [{ wing: 0, face: 1, at: 84, w: 44, h: 0, z: 48, kind: 'glass', color: '#3a3f4f' }], blocks: [unit(-120, -170, 60, 50, 30, '#9b7757')] },
  ),
  hallOf(
    'standard', 'The Standard', OFF, 12,
    { ground: skin(W.charcoal, win(42, 36, 38, 4, 'two', '#c0302b')), main: skin(W.white, win(32, 14, 38, 5, 'one', NIGHT, { steps: [0, 0, 8] }), { piers: { gap: 64, w: 8, from: 56, color: '#9aa0aa' } }), low: skin(W.charcoal, win(42, 22, 34, 6, 'one', NIGHT)) },
    [{ x0: -200, y0: -200, x1: 0, y1: 0 }, { x0: -420, y0: -240, x1: -190, y1: 10, floors: 3, main: 'low', ground: 'ground' }], FLAT('#9b9ba3', '#c0302b', 12), corner(), { features: [{ wing: 0, face: 1, at: 82, w: 30, h: 0, z: 48, kind: 'plain', color: '#c0302b' }], blocks: [unit(-150, -150, 70, 60, 34, '#c0302b')] },
  ),
  hallOf(
    'verve', 'VERVE', OFF, 9,
    { ground: skin(W.glass), main: skin(W.charcoal, win(32, 22, 36, 6, 'two', '#2f323d'), { bands: [{ at: 0, h: 3, color: '#2f323d' }] }), wood: skin(W.ochre, win(40, 20, 34, 7, 'one', NIGHT)), pale: skin(W.white, win(40, 20, 34, 7, 'one', NIGHT)) },
    [{ x0: -170, y0: -210, x1: 0, y1: 0 }, { x0: -330, y0: -200, x1: -160, y1: -16, main: 'wood', top: 'wood', ground: 'ground' }, { x0: -160, y0: -420, x1: -16, y1: -200, main: 'pale', top: 'pale', ground: 'ground' }], FLAT('#7f8188', '#2f323d', 10), corner(),
    { features: [{ wing: 0, face: 1, at: 92, w: 34, h: 44, z: 0, kind: 'door', color: '#d0342c' }], blocks: [unit(-120, -150, 50, 44, 20, '#6b7280')] },
  ),
  hallOf(
    'vue', 'The Vue', OFF, 12,
    { ground: skin(W.glass), main: skin(W.red, win(40, 24, 28, 11, 'two', WHITE), { bands: [{ at: 0, h: 3, color: '#ddd3bd' }] }), steel: skin(W.slate, win(32, 24, 34, 7, 'two', '#dfe3e6')) },
    [{ x0: -180, y0: -230, x1: 0, y1: 0 }, { x0: -380, y0: -210, x1: -170, y1: -30, rise: 1, main: 'steel', top: 'steel', ground: 'ground' }], FLAT('#9b9ba3', '#ddd3bd', 10), corner({ plus: [{ run: 'x', at: 150, w: 40, kind: 'track' }] }), { features: [{ wing: 0, face: 1, at: 84, w: 44, h: 0, z: 48, kind: 'glass', color: '#dfe3e6' }], blocks: [unit(-130, -170, 60, 50, 30, '#6b7280')] },
  ),
];

/** For a player whose building is not here: a made-up three-floor student house with a porch, like many near campus and none in particular. */
const somewhereElse = hallOf(
  hall.OTHER_HALL, 'Somewhere else', OFF, 3,
  { main: skin(W.clapboard, win(44, 20, 28, 11, 'sash', WHITE, { head: WHITE, foot: WHITE }), { bands: [{ at: 0, h: 3, color: '#f1efe6' }] }) },
  [{ x0: -140, y0: -190, x1: 0, y1: 0, roof: 'gable-y' }, { x0: -230, y0: -150, x1: -130, y1: -40, floors: 2, roof: 'gable-x' }], SLATE({ dormers: 80, edge: '#f1efe6' }), street(),
  { features: [{ wing: 0, face: 0, at: 62, w: 24, h: 38, z: 0, kind: 'door', color: '#b5532f' }], blocks: [{ x: -126, y: 0, w: 112, d: 24, h: 4, z: 42, color: '#f1efe6' }, { x: -124, y: 20, w: 3, d: 3, h: 42, color: '#f1efe6' }, { x: -74, y: 20, w: 3, d: 3, h: 42, color: '#f1efe6' }, { x: -20, y: 20, w: 3, d: 3, h: 42, color: '#f1efe6' }] },
);

/** A house on a street of houses, in a few looks. Only which look is kept, never a street or a number. */
const HOUSE_LOT = street({ strips: [...street().strips.filter((s) => s.run === 'y'), { run: 'x', at: 40, w: 14, kind: 'path', from: -76, to: 50 }, { run: 'y', at: -84, w: 16, kind: 'path', from: 30, to: 54 }], trees: [[34, -96, 0.95, 1], [30, 74, 0.9], [-176, 40, 1, 1], [-240, 130, 1.1], [176, -250, 1], [40, 250, 1, 1]], shrubs: [[-118, 42, 9], [-30, 42, 9], [15, -30, 10], [15, -54, 10]], lamps: [[44, 110], [44, -170]], benches: [] });
const houseOf = (id: string, name: string, look: keyof typeof HOUSES): hall.Hall => ({ id, name, zone: OFF, near: CA, look: { ...HOUSES[look], lot: HOUSE_LOT } });
const houses: hall.Hall[] = [houseOf('house', 'House', 'white'), houseOf('house-brick', 'Brick house', 'brick'), houseOf('house-yellow', 'Yellow house', 'yellow'), houseOf('house-tall', 'Three-floor house', 'blue')];

/** By part of campus, in the order the page lists them. */
export const RUTGERS_HALLS: readonly hall.Hall[] = onTheirBlocks([...collegeAve, ...busch, ...livingston, ...cookDouglass, ...houses, ...offCampus, somewhereElse]);
