// apps/web — what the room page works out for itself (docs/ROOM.md §2, §12). The rules are the
// server's; these check the page reads them the same way.
import { describe, expect, it } from 'vitest';
import type { art, room as rules } from '@quad/core';
import { historyLine, promptLine, trayOf } from './room';
import { STORY, floorsAbove, storeysBelow, windowsAcross } from './room-outside';
import { clampCamera, drawnAt, fitCamera, glideFrom, looksUnder, openSpots, project, stampWall, standingTile, worldOf } from './room-scene';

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
const stand = (it: rules.RoomItem, surface: rules.Surface, x: number, y: number): rules.Standing => ({ itemId: it.id, surface, x, y, w: it.w, h: it.h });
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

describe('the line under the room', () => {
  const lamp = item('lamp', 'furniture');
  const pin = item('pin', 'collectible');

  it('says where a carried piece goes', () => {
    expect(promptLine(view(), lamp, false)).toBe('Tap a lit tile.');
    expect(promptLine(view(), pin, false)).toBe('Tap the corkboard.');
  });

  it('asks a visitor for a stamp once', () => {
    expect(promptLine(view({ mine: false, myStamp: null }), null, false)).toBe('Leave a stamp.');
    expect(promptLine(view({ mine: false, myStamp: 'star' }), null, false)).toBe('You stamped this room.');
    // Staff looking into a room they were not let into are not asked for one.
    expect(promptLine({ ...view({ mine: false }), own: undefined } as rules.RoomView, null, false)).toBe('Looking in as staff.');
  });

  it('says when a kept room is from, and asks nothing of it', () => {
    expect(promptLine(view({ mine: false, myStamp: null, keptOn: '2027-05-03' }), null, false)).toBe('As it stood on May 3, 2027.');
  });

  it('tells the owner a party favor has just arrived, once', () => {
    const own = { ...view().own!, party: { name: 'Snow Day', until: '2027-02-14', favor: { id: 'fur_party_snowman', name: 'Indoor Snowman', given: true } } };
    expect(promptLine(view({ own }), null, false)).toBe('Snow Day favor: Indoor Snowman. It is in your pieces.');
    expect(promptLine(view({ own: { ...own, party: { ...own.party, favor: { ...own.party.favor, given: false } } } }), null, false)).not.toContain('favor');
  });

  it('reads a party favor as the party it came from', () => {
    expect(historyLine({ got: '2027-02-12', how: 'party', from: { name: 'Snow Day', place: '' } })).toBe('Feb 12, 2027 · Snow Day favor');
  });

  it('points the owner at the tray while it holds something', () => {
    expect(promptLine(view({ items: [lamp] }), null, true)).toBe('Place your first piece.');
    expect(promptLine(view({ items: [lamp] }), null, false)).toBe('Tap a tile to place something.');
    expect(promptLine(view({ items: [lamp], standing: [stand(lamp, 'floor', 0, 0)] }), null, false)).toBe('Tap anything to see where it came from.');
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

  it('draws what is nearer the front over what is behind, and a rug under everything', () => {
    const lamp = item('lamp', 'furniture', 1, 1, 20);
    const rug = item('rug', 'furniture', 2, 2, 2);
    const back = drawnAt(stand(lamp, 'floor', 3, 0), lamp);
    const front = drawnAt(stand(lamp, 'floor', 3, 4), lamp);
    const side = drawnAt(stand(lamp, 'floor', 7, 0), lamp);
    expect(front.z).toBeGreaterThan(back.z);
    expect(front.z).toBe(side.z); // the same distance from the corner
    expect(drawnAt(stand(rug, 'floor', 5, 3), rug).z).toBeLessThan(back.z);
  });

  it('lifts a loft piece onto the deck, over everything under it', () => {
    const bed = item('bed', 'furniture', 2, 1);
    const below = drawnAt(stand(bed, 'floor', 0, 0), bed);
    const lofted = drawnAt(stand(bed, 'loft', 0, 0), bed);
    expect(lofted.left).toBe(below.left);
    expect(lofted.top).toBe(below.top - 32);
    expect(lofted.z).toBeGreaterThan(drawnAt(stand(bed, 'floor', 0, 4), bed).z);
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
    const { homes, count } = storeysBelow(0, friends);
    expect([...homes].map(([storey, who]) => [storey, who.card.handle])).toEqual([[1, 'ana'], [2, 'ben'], [5, 'cy']]);
    expect(count).toBeGreaterThan(5); // the building goes on down past the last friend
  });

  it('keeps every friend on their own floor when the room in view is a friend’s', () => {
    // From ben's room on floor 2: ana is still one floor above it, cy still three floors below.
    expect([...floorsAbove(2, friends)].map(([floor, who]) => [floor, who.card.handle])).toEqual([[1, 'ana']]);
    expect([...storeysBelow(2, friends).homes].map(([storey, who]) => [storey, who.card.handle])).toEqual([[3, 'cy']]);
    // The room in view is drawn itself, never as a window of the building.
    expect([...floorsAbove(2, friends).values(), ...storeysBelow(2, friends).homes.values()].some((who) => who.card.handle === 'ben')).toBe(false);
  });

  it('has nobody over a room on the floor under your own, and nobody under the lowest', () => {
    expect(floorsAbove(1, friends).size).toBe(0);
    expect(storeysBelow(5, friends).homes.size).toBe(0);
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

describe('where a carried piece can go', () => {
  const bed = item('bed', 'furniture', 2, 1);
  const lamp = item('lamp', 'furniture');

  it('lights every free floor tile, and none the piece would hang off or share', () => {
    const spots = openSpots({ layout: bare, standing: [stand(lamp, 'floor', 4, 0)] }, bed);
    expect(spots.every((s) => s.surface === 'floor')).toBe(true);
    expect(openSpots({ layout: bare, standing: [] }, item('rug', 'furniture', 2, 2)).some((s) => s.y === 4)).toBe(false);
    expect(spots.some((s) => s.x === 7)).toBe(false);
    expect(spots.some((s) => s.y === 0 && (s.x === 3 || s.x === 4))).toBe(false);
    expect(spots).toContainEqual({ surface: 'floor', x: 0, y: 0 });
  });

  it('lets a piece be set back down where it stands', () => {
    const spots = openSpots({ layout: bare, standing: [stand(bed, 'floor', 2, 1)] }, bed);
    expect(spots).toContainEqual({ surface: 'floor', x: 2, y: 1 });
  });

  it('opens the loft only when the room has one, and never lights the corkboard as tiles', () => {
    expect(openSpots({ layout: bare, standing: [] }, lamp).some((s) => s.surface === 'loft')).toBe(false);
    expect(openSpots({ layout: { loft: true, nook: false }, standing: [] }, lamp).filter((s) => s.surface === 'loft')).toHaveLength(10);
    expect(openSpots({ layout: bare, standing: [] }, item('pin', 'collectible'))).toEqual([]);
  });

  it('keeps a wall piece off the window and the corkboard', () => {
    const spots = openSpots({ layout: bare, standing: [] }, item('poster', 'wall'));
    expect(spots).not.toContainEqual({ surface: 'wall', x: 5, y: 0 });
    expect(spots).not.toContainEqual({ surface: 'wall', x: 1, y: 1 });
    expect(spots).toContainEqual({ surface: 'wall', x: 3, y: 0 });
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
