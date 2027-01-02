// The iPhone app keeps, reads and draws a room by itself (docs/IOS.md §1g). This works the same things out
// with the page's own functions and writes them to Checks/room.json: where pieces may stand and land, what
// is in front of what, every window there can be, where the view rests, and what the page says about a
// room. CI replays every one of them in Swift (apps/ios/Checks/RoomReplay.swift). After changing a rule of the room or
// its drawing, run `npx vitest run src/platform/native-room.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { room as rules, type art } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { arriving, historyLine, landing, lineUp, roomLine, trayOf, trialLine, trialState, withMoves, withTrial, type Move, type Placed } from './room';
import { corkArt, windowArt, type Outlook } from './room-fixed';
import { STAMP_INK, growLine, weekLine } from './room-keys';
import { PLACES, doorsAt, type PlaceId, type Switches } from './room-doors';
import { HOUR, beamOf, panes } from './room-light';
import { floorsAbove, storeysBelow, windowsAcross } from './room-outside';
import { saysOf } from './room-places';
import { clampCamera, drawnAt, fitCamera, floorShift, glideFrom, layersOf, looksUnder, slideTo, stampWall, standingTile, standingTiles, wallShift, wholeCamera, worldOf } from './room-scene';

const LAYOUTS: readonly rules.Layout[] = [{ loft: false, nook: false }, { loft: true, nook: false }, { loft: false, nook: true }, { loft: true, nook: true }];
const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;
const HOURS = ['dawn', 'day', 'dusk', 'night'] as const;
const WEATHERS = [undefined, 'clear', 'cloud', 'rain', 'snow'] as const;

/** The same rooms every run. */
function dice(seed: number): (n: number) => number {
  let at = seed;
  return (n) => {
    at = (Math.imul(at, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((at / 0x80000000) * n);
  };
}

// ---- Pieces ------------------------------------------------------------------------------------------

const SHADES = ['#8a5a34', '#c98f55', '#5a3820', '#f0c98a'];
/** A piece `up` cells tall over its tiles, shaded so no two sides are one; a small one is drawn twice as fine as the room. */
const sideOf = (w: number, h: number, up: number, shade: number): art.PixelView => {
  const fine = w * h === 1 ? 2 : 1;
  const wide = (w + h) * 16 * fine;
  const rows = Array.from({ length: ((w + h) * 8 + up) * fine }, (_, y) => Array.from({ length: wide }, (__, x) => ((x + y) % 7 === 0 ? '.' : String((x * 3 + y + shade) % 4))).join(''));
  return { palette: SHADES, rows, foot: [w, h] };
};
const furniture = (w: number, h: number, up: number, turns: boolean): art.PixelArt => ({
  type: 'pixels',
  ...(w * h === 1 ? { fine: 2 as const } : {}),
  ...sideOf(w, h, up, 0),
  shadow: { at: [4, up], rows: ['0000', '.000', '..00'] },
  ...(turns ? { turns: [sideOf(h, w, up, 1), sideOf(w, h, up, 2), sideOf(h, w, up, 3)] as const } : { light: { at: [16, 6], reach: 40, color: '#ffcd55' } }),
});
const flat = (w: number, h: number): art.PixelArt => ({ type: 'pixels', palette: SHADES, rows: Array.from({ length: h * 16 }, (_, y) => Array.from({ length: w * 16 }, (__, x) => String((x + y * 2) % 4)).join('')) });

const make = (id: string, kind: art.ItemKind, picture: art.ItemArt, more: Partial<rules.RoomItem> = {}): rules.RoomItem => {
  const size = rules.pieceAt({ kind, art: picture });
  return { id, kind, name: `The ${id}`, rarity: 'common', art: picture, w: size?.w ?? 1, h: size?.h ?? 1, ...more };
};
const PIECES: readonly rules.RoomItem[] = [
  make('bed', 'furniture', furniture(2, 1, 12, true), { got: '2027-01-19', how: 'starter' }),
  make('desk', 'furniture', furniture(2, 1, 18, true), { got: '2027-02-03', how: 'purchase' }),
  make('lamp', 'furniture', furniture(1, 1, 24, false), { got: '2027-02-14', how: 'drop', from: { name: 'Late Slice', place: 'Easton Ave' } }),
  make('rug', 'furniture', furniture(3, 2, 0, false), { got: '2027-02-12', how: 'party', from: { name: 'Snow Day', place: '' } }),
  make('chair', 'furniture', furniture(1, 1, 10, true), { got: '2026-12-05', how: 'reward' }),
  make('couch', 'furniture', furniture(3, 1, 12, true), { got: '2027-03-01', how: 'grant' }),
  make('poster', 'wall', flat(1, 1), { got: '2027-01-02', how: 'purchase' }),
  make('flag', 'wall', flat(2, 1), { got: '2027-01-02', how: 'creator' }),
  make('pin', 'collectible', flat(1, 1), { got: '2027-10-31', how: 'drop', from: { name: 'The Fry', place: 'Livi' } }),
  make('medal', 'collectible', flat(1, 1)),
  make('planks', 'floor', { type: 'pattern', pattern: 'stripes', colors: ['#c08050', '#a06030'] }),
  make('dots', 'wallpaper', { type: 'pattern', pattern: 'dots', colors: ['#33408c', '#f7f4ea'] }),
];
const SALE: readonly rules.ForSale[] = [
  { ...make('fridge', 'furniture', furniture(1, 1, 26, true)), price: 1250 },
  { ...make('shelf', 'furniture', furniture(2, 1, 20, true)), price: 0 },
  { ...make('clock', 'wall', flat(1, 1)), price: 80, left: 3 },
  { ...make('checker', 'floor', { type: 'pattern', pattern: 'checker', colors: ['#ffffff', '#111111'] }), price: 401, until: '2027-02-14T04:59:59.000Z' },
];
const byId = new Map(PIECES.map((p) => [p.id, p]));

function furnish(layout: rules.Layout, roll: (n: number) => number, many: number): rules.Standing[] {
  const standing: rules.Standing[] = [];
  for (const item of PIECES.slice(0, 10)) {
    if (roll(10) >= many) continue;
    const turn = (rules.pieceAt(item, 1) ? roll(4) : 0) as rules.Turn;
    const piece = rules.pieceAt(item, turn);
    if (!piece) continue;
    const surface: rules.Surface = item.kind === 'wall' ? 'wall' : item.kind === 'collectible' ? 'board' : layout.loft && roll(3) === 0 ? 'loft' : 'floor';
    const grid = rules.gridOf(surface, layout);
    for (let tries = 0; tries < 40; tries++) {
      const fine = surface === 'board' ? 1 : rules.STEPS;
      const spot = { surface, x: roll(grid.w * fine) / fine, y: roll(grid.h * fine) / fine, turn };
      if (rules.spotProblem(layout, standing, piece, spot) !== null) continue;
      standing.push({ itemId: item.id, surface, x: spot.x, y: spot.y, turn, w: piece.w, h: piece.h });
      break;
    }
  }
  return standing;
}

/** Rooms with something in them, and what the page works out for one asked-for piece in each. */
function rooms(): object[] {
  const roll = dice(41);
  return Array.from({ length: 120 }, (_, n) => {
    const layout = LAYOUTS[n % 4]!;
    const standing = furnish(layout, roll, 3 + (n % 8));
    const flatOnes = new Set(standing.filter((s) => (s.surface === 'floor' || s.surface === 'loft') && drawnAt(s, byId.get(s.itemId)!).flat).map((s) => s.itemId));
    const me = standingTile({ layout, standing });
    const layers = layersOf(layout, standing, flatOnes, me);
    // The owner's own room with the laptop on the floor, and a room that is shared.
    const [alone, two, four] = [1, 2, 4].map((n) => standingTiles({ layout, standing }, n)) as [readonly { x: number; y: number }[], readonly { x: number; y: number }[], readonly { x: number; y: number }[]];
    const beside = layersOf(layout, standing, flatOnes, null, two);
    const ground: [string, number][] = [
      ...standing.filter((s) => s.surface === 'floor' && !flatOnes.has(s.itemId)).map((s): [string, number] => [s.itemId, layers.pieces.get(s.itemId)!]),
      ...(me ? [['me', layers.me] as [string, number]] : []),
      ...(layout.loft ? [['loft', layers.loft] as [string, number], ...layers.posts.map((at, i): [string, number] => [`post${i}`, at])] : []),
    ];
    const names = (list: [string, number][]): string[] => list.sort((a, b) => a[1] - b[1]).map(([id]) => id);
    // Something not in the room yet, asked for on a tile; and something in it, slid, turned and lifted.
    const item = PIECES[roll(10)]!;
    const others = standing.filter((s) => s.itemId !== item.id);
    const tile = roll(3) === 0 ? null : { surface: 'floor' as const, x: roll(rules.COLS), y: roll(rules.floorRows(layout)) };
    const turn = roll(4) as rules.Turn;
    const piece = rules.pieceAt(item, turn);
    const surface = (['floor', 'loft', 'wall', 'board'] as const)[roll(4)]!;
    const want = { surface, x: roll(44) / 4 - 1, y: roll(40) / 4 - 1, turn };
    const held = standing.find((s) => s.surface !== 'board') ?? null;
    const by = { x: roll(160) / 16 - 5, y: roll(160) / 16 - 5 };
    return {
      layout,
      standing,
      boxes: standing.filter((s) => s.surface === 'floor' || s.surface === 'loft').map((s) => ({ id: s.itemId, ...drawnAt(s, byId.get(s.itemId)!) })),
      me,
      ground: names(ground),
      places: [alone, two, four],
      beside: names([...ground.filter(([id]) => id !== 'me').map(([id]): [string, number] => [id, id === 'loft' ? beside.loft : id.startsWith('post') ? beside.posts[Number(id.slice(4))]! : beside.pieces.get(id)!]), ...two.map((_, i): [string, number] => [['me', 'laptop'][i]!, beside.more[i]!])]),
      up: names(standing.filter((s) => s.surface === 'loft' && !flatOnes.has(s.itemId)).map((s) => [s.itemId, layers.pieces.get(s.itemId)!])),
      item: item.id,
      tile: tile && { x: tile.x, y: tile.y },
      lands: landing({ layout, standing }, item, tile),
      want,
      problem: piece ? (rules.spotProblem(layout, others, piece, want) ?? 'none') : 'cannot turn',
      nearest: piece ? rules.nearestFit(layout, others, piece, want) : null,
      far: piece ? rules.nearestFit(layout, others, piece, want, 8) : null,
      held: held && { id: held.itemId, by, ...slideTo({ layout, standing }, held, by) },
      under: [looksUnder({ layout, standing }, held?.itemId ?? null, null), looksUnder({ layout, standing }, null, tile)],
    };
  });
}

// ---- The window --------------------------------------------------------------------------------------

/** FNV-1a over a drawing's size and colors, worked out the same way in Swift. */
function sum(picture: art.PixelArt): number {
  let h = 0x811c9dc5;
  const take = (byte: number): void => void (h = Math.imul(h ^ byte, 0x01000193) >>> 0);
  const letters = '0123456789abcdefghijklmnopqrstuvwxyz';
  take(picture.rows[0]!.length);
  take(picture.rows.length);
  for (const row of picture.rows) {
    for (const mark of row) {
      const color = mark === '.' ? null : parseInt(picture.palette[letters.indexOf(mark)]!.slice(1), 16);
      for (const byte of [color === null ? 0 : 1, (color ?? 0) >> 16, ((color ?? 0) >> 8) & 255, (color ?? 0) & 255]) take(byte);
    }
  }
  return h;
}

const outlooks = (): object[] =>
  SEASONS.flatMap((season) => HOURS.flatMap((light) => WEATHERS.flatMap((weather) => [false, true].flatMap((white) => [false, true].map((moon) => {
    const look: Outlook = { season, light, ...(weather ? { weather } : {}), white, moon };
    const sky: rules.Sky = { season, light, ...(weather ? { weather } : {}), ...(moon ? { moon: { at: 0.5, phase: 0.5 } } : {}) };
    return { season, light, weather: weather ?? null, white, moon, sum: sum(windowArt(look)), beam: beamOf(sky) };
  })))));

// ---- The view ----------------------------------------------------------------------------------------

function views(): object[] {
  const roll = dice(7);
  const screens = [{ w: 402, h: 874 }, { w: 375, h: 667 }, { w: 440, h: 956 }, { w: 1024, h: 768 }];
  return screens.flatMap((screen) => LAYOUTS.map((layout, n) => {
    const world = worldOf(layout);
    const reach = { up: n * 48 + 84, down: (6 - n) * 48 };
    const whole = { x0: -60 - n * 20, y0: -200 - n * 48, x1: 330 + n * 10, y1: 520 };
    const base = fitCamera(screen, world);
    const away = wholeCamera(screen, whole);
    const least = Math.min(base.k * 0.6, away.k);
    return {
      screen, layout, reach, whole,
      home: base,
      away,
      clamped: Array.from({ length: 6 }, () => {
        const camera = { k: roll(1000) / 100, x: roll(4000) - 2000, y: roll(6000) - 3000 };
        return { camera, to: clampCamera(camera, base.k, screen, world, reach, least) };
      }),
    };
  }));
}

// ---- The words ---------------------------------------------------------------------------------------

const SKY: rules.Sky = { season: 'winter', light: 'dusk', weather: 'snow', white: true };
const card = (handle: string): rules.RoomView['owner'] => ({ handle }) as rules.RoomView['owner'];
const OWN: NonNullable<rules.RoomView['own']> = {
  entry: 'friends', hall: null, hallSeenBy: 'me', floorId: 'planks', wallpaperId: null, loan: null, next: { expansion: 'loft', amount: 900 }, visitors: [{ card: card('sam'), day: '2027-02-01' }],
  neighbors: [{ card: card('sam'), floor: 2, lit: true }, { card: card('jo'), floor: 5, lit: false }], weekly: true, week: { card: card('jo'), mine: false }, kept: [{ term: 'fall-2026', name: 'Fall 2026', day: '2026-12-22' }],
  doors: { whatsOn: true, home: false, requests: 3 },
};
const base: rules.RoomView = { owner: card('mira'), mine: true, term: 'Spring 2027', layout: { loft: true, nook: false }, sky: SKY, floor: null, wallpaper: null, standing: [], items: PIECES, stamps: [], own: OWN };

/** Whole answers as the server sends them, with the lines the page puts over the keys. */
function answers(): object[] {
  const roll = dice(3);
  const standing = furnish(base.layout, roll, 5);
  const visit: rules.RoomView = {
    owner: card('sam'), instagram: 'sam.rooms', mine: false, term: 'Spring 2027', layout: { loft: false, nook: true }, sky: SKY, floor: PIECES[10]!.art as art.PatternArt, wallpaper: null,
    standing: furnish({ loft: false, nook: true }, roll, 6), items: PIECES, stamps: [{ stamp: 'star', day: '2027-01-30', by: card('jo') }], myStamp: null,
    building: { floor: 2, me: card('mira'), home: { layout: base.layout, floor: null, wallpaper: PIECES[11]!.art as art.PatternArt, standing, items: PIECES }, neighbors: OWN.neighbors },
  };
  const party = { name: 'Snow Day', until: '2027-02-14', favor: { id: 'snowman', name: 'Indoor Snowman', given: true } };
  const all: readonly [string, rules.RoomView, boolean][] = [
    ['your own', { ...base, standing }, false],
    ['your own, new', base, true],
    ['your own, on a party', { ...base, standing, own: { ...OWN, party, loan: { expansion: 'loft', amount: 900, paid: 125 }, next: null } }, false],
    ['a friend, not stamped', visit, false],
    ['a friend, stamped', { ...visit, myStamp: 'crown' }, false],
    ['a room staff look into', Object.fromEntries(Object.entries(visit).filter(([key]) => key !== 'myStamp')), false],
    ['a kept room', { ...visit, keptOn: '2026-12-22' }, false],
  ];
  return all.map(([name, view, first]) => ({
    name,
    answer: view,
    line: roomLine(view, first),
    first,
    tray: trayOf(view).map((i) => i.id),
    grow: view.own ? growLine(view.own) : null,
    stamp: view.myStamp === undefined ? 'unasked' : (view.myStamp ?? 'none'),
  }));
}

/** What is made of a room by moves, by something tried in it and by a link from the shop. */
function changes(): object {
  const roll = dice(19);
  const view = { ...base, standing: furnish(base.layout, roll, 5) };
  const moves: [string, Placed][] = [['bed', { surface: 'floor', x: 4.25, y: 2, turn: 1 }], ['chair', { surface: 'loft', x: 0, y: 1, turn: 2 }], ['nobody', { surface: 'floor', x: 0, y: 0, turn: 0 }]];
  const trials = SALE.map((item) => ({ item, spot: landing(view, item, null) })).map(({ item, spot }) => ({ item, spot: item.art.type === 'pattern' ? null : spot && { ...spot, turn: 0 as const } }));
  const queue: Move[] = [['bed', 1], ['bed', 2], ['lamp', 1], ['bed', 3], ['bed', 4]].map(([itemId, x]) => ({ itemId: itemId as string, spot: { surface: 'floor', x: x as number, y: 0, turn: 0 } }));
  return {
    view,
    sale: SALE,
    moves: { by: moves.map(([id, spot]) => ({ id, spot })), standing: withMoves(view, new Map(moves)).standing },
    trials: trials.map((t) => {
      const made = withTrial(view, t);
      return {
        id: t.item.id, spot: t.spot, standing: made.standing, floor: made.floor,
        states: [trialState(view, t), trialState({ ...view, items: [...view.items, t.item] }, t), trialState({ ...view, items: [...view.items, t.item] }, { ...t, buying: true })],
        lines: [0, 79, 80, 400, 1249, 1250, 5000].map((tickets) => ({ tickets, sure: trialLine(t.item, tickets, true), not: trialLine(t.item, tickets, false) })),
      };
    }),
    arrivals: [...PIECES, ...SALE, { id: 'gone' }].map(({ id }) => {
      const at = arriving(view, SALE, id);
      return { id, pick: at.pick ?? null, open: at.open ?? null, note: at.note ?? null, trying: at.trial?.item.id ?? null, spot: at.trial?.spot ?? null, buying: at.trial?.buying ?? false };
    }),
    crowded: arriving({ ...view, standing: [{ itemId: 'x', surface: 'floor', x: 0, y: 0, turn: 0, w: 8, h: 5 }, { itemId: 'y', surface: 'loft', x: 0, y: 0, turn: 0, w: 2, h: 5 }] }, SALE, 'fridge').note,
    queue: { made: queue.map((m) => ({ id: m.itemId, spot: m.spot })), sent: queue.reduce<Move[]>((waiting, next) => lineUp(waiting, next), []).map((m) => ({ id: m.itemId, spot: m.spot })) },
  };
}

/** What the things in the owner's room say, for every switch and count, and where the street's two doors are. */
const things = (): object[] =>
  [{}, { whatsOn: true }, { home: true }, { whatsOn: true, home: true }].flatMap((on: Switches) =>
    [{ mail: 0, requests: 0 }, { mail: 1, requests: 1 }, { mail: 120, requests: 2 }].map((waiting) => ({
      on: Object.keys(on), waiting,
      says: Object.fromEntries((Object.keys(PLACES) as PlaceId[]).map((place) => [place, saysOf(place, doorsAt(place, on), waiting)])),
    })),
  );

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), 'utf8');
const lines = (value: object): string => `{\n${Object.entries(value).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) && typeof part[0] === 'object' ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;

describe('the room in the iPhone app', () => {
  it('is replayed in CI, not only compiled', () => {
    expect(read('.github/workflows/ci.yml')).toContain('swiftc -O apps/ios/Afterclass/Rules/*.swift apps/ios/Checks/*.swift -o "$RUNNER_TEMP/shell-checks"');
    expect(read('apps/ios/Checks/main.swift')).toMatch(/^await roomChecks\(\)$/m);
    expect(read('apps/ios/Checks/RoomReplay.swift')).toContain('RoomTold.read("apps/ios/Checks/room.json")');
  });

  it('is what every link to a room opens, a friend’s included, with the tab bar out of its way', () => {
    const screens = read('apps/ios/Afterclass/Screens.swift');
    expect(screens).toContain('case .room: .swift\n');
    expect(screens).toContain('case .room: RoomScreen()\n');
    expect(screens).toMatch(/static let named: \[String\] = \[[^\]]*"\/room"/);
    expect(screens).toContain('if let name = Room.visited(page.path) { RoomScreen(handle: name)');
    const tabs = read('apps/ios/Afterclass/Rules/MainTab.swift');
    expect(tabs).toMatch(/static let whole: Set<String> = \[[^\]]*"\/room"/);
    expect(tabs).toContain('static func fills(_ path: String) -> Bool { whole.contains(path) || Room.visited(path) != nil }');
    expect(read('apps/ios/Afterclass/Router.swift')).toContain('MainTab.bare(tab, top: trails[tab]?.last, drawn: drawn(tab), asked: bared[tab] ?? [])');
  });

  // The bus that brings a player there waits for this; without it, it stands over the room for five seconds (docs/IOS.md §1d).
  it('says it is there: its first picture, and every shut door', () => {
    const screen = read('apps/ios/Afterclass/RoomScreen.swift');
    expect(screen).toContain('if handle == nil { router.arrived(.room) }');
    expect(screen).toContain('ready: { up = true; there() }');
    expect(screen).toContain('Knock(handle: handle, leave: leave).onAppear(perform: there)');
    expect(screen).toContain('door.onAppear(perform: there)');
    // No signal before the session was read: the third door, and there is no fourth.
    expect(screen.match(/onAppear\(perform: there\)/g)).toHaveLength(3);
    expect(screen.match(/(?<!-> )\bDoor\(title|\bDoor\(\n/g)).toHaveLength(6);
  });

  // What counts as the same picture is checked in Swift (RoomHandling.swift); this holds the board to asking.
  it('is not painted again for the sun or the moon', () => {
    const board = read('apps/ios/Afterclass/RoomBoard.swift');
    const asks = board.indexOf('if shown?.painted(as: shot) == true {');
    expect(asks).toBeGreaterThan(-1);
    expect(asks).toBeLessThan(board.indexOf('await painter.paint('));
  });

  // Jan 2, 2027: a piece moved while the glints were painted stayed where it was until the next change.
  it('looks again for a newer room once the glints are painted', () => {
    const board = read('apps/ios/Afterclass/RoomBoard.swift');
    expect(board).toMatch(/repeat \{\s+while let shot = wanted, shot != shown \{[\s\S]+?await glint\(\)\s+\} while wanted != shown/);
  });

  // Jan 2, 2027, seen in GitHub's pictures of the app: the keys over the laptop stood two to a row with the third row cut off, and What's here opened with a gap over its name.
  it('gives the keys of a thing the whole width of the strip, and a sheet no more height than it fills', () => {
    const keys = read('apps/ios/Afterclass/RoomKeys.swift');
    expect(keys).toMatch(/let rows = Rows \{ content \}[^\n]*\n\s+return AtMost\(height: 196\) \{/);
    expect(keys).toMatch(/AtMost\(height: 620\) \{\s+VStack\(spacing: 12\) \{\s+HStack \{\s+Text\("What's here"\)/);
    expect(keys).not.toMatch(/\.frame\(maxHeight: \d+\)/);
  });

  it('opens the rest of the app from its own things, and from the street', () => {
    const board = read('apps/ios/Afterclass/RoomBoard.swift');
    // Each one is found by looking: a line of light in its turn, and none with less motion asked for.
    expect(board).toContain('still ? [] : await painter.glints(');
    expect(board).toContain('if let door = street(point) {');
    expect(board).toContain('Room.says(place, play.on, play.waits)');
    const keys = read('apps/ios/Afterclass/RoomKeys.swift');
    expect(keys).toContain('if play.opens { small("list", "What\'s here", on: play.row == .here) { play.toggle(.here) } }');
    expect(keys).toContain('ForEach(Door.at(place, play.on)) { door in DoorKey(');
    // The same look on both: every place the site's strip has is drawn from the same list.
    expect(read('apps/ios/Afterclass/RoomScreen.swift')).toContain('open: router.open, ready:');
  });

  it('is held to the page’s own rules, places, windows, views and words', async () => {
    const far = dice(11);
    const neighbors = Array.from({ length: 6 }, (_, i) => ({ card: card(`friend_${i}`), floor: 1 + i * 2, lit: i % 2 === 0 }));
    const checks = {
      sizes: { cols: rules.COLS, rows: rules.FLOOR_ROWS, wall: rules.WALL_ROWS, tile: rules.TILE, steps: rules.STEPS, slots: rules.BOARD_SLOTS, floors: rules.FLOORS, window: rules.WINDOW, board: rules.BOARD, loft: rules.LOFT },
      pieces: PIECES,
      rooms: rooms(),
      cork: sum(corkArt()),
      windows: outlooks(),
      hours: HOURS.map((light) => ({ light, ...HOUR[light] })),
      panes: [5, 7].map((rows) => ({ rows, panes: panes(rows) })),
      stamps: { ids: rules.STAMPS, inks: STAMP_INK, walls: [0, 1, 4, 5, 8, 9, 30].flatMap((n) => [false, true].map((loft) => ({ n, loft, shown: stampWall(Array.from({ length: n }, (_, i) => i), loft).shown.length, more: stampWall(Array.from({ length: n }, (_, i) => i), loft).more }))) },
      views: views(),
      glides: [-1, 0, 1, 2, 7].flatMap((last) => [0, 1, 3, 9].map((floor) => ({ last: last < 0 ? null : last, floor, by: glideFrom(floor, last < 0 ? null : { floor: last, at: 0 }, 1000) }))),
      shifts: Array.from({ length: 12 }, () => [far(400) - 200, far(400) - 200] as const).map(([dx, dy]) => ({ dx, dy, floor: floorShift(dx, dy), wall: wallShift(dx, dy) })),
      building: [0, 1, 4, 11].flatMap((floor) => [0, 4, 9].map((storeys) => {
        const { count, homes } = storeysBelow(floor, neighbors, storeys);
        return { floor, storeys, neighbors, count, below: [...homes.keys()], above: [...floorsAbove(floor, neighbors).keys()] };
      })),
      across: [40, 80, 112, 128, 200].map((width) => ({ width, at: windowsAcross(width) })),
      histories: PIECES.map((p) => ({ id: p.id, line: historyLine(p) })),
      week: [weekLine(true), weekLine(false)],
      answers: answers(),
      changes: changes(),
      things: things(),
    };
    // Every room holds the same pieces: they are written once, and the checks put them back.
    const told = lines(checks).replaceAll(`"items":${JSON.stringify(PIECES)}`, '"items":"pieces"');
    await expect(told).toMatchFileSnapshot('../../../ios/Checks/room.json');
  });
});
