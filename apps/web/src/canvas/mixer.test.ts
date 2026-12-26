import { describe, expect, it } from 'vitest';
import { FIELD_INSET, HUE_MAX, HUE_STRIP, along, hexToHsv, hsvToHex, shadeAt, turnHue } from './mixer';

/** The color a CSS gradient of `#hex at%` stops paints at `at` percent. */
function paintedAt(gradient: string, at: number): readonly number[] {
  const stops = [...gradient.matchAll(/(#[0-9A-F]{6}) ([\d.]+)%/g)].map((m) => ({ rgb: [1, 3, 5].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)), at: Number(m[2]) }));
  const next = Math.max(1, stops.findIndex((stop) => stop.at >= at));
  const [a, b] = [stops[next - 1]!, stops[next]!];
  const t = (at - a.at) / (b.at - a.at);
  return a.rgb.map((c, i) => c + (b.rgb[i]! - c) * t);
}

describe('the hue strip', () => {
  it('paints, at every point, the hue the slider picks there', () => {
    // It was once painted backwards: a thumb on magenta mixed yellow.
    for (let hue = 0; hue <= HUE_MAX; hue += 7) {
      const got = hsvToHex(turnHue({ h: 0, s: 100, v: 100 }, hue));
      const seen = paintedAt(HUE_STRIP, (hue / HUE_MAX) * 100);
      [1, 3, 5].forEach((at, i) => expect(Math.abs(parseInt(got.slice(at, at + 2), 16) - seen[i]!), `hue ${hue}`).toBeLessThan(3));
    }
  });

  it('starts at red and ends one step short of red again', () => {
    expect(HUE_STRIP).toMatch(/^linear-gradient\(90deg, #FF0000 0\.00%/);
    expect(HUE_STRIP).toMatch(/#FF0004 100\.00%\)$/);
  });
});

describe('mixing', () => {
  it('reads a color back as itself', () => {
    for (const hex of ['#CC0033', '#1D70B8', '#12AB34', '#FFFFFF', '#000000', '#808080', '#0E6B45', '#F4C7A1']) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });

  it('keeps the hue through white, gray and black', () => {
    const blue = hexToHsv('#1D70B8');
    expect(hexToHsv('#FFFFFF', blue).h).toBe(blue.h);
    expect(hexToHsv('#808080', blue).h).toBe(blue.h);
    expect(hexToHsv('#000000', blue)).toEqual({ h: blue.h, s: blue.s, v: 0 });
  });

  it('turns the hue and leaves the shade alone', () => {
    expect(turnHue({ h: 10, s: 60, v: 70 }, 200)).toEqual({ h: 200, s: 60, v: 70 });
    expect(turnHue({ h: 10, s: 60, v: 70 }, 999).h).toBe(HUE_MAX);
    expect(turnHue({ h: 10, s: 60, v: 70 }, -5).h).toBe(0);
  });

  it('gives white, gray and black a color when a hue is picked for them', () => {
    for (const plain of ['#FFFFFF', '#8B8B8B', '#000000']) {
      const green = hsvToHex(turnHue(hexToHsv(plain), 120));
      expect(green, plain).not.toBe(plain);
      expect(hexToHsv(green).h, plain).toBeCloseTo(120, 0);
    }
  });

  it('reads the field: white top left, the full hue top right, black along the bottom', () => {
    const color = { h: 240, s: 30, v: 30 };
    expect(hsvToHex(shadeAt(color, 0, 0))).toBe('#FFFFFF');
    expect(hsvToHex(shadeAt(color, 1, 0))).toBe('#0000FF');
    expect(hsvToHex(shadeAt(color, 0.4, 1))).toBe('#000000');
    expect(shadeAt(color, -3, 9)).toEqual({ h: 240, s: 0, v: 0 }); // a finger that slides off the field stays on its edge
  });

  it('a press on the thumb is the shade the thumb stands for, at any width', () => {
    for (const length of [88, 240, 512]) {
      for (const at of [0, 0.25, 0.8, 1]) expect(along(FIELD_INSET + (length - 2 * FIELD_INSET) * at, length), `${at} of ${length}`).toBeCloseTo(at, 10);
      expect([along(0, length), along(length, length)]).toEqual([0, 1]); // the very edges are the ends of it
    }
  });
});
