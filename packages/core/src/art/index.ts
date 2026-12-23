// @quad/core — cosmetic art. Every cosmetic on Afterclass (first-party or player-made) is DATA that
// our own renderer draws: a small palette-indexed pixel grid or a handful of style tokens. There is
// no markup, no URL and nothing executable in here, and `validateArt` is the trust boundary that
// keeps it that way for player submissions.

/** Pixel art: `rows[y][x]` is '.' for clear, otherwise a base-36 index into `palette`. */
export interface PixelArt {
  readonly type: 'pixels';
  readonly palette: readonly string[];
  readonly rows: readonly string[];
}

export type BannerPattern = 'solid' | 'stripes' | 'checker' | 'grid' | 'rays' | 'dots' | 'waves' | 'stars';

/** A banner, a floor or a wallpaper, painted from a pattern and up to four colors. */
export interface PatternArt {
  readonly type: 'pattern';
  readonly pattern: BannerPattern;
  readonly colors: readonly string[];
}

export type FrameStyle = 'solid' | 'double' | 'dashed' | 'notched' | 'glow';

export interface FrameArt {
  readonly type: 'frame';
  readonly style: FrameStyle;
  readonly color: string;
  readonly accent?: string;
}

export interface TitleArt {
  readonly type: 'title';
  readonly text: string;
  readonly color?: string;
}

export type ReticleStyle = 'square' | 'corners' | 'cross' | 'ring';

/** A game skin made of tokens: Quad's selection reticle. Cosmetic only; it changes no rule of play. */
export interface ReticleArt {
  readonly type: 'reticle';
  readonly style: ReticleStyle;
  readonly color: string;
}

export type ItemArt = PixelArt | PatternArt | FrameArt | TitleArt | ReticleArt;

export type ItemKind = 'avatar' | 'frame' | 'banner' | 'title' | 'collectible' | 'emblem' | 'reticle' | 'furniture' | 'wall' | 'floor' | 'wallpaper';

export const ITEM_KINDS: readonly ItemKind[] = ['avatar', 'frame', 'banner', 'title', 'collectible', 'emblem', 'reticle', 'furniture', 'wall', 'floor', 'wallpaper'];

/** The kinds that live in a room (docs/ROOM.md): they are placed there, never worn. */
export const ROOM_KINDS: readonly ItemKind[] = ['furniture', 'wall', 'floor', 'wallpaper'];

/** The slot an item of each kind is equipped into; a collectible is shown, never equipped. */
export const SLOT_FOR_KIND: Readonly<Record<ItemKind, string | null>> = {
  avatar: 'avatar',
  frame: 'frame',
  banner: 'banner',
  title: 'title',
  collectible: null,
  emblem: null, // chosen on a guild, by an officer who owns it
  reticle: 'quad.reticle',
  furniture: null, // placed in a room, like everything below
  wall: null,
  floor: null,
  wallpaper: null,
};

/** Largest pixel grid per kind (width x height). Small on purpose: this is badge art, not uploads. */
export const PIXEL_LIMITS: Readonly<Partial<Record<ItemKind, { readonly w: number; readonly h: number }>>> = {
  avatar: { w: 16, h: 16 },
  collectible: { w: 16, h: 16 },
  emblem: { w: 12, h: 12 },
  banner: { w: 32, h: 10 },
  // Room pieces are drawn on the room's 16-cell tile: up to two tiles each way.
  furniture: { w: 32, h: 32 },
  wall: { w: 32, h: 32 },
};

export const MAX_PALETTE = 16;

const HEX = /^#[0-9a-f]{6}$/i;
const PATTERNS: readonly string[] = ['solid', 'stripes', 'checker', 'grid', 'rays', 'dots', 'waves', 'stars'];
const FRAMES: readonly string[] = ['solid', 'double', 'dashed', 'notched', 'glow'];
const RETICLES: readonly string[] = ['square', 'corners', 'cross', 'ring'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}

/** Palette index of a cell character, or -1 for clear / out of range. */
export function cellIndex(ch: string): number {
  if (ch === '.') return -1;
  const n = parseInt(ch, 36);
  return Number.isNaN(n) ? -1 : n;
}

function validatePixels(kind: ItemKind, art: Record<string, unknown>): PixelArt | null {
  const limit = PIXEL_LIMITS[kind];
  const { palette, rows } = art;
  if (!limit || !Array.isArray(palette) || !Array.isArray(rows)) return null;
  if (palette.length < 1 || palette.length > MAX_PALETTE || !palette.every(isHex)) return null;
  if (rows.length < 1 || rows.length > limit.h) return null;
  const width = typeof rows[0] === 'string' ? rows[0].length : 0;
  if (width < 1 || width > limit.w) return null;
  let painted = 0;
  for (const row of rows) {
    if (typeof row !== 'string' || row.length !== width) return null;
    for (const ch of row) {
      if (ch === '.') continue;
      const index = cellIndex(ch);
      // Lowercase only, so one drawing has exactly one encoding.
      if (index < 0 || index >= palette.length || ch !== ch.toLowerCase()) return null;
      painted++;
    }
  }
  if (painted === 0) return null; // an empty drawing is not a cosmetic
  return { type: 'pixels', palette: palette.map((c) => c.toLowerCase()), rows: rows as string[] };
}

/**
 * Parse untrusted art for an item of `kind`. Returns a normalized copy holding only known fields,
 * or null when anything is off. The result is safe to store and to hand to the renderer.
 */
export function validateArt(kind: ItemKind, input: unknown): ItemArt | null {
  if (!isRecord(input)) return null;
  switch (input['type']) {
    case 'pixels':
      return validatePixels(kind, input);
    case 'pattern': {
      const colors = input['colors'];
      if ((kind !== 'banner' && kind !== 'floor' && kind !== 'wallpaper') || !PATTERNS.includes(input['pattern'] as string)) return null;
      if (!Array.isArray(colors) || colors.length < 1 || colors.length > 4 || !colors.every(isHex)) return null;
      return { type: 'pattern', pattern: input['pattern'] as BannerPattern, colors: colors.map((c) => c.toLowerCase()) };
    }
    case 'frame': {
      if (kind !== 'frame' || !FRAMES.includes(input['style'] as string) || !isHex(input['color'])) return null;
      const accent = input['accent'];
      if (accent !== undefined && !isHex(accent)) return null;
      return { type: 'frame', style: input['style'] as FrameStyle, color: input['color'], ...(accent ? { accent } : {}) };
    }
    case 'title': {
      const text = typeof input['text'] === 'string' ? input['text'].trim() : '';
      if (kind !== 'title' || text.length < 2 || text.length > 28 || !/^[\p{L}\p{N} .,'!?&-]+$/u.test(text)) return null;
      const color = input['color'];
      if (color !== undefined && !isHex(color)) return null;
      return { type: 'title', text, ...(color ? { color } : {}) };
    }
    case 'reticle': {
      if (kind !== 'reticle' || !RETICLES.includes(input['style'] as string) || !isHex(input['color'])) return null;
      return { type: 'reticle', style: input['style'] as ReticleStyle, color: input['color'] };
    }
    default:
      return null;
  }
}
