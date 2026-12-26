// The iPhone app paints Quad's living mural itself (docs/IOS.md §1i), from its own copy of the art and of the
// raids (apps/ios/Afterclass/Rules/MuralArt.swift and Mural.swift). The boards below are painted by the site's code;
// CI paints each one in Swift and compares every pixel (apps/ios/Checks/main.swift). After changing the mural,
// bring those two files in line and run `npx vitest run src/platform/native-mural.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ARTS, flag, type Sprite } from '../components/campus-art';
import { createMural, HEIGHT, seeded, WIDTH } from '../components/campus-territories';

const file = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/** One number for any row of pixels (FNV-1a over their bytes, lowest first), worked out the same way in Swift. */
function print(rows: readonly ArrayLike<number>[]): number {
  let h = 0x811c9dc5;
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) for (let shift = 0; shift < 32; shift += 8) h = Math.imul(h ^ ((row[i]! >>> shift) & 255), 0x01000193) >>> 0;
  }
  return h;
}
const pad = (s: Sprite): readonly ArrayLike<number>[] => [[s.w, s.h], s.px];

const SEEDS = Array.from({ length: 24 }, (_, i) => i * 7919 + 3);
/** How long each moving board is painted, in thousandths of a second: under way, and well into its raids. */
const MOMENTS = [14_000, 60_000];

const boards = {
  width: WIDTH,
  height: HEIGHT,
  arts: ARTS.map((art) => ({ name: art.name, print: print(SEEDS.flatMap((seed) => pad(art.make(seeded(seed))))) })),
  flags: SEEDS.map((seed) => ({ seed, print: print([flag(64, 41, seeded(seed))]) })),
  finished: [1, 7, 14, 2026].map((seed) => ({ seed, print: print([createMural(seeded(seed), true).pixels]) })),
  moving: [3, 14, 2026].flatMap((seed) => MOMENTS.map((ms) => {
    const mural = createMural(seeded(seed));
    for (let t = 0; t < ms; t += 100) mural.step(100);
    return { seed, ms, raids: mural.raids, print: print([mural.pixels]) };
  })),
};

describe('the mural in the iPhone app', () => {
  it('is held to the boards the site paints', async () => {
    expect(new Set(boards.arts.map((art) => art.print)).size).toBe(ARTS.length);
    // A board nobody raids would prove only half of it.
    expect(Math.min(...boards.moving.filter((board) => board.ms === 60_000).map((board) => board.raids))).toBeGreaterThan(5);
    const text = `{\n${Object.entries(boards).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : part}`).join(',\n')}\n}\n`;
    await expect(text).toMatchFileSnapshot('../../../ios/Checks/mural.json');
  });

  it('opens as it does on the site: under way, or one finished board for less motion', () => {
    const swift = file('../../../ios/Afterclass/Rules/Mural.swift');
    const still = /const STILL = (\d+);/.exec(file('../components/pixel-timelapse.tsx'))?.[1];
    expect(still).toBeDefined();
    expect(swift).toContain(`Mural(seeded(${still}), settled: true)`);
    const head = /const HEAD_START_MS = ([\d_]+);/.exec(file('./landing.tsx'))?.[1]?.replaceAll('_', '');
    expect(head).toBeDefined();
    expect(swift).toContain(`for _ in 0 ..< ${Number(head) / 100} { mural.step(100) }`);
  });
});
