// The iPhone app fights Quad's war itself (docs/IOS.md §1i), from its own copy of the drawings and of the rules
// (apps/ios/Afterclass/Rules/MuralArt.swift and Mural.swift). The boards below are painted by the site's code;
// CI paints each one in Swift and compares every pixel (apps/ios/Checks/main.swift). After changing the war,
// bring those two files in line and run `npx vitest run src/platform/native-mural.test.ts -u` in apps/web.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { gameplay } from '@quad/core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ARTS, FLAGS, PALETTE } from '../components/campus-art';
import { WarNote } from '../components/pixel-timelapse';
import { realWar } from '../components/war-replay';
import { COOLDOWN_MS, createMural, HEIGHT, HISTORY, PAINTERS, seeded, SPEED, WIDTH } from '../components/campus-territories';

const file = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/** One number for any row of pixels (FNV-1a over their bytes, lowest first), worked out the same way in Swift. */
function print(rows: readonly ArrayLike<number>[]): number {
  let h = 0x811c9dc5;
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) for (let shift = 0; shift < 32; shift += 8) h = Math.imul(h ^ ((row[i]! >>> shift) & 255), 0x01000193) >>> 0;
  }
  return h;
}

const SEEDS = Array.from({ length: 24 }, (_, i) => i * 7919 + 3);
const whole = Array.from({ length: WIDTH * HEIGHT }, (_, i) => [i % WIDTH, Math.floor(i / WIDTH)] as const);

/** The war as a board opens, and a minute on, by the frames of a phone. */
const wars = [3, 14, 2026].map((seed) => {
  const mural = createMural(seeded(seed));
  mural.play(HISTORY);
  const opens = print([mural.pixels]);
  for (let t = 0; t < 1800; t++) mural.step(33);
  return { seed, opens, turn: mural.turn, raids: mural.raids, print: print([mural.pixels]), sides: mural.onBoard() };
});

/** A campus's own board, as the API would send it: played at a few moments, over the hold and past it. */
const replay: gameplay.WarReplay = {
  width: 9,
  height: 6,
  colors: [gameplay.WAR_BLANK, '#ff8000', '#0a28c8', '#12a150'],
  board: Array.from({ length: 54 }, (_, i) => (i * 5) % 4),
  placements: Array.from({ length: 1200 }, (_, n) => [(n * 31) % 54, 1 + ((n + Math.floor(n / 54)) % 3)]).flat(),
};
const real = realWar(replay);
const campus = {
  war: replay,
  note: renderToStaticMarkup(createElement(WarNote, { count: real.count })).replace(/<[^>]+>/g, ''),
  moments: [0, 33, 9_999, 29_990, 30_000, 33_999, 34_000, 41_234].map((ms) => { real.show(ms); return { ms, print: print([real.pixels]) }; }),
  finished: (real.finish(), print([real.pixels])),
};

const boards = {
  width: WIDTH,
  height: HEIGHT,
  cooldownMs: COOLDOWN_MS,
  painters: PAINTERS,
  speed: SPEED,
  history: HISTORY,
  palette: [...PALETTE],
  arts: ARTS.map((art) => ({ name: art.name, print: print(SEEDS.flatMap((seed) => { const s = art.make(seeded(seed)); return [[s.w, s.h], s.px]; })) })),
  flags: FLAGS.map((flag) => ({ name: flag.name, print: print([whole.map(([x, y]) => flag.at(x, y))]) })),
  wars,
  campus,
};

describe('the war in the iPhone app', () => {
  it('is held to the boards the site paints', async () => {
    expect(new Set(boards.arts.map((art) => art.print)).size).toBe(ARTS.length);
    // A board nobody raids would prove only half of it.
    expect(Math.min(...wars.map((war) => war.raids))).toBeGreaterThan(40);
    const row = (part: unknown) => JSON.stringify(part);
    const text = `{\n${Object.entries(boards).map(([key, part]) => `${row(key)}:${Array.isArray(part) && typeof part[0] === 'object' ? `[\n${part.map(row).join(',\n')}\n]` : row(part)}`).join(',\n')}\n}\n`;
    await expect(text).toMatchFileSnapshot('../../../ios/Checks/mural.json');
  });

  it('opens as it does on the site: a war of its own, or the one board for less motion', () => {
    const still = /const STILL = (\d+);/.exec(file('../components/pixel-timelapse.tsx'))?.[1];
    expect(still).toBeDefined();
    const swift = file('../../../ios/Afterclass/Rules/Mural.swift');
    expect(swift).toContain(`seeded(still ? ${still} : UInt32.random(in: 0 ... .max))`);
    expect(swift).toContain('mural.play(history)');
  });
});
