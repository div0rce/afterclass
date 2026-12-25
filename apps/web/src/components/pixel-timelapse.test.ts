import { expect, it } from 'vitest';
import { createMural, HEIGHT, seeded, WIDTH } from './campus-territories';
import { opened } from './pixel-timelapse';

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
  // The undisputed marks are pixel-perfect: no raid, cleanup or stray ever lands on them.
  const tops = mural.pieces.filter(p => p.art.top);
  expect(tops).toHaveLength(2);
  for (const { s, x, y } of tops) for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
    const c = s.px[j * s.w + i]!;
    if (c) expect(mural.pixels[(y + j) * WIDTH + x + i]).toBe(c);
  }
});

it('settles a half-painted opening to the finished board', () => {
  const finished = createMural(seeded(5), true).pixels;
  const mural = createMural(seeded(5));
  for (let t = 0; t < 3000; t += 16) mural.step(16);
  mural.settle();
  expect(mural.pixels).toEqual(finished);
});

it('holds one finished board still for a player who asked for less motion, and paints a new one for everyone else', () => {
  // Compared as bytes: a hundred thousand pixels one by one take seconds on a busy machine.
  const bytes = (mural: ReturnType<typeof opened>) => Buffer.from(Uint32Array.from(mural.pixels).buffer);
  const still = opened(true, 14_000);
  const shown = bytes(still);
  expect(bytes(opened(true)).equals(shown)).toBe(true);
  still.settle();
  expect(bytes(still).equals(shown)).toBe(true);
  expect(bytes(opened(false, 2000)).equals(bytes(opened(false, 2000)))).toBe(false);
});
