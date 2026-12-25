// A character from a photo (docs/CHARACTER.md §4a). The faces here are painted by the test, flat shapes with
// a little grain: no photo of anybody is, or may be, in this repository.
import { describe, expect, it } from 'vitest';
import { character } from '@quad/core';
import { OFFERED, PHOTO, lab, nearest, people, read, type Pixels } from './selfie-read';

interface Sitter {
  readonly skin: string;
  readonly wall?: string;
  readonly hair?: string;
  /** How far down the hair comes, in ovals: 0.2 is by the ears, 1 the chin, 1.8 past the shoulders. */
  readonly down?: number;
  readonly curls?: boolean;
  readonly beard?: string;
  readonly chinOnly?: boolean;
  readonly glasses?: boolean;
  readonly cloth?: string;
  readonly shirt?: string;
  /** Light on the whole picture: 1 is as painted. */
  readonly light?: number;
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** A person as flat shapes, with grain that is the same on every run. */
function paint(sitter: Sitter): Pixels {
  const { width, height, x: cx, y: cy, rx, ry } = PHOTO;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  const grain = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 8;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = (x - cx) / rx;
      const v = (y - cy) / ry;
      const face = u * u + v * v <= 1;
      let color = sitter.wall ?? '#b9c4cc';
      let bump = 0;
      const curl = sitter.curls ? ((x >> 2) + (y >> 2)) % 2 === 0 ? 26 : -10 : x % 3 === 0 ? 10 : 0;
      if (v > 1.5 && Math.abs(u) < 2.1) color = sitter.shirt ?? '#2d5fb8';
      if (Math.abs(u) < 0.5 && v > 0.6 && v < 1.6) color = sitter.skin; // a neck
      if (u * u + v * v <= 1.06) color = sitter.skin;
      if (sitter.hair && !face && Math.abs(u) < 1.5 && v < (sitter.down ?? 0.2) && u * u * 0.5 + Math.min(v, 0) ** 2 * 0.55 < 1.1 && !(Math.abs(u) < 0.6 && v > 0.9)) [color, bump] = [sitter.hair, curl];
      if (sitter.cloth && !face && Math.abs(u) < 1.7 && v > -1.4) color = sitter.cloth;
      if (sitter.beard && face && v > 0.4 && !(Math.abs(u) < 0.25 && v < 0.55) && (!sitter.chinOnly || Math.abs(u) < 0.36)) color = sitter.beard;
      if (sitter.glasses && face && v > -0.14 && v < -0.06) color = '#14141a';
      const i = (y * width + x) * 4;
      rgb(color).forEach((c, k) => (data[i + k] = (c + bump + grain()) * (sitter.light ?? 1)));
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

const reading = (sitter: Sitter): ReturnType<typeof read> => read(paint(sitter));
const HAIR = (name: string): number => character.HAIR.findIndex(([n]) => n === name);

describe('what is read off a photo', () => {
  it('is the nearest of the 36 skin tones, from the lightest to the darkest', () => {
    character.SKIN.forEach((skin, i) => {
      const got = reading({ skin, hair: '#1a1512' }).skin;
      expect(Math.hypot(...lab(...rgb(character.SKIN[got]!)).map((c, k) => c - lab(...rgb(skin))[k]!)), `tone ${i + 1} read as ${got + 1}`).toBeLessThan(5);
    });
  });

  it('is the color of the hair, dyed or not', () => {
    for (const [name, hex] of character.HAIR) expect(character.HAIR[reading({ skin: '#d29d7b', wall: '#7d93a5', hair: hex }).hairColor]![0], name).toBe(name);
  });

  it('is how far down the hair comes, and whether it curls', () => {
    const skin = '#c3855f';
    expect(reading({ skin, hair: '#2e211a', down: 0.1 }).hair).toBe('short');
    expect(reading({ skin, hair: '#2e211a', down: 0.95 }).hair).toBe('middle');
    expect(reading({ skin, hair: '#2e211a', down: 2 }).hair).toBe('long');
    expect(reading({ skin, hair: '#2e211a', down: 0.1, curls: true }).hair).toBe('shortCurls');
    expect(reading({ skin, hair: '#2e211a', down: 2, curls: true }).hair).toBe('longCurls');
  });

  it('is no hair when there is none, on any wall', () => {
    for (const wall of ['#b9c4cc', '#f2efe8', '#5d7a4a']) for (const skin of ['#f3d6c3', '#67412d']) expect(reading({ skin, wall }).hair, `${skin} on ${wall}`).toBe('none');
  });

  it('is a beard, a goatee or neither, on light skin and dark', () => {
    for (const [skin, beard] of [['#f3d6c3', '#4a2f20'], ['#c3855f', '#2e211a'], ['#67412d', '#1a1512']] as const) {
      expect(reading({ skin, hair: '#1a1512', beard }).beard, skin).toBe('Short beard');
      expect(reading({ skin, hair: '#1a1512', beard, chinOnly: true }).beard, skin).toBe('Goatee');
      expect(reading({ skin, hair: '#1a1512' }).beard, skin).toBe('None');
    }
  });

  it('is glasses, by the line they draw over the nose', () => {
    for (const skin of ['#f3d6c3', '#c3855f', '#67412d']) {
      expect(reading({ skin, hair: '#1a1512', glasses: true }).glasses, skin).toBe(true);
      expect(reading({ skin, hair: '#1a1512' }).glasses, skin).toBe(false);
    }
  });

  it('is cloth all round the face, in its own color', () => {
    const got = reading({ skin: '#d29d7b', cloth: character.CLOTH[13]![1] });
    expect(got.wrapped).toBe(13);
    expect(reading({ skin: '#d29d7b', hair: '#1a1512', down: 2 }).wrapped).toBeNull();
  });

  it('holds in a dim room and a bright one', () => {
    for (const light of [0.8, 1.1]) {
      const got = reading({ skin: '#c3855f', hair: '#2e211a', down: 2, beard: '#2e211a', glasses: true, light });
      expect(got, `light ${light}`).toMatchObject({ hair: 'long', beard: 'Short beard', glasses: true });
      expect([HAIR('Black'), HAIR('Soft black'), HAIR('Dark brown')]).toContain(got.hairColor);
    }
  });

  it('finds the nearest color of a list', () => {
    expect(nearest(lab(250, 10, 10), ['#00ff00', '#ff0000', '#0000ff'])).toBe(1);
  });
});

describe('the people offered', () => {
  const look = character.STARTERS[3]!;

  it('are real characters, all different, on the player\'s own backdrop', () => {
    for (const sitter of [{ skin: '#d29d7b', hair: '#1a1512' }, { skin: '#67412d', hair: '#1a1512', down: 2, curls: true }, { skin: '#f3d6c3' }, { skin: '#ae6c43', cloth: '#d6336c' }]) {
      const offered = people(reading(sitter), look);
      expect(offered.length).toBeGreaterThanOrEqual(4);
      expect(offered.length).toBeLessThanOrEqual(OFFERED);
      expect(new Set(offered).size).toBe(offered.length);
      for (const person of offered) {
        expect(character.isLook(person)).toBe(true);
        expect(character.parse(person)!.tile).toBe(character.parse(look)!.tile);
      }
    }
  });

  it('name only styles there are', () => {
    // A style renamed in the art would fall back to the first of its list and offer the same person twice.
    for (const hair of ['none', 'short', 'shortCurls', 'middle', 'middleCurls', 'long', 'longCurls'] as const) {
      const offered = people({ skin: 9, hair, hairColor: 0, beard: 'None', glasses: false, wrapped: null, topColor: 3 }, look);
      expect(new Set(offered).size, hair).toBe(hair === 'none' ? 4 : OFFERED);
    }
  });

  it('put cloth first when the face is wrapped, and hair after it in case it was hair', () => {
    const offered = people(reading({ skin: '#ae6c43', cloth: '#1a1512' }), look).map((p) => character.parse(p)!.hat);
    expect(offered.slice(0, 3).every((hat) => hat > 0)).toBe(true);
    expect(offered.slice(3).every((hat) => hat === 0)).toBe(true);
  });

  it('are given whatever the picture is: a black one, a white one, noise', () => {
    for (const fill of [0, 255]) {
      const data = new Uint8ClampedArray(PHOTO.width * PHOTO.height * 4).fill(fill);
      expect(people(read({ width: PHOTO.width, height: PHOTO.height, data }), look).every(character.isLook)).toBe(true);
    }
  });
});
