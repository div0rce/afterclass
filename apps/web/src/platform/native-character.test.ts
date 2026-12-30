// The iPhone app draws a player's character itself (docs/IOS.md §1b). It gets the art, the colors and the
// order of the picks from here, and a list of finished pictures to hold its own drawing to: CI draws each
// one in Swift and compares (apps/ios/Checks/main.swift). After changing a character's art or how it is put
// together, run `npx vitest run src/platform/native-character.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { character } from '@quad/core';
import { describe, expect, it } from 'vitest';

const swift = readFileSync(fileURLToPath(new URL('../../../ios/Afterclass/Rules/Figure.swift', import.meta.url)), 'utf8');
const second = (list: readonly (readonly [string, string | null])[]): readonly (string | null)[] => list.map((c) => c[1]);

const ART = {
  options: character.FIELDS.map((field) => character.OPTIONS[field].length),
  fallback: character.STARTERS[0],
  ink: character.INK,
  skin: character.SKIN,
  hair: second(character.HAIR),
  eye: second(character.EYE),
  lips: second(character.LIPS),
  frames: second(character.FRAMES),
  cloth: second(character.CLOTH),
  metal: second(character.METAL),
  tiles: second(character.TILES),
  paint: character.PAINT,
  roles: character.ROLES,
  hats: character.HATS.map((hat) => ({ hides: hat.hair === 'hide', cut: typeof hat.hair === 'number' ? hat.hair : null, ears: hat.ears, tuck: hat.tuck })),
  sleeves: character.SLEEVES,
  heights: character.HEIGHTS,
  sprites: character.SPRITES.map(([x, y, rows]) => ({ x, y, rows })),
  big: character.BIG,
  room: character.ROOM,
};

/** One number for a whole picture (FNV-1a over its size and its cells), worked out the same way in Swift. */
function print(picture: character.Picture): number {
  let h = 0x811c9dc5;
  const take = (byte: number): void => void (h = Math.imul(h ^ byte, 0x01000193) >>> 0);
  take(picture.w);
  take(picture.h);
  for (const cell of picture.cells) {
    const n = cell === null ? 0 : parseInt(cell.slice(1), 16);
    for (const byte of [cell === null ? 0 : 1, n >> 16, (n >> 8) & 255, n & 255]) take(byte);
  }
  return h;
}

/** What a person does besides standing, in the order `Checks/main.swift` reads them. */
const POSES: readonly character.Pose[] = ['sit', 'play', 'laugh', 'cheer'];

/** Every option of every pick at least once, on more than one person, and a crowd made by chance. */
function people(): readonly string[] {
  const looks = new Set<string>(character.STARTERS);
  for (const base of [character.STARTERS[0]!, character.STARTERS[3]!, character.STARTERS[11]!]) {
    const picks = character.parse(base)!;
    for (const field of character.FIELDS) {
      for (let n = 0; n < character.OPTIONS[field].length; n++) looks.add(character.encode({ ...picks, [field]: n }));
    }
  }
  // What moves with the mouth or the nose, and what a nose hides under, with the mouth in each of its places.
  const moved = character.parse(character.STARTERS[5]!)!;
  for (let mouthAt = 1; mouthAt < character.OPTIONS.mouthAt.length; mouthAt++) {
    for (const field of ['mark', 'beard', 'nose', 'mouth', 'piercing', 'glasses'] as const) {
      for (let n = 0; n < character.OPTIONS[field].length; n++) looks.add(character.encode({ ...moved, mouthAt, [field]: n }));
    }
  }
  let seed = 1225;
  const roll = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x80000000;
  for (let i = 0; i < 400; i++) looks.add(character.shuffle(roll));
  return [...looks];
}

const lines = (value: object): string => `{\n${Object.entries(value).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) && typeof part[0] === 'object' ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;

describe('a character in the iPhone app', () => {
  it('has the picks in the order a look stores them', () => {
    const fields = [...(/enum Field: Int, CaseIterable \{([^}]*)\}/.exec(swift)?.[1] ?? '').matchAll(/\b(?!case\b)[a-zA-Z]+\b/g)].map((m) => m[0]);
    expect(fields).toEqual([...character.FIELDS]);
  });

  it('is drawn from the same art and colors', async () => {
    await expect(lines(ART)).toMatchFileSnapshot('../../../ios/Afterclass/Character.json');
  });

  it('is held to the site\'s own pictures', async () => {
    const pictures = people().map((look) => {
      const picks = character.parse(look)!;
      return { look, icon: print(character.icon(picks)), big: print(character.figure(picks, 'big')), room: print(character.figure(picks, 'room')), poses: POSES.map((pose) => print(character.figure(picks, 'big', pose))) };
    });
    expect(pictures.length).toBeGreaterThan(1000);
    await expect(lines({ pictures })).toMatchFileSnapshot('../../../ios/Checks/characters.json');
    // Three pictures each of more than a thousand people: seconds of drawing on a small machine.
  }, 60_000);
});
