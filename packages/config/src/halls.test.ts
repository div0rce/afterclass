// The halls of every campus (docs/ROOM.md §2b): each is on a part of campus we know, stands where the
// room is cut into it, and is drawn only from colors, sizes and shapes the page can draw.
import { describe, expect, it } from 'vitest';
import { hall } from '@quad/core';
import { hallOf, hallsOf } from './halls/index.js';
import { TENANTS } from './tenants.js';

const campuses = Object.values(TENANTS).map((t) => ({ id: t.id, halls: hallsOf(t.id) }));
const all = campuses.flatMap((c) => c.halls);

describe('the halls', () => {
  it('are there for the campus that has them, and an unknown campus or hall has none', () => {
    expect(hallsOf('ten_rutgers').length).toBeGreaterThanOrEqual(57);
    expect(hallsOf('ten_nowhere')).toEqual([]);
    expect(hallOf('ten_rutgers', 'tinsley')?.name).toBe('Tinsley Hall');
    for (const none of [null, '', hall.NO_HALL, 'tinsley ', 'constructor', '__proto__']) expect(hallOf('ten_rutgers', none), String(none)).toBeNull();
    expect(hallOf('ten_nowhere', 'tinsley')).toBeNull();
  });

  it('have one for a player whose building is not listed, shown last under every part of campus', () => {
    for (const { id, halls } of campuses.filter((c) => c.halls.length > 0)) {
      expect(hallOf(id, hall.OTHER_HALL)?.name, id).toBe('Somewhere else');
      for (const zone of new Set(halls.map((h) => h.zone))) {
        const shown = hall.hallsIn(halls, zone);
        expect(shown.filter((h) => h.id === hall.OTHER_HALL), zone).toHaveLength(1);
        expect(shown.at(-1)?.id, zone).toBe(hall.OTHER_HALL);
        expect(shown.slice(0, -1).every((h) => h.zone === zone), zone).toBe(true);
      }
    }
  });

  it('have an id and a name each, once', () => {
    for (const { id, halls } of campuses) {
      expect(new Set(halls.map((h) => h.id)).size, id).toBe(halls.length);
      expect(new Set(halls.map((h) => h.name)).size, id).toBe(halls.length);
    }
    for (const h of all) {
      expect(h.id, h.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(h.id).not.toBe(hall.NO_HALL);
      expect(h.name.trim()).toBe(h.name);
      expect(h.name.length).toBeLessThanOrEqual(40);
    }
  });

  it('are on a part of campus, and one off campus says which part it is near', () => {
    const zones = new Set(all.filter((h) => !h.near).map((h) => h.zone));
    for (const h of all) if (h.near) expect(zones.has(h.near), h.id).toBe(true);
    expect(all.filter((h) => h.zone === 'Off campus').every((h) => h.near)).toBe(true);
  });

  it('have the corner the room is cut into, at least as wide and deep as the largest room', () => {
    for (const h of all) {
      const corner = h.look.wings.find((w) => w.x1 === 0 && w.y1 === 0);
      expect(corner, h.id).toBeDefined();
      expect(corner!.x0, h.id).toBeLessThanOrEqual(-128);
      expect(corner!.y0, h.id).toBeLessThanOrEqual(-112);
      // The storeys over the ground are the ones friends live on: that corner may not keep a height of its own.
      expect(corner!.floors, h.id).toBeUndefined();
      expect(h.look.floors, h.id).toBeGreaterThanOrEqual(2);
      expect(h.look.floors, h.id).toBeLessThanOrEqual(12);
    }
  });

  it('name only walls they have, in real colors', () => {
    const colors = (value: unknown, path: string): void => {
      if (typeof value === 'string' && /(color|light|dark|line|edge|frame|under|head|foot|shutters)$/i.test(path)) expect(value, path).toMatch(/^#[0-9a-f]{6}$/i);
      else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) colors(v, `${path}.${k}`);
    };
    for (const h of all) {
      const { look } = h;
      colors(look, h.id);
      for (const wing of look.wings) {
        const floors = wing.floors ?? look.floors + (wing.rise ?? 0);
        for (let s = 0; s < floors; s++) expect(hall.skinOf(look, wing, s, floors), `${h.id} storey ${s}`).toBeDefined();
        expect(wing.x1 - wing.x0, h.id).toBeGreaterThan(0);
        expect(wing.y1 - wing.y0, h.id).toBeGreaterThan(0);
      }
      for (const f of look.features ?? []) expect(look.wings[f.wing], h.id).toBeDefined();
    }
  });

  it('stand on a block: buildings round every one of them, none over the room\'s own hall, each drawn with walls it has', () => {
    for (const h of all) {
      const { around, wings } = h.look;
      expect(around, h.id).toBeDefined();
      expect(around!.wings.length, h.id).toBeGreaterThanOrEqual(3);
      for (const w of around!.wings) {
        expect(w.floors, h.id).toBeGreaterThan(0); // a neighbor is as tall as it is, never as tall as the hall
        for (let s = 0; s < w.floors!; s++) expect(hall.skinOf(hall.withAround(h.look), w, s, w.floors!), `${h.id} storey ${s}`).toBeDefined();
        for (const own of wings) expect(w.x0 < own.x1 && own.x0 < w.x1 && w.y0 < own.y1 && own.y0 < w.y1, `${h.id}: ${JSON.stringify(w)}`).toBe(false);
      }
      for (const f of around!.features ?? []) expect(around!.wings[f.wing], h.id).toBeDefined();
      expect(hall.alone(h.look), h.id).not.toHaveProperty('around');
      if (h.look.lot.bus) expect(h.look.lot.bus.stop > h.look.lot.bus.from && h.look.lot.bus.stop < h.look.lot.bus.to, h.id).toBe(true);
    }
  });

  it('have a house off campus in a few looks, one place in the hall race, with no street or number to it', () => {
    const houses = all.filter((h) => hall.placeOf(h.id) === hall.HOUSE);
    expect(houses.map((h) => h.name)).toEqual(['House', 'Brick house', 'Yellow house', 'Three-floor house']);
    for (const h of houses) expect(h.zone).toBe('Off campus');
    expect(hall.placeOf('tinsley')).toBe('tinsley');
  });

  it('are each their own: no two look the same', () => {
    const looks = new Map<string, string>();
    for (const h of all) {
      const key = JSON.stringify(h.look);
      expect(looks.get(key), h.id).toBeUndefined();
      looks.set(key, h.id);
    }
  });

  it('carry no sign, logo or word: nothing in a look is text to show', () => {
    const keys = new Set<string>();
    const walk = (v: unknown): void => {
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (!Array.isArray(v)) keys.add(k); walk(x); }
    };
    for (const h of all) walk(h.look);
    for (const word of ['text', 'label', 'sign', 'logo', 'image', 'href']) expect(keys.has(word)).toBe(false);
  });
});

describe('windows along a wall', () => {
  it('are whole, inside the wall, and evenly apart', () => {
    for (const h of all) for (const skin of Object.values(h.look.skins)) {
      if (!skin.windows) continue;
      for (const width of [80, 112, 128, 300]) for (let s = 0; s < 4; s++) {
        const at = hall.windowsAlong(skin.windows, s, width);
        for (const a of at) expect(a >= 2 && a + skin.windows.w <= width - 2, `${h.id} ${width}`).toBe(true);
        for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBe(skin.windows.gap);
      }
    }
  });
});
