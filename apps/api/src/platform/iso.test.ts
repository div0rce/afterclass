// The one angle every piece of furniture is drawn from (docs/ROOM.md §3).
import { describe, expect, it } from 'vitest';
import { art } from '@quad/core';
import { iso } from './iso.js';

const S = { wood: ['#c98a4b', '#a86a32', '#8a5324'], red: '#ff5a5a' } as const;

describe('a box drawn corner-on', () => {
  const cube = iso([1, 1], S, [[0, 0, 0, 16, 16, 16, 'wood']]);

  it('is as wide as its tiles and as tall as the diamond plus its height', () => {
    expect(cube.rows[0]!.length).toBe(32);
    expect(cube.rows).toHaveLength(16 + 16);
    expect(cube.foot).toEqual([1, 1]);
    expect(art.validateArt('furniture', cube)).not.toBeNull();
  });

  it('shows the top, the left face and the right face in their own shades, inside an ink line', () => {
    const at = (x: number, y: number): string => cube.palette[parseInt(cube.rows[y]![x]!, 36)]!;
    expect(at(16, 6)).toBe('#c98a4b');
    expect(at(8, 20)).toBe('#a86a32');
    expect(at(24, 20)).toBe('#8a5324');
    expect(at(16, 0)).toBe('#0b0d1c');
    expect(at(0, 16)).toBe('#0b0d1c');
    expect(cube.rows[0]![0]).toBe('.');
  });

  it('is the same picture mirrored when the box is square', () => {
    const flat = iso([1, 1], { c: '#ffffff' }, [[0, 0, 0, 16, 16, 8, 'c']]);
    for (const row of flat.rows) expect([...row].reverse().join('')).toBe(row);
  });
});

describe('several boxes', () => {
  it('paints the nearer box over the farther one', () => {
    const two = iso([2, 1], S, [
      [0, 0, 0, 32, 16, 8, 'wood'],
      [16, 0, 8, 16, 16, 8, 'red'],
    ]);
    expect(two.rows[0]!.length).toBe(48);
    expect(two.rows).toHaveLength(24 + 16);
    expect(two.palette).toContain('#ff5a5a');
  });

  it('refuses a color it was not given', () => {
    expect(() => iso([1, 1], S, [[0, 0, 0, 16, 16, 16, 'teal']])).toThrow(/no color teal/);
  });
});
