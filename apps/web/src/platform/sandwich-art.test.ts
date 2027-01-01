// Fat Sandwich's picture (docs/SANDWICH.md §6) is what its shapes say it is, and has everything the rules can hang on a rope.
import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as sw from '@quad/sandwich';
import { hashOf } from '../../../../scripts/blackout/bake.mjs';
import { sheet } from '../../../../scripts/sandwich/bake.mjs';
import list from './sandwich-food.json';
import { builtSize, cellsOf } from './sandwich-scene';

it('is the sheet the shapes draw', () => {
  const drawn = (sheet as () => { w: number; h: number; at: unknown; data: Uint8Array })();
  expect((hashOf as (b: Uint8Array) => string)(drawn.data), 'drawn differently now: run node scripts/build-sandwich-art.mjs').toBe(list.drawn);
  expect({ w: drawn.w, h: drawn.h, at: drawn.at }).toEqual({ w: list.w, h: list.h, at: list.at });
  expect(existsSync(new URL('../../public/sandwich/food.png', import.meta.url))).toBe(true);
});
it('has every food there is, each inside the sheet', () => {
  for (const k of [...Object.keys(sw.H), 'grease', 'glob', 'iron', 'glove', 'board']) expect(Object.keys(list.at), k).toContain(k);
  for (const [from, high, foot] of Object.values(list.at) as [number, number, number][]) {
    expect(from + high).toBeLessThanOrEqual(list.h);
    expect(foot).toBeLessThanOrEqual(high);
  }
});
it('is drawn in cells of whole device pixels, as many across on any phone', () => {
  for (const [w, h, ratio] of [[320, 430, 2], [390, 700, 3], [412, 720, 2.625], [1440, 740, 1]] as const) {
    const { cell, w: across, h: high } = cellsOf(w, h, ratio);
    expect(Math.abs(cell * ratio - Math.round(cell * ratio))).toBeLessThan(1e-9);
    expect(across * cell).toBeGreaterThanOrEqual(w);
    expect(high * cell).toBeGreaterThanOrEqual(h);
    if (w < 500) expect(across).toBeGreaterThan(210);
  }
});
it("grows the month's sandwich by a layer a cook", () => {
  const highs = Array.from({ length: sw.COOKS.length + 1 }, (_, n) => builtSize(n)[1]);
  for (let n = 1; n < highs.length; n += 1) expect(highs[n]).toBeGreaterThan(highs[n - 1] as number);
});
