// apps/web — the light in a room (docs/ROOM.md §2c): the shadows, the window's light, the hour and the
// lamps, and the two drawings built into every room that are lit with it.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { room as rules, type art } from '@quad/core';
import { Pixels, paths, runs } from './pixels';
import { corkArt, windowArt } from './room-fixed';
import { Beam, HOUR, Hour, Shades, WallShades, beamOf, between, panes, round, type Cast } from './room-light';
import { Scene, WindowView, sizeKept } from './room-scene';

const LIGHTS: readonly rules.Light[] = ['dawn', 'day', 'dusk', 'night'];
const SEASONS: readonly rules.Season[] = ['winter', 'spring', 'summer', 'fall'];
const square = [[0, 0], [10, 0], [10, 10], [0, 10]] as const;
const cast = (id: string, over: Partial<Cast> = {}): Cast => ({
  id, left: 20, top: 30, fine: 2,
  art: { shadow: { at: [8, 4], rows: ['.00', '00.'] }, light: { at: [16, 6], reach: 40, color: '#ffcd55' } },
  ...over,
});
const count = (html: string, what: RegExp): number => [...html.matchAll(what)].length;

describe('a drawing as paths, one to a color', () => {
  const rows = ['0011', '.01.', '2..0'];

  it('covers each color’s cells and no others, a run at a time', () => {
    expect(paths(rows)).toEqual(['M0 0h2v1h-2zM1 1h1v1h-1zM3 2h1v1h-1z', 'M2 0h2v1h-2zM2 1h1v1h-1z', 'M0 2h1v1h-1z']);
    // The same cells as asking for one color at a time, which is how it was drawn before.
    ['0', '1', '2'].forEach((ink, i) => expect(paths(rows)[i]).toBe(runs(rows, (ch) => ch === ink)));
  });

  it('reads every letter and digit as a color of its own, and is worked out once for a drawing', () => {
    const wide = ['0123456789abcdefghijklmnopqrstuvwxyz'];
    expect(paths(wide)).toHaveLength(36);
    expect(paths(wide)[35]).toBe('M35 0h1v1h-1z');
    expect(paths(wide)).toBe(paths(wide));
  });

  it('is what the page draws', () => {
    const html = renderToStaticMarkup(<Pixels art={{ type: 'pixels', palette: ['#111111', '#222222', '#333333', '#444444'], rows }} />);
    expect(count(html, /<path/g)).toBe(3); // the color nothing uses draws nothing
    expect(html).toContain('fill="#333333"');
  });
});

describe('the shadows on a floor', () => {
  it('are one layer, cut off where the floor ends, each at its piece’s place and scale', () => {
    const html = renderToStaticMarkup(<Shades name="floor" casts={[cast('bed'), cast('lamp', { left: 40, fine: 1 })]} edge={square} z={3} />);
    expect(count(html, /<svg/g)).toBe(1);
    expect(html).toContain('<clipPath id="floor">');
    expect(html).toContain('clip-path="url(#floor)"');
    // 20 + 8 / 2, 30 + 4 / 2, at half a cell to a cell; and the coarse one as it is.
    expect(html).toContain('translate(24 32) scale(0.5)');
    expect(html).toContain('translate(48 34) scale(1)');
  });

  it('leave out a piece that throws none, and take in what else stands in the light', () => {
    const html = renderToStaticMarkup(<Shades name="floor" casts={[cast('old', { art: {} })]} edge={square} also={[square]} z={3} />);
    expect(count(html, /<path/g)).toBe(2); // the edge it is cut to, and the other thing
  });

  it('fall down and to the right on a wall, by the shape of what hangs there', () => {
    const html = renderToStaticMarkup(<WallShades hung={[{ id: 'flag', x: 16, y: 0, rows: ['00', '0.'], fine: 2 }]} built={[[80, 0, 32, 32]]} />);
    expect(html).toContain('M81.5 1.5h32v32h-32z');
    expect(html).toContain('translate(17.5 1.5) scale(0.5)');
    expect(html).toContain('d="M0 0h2v1h-2zM0 1h1v1h-1z"');
  });
});

describe('the light through the window', () => {
  it('lies on the floor in four panes, in front of the window and off to the right, inside the room', () => {
    for (const rows of [rules.FLOOR_ROWS, rules.FLOOR_ROWS + 2]) {
      const lit = panes(rows);
      expect(lit).toHaveLength(4);
      for (const [x, y] of lit.flat()) {
        expect(x).toBeGreaterThan(rules.WINDOW.x);
        expect(x).toBeLessThanOrEqual(rules.COLS);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThanOrEqual(rows);
      }
      const middle = lit.flat().reduce((n, [x]) => n + x, 0) / lit.flat().length;
      expect(middle).toBeGreaterThan(rules.WINDOW.x + rules.WINDOW.w / 2);
    }
  });

  it('is the color of its hour', () => {
    for (const light of LIGHTS) expect(count(renderToStaticMarkup(<Beam sky={{ season: 'fall', light }} rows={5} />), new RegExp(HOUR[light].beam.replace(/[()./]/g, '\\$&'), 'g')), light).toBe(4);
    expect(new Set(LIGHTS.map((l) => HOUR[l].beam)).size).toBe(4);
  });

  it('is thrown only by what is up there: none under cloud, none on a night with no moon', () => {
    const moon = { at: 0.5, phase: 0.5 };
    for (const light of LIGHTS) for (const weather of ['cloud', 'rain', 'snow'] as const) expect(beamOf({ light, weather, moon })).toBeNull();
    expect(beamOf({ light: 'night', weather: 'clear', moon: undefined })).toBeNull();
    expect(beamOf({ light: 'night', weather: 'clear', moon })).toBe(HOUR.night.beam);
    expect(beamOf({ light: 'day', weather: 'clear', moon: undefined })).toBe(HOUR.day.beam);
    expect(renderToStaticMarkup(<Beam sky={{ season: 'fall', light: 'day', weather: 'rain' }} rows={5} />)).toBe('');
  });
});

describe('the hour over a room', () => {
  const at = (light: rules.Light, lamps: readonly Cast[] = [], off = false): string => renderToStaticMarkup(<Hour name="hour" light={light} edge={square} lamps={lamps} off={off} />);
  const bright = (hex: string): number => [1, 3, 5].reduce((n, i) => n + parseInt(hex.slice(i, i + 2), 16), 0);

  it('is nothing by day, and one color over everything at any other hour, darkest at night', () => {
    expect(at('day', [cast('lamp')])).toBe('');
    for (const light of ['dawn', 'dusk', 'night'] as const) expect(at(light)).toContain(`fill="${HOUR[light].tint}"`);
    expect(bright(HOUR.night.tint!)).toBeLessThan(bright(HOUR.dusk.tint!));
    expect(bright(HOUR.dusk.tint!)).toBeLessThan(bright(HOUR.dawn.tint!));
  });

  it('gives way round a lamp, ring by ring, brighter toward it and wide as its reach', () => {
    const html = at('night', [cast('lamp')]);
    const fills = [...html.matchAll(/transform="translate\(28 33\)" fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]!);
    expect(fills).toHaveLength(3);
    expect(bright(HOUR.night.tint!)).toBeLessThan(bright(fills[0]!));
    expect(bright(fills[0]!)).toBeLessThan(bright(fills[1]!));
    expect(bright(fills[1]!)).toBeLessThan(bright(fills[2]!));
    // 40 cells of the drawing are 20 of the room.
    expect(html).toContain(`d="${round(20)}"`);
  });

  it('lays every lamp’s outer ring before any inner one, so two lamps side by side join up', () => {
    const order = [...at('night', [cast('a'), cast('b', { left: 26 })]).matchAll(/translate\((\d+) 33\)/g)].map((m) => m[1]);
    expect(order).toEqual(['28', '34', '28', '34', '28', '34']);
  });

  it('leaves alone what holds no lamp, and is put out while the owner decorates', () => {
    expect(count(at('night', [cast('bed', { art: {} })]), /<path/g)).toBe(2);
    expect(at('night')).not.toContain('data-off');
    expect(at('night', [], true)).toContain('data-off');
  });

  it('mixes colors a share at a time', () => {
    expect(between('#000000', '#ffffff', 0)).toBe('#000000');
    expect(between('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(between('#002040', '#408060', 0.5)).toBe('#205050');
  });

  it('draws a lamp’s round cell by cell, the same on both sides', () => {
    const rows = [...round(6).matchAll(/M(-?\d+) (-?\d+)h(\d+)v1h-(\d+)z/g)].map((m) => m.slice(1).map(Number));
    expect(rows).toHaveLength(12);
    for (const [x, , wide, back] of rows) {
      expect(wide).toBe(back);
      expect(wide).toBe(-2 * x!);
    }
    expect(rows.map((r) => r[2])).toEqual([...rows].reverse().map((r) => r[2]));
    expect(Math.max(...rows.map((r) => r[2]!))).toBe(12);
  });
});

describe('what is built into every room', () => {
  const sound = (drawn: art.PixelArt): void => {
    expect(drawn.fine).toBe(2);
    expect(drawn.rows).toHaveLength(64);
    expect(drawn.palette.length).toBeLessThanOrEqual(36);
    for (const row of drawn.rows) expect(row).toMatch(/^[.0-9a-z]{64}$/);
    for (const ch of new Set(drawn.rows.join('').replaceAll('.', ''))) expect(drawn.palette[parseInt(ch, 36)]).toMatch(/^#[0-9a-f]{6}$/);
  };

  it('is a window for each season and hour, no two alike, drawn as fine as the furniture', () => {
    const all = SEASONS.flatMap((season) => LIGHTS.map((light) => windowArt({ season, light })));
    for (const drawn of all) sound(drawn);
    expect(new Set(all.map((a) => JSON.stringify(a))).size).toBe(16);
  });

  it('is a window for every weather too: gray under cloud, white only where snow lies, a moon only when it is up', () => {
    const at = (over: Parameters<typeof windowArt>[0]): string => JSON.stringify(windowArt(over));
    for (const light of LIGHTS) {
      for (const weather of ['clear', 'cloud', 'rain', 'snow'] as const) for (const white of [false, true]) sound(windowArt({ season: 'winter', light, weather, white, moon: true }));
      expect(at({ season: 'summer', light, weather: 'cloud' }), light).not.toBe(at({ season: 'summer', light, weather: 'clear', moon: true }));
      expect(at({ season: 'winter', light, weather: 'clear', white: true, moon: true }), light).not.toBe(at({ season: 'winter', light, weather: 'clear', white: false, moon: true }));
      // No report of the weather: a white winter with the moon up, as it was before there was one.
      expect(at({ season: 'winter', light })).toBe(at({ season: 'winter', light, weather: 'clear', white: true, moon: true }));
    }
    expect(at({ season: 'fall', light: 'night', weather: 'clear', moon: false })).not.toBe(at({ season: 'fall', light: 'night', weather: 'clear', moon: true }));
    const html = (sky: rules.Sky): string => renderToStaticMarkup(<WindowView sky={sky} />);
    expect(html({ season: 'spring', light: 'day', weather: 'rain' })).toContain('rm-fall');
    expect(html({ season: 'spring', light: 'day', weather: 'rain' })).toContain('rain');
    expect(html({ season: 'winter', light: 'day', weather: 'clear', white: true })).not.toContain('rm-fall');
  });

  it('is a corkboard the same every time', () => {
    sound(corkArt());
    expect(corkArt()).toEqual(corkArt());
  });

  it('names the window for whoever cannot see it', () => {
    expect(renderToStaticMarkup(<WindowView sky={{ season: 'winter', light: 'night' }} />)).toMatch(/aria-label="[^"]+"/);
  });
});

describe('the light in the room being played', () => {
  const lamp: rules.RoomItem = {
    id: 'lamp', kind: 'furniture', name: 'Lamp', rarity: 'common', w: 1, h: 1,
    art: { type: 'pixels', fine: 2, palette: ['#ffffff'], rows: Array.from({ length: 48 }, () => '0'.repeat(64)), foot: [1, 1], shadow: { at: [50, 30], rows: ['00'] }, light: { at: [32, 4], reach: 40, color: '#ffcd55' } },
  };
  const home: rules.RoomPicture = { layout: { loft: false, nook: false }, floor: null, wallpaper: null, standing: [{ itemId: 'lamp', surface: 'floor', x: 2, y: 2, w: 1, h: 1, turn: 0 }], items: [lamp] };
  const view = (over: Partial<rules.RoomView> = {}): rules.RoomView => ({ ...home, owner: { handle: 'mira' }, mine: true, term: 'Spring 2027', sky: { season: 'winter', light: 'night' }, stamps: [], ...over });

  it('is there with its shadow, its window light and its hour', () => {
    const html = renderToStaticMarkup(<Scene view={view()} />);
    expect(html).toContain('rm-hour');
    expect(html).toContain('rm-beam');
    expect(html).toContain('M0 0h2v1h-2z');
  });

  it('draws a fine piece at the size of its tiles, not of its cells', () => {
    // Two cells to one: 64 by 48 of its own are 32 by 24 of the room.
    expect(renderToStaticMarkup(<Scene view={view()} />)).toMatch(/class="rm-piece" style="[^"]*width:32px;height:24px/);
  });

  it('goes over the room once when the owner’s own room shows through above a friend’s: the one above brings no light of its own', () => {
    const visiting = view({ mine: false, building: { floor: 2, me: { handle: 'theo' }, home, neighbors: [] } });
    const html = renderToStaticMarkup(<Scene view={visiting} />);
    expect(html).toContain('rm-still'); // the room above is there
    expect(count(html, /class="rm-hour"/g)).toBe(1);
    expect(count(html, /class="rm-beam"/g)).toBe(1);
  });

  it('throws the owner’s shadow with the furniture’s, under their soles, and once', () => {
    const html = renderToStaticMarkup(<Scene view={view()} />);
    const [, left, top] = (/class="rm-me" style="left:(-?[\d.]+)px;top:(-?[\d.]+)px;width:20px;height:28px/.exec(html) ?? []).map(Number);
    expect(left).toBeTypeOf('number');
    const [x, y] = [left! + 10, top! + 26]; // between their feet: the figure is 20 cells wide and its soles are on row 26
    expect(html).toContain(`M${x - 7} ${y}L${x + 3} ${y - 4}L${x + 12} ${y}L${x + 3} ${y + 4}`);
    expect(html.slice(html.indexOf('class="rm-me"')).split('</span>')[0]).not.toContain('opacity');
  });

  it('comes on while the owner has something in hand', () => {
    expect(renderToStaticMarkup(<Scene view={view()} lit />)).toMatch(/class="rm-hour" data-off/);
  });
});

describe('a room as a picture on a page', () => {
  it('is drawn again at a new size, and kept as it is while its box has none', () => {
    const phone = { w: 358, h: 320 };
    expect(sizeKept(null, phone)).toEqual(phone);
    expect(sizeKept(phone, { w: 430, h: 353 })).toEqual({ w: 430, h: 353 });
    expect(sizeKept(phone, { w: 0, h: 280 })).toBe(phone);
    expect(sizeKept(phone, { w: 358, h: 0 })).toBe(phone);
    expect(sizeKept(null, { w: 0, h: 0 })).toBeNull();
  });
});
