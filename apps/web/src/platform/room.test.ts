// apps/web — what the room page works out for itself (docs/ROOM.md §2, §12). The rules are the
// server's; these check the page reads them the same way.
import { describe, expect, it } from 'vitest';
import { room as rules_, type art, type room as rules } from '@quad/core';
import { arriving, historyLine, landing, lineUp, roomLine, trayOf, trialLine, trialState, withMoves, withTrial, type Move } from './room';
import { STORY, floorsAbove, storeysBelow, windowsAcross } from './room-outside';
import { backToFront, clampCamera, drawnAt, fitCamera, floorShift, glideFrom, layersOf, looksUnder, project, slideTo, stampWall, standingTile, wallShift, wholeCamera, worldOf } from './room-scene';

const pixels = (w: number, h: number): art.PixelArt => ({ type: 'pixels', palette: ['#000000'], rows: Array.from({ length: h }, () => '0'.repeat(w)) });
/** A piece `up` cells tall: furniture drawn corner-on over its tiles, anything else flat on whole tiles. */
const item = (id: string, kind: art.ItemKind, w = 1, h = 1, up = 12): rules.RoomItem => ({
  id,
  kind,
  name: id,
  rarity: 'common',
  art: kind === 'furniture' ? { ...pixels((w + h) * 16, (w + h) * 8 + up), foot: [w, h] } : pixels(w * 16, h * 16),
  w,
  h,
  got: '2027-01-19',
  how: 'purchase',
});
const bare = { loft: false, nook: false };
const stand = (it: rules.RoomItem, surface: rules.Surface, x: number, y: number, turn: rules.Turn = 0): rules.Standing => ({ itemId: it.id, surface, x, y, turn, w: turn % 2 === 1 ? it.h : it.w, h: turn % 2 === 1 ? it.w : it.h });
/** A piece drawn from all four sides, so it turns: `up` cells tall as sold, two more for each turn so each side can be told apart. */
const turning = (id: string, w: number, h: number, up = 12): rules.RoomItem => {
  const sold = item(id, 'furniture', w, h, up);
  const side = (n: number): art.PixelView => ({ palette: ['#000000'], rows: Array.from({ length: (w + h) * 8 + up + n * 2 }, () => '0'.repeat((w + h) * 16)), foot: n % 2 === 1 ? [h, w] : [w, h] });
  return { ...sold, art: { ...(sold.art as art.PixelArt), turns: [side(1), side(2), side(3)] } };
};
const view = (over: Partial<rules.RoomView> = {}): rules.RoomView => ({ owner: { handle: 'mira' }, mine: true, term: 'Spring 2027', layout: bare, sky: { season: 'winter', light: 'day' }, floor: null, wallpaper: null, standing: [], items: [], stamps: [], ...over });

describe('where a piece came from', () => {
  it('names the day and how it was got', () => {
    expect(historyLine({ got: '2027-01-19', how: 'starter' })).toBe('Jan 19, 2027 · Came with the room');
    expect(historyLine({ got: '2027-02-03', how: 'purchase' })).toBe('Feb 3, 2027 · From the shop');
  });

  it('names the drop and its place for a dropped piece', () => {
    expect(historyLine({ got: '2027-02-14', how: 'drop', from: { name: 'Late Slice', place: 'Easton Ave' } })).toBe('Feb 14, 2027 · Late Slice, Easton Ave');
  });

  it('reads the day as written, whatever the reader’s clock', () => {
    expect(historyLine({ got: '2027-01-01', how: 'reward' })).toMatch(/^Jan 1, 2027/);
  });
});

describe('the tray', () => {
  const bed = item('bed', 'furniture', 2, 1);
  const lamp = item('lamp', 'furniture');
  const poster = item('poster', 'wall');
  const pin = item('pin', 'collectible');
  const tile = item('tile', 'floor');

  it('holds what is owned and not standing, furniture first, and never a floor or wallpaper', () => {
    const tray = trayOf({ items: [pin, tile, poster, lamp, bed], standing: [stand(bed, 'floor', 0, 0)] });
    expect(tray.map((i) => i.id)).toEqual(['lamp', 'poster', 'pin']);
  });
});

describe('the line over the keys', () => {
  it('says nothing when the drawing says it all', () => {
    expect(roomLine(view(), false)).toBe('');
    expect(roomLine(view({ mine: false, myStamp: null }), false)).toBe('');
    expect(roomLine(view({ mine: false, myStamp: 'star' }), false)).toBe('');
  });

  it('points a new owner at their pieces, once', () => {
    expect(roomLine(view(), true)).toBe('Place your first piece.');
  });

  it('tells staff they are looking into a room they were not let into', () => {
    expect(roomLine(view({ mine: false }), false)).toBe('Looking in as staff.');
  });

  it('says when a kept room is from, and nothing else of it', () => {
    expect(roomLine(view({ mine: false, myStamp: null, keptOn: '2027-05-03' }), false)).toBe('As it stood on May 3, 2027.');
    expect(roomLine(view({ keptOn: '2027-05-03' }), true)).toBe('As it stood on May 3, 2027.');
  });

  it('tells the owner a party favor has just arrived, once', () => {
    const party = { name: 'Snow Day', until: '2027-02-14', favor: { id: 'fur_party_snowman', name: 'Indoor Snowman', given: true } };
    const own = { party } as unknown as NonNullable<rules.RoomView['own']>;
    expect(roomLine(view({ own }), false)).toBe('Snow Day favor: Indoor Snowman. It is in your pieces.');
    expect(roomLine(view({ own: { ...own, party: { ...party, favor: { ...party.favor, given: false } } } }), false)).toBe('');
  });

  it('reads a party favor as the party it came from', () => {
    expect(historyLine({ got: '2027-02-12', how: 'party', from: { name: 'Snow Day', place: '' } })).toBe('Feb 12, 2027 · Snow Day favor');
  });
});

describe('the drawing', () => {
  it('looks at the room from its corner: across goes right and down, deep goes left and down, up goes up', () => {
    expect(project(0, 0)).toEqual({ x: 0, y: 0 });
    expect(project(1, 0)).toEqual({ x: 16, y: 8 });
    expect(project(0, 1)).toEqual({ x: -16, y: 8 });
    expect(project(2, 2, 10)).toEqual({ x: 0, y: 22 });
  });

  it('makes room for the whole floor and both walls, and more floor with the nook', () => {
    const small = worldOf(bare);
    const big = worldOf({ loft: false, nook: true });
    expect(small.w).toBeGreaterThanOrEqual((8 + 5) * 16);
    expect(small.h).toBeGreaterThanOrEqual((8 + 5) * 8 + 48);
    expect(big.w).toBeGreaterThan(small.w);
    expect(big.h).toBeGreaterThan(small.h);
  });

  it('stands a piece over its tiles, its feet on the front corner', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const drawn = drawnAt(stand(lamp, 'floor', 3, 2), lamp);
    const front = project(4, 3);
    expect(drawn).toMatchObject({ w: 32, h: 36 });
    expect(drawn.left + drawn.w / 2).toBe(front.x);
    expect(drawn.top + drawn.h).toBe(front.y);
  });

  it('lifts a loft piece onto the deck', () => {
    const bed = item('bed', 'furniture', 2, 1);
    const below = drawnAt(stand(bed, 'floor', 0, 0), bed);
    const lofted = drawnAt(stand(bed, 'loft', 0, 0), bed);
    expect(lofted.left).toBe(below.left);
    expect(lofted.top).toBe(below.top - 32);
  });

  it('stands a piece on a quarter of a tile a quarter of the way across the screen', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const whole = drawnAt(stand(lamp, 'floor', 3, 2), lamp);
    const across = drawnAt(stand(lamp, 'floor', 3.25, 2), lamp);
    const deep = drawnAt(stand(lamp, 'floor', 3, 2.25), lamp);
    expect([across.left - whole.left, across.top - whole.top]).toEqual([4, 2]);
    expect([deep.left - whole.left, deep.top - whole.top]).toEqual([-4, 2]);
  });

  it('draws a turned piece from the side it shows, over the tiles it then takes', () => {
    const bed = turning('bed', 2, 1);
    const sold = drawnAt(stand(bed, 'floor', 3, 2), bed);
    const turned = drawnAt(stand(bed, 'floor', 3, 2, 1), bed);
    // As sold it is two across and one deep; a quarter turn makes it one across and two deep.
    expect(sold.h).toBe(3 * 8 + 12);
    expect(turned.h).toBe(3 * 8 + 12 + 2);
    expect(turned.w).toBe(sold.w);
    expect(turned.left).toBe(project(3, 2).x - 2 * 16);
    expect(turned.top + turned.h).toBe(project(4, 4).y);
    // A piece with one drawing is drawn as it is sold whatever it is told.
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    expect(drawnAt({ ...stand(lamp, 'floor', 3, 2), turn: 2 }, lamp)).toEqual(drawnAt(stand(lamp, 'floor', 3, 2), lamp));
  });

  it('calls a piece with next to no height flat: a rug', () => {
    const rug = item('rug', 'furniture', 2, 2, 2);
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    expect(drawnAt(stand(rug, 'floor', 5, 3), rug).flat).toBe(true);
    expect(drawnAt(stand(lamp, 'floor', 5, 3), lamp).flat).toBe(false);
  });
});

describe('the order things are drawn in', () => {
  const box = (id: string, x: number, y: number, w = 1, h = 1) => ({ id, x0: x, y0: y, x1: x + w, y1: y + h });

  it('draws what is nearer the front over what is behind it', () => {
    expect(backToFront([box('front', 3, 4), box('back', 3, 0)])).toEqual(['back', 'front']);
    expect(backToFront([box('right', 5, 2), box('left', 2, 2)])).toEqual(['left', 'right']);
    // The same every time, whatever order they are handed in.
    const three = [box('a', 1, 1), box('b', 6, 0), box('c', 0, 4)];
    expect(backToFront(three)).toEqual(backToFront([...three].reverse()));
  });

  it('keeps a long piece behind what stands in front of it, wherever their far corners add up to', () => {
    // A bed along the back wall, eight tiles long, and a chair in front of its near end. The corner
    // sum the room used to sort by puts the bed (8 + 1) over the chair (1 + 2).
    const bed = box('bed', 0, 0, 8, 1);
    const chair = box('chair', 0, 1);
    expect(backToFront([bed, chair])).toEqual(['bed', 'chair']);
    // And a deep one along the short wall behind a lamp beside its near end.
    expect(backToFront([box('lamp', 1, 0), box('shelf', 0, 0, 1, 5)])).toEqual(['shelf', 'lamp']);
  });

  it('orders pieces a quarter of a tile apart', () => {
    expect(backToFront([box('b', 2.25, 1, 1, 1), box('a', 1.25, 1, 1, 1)])).toEqual(['a', 'b']);
    expect(backToFront([box('b', 2, 2.25, 1, 1), box('a', 2, 1.25, 1, 1)])).toEqual(['a', 'b']);
  });

  it('takes an order the floor does not show, which wins where the floor shows another, and ends even when handed a ring', () => {
    // Side by side across the screen: the floor puts neither first.
    const apart = [box('a', 0, 3), box('b', 3, 0)];
    expect(backToFront(apart)).toEqual(['a', 'b']);
    expect(backToFront(apart, (a, b) => a.id === 'b' && b.id === 'a')).toEqual(['b', 'a']);
    // One behind the other on the floor, and told to go the other way round.
    expect(backToFront([box('back', 0, 0), box('front', 3, 3)], (a, b) => a.id === 'front' && b.id === 'back')).toEqual(['front', 'back']);
    const ring = backToFront([box('a', 0, 0), box('b', 1, 0)], () => true);
    expect([...ring].sort()).toEqual(['a', 'b']);
  });

  it('layers a room: a rug under all that stands, then back to front, each on a layer of its own', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const desk = item('desk', 'furniture', 2, 1);
    const rug = item('rug', 'furniture', 2, 2, 2);
    const standing = [stand(lamp, 'floor', 3, 4), stand(desk, 'floor', 3, 0), stand(rug, 'floor', 5, 3)];
    const layers = layersOf(bare, standing, new Set(['rug']), null);
    const of = (id: string): number => layers.pieces.get(id) ?? -1;
    expect(of('rug')).toBeLessThan(of('desk'));
    expect(of('desk')).toBeLessThan(of('lamp'));
    expect(new Set(layers.pieces.values()).size).toBe(3);
    expect([...layers.pieces.values()].every(Number.isInteger)).toBe(true);
  });

  it('puts the owner among the pieces: in front of what is behind them, behind what is in front', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const desk = item('desk', 'furniture', 2, 1);
    const layers = layersOf(bare, [stand(desk, 'floor', 3, 0), stand(lamp, 'floor', 3, 4)], new Set(), { x: 3, y: 2 });
    expect(layers.me).toBeGreaterThan(layers.pieces.get('desk') ?? 99);
    expect(layers.me).toBeLessThan(layers.pieces.get('lamp') ?? -1);
  });

  it('draws the loft over whatever stands under its deck, however far that reaches out, and under what is in front of it', () => {
    const couch = item('couch', 'furniture', 4, 1); // from under the deck out into the room
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const bed = item('bed', 'furniture', 2, 1);
    const rug = item('rug', 'furniture', 2, 2, 2);
    const standing = [stand(couch, 'floor', 0, 2), stand(lamp, 'floor', 4, 4), stand(bed, 'loft', 0, 0), stand(lamp, 'loft', 0, 3), stand(rug, 'loft', 0, 1)].map((s, i) => ({ ...s, itemId: ['couch', 'lamp', 'bed', 'toplamp', 'toprug'][i] ?? s.itemId }));
    const layers = layersOf({ loft: true, nook: false }, standing, new Set(['toprug']), null);
    expect(layers.loft).toBeGreaterThan(layers.pieces.get('couch') ?? 99);
    expect(layers.pieces.get('lamp') ?? -1).toBeGreaterThan(layers.loft);
    // The deck rests on its posts.
    expect(layers.posts).toHaveLength(3);
    for (const post of layers.posts) expect(post).toBeLessThan(layers.loft);
    // What stands on the deck is layered inside the loft, back to front, over its own rug.
    expect(layers.pieces.get('toprug')).toBe(1);
    expect(layers.pieces.get('bed')).toBe(2);
    expect(layers.pieces.get('toplamp')).toBe(3);
  });

  it('has no loft to order in a room without one', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const layers = layersOf(bare, [stand(lamp, 'floor', 0, 0)], new Set(), null);
    expect(layers.pieces.get('lamp')).toBe(layers.loft); // the first standing layer: nothing was put before it
  });
});

describe('sliding a piece under a finger', () => {
  it('reads a slide across the screen as a slide along the floor', () => {
    expect(floorShift(16, 8)).toEqual({ x: 1, y: 0 }); // right and down: one tile along the long wall
    expect(floorShift(-16, 8)).toEqual({ x: 0, y: 1 }); // left and down: one tile along the short wall
    expect(floorShift(0, 16)).toEqual({ x: 1, y: 1 }); // straight down: toward the front corner
    expect(floorShift(4, 2)).toEqual({ x: 0.25, y: 0 }); // a quarter of a tile
  });

  it('shows the piece on the nearest quarter of a tile, kept inside the room', () => {
    const desk = item('desk', 'furniture', 2, 1);
    const at = stand(desk, 'floor', 3, 2);
    const room = view({ items: [desk], standing: [at] });
    expect(slideTo(room, at, { x: 0.3, y: -0.6 })).toEqual({ x: 3.25, y: 1.5, fits: true });
    // Past the right wall it stops against it, its far end on the last column; past the back, on the first row.
    expect(slideTo(room, at, { x: 40, y: -40 })).toEqual({ x: 6, y: 0, fits: true });
    expect(slideTo(room, at, { x: -40, y: 40 })).toEqual({ x: 0, y: 4, fits: true });
  });

  it('says when the piece cannot stand where it is held', () => {
    const desk = item('desk', 'furniture', 2, 1);
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const at = stand(desk, 'floor', 3, 2);
    const room = view({ items: [desk, lamp], standing: [at, stand(lamp, 'floor', 6, 2)] });
    expect(slideTo(room, at, { x: 1, y: 0 }).fits).toBe(true); // up against the lamp
    expect(slideTo(room, at, { x: 1.25, y: 0 })).toEqual({ x: 4.25, y: 2, fits: false }); // a quarter into it
    expect(slideTo(room, at, { x: 1.25, y: 1 }).fits).toBe(true); // and past it one row nearer
  });
});

describe('sliding a poster under a finger', () => {
  const flag = item('flag', 'wall', 2, 1);

  it('reads a slide across the screen as one along the wall, which leans down to the right', () => {
    expect(wallShift(16, 8)).toEqual({ x: 1, y: 0 }); // along the lean: one tile to the right, no lower
    expect(wallShift(0, 16)).toEqual({ x: 0, y: 1 }); // straight down
    expect(wallShift(-4, -2)).toEqual({ x: -0.25, y: 0 });
  });

  it('hangs it on the nearest quarter, kept on the wall, and says when the window or the corkboard is in the way', () => {
    const at = stand(flag, 'wall', 3, 1);
    const room = view({ items: [flag], standing: [at] });
    expect(slideTo(room, at, { x: 0, y: -0.7 })).toEqual({ x: 3, y: 0.25, fits: true });
    expect(slideTo(room, at, { x: 0.3, y: 0 })).toEqual({ x: 3.25, y: 1, fits: false }); // a quarter over the window
    expect(slideTo(room, at, { x: 0.3, y: 1 })).toEqual({ x: 3.25, y: 2, fits: true }); // and under it
    expect(slideTo(room, at, { x: 40, y: 40 })).toEqual({ x: 6, y: 2, fits: true }); // it stops at the end of the wall
  });
});

describe('where a chosen piece lands', () => {
  const desk = item('desk', 'furniture', 2, 1);
  const lamp = item('lamp', 'furniture', 1, 1, 20);

  it('stands against the right wall when the tile tapped is on the last column', () => {
    // A piece two tiles across could never start on the last column, so that edge of the room took nothing.
    const room = view({ items: [desk] });
    expect(landing(room, desk, { surface: 'floor', x: 7, y: 3 })).toEqual({ surface: 'floor', x: 6, y: 3 });
    expect(landing(room, desk, { surface: 'floor', x: 0, y: 4 })).toEqual({ surface: 'floor', x: 0, y: 4 });
    // A piece two tiles deep, by the front edge.
    const bed = item('bed', 'furniture', 1, 2);
    expect(landing(view({ items: [bed] }), bed, { surface: 'floor', x: 4, y: 4 })).toEqual({ surface: 'floor', x: 4, y: 3 });
  });

  it('puts its middle on the tile tapped', () => {
    const room = view({ items: [desk, lamp] });
    expect(landing(room, lamp, { surface: 'floor', x: 4, y: 2 })).toEqual({ surface: 'floor', x: 4, y: 2 });
    expect(landing(room, desk, { surface: 'floor', x: 4, y: 2 })).toEqual({ surface: 'floor', x: 3.5, y: 2 });
  });

  it('lands as near as it fits when something is in the way', () => {
    const room = view({ items: [desk, lamp], standing: [stand(lamp, 'floor', 6, 3)] });
    const spot = landing(room, desk, { surface: 'floor', x: 7, y: 3 });
    expect(spot).not.toBeNull();
    expect(rules_.spotProblem(room.layout, room.standing, { kind: 'furniture', w: 2, h: 1 }, spot ?? { surface: 'floor', x: 0, y: 0 })).toBeNull();
    expect(Math.abs((spot?.y ?? 0) - 3)).toBe(1); // the row beside it
  });

  it('lands by the middle of the floor when no tile was tapped', () => {
    expect(landing(view({ items: [lamp] }), lamp, null)).toEqual({ surface: 'floor', x: 3.5, y: 2 });
  });

  it('goes up on the loft when the floor is full, and only then', () => {
    const packed = Array.from({ length: 40 }, (_, i) => ({ ...stand(lamp, 'floor', i % 8, Math.floor(i / 8)), itemId: `l${i}` }));
    const loft = { loft: true, nook: false };
    expect(landing(view({ layout: loft, items: [lamp] }), lamp, null)?.surface).toBe('floor');
    const up = landing(view({ layout: loft, items: [lamp], standing: packed }), { ...lamp, id: 'more' }, null);
    expect(up?.surface).toBe('loft');
    expect(rules_.spotProblem(loft, packed, { kind: 'furniture', w: 1, h: 1 }, up ?? { surface: 'floor', x: 0, y: 0 })).toBeNull();
  });

  it('has nowhere to land in a full room', () => {
    const full = view({ items: [lamp], standing: Array.from({ length: 40 }, (_, i) => ({ ...stand(lamp, 'floor', i % 8, Math.floor(i / 8)), itemId: `l${i}` })) });
    expect(landing(full, { ...lamp, id: 'more' }, null)).toBeNull();
  });

  it('hangs a wall piece over the tile tapped, clear of the window and the corkboard', () => {
    const flag = item('flag', 'wall', 2, 1);
    const room = view({ items: [flag] });
    expect(landing(room, flag, null)).toEqual({ surface: 'wall', x: 3, y: 0.5 }); // between the two
    const right = landing(room, flag, { surface: 'floor', x: 7, y: 2 });
    expect(right?.surface).toBe('wall');
    expect(right?.x).toBeGreaterThanOrEqual(5);
    for (let x = 0; x < 8; x += 1) {
      const spot = landing(room, flag, { surface: 'floor', x, y: 0 });
      expect(spot && rules_.spotProblem(room.layout, [], { kind: 'wall', w: 2, h: 1 }, spot), String(x)).toBeNull();
    }
  });

  it('pins a pin in the first free slot of the corkboard, wherever was tapped', () => {
    const pin = item('pin', 'collectible');
    const other = item('other', 'collectible');
    expect(landing(view({ items: [pin] }), pin, { surface: 'floor', x: 4, y: 4 })).toEqual({ surface: 'board', x: 0, y: 0 });
    expect(landing(view({ items: [pin, other], standing: [stand(other, 'board', 0, 0)] }), pin, null)).toEqual({ surface: 'board', x: 1, y: 0 });
  });
});

describe('a move shown before the server answers', () => {
  it('stands a piece where it was put, facing as it was turned', () => {
    const bed = turning('bed', 2, 1);
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const room = view({ items: [bed, lamp], standing: [stand(bed, 'floor', 0, 0), stand(lamp, 'floor', 5, 2)] });
    const moved = withMoves(room, new Map([['bed', { surface: 'floor' as const, x: 2.25, y: 1.5, turn: 1 as const }]]));
    expect(moved.standing).toEqual([{ itemId: 'bed', surface: 'floor', x: 2.25, y: 1.5, turn: 1, w: 1, h: 2 }, stand(lamp, 'floor', 5, 2)]);
    expect(room.standing[0]).toMatchObject({ x: 0, y: 0, turn: 0 }); // the room it was handed is left as it was
  });

  it('stands a piece from the row in the room, and is the room itself with nothing to show', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const room = view({ items: [lamp] });
    expect(withMoves(room, new Map())).toBe(room);
    expect(withMoves(room, new Map([['lamp', { surface: 'floor' as const, x: 3.5, y: 2, turn: 0 as const }]])).standing).toEqual([{ itemId: 'lamp', surface: 'floor', x: 3.5, y: 2, turn: 0, w: 1, h: 1 }]);
  });

  it('leaves out a move of a piece the room does not have, or a turn it cannot make', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20); // one drawing: it does not turn
    const room = view({ items: [lamp], standing: [stand(lamp, 'floor', 5, 2)] });
    expect(withMoves(room, new Map([['gone', { surface: 'floor' as const, x: 0, y: 0, turn: 0 as const }]])).standing).toEqual(room.standing);
    expect(withMoves(room, new Map([['lamp', { surface: 'floor' as const, x: 0, y: 0, turn: 1 as const }]])).standing).toEqual(room.standing);
  });
});


describe('the stamps on the short wall', () => {
  it('shows every stamp while there is a place for each', () => {
    expect(stampWall([1, 2, 3, 4, 5, 6, 7, 8], false)).toEqual({ shown: [1, 2, 3, 4, 5, 6, 7, 8], more: 0 });
    expect(stampWall([1, 2, 3, 4], true)).toEqual({ shown: [1, 2, 3, 4], more: 0 });
  });

  it('gives the last place to the rest, so none is out of reach', () => {
    expect(stampWall([1, 2, 3, 4, 5, 6, 7, 8, 9], false)).toEqual({ shown: [1, 2, 3, 4, 5, 6, 7], more: 2 });
    expect(stampWall([1, 2, 3, 4, 5], true)).toEqual({ shown: [1, 2, 3], more: 2 });
  });
});

describe('the camera', () => {
  const world = { w: 232, h: 176 };

  it('opens with the whole room on the screen, upright or sideways', () => {
    for (const screen of [{ w: 390, h: 844 }, { w: 1280, h: 800 }]) {
      const camera = fitCamera(screen, world);
      const margin = 12 * camera.k; // the empty edge round the room may hang off; the room may not
      expect(camera.k).toBeGreaterThan(1);
      expect(camera.x + margin).toBeGreaterThanOrEqual(0);
      expect(camera.y).toBeGreaterThanOrEqual(0);
      expect(camera.x + world.w * camera.k - margin).toBeLessThanOrEqual(screen.w);
      expect(camera.y + world.h * camera.k).toBeLessThanOrEqual(screen.h);
    }
  });

  it('zooms from far enough out to see a few floors to three times the opening view, and never loses the room', () => {
    const screen = { w: 390, h: 844 };
    const base = fitCamera(screen, world).k;
    expect(clampCamera({ k: base / 10, x: 0, y: 0 }, base, screen, world).k).toBeCloseTo(base * 0.6);
    expect(clampCamera({ k: base * 10, x: 0, y: 0 }, base, screen, world).k).toBeCloseTo(base * 3);
    const far = clampCamera({ k: base * 2, x: 99999, y: -99999 }, base, screen, world);
    expect(far.x).toBeLessThan(screen.w);
    expect(far.y + world.h * far.k).toBeGreaterThan(0);
  });

  it('steps back until the whole hall is on the screen, clear of the keys, and lets the board stay that far out', () => {
    const box = { x0: -300, y0: -200, x1: 520, y1: 420 };
    for (const screen of [{ w: 375, h: 667 }, { w: 390, h: 844 }, { w: 1440, h: 900 }]) {
      const far = wholeCamera(screen, box);
      expect(far.x + box.x0 * far.k).toBeGreaterThanOrEqual(-0.01);
      expect(far.x + box.x1 * far.k).toBeLessThanOrEqual(screen.w + 0.01);
      expect(far.y + box.y0 * far.k).toBeGreaterThanOrEqual(75.99); // under the top keys
      expect(far.y + box.y1 * far.k).toBeLessThanOrEqual(screen.h - 131.99); // over the bottom ones
      const base = fitCamera(screen, world).k;
      expect(clampCamera(far, base, screen, world, { up: 999, down: 999 }, Math.min(base * 0.6, far.k)).k).toBeCloseTo(far.k);
    }
  });

  it('can be dragged along the building as far as a friend lives, and no further', () => {
    const screen = { w: 390, h: 844 };
    const base = fitCamera(screen, world).k;
    const none = clampCamera({ k: base, x: 0, y: -99999 }, base, screen, world);
    const down = clampCamera({ k: base, x: 0, y: -99999 }, base, screen, world, { up: 0, down: 5 * STORY });
    expect(none.y - down.y).toBeCloseTo(5 * STORY * base); // five floors further down, to the lowest friend
    const up = clampCamera({ k: base, x: 0, y: 99999 }, base, screen, world, { up: 3 * STORY, down: 0 });
    expect(up.y - clampCamera({ k: base, x: 0, y: 99999 }, base, screen, world).y).toBeCloseTo(3 * STORY * base); // back up to your own room
  });

  it('comes to a room from the floor it was reached from, at most two floors away', () => {
    const just = { floor: 0, at: 1000 };
    expect(glideFrom(1, just, 1500)).toBe(1); // down one floor from your own room
    expect(glideFrom(7, just, 1500)).toBe(2); // a long way is not sat through
    expect(glideFrom(0, { floor: 3, at: 1000 }, 1500)).toBe(-2); // home again, from below
    expect(glideFrom(5, { floor: 3, at: 1000 }, 1500)).toBe(2); // from one friend to another
    expect(glideFrom(2, { floor: 2, at: 1000 }, 1500)).toBe(0);
  });

  it('opens a friend’s room from your own when it is the first room looked at, and your own where it is', () => {
    expect(glideFrom(1, null, 0)).toBe(1);
    expect(glideFrom(0, null, 0)).toBe(0);
    // A room left a while ago is not where this view comes from.
    expect(glideFrom(0, { floor: 3, at: 1000 }, 60_000)).toBe(0);
    expect(glideFrom(3, { floor: 3, at: 1000 }, 60_000)).toBe(2);
  });
});

describe('the building round the room', () => {
  const friend = (handle: string, floor: number, lit = false): rules.RoomNeighbor => ({ card: { handle }, floor, lit });
  const friends = [friend('ana', 1, true), friend('ben', 2), friend('cy', 5, true)];

  it('is a storey to a room: as high as the walls', () => {
    expect(STORY).toBe(48);
  });

  it('puts each friend one storey under the last from your own room, a floor each', () => {
    const { homes, count } = storeysBelow(0, friends, 4);
    expect([...homes].map(([storey, who]) => [storey, who.card.handle])).toEqual([[1, 'ana'], [2, 'ben'], [5, 'cy']]);
    expect(count).toBe(5); // down to the lowest friend, past the hall's own four storeys
  });

  it('keeps every friend on their own floor when the room in view is a friend’s', () => {
    // From ben's room on floor 2: ana is still one floor above it, cy still three floors below.
    expect([...floorsAbove(2, friends)].map(([floor, who]) => [floor, who.card.handle])).toEqual([[1, 'ana']]);
    expect([...storeysBelow(2, friends, 4).homes].map(([storey, who]) => [storey, who.card.handle])).toEqual([[3, 'cy']]);
    // The room in view is drawn itself, never as a window of the building.
    expect([...floorsAbove(2, friends).values(), ...storeysBelow(2, friends, 4).homes.values()].some((who) => who.card.handle === 'ben')).toBe(false);
  });

  it('has nobody over a room on the floor under your own, and nobody under the lowest', () => {
    expect(floorsAbove(1, friends).size).toBe(0);
    expect(storeysBelow(5, friends, 4).homes.size).toBe(0);
  });

  it('has as many storeys as the real hall, whatever floor the room in view is on, and never fewer', () => {
    expect(storeysBelow(0, [], 4).count).toBe(3);
    expect(storeysBelow(2, [], 9).count).toBe(6);
    expect(storeysBelow(12, [], 4).count).toBe(0);
    for (const floor of [0, 1, 2, 5]) expect(floor + storeysBelow(floor, friends, 4).count).toBe(5);
  });

  it('fits whole windows on a face, however deep the room is', () => {
    for (const width of [8 * 16, 5 * 16, 7 * 16]) {
      const across = windowsAcross(width);
      expect(across.length).toBeGreaterThanOrEqual(1);
      expect(across[0]).toBeGreaterThanOrEqual(0);
      expect(across[across.length - 1]! + 20).toBeLessThanOrEqual(width);
    }
    expect(windowsAcross(8 * 16)).toHaveLength(3);
  });
});

describe('looking under the loft', () => {
  const lofted = { loft: true, nook: false };
  const desk = item('desk', 'furniture', 2, 1);
  const lamp = item('lamp', 'furniture');
  const standing = [stand(desk, 'floor', 0, 2), stand(lamp, 'floor', 5, 2), stand(lamp, 'loft', 0, 0)];

  it('is done for the owner when the piece in hand stands under the deck', () => {
    expect(looksUnder({ layout: lofted, standing }, 'desk', null)).toBe(true);
    expect(looksUnder({ layout: lofted, standing: [stand(desk, 'floor', 1, 4)] }, 'desk', null)).toBe(true); // half under is under
  });

  it('is done when the tile tapped is under the deck', () => {
    expect(looksUnder({ layout: lofted, standing }, null, { surface: 'floor', x: 1, y: 3 })).toBe(true);
    expect(looksUnder({ layout: lofted, standing }, null, { surface: 'floor', x: 2, y: 3 })).toBe(false);
  });

  it('is not done for a piece out in the room, or one on the deck itself', () => {
    expect(looksUnder({ layout: lofted, standing: [stand(lamp, 'floor', 5, 2)] }, 'lamp', null)).toBe(false);
    expect(looksUnder({ layout: lofted, standing: [stand(lamp, 'loft', 0, 0)] }, 'lamp', null)).toBe(false);
  });

  it('is never done in a room with no loft', () => {
    expect(looksUnder({ layout: bare, standing }, 'desk', { surface: 'floor', x: 0, y: 0 })).toBe(false);
  });
});

describe('trying something from the shop', () => {
  const forSale = (it: rules.RoomItem, over: Partial<rules.ForSale> = {}): rules.ForSale => ({ id: it.id, kind: it.kind, name: it.name, rarity: it.rarity, art: it.art, w: it.w, h: it.h, price: 120, ...over });

  it('stands it in the room as it would be, turned as it was turned, and leaves the room it was handed alone', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const room = view({ items: [lamp], standing: [stand(lamp, 'floor', 5, 2)] });
    const tried = withTrial(room, { item: forSale(turning('bed', 2, 1)), spot: { surface: 'floor', x: 1.25, y: 0, turn: 1 } });
    expect(tried.standing).toEqual([stand(lamp, 'floor', 5, 2), { itemId: 'bed', surface: 'floor', x: 1.25, y: 0, turn: 1, w: 1, h: 2 }]);
    expect(tried.items.map((i) => i.id)).toEqual(['lamp', 'bed']);
    expect(room.standing).toHaveLength(1);
  });

  it('keeps a piece in hand where it was tried when the answer to buying it was lost', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const spot = { surface: 'floor', x: 1.25, y: 0, turn: 0 } as const;
    const trial = { item: forSale(lamp), spot };
    const theirs = view({ items: [lamp] });
    expect(trialState(view(), trial)).toBe('sale');
    expect(trialState(view(), { ...trial, buying: true })).toBe('sale');
    // The room says it was bought, and it stands nowhere: still in hand, and there once.
    expect(trialState(theirs, { ...trial, buying: true })).toBe('held');
    expect(withTrial(theirs, trial)).toMatchObject({ items: [lamp], standing: [{ itemId: 'lamp', x: 1.25, y: 0 }] });
    // Set down, or bought and since put away: a piece like the others.
    expect(trialState(view({ items: [lamp], standing: [stand(lamp, 'floor', 1.25, 0)] }), { ...trial, buying: true })).toBeNull();
    expect(trialState(theirs, { ...trial, buying: false })).toBeNull();
    // A paint has no place to keep: it is in the row with the rest of theirs.
    expect(trialState(theirs, { ...trial, spot: null, buying: true })).toBeNull();
  });

  it('paints the floor or the walls with one that is being tried', () => {
    const paint: art.PatternArt = { type: 'pattern', pattern: 'checker', colors: ['#111111', '#eeeeee'] };
    const floor = { ...forSale(item('tiles', 'floor')), art: paint };
    expect(withTrial(view(), { item: floor, spot: null })).toMatchObject({ floor: paint, wallpaper: null });
    expect(withTrial(view(), { item: { ...floor, kind: 'wallpaper' }, spot: null })).toMatchObject({ floor: null, wallpaper: paint });
  });

  it('opens with what the shop sent to be seen: tried, in hand, picked, or its row of paint', () => {
    const lamp = turning('lamp', 1, 1);
    const sale = { ...forSale(lamp), price: 60 };
    const fromShop = arriving(view(), [sale], 'lamp');
    expect(fromShop.trial?.item.price).toBe(60);
    expect(fromShop.trial?.spot).toMatchObject({ surface: 'floor', turn: 0 });
    // Still the shop's until it is bought: nothing about the link says it was.
    expect(trialState(view(), fromShop.trial!)).toBe('sale');

    // Theirs and not standing yet: in hand until it is locked, so a link never moves a piece by itself.
    const theirs = view({ items: [lamp] });
    expect(trialState(theirs, arriving(theirs, [], 'lamp').trial!)).toBe('held');

    expect(arriving(view({ items: [lamp], standing: [stand(lamp, 'floor', 1, 1)] }), [], 'lamp')).toEqual({ pick: 'lamp' });
    const floor = { ...item('tiles', 'floor'), art: { type: 'pattern', pattern: 'checker', colors: ['#111111', '#eeeeee'] } as art.PatternArt };
    expect(arriving(view(), [forSale(floor)], 'tiles')).toMatchObject({ open: 'paint', trial: { spot: null } });
    expect(arriving(view({ items: [floor] }), [], 'tiles')).toEqual({ open: 'paint' });
  });

  it('opens the pieces for something it does not know, and says so when there is no room', () => {
    expect(arriving(view(), [], 'a-made-up-thing')).toEqual({ open: 'pieces' });
    const floor = rules_.gridOf('floor', bare);
    const rug = item('rug', 'furniture', floor.w, floor.h);
    const bed = item('bed', 'furniture', 2, 1);
    expect(arriving(view({ items: [rug, bed], standing: [stand(rug, 'floor', 0, 0)] }), [], 'bed')).toEqual({ note: 'No room for it. Put a piece away first.' });
  });

  it('says what buying it leaves, or how far off it is', () => {
    expect(trialLine({ price: 120 }, 1500, false)).toBe('');
    expect(trialLine({ price: 120 }, 1500, true)).toBe('You have 1,500. After, 1,380.');
    expect(trialLine({ price: 120 }, 100, false)).toBe('You need 20 more tickets.');
    expect(trialLine({ price: 101 }, 100, true)).toBe('You need 1 more ticket.');
  });

  it('says how many are left, or when it leaves, only when that is so', () => {
    expect(trialLine({ price: 10, left: 3 }, 50, false)).toBe('3 left');
    expect(trialLine({ price: 10, until: '2027-02-16T10:00:00.000Z' }, 50, false)).toBe('In the shop until Feb 16, 2027');
    expect(trialLine({ price: 10, left: 3 }, 50, true)).toBe('You have 50. After, 40.');
  });
});

describe('where the owner stands', () => {
  it('is the front row, near the middle, and steps aside for furniture', () => {
    expect(standingTile({ layout: bare, standing: [] })).toEqual({ x: 3, y: 4 });
    const rug = item('rug', 'furniture', 2, 1);
    expect(standingTile({ layout: bare, standing: [stand(rug, 'floor', 3, 4)] })).toEqual({ x: 2, y: 4 });
  });

  it('is nowhere in a packed room', () => {
    const wide = Array.from({ length: 5 }, (_, y) => stand(item(`row${y}`, 'furniture', 8, 1), 'floor', 0, y));
    expect(standingTile({ layout: bare, standing: wide })).toBeNull();
  });
});

describe('moves waiting to be sent', () => {
  const move = (itemId: string, x: number): Move => ({ itemId, spot: { surface: 'floor', x, y: 0, turn: 0 } });

  it('are sent in the order they were made, so a piece can go where another has just left', () => {
    // A to 1, B to where A was, A on to where B was: A cannot go there before B has gone.
    const line = [move('a', 1), move('b', 0), move('a', 2)].reduce<Move[]>(lineUp, []);
    expect(line).toEqual([move('a', 1), move('b', 0), move('a', 2)]);
  });

  it('cut a run of moves of one piece to its last', () => {
    expect([move('a', 1), move('a', 1.25), move('a', 1.5)].reduce<Move[]>(lineUp, [])).toEqual([move('a', 1.5)]);
    expect([move('b', 3), move('a', 1), move('a', 1.25)].reduce<Move[]>(lineUp, [])).toEqual([move('b', 3), move('a', 1.25)]);
  });
});
