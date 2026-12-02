import { expect, it } from 'vitest';
import { createMural, HEIGHT, WIDTH } from './campus-territories';

function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

it('covers every pixel with flags or art, with the scarlet set pieces on the board', () => {
  const mural = createMural(seeded(7), true);
  expect(mural.pixels.length).toBe(WIDTH * HEIGHT);
  expect(mural.pixels.every(p => p >>> 24 === 0xff)).toBe(true);
  expect(mural.pieces.filter(p => p.art.top).map(p => p.art.name).sort()).toEqual(['RU', 'RUTGERS']);
});

it('keeps raiding forever without ever showing the same crew twice', () => {
  const mural = createMural(seeded(11));
  for (let t = 0; t < 90_000; t += 16) {
    mural.step(16);
    const names = mural.onBoard();
    expect(new Set(names).size).toBe(names.length);
  }
  expect(mural.raids).toBeGreaterThan(12);
  expect(mural.pieces.filter(p => p.art.top)).toHaveLength(2);
});
