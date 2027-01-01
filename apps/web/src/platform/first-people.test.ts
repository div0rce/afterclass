// How the people in first run are lit (docs/FRONTEND.md §9b). The iPhone app is held to the same pictures, byte for
// byte, by apps/ios/Checks/StartChecks.swift.
import { character } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { nobodyWhole, picksOf } from './character';
import { LIGHTS, PERSON } from './first-people';
import { FRIENDS } from './regulars';

const LIGHT = { lit: '#ffffff', body: '#808080', shade: '#000000', rim: '#ff0000', from: 1 } as const;
const colors = ({ rgba }: ReturnType<typeof character.relief>): Set<string> => {
  const seen = new Set<string>();
  for (let p = 0; p < rgba.length; p += 4) if (rgba[p + 3]) seen.add([...rgba.slice(p, p + 3)].join());
  return seen;
};

describe('somebody in a scene with light in it', () => {
  it('is three times as fine as the flat picture, and leaves what was empty empty', () => {
    for (const pose of ['sit', 'play', 'stand'] as const) {
      const flat = character.figure(picksOf(FRIENDS[0]!), 'big', pose);
      const { w, h, rgba } = character.relief(flat, LIGHTS.bus);
      expect([w, h]).toEqual([PERSON.w, PERSON.h]);
      // The middle of each cell is there when the cell is. Only corners are cut or filled.
      flat.cells.forEach((cell, i) => {
        const p = ((Math.floor(i / flat.w) * 3 + 1) * w + (i % flat.w) * 3 + 1) * 4 + 3;
        expect(rgba[p] === 255).toBe(cell !== null);
      });
    }
  });

  it('is lit on the side the light comes from and dark on the other', () => {
    const cells = Array.from({ length: 64 }, () => '#ffffff');
    const { w, rgba } = character.relief({ w: 8, h: 8, cells }, LIGHT);
    const at = (x: number, y: number): number => rgba[(y * w + x) * 4]!;
    expect([at(0, 12), at(12, 12), at(23, 12)]).toEqual([255, 128, 0]);
  });

  it('has more than one shade to a color in both places, and not the same ones', () => {
    for (const picture of [nobodyWhole('sit'), character.figure(picksOf(FRIENDS[1]!), 'big', 'play')]) {
      const flat = new Set(picture.cells.filter(Boolean)).size;
      const [bus, room] = [colors(character.relief(picture, LIGHTS.bus)), colors(character.relief(picture, LIGHTS.room))];
      expect(bus.size).toBeGreaterThan(flat * 1.5);
      expect([...bus].filter((c) => !room.has(c)).length).toBeGreaterThan(bus.size / 2);
    }
  });
});
