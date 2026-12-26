// apps/web — the color mixer's arithmetic: hue, saturation and value, and the strip of hues the player
// drags along. Pure and unit-tested. The strip is drawn from the same conversion that reads it, so the
// color under the thumb is always the color you get.

export interface Hsv {
  /** 0 up to, not including, 360. */
  readonly h: number;
  /** 0 to 100. */
  readonly s: number;
  /** 0 to 100. */
  readonly v: number;
}

/** The last hue on the strip. The next one is red again, which is where it starts. */
export const HUE_MAX = 359;

/** Under this much saturation or value a color shows no hue, so turning it would look like nothing happened. */
const SHOWS_HUE = 12;
/** What a color with no hue to show becomes once a hue is picked for it. */
const LIFTED = { s: 85, v: 90 } as const;

const clamp = (value: number, max: number): number => Math.max(0, Math.min(max, value));

/** How far the field's thumb stays inside each edge, in pixels. The shades start and end there too. */
export const FIELD_INSET = 16;

/** Where a press at `at` pixels along a side `length` long stands on the shades, 0 to 1: the thumb's own scale, so pressing the thumb changes nothing. */
export function along(at: number, length: number): number {
  return clamp((at - FIELD_INSET) / Math.max(1, length - 2 * FIELD_INSET), 1);
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const hue = ((h % 360) + 360) % 360;
  const value = v / 100;
  const chroma = value * (s / 100);
  const side = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const base = value - chroma;
  const [r, g, b] =
    hue < 60 ? [chroma, side, 0] : hue < 120 ? [side, chroma, 0] : hue < 180 ? [0, chroma, side] : hue < 240 ? [0, side, chroma] : hue < 300 ? [side, 0, chroma] : [chroma, 0, side];
  const byte = (part: number): string =>
    Math.round((part + base) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/**
 * `#RRGGBB` as hue, saturation and value. A gray has no hue and black has no saturation either: those
 * come from `was`, the mixer as it stood, so passing through white or black never loses the hue.
 */
export function hexToHsv(hex: string, was: Hsv = { h: 0, s: 0, v: 0 }): Hsv {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = ((value >> 16) & 0xff) / 255;
  const g = ((value >> 8) & 0xff) / 255;
  const b = (value & 0xff) / 255;
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  if (max === 0) return { h: was.h, s: was.s, v: 0 };
  if (span === 0) return { h: was.h, s: 0, v: max * 100 };
  const turn = max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return { h: (turn * 60 + 360) % 360, s: (span / max) * 100, v: max * 100 };
}

/** Pick a hue. White, gray and black have none to show, so they take a full one: the strip always answers. */
export function turnHue(color: Hsv, hue: number): Hsv {
  const h = clamp(Math.round(hue), HUE_MAX);
  return color.s < SHOWS_HUE || color.v < SHOWS_HUE ? { h, ...LIFTED } : { ...color, h };
}

/** The shade at a point of the field, `x` and `y` running 0 to 1 from its top left. */
export function shadeAt(color: Hsv, x: number, y: number): Hsv {
  return { h: color.h, s: clamp(Math.round(x * 100), 100), v: clamp(Math.round((1 - y) * 100), 100) };
}

/** The strip's paint, left to right, each stop the hue the slider holds there. */
export const HUE_STRIP = `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, HUE_MAX].map((h) => `${hsvToHex({ h, s: 100, v: 100 })} ${((h / HUE_MAX) * 100).toFixed(2)}%`).join(', ')})`;
