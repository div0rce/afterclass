import { describe, expect, it } from 'vitest';
import { laterCount, shelfRows } from './shelf.js';

describe('the shelf past eight covers', () => {
  // On 1 January the arcade had eleven covers of its own: one row was short and the game on top was crushed.
  it.each(Array.from({ length: 16 }, (_, i) => i + 9))('stands %i covers of its own in full rows', (season) => {
    const total = season + laterCount(season, 4);
    const { first, more, across } = shelfRows(total);
    expect(first + more).toBe(total);
    expect([6, 8]).toContain(first);
    // Six or eight across a laptop, half of that on a tablet, two on a phone.
    expect([6, 8]).toContain(across);
    expect(more % across).toBe(0);
  });

  it('keeps up to eight beside the game on top', () => {
    for (const total of [4, 6, 8]) expect(shelfRows(total)).toEqual({ first: total, more: 0, across: 0 });
  });
});
