import { describe, expect, it } from 'vitest';
import { closestColorName, colorNameForValue, DEFAULT_PALETTE, encodeCustomColor } from './palette.js';

const named = (hex: string): string => colorNameForValue('default', encodeCustomColor(hex) ?? -1);

describe('the name of a color', () => {
  it('is the palette name for every palette color, by value and by shade', () => {
    for (const color of DEFAULT_PALETTE.colors) {
      expect(colorNameForValue('default', color.index)).toBe(color.name);
      expect(named(color.hex)).toBe(color.name);
    }
  });

  it('is the closest color for a mixed one', () => {
    expect(named('#1D70B9')).toBe('Blue');
    expect(named('#12AB34')).toBe('Green');
    expect(named('#7F7F00')).toBe('Olive');
    expect(named('#FFC4D4')).toBe('Blush');
    expect(named('#40E0D0')).toBe('Aqua');
    expect(named('#D9B38C')).toBe('Tan');
  });

  it('calls the plain colors what everyone calls them', () => {
    const plain = { '#FF0000': 'Red', '#00A000': 'Green', '#0000FF': 'Blue', '#FFFF00': 'Yellow', '#FFFFFF': 'White', '#000000': 'Black', '#808080': 'Gray', '#101010': 'Black', '#333333': 'Charcoal' };
    for (const [hex, name] of Object.entries(plain)) expect(named(hex)).toBe(name);
  });

  it('never shows a code: no mixed color comes out as "custom" or a hex value', () => {
    for (let r = 0; r <= 255; r += 51) {
      for (let g = 0; g <= 255; g += 51) {
        for (let b = 0; b <= 255; b += 51) expect(named(`rgb(${r}, ${g}, ${b})`)).toMatch(/^[A-Z][a-z]+( [A-Z][a-z]+)?$/);
      }
    }
  });

  it('answers nothing for something that is not a color', () => {
    expect(closestColorName('default', 'blue-ish')).toBeNull();
    expect(colorNameForValue('default', 999)).toBe('color 999');
    expect(colorNameForValue('no-such-palette', 1)).toBe('color 1');
  });

  it('names a mixed color even where the palette is not known', () => {
    expect(closestColorName('no-such-palette', '#FF0000')).toBe('Red');
  });
});
